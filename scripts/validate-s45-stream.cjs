/* eslint-disable no-console */
//
// scripts/validate-s45-stream.cjs — S45 (Brad, 2026-12-24): an AI search
// shows each pick as it is written instead of holding all five to the end.
//   1. ItemReader (src/lib/itemStream.ts) finds each item however the
//      reply is cut up;
//   2. /api/openai with stream:"ndjson" sends it before the model has
//      finished, keeps S35's silent retry and the honest failure copy, and
//      stops the model when the reader leaves;
//   3. the engine grows one set: cards join the end, the recall slot is
//      third, five ends it, fakes never show.
// Real route and engine, stubbed model and TMDb verdicts. No keys, no network.
//
//   node scripts/validate-s45-stream.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s45-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/openai/route.ts", "src/engine/rekomendrEngine.ts", "src/lib/itemStream.ts",
    "--outDir", OUT, "--rootDir", ".", "--module", "commonjs", "--target", "es2020", "--moduleResolution", "node",
    "--esModuleInterop", "--skipLibCheck", "--resolveJsonModule", "--lib", "es2020,dom"],
  { stdio: "inherit", cwd: ROOT, shell: process.platform === "win32" }
);
let pass = 0;
let fail = 0;
const say = console.log;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? pass++ : fail++;
  say(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const item = (title, more = {}) => ({ title, year: 2001, short: `A card all about ${title}.`, long: "Long.", genre: "Drama", vibeTags: ["A", "B"], ...more });

/* A stub model: `script` yields text chunks and may wait or throw. */
let script = null;
let modelCalls = 0;
let abortedCalls = 0;
class FakeOpenAI {
  constructor() {
    this.chat = { completions: { create: async (req, opts) => {
      modelCalls++;
      const n = modelCalls;
      const gen = script(n, req);
      const signal = opts?.signal;
      if (!req.stream) {
        let text = "";
        for await (const t of gen) text += t;
        return { choices: [{ message: { content: text }, finish_reason: "stop" }] };
      }
      return { async *[Symbol.asyncIterator]() {
        for await (const t of gen) {
          if (signal?.aborted) { abortedCalls++; throw Object.assign(new Error("aborted"), { name: "AbortError" }); }
          yield { choices: [{ delta: { content: t } }] };
        }
        yield { choices: [{ delta: {}, finish_reason: "stop" }] };
      } };
    } } };
  }
}
FakeOpenAI.APIConnectionError = class extends Error {};
FakeOpenAI.APIConnectionTimeoutError = class extends Error {};
FakeOpenAI.APIError = class extends Error {};
require.cache[require.resolve("openai")] = { id: "openai", filename: "openai", loaded: true, exports: { __esModule: true, default: FakeOpenAI } };
process.env.OPENAI_API_KEY = "stub";
for (const k of ["ANTHROPIC_API_KEY", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TMDB_API_KEY"]) delete process.env[k];
console.info = console.warn = console.error = console.log = () => {};

const { ItemReader } = require(path.join(OUT, "src/lib/itemStream.js"));
const route = require(path.join(OUT, "app/api/openai/route.js"));
const engine = require(path.join(OUT, "src/engine/rekomendrEngine.js"));

const post = (body) => route.POST(new Request("http://local/api/openai", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ prompt: "p", clientId: "anon_agent_s45", stream: "ndjson", ...body }),
}));
const lines = async (res) => (await res.text()).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

