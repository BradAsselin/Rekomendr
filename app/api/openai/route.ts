import { CLIENT_ABORT_MS, countErrors, recordServer } from "../../../src/lib/measure";
import { runEnvCheck, isProductionRuntime } from "../../../src/lib/envCheck";
import {
  maybeSimulateOpenAIFailure,
  openAIFailureResponse,
} from "../../../src/lib/openaiFailure";
import { capGate } from "../../../src/lib/apiUsage";
import { jsonText, llmCall, withLlmContext } from "../../../src/lib/llm";
import { parseWithRetry } from "../../../src/lib/parseRetry";
import { extractJsonArray } from "../../../src/lib/jsonArray";
import { BookChecks } from "../../../src/lib/bookChecks";
import { ItemReader } from "../../../src/lib/itemStream";

export const runtime = "nodejs";

// Boot-time env-pair check (logs once per process, hostnames only).
runEnvCheck();

// Permanent dev/preview-only prompt fingerprint. buildAIPrompt runs
// CLIENT-side, so the prompt that arrives here is the one the user's bundle
// built — these markers say which era of prompt that bundle carries.
// hasExpectLine is the RETIRED heading (d68cb6d): true means a stale bundle.
// Never logs prompt text, only markers and length. Silent on production.
function logPromptDiag(prompt: string, extra: Record<string, unknown>): void {
  if (isProductionRuntime()) return;
  console.log("[prompt-diag]", {
    hasSimulationClose: prompt.includes("THE SIMULATION CLOSE"),
    hasBannedRegister: prompt.includes("BANNED REGISTER"),
    hasExpectLine: prompt.includes("THE EXPECT LINE"),
    hasPrimeRule: prompt.includes("THE PRIME RULE"),
    promptChars: prompt.length,
    ...extra,
  });
}

type Candidate = {
  id: number;
  title: string;
  year: number;
  genre?: string;
  vibeTags?: string[];
  tier?: "T1" | "T2" | "T3";
  short?: string;
};

// S14 — the search step (src/lib/llm.ts): Claude by default, the dev
// comparison headers honored off production.
export async function POST(req: Request) {
  return withLlmContext(req, () => handle(req));
}

// S40 — a 5xx answer is counted as a server error shown to the person.
const handle = countErrors("search", handleSearch);

// The prompt mode had no max_tokens on OpenAI. Claude needs one: this sits
// above the ~4,800-token ceiling of a 12-item backfill ask
// (rekomendrEngine.ts sizing note).
const SEARCH_MAX_TOKENS = 6000;

const MAX_PROMPT_CHARS = 100_000;

const SEARCH_SYSTEM = "You are a recommendation engine. Return only valid JSON.";

