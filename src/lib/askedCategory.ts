// src/lib/askedCategory.ts — S48 (Brad, 2026-12-24: "fix the books
// search"). Pure, both bundles.
//
// The words can name what they want: "books about the sea" typed on the
// Movies bar means books, whatever the bar says. Movies, TV and wine words
// already moved the bar when the mood parse placed them (voiceMood.ts);
// Books had no such word, so that search came back with films.
//
// The rule reads only the thing ASKED FOR, never a word in passing:
//   - in front, joined to what it's about: "books about…", "a novel set
//     in…", "movies based on books" (movies), "wine for steak";
//   - at the end, as the thing itself: "beach reads", "scary movies",
//     "a good book", "sweet red wine";
//   - "something to read".
// Titles are checked first (the callers run this only when the words name
// no title), so Green Book, The Book of Eli and Home Movies still open.

export type AskedCategory = "Movies" | "TV Shows" | "Books" | "Wine";

const LEAD =
  "(?:(?:please|can you|could you|i(?:'?m| am)?|we|want|wants|need|looking|look|in|the|mood|for|find|show|give|get|recommend|suggest|me|us|to|read|watch|drink|got|have|any|some|a|an|other|more|few|couple|of|really|just|like|would|do|you)\\s+)*?";
const ADJ = "(?:[a-z0-9'&-]+\\s+){0,3}";
const JOIN =
  "(?:about|by|like|set|with|without|for|on|in|from|where|that|which|who|similar|under|based|to|written|starring|as|featuring|involving|around|at|over|than|between|when|during|if|made)\\b";

const FRONT: [AskedCategory, string][] = [
  ["Books", "audio ?books?|books?|novels?|memoirs?|biograph(?:y|ies)|autobiograph(?:y|ies)|page[- ]turners?|cookbooks?"],
  ["Movies", "movies?|films?|flicks?"],
  ["TV Shows", "(?:tv |television )?(?:shows?|series)|sitcoms?|mini-?series|docuseries"],
  ["Wine", "wines?"],
];
const END: [AskedCategory, string][] = [
  ["Books", "(?:audio ?)?books|novels|memoirs|biographies|autobiographies|reads|page[- ]turners|cookbooks"],
  ["Movies", "movies|films|flicks"],
  ["TV Shows", "(?:tv |television )?(?:shows|series)|sitcoms|mini-?series|docuseries"],
  ["Wine", "wines?"],
];
const END_ONE: [AskedCategory, string][] = [
  ["Books", "(?:audio ?)?book|novel|memoir|biography|read|page[- ]turner|cookbook"],
  ["Movies", "movie|film|flick"],
  ["TV Shows", "(?:tv |television )?(?:show|series)|sitcom"],
];

const front = FRONT.map(([c, n]) => [c, new RegExp(`^${LEAD}${ADJ}(?:${n})\\s+${JOIN}`, "i"), new RegExp(`\\b(?:${n})\\s+${JOIN}`, "i")] as const);
const end = END.map(([c, n]) => [c, new RegExp(`(?:^|\\s)(?:${n})$`, "i")] as const);
const endOne = END_ONE.map(([c, n]) => [c, new RegExp(`(?:^|\\s)(?:an?|another|one|good|great|new)\\s+${ADJ}(?:${n})$`, "i")] as const);

export function askedCategory(raw: string): AskedCategory | null {
  const text = (raw ?? "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[.!?,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text.length > 200) return null;
  if (/\b(?:something|anything|what|what's good) to read\b/.test(text)) return "Books";
  // In front: the first such noun in the sentence is the one asked for
  // ("movies about writing books").
  const hits = front
    .filter(([, whole]) => whole.test(text))
    .map(([c, , noun]) => ({ c, at: text.search(noun) }))
    .sort((a, b) => a.at - b.at);
  if (hits.length) return hits[0].c;
  for (const [c, re] of end) if (re.test(text)) return c;
  for (const [c, re] of endOne) if (re.test(text)) return c;
  return null;
}
