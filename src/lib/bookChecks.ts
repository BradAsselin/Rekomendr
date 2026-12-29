// src/lib/bookChecks.ts — S52, server side: the real-book check
// (openLibrary.ts, isRealBook), run while the model is still writing.
//
// A pick takes about three seconds to write, and its title and author are
// the first words of it; the answer takes about one. So each title is asked
// about the moment it's there, and by the time its card is finished the
// verdict is normally in: nobody waits for it.
//
// A slow answer holds a finished card this long and no longer (charter
// §2.11). With no answer the card goes up: nearly every pick is a real book,
// and a book site having a bad day must not empty the lane. That is where
// this differs from TMDb's check on films, which refuses what it can't find.

import { isRealBook } from "./openLibrary";

export const HOLD_MS = 2500;

// The title and author of a pick still being written, once both are there.
// Snap-lane picks call the title "name".
// (Regex literals on purpose: the production minifier breaks ones built from
// constant strings, S49.)
const TITLE = /"(?:title|name)"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const AUTHOR = /"author"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const field = (partial: string, re: RegExp): string | null => {
  const m = partial.match(re);
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`);
  } catch {
    return null;
  }
};

export class BookChecks {
  private asked = new Map<string, Promise<boolean | null>>();
  private last = "";

  private ask(title: string, author: string | null): Promise<boolean | null> {
    const key = `${title.trim().toLowerCase()}|${(author ?? "").trim().toLowerCase()}`;
    let answer = this.asked.get(key);
    if (!answer) {
      answer = isRealBook(title, author).catch(() => null);
      this.asked.set(key, answer);
    }
    return answer;
  }

  // Called with the unfinished pick's text as it grows.
  peek(partial: string | null) {
    if (!partial) return;
    const title = field(partial, TITLE);
    const author = title ? field(partial, AUTHOR) : null;
    if (!title || !author) return;
    const now = `${title}|${author}`;
    if (now === this.last) return;
    this.last = now;
    void this.ask(title, author);
  }

  // The verdict on a finished pick.
  async verdict(title: unknown, author: unknown): Promise<boolean | null> {
    if (typeof title !== "string" || !title.trim()) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((r) => {
      timer = setTimeout(() => r(null), HOLD_MS);
    });
    const real = await Promise.race([this.ask(title, typeof author === "string" ? author : null), late]);
    clearTimeout(timer);
    if (real === false) console.warn("[real-book] not a book — dropped", { title: title.slice(0, 120), author: typeof author === "string" ? author.slice(0, 80) : null });
    else if (real === null) console.info("[real-book] no answer — shown unchecked");
    return real;
  }

  // A finished set: the real ones, in order.
  async keep<T>(picks: T[], of: (p: T) => { title: string; author?: string | null }): Promise<T[]> {
    const verdicts = await Promise.all(picks.map((p) => this.verdict(of(p).title, of(p).author)));
    return picks.filter((_, i) => verdicts[i] !== false);
  }
}