// S45 — the same call, its picks sent one NDJSON line each as the model
// finishes them (src/lib/itemStream.ts). Nothing is answered until the
// first pick exists, so a named service failure before it (out of credit,
// key refused, busy) still answers with its honest copy and status. When
// the client has its five it stops reading, and the model call stops too.
//
// S52 — `books`: every pick is checked to be a real book while it's being
// written, and goes out with the verdict on it (src/lib/bookChecks.ts). A
// slow check holds its own card a moment, never the ones behind it.
async function streamSearch(req: Request, prompt: string, temperature: number, books: boolean): Promise<Response> {
  const abort = new AbortController();
  req.signal?.addEventListener("abort", () => abort.abort(), { once: true });
  const enc = new TextEncoder();
  let out!: ReadableStreamDefaultController<Uint8Array>;
  let gone = false;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      out = c;
    },
    cancel() {
      gone = true;
      abort.abort();
    },
  });
  const send = (o: unknown) => {
    if (!gone) out.enqueue(enc.encode(JSON.stringify(o) + "\n"));
  };

  let read = 0;
  let sent = 0;
  let open!: () => void;
  const firstItem = new Promise<void>((r) => (open = r));
  const sendItem = (item: unknown) => {
    send({ type: "item", item });
    sent++;
    open();
  };
  const checks = books ? new BookChecks() : null;
  const held: Promise<void>[] = [];
  const take = (item: Record<string, unknown>) => {
    read++;
    if (!checks) return sendItem(item);
    held.push(checks.verdict(item?.title, item?.author).then((real) => sendItem({ ...item, real })));
  };

  const run = (async () => {
    try {
      const call = async () => {
        const reader = new ItemReader();
        const completion = await llmCall(
          {
            step: "search",
            temperature,
            json: false,
            maxTokens: SEARCH_MAX_TOKENS,
            system: SEARCH_SYSTEM,
            user: prompt,
            signal: abort.signal,
          },
          (t) => {
            reader.push(t).forEach(take);
            checks?.peek(reader.partial);
          }
        );
        if (completion.refusal) {
          console.error("[search] model refused", { model: completion.model });
        }
        return { text: completion.text, finishReason: completion.finishReason };
      };
      // S35's one silent retry, judged as before: it runs only when the
      // whole reply held no pick at all.
      await parseWithRetry("search", { stream: true }, call, call, (t) => {
        if (read > 0) return true;
        const whole = extractJsonArray(t);
        if (!whole) throw new Error("no JSON array in the reply");
        whole.forEach(take);
        return true;
      });
      await Promise.all(held);
      send({ type: "done" });
    } catch (err) {
      if (gone || abort.signal.aborted) return;
      await Promise.all(held);
      if (sent === 0) throw err; // the caller answers with a status
      console.error("[search] stream broke after picks had gone out", {
        sent,
        error: err instanceof Error ? err.message : String(err),
      });
      send({ type: "error" });
    } finally {
      if (!gone) {
        try {
          out.close();
        } catch {}
        gone = true; // a verdict still on its way has nobody to tell
      }
    }
  })();

  await Promise.race([firstItem, run]);
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleSearch(req: Request): Promise<Response> {
  const t0 = Date.now();
  try {
    // Dev/preview-only: REKOMENDR_SIMULATE_OPENAI_FAILURE throws the
    // matching OpenAI-shaped error so the honest copy can be seen.
    maybeSimulateOpenAIFailure();

    const body = await req.json();

    // S3.6: per-client daily cap (Ledger #19). 400 without a client id.
    const capped = await capGate(body?.clientId, "openai");
    if (capped) return capped;

    /* ------------------------------
       V1 MAGIC MODE (prompt based)
    ------------------------------ */
    if (typeof body?.prompt === "string" && body.prompt.trim()) {
      // S48 (the code review) — a search prompt is never near this long.
      // The prompt still arrives from the browser, so its size is bounded.
      if (body.prompt.length > MAX_PROMPT_CHARS) {
        console.warn("[search] refused — prompt too long", { chars: body.prompt.length });
        return Response.json({ error: "Request too long" }, { status: 413 });
      }

      // Callers (e.g. backfill) may request a tighter, JSON-constrained
      // response. Defaults preserve the original behavior for everything else.
      const temperature =
        typeof body?.temperature === "number" ? body.temperature : 0.85;
      const useJson = body?.jsonResponse === true;

      logPromptDiag(body.prompt, { temperature, jsonResponse: useJson });

      // S45 — the fresh search, its recall slot and More like this read
      // their picks as they are written. The one-card backfill doesn't
      // (S52: a Books one does).
      if (body?.stream === "ndjson" && !useJson) return await streamSearch(req, body.prompt, temperature, body?.books === true);

      // The reply goes back as text; the engine's extractJsonArray finds
      // the array in a bare reply, an object, prose or a code fence.
      // S35 — the route reads it the same way first: a reply with no array
      // in it is asked again once, silently (src/lib/parseRetry.ts); a
      // second miss goes back as it came, and the engine fails as before.
      const searchCall = async () => {
        const completion = await llmCall({
          step: "search",
          temperature,
          json: useJson,
          maxTokens: SEARCH_MAX_TOKENS,
          system: "You are a recommendation engine. Return only valid JSON.",
          user: body.prompt,
        });
        if (completion.refusal) {
          console.error("[search] model refused", { model: completion.model });
        }
        return { text: completion.text, finishReason: completion.finishReason };
      };
      const searchRead = await parseWithRetry(
        "search",
        { jsonResponse: useJson },
        searchCall,
        searchCall,
        (t) => {
          if (!extractJsonArray(t)) throw new Error("no JSON array in the reply");
          return true;
        }
      );

      const text = searchRead.last.text;
      // S40 — the client stops waiting for a backfill (the JSON ask) at
      // 90 s; one that lands later than that was given up on.
      if (useJson && Date.now() - t0 >= CLIENT_ABORT_MS) await recordServer("late", "search");

      return new Response(text, {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    /* ------------------------------
       CANDIDATE PICKER MODE (old)
    ------------------------------ */
    const { kind, context, count, candidates } = body as {
      kind?: string;
      context?: string;
      count?: number;
      candidates?: Candidate[];
    };

    if (kind === "pick_from_candidates") {
      if (
        typeof context !== "string" ||
        !Array.isArray(candidates) ||
        typeof count !== "number" ||
        candidates.length < count
      ) {
        return Response.json({ ids: null }, { status: 200 });
      }

      const prompt = `
Pick exactly ${count} IDs from the candidate list that best match the context.

Return JSON ONLY in this format:
{ "ids": [1,2,3,4,5] }

Rules:
- ids must be unique
- ids must come only from the candidate list
- no commentary
- no markdown
- no extra keys

Context:
${context}

Candidates:
${JSON.stringify(candidates)}
`.trim();

      const completion = await llmCall({
        step: "search",
        temperature: 0.4,
        maxTokens: 300,
        system: "Return JSON only.",
        user: prompt,
      });

      const text = jsonText(completion.text);

      let parsed: any = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        return Response.json({ ids: null }, { status: 200 });
      }

      const ids = parsed?.ids;
      if (!Array.isArray(ids) || ids.length !== count) {
        return Response.json({ ids: null }, { status: 200 });
      }

      const idSet = new Set(candidates.map((c) => c.id));
      const uniq = new Set<number>();

      for (const id of ids) {
        if (typeof id !== "number") return Response.json({ ids: null }, { status: 200 });
        if (!idSet.has(id)) return Response.json({ ids: null }, { status: 200 });
        uniq.add(id);
      }

      if (uniq.size !== count) {
        return Response.json({ ids: null }, { status: 200 });
      }

      return Response.json({ ids }, { status: 200 });
    }

    return new Response("Invalid request", { status: 400 });
  } catch (err) {
    // Named service failures (out of credit, key refused, rate-limited,
    // unreachable) answer with honest copy + reason; the log line names
    // them. Everything else keeps the bare 500 it always had.
    const failure = openAIFailureResponse("openai", err);
    if (failure) return failure;
    console.error("OpenAI route error:", err);
    return new Response("Server error", { status: 500 });
  }
}