(async () => {
  say("\n1. ItemReader");
  {
    const tricky = [item('He said "go {now}" [soon] \\ ok'), item("B", { nested: { a: [1, { b: 2 }] } }), item("C")];
    const shapes = {
      "a bare array": JSON.stringify(tricky),
      "pretty-printed": JSON.stringify(tricky, null, 2),
      "{ results: [...] }": JSON.stringify({ results: tricky }),
      "a code fence after prose with quotes": 'Here\'s "the list" you asked for:\n```json\n' + JSON.stringify(tricky) + "\n```\nEnjoy [these]!",
      "an array before the picks": JSON.stringify({ tags: ["x", "y"], results: tricky }),
    };
    for (const [name, text] of Object.entries(shapes)) {
      const got = [1, 2, 7, 100000].map((size) => {
        const r = new ItemReader();
        const o = [];
        for (let i = 0; i < text.length; i += size) o.push(...r.push(text.slice(i, i + size)));
        return JSON.stringify(o) === JSON.stringify(tricky);
      });
      check(`${name}, cut into pieces of 1, 2, 7 and all`, got, [true, true, true, true]);
    }
    const cut = JSON.stringify(tricky);
    check("a reply cut off mid-item keeps the whole ones", new ItemReader().push(cut.slice(0, cut.length - 20)).map((x) => x.title), [tricky[0].title, "B"]);
    check("no JSON: nothing", new ItemReader().push("Sorry, I can't do that."), []);
  }

  say("\n2. /api/openai, streaming");
  {
    let modelDone = false;
    script = async function* () {
      yield "[" + JSON.stringify(item("One")) + ",";
      await wait(150);
      yield JSON.stringify(item("Two")) + "]";
      modelDone = true;
    };
    const res = await post();
    check("answers when the first pick exists, before the model is done", [res.status, modelDone, /ndjson/.test(res.headers.get("content-type"))], [200, false, true]);
    check("every pick, then done", (await lines(res)).map((l) => l.item?.title ?? l.type), ["One", "Two", "done"]);

    modelCalls = 0;
    script = async function* (n) { yield n === 1 ? "Sorry, no." : JSON.stringify([item("Retry")]); };
    check("a reply with no picks is asked again once", [(await lines(await post())).map((l) => l.item?.title ?? l.type), modelCalls], [["Retry", "done"], 2]);
    modelCalls = 0;
    script = async function* () { yield "Sorry, no."; };
    check("a second miss ends with nothing", [(await lines(await post())).map((l) => l.type), modelCalls], [["done"], 2]);

    script = async function* () { throw Object.assign(new Error("x"), { status: 429, code: "insufficient_quota" }); };
    const bad = await post();
    check("out of credit still answers with its honest copy", [bad.status, (await bad.json()).reason], [503, "quota"]);

    modelCalls = 0;
    script = async function* () { yield "[" + JSON.stringify(item("Up")) + ","; await wait(20); throw new Error("dropped"); };
    check("a break after a pick keeps the pick, and doesn't ask again", [(await lines(await post())).map((l) => l.item?.title ?? l.type), modelCalls], [["Up", "error"], 1]);

    abortedCalls = 0;
    script = async function* () { yield "["; for (let i = 0; i < 200; i++) { yield JSON.stringify(item("T" + i)) + ","; await wait(5); } };
    const left = await post();
    const reader = left.body.getReader();
    await reader.read();
    await reader.cancel();
    await wait(40);
    check("the reader leaving stops the model", abortedCalls, 1);

    script = async function* () { yield JSON.stringify([item("Plain")]); };
    const plain = await post({ stream: undefined });
    check("without the flag: the reply as text, as before", [/text\/plain/.test(plain.headers.get("content-type")), JSON.parse(await plain.text())[0].title], [true, "Plain"]);
  }

  say("\n3. The engine's growing five");
  let main = [];
  let recall = [];
  let fakes = new Set();
  let gap = 15;
  let recallDelay = 0;
  let cancelled = [];
  let asText = false;
  let mainCalls = 0;
  let bodies = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (String(url).endsWith("/api/verify/titles")) {
      await wait(3);
      return Response.json({ enabled: true, verdicts: body.items.map((i) => ({ title: i.title, year: i.year, resolved: !fakes.has(i.title), reason: fakes.has(i.title) ? "no_match" : "exact", tmdbId: 1, posterPath: null })) });
    }
    bodies.push(body);
    const isRecall = body.prompt.includes("THIS IS THE RECALL SLOT");
    const list = isRecall ? recall : mainCalls++ === 0 ? main : [];
    if (asText) return new Response(JSON.stringify(list), { headers: { "content-type": "text/plain" } });
    const enc = new TextEncoder();
    let off = false;
    return new Response(new ReadableStream({
      async start(c) {
        if (isRecall) await wait(recallDelay);
        for (const it of list) {
          if (off) return;
          c.enqueue(enc.encode(JSON.stringify({ type: "item", item: it }) + "\n"));
          await wait(gap);
        }
        if (off) return;
        c.enqueue(enc.encode('{"type":"done"}\n'));
        c.close();
      },
      cancel() { off = true; cancelled.push(isRecall ? "recall" : "main"); },
    }), { headers: { "content-type": "application/x-ndjson" } });
  };
  let n = 0;
  const named = (tag, k) => Array.from({ length: k }, (_, i) => item(`${tag}${n}-${i + 1}`));
  const run = async (cat, over = {}) => {
    n++;
    mainCalls = 0; cancelled = []; bodies = []; fakes = new Set(); recallDelay = 0; asText = false;
    main = named("M", 12); recall = named("R", 3);
    over.setup?.();
    const steps = [];
    const result = await engine.getTop5FromEngine({
      rawQuery: `${cat}||||something ${n}||mode:ai`,
      onCards: (l) => { if (over.stopAt && l.length > over.stopAt) return false; steps.push(l.map((r) => r.title)); return true; },
      ...over.args,
    });
    await wait(30);
    return { steps, titles: result.reks.map((r) => r.title), result };
  };
  const M = (i) => `M${n}-${i}`;
  const R = (i) => `R${n}-${i}`;
  for (const cat of ["Movies", "Books"]) {
    const { steps, titles } = await run(cat);
    check(`${cat}: five, the recall card third`, titles, [M(1), M(2), R(1), M(3), M(4)]);
    check(`${cat}: they join one at a time, at the end, and never move`, steps, [1, 2, 3, 4, 5].map((k) => titles.slice(0, k)));
    check(`${cat}: both generations stop once they aren't needed`, cancelled.sort(), ["main", "recall"]);
    check(`${cat}: one main ask, one recall ask`, bodies.map((b) => b.stream), ["ndjson", "ndjson"]);
  }
  {
    const { titles } = await run("Movies", { setup: () => { fakes = new Set([M(1), M(3), R(1)]); } });
    check("a title TMDb doesn't have never shows", titles, [M(2), M(4), R(2), M(5), M(6)]);
  }
  {
    const { steps, titles } = await run("Books", { setup: () => { recallDelay = 200; } });
    check("a late recall card is waited for, in its place", [titles, steps.map((s) => s.length)], [[M(1), M(2), R(1), M(3), M(4)], [1, 2, 3, 4, 5]]);
  }
  {
    const { titles } = await run("Books", { setup: () => { recall = []; } });
    check("no recall card: the main set's own five", titles, [M(1), M(2), M(3), M(4), M(5)]);
  }
  {
    const { titles } = await run("Books", { setup: () => { recall = [main[0], main[3], item(`R${n}-9`)]; recallDelay = 120; } });
    check("a recall pick already on screen is passed over, and nothing doubles", [titles.length, new Set(titles).size], [5, 5]);
  }
  {
    const { titles, result } = await run("Books", { setup: () => { recall = [item("Old Like")]; }, args: { shortlist: [{ title: "Old Like", likedAt: "2025-07-04T00:00:00Z" }], likedTitles: ["Old Like"] } });
    check("a resurfaced like keeps its quiet line", [titles[2], result.reks[2].resurfacedNote], ["Old Like", "You liked this in July 2025."]);
  }
  {
    const { steps, titles } = await run("Books", { stopAt: 2 });
    check("the page moving on ends it, and the unseen card isn't counted as shown", [steps.length, titles, cancelled.includes("main")], [2, [M(1), M(2)], true]);
  }
  {
    const { titles, steps } = await run("Books", { setup: () => { asText = true; } });
    check("an answer in the old shape still works", [titles.length, steps.length], [5, 5]);
  }
  {
    const { result, steps } = await run("Books", { setup: () => { main = []; } });
    check("nothing came: an honest empty, no card shown", [result.reks.length, steps.length], [0, 0]);
  }
  {
    const { result, steps } = await run("Movies", { setup: () => { fakes = new Set(main.map((x) => x.title)); } });
    check("all invented: the plain-voice notice", [result.reks.length, steps.length, result.notice === engine.UNVERIFIED_SEARCH_NOTICE], [0, 0, true]);
  }
  {
    n++;
    mainCalls = 0; cancelled = []; fakes = new Set(); asText = false;
    main = [item(`S${n}-1`, { short: "A cook opens a door. Quieter than Heat." }), ...named("M", 11)];
    const got = [];
    const five = await engine.getMoreLikeThisSet({ seed: { title: "Heat" }, category: "Books", onCard: (r) => { got.push(r); return got.length < 5; } });
    await wait(30);
    check("More like this: five, one at a time, then stops", [got.length, five.map((r) => r.title), cancelled], [5, got.map((r) => r.title), ["main"]]);
    check("…each stands alone before it shows (S31)", got[0].short, "A cook opens a door.");
  }

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  process.stderr.write(String(e.stack || e) + "\n");
  process.exit(1);
});
