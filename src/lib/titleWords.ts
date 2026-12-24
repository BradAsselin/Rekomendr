// src/lib/titleWords.ts — S48: are the typed words just a title, typed the
// way people type? Pure, both bundles.
//
// The title check needs the name as TMDb spells it, so "ted laso", "curb"
// and "only murders" (Curb Your Enthusiasm, Only Murders in the Building)
// opened nothing on the TV bar. The mood parse, which runs beside it, had
// the right title every time. This is the gate between them: that title
// opens as the card only when EVERY typed word is one of its words, give or
// take a slip of the finger. One word that isn't ("like Ted Lasso but
// darker") and it stays a reference, as before.

import { askedCategory } from "./askedCategory";
import { normalizeTitle } from "./tmdbVerify";
import { dropSeason, isGenreOrMood, typedKey } from "./tmdbMedia";

const FILLER = new Set("the a an of and in to on at movie film show tv series season seasons".split(" "));

// Edit distance with neighbouring letters swapped counting as one slip.
export function slips(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

const allowed = (n: number) => (n >= 7 ? 2 : n >= 4 ? 1 : 0);
const sameLetters = (a: string, b: string) => a.length >= 4 && a.length === b.length && Array.from(a).sort().join("") === Array.from(b).sort().join("");
const near = (typed: string, word: string) =>
  typed === word || (allowed(typed.length) > 0 && word.length >= 4 && slips(typed, word) <= allowed(typed.length)) || sameLetters(typed, word);

const wordsOf = (t: string) => normalizeTitle(t).split(" ").filter(Boolean).map(typedKey);

export function typedIsTitle(typed: string, title: string): boolean {
  if (!typed.trim() || !title.trim() || isGenreOrMood(typed)) return false;
  if (typedKey(typed) === typedKey(title)) return true;
  if (askedCategory(typed)) return false; // "a scary movie" asks for one
  const said = wordsOf(dropSeason(typed));
  const name = wordsOf(title);
  // The title's words, and neighbours run together ("et", "spiderman").
  const joined = name.flatMap((_, i) => [2, 3, 4].map((n) => name.slice(i, i + n).join("")));
  const real = said.filter((w) => !FILLER.has(w));
  if (real.length === 0) return false;
  return real.every((w) => name.some((n) => near(w, n)) || joined.includes(w));
}
