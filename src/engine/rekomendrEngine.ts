/* ------------------------------------------------------------------
   Rekomendr Engine – V1 Magic Hybrid
   - Pool / Deer Trails for the Play button (the sole mode:pool surface)
   - Full AI generation for discovery mode
   - Intent persistence so AI follows the user's path
   - +MoreLikeThis is a deliberate act: always AI, and it flips the
     category session to AI mode; thumbs backfill follows session mode
   - AI failures surface honestly — no silent fail-open to the pool

   Philosophy:
   - Play button = fast, deterministic, safe
   - Any deliberate act = full AI discovery
   - Once AI mode is active for a category, refinements stay AI-driven
     (pool returns only via another Play press)
------------------------------------------------------------------- */

import { getTop5FromDeck } from "./deckSelector";
// movieProfileScorer is LIVE, not an orphan: rankMovieCandidates orders
// every fresh AI set (getTop5FromEngine) and the pool backfill's candidate
// slice (getBackfillRek) against the household profile. Its former twin,
// buildMoviePrompt.ts, had zero importers and was retired in Session 0.
import { rankMovieCandidates } from "./movieProfileScorer";
import { readServiceFailure, isAIServiceError } from "../lib/aiServiceError";
import { getAnonymousClientId } from "../lib/clientId";
import { shortSynopsis } from "../lib/synopsis";
import { dropComparingSentences } from "../lib/standaloneLine";
import { extractJsonArray } from "../lib/jsonArray";
import { fixArticles } from "../lib/articles";
import { BOOK_CLOSE_SAMPLE, bookCloseRules, bookEntryFor, isBlurb, unborrowed } from "../lib/bookClose";
import { isItemStream, readItemStream } from "../lib/itemStream";
// S1.5 — the real-title guard. Movies/TV only; the lookup itself lives
// server-side (TMDB_API_KEY never reaches the browser, and this engine
// runs in the browser).
import {
  verifyTitlesViaApi,
  verifiedKindForCategory,
  verifyKey,
} from "../lib/titleVerification";

/**
 * Feature flag
 * true  = Starter Decks (Deer Trails) for pool mode
 * false = always skip decks and use fallback pool logic
 */
const USE_DEER_TRAILS = true;

/* ------------------------------------------------------------------
   TYPES
------------------------------------------------------------------- */
export interface Rek {
  id: number;
  // S12b — slot-recipe cards (TMDb pools): which slot, TMDb's id, and the
  // go-to the card's line compares against ("vs. your Lioness: …").
  slot?: string;
  tmdbId?: number;
  vsGoTo?: string | null;
  // S24a — the card's own text before a "Compare to" line replaced it
  // (an AI search's five get lines in place; clearing puts this back).
  baseShort?: string;
  title: string;
  year: number;
  short: string;
  long: string;
  trailerUrl?: string;
  genre?: string;
  isFavorite?: boolean;
  vibeTags?: string[];
  tier?: "T1" | "T2" | "T3";
  // S1 — the freshness slot's quiet marker. Set ONLY when the slot landed
  // on a title the user actually liked before ("You liked this in July.").
  // A canon or merely-familiar freshness pick carries no marker: the
  // marker is a memory receipt, not a badge for the slot.
  // Charter §7 call #2, marked: DEFAULT — a quiet grey line.
  resurfacedNote?: string;
  // S15 — a streaming-screen card: its commitment and where it is
  // ("2h 10m", "on Netflix"), and "Start with this one" on the best match.
  facts?: string[];
  screenNote?: string;
  // S17 — TMDb's poster path for the card's thumbnail (null = none; the
  // card shows a neutral placeholder). AI-search reks get it, and their
  // tmdbId, from the real-title check's match.
  posterPath?: string | null;
  // S42 — a book card's cover (Open Library's full URL; null = none, the
  // poster placeholder shows). Unset until the lookup answers.
  coverUrl?: string | null;
}

export type Category = "Movies" | "TV Shows" | "Books" | "Wine";
type IntentMode = "pool" | "ai";

type Intent = {
  category: Category;
  clarifier: string;
  text: string;
  // The active vibe (picker string) — a TONE INSTRUCTION on the genre
  // subject, never a keyword. Rides its own query segment (vibe:), so it
  // can never collide with the user's typed text.
  vibe: string | null;
  mode: IntentMode;
};

/* ------------------------------------------------------------------
   FEATURE TOGGLES / CONSTANTS
------------------------------------------------------------------- */
const MAX_AI_ITEMS = 6;
// Backfill keeps only the first unseen item. The old narrow ask (2) starved
// tight lanes ("crime"): the seen-filter routinely ate the whole batch and
// the slot silently stayed empty (RC-3). This is the KEEP count, not the
// ask — under exclusion pressure the actual request is sized up by
// sizedAsk in generateAIReks (the marked cull zeroed out a raw 5-ask the
// same way RC-3's narrow ask starved on the seen-filter).
const MAX_AI_BACKFILL_OPTIONS = 5;

// S1 — "next shelf down" pressure gate. Below this many marked titles
// (likes + dislikes, this category) a search is COLD and the prompt asks
// for the app's best picks; at or above it the user has genuinely covered
// the obvious ground for this line and the down-shelf instruction comes
// back. 12 is roughly two or three worked sessions in one category — a
// judgement call, not a measurement, and deliberately one named constant
// so Brad can re-mark it from the log without a code read.
const SHELF_PRESSURE_THRESHOLD = 12;

// S1 — the freshness slot's position in the five, 1-based.
// Charter §7 call #1, marked: DEFAULT — position 3 of 5.
const FRESHNESS_SLOT_POSITION = 3;

// How many candidates the freshness generation asks for. It needs only
// one, but the winner can collide with a title the main set already
// shipped, so it asks for a small spread and takes the first survivor.
const FRESHNESS_ASK = 3;

/* ------------------------------------------------------------------
   SESSION-LEVEL MEMORY
------------------------------------------------------------------- */
const sessionSeenByCategory: Record<Category, Set<string>> = {
  Movies: new Set(),
  "TV Shows": new Set(),
  Books: new Set(),
  Wine: new Set(),
};

function getSessionSeen(category: Category): Set<string> {
  return sessionSeenByCategory[category];
}

// sessionSeen stores normalized (trimmed, lowercased) title keys — always
// add and check through seenKey so formatting differences between AI-generated
// and pool titles can't slip an already-shown title back through.
// deckSelector (normalizeTitle) mirrors this normalization.
function seenKey(title: string): string {
  return (title ?? "").trim().toLowerCase();
}

// S12b — titles shown by the slot recipe (TMDb pools, outside this engine)
// join the session's seen set, so no AI path (backfill, MLT, a typed
// search) can re-serve one this visit. The page also seeds it from the
// visit's sessionStorage list on load.
export function noteSessionSeen(category: string, titles: string[]): void {
  const { category: c } = parseRawQuery(`${category}||`);
  const seen = getSessionSeen(c);
  for (const t of titles) if (t) seen.add(seenKey(t));
}

const lastIntentByCategory: Record<Category, Intent | null> = {
  Movies: null,
  "TV Shows": null,
  Books: null,
  Wine: null,
};

function setLastIntent(intent: Intent) {
  lastIntentByCategory[intent.category] = intent;
}

function getLastIntent(category: Category): Intent | null {
  return lastIntentByCategory[category] ?? null;
}

/* ------------------------------------------------------------------
   GENERATED ID HELPERS
------------------------------------------------------------------- */
let generatedIdCounter = -1;

function nextGeneratedId(): number {
  return generatedIdCounter--;
}

/* ------------------------------------------------------------------
   TIER PROGRESSION
------------------------------------------------------------------- */
type Tier = "T1" | "T2" | "T3";

function tierWeights(sessionSeenCount: number) {
  if (sessionSeenCount <= 10) return { T1: 0.7, T2: 0.3, T3: 0.0 };
  if (sessionSeenCount <= 35) return { T1: 0.2, T2: 0.7, T3: 0.1 };
  return { T1: 0.1, T2: 0.5, T3: 0.4 };
}

function pickTier(w: { T1: number; T2: number; T3: number }): Tier {
  const r = Math.random();
  if (r < w.T1) return "T1";
  if (r < w.T1 + w.T2) return "T2";
  return "T3";
}

function pickWithTierBias(args: {
  candidates: Rek[];
  sessionSeenCount: number;
}): Rek | null {
  const { candidates, sessionSeenCount } = args;
  if (!candidates.length) return null;

  const weights = tierWeights(sessionSeenCount);
  const preferred = pickTier(weights);

  const tiered = candidates.filter((r) => r.tier === preferred);
  const bucket = tiered.length > 0 ? tiered : candidates;
  return bucket[Math.floor(Math.random() * bucket.length)] ?? null;
}

/* ------------------------------------------------------------------
   VIBE → TONE CLAUSE (tone on genre, never intersection)
   A vibe is a TONE INSTRUCTION applied to the genre subject — "crime
   played for laughs" (The Nice Guys, Game Night), never a second
   keyword the results must intersect (that overlap produced ONE rek
   in the field). Keyed by the picker string; the picker is category-
   scoped (VIBES_BY_CATEGORY in SearchBar), so wine clauses can never
   surface on media and vice versa. Names shared across categories
   (Dark & Twisty, Smart & Witty) share one medium-neutral clause.
   Unknown names fail soft: no tone line, lane-only behavior.
------------------------------------------------------------------- */
const TONE_BY_VIBE: Record<string, string> = {
  // Movies
  "Comfort Watch":
    "played warm and familiar — low stakes, rewatchable, gentle humor — not bleak, cruel, or anxiety-inducing",
  "Goofy / Silly Fun":
    "played for laughs — capers, buddy energy, bumbling schemers, absurd escalation — not grim or brooding",
  "Feel-Good Crowd Pleaser":
    "played big-hearted and winning — underdogs, warm ensembles, against-the-odds payoffs — not cynical or downbeat",
  "Smart & Witty":
    "played sharp and verbal — rapid-fire dialogue, verbal sparring, dry wit — not broad slapstick or solemn",
  "Romantic / Heartfelt":
    "played tender and sincere — longing, chemistry, earned emotional beats — not raunchy parody or cold irony",
  "Dark & Twisty":
    "played grim and serpentine — moral rot, unreliable surfaces, dread that tightens — not jokey or cozy",
  "Suspense / Edge-of-Seat":
    "played taut — ticking clocks, traps closing, held-breath set pieces — not leisurely or meandering",
  "Epic / Immersive":
    "played vast — sweeping scale, world-swallowing stakes, long-arc grandeur — not small-scale or contained",
  "Action / Adrenaline":
    "played kinetic — chases, set-piece momentum, physical stakes — not talky or static",
  "Thought-Provoking / Meaningful":
    "played weighty and probing — moral questions that linger, ideas over spectacle — not disposable or glib",
  "Weird / Offbeat":
    "played strange — left-field premises, tonal risk, cult sensibility — not conventional or safe",
  // Format constraint, not strictly tone — flagged in the plan review.
  "Documentary / Real Stories":
    "grounded in real events — documentaries or true-story tellings, actual people and stakes — not fictional inventions",
  // TV
  "Binge & Chill":
    "played easy and propulsive — episode-to-episode pull, low homework, comfortable momentum — not dense or demanding",
  "Comfort Rewatch":
    "played warm and familiar — ensemble hangouts, gentle stakes, episodes you can live inside — not harrowing or heavy",
  "Prestige Drama":
    "played serious and crafted — novelistic arcs, heavyweight performances, patient build — not disposable or campy",
  "Reality Escape":
    "played unscripted and moreish — competition or docusoap energy, personalities you pick sides on — not scripted drama",
  "Edge-of-Seat":
    "played taut — cliffhanger construction, traps closing, held-breath momentum — not leisurely or meandering",
  // Books (Can’t Put Down keeps the picker's curly apostrophe)
  "Can’t Put Down":
    "played propulsive — short chapters, hooks that yank, one-more-page construction — not meandering or ornamental",
  "Thought-Provoking":
    "played weighty and probing — ideas that linger, moral questions over plot candy — not disposable or glib",
  "Comfort Read":
    "played warm and familiar — gentle stakes, beloved-shelf feel, prose that soothes — not harrowing or bleak",
  // Wine (wine-only by picker scoping; "played" reads as palate register)
  "Crisp & Dry":
    "lean and bone-dry — high acid, citrus and mineral, unoaked — not rich, buttery, or sweet",
  "Easy Sipper":
    "easygoing — soft tannins, smooth fruit, no-decoder-ring drinking — not tannic, oaky, or hot with alcohol",
  "Special Occasion":
    "built to impress — structured, cellar-worthy, worth-the-splurge bottles — not everyday quaffers",
  "Bright & Fresh":
    "vivid and zesty — snappy acidity, fresh fruit, lift — not heavy, jammy, or flat",
  "Rich & Cozy":
    "plush and warming — full body, dark fruit, round texture — not lean, sharp, or austere",
};

