// src/lib/bookClose.ts — S51 (Brad, 2026-12-28: "change the book writing
// instructions, we worked on tuning that out of the other lanes"): how the
// last sentence of a book's short text is asked for, in one place, for every
// writer of one: the search lane's prompt (built in the browser), a book
// asked for by name, the five under it and a replacement card (built on the
// server). Pure, both bundles.
//
// WHAT WAS WRONG, counted on the live app that day: 8 of 10 typed books
// closed "You'll catch yourself…", 19 of 20 search closes told the reader
// what they'll do, and 15 of 15 under a typed book closed "Slow and cold,
// with…". The rule already said no two alike; its own model blurb closed on
// "You'll catch yourself", and a lone card has no set to differ from.
//
// So, as the other lanes were tuned: no ban list to dodge. The worn line is
// gone from every example, and each card is handed its own way in — by its
// place in the set, or by its title when it stands alone. A lone card's
// prompt holds that one way and no other.
//
// Each example is tied to its own made-up novel, because one that could sit
// on any book becomes the next worn line. Tried and thrown out: "for about a
// week" came back in three closes of four, "Two people can finish it the
// same weekend and not agree…" in ten of 76, and loose examples were copied
// whole three times in 36. Tied to a novel: none in 76. The one that still
// gets through is dropped by `unborrowed` below (charter §2.12).

type Entry = { opens: string; novel: string; like: string };

export const BOOK_ENTRIES: Entry[] = [
  {
    opens: "a moment in the story, and the state it puts you in",
    novel: "a hotel's night auditor",
    like: "By the third check-in you're reading the margins, not the page.",
  },
  {
    opens: "an ordinary thing the story has changed, afterwards",
    novel: "a drowned harbormaster",
    like: "His yellow raincoat ruins yellow raincoats.",
  },
  {
    opens: "the pace, as an honest steer",
    novel: "a murder on a car ferry",
    like: "Sixty pages of tide tables before the first body, and the tide tables turn out to be the good part.",
  },
  {
    opens: "the clock or the house, and what the book does to it",
    novel: "a lighthouse keeper's last winter",
    like: "The lamp by the bed outlasts the one on the rock.",
  },
  {
    opens: "the argument it starts",
    novel: "a contested will",
    like: "The mother knew, or she didn't; the table splits before dessert.",
  },
];

const RIGHT =
  "A hotel night auditor finds the same guest checked into three rooms under three different names — every registration card in the guest's own handwriting. When she pulls the security tape, all three check-ins happen at the same minute. The timestamps get checked on paper, twice, against the auditor's own math.";

const N = BOOK_ENTRIES.length;

// Where a set (by its search) or a lone card (by its title) starts, so two
// searches don't both open on the same way in.
export function bookEntryFor(seed: string): number {
  let h = 0;
  const s = seed.trim().toLowerCase();
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % N;
}

// The close rules for `count` cards, the first taking entry `from`.
export function bookCloseRules(count: number, from: number): string {
  const at = (i: number) => BOOK_ENTRIES[(((from + i) % N) + N) % N];
  const way = (e: Entry) => `${e.opens} — for a novel about ${e.novel}: '${e.like}'`;
  const first = "Its first words are that thing itself, not 'You'; 'you' further in is fine, 'the reader' never is. 'Catch yourself' and 'find yourself' are worn out: say what happens instead.";
  const entry =
    count <= 1
      ? `- THE ENTRY: this close opens on ${way(at(0))} ${first}`
      : `- VARY THE ENTRY: within a set, no two closes open the same way. Each item's close opens on its own thing, by its place in the list (made-up novels, close only):\n` +
        Array.from({ length: Math.min(count, N) }, (_, i) => `  - item ${i + 1}${count > i + N ? ` (and ${i + N + 1})` : ""} opens on ${way(at(i))}`).join("\n") +
        `\n  ${first}`;
  return `- Sentence 3 — THE SIMULATION CLOSE: put the reader inside the reading — what being in this book actually feels like, the state it leaves behind, or what it does to the rest of the week. Concrete and title-specific: it names something a reader of THIS book does, feels, or argues about — never the book's qualities in the abstract, never how it is written or narrated. One breath, one picture, twenty words at most. An honest steer is a SUCCESS. Never a rating, never a person-type, never a mood-word inventory.
${entry}
- See how each example is made of its own novel's things and would be nonsense on any other book. Yours is made of THIS book's things, in words no example uses.
- HABITAT: the scheduling formulas — 'One for...', 'Save it for...', 'Best on...', 'when you're ready for...', 'when you want to...' — are the LONG tier's job, BANNED in short. The split: short's last line = the reading from INSIDE it (what it feels like, what it leaves behind); long's sentence 3 = WHEN to put it on the calendar. The close names the reader's state, never the occasion.
- FINAL GATE for sentence 3, before you return: reread it — if the same sentence could close half the category's titles, it FAILS; rewrite it from what only THIS title does to the person reading.
- Sentences 1 and 2 each end on a concrete noun or stake; sentence 3 ends hard — no trailing clause.
- RIGHT (fictional title, full blurb): '${RIGHT}'
- WRONG (same shape of title): 'A hotel employee uncovers a mysterious situation, resulting in a tense investigation. A gripping thriller that keeps you guessing until the end. A must-read for mystery lovers.' (two banned constructions; the close slot filled with the rating register and a person-type; nothing only this title owns)`;
}

// The search prompt's sample of a book's short text.
export const BOOK_CLOSE_SAMPLE = "then the simulation close — the reading from inside it, opening as its place in the list says.";

// A card's text is prose. When the writer runs out of real books it can hand
// back "Placeholder" or "Skip." in a card's shape (seen twice on one search,
// 2026-12-28): that's a pick it didn't have, so no card.
export const isBlurb = (text: string): boolean => text.trim().split(/\s+/).length >= 4;

const words = (t: string) => t.toLowerCase().replace(/[\u2018\u2019']/g, "").match(/[a-z0-9]+/g) ?? [];
const RUN = 6;
const runs = (t: string): string[] => {
  const w = words(t);
  return w.slice(0, Math.max(0, w.length - RUN + 1)).map((_, i) => w.slice(i, i + RUN).join(" "));
};
const OURS = new Set([...BOOK_ENTRIES.map((e) => e.like), RIGHT].flatMap(runs));

// A line of the instructions never ships as a line about a book: a sentence
// that carries six of an example's words in a row is taken off the card.
export function unborrowed(text: string): string {
  const sentences = text.match(/[^.!?]+[.!?]+["'\u2019\u201D)]*(\s|$)|[^.!?]+$/g) ?? [];
  const kept = sentences.filter((s) => !runs(s).some((r) => OURS.has(r)));
  if (kept.length === sentences.length) return text;
  console.warn("[book-close] a line of our own examples was dropped");
  return kept.map((s) => s.trim()).join(" ");
}
