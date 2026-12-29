// src/lib/itemStream.ts — S45 (Brad, 2026-12-24). The AI search's picks,
// one at a time: /api/openai reads each item out of the model's reply the
// moment its closing brace arrives and sends it as one NDJSON line; the
// engine (client) reads those lines. No prompt change: the reply is the
// same JSON array it always was, only read earlier.
//
// S52 — on a Books search an item carries `real` (src/lib/bookChecks.ts):
// false means there's no such book, and the engine drops it.
//
// Lines: { type: "item", item } … then { type: "done" }, or
// { type: "error" } when the model call broke after items had gone out.

// Finds complete objects that sit directly inside the reply's first array:
// `[ {…}, {…} ]` or `{ "results": [ {…} ] }`. String-aware, so a brace, a
// bracket or an escaped quote inside a blurb never counts. Prose or a code
// fence before the JSON is skipped.
export class ItemReader {
  private stack: string[] = [];
  private inString = false;
  private escaped = false;
  private item: string | null = null;
  private itemDepth = 0;
  private found = false;
  private closed = false;

  // S52 — the pick being written, as far as it has got (null between picks).
  get partial(): string | null {
    return this.item;
  }

  push(text: string): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    for (const ch of text) {
      if (this.closed) break;
      if (this.item !== null) this.item += ch;
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (ch === "\\") this.escaped = true;
        else if (ch === '"') this.inString = false;
        continue;
      }
      if (ch === '"') {
        // A quote outside any JSON is prose.
        if (this.stack.length) this.inString = true;
      } else if (ch === "{" || ch === "[") {
        const top = this.stack[this.stack.length - 1];
        if (ch === "{" && top === "[" && this.item === null) {
          this.item = "{";
          this.itemDepth = this.stack.length;
        }
        this.stack.push(ch);
      } else if (ch === "}" || ch === "]") {
        this.stack.pop();
        if (this.item !== null && this.stack.length === this.itemDepth) {
          try {
            const parsed = JSON.parse(this.item);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) out.push(parsed);
          } catch {
            // One malformed item is one lost pick, never a lost set.
          }
          this.item = null;
          this.found = true;
        } else if (ch === "]" && this.item === null && this.found) {
          // The picks' array is complete; nothing after it is a pick.
          this.closed = true;
        }
      }
    }
    return out;
  }
}

export const isItemStream = (res: Response): boolean =>
  !!res.body && (res.headers?.get?.("content-type") ?? "").includes("ndjson");

// Client side: hands each item to `onItem` as it lands. Aborting `stop`
// ends the read at once, which cancels the request (and the model call
// behind it). Resolves true when the reply ended normally or was stopped,
// false when it broke off.
export async function readItemStream(res: Response, onItem: (item: any) => void, stop: AbortSignal): Promise<boolean> {
  const reader = res.body!.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  if (stop.aborted) cancel();
  stop.addEventListener("abort", cancel, { once: true });
  const dec = new TextDecoder();
  let buf = "";
  let ended = false;
  const take = (line: string) => {
    if (!line.trim() || stop.aborted) return;
    let msg: any = null;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg?.type === "done") ended = true;
    else if (msg?.type === "item") onItem(msg.item);
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        take(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
      }
    }
    take(buf);
    return ended || stop.aborted;
  } catch {
    return stop.aborted;
  } finally {
    stop.removeEventListener("abort", cancel);
  }
}