// S49 — a vibe as words for the wine engine: "Easy Sipper (easygoing — …)".
export function vibeInWords(vibe: string | null | undefined): string | null {
  const v = (vibe ?? "").trim();
  if (!v) return null;
  const tone = TONE_BY_VIBE[v];
  return tone ? `${v} (${tone})` : v;
}

// The single tone line every path (fresh search, backfill, MLT) appends
// when a vibe is active — the mapping lives HERE only, never copied per
// path. Unknown vibe → null (fail-soft, lane-only behavior).
function toneLineForVibe(
  vibe: string | null | undefined,
  subject: string
): string | null {
  const clause = vibe ? TONE_BY_VIBE[vibe] : undefined;
  if (!clause) return null;
  return `Tone instruction: the subject stays ${subject}; play it ${clause}. Tone shapes HOW the subject is played — never a second keyword to intersect with.`;
}

/* ------------------------------------------------------------------
   NORMALIZATION HELPERS
------------------------------------------------------------------- */
function normalize(list: Rek[]): Rek[] {
  return list.map((r) => ({
    ...r,
    isFavorite: r.isFavorite ?? false,
    trailerUrl:
      r.trailerUrl ||
      `https://www.youtube.com/results?search_query=${encodeURIComponent(
        `${r.title} trailer`
      )}`,
  }));
}

/* ------------------------------------------------------------------
   QUERY PARSE
   Rule:
   - Pool is opt-in only: the Play button is the sole surface that tags
     mode:pool. Anything else — tagged mode:ai or untagged — routes to
     AI discovery, so nothing can drift into the canned pool.
------------------------------------------------------------------- */
function parseRawQuery(rawQuery: string): {
  category: Category;
  clarifier: string;
  text: string;
  vibe: string | null;
  context: string;
  mode: IntentMode;
} {
  const q = (rawQuery ?? "").trim();
  const parts = q.includes("||") ? q.split("||") : q.split("|");

  const rawCategory = (parts[0] ?? "Movies").trim();
  const clarifier = (parts[1] ?? "").trim();
  const text = (parts[2] ?? "").trim();
  const maybeMode = (parts[3] ?? "").trim().toLowerCase();
  // Segment 5: the vibe channel ("vibe:Goofy / Silly Fun"). Its own slot
  // so it can never ride the PRIMARY-signal text slot again — that was
  // the intersection bug. Absent on every non-vibe query.
  const rawVibe = (parts[4] ?? "").trim();
  const vibe = rawVibe.toLowerCase().startsWith("vibe:")
    ? rawVibe.slice(5).trim() || null
    : null;

  const mode: IntentMode = maybeMode === "mode:pool" ? "pool" : "ai";

  const c = rawCategory.toLowerCase();
  let category: Category = "Movies";
  if (c === "tv" || c === "tv shows" || c === "tv show") category = "TV Shows";
  if (c === "books" || c === "book") category = "Books";
  if (c === "wine" || c === "wines") category = "Wine";

  const context = [
    `Vertical: ${category}`,
    clarifier ? `Lane/Clarifier: ${clarifier}` : "",
    text ? `User text: ${text}` : "",
    toneLineForVibe(vibe, clarifier || category) ?? "",
    `Mode: ${mode}`,
  ]
    .filter(Boolean)
    .join(" | ");

  return { category, clarifier, text, vibe, context, mode };
}

/* ------------------------------------------------------------------
   FETCH FULL POOL
------------------------------------------------------------------- */
async function fetchPool(category: string): Promise<Rek[]> {
  const c = (category || "").trim().toLowerCase();
  const canonical =
    c === "tv shows" || c === "tv show"
      ? "TV"
      : c === "tv"
      ? "TV"
      : c === "movies"
      ? "Movies"
      : c === "books"
      ? "Books"
      : c === "wine" || c === "wines"
      ? "Wine"
      : "Movies";

  const url = `/api/recs?category=${encodeURIComponent(canonical)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch reks pool (${canonical})`);
  return (await res.json()) as Rek[];
}

