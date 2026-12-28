// src/lib/bookVoice.ts — S46 (Brad, 2026-12-24): the card of a book asked
// for by name. It had the photo lane's older writer (a two-sentence
// profile, then an "axis" paragraph against named neighbors). It now has
// the voice every Books search card already has: tell the story.
//
// THE RULES BELOW ARE NOT NEW TEXT. They are the search lane's own lines
// (buildAIPrompt in src/engine/rekomendrEngine.ts, the branch with nothing
// to compare to), copied word for word because that prompt is built in the
// browser and this one on the server. scripts/validate-s46-book-voice.cjs
// fails if either copy moves without the other. Voice work changes both.
//
// Only the framing around them (what is being asked, the JSON shape, and
// READING_NOTE) is this file's own.

import { jsonText, llmCall } from "./llm";
import { parseWithRetry } from "./parseRetry";
import { fixArticles } from "./articles";

export const SHORT_RULES = `- For Movies, TV Shows, and Books: short is exactly three sentences, one job each — EQUAL care on all three; no sentence is the garnish.
- THE PRIME RULE, all three sentences: TELL THE STORY — never a summary OF the story. The blurb tells me the story; it never tells me about it. The premise's own specifics — numbers, deadlines, objects, places — appear in the sentences themselves; if the premise has a number or a named rule, it appears VERBATIM ('45 days', 'chosen the lobster' — never 'a time limit', 'an animal of their choosing').
- RIGHT vs WRONG (same fictional premise told twice — the story vs a summary of it):
  - RIGHT: 'A parking-garage attendant finds a sedan on level three with a ticket stub dated ten years ago — and 72 hours to return it before the garage's annual audit.'
  - WRONG: 'An attendant grapples with a mysterious vehicle and navigates the strange rules of his garage.' (summary verbs; the stub, the ten years, and the 72 hours — the story's own specifics — all gone)
- Sentence 1 — THE SETUP: a CHARACTERIZED role — a vivid description that sets the tone ('an insurance lawyer who has never lost', 'a wedding DJ who hates music', 'a couple eager to buy their first home'), NEVER a proper name (names mean nothing to someone who hasn't seen it), never a bare 'a man'/'a woman' — then the concrete premise only this title has. A topic is not a premise: the 'Explores/Delves into/Capturing [topic]' register is banned in any form.
- Sentence 2 — THE COMPLICATION: what goes wrong, what's at stake, the turn that makes the setup a story — drawn from the SETUP only, never the twist or the ending. If the hook needs the twist, you chose the wrong sentence; hook from the premise instead.
- Sentence 3 — THE SIMULATION CLOSE: put the reader inside the night — what watching this actually feels like, the state it leaves you in, or what you'll catch yourself doing after. Concrete and title-specific: it names something a viewer of THIS title does, feels, or argues about — never the film's qualities in the abstract. An honest steer is a SUCCESS. Never a rating, never a person-type, never a mood-word inventory.
- VARY THE ENTRY: within a set, no two closes open the same way — different first words, different shapes. Three shapes, equally right (fictional titles, close only):
  - the state it puts you in: 'By the third check-in you're watching the corners of the frame, not the middle.'
  - the aftermath: 'The kind you're still arguing about at breakfast — starting with whether the mother knew.'
  - the honest steer: 'Slow on purpose — the good slow; if you need a chase by minute twenty, this isn't that night.'
- HABITAT: the scheduling formulas — 'One for...', 'Save it for...', 'Best on...', 'when you're ready for...', 'when you want to...' — are the LONG tier's job, BANNED in short. The split: short's last line = the night from INSIDE it (what watching feels like, what it leaves behind); long's sentence 3 = WHEN to put it on the calendar. The close names the viewer's state, never the occasion.
- FINAL GATE for sentence 3, before you return: reread it — if the same sentence could close half the category's titles, it FAILS; rewrite it from what only THIS title does to the person watching.
- Sentences 1 and 2 each end on a concrete noun or stake; sentence 3 ends hard — no trailing clause.
- RIGHT (fictional title, full blurb): 'A hotel night auditor finds the same guest checked into three rooms under three different names — every registration card in the guest's own handwriting. When she pulls the security tape, all three check-ins happen at the same minute. You'll catch yourself pausing on the timestamps, checking the auditor's math against your own.'
- WRONG (same shape of title): 'A hotel employee uncovers a mysterious situation, resulting in a tense investigation. A gripping thriller that keeps you guessing until the end. A must-watch for mystery lovers.' (two banned constructions; the close slot filled with the rating register and a person-type; nothing only this title owns)`;