/* ------------------------------------------------------------------
   ROBUST GENRE TOKENIZATION
------------------------------------------------------------------- */
function tokensFromGenre(genre?: string): string[] {
  return (genre ?? "")
    .toLowerCase()
    .replace(/[•|/]+/g, ",")
    .replace(/\s*&\s*/g, ",")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------
   CLARIFIER FILTER / TEXT FILTERS
------------------------------------------------------------------- */
function applyClarifierFilter(pool: Rek[], clarifier: string): Rek[] {
  const c = (clarifier || "").trim().toLowerCase();
  if (!c) return pool;

  const filtered = pool.filter((r) => tokensFromGenre(r.genre).includes(c));
  return filtered.length >= 5 ? filtered : pool;
}

function tokenizeText(s: string): string[] {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function matchesTextIntent(rek: Rek, tokens: string[]): boolean {
  if (!tokens.length) return true;

  const hay = [
    rek.title,
    String(rek.year ?? ""),
    rek.genre ?? "",
    rek.short ?? "",
    rek.long ?? "",
    Array.isArray(rek.vibeTags) ? rek.vibeTags.join(" ") : "",
  ]
    .join(" ")
    .toLowerCase();

  return tokens.some((t) => hay.includes(t));
}

function applyIntentFilters(pool: Rek[], intent: Intent | null): Rek[] {
  if (!intent) return pool;

  if (intent.clarifier) {
    return applyClarifierFilter(pool, intent.clarifier);
  }

  return pool;
}

/* ------------------------------------------------------------------
   COHESION HELPERS
------------------------------------------------------------------- */
function tokenize(s: string): string[] {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function rekTokens(r: any): Set<string> {
  const parts: string[] = [];
  if (r?.title) parts.push(r.title);
  if (r?.genre) parts.push(r.genre);
  if (Array.isArray(r?.vibeTags)) parts.push(r.vibeTags.join(" "));
  return new Set(tokenize(parts.join(" ")));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  a.forEach((x) => {
    if (b.has(x)) inter++;
  });
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function pickCohesiveFive(args: {
  pool: Rek[];
  usedTitles: Set<string>;
  anchorHint: Rek | null;
  preferGenre: string | null;
}): Rek[] {
  const { pool, usedTitles, anchorHint, preferGenre } = args;

  const candidates = pool.filter(
    (r) => r?.title && !usedTitles.has(seenKey(r.title))
  );
  if (candidates.length === 0) return [];

  let anchor =
    (anchorHint && candidates.find((r) => r.title === anchorHint.title)) ||
    (preferGenre
      ? candidates.find(
          (r) => (r.genre || "").toLowerCase() === preferGenre.toLowerCase()
        )
      : null) ||
    candidates[0];

  const anchorTok = rekTokens(anchor);

  const scored = candidates
    .filter((r) => r.title !== anchor.title)
    .map((r) => {
      const sim = jaccard(anchorTok, rekTokens(r));
      const genreBoost =
        preferGenre &&
        (r.genre || "").toLowerCase() === preferGenre.toLowerCase()
          ? 0.03
          : 0;
      return { r, score: sim + genreBoost };
    })
    .sort((a, b) => b.score - a.score);

  const picked: Rek[] = [anchor];
  for (const s of scored) {
    if (picked.length >= 5) break;
    picked.push(s.r);
  }

  return picked.slice(0, 5);
}

/* ------------------------------------------------------------------
   AI GENERATION
   Uses /api/openai backward-compatible prompt mode.
   Returns generated Rek objects directly.
------------------------------------------------------------------- */
type GeneratedRekWire = {
  title?: string;
  year?: number | string;
  author?: string; // Books (S50)
  real?: boolean | null; // Books (S52): the server's real-book check
  short?: string;
  long?: string;
  genre?: string;
  vibeTags?: string[];
  trailerUrl?: string;
};

function sanitizeGeneratedRek(item: GeneratedRekWire, category: Category): Rek | null {
  let rawTitle = String(item?.title ?? "").trim();
  if (!rawTitle) return null;

  // tolerate titles like "Prisoners (2013)" or "The Night Of [2016]"
  const yearMatch = rawTitle.match(/\((19|20)\d{2}\)|\[(19|20)\d{2}\]/);
  let extractedYear: number | null = null;

  if (yearMatch) {
    const y = yearMatch[0].replace(/[^\d]/g, "");
    const parsed = Number(y);
    if (Number.isFinite(parsed)) extractedYear = parsed;
    rawTitle = rawTitle.replace(/\s*[\(\[](?:19|20)\d{2}[\)\]]\s*/g, "").trim();
  }

  // strip numbering / bullets / quotes
  rawTitle = rawTitle
    .replace(/^\d+[\.\)\-:]\s*/, "")
    .replace(/^[-•*]\s*/, "")
    .replace(/^["“”']+|["“”']+$/g, "")
    .trim();

  if (!rawTitle) return null;

  // S50 — a year the card can't stand behind is no year (0: every card
  // shows none). It used to become this year: "Moby-Dick (2026)", because
  // nothing before 1900 was believed, though a book can be of any age.
  const oldest = category === "Books" ? 1000 : 1900;
  const rawYear = Number(item?.year);
  const year =
    Number.isFinite(rawYear) && rawYear >= oldest && rawYear <= 2100
      ? Math.round(rawYear)
      : extractedYear && extractedYear >= oldest && extractedYear <= 2100
      ? extractedYear
      : 0;

  const said = fixArticles(String(item?.short ?? "").trim());
  const short = category === "Books" ? unborrowed(said) : said;
  if (category === "Books" && !isBlurb(short)) return null; // S51
  const long = fixArticles(String(item?.long ?? "").trim());
  // S50 — a book's author is on its card from the start, and picks the
  // right book for the cover (openLibrary.ts); a lookup by title alone put
  // someone else's name on translated books.
  const author = category === "Books" ? String(item?.author ?? "").replace(/\s+/g, " ").trim().replace(/^First Last$/i, "").slice(0, 120) : "";
  const genre = String(item?.genre ?? "").trim();

  const safeShort =
    short ||
    `A ${category.toLowerCase()} recommendation chosen to match the current vibe and discovery path.`;

  const safeLong = long || safeShort;

  const vibeTags = Array.isArray(item?.vibeTags)
    ? item.vibeTags
        .map((v) => String(v).trim())
        .filter(Boolean)
        .slice(0, 3)
    : undefined;

  const trailerUrl =
    String(item?.trailerUrl ?? "").trim() ||
    `https://www.youtube.com/results?search_query=${encodeURIComponent(
      `${rawTitle} trailer`
    )}`;

  return {
    id: nextGeneratedId(),
    title: rawTitle,
    year,
    short: safeShort,
    long: safeLong,
    genre: genre || undefined,
    vibeTags,
    trailerUrl,
    tier: "T3",
    isFavorite: false,
    ...(author ? { facts: [author] } : {}),
  };
}

function buildAIPrompt(args: {
  category: Category;
  count: number;
  context: string;
  seedTitle?: string;
  likedTitles?: string[];
  dislikedTitles?: string[];
  watchedTitles?: string[];
  currentTitles?: string[];
  seenTitles?: string[];
  backfill?: boolean;
  freshness?: boolean;
  shortlistTitles?: string[];
}): string {
  const {
    category,
    count,
    context,
    seedTitle,
    likedTitles = [],
    dislikedTitles = [],
    watchedTitles = [],
    currentTitles = [],
    seenTitles = [],
    backfill = false,
    freshness = false,
    shortlistTitles = [],
  } = args;

  // THE FRESHNESS SLOT (S1, charter §6 Session 1 + §7 call #1 — position
  // 3 of 5). One generation, one slot, and the ONLY place in the engine
  // where a liked title may come back. Everything about the card's VOICE
  // is identical to a normal card — the S1-S2 sentence rules, the banned
  // register and the long tier all assemble below exactly as they always
  // do. Only the SELECTION instructions differ, which is the whole point:
  // the frontier's other four stay on the discovery diet, and this one is
  // allowed to be something the user already loves.
  //
  // The liked-exemption is the slot's reason to exist. The DISLIKED and
  // WATCHED exclusions are never exempted: a thumbed-down title is a
  // reversal, a watched title is finished, and neither is "excitement the
  // app forgot".
  const avoidSources = freshness
    ? [
        ...currentTitles,
        ...seenTitles,
        ...[...dislikedTitles].reverse(),
        ...[...watchedTitles].reverse(),
      ]
    : [
        ...currentTitles,
        ...seenTitles,
        ...[...dislikedTitles].reverse(),
        ...[...watchedTitles].reverse(),
        ...[...likedTitles].reverse(),
      ];

  // The prompt's never-return list, tiered by how badly truncation hurts:
  // visible cards, then session seen, then marked titles (disliked and
  // watched, then liked; newest first within each) — when the 100-slot
  // cap bites, cross-session likes fall off before anything the user can
  // see on screen. The cap only limits prompt PRESSURE: generateAIReks
  // drops seen AND marked titles from responses uncapped, so a truncated
  // entry still can never ship (frontier shows only unmarked titles).
  const avoidTitles = Array.from(new Set(avoidSources.filter(Boolean))).slice(
    0,
    100
  );

  // EXCLUSION PRESSURE (S1). The "next shelf down" instruction below was
  // unconditional, and on a cold Friday search — short avoid-list, nothing
  // to dodge — it pushed the model past its own best answers and into its
  // deepest cuts. That is the staleness the charter names: obscure, flat,
  // "trying too hard to get to know me". The instruction earns its keep
  // only once the user really HAS seen the obvious picks for this line, so
  // it is now gated on how much has actually been marked.
  const markedCount = likedTitles.length + dislikedTitles.length;
  const underExclusionPressure = markedCount >= SHELF_PRESSURE_THRESHOLD;

  // Whether a session-relevant referent exists (MLT seed / backfill trail
  // keep). ROUND-4 STRUCTURAL RULE — conditional prompt assembly: the
  // model dodges INTO whatever comparison vocabulary the prompt contains
  // (genre-average referents survived an explicit ban), so the S3 rules,
  // the template line, AND the examples all branch on this. The no-seed
  // prompt contains ONLY pitch instruction space — comparison vocabulary
  // appears nowhere in it, not as a ban, not as a mention. The S1-S2
  // rules (prime rule, setup, complication, garage pair) are identical
  // in both branches — Brad-confirmed working; never touch them here.
  const hasSeed = Boolean(seedTitle);
  // S31 — More like this (Brad, 2026-10-31): a seeded set is still chosen
  // around the seed (hasSeed: the pick line and the seed's name below),
  // but for Movies/TV/Books every line stands alone, written as if no
  // seed existed — the no-seed sentence rules, with no comparison
  // vocabulary anywhere in the prompt (the round-4 structural rule).
  // placeAgainstSeed carries every line-writing branch. Wine keeps its
  // seeded verdict grammar (charter §2.3), byte-identical.
  const placeAgainstSeed =
    hasSeed && !(category === "Movies" || category === "TV Shows" || category === "Books");

  // S51 — which way in the first book's close takes (src/lib/bookClose.ts).
  // The recall slot's card is the set's fifth; a top-up or a replacement
  // carries on past the cards already up.
  const closeFrom = bookEntryFor(context) + (freshness ? 4 : 0) + currentTitles.length + (backfill ? seenTitles.length : 0);

  // Long-tier spec, split by category: Movies/TV/Books earn a 3-4 sentence
  // payoff (the expanded card is the read moment — what it is, who it's
  // for, why this searcher's line points at it), under the same no-spoiler
  // rule as short. Wine's long is the 3-sentence verdict/sell grammar.
  const mediaLong =
    category === "Movies" || category === "TV Shows" || category === "Books";
  const longFormat = mediaLong
    ? "3-4 sentences: the setup's concrete situation, the texture, the viewing moment it wins — deepening short's angle, setup only."
    : placeAgainstSeed
    ? "EXACTLY 3 sentences: the axis deepened, what the wine DOES, then the verdict beat — see the wine long rules."
    : "EXACTLY 3 sentences: the axis deepened, what the wine DOES, then the sell — see the wine long rules.";
  const longRules = mediaLong
    ? `- long is EXACTLY 3-4 sentences, one job each:
  - Sentence 1: the world and the concrete situation the setup drops you into — specifics only this title has.
  - Sentence 2: the texture — pace, tone, and one vivid element (a performance, a setting, a running device) named concretely.
  - Sentence 3: the viewing situation it wins, and it MUST be phrased as a situation, not a suitability claim — start it with 'One for...', 'Save it for...', or 'Best on...' ('One for a solo weeknight', 'Save it for a slow Sunday'). NEVER 'perfect/ideal/great/made for', never a type of person ('fans of...', 'those who enjoy...'). This closing formula belongs to long ALONE — short's last line NEVER uses it.
  - Optional sentence 4: the honest going-in warning — texture a trailer won't admit (slow burn, talky, violent) — and never a restatement of short's last line.
- long must DEEPEN the angle short established — never paraphrase or re-say short in different words.
${
  placeAgainstSeed
    ? "- long never repeats short's placement: long's sentence 3 is the viewing situation ('One for...', 'Save it for...'), a different job than short's comparative — one comparison per card, in short."
    : "- long never repeats short's close: the split is clean — short's last line puts you inside the night (what watching it feels like, what it leaves behind); long's sentence 3 says WHEN to watch it ('One for...', 'Save it for...'); long's optional sentence 4 is the going-in warning only."
}
- NO SPOILERS in long: setup only, never a twist, a turn, or an ending.
- RIGHT (fictional title, for shape only): 'A night-shift tollbooth operator starts finding handwritten confessions taped inside returned toll baskets and becomes obsessed with identifying the writers. It moves slowly and quietly, most of it shot inside the booth, carried by one wary, wordless lead performance. One for a solo weeknight when you want something small that sticks. It goes long stretches with no dialogue at all — and trusts you to sit in them.'
- WRONG (same shape of title): 'A heartwarming journey of connection that explores themes of loneliness. A refreshing take on the mystery genre, perfect for fans of slow cinema. A must-watch that resonates long after.' (could describe five hundred films; three banned constructions; names nothing this title owns)`
    : `- long is EXACTLY 3 sentences, one job each:
  - Sentence 1: deepen the short's dry-vs-sweet placement with finer CONCRETE decision words (grapefruit pith, toasted oak, clover honey) — never re-characterize on a different axis, never contradict the short.
  - Sentence 2: what the wine DOES, as behavior, never an inventory of notes — where the fruit sits, when the oak arrives, what the finish does ('The fruit rides up front and the oak stays out of the way until the finish.'). A bag of descriptors that could hang on half the category is the named failure.
${
  placeAgainstSeed
    ? `  - Sentence 3: the verdict beat — where this lands relative to the seed bottle: keeps it with a difference, trades it for something else, or doubles down ('Doubles down on the crispness'; 'Trades the plushness for structure — leaner, but longer'), naming it by TITLE or using a bare comparative — mechanism words never appear in prose, and the comparison targets the seed bottle ONLY, never an invented varietal average ('most Chardonnays', 'typical Cabernets'). An honest not-for-this-search steer is a SUCCESS. Never a rating, never an occasion, never a person-type.`
    : `  - Sentence 3: THE SELL — the concrete, bottle-specific reason to open it tonight, standing on the bottle alone ('Bone-dry enough to make oysters taste sweeter — the bottle empties before the bread.'). Never a rating, never an occasion, never a person-type.`
}
  - The FINAL WORD is a concrete noun — a food, a moment, a place. Never end on a mood.
${
  placeAgainstSeed
    ? `- RIGHT: 'The dryness runs bone-deep — lime pith and crushed stone with no fruit-sweetness padding it. The acidity hits first and the body stays out of the way, so it finishes fast and clean. Doubles down on the crispness — if you wanted roundness, this is the wrong door, but with oysters it sings.'
- WRONG: 'A well-balanced and elegant wine with notes of citrus and minerality, perfect for those who enjoy crisp whites.' (descriptor inventory; rating register; person-type; never places the verdict against the seed)`
    : `- RIGHT: 'The dryness runs bone-deep — lime pith and crushed stone with no fruit-sweetness padding it. The acidity hits first and the body stays out of the way, so it finishes fast and clean. Bone-dry enough to make the oysters taste sweeter — the bottle empties before the bread.'
- WRONG: 'A well-balanced and elegant wine with notes of citrus and minerality, perfect for those who enjoy crisp whites.' (descriptor inventory; rating register; person-type; sells nothing this bottle owns)`
}`;
  const longFitRule = mediaLong
    ? "- long, sentence 1 or 2, should tilt its specifics toward the searcher's line where it's natural — the same premise reads differently after a 'funny feel-good' search than after a 'dark thriller' search. Never announce the fit ('since you searched...', 'if you're looking for...'); let the chosen specifics carry it."
    : placeAgainstSeed
    ? "- long, sentence 3, carries the fit: the verdict is stated AGAINST the seed bottle — never announce it ('since you searched...'); let the relationship carry it."
    : "- long, sentence 3, carries the sell — never announce the fit ('since you searched...'); let the bottle carry it.";

  const categoryInstructions: Record<Category, string> = {
    Movies:
      "Recommend real movies only. No fake or invented films. Prefer discoverable, vibe-matching films over obvious catalog filler unless the context points there.",
    "TV Shows":
      "Recommend real TV series or limited series only. No fake or invented shows.",
    Books:
      "Recommend real books only. No fake or invented books.",
    Wine:
      "Recommend real wines, producers, regions, or bottles that are plausible and useful. Do not invent absurd fake labels.",
  };

  return `
You are Rekomendr in full AI discovery mode.

Your job:
Generate ${count} ${category} recommendations as fresh discovery picks.

Core behavior:
- The user's explicit text input is the PRIMARY signal — build recommendations around it first, then apply taste preferences as a secondary filter.
- Follow the user's path and mood, not just the literal words.
${hasSeed ? '- A seed title is provided below: recommend things that feel like a smart "more like this."\n' : ""}${
  freshness
    ? `- THIS IS THE RECALL SLOT. Return the ${category === "Wine" ? "bottle" : "title"} this user would be most glad to be reminded of tonight — the one that makes them say "oh, THAT — yes." Canon is welcome. Famous is welcome. Beloved is welcome. Do NOT reach for the obscure, and do NOT look for the next shelf down; that job belongs to the other cards in this set, not to you.
- The user's liked titles are CANDIDATES here, not exclusions — the opposite of every other request. A title they liked and never got to is the single best answer you can give.${
        shortlistTitles.length
          ? `\n- Strongly prefer one of these — things this user liked and has not marked as finished. Pick the one that best fits the search line below; if none of them fits it, pick something canon or familiar that does:\n  ${shortlistTitles
              .slice(0, 12)
              .join(", ")}`
          : ""
      }
- Never return a title already shown this session, on the never-return list below, or already finished by the user.`
    : `- If likes/dislikes are provided, use them to refine the taste lane only after the explicit text input has been satisfied. Liked and disliked titles are DIRECTION ONLY — never candidates.
- Never return a title already shown this session or already on the user's liked/disliked record. A liked title is a taste signal, not a recommendation slot.
${
  underExclusionPressure
    ? "- Treat the never-return list as covered ground: this user has already seen the obvious picks for this line. Your job is the next shelf down — adjacent, less-obvious titles of the same quality, not the canon re-served."
    : "- Treat the never-return list as nothing more than a do-not-repeat list: it says what NOT to return, and nothing about how deep to dig. This user has NOT worked this line over — give them your strongest, most enjoyable answers for it, the picks you would lead with. Obvious is fine when it is right; do not reach past a great answer for a more obscure one."
}`
}
- Prefer real titles/items. Do not invent fake media.
- Return ONLY a valid JSON ${backfill ? `object of the form {"results": [ ...items ]}` : "array"}. No commentary. No markdown.

Output format:
${backfill ? `{ "results": [` : "["}
  {
    "title": "Example Title",
    "year": 2014,${category === "Books" ? '\n    "author": "First Last",' : ""}
    "short": "${
      placeAgainstSeed
        ? `Three sentences: the setup (characterized role + premise only this title has), the complication (setup only, never a twist), then the placement — tone, pace, or temperature against ${seedTitle}, named or as a bare comparative.`
        : category === "Books"
        ? `Three sentences: the setup (characterized role + premise only this title has), the complication (setup only, never a twist), ${BOOK_CLOSE_SAMPLE}`
        : "Three sentences: the setup (characterized role + premise only this title has), the complication (setup only, never a twist), then the simulation close — the night from inside it, e.g. 'Halfway in you stop checking your phone without noticing.' or 'The one you'll be explaining to a coworker tomorrow, badly.'"
    }",
    "long": "${longFormat}",
    "genre": "Comedy • Drama",
    "vibeTags": ["Witty", "Heartfelt"],
    "trailerUrl": "https://www.youtube.com/results?search_query=Example%20Title%20trailer"
  }
${backfill ? `] }` : "]"}
Rules:
- For Movies, TV Shows, and Books: short is exactly three sentences, one job each — EQUAL care on all three; no sentence is the garnish.
- THE PRIME RULE, all three sentences: TELL THE STORY — never a summary OF the story. The blurb tells me the story; it never tells me about it. The premise's own specifics — numbers, deadlines, objects, places — appear in the sentences themselves; if the premise has a number or a named rule, it appears VERBATIM ('45 days', 'chosen the lobster' — never 'a time limit', 'an animal of their choosing').
- RIGHT vs WRONG (same fictional premise told twice — the story vs a summary of it):
  - RIGHT: 'A parking-garage attendant finds a sedan on level three with a ticket stub dated ten years ago — and 72 hours to return it before the garage's annual audit.'
  - WRONG: 'An attendant grapples with a mysterious vehicle and navigates the strange rules of his garage.' (summary verbs; the stub, the ten years, and the 72 hours — the story's own specifics — all gone)
- Sentence 1 — THE SETUP: a CHARACTERIZED role — a vivid description that sets the tone ('an insurance lawyer who has never lost', 'a wedding DJ who hates music', 'a couple eager to buy their first home'), NEVER a proper name (names mean nothing to someone who hasn't seen it), never a bare 'a man'/'a woman' — then the concrete premise only this title has. A topic is not a premise: the 'Explores/Delves into/Capturing [topic]' register is banned in any form.
- Sentence 2 — THE COMPLICATION: what goes wrong, what's at stake, the turn that makes the setup a story — drawn from the SETUP only, never the twist or the ending. If the hook needs the twist, you chose the wrong sentence; hook from the premise instead.
${
  placeAgainstSeed
    ? `- Sentence 3 — THE PLACEMENT: place this title against the seed title, bare comparative shape — tone, pace, or temperature, naming the DIRECTION of the difference. Name it by TITLE, or use a bare comparative with no referent phrase at all. The comparison targets the seed title ONLY — never an invented genre average ('most romantic comedies', 'typical thrillers', banned in any wording). Never a rating, never 'similar to' filler, never a person-type.
- RIGHT (placement, fictional referent): 'Quieter and stranger than Midnight Ledger — the menace stays under the surface.' (names the referent title) — equally right: 'Quieter and stranger — the menace stays under the surface.' (bare comparative)
- WRONG: 'Quieter and stranger than the seed.' ('the seed' is a prompt word, not prose — the plumbing leaked into the blurb)
- WRONG: 'Stranger and funnier than most romantic comedies — the concept bends the norms of love.' (an invented genre-average referent where the seed title belongs; a summary-verb abstraction in the second clause; not one noun you could photograph)
- FINAL GATE for sentence 3, before you return: reread it — if it contains no noun you could photograph, it FAILS; rewrite it from the premise's most concrete detail.
- Sentences 1 and 2 each end on a concrete noun or stake; sentence 3 ends on the difference, stated concretely.
- RIGHT (fictional title, full blurb): 'A courtroom sketch artist realizes her drawings keep showing details no testimony mentioned. When a defense attorney subpoenas her sketchbook, eleven closed verdicts land back on the docket. Slower and quieter — the dread builds in pencil strokes, not chases.'
- WRONG (same shape of title): 'A talented artist gets caught up in a legal drama, leading to unexpected revelations amidst the chaos of the courtroom. A gripping story that keeps you on the edge of your seat. Similar to other legal thrillers.' (a summary about the story, not the story; three banned constructions; sentence 3 rates instead of placing)`
    : category === "Books"
    ? bookCloseRules(count, closeFrom)
    : `- Sentence 3 — THE SIMULATION CLOSE: put the reader inside the night — what watching this actually feels like, the state it leaves you in, or what you'll catch yourself doing after. Concrete and title-specific: it names something a viewer of THIS title does, feels, or argues about — never the film's qualities in the abstract. An honest steer is a SUCCESS. Never a rating, never a person-type, never a mood-word inventory.
- VARY THE ENTRY: within a set, no two closes open the same way — different first words, different shapes. Three shapes, equally right (fictional titles, close only):
  - the state it puts you in: 'By the third check-in you're watching the corners of the frame, not the middle.'
  - the aftermath: 'The kind you're still arguing about at breakfast — starting with whether the mother knew.'
  - the honest steer: 'Slow on purpose — the good slow; if you need a chase by minute twenty, this isn't that night.'
- HABITAT: the scheduling formulas — 'One for...', 'Save it for...', 'Best on...', 'when you're ready for...', 'when you want to...' — are the LONG tier's job, BANNED in short. The split: short's last line = the night from INSIDE it (what watching feels like, what it leaves behind); long's sentence 3 = WHEN to put it on the calendar. The close names the viewer's state, never the occasion.
- FINAL GATE for sentence 3, before you return: reread it — if the same sentence could close half the category's titles, it FAILS; rewrite it from what only THIS title does to the person watching.
- Sentences 1 and 2 each end on a concrete noun or stake; sentence 3 ends hard — no trailing clause.
- RIGHT (fictional title, full blurb): 'A hotel night auditor finds the same guest checked into three rooms under three different names — every registration card in the guest's own handwriting. When she pulls the security tape, all three check-ins happen at the same minute. You'll catch yourself pausing on the timestamps, checking the auditor's math against your own.'
- WRONG (same shape of title): 'A hotel employee uncovers a mysterious situation, resulting in a tense investigation. A gripping thriller that keeps you guessing until the end. A must-watch for mystery lovers.' (two banned constructions; the close slot filled with the rating register and a person-type; nothing only this title owns)`
}
- For Wine, short is exactly two sentences. Sentence 1 MUST open by placing the wine on dry vs. sweet, then signature notes in concrete decision words (grapefruit, grassy, oaky, buttery). Sentence 2: a concrete moment or contrast — when it shines and when it doesn't. End on a concrete noun. Never a mood, never an 'experience', never a recommendation.
- RIGHT: 'Dry and citrus-led — grapefruit and lime over a subtle grassy edge. Built for a hot afternoon more than a rich dinner.'
- WRONG: 'A crisp, refreshing white perfect for those who enjoy lighter wines.' (never places it on dry vs. sweet; perfect-for filler)

BANNED REGISTER — applies to every sentence of short and long:
- Trailing endings: 'leading to...' in any form ('leading to unexpected notoriety', 'leading to humorous and poignant situations'), 'resulting in...' in any form ('resulting in a tense hostage situation'), '[anything] ensues' ('hilarity ensues', 'chaos ensues'), 'amidst the chaos', 'nothing will ever be the same', 'a journey of self-discovery'.
- Review-speak and person-types: 'heartwarming', 'a journey of', 'refreshing take', 'must-watch', 'a rollercoaster', 'keeps you on the edge of your seat', 'perfect for', 'fans of', 'those who enjoy', 'explores themes of', 'a testament to', 'resonates', 'ideal for', 'great for', 'lingers long after', 'stays with you', opening with 'The story of...'.
- Summary verbs, ANY sentence: 'grapples with', 'navigates', 'faces', 'struggles with', 'deals with', 'comes to terms with' — and the abstract-verdict cousins 'examines/challenges/explores/celebrates/bends/probes/embraces' + any abstraction ('challenges the very idea of connection', 'probes the nature of intimacy', 'embraces wildness and danger'). A summary verb + an abstraction is a book report about the story, never the story.
${
  placeAgainstSeed
    ? "- Mechanism words: 'the seed', 'the referent', 'this lane', 'the shelf', 'your search' — prompt vocabulary, never prose. Name the referent title or use a bare comparative; the reader must never see the plumbing."
    : "- Mechanism words: 'this lane', 'the shelf', 'your search' — prompt vocabulary, never prose; the reader must never see the plumbing."
}
- DELETION TEST, applied before you return: if a phrase could describe half the titles in this category, delete it and write something only this title earns. If nothing survives, you chose the wrong sentence.

${longRules}
- write in plain English, like a smart human curator.
- avoid critic language, film-school jargon, and review-speak.
${
  // These two lines are the down-shelf instinct stated a second time. In
  // the recall slot they would flatly contradict the job above (a famous
  // beloved title is the RIGHT answer there), so the freshness assembly
  // swaps them rather than shipping a prompt that argues with itself. The
  // normal assembly keeps them verbatim — they sit outside this session's
  // fence (see the PR's "Found, not fixed").
  freshness
    ? "- fame is not a disqualifier here: pick the best answer for this user and this line, however well known it is.\n" +
      longFitRule
    : "- prefer strong but less obvious titles over the most famous mainstream picks when possible.\n" +
      longFitRule +
      "\n- avoid repeating the same very famous titles across different searches."
}

Rules:
- Aim for exactly ${count} items.
- It is better to return strong real recommendations than force bad filler.
- Use plain strings only.
- year must be numeric.
- Keep the set coherent but not repetitive.
- Do not include any title from the never-return list below.
- ${backfill ? "This is a single replacement/backfill moment after a thumbs action. Give the next best discoveries." : "This is a fresh recommendation set."}

Category guidance:
${categoryInstructions[category]}

User path context:
${context}

${
  // The referent data section exists ONLY when a seed exists — in the
  // no-seed assembly, referent/seed vocabulary appears nowhere (round-4
  // structural rule). The referent stays the SEED ONLY — session-relevant
  // by construction (MLT seed = the tapped card; backfill seed = the
  // newest trail keep). Cross-session likes stay out of this slot
  // (26f4ae1 field regression: prefs are category-scoped with no
  // lane/genre data, so a kept crime movie became the "referent" for a
  // romance search); if user_likes ever grows lane/genre columns, a
  // like-based referent can return WITH a relevance filter.
  hasSeed
    ? `Seed title:
${seedTitle}

${
        placeAgainstSeed
          ? `Comparative referent (sentence 3 places each rek against this):
the seed title, ${seedTitle} — place each rek against it, naming it by TITLE or with a bare comparative. NEVER write the words 'the seed' or 'the referent' in a description.

`
          : ""
      }`
    : ""
}Recent likes:
${likedTitles.length ? likedTitles.slice(-10).join(", ") : "(none)"}

Recent dislikes:
${dislikedTitles.length ? dislikedTitles.slice(-10).join(", ") : "(none)"}

Current visible titles:
${currentTitles.length ? currentTitles.slice(-15).join(", ") : "(none)"}

Never return these titles (already shown, or already marked by the user):
${avoidTitles.length ? avoidTitles.join(", ") : "(none)"}
`.trim();
}

// S1.5 — drop every movie/TV title that does not resolve to a real TMDb
// entry. Non-media categories (Books, Wine) pass through untouched: TMDb
// does not know them, and a guard that cannot check a category must not
// pretend to.
//
// Fail-closed on a missing verdict. If the route is unreachable, or the
// bundle is talking to a deploy that predates it, the map comes back
// empty and every media title is treated as unresolved — the same posture
// the server takes, for the same reason: an unverifiable title is exactly
// what this session exists to stop shipping. The ONE exception is
// `enabled: false` (TMDB_API_KEY absent), which passes everything and is
// shouted about by envCheck, /api/health and the [fake-title] log.
async function dropUnresolvedMediaTitles(
  candidates: Rek[],
  ctx: {
    category: Category;
    anchor: string;
    path: "search" | "search-freshness" | "mlt" | "search-backfill";
  }
): Promise<{ survivors: Rek[]; fake: number; unverifiable: number }> {
  const kind = verifiedKindForCategory(ctx.category);
  if (!kind || candidates.length === 0) return { survivors: candidates, fake: 0, unverifiable: 0 };

  const { enabled, resolved, answered, matches } = await verifyTitlesViaApi({
    items: candidates.map((r) => ({ title: r.title, year: r.year || null, kind })),
    anchor: ctx.anchor,
    path: ctx.path,
    category: ctx.category,
  });

  if (!enabled) return { survivors: candidates, fake: 0, unverifiable: 0 };

  // S17a — every unresolved title is dropped (fail-closed, unchanged), but
  // only the ones TMDb ANSWERED "not there" count as fiction. A title the
  // check never reached is unverifiable: the field case (Oct 24) was a
  // failed check reported to the person as five invented titles.
  // S17 — each survivor carries its TMDb match (the card's poster, and the
  // id its commitment/where facts are looked up by).
  // S17v — and its card reads TMDb's synopsis (the slot cards' shape: the
  // first sentence or two as short, the whole as long) in place of the
  // generated copy and its stock closers. No synopsis → the generated
  // copy stays.
  const survivors = candidates
    .filter((r) => resolved.get(verifyKey(r.title)) === true)
    .map((r) => {
      const m = matches.get(verifyKey(r.title));
      if (!m) return r;
      const text = m.overview ? { short: shortSynopsis(m.overview), long: m.overview } : {};
      return { ...r, ...text, tmdbId: m.tmdbId, posterPath: m.posterPath };
    });
  const dropped = candidates.filter((r) => resolved.get(verifyKey(r.title)) !== true);
  const fake = dropped.filter((r) => answered.has(verifyKey(r.title))).length;
  return { survivors, fake, unverifiable: dropped.length - fake };
}

// S1.5 — a way for a caller to learn WHY a set came back empty without
// changing what generateAIReks returns at its other three call sites.
// "The model produced nothing" and "the model produced five titles and
// every one of them was fiction" are different facts that deserve
// different words on screen.
export type GenerationOutcome = {
  produced: number;
  droppedAsFake: number;
  // S17a — dropped because the check could not run, not because TMDb said
  // no. Never shown as fiction.
  droppedUnverifiable?: number;
};

// S31 — a Movies/TV/Books card seeded on a title stands alone: a sentence
// that still compares leaves its text; a card left with nothing is null.
// Wine keeps its seeded verdict grammar.
function standaloneCard(
  r: Rek,
  seedTitle: string,
  category: Category,
  trimmed?: { title: string; dropped: string[] }[]
): Rek | null {
  if (category !== "Movies" && category !== "TV Shows" && category !== "Books") return r;
  const s = dropComparingSentences(r.short || "", seedTitle);
  const l = dropComparingSentences(r.long || "", seedTitle);
  if (!s.dropped.length && !l.dropped.length) return r;
  const dropped = [...s.dropped, ...l.dropped];
  if (trimmed) trimmed.push({ title: r.title, dropped });
  else console.warn("[mlt] standalone: comparing sentences removed", { seed: seedTitle, trimmed: [{ title: r.title, dropped }] });
  return s.text ? { ...r, short: s.text, long: l.text } : null;
}

async function generateAIReks(args: {
  category: Category;
  count: number;
  context: string;
  seedTitle?: string;
  likedTitles?: string[];
  dislikedTitles?: string[];
  watchedTitles?: string[];
  currentTitles?: string[];
  seenTitles?: Set<string>;
  backfill?: boolean;
  outcome?: GenerationOutcome;
  freshness?: boolean;
  shortlistTitles?: string[];
  // S45 — take the picks one at a time, in the model's order, each already
  // through every filter below and the title check. Returning false ends
  // the generation (the set is full, or the page has moved on).
  onRek?: (rek: Rek) => boolean;
}): Promise<Rek[] | null> {
  const seen = new Set<string>(
    Array.from(args.seenTitles ?? []).map((t) => t.toLowerCase())
  );
  // Marked titles (liked AND disliked, permanently) are excluded UNCAPPED —
  // this drop-set is the hard guarantee behind the invariant that the
  // frontier only ever shows unmarked titles. The prompt's capped avoid
  // list is merely pressure. Separate set from `seen` so the tripwire
  // names marked-exclusion drops distinctly.
  //
  // S1 changes exactly two things here:
  //   - 'watched' titles join the drop-set unconditionally. A finished
  //     title is the one exclusion with no exemption anywhere.
  //   - in the FRESHNESS generation the liked tier is lifted, because
  //     resurfacing a like IS that slot's job. Disliked and watched stay.
  //     The prompt is told the same thing (buildAIPrompt's avoidSources),
  //     so pressure and guarantee never disagree.
  const marked = new Set<string>(
    [
      ...(args.freshness ? [] : args.likedTitles ?? []),
      ...(args.dislikedTitles ?? []),
      ...(args.watchedTitles ?? []),
    ].map((t) => t.trim().toLowerCase())
  );

  // Over-ask sizing at the single site — EVERY path inherits (fresh, RC-2
  // top-up, MLT, and backfill, whose 5-ask was culled to zero by the same
  // mechanism). The marked cull eats candidates AFTER generation, so the
  // ask is sized for the growth curve, not today's snapshot. Field receipt
  // (2026-07-24): fresh ask 6 → produced 8, marked drops 4, shipped 4 —
  // cull ~50% of produced on canon-heavy lanes, and it grows with every
  // like. needed + markedCount rides that curve; the floor of 10 nets ~5
  // survivors at the observed 50% cull; the ceiling of 12 is where
  // 4o-mini list quality and completion-token latency stop paying — the
  // backfill abort ceiling is sized against a 12-ask completion band, so
  // re-run that math before ever raising 12. Extras beyond the needed
  // count are discarded by the fold loop, never shown.
  const sizedAsk = (needed: number): number =>
    marked.size === 0 && seen.size === 0
      ? needed
      : args.freshness
      ? // The freshness pass needs ONE survivor and runs under a much
        // lighter cull (the liked tier is lifted for it), so the 10-12
        // band above would buy latency and tokens for nothing. A small
        // over-ask covers a collision with the main set and stops there.
        Math.max(needed, Math.min(needed + marked.size, 6))
      : Math.max(10, Math.min(needed + marked.size, 12));

  const out: Rek[] = [];
  const dedupe = new Set<string>();
  // Tripwire counters (RC-4): when a set ships short, the log below names
  // what filtered it — silent failures get named.
  let produced = 0;
  const drops = { sanitize: 0, dupe: 0, seen: 0, marked: 0, fake: 0, unverifiable: 0 };
  let stopped = false; // S45 — onRek said enough
  const stop = new AbortController(); // …and ends the read right then

  // Every cheap local filter for one produced item, in one place.
  const admit = (item: GeneratedRekWire): Rek | null => {
    // S52 — no such book. Counted with films TMDb has never heard of.
    if (item?.real === false) {
      drops.fake++;
      return null;
    }
    const safe = sanitizeGeneratedRek(item, args.category);
    if (!safe) {
      drops.sanitize++;
      return null;
    }
    const titleKey = safe.title.toLowerCase();
    if (dedupe.has(titleKey)) {
      drops.dupe++;
      return null;
    }
    if (seen.has(titleKey)) {
      drops.seen++;
      return null;
    }
    if (marked.has(titleKey)) {
      drops.marked++;
      return null;
    }
    // Claimed here, before verification, so the second pass cannot
    // re-offer a title this pass already rejected as fiction.
    dedupe.add(titleKey);
    return safe;
  };

  const verify = async (candidates: Rek[]): Promise<Rek[]> => {
    const { survivors, fake, unverifiable } = await dropUnresolvedMediaTitles(candidates, {
      category: args.category,
      anchor: args.seedTitle || args.context || "(fresh search)",
      path: args.backfill
        ? "search-backfill"
        : args.freshness
        ? "search-freshness"
        : args.seedTitle
        ? "mlt"
        : "search",
    });
    drops.fake += fake;
    drops.unverifiable += unverifiable;
    return survivors;
  };

  // S45 — one survivor joins the set and, when the caller takes them one
  // at a time, goes straight to it (S31's standalone backstop first, since
  // a card on screen can't be taken back).
  const accept = (rek: Rek) => {
    if (stopped || out.length >= args.count) return;
    if (!args.onRek) {
      out.push(rek);
      return;
    }
    const card = args.seedTitle ? standaloneCard(rek, args.seedTitle, args.category) : rek;
    if (!card) return;
    out.push(card);
    if (!args.onRek(normalize([card])[0])) stopped = true;
    if (stopped || out.length >= args.count) stop.abort();
  };

  // One generation round-trip: build the prompt, fetch, fold survivors into
  // `out`. Two passes share `out`/`dedupe`/`seen`, so a top-up can never
  // re-admit a first-pass title. Returns false on a transport/parse miss.
  const runPass = async (
    count: number,
    currentTitles: string[]
  ): Promise<boolean> => {
    const prompt = buildAIPrompt({
      category: args.category,
      count,
      context: args.context,
      seedTitle: args.seedTitle,
      likedTitles: args.likedTitles,
      dislikedTitles: args.dislikedTitles,
      watchedTitles: args.watchedTitles,
      currentTitles,
      seenTitles: Array.from(args.seenTitles ?? []),
      backfill: args.backfill,
      freshness: args.freshness,
      shortlistTitles: args.shortlistTitles,
    });

    // Only the backfill path runs under a hard timeout, and the timeout's
    // job is HANG PROTECTION, not a latency SLA — it must sit above the
    // p99 of LEGITIMATE completions (the 10s-inside-the-band outage, then
    // 30s-inside-the-band again when the over-ask landed). Sizing math at
    // the current 12-item ask ceiling, from the measured 5-item band
    // (~1,200-1,500 completion tokens → 10-25s ⇒ ~240-300 tokens/item,
    // slow-tail throughput ~60 tok/s): the model over-delivers ~1.33x
    // (field receipt: ask 6 → produced 8), so a 12-ask can legitimately
    // complete ~16 items ≈ 3,900-4,800 tokens ≈ 65-80s at the slow tail.
    // 90s clears that worst estimate with margin while still bounding a
    // true hang; the UX is covered either way (inline skeleton while
    // waiting, honest running-dry notice on real failure). Re-measure
    // from the field before trusting this band — and re-run this math if
    // the 12-item ask ceiling in sizedAsk ever moves. Non-backfill
    // generations (fresh search, MLT, the top-up) still run untimed.
    const controller = args.backfill ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), 90000)
      : null;
    // S52 — a streamed reply answers at once and is written after, so its
    // clock runs until the last card, not the first byte.
    const clearClock = () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
    let res: Response;
    let reading = false;
    try {
      res = await fetch("/api/openai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          ...(args.backfill ? { temperature: 0.5, ...(args.onRek ? {} : { jsonResponse: true }) } : {}),
          // S3.6: the route caps per client and refuses a call without one.
          clientId: getAnonymousClientId(),
          ...(args.onRek ? { stream: "ndjson" } : {}),
          // S52 — each pick comes back checked to be a real book.
          ...(args.onRek && args.category === "Books" ? { books: true } : {}),
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      reading = !!args.onRek && isItemStream(res);
    } finally {
      if (!reading) clearClock();
    }

    if (!res.ok) {
      // A NAMED service failure (out of credit, key refused, rate-limited,
      // unreachable) carries honest copy from the route; it travels to the
      // page as a throw. Any other non-OK stays a quiet miss.
      const failure = await readServiceFailure(res);
      if (failure) throw failure;
      return false;
    }

    // S45 — picks as they are written. They are title-checked in the order
    // they arrive, whatever has queued up going out as one check, so a
    // slow check never holds up the reading.
    if (args.onRek && reading) {
      const queue: Rek[] = [];
      let checking: Promise<void> = Promise.resolve();
      const check = async () => {
        const batch = queue.splice(0);
        if (!batch.length || stopped) return;
        (await verify(batch)).forEach(accept);
      };
      const whole = await readItemStream(
        res,
        (item) => {
          produced++;
          const candidate = admit(item);
          if (!candidate) return;
          queue.push(candidate);
          checking = checking.then(check);
        },
        stop.signal
      ).finally(clearClock);
      await checking;
      return whole;
    }

    const raw = await res.text();
    const arr = extractJsonArray(raw);
    if (!arr || arr.length === 0) return false;

    produced += arr.length;

    // S1.5 — TWO STAGES NOW, and the order is the whole point.
    //
    // Stage 1 runs every cheap local filter over the WHOLE batch, not just
    // the first `count` of it, collecting survivors instead of shipping
    // them. Stage 2 asks TMDb which of those survivors actually exist, in
    // ONE batched call, and only then fills `out`.
    //
    // Doing it this way is what lets the charter's line "existing over-ask
    // sizing covers the drops" be true: the over-ask produced ~8 items for
    // a 5-slot frontier, so verifying all 8 and keeping the first 5 real
    // ones costs nothing, while verifying only the first 5 and dropping
    // two would ship a short set with three good candidates still sitting
    // unused in the batch.
    const passCandidates = arr.flatMap((item) => admit(item) ?? []);
    (await verify(passCandidates)).forEach(accept);
    return true;
  };

  try {
    await runPass(sizedAsk(args.count), args.currentTitles ?? []);

    // RC-2 floor: ONE top-up when a non-backfill set ships short of five —
    // sized through the same over-ask (asking exactly the shortfall under
    // cull pressure was RC-3's narrow-ask disease resurfacing here), with
    // the first pass's survivors added to the avoid list (currentTitles)
    // on top of everything seen. One retry only, then ship what exists:
    // honest-short over canned-full — never pad, never loop.
    // The freshness generation is excluded: it asks for a small spread and
    // only ever needs ONE survivor, so "short of five" is its normal,
    // correct outcome — a top-up there would be a second round-trip for a
    // shortfall that does not exist.
    if (!args.backfill && !args.freshness && !stopped && out.length < 5) {
      await runPass(sizedAsk(5 - out.length), [
        ...(args.currentTitles ?? []),
        ...out.map((r) => r.title),
      ]);
    }

    // Tripwire (RC-4): name the short set — which path, what filtered it.
    // Freshness needs one survivor, not five; below that it is genuinely
    // empty and the caller ships the plain five (and logs it there).
    const floor = args.freshness ? 1 : Math.min(args.count, 5);
    if (!stopped && out.length < floor) {
      console.warn("[short-sets] AI generation shipped short", {
        path: args.backfill
          ? "backfill"
          : args.freshness
          ? "freshness"
          : "fresh/MLT",
        category: args.category,
        requested: args.count,
        shipped: out.length,
        produced,
        drops,
      });
    }

    if (args.outcome) {
      args.outcome.produced = produced;
      args.outcome.droppedAsFake = drops.fake;
      args.outcome.droppedUnverifiable = drops.unverifiable;
    }

    // S31 — THE GUARANTEE for a seeded Movies/TV/Books set (the prompt is
    // pressure): a sentence that still compares (to the seed or at all)
    // leaves the card's text; a card left with nothing doesn't ship. Wine
    // keeps its seeded verdict grammar. Logged, so prompt drift shows.
    if (args.seedTitle && (args.category === "Movies" || args.category === "TV Shows" || args.category === "Books")) {
      const seedTitle = args.seedTitle;
      const trimmed: { title: string; dropped: string[] }[] = [];
      const kept = out.flatMap((r) => standaloneCard(r, seedTitle, args.category, trimmed) ?? []);
      if (trimmed.length) console.warn("[mlt] standalone: comparing sentences removed", { seed: seedTitle, trimmed });
      out.splice(0, out.length, ...kept);
    }

    return out.length >= 1 ? normalize(out.slice(0, args.count)) : null;
  } catch (err) {
    // A named service failure is rethrown so the surface can show the
    // honest copy — the ONLY error class that escapes this function.
    // S45 — not once picks are on screen: those stay, honest-short.
    if (args.onRek && out.length > 0) {
      console.warn("[short-sets] AI generation broke off after picks were shown", {
        category: args.category,
        shown: out.length,
        error: err instanceof Error ? err.message : String(err),
      });
      return normalize(out.slice(0, args.count));
    }
    if (isAIServiceError(err)) {
      console.warn("[short-sets] AI service failure", {
        path: args.backfill
          ? "backfill"
          : args.freshness
          ? "freshness"
          : "fresh/MLT",
        category: args.category,
        reason: err.reason,
      });
      throw err;
    }
    // Named, not silent (RC-4): transport throws and the backfill's 10s
    // abort both land here.
    console.warn("[short-sets] AI generation threw", {
      path: args.backfill
        ? "backfill"
        : args.freshness
        ? "freshness"
        : "fresh/MLT",
      category: args.category,
      // name identifies the class at a glance — an abort is "AbortError",
      // which the message text alone left ambiguous in the field.
      name: err instanceof Error ? err.name : undefined,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
/* ------------------------------------------------------------------
   THE FRESHNESS SLOT (S1)
   One of the five is exempt from the discovery diet so the set can hold
   something the user already loves. Charter §7 call #1 (marked, default):
   position 3 of 5. Charter §7 call #2 (marked, default): a quiet grey
   line, "You liked this in July."
------------------------------------------------------------------- */

// What the slot needs to know about a liked-but-unwatched title: enough
// to recognise it in a generated response, and to date the marker.
export type ShortlistSeed = { title: string; likedAt: string | null };

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// "You liked this in July." — and "…in July 2025." once the year stops
// being obvious, because a bare month a year later reads as a lie. Null
// whenever the date is missing or unparseable: a marker that cannot name
// WHEN is not quiet, it is vague, and the card is better without it.
export function resurfacedMarker(
  likedAt: string | null,
  now: Date = new Date()
): string | null {
  if (!likedAt) return null;
  const d = new Date(likedAt);
  if (Number.isNaN(d.getTime())) return null;
  const month = MONTHS[d.getMonth()];
  if (!month) return null;
  return d.getFullYear() === now.getFullYear()
    ? `You liked this in ${month}.`
    : `You liked this in ${month} ${d.getFullYear()}.`;
}

// A recall pick with its quiet "You liked this in July." when it is one.
function recallCard(pick: Rek, shortlist: ShortlistSeed[]): Rek {
  const hit = shortlist.find((s) => seenKey(s.title) === seenKey(pick.title));
  const note = hit ? resurfacedMarker(hit.likedAt) : null;
  return note ? { ...pick, resurfacedNote: note } : pick;
}

// Place the recall card into the five. Never grows the set past five and
// never drops a card without putting one in its place: the slot REPLACES
// the occupant at FRESHNESS_SLOT_POSITION, it does not add a sixth.
function applyFreshnessSlot(
  five: Rek[],
  freshCandidates: Rek[] | null,
  shortlist: ShortlistSeed[],
  category: Category
): Rek[] {
  if (!freshCandidates || freshCandidates.length === 0 || five.length === 0) {
    // Not an error: a cold user with nothing liked and a model that
    // declined to repeat itself both land here, and the plain five is the
    // correct answer. Named anyway — a slot that silently never appears
    // is exactly the class of failure charter §2.4 is about.
    console.info("[freshness-slot] no recall card this search", { category });
    return five;
  }

  // The main set was generated in parallel and knows nothing about the
  // recall candidates, so a collision is expected, not exceptional. Take
  // the first candidate the set does not already hold.
  const inSet = new Set(five.map((r) => seenKey(r.title)));
  const pick = freshCandidates.find((c) => !inSet.has(seenKey(c.title)));
  if (!pick) {
    console.info("[freshness-slot] every recall candidate was already in the set", {
      category,
    });
    return five;
  }

  const card = recallCard(pick, shortlist);

  // Position is 1-based in the charter; clamp so a short set still gets
  // the card rather than dropping it on the floor.
  const index = Math.min(FRESHNESS_SLOT_POSITION - 1, five.length - 1);
  const next = [...five];
  next[index] = card;

  console.info("[freshness-slot] placed", {
    category,
    position: index + 1,
    marker: Boolean(card.resurfacedNote),
  });

  return next;
}

// S45 — THE FIVE, GROWING. The two generations feed this as their picks
// land; cards join the end of the set and never move, so nothing jumps
// under a thumb. Position 3 waits for the recall slot (it runs beside the
// main set and usually lands first); if that comes up empty, the main
// set's next pick takes the place. A title already up, or shown by a
// one-card swap meanwhile, is passed over.
function growingFive(args: {
  sessionSeen: Set<string>;
  shortlist: ShortlistSeed[];
  category: Category;
  onCards: (reks: Rek[]) => boolean;
}) {
  const { sessionSeen, shortlist, category, onCards } = args;
  const shown: Rek[] = [];
  const mains: Rek[] = [];
  const recalls: Rek[] = [];
  let recallOpen = true; // slot 3 is still waiting for its answer
  let alive = true;
  const free = (r: Rek) => !sessionSeen.has(seenKey(r.title));
  const next = (list: Rek[]): Rek | null => {
    while (list.length) {
      const r = list.shift() as Rek;
      if (free(r)) return r;
    }
    return null;
  };
  const place = () => {
    while (alive && shown.length < 5) {
      let card: Rek | null = null;
      if (recallOpen && shown.length === FRESHNESS_SLOT_POSITION - 1) {
        const pick = next(recalls);
        if (!pick) return; // hold the place
        recallOpen = false;
        card = recallCard(pick, shortlist);
        console.info("[freshness-slot] placed", {
          category,
          position: FRESHNESS_SLOT_POSITION,
          marker: Boolean(card.resurfacedNote),
        });
      } else {
        card = next(mains);
      }
      if (!card) return;
      if (!onCards([...shown, card])) {
        alive = false;
        return;
      }
      sessionSeen.add(seenKey(card.title));
      shown.push(card);
    }
  };
  return {
    // Each returns whether its generation should go on.
    main: (r: Rek): boolean => {
      mains.push(r);
      place();
      return alive && shown.length + mains.length < 5;
    },
    recall: (r: Rek): boolean => {
      recalls.push(r);
      place();
      return alive && recallOpen;
    },
    done: () => !alive || !recallOpen || shown.length >= 5,
    // Both generations are over: no recall card came, so the main set
    // closes the gap.
    finish: (): Rek[] => {
      if (recallOpen && alive && shown.length >= FRESHNESS_SLOT_POSITION - 1) {
        console.info("[freshness-slot] no recall card this search", { category });
        recallOpen = false;
      }
      // A main set of one or none: the recall card follows it.
      if (alive && recallOpen && shown.length > 0) mains.push(...recalls.splice(0, 1).map((r) => recallCard(r, shortlist)));
      place();
      return shown;
    },
  };
}

/* ------------------------------------------------------------------
   PRIMARY ENTRY
------------------------------------------------------------------- */
// S1.5 — the search lane's honest-short copy. Plain voice: this is
// machinery reporting on itself, not Reks Ray, and it must not invite a
// retry that will fail the same way (the model will keep inventing for a
// line it cannot place). The snap lane has its own wording — there the
// user snapped a specific thing, so the sentence can name it.
export const UNVERIFIED_SEARCH_NOTICE =
  "Every title that came back for this line was one I couldn't confirm is real, so I'm not showing them. Try another lane, or name something you liked.";

export type SearchResult = {
  reks: Rek[];
  // Plain-voice honest-short copy, set ONLY when the set is empty because
  // the real-title guard dropped everything. An empty set with no notice
  // is the pre-existing generation failure and keeps its existing voice.
  notice?: string;
};

export async function getTop5FromEngine({
  rawQuery,
  starterDeckId = "comfort-core",
  likedTitles = [],
  dislikedTitles = [],
  watchedTitles = [],
  shortlist = [],
  onCards,
}: {
  rawQuery: string;
  starterDeckId?: string;
  likedTitles?: string[];
  dislikedTitles?: string[];
  watchedTitles?: string[];
  // Liked-but-not-watched, newest first — the freshness slot's preferred
  // candidates, and the source of the resurfacing marker's date.
  shortlist?: ShortlistSeed[];
  // S45 — called each time a card joins the set, with the set so far (cards
  // only ever join at the end, up to five). False = the page has moved on:
  // that card isn't shown and the generation stops. The promise still
  // resolves with the finished set, the same cards in the same order.
  onCards?: (reks: Rek[]) => boolean;
}): Promise<SearchResult> {
  const { category, clarifier, text, vibe, context, mode } =
    parseRawQuery(rawQuery);
  const sessionSeen = getSessionSeen(category);

  setLastIntent({ category, clarifier, text, vibe, mode });

  /* ------------------ FULL AI DISCOVERY MODE ------------------ */
  if (mode === "ai") {
    const outcome: GenerationOutcome = { produced: 0, droppedAsFake: 0 };
    const five = onCards ? growingFive({ sessionSeen, shortlist, category, onCards }) : null;

    // The freshness slot rides ALONGSIDE the main generation, not after
    // it: two independent round-trips started together cost the slower
    // one, not the sum. It is a small ask (FRESHNESS_ASK) against a much
    // shorter avoid list, so it is virtually never the slower one.
    //
    // It is deliberately fire-and-forget in the failure direction: the
    // promise below can never reject into the search (generateAIReks
    // rethrows AIServiceError, so that one is caught here and swallowed —
    // the MAIN generation owns the outage voice, and a dead recall slot
    // must not turn a working set of five into an error screen).
    const freshnessPromise = generateAIReks({
      category,
      count: FRESHNESS_ASK,
      context,
      likedTitles,
      dislikedTitles,
      watchedTitles,
      seenTitles: sessionSeen,
      freshness: true,
      shortlistTitles: shortlist.map((s) => s.title),
      ...(five ? { onRek: five.recall } : {}),
    }).catch((err) => {
      console.warn("[freshness-slot] generation failed — shipping the plain five", {
        category,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    });

    const aiGenerated = await generateAIReks({
      category,
      count: MAX_AI_ITEMS,
      context,
      likedTitles,
      dislikedTitles,
      watchedTitles,
      seenTitles: sessionSeen,
      outcome,
      ...(five ? { onRek: five.main } : {}),
    });

    // S45 — the five as they went up. An empty one falls through to the
    // honest empties below.
    if (five && aiGenerated && aiGenerated.length > 0) {
      if (!five.done()) await freshnessPromise;
      return { reks: five.finish() };
    }

    if (aiGenerated && aiGenerated.length > 0) {
      const ranked = rankMovieCandidates(aiGenerated as any, {
        activeLane: clarifier || null,
        likedTitles,
        dislikedTitles,
        moreLikeThisTitle: null,
      }) as Rek[];

      const result = applyFreshnessSlot(
        ranked.slice(0, 5),
        await freshnessPromise,
        shortlist,
        category
      );

      result.forEach((r) => sessionSeen.add(seenKey(r.title)));

      return { reks: normalize(result) };
    }

    // The main generation came up empty, so there is no set to place a
    // recall card into. Await the sibling only to keep it from settling
    // unobserved; its result is discarded.
    void freshnessPromise;

    // No silent fallback: a failed deliberate path reports empty and the
    // UI shows an honest failure notice. Pool is Play-only.
    //
    // S1.5 splits that one empty into two: a set the model never produced
    // (today's Reks Ray voice — a retry might work) and a set the model
    // produced entirely out of fiction (plain voice — a retry will not).
    //
    // S17a — and only when TMDb actually answered for every dropped title.
    // If any of them were never checked (the verify call or TMDb's lookup
    // failed), the set is an outage, not fiction: the one failure voice,
    // which rightly invites a retry. Still fail-closed — nothing unchecked
    // ships either way.
    if ((outcome.droppedUnverifiable ?? 0) > 0) {
      console.warn("[fake-title] verification unavailable — set emptied, failure voice", {
        category,
        produced: outcome.produced,
        droppedAsFake: outcome.droppedAsFake,
        droppedUnverifiable: outcome.droppedUnverifiable,
      });
      return { reks: [] };
    }
    if (outcome.droppedAsFake > 0) {
      console.warn("[fake-title] fresh AI search emptied by the guard", {
        category,
        produced: outcome.produced,
        droppedAsFake: outcome.droppedAsFake,
      });
      return { reks: [], notice: UNVERIFIED_SEARCH_NOTICE };
    }

    console.warn("[short-sets] fresh AI search returned empty", { category });
    return { reks: [] };
  }

  /* ------------------ POOL / PLAY MODE ------------------ */
  const pool = await fetchPool(category);
  const poolForSelection = applyIntentFilters(pool, getLastIntent(category));

  const textTokens = tokenizeText(text);
  const textFiltered =
    textTokens.length > 0
      ? poolForSelection.filter((r) => matchesTextIntent(r, textTokens))
      : poolForSelection;

  const finalPoolForSelection =
    textTokens.length > 0 && textFiltered.length >= 5
      ? textFiltered
      : poolForSelection;

  if (USE_DEER_TRAILS && mode === "pool") {
    const fromDeck = getTop5FromDeck(
      starterDeckId,
      finalPoolForSelection,
      sessionSeen
    );
    if (fromDeck.length === 5) return { reks: normalize(fromDeck) };
  }

  const usedTitles = new Set<string>();
  sessionSeen.forEach((t) => usedTitles.add(t));

  const candidates = finalPoolForSelection.filter(
    (r) => !usedTitles.has(seenKey(r.title))
  );

  const tierAnchor =
    pickWithTierBias({ candidates, sessionSeenCount: sessionSeen.size }) ?? null;

  let fallback = pickCohesiveFive({
    pool: finalPoolForSelection,
    usedTitles,
    anchorHint: tierAnchor,
    preferGenre: null,
  });

  if (fallback.length < 5) {
    // BANKED (title-recycling trace, layer 2 edge): this clears the whole
    // category's seen set, which the AI lane shares — a drained Play pool
    // wipes AI never-repeat memory too. Session-lifecycle work owns it.
    sessionSeen.clear();

    const usedAfterReset = new Set<string>();
    const candidatesAfterReset = finalPoolForSelection.filter(
      (r) => !usedAfterReset.has(r.title)
    );

    const tierAnchor2 =
      pickWithTierBias({ candidates: candidatesAfterReset, sessionSeenCount: 0 }) ?? null;

    fallback = pickCohesiveFive({
      pool: finalPoolForSelection,
      usedTitles: usedAfterReset,
      anchorHint: tierAnchor2,
      preferGenre: null,
    });
  }

  if (fallback.length < 5) {
    const anyUnseen = finalPoolForSelection.filter(
      (r) => !sessionSeen.has(seenKey(r.title))
    );
    fallback = [...fallback, ...anyUnseen].slice(0, 5);
  }

  fallback.forEach((r) => sessionSeen.add(seenKey(r.title)));
  return { reks: normalize(fallback) };
}

/* ------------------------------------------------------------------
   BACKFILL
   - AI session: generate fresh picks and take the first good one; on
     failure report {rek:null, exhausted:false} — never a pool fallback
   - Pool (Play) session: deterministic backfill; a drained pool reports
     {rek:null, exhausted:true} so the UI can say so honestly
------------------------------------------------------------------- */
export async function getBackfillRek(args: {
  current: Rek[];
  category?: string;
  vertical?: string;
  rawCategory?: string;
  likedTitles?: string[];
  dislikedTitles?: string[];
  // S1 — finished titles. Excluded on EVERY frontier route, not just the
  // fresh search, because "never returns" has to mean never.
  watchedTitles?: string[];
  // The session trail (kept cards, marking order oldest→newest). Present,
  // it anchors AI backfill the way a chain steer anchors the snap lane:
  // newest keep = seed, the rest = the line. Absent/empty = the old
  // bare-category behavior, unchanged.
  trailTitles?: string[];
  lastAction?: "like" | "dislike";
  lastActionTitle?: string;
  [key: string]: any;
}): Promise<{ rek: Rek | null; exhausted: boolean }> {
  const current = args.current ?? [];
  const rawCategory =
    args.category || args.vertical || args.rawCategory || "Movies";

  const { category } = parseRawQuery(`${rawCategory}||`);
  const sessionSeen = getSessionSeen(category);
  const intent = getLastIntent(category);

  if (intent?.mode === "ai") {
    // Trail-anchoring: a bare-category backfill prompt starves narrow
    // lanes (the questionless prompt was the disease, not the seen-
    // filter). With a trail, the newest keep rides the existing seedTitle
    // grammar ("smart more-like-this" — the same anchor MLT uses) and the
    // full line rides one context sentence, chain-steer class: continue
    // the line, newest weigh heaviest, never repeat. Zero trail
    // (dislike-only session) = the previous context, byte-identical.
    const trail = (args.trailTitles ?? []).filter(Boolean);
    const seedTitle = trail.length > 0 ? trail[trail.length - 1] : undefined;

    const context = [
      `Vertical: ${intent.category}`,
      intent.clarifier ? `Lane/Clarifier: ${intent.clarifier}` : "",
      intent.text ? `User text: ${intent.text}` : "",
      // Tone and trail COMPOSE: the backfill continues the liked line
      // WITHIN the tone — subject → tone → trail, one prompt.
      toneLineForVibe(intent.vibe, intent.clarifier || intent.category) ?? "",
      trail.length > 0
        ? `Session trail — titles the user KEPT this session, oldest to newest: ${trail
            .slice(-8)
            .join(
              ", "
            )}. Continue the line these define; the newest weigh heaviest. Never repeat them.`
        : "",
      args.lastAction ? `Last action: ${args.lastAction}` : "",
      args.lastActionTitle ? `On: ${args.lastActionTitle}` : "",
      "Backfill request after thumbs action. Generate the next best discovery picks.",
    ]
      .filter(Boolean)
      .join(" | ");

    const aiGenerated = await generateAIReks({
      category,
      count: MAX_AI_BACKFILL_OPTIONS,
      context,
      seedTitle,
      likedTitles: args.likedTitles,
      dislikedTitles: args.dislikedTitles,
      watchedTitles: args.watchedTitles,
      currentTitles: current.map((r) => r.title),
      seenTitles: sessionSeen,
      backfill: true,
      // S52 — a book is taken as it's written, like the set it joins: checked
      // to be real, and the first one that is ends the wait.
      ...(category === "Books" ? { onRek: () => false } : {}),
    });

    const chosen =
      aiGenerated?.find((r) => !sessionSeen.has(seenKey(r.title))) ?? null;
    if (chosen) {
      sessionSeen.add(seenKey(chosen.title));
      return { rek: chosen, exhausted: false };
    }
    // AI failure: report it — the caller keeps the slot empty. An AI
    // session is never backfilled from the pool.
    return { rek: null, exhausted: false };
  }

  const pool = await fetchPool(category);
  const filteredPool = applyIntentFilters(pool, intent);

  const textTokens = tokenizeText(intent?.text ?? "");
  const textFiltered =
    textTokens.length > 0
      ? filteredPool.filter((r) => matchesTextIntent(r, textTokens))
      : filteredPool;

  const poolForBackfill =
    textTokens.length > 0 && textFiltered.length >= 5 ? textFiltered : filteredPool;

  const used = new Set<string>();
  current.forEach((r) => used.add(seenKey(r.title)));
  sessionSeen.forEach((title) => used.add(title));

  const unseenCandidates = poolForBackfill.filter(
    (r) => !used.has(seenKey(r.title))
  );
  if (unseenCandidates.length === 0) return { rek: null, exhausted: true };

  const candidatePool = unseenCandidates.slice(0, 8);

  const ranked = rankMovieCandidates(candidatePool as any, {
    activeLane: null,
    likedTitles: args.likedTitles ?? [],
    dislikedTitles: args.dislikedTitles ?? [],
    moreLikeThisTitle: args.lastActionTitle ?? null,
  }) as Rek[];

  const candidate =
    ranked[0] ??
    pickWithTierBias({
      candidates: unseenCandidates,
      sessionSeenCount: sessionSeen.size,
    }) ??
    unseenCandidates[0];

  sessionSeen.add(seenKey(candidate.title));
  return { rek: normalize([candidate])[0], exhausted: false };
}

/* ------------------------------------------------------------------
   + MORE LIKE THIS
   - Always seed-aware full AI generation: the tap names a seed, which
     is a deliberate act — it flips the category session to AI mode
     (one-way; only another Play press re-enters pool).
   - Empty result = AI failure, surfaced honestly by the caller. There
     is no pool similarity fallback, so MLT can never exhaust the pool.
------------------------------------------------------------------- */
export async function getMoreLikeThisSet(args: {
  seed: Rek;
  category?: string;
  likedTitles?: string[];
  dislikedTitles?: string[];
  // S1 — finished titles; see getBackfillRek.
  watchedTitles?: string[];
  // S45 — each pick as it lands; false (five are up) stops the generation.
  onCard?: (rek: Rek) => boolean;
  [key: string]: any;
}): Promise<Rek[]> {
  const seed = args.seed;
  const rawCategory = args.category || "Movies";
  const { category } = parseRawQuery(`${rawCategory}||`);
  const sessionSeen = getSessionSeen(category);

  // Promote the session: keep the prior intent's context (lane, text) as
  // flavor, but the mode is now AI — subsequent thumbs backfills follow it.
  // S24a — a Books search with a "Compare to" reference passes its own
  // query (`rawQuery`): that search's lane and vibe, not the last one's.
  const fromQuery = typeof args.rawQuery === "string" && args.rawQuery ? parseRawQuery(args.rawQuery) : null;
  const prior = fromQuery
    ? { category, clarifier: fromQuery.clarifier, text: fromQuery.text, vibe: fromQuery.vibe, mode: "ai" as const }
    : getLastIntent(category);
  const intent: Intent = {
    category,
    clarifier: prior?.clarifier ?? "",
    text: prior?.text ?? "",
    vibe: prior?.vibe ?? null,
    mode: "ai",
  };
  setLastIntent(intent);

  const context = [
    `Vertical: ${intent.category}`,
    intent.clarifier ? `Lane/Clarifier: ${intent.clarifier}` : "",
    intent.text ? `User text: ${intent.text}` : "",
    // An active vibe survives the chain: MLT extends the line in-tone.
    toneLineForVibe(intent.vibe, intent.clarifier || intent.category) ?? "",
    "Action: +MoreLikeThis",
  ]
    .filter(Boolean)
    .join(" | ");

  const aiGenerated = await generateAIReks({
    category,
    count: MAX_AI_ITEMS,
    context,
    seedTitle: seed?.title,
    likedTitles: args.likedTitles,
    dislikedTitles: args.dislikedTitles,
    watchedTitles: args.watchedTitles,
    seenTitles: sessionSeen,
    ...(args.onCard
      ? {
          onRek: (r: Rek) => {
            sessionSeen.add(seenKey(r.title));
            return args.onCard!(r);
          },
        }
      : {}),
  });

  if (aiGenerated && aiGenerated.length > 0) {
    aiGenerated.forEach((r) => sessionSeen.add(seenKey(r.title)));
    return aiGenerated.slice(0, 5);
  }

  return [];
}