export const BANNED_REGISTER = `BANNED REGISTER — applies to every sentence of short and long:
- Trailing endings: 'leading to...' in any form ('leading to unexpected notoriety', 'leading to humorous and poignant situations'), 'resulting in...' in any form ('resulting in a tense hostage situation'), '[anything] ensues' ('hilarity ensues', 'chaos ensues'), 'amidst the chaos', 'nothing will ever be the same', 'a journey of self-discovery'.
- Review-speak and person-types: 'heartwarming', 'a journey of', 'refreshing take', 'must-watch', 'a rollercoaster', 'keeps you on the edge of your seat', 'perfect for', 'fans of', 'those who enjoy', 'explores themes of', 'a testament to', 'resonates', 'ideal for', 'great for', 'lingers long after', 'stays with you', opening with 'The story of...'.
- Summary verbs, ANY sentence: 'grapples with', 'navigates', 'faces', 'struggles with', 'deals with', 'comes to terms with' — and the abstract-verdict cousins 'examines/challenges/explores/celebrates/bends/probes/embraces' + any abstraction ('challenges the very idea of connection', 'probes the nature of intimacy', 'embraces wildness and danger'). A summary verb + an abstraction is a book report about the story, never the story.
- Mechanism words: 'this lane', 'the shelf', 'your search' — prompt vocabulary, never prose; the reader must never see the plumbing.
- DELETION TEST, applied before you return: if a phrase could describe half the titles in this category, delete it and write something only this title earns. If nothing survives, you chose the wrong sentence.`;

export const LONG_RULES = `- long is EXACTLY 3-4 sentences, one job each:
  - Sentence 1: the world and the concrete situation the setup drops you into — specifics only this title has.
  - Sentence 2: the texture — pace, tone, and one vivid element (a performance, a setting, a running device) named concretely.
  - Sentence 3: the viewing situation it wins, and it MUST be phrased as a situation, not a suitability claim — start it with 'One for...', 'Save it for...', or 'Best on...' ('One for a solo weeknight', 'Save it for a slow Sunday'). NEVER 'perfect/ideal/great/made for', never a type of person ('fans of...', 'those who enjoy...'). This closing formula belongs to long ALONE — short's last line NEVER uses it.
  - Optional sentence 4: the honest going-in warning — texture a trailer won't admit (slow burn, talky, violent) — and never a restatement of short's last line.
- long must DEEPEN the angle short established — never paraphrase or re-say short in different words.
- long never repeats short's close: the split is clean — short's last line puts you inside the night (what watching it feels like, what it leaves behind); long's sentence 3 says WHEN to watch it ('One for...', 'Save it for...'); long's optional sentence 4 is the going-in warning only.
- NO SPOILERS in long: setup only, never a twist, a turn, or an ending.
- RIGHT (fictional title, for shape only): 'A night-shift tollbooth operator starts finding handwritten confessions taped inside returned toll baskets and becomes obsessed with identifying the writers. It moves slowly and quietly, most of it shot inside the booth, carried by one wary, wordless lead performance. One for a solo weeknight when you want something small that sticks. It goes long stretches with no dialogue at all — and trusts you to sit in them.'
- WRONG (same shape of title): 'A heartwarming journey of connection that explores themes of loneliness. A refreshing take on the mystery genre, perfect for fans of slow cinema. A must-watch that resonates long after.' (could describe five hundred films; three banned constructions; names nothing this title owns)`;

const PLAIN = `- write in plain English, like a smart human curator.
- avoid critic language, film-school jargon, and review-speak.`;

// The rules were written for films and are shared with books.
const READING_NOTE = "- This is a book: where a rule says watching, a viewer or the night, it means reading, a reader and the time spent with it.";

const NEVER_GUESS = (key: string) =>
  `- Use only what you know of this exact book. If you don't know it, return "${key}": "" — never guess a premise.`;

export const BOOK_SHORT_PROMPT = `You are Rekomendr. The user asked for one book by name. Write the short text on its card.

Rules:
${SHORT_RULES}
${READING_NOTE}
${NEVER_GUESS("short")}

${BANNED_REGISTER}
${PLAIN}

Return JSON only: { "short": string }`;

export const BOOK_LONG_PROMPT = `You are Rekomendr. The user is reading one book's card and tapped Show details. Its short text is below; write the long text that follows it.

Rules:
${LONG_RULES}
${READING_NOTE}
${NEVER_GUESS("long")}

${BANNED_REGISTER}
${PLAIN}

Return JSON only: { "long": string }`;

const schemaFor = (key: "short" | "long") => ({
  type: "object",
  properties: { [key]: { type: "string" } },
  required: [key],
  additionalProperties: false,
});

async function write(key: "short" | "long", system: string, user: string): Promise<string | null> {
  const call = () => llmCall({ step: "lines", temperature: 0.7, maxTokens: 500, system, user, schema: schemaFor(key) });
  const read = await parseWithRetry(`book-${key}`, {}, call, call, (t) => JSON.parse(jsonText(t)));
  const text = read.ok ? (read.value as Record<string, unknown> | null)?.[key] : null;
  return typeof text === "string" && text.trim() ? fixArticles(text.trim()) : null;
}

const named = (name: string, author?: string | null) => `Book: ${name}${author ? `\nAuthor: ${author}` : ""}`;

// Null = nothing usable came back, or the model doesn't know the book. A
// named service failure (out of credit, busy) is thrown, as everywhere.
export const writeBookShort = (name: string, author?: string | null) => write("short", BOOK_SHORT_PROMPT, named(name, author));

export const writeBookLong = (name: string, short: string) => write("long", BOOK_LONG_PROMPT, `${named(name)}\nIts short text: ${short}`);
