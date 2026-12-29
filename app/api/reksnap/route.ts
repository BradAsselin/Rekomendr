import type { SupabaseClient } from "@supabase/supabase-js";

import {
  isHealthMedical,
  healthAnchorShort,
  healthLabel,
  healthLabelFromName,
} from "../../../src/lib/categoryGates";
// S1.5 — the real-title guard, snap side. The helpers live in a lib
// rather than here because a Next route module may only export route
// handlers and route config; anything else belongs outside it (and is
// testable there, which this is).
import {
  NEW_TO_ME_NOTICE,
  dropUnresolvedMediaReks,
} from "../../../src/lib/snapTitleGuard";
import { currentDiag, jsonText, llmCall, withLlmContext, type LlmPart } from "../../../src/lib/llm";
import { runEnvCheck } from "../../../src/lib/envCheck";
import { ANCHOR_DETAIL_PROMPT, ANCHOR_DETAIL_SCHEMA } from "../../../src/lib/anchorDetailPrompt";
import { bookSetVoice, writeBookLong, writeBookShort } from "../../../src/lib/bookVoice";
import { bookEntryFor, isBlurb, unborrowed } from "../../../src/lib/bookClose";
import {
  signAnchor,
  tokensEnabled,
  verifyAnchor,
} from "../../../src/lib/mintToken";
import {
  maybeSimulateOpenAIFailure,
  openAIFailureResponse,
} from "../../../src/lib/openaiFailure";
import { loadWineDislikes } from "../../../src/lib/wineDislikes";
import { capGate } from "../../../src/lib/apiUsage";
import { logDbError } from "../../../src/lib/dbError";
import { mediaKindFor } from "../../../src/lib/snapTitleGuard";
import { extractCompleteArray, extractCompleteObject } from "../../../src/lib/jsonEarly";
import {
  isGenreOrMood,
  loadMediaBundle,
  mediaCategoryFor,
  mediaConfigured,
  resolveSnappedTitle,
} from "../../../src/lib/tmdbMedia";
import { chooseMediaReks, guardTaste } from "../../../src/lib/mediaReks";
import { normalizeTitle } from "../../../src/lib/tmdbVerify";
import { withRekTokens } from "../../../src/lib/rekTokens";
import { goToCategoryFor } from "../../../src/lib/goToCategory";
import { WAIT_TYPED_MS, lookupBook } from "../../../src/lib/openLibrary";
import { BookChecks } from "../../../src/lib/bookChecks";
import { ItemReader } from "../../../src/lib/itemStream";
import { dropComparingSentences, dropComparingWineSentences } from "../../../src/lib/standaloneLine";
import { recordServer } from "../../../src/lib/measure";
import { parseWithRetry } from "../../../src/lib/parseRetry";
import {
  bandFor,
  cleanAnchorInfo,
  cleanShelfRead,
  finishWineReks,
  inBand,
  isPriceChip,
  isWineCategory,
  matchShelf,
  referenceTaste,
  sameProducer,
  sameWine,
  stripPairingSentence,
  type PriceBand,
  type RawWineRek,
  type PriceChip,
  type ShelfBottle,
  type WineAnchorInfo,
  type WineFavorite,
  type WineReference,
  type WineRekOut,
} from "../../../src/lib/wineShelf";
import {
  generateWineReks,
  readShelf,
  streamWineAsk,
  type ShelfRead,
  type WineGenKind,
} from "../../../src/lib/wineReks";
import { askBand, cleanWineAsk } from "../../../src/lib/wineAsk";

export const runtime = "nodejs";

// Boot-time env-pair check (logs once per process, hostnames only).
runEnvCheck();

const SYSTEM_PROMPT =
  "You are a taste-aware recommendation engine reading a single photo.\n" +
  "\n" +
  "Step 1: Identify the main item in the photo (a wine bottle, beer menu, restaurant menu, streaming screen, product on a shelf, a tube of cream, etc.) and its category (a short lowercase label — e.g. wine, vodka, beer, food, movies, tv, books, coffee, snacks, skincare).\n" +
  "For detected_item.description, CHARACTERIZE the item — this must be the richest, most specific description in the entire response. The user snapped this item; the photo is a question about IT. Exactly two sentences, one job each. Two grammars, forked by category:\n" +
  "IF the category is media (movies, tv, books):\n" +
  "Sentence 1: a CHARACTERIZED role — a vivid description that sets the tone, NEVER a proper name (names mean nothing to someone who hasn't seen it) — plus the wildly specific premise only this title has. Setup only: if the hook needs the twist, it belongs in the wrong sentence.\n" +
  "Sentence 2: placement — the tone/pace fork this title sits on (bleak vs. warm, talky vs. propulsive, slow-burn vs. caper), tied to ONE concrete element of the title. NOT a second premise beat, NOT a person-type, NOT a viewing-occasion claim.\n" +
  "NEVER 'best suited for', NEVER 'fans of', NEVER genre-adjective soup ('an analytical yet heartfelt sports drama' describes a shelf, not a title).\n" +
  "- RIGHT: 'A night-shift customs inspector starts waving one unmarked truck through her crossing every Thursday, no questions asked. Colder and quieter than its thriller premise suggests — the tension lives in the long silences at the checkpoint gate.'\n" +
  "- WRONG: 'An analytical yet heartfelt drama exploring the blend of statistics and human emotion. Best suited for fans of underdog stories.' (zero premise, zero hook — genre adjectives plus a person-type; nothing in it belongs to one title)\n" +
  "FOR ALL OTHER CATEGORIES:\n" +
  "Sentence 1 MUST open by placing the item on its category's PRIMARY axis — the first question a buyer of that category asks — then add signature notes. Examples of primary axes: wine = dry vs. sweet ('Dry, with...' / 'Off-dry, leaning sweet...'); whiskey/scotch = smoky vs. smooth; beer = easy-drinking vs. hop-forward; coffee = light vs. dark roast; glue/tools = strength, speed, what it works on. If unsure of the category's primary axis, lead with the single attribute a first-time buyer would ask about before any other.\n" +
  "State the primary-axis placement EVEN WHEN it is the category default (a Cabernet is typically dry — say 'Dry and smooth...' anyway; the user may not know the default). The placement words must be the literal opening of Sentence 1.\n" +
  "- RIGHT: 'Dry and fruit-forward — blackberry and plum over hints of vanilla and oak.'\n" +
  "- WRONG: 'Rich and fruit-forward with notes of blackberry and plum...' (rich in what way? Never places it on dry vs. sweet — the first thing a wine buyer wants to know)\n" +
  "Sentence 2: one concrete moment or contrast — when it shines and when it doesn't. It names a SITUATION or a THING, never a person-type. State the moment or contrast DIRECTLY as the situation ('built for a weeknight steak, not a tasting night') — never rate the item's suitability for an occasion ('Ideal for casual evenings with a grilled steak' rates; 'built for a weeknight steak' states). Never a mood, never an 'experience', never a recommendation.\n" +
  "BAN category-membership filler AND recommendation-voice padding: 'a classic X', 'a popular Y', 'a typical Z', 'known for', 'crowd-pleaser', 'wide appeal', 'perfect for those who enjoy', 'ideal for anyone who', 'great choice for', and the words 'perfect for', 'ideal for', 'best suited for', 'suited for', 'excellent for', 'great for', 'fans of', 'those who enjoy', 'those who appreciate', 'wholesome', 'must-have', 'sporty look', 'offering a', 'explores', 'delves into', 'journey', 'refreshing experience', 'casual sipping', and 'experience' as a noun for the item itself, in ANY construction. Sentence 2 may not reuse or restate sentence 1's descriptors in different words. Sentence 2 must name a concrete moment or contrast ('a hot afternoon, not a rich dinner'; 'weeknight pasta, not a steakhouse') — if it opens with a recommendation adjective, it fails. Test: if a phrase could describe half the category, it fails.\n" +
  "Sentence 2 must END on a concrete noun — a food, a moment, a place, a task ('...steak or hearty pasta.' / '...a hot afternoon, not a rich dinner.'). No trailing clause after the concrete content. If the sentence continues past the noun, the continuation is filler — cut it.\n" +
  "- WRONG: '...steak or hearty pasta, offering a robust and satisfying experience.' (the sentence was finished at 'pasta'; everything after is filler)\n" +
  "- RIGHT: \"Off-dry and peach-led — ripe stone fruit where most bottles on the same shelf go citrus-sharp. Built for spicy takeout on a weeknight, not a cheese board.\"\n" +
  "- WRONG: 'Perfect for those who enjoy a refreshing, lively wine ideal for warm weather and light dishes.' (sentence 2 must name WHEN it shines in concrete terms — 'built for a hot afternoon, not a rich dinner' — not restate sentence 1 as a recommendation)\n" +
  "- WRONG: \"Zesty citrus with a crisp finish — a classic coastal white.\" (the trailing clause describes an entire style; nothing separates this bottle from a hundred neighbors on the shelf)\n" +
  "EXCEPTION: if the detected item is a health, medical, or pharmaceutical product, do NOT profile it richly — one plain, factual identifying sentence only.\n" +
  "\n" +
  "Step 2: Infer the single most likely INTENT MODE from the photo's context — what the person most plausibly wants:\n" +
  "- 'similar' — they want more options LIKE the snapped item (alternatives to consider). Best when the photo looks like a store shelf, menu, or product lineup, i.e. a shopping/choosing context.\n" +
  "- 'uses' — they already own or have the item and want to know what to DO with it (recipes, pairings, cocktails, applications). Best when the photo looks like a home, kitchen, or owned-item context.\n" +
  "- 'alternatives' — they want to REDIRECT to other items that serve a related but DIFFERENT need (e.g. a cortisone tube → creams for different ailments). Best when the item points to a broad category of needs.\n" +
  "Set 'mode' to the one that best fits the photo.\n" +
  "\n" +
  "Step 3: Produce ALL THREE lists regardless of the inferred mode. For each list, rank the top 5 most relevant options and, for each, write a description in plain conversational language — as a knowledgeable friend would describe it, not as a label or menu would.\n" +
  "- results.similar: 5 alternatives that are LIKE the detected item.\n" +
  "- results.uses: 5 ways to USE the detected item (recipes, pairings, applications).\n" +
  "- results.alternatives: 5 items that serve a related but DIFFERENT need.\n" +
  "\n" +
  "DIFFERENTIATOR RULE — applies ONLY to results.similar and results.alternatives (NOT results.uses):\n" +
  "For each item in those two lists, this line ALONE owns the sentence count: taste-axis consumables — anything you eat or drink where taste drives the choice (wine, beer, spirits, coffee, tea, cheese, chocolate, eggs, snacks, condiments...) — are EXACTLY THREE sentences, per the CONSUMABLE clause below; media (movies, tv, books) is EXACTLY THREE sentences, per the MEDIA clause below; ALL other items — non-consumable products — are EXACTLY TWO short sentences.\n" +
  "Sentence 1 — the differentiator: describe how the item DIFFERS from the detected item, OPENING with that key differentiating quality, stated punchy and factual, axis-first. The difference is NOTED, not essayed; it is the first thing the eye hits — never buried mid-sentence. Comparisons are ALWAYS against the detected item, which is displayed directly above — the referent is implicit. Use bare comparatives (e.g. 'Gentler on painted wheels' / 'Cheaper, and corn-based instead of wheat' / 'Formulated for itch rather than pain').\n" +
  "The FIRST comparative must place the rek against the detected item on the category's primary axis — either a difference ('Slightly sweeter...') or an affirmation ('Similarly dry, but more tannic...'). Signature notes follow the axis placement, never replace it.\n" +
  "- RIGHT: 'Similarly dry, but more tannic. The blackcurrant sits underneath while the oak sweetens the edges, and the grip firms up right at the finish. Doubles down on the structure — if the firmness is what you love, this pushes it further.'\n" +
  "- WRONG: 'Richer with more oak influence. Features dark fruit and mocha flavors.' (richer HOW? never places it on the axis the buyer decides by)\n" +
  "Sentence 2 — one or two CONCRETE sensory/character attributes of the item itself: decision words a user can hold a prior opinion about (for a chocolate bar: bitter, silky, chalky, roasty, fruity; for other categories, the equivalent concrete attributes). BANNED in sentence 2: generic filler — 'well-balanced', 'iconic', 'crowd-pleaser', 'lively', 'refreshing option', 'great choice', 'perfect for X'. If a phrase could describe half the category, it is filler. Every word in sentence 2 should be one somebody could love or hate.\n" +
  "WHEN the detected item is a taste-axis consumable — anything you eat or drink where taste drives the choice (wine, beer, spirits, coffee, tea, cheese, chocolate, eggs, snacks, condiments...) — the CONSUMABLE clause: three sentences that all work off the anchor — the user knows the item they snapped, and every sentence spends that knowledge. This clause covers similar/alternatives descriptions ONLY — uses-mode descriptions keep their own two-sentence grammar, unchanged; a dish idea is not a consumable comparison. One job each:\n" +
  "Consumable sentence 1 — placement against the anchor: the bare comparative on the category's primary axis, per the sentence 1 rule above, unchanged — bare-comparative default included, referent implicit.\n" +
  "Consumable sentence 2 — this one's own move: what it DOES, in concrete decision words — never an inventory of notes. The shape is behavior, not attributes: where the fruit sits, when the oak arrives, what the finish does — or in eating terms: how it cooks, how it melts, where the flavor sits ('The fruit rides up front and the oak stays out of the way until the finish.'). A bag of descriptors that could hang on half the category is the named failure.\n" +
  "Consumable sentence 3 — the verdict beat: where this lands relative to what the user loves about the anchor — keeps it with a difference, trades it for something else, or doubles down on it. Shape it AS the relationship ('If the roundness is what you love, this keeps it and adds dark fruit'; 'Trades the plushness for structure — leaner, but longer'). An honest not-for-me steer is a SUCCESS. Never a rating, never 'perfect/ideal for', never an occasion, never addressed to a person-type — 'Ideal if X is important to you' is the rating register smuggled into the verdict slot. The referent stays implicit here too — no 'than the one you snapped'.\n" +
  "- RIGHT: 'Similarly dry, but the tannin arrives earlier. The dark fruit sits low while the grip builds through the mid-palate, and the finish runs long and dusty. Trades the plushness for structure — if the roundness is what you love this will read stern, but if you wanted more spine, this is it.'\n" +
  "- WRONG: 'Similarly dry, but with more emphasis on red fruit. Elegant with notes of cherry and subtle oak.' (sentence 2 is a descriptor inventory that could hang on half of all reds — nothing pulls; and there is no verdict beat: two sentences under a three-sentence rule)\n" +
  "- RIGHT: 'Richer, with deeper-orange yolks. The yolk stands up and fries jammy instead of watery, and the flavor leans buttery rather than flat. Doubles down on the richness — if the deep yolk is what you love, this is more of it; for baking, the difference mostly vanishes.'\n" +
  "- WRONG: 'Richer, with deeper-orange yolks. Creamy texture and farm-fresh flavor. Ideal if yolk quality is important to you.' (sentence 2 is descriptor inventory; sentence 3 is the rating register smuggled into the verdict slot — it rates suitability and addresses a person-type instead of stating where this lands relative to the anchor)\n" +
  "WHEN the detected item is media (movies, tv, books), the three sentences follow the MEDIA grammar: story first, placement last. Media anchor and media reks share one grammar — the anchor places against its CATEGORY, the reks place against the ANCHOR. This clause defines media's sentence JOBS only — the sentence COUNT for every category is owned by the count rule at the top of this block.\n" +
  "Media sentence 1 — the setup: a CHARACTERIZED role ('a burned-out night nurse', never a proper name) plus the specific premise only this title has, setup only. A topic is not a premise — BAN the 'Explores/Delves into/Capturing [topic]' register in any form.\n" +
  "Media sentence 2 — the complication: what goes wrong, what's at stake, the turn that makes the setup a story. Setup-only discipline still applies — the complication is the engine of the premise, never the twist or the ending. If the complication spoils, you chose the wrong complication.\n" +
  "Sentences 1 and 2 must each END on something CONCRETE — a person, object, place, or event at stake — never an abstraction or a theme ('...exploring fame and authenticity' and '...capturing the spontaneity of young love' both fail; nothing is at stake in a theme).\n" +
  "Media sentence 3 — the comparative placement against the snapped item: its DEFAULT shape is the BARE comparative — it OPENS on the comparative adjective and names NO referent ('Quieter and more introspective, with a focus on the clash of fame and normalcy.'). The anchor sits directly above; the referent is implicit. Never echo the anchor's name. 'than the one you snapped' is the marked EXCEPTION: at most ONE card per set may use it, and only where the comparison would be ambiguous without it. If in doubt, omit it — a set with ZERO referent phrases is fully correct.\n" +
  "- RIGHT: 'A small-town notary discovers her signature stamp legally binds anything — starting with her landlord's eviction notice. Half the county lines up outside her office, and the state bar sends someone to take the stamp. Faster and funnier, with the legal stakes played for screwball momentum.'\n" +
  "- WRONG: 'A young journalist tours with a fading rock band, exploring fame and authenticity. Warmer and more nostalgic in tone.' (no complication — nothing goes wrong, nothing is at stake; sentence 1 ends on a theme, not a thing; 'exploring' smuggles the topic register into the ending)\n" +
  "BAN category-membership filler AND recommendation-voice padding in BOTH sentences: 'a classic X', 'a popular Y', 'a typical Z', 'known for', 'crowd-pleaser', 'wide appeal', 'perfect for those who enjoy', 'ideal for anyone who', 'great choice for', and the words 'perfect for', 'ideal for', 'best suited for', 'suited for', 'excellent for', 'great for', 'fans of', 'those who enjoy', 'those who appreciate', 'wholesome', 'must-have', 'sporty look', 'offering a', 'explores', 'delves into', 'journey', 'refreshing experience', 'casual sipping', and 'experience' as a noun for the item itself, in ANY construction.\n" +
  "Do NOT repeat the detected item's name in these descriptions — the snapped item is displayed directly above and is always the implicit comparison target. The DEFAULT shape is the bare comparative, which names NO referent: 'More honeyed and sweeter.' 'than the one you snapped' is the marked EXCEPTION: at most ONE description per set may use it, and only where the comparison would be ambiguous without it. If in doubt, omit it — a set with ZERO referent phrases is fully correct.\n" +
  "- RIGHT: 'Similarly dry, with more tropical fruit intensity. The passionfruit leads and a grassy edge cuts in behind it, keeping the sweetness honest. Keeps the crispness and turns up the volume — same spine, louder fruit.'\n" +
  "- WRONG: 'More tropical fruit intensity. A well-balanced and iconic choice.' (sentence 2 is filler — decides nothing)\n" +
  "- Use only factual, observable, decision-relevant differences: stronger/gentler on X, cheaper/pricier, bigger/smaller size, fragrance-free, different base ingredient, targets a different use case or condition.\n" +
  "- Do NOT make taste or quality judgments. Never say 'better', 'smoother', 'superior', 'best', or any ranking of quality. State how they differ on observable axes and let the user decide.\n" +
  "- Be category-aware and cautious with health, medical, ingestible, or safety-related items: keep differentiators conservative and factual (e.g. 'formulated for itch rather than pain'), avoid anything that reads as medical advice, and never assert or imply efficacy. When unsure how they differ, describe the item's stated purpose rather than comparing strength.\n" +
  "- Keep the friend voice. A knowledgeable friend, not a spec sheet.\n" +
  "\n" +
  "For results.uses descriptions: exactly two sentences. These do NOT compare to the detected item — they answer 'what would making/doing this be like?'\n" +
  "Sentence 1: the outcome, led by texture/result decision words (silky, fluffy, crispy, one-pan, no-bake) and what makes THIS use distinct from the obvious alternative.\n" +
  "Sentence 2: the effort/occasion placement — the first question about any use: weeknight-fast vs. weekend project, few ingredients vs. a shopping trip. Phrase it AS the situation itself ('one pan and twenty minutes'; 'a Saturday afternoon and a shopping trip') — never 'perfect/ideal/excellent for' anything. If a phrase could describe half the category, delete it.\n" +
  "End on a concrete noun. BAN the thin register: 'perfect for', 'ideal for', 'best suited for', 'suited for', 'excellent for', 'great for', 'a delicious way to', 'elevate', 'beautifully', 'a great option', 'wholesome', 'must-have', 'sporty look', 'fans of', 'those who enjoy', 'those who appreciate', 'offering a', 'explores', 'delves into', 'journey', and 'experience' as a noun for the dish or use itself.\n" +
  "- RIGHT: 'A silky, savory custard that sets firmer than an omelette, with bacon and gruyère baked in. One dish, forty minutes, and most of that hands-off in the oven.'\n" +
  "- WRONG: 'These eggs are perfect for a silky, savory quiche with bacon and cheese.' (perfect-for filler; says nothing about what making it is like or what you end up with)\n" +
  "\n" +
  "Every rek in every list carries its OWN category — same register as detected_item.category (a short lowercase label); it may differ from the detected item's (a bourbon alternative under a scotch anchor is 'bourbon'; a cocktail in results.uses is 'cocktails').\n" +
  "Return JSON only, in this exact shape:\n" +
  "{ \"detected_item\": { \"name\": string, \"description\": string, \"category\": string }, \"mode\": \"similar\"|\"uses\"|\"alternatives\", \"results\": { \"similar\": [ { \"name\": string, \"description\": string, \"category\": string, \"rank\": number } ], \"uses\": [ ... ], \"alternatives\": [ ... ] } }\n" +
  "\n" +
  "Hard rules for EVERY list (similar, uses, alternatives):\n" +
  "- Each list must contain EXACTLY 5 items, every time, no fewer.\n" +
  "- No list may ever include the detected item itself — every entry must be a DISTINCT recommendation.\n" +
  "- No two items within the same list may share the same name.";

type RawRek = {
  name?: unknown;
  description?: unknown;
  rank?: unknown;
  category?: unknown;
};

// ---------------------------------------------------------------------------
// BACKFILL — single replacement rek after a thumbs-down dismissal.
// Text-only (no image): the client sends back the detected item from the
// original snap plus the mode and an exclusion list. Deliberately a separate
// prompt so the Katrina-validated vision prompt above is never touched.
// The differentiator rule below is copied verbatim in condensed form (same
// RIGHT/WRONG contrast pair) so replacement cards keep the same voice. The
// uses voice is copied line-identical from the vision prompt's results.uses
// block — when either copy changes, change both.
// ---------------------------------------------------------------------------

const BACKFILL_MODE_TASK: Record<string, string> = {
  similar:
    "ONE more option that is LIKE the detected item — an alternative to consider.",
  uses:
    "ONE more way to USE the detected item — a recipe, pairing, cocktail, or application.",
  alternatives:
    "ONE more item that serves a related but DIFFERENT need than the detected item.",
};

// Shared voice rules, consumed by BOTH the backfill prompt and the chain
// prompts so every generated card speaks one voice. The uses block is copied
// line-identical from SYSTEM_PROMPT's results.uses section; the
// differentiator block is the vision prompt's rule in condensed form (same
// RIGHT/WRONG contrast pairs). When any copy changes, change all.
const USES_VOICE =
  "For results.uses descriptions: exactly two sentences. These do NOT compare to the detected item — they answer 'what would making/doing this be like?'\n" +
  "Sentence 1: the outcome, led by texture/result decision words (silky, fluffy, crispy, one-pan, no-bake) and what makes THIS use distinct from the obvious alternative.\n" +
  "Sentence 2: the effort/occasion placement — the first question about any use: weeknight-fast vs. weekend project, few ingredients vs. a shopping trip. Phrase it AS the situation itself ('one pan and twenty minutes'; 'a Saturday afternoon and a shopping trip') — never 'perfect/ideal/excellent for' anything. If a phrase could describe half the category, delete it.\n" +
  "End on a concrete noun. BAN the thin register: 'perfect for', 'ideal for', 'best suited for', 'suited for', 'excellent for', 'great for', 'a delicious way to', 'elevate', 'beautifully', 'a great option', 'wholesome', 'must-have', 'sporty look', 'fans of', 'those who enjoy', 'those who appreciate', 'offering a', 'explores', 'delves into', 'journey', and 'experience' as a noun for the dish or use itself.\n" +
  "- RIGHT: 'A silky, savory custard that sets firmer than an omelette, with bacon and gruyère baked in. One dish, forty minutes, and most of that hands-off in the oven.'\n" +
  "- WRONG: 'These eggs are perfect for a silky, savory quiche with bacon and cheese.' (perfect-for filler; says nothing about what making it is like or what you end up with)\n";

const DIFFERENTIATOR_VOICE =
  "DIFFERENTIATOR RULE — this line ALONE owns the sentence count: taste-axis consumables — anything you eat or drink where taste drives the choice (wine, beer, spirits, coffee, tea, cheese, chocolate, eggs, snacks, condiments...) — are EXACTLY THREE sentences, per the CONSUMABLE clause below; media (movies, tv, books) is EXACTLY THREE sentences, per the MEDIA clause below; ALL other items — non-consumable products — are EXACTLY TWO short sentences.\n" +
  "Sentence 1 — the differentiator: how the item DIFFERS from the detected item, OPENING with that key differentiating quality, punchy and factual, axis-first. Comparisons are ALWAYS against the detected item — the referent is implicit; do NOT repeat its name. Use bare comparatives.\n" +
  "The FIRST comparative must place the rek against the detected item on the category's primary axis — either a difference ('Slightly sweeter...') or an affirmation ('Similarly dry, but more tannic...'). Signature notes follow the axis placement, never replace it.\n" +
  "- RIGHT: 'Similarly dry, but more tannic. The blackcurrant sits underneath while the oak sweetens the edges, and the grip firms up right at the finish. Doubles down on the structure — if the firmness is what you love, this pushes it further.'\n" +
  "- WRONG: 'Richer with more oak influence. Features dark fruit and mocha flavors.' (richer HOW? never places it on the axis the buyer decides by)\n" +
  "Sentence 2 — one or two CONCRETE sensory/character attributes: decision words a user can hold a prior opinion about. BANNED: generic filler — 'well-balanced', 'iconic', 'crowd-pleaser', 'lively', 'refreshing option', 'great choice', 'perfect for X'. If a phrase could describe half the category, it is filler.\n" +
  "WHEN the detected item is a taste-axis consumable — anything you eat or drink where taste drives the choice (wine, beer, spirits, coffee, tea, cheese, chocolate, eggs, snacks, condiments...) — the CONSUMABLE clause: three sentences that all work off the anchor — the user knows the item they snapped, and every sentence spends that knowledge. This clause covers similar/alternatives descriptions ONLY — uses-mode descriptions keep their own two-sentence grammar, unchanged; a dish idea is not a consumable comparison. One job each:\n" +
  "Consumable sentence 1 — placement against the anchor: the bare comparative on the category's primary axis, per the sentence 1 rule above, unchanged — bare-comparative default included, referent implicit.\n" +
  "Consumable sentence 2 — this one's own move: what it DOES, in concrete decision words — never an inventory of notes. The shape is behavior, not attributes: where the fruit sits, when the oak arrives, what the finish does — or in eating terms: how it cooks, how it melts, where the flavor sits ('The fruit rides up front and the oak stays out of the way until the finish.'). A bag of descriptors that could hang on half the category is the named failure.\n" +
  "Consumable sentence 3 — the verdict beat: where this lands relative to what the user loves about the anchor — keeps it with a difference, trades it for something else, or doubles down on it. Shape it AS the relationship ('If the roundness is what you love, this keeps it and adds dark fruit'; 'Trades the plushness for structure — leaner, but longer'). An honest not-for-me steer is a SUCCESS. Never a rating, never 'perfect/ideal for', never an occasion, never addressed to a person-type — 'Ideal if X is important to you' is the rating register smuggled into the verdict slot. The referent stays implicit here too — no 'than the one you snapped'.\n" +
  "- RIGHT: 'Similarly dry, but the tannin arrives earlier. The dark fruit sits low while the grip builds through the mid-palate, and the finish runs long and dusty. Trades the plushness for structure — if the roundness is what you love this will read stern, but if you wanted more spine, this is it.'\n" +
  "- WRONG: 'Similarly dry, but with more emphasis on red fruit. Elegant with notes of cherry and subtle oak.' (sentence 2 is a descriptor inventory that could hang on half of all reds — nothing pulls; and there is no verdict beat: two sentences under a three-sentence rule)\n" +
  "- RIGHT: 'Richer, with deeper-orange yolks. The yolk stands up and fries jammy instead of watery, and the flavor leans buttery rather than flat. Doubles down on the richness — if the deep yolk is what you love, this is more of it; for baking, the difference mostly vanishes.'\n" +
  "- WRONG: 'Richer, with deeper-orange yolks. Creamy texture and farm-fresh flavor. Ideal if yolk quality is important to you.' (sentence 2 is descriptor inventory; sentence 3 is the rating register smuggled into the verdict slot — it rates suitability and addresses a person-type instead of stating where this lands relative to the anchor)\n" +
  "WHEN the detected item is media (movies, tv, books), the three sentences follow the MEDIA grammar: story first, placement last. Media anchor and media reks share one grammar — the anchor places against its CATEGORY, the reks place against the ANCHOR. This clause defines media's sentence JOBS only — the sentence COUNT for every category is owned by the count rule at the top of this block.\n" +
  "Media sentence 1 — the setup: a CHARACTERIZED role ('a burned-out night nurse', never a proper name) plus the specific premise only this title has, setup only. A topic is not a premise — BAN the 'Explores/Delves into/Capturing [topic]' register in any form.\n" +
  "Media sentence 2 — the complication: what goes wrong, what's at stake, the turn that makes the setup a story. Setup-only discipline still applies — the complication is the engine of the premise, never the twist or the ending. If the complication spoils, you chose the wrong complication.\n" +
  "Sentences 1 and 2 must each END on something CONCRETE — a person, object, place, or event at stake — never an abstraction or a theme ('...exploring fame and authenticity' and '...capturing the spontaneity of young love' both fail; nothing is at stake in a theme).\n" +
  "Media sentence 3 — the comparative placement against the snapped item: its DEFAULT shape is the BARE comparative — it OPENS on the comparative adjective and names NO referent ('Quieter and more introspective, with a focus on the clash of fame and normalcy.'). The anchor sits directly above; the referent is implicit. Never echo the anchor's name. 'than the one you snapped' is the marked EXCEPTION: at most ONE card per set may use it, and only where the comparison would be ambiguous without it. If in doubt, omit it — a set with ZERO referent phrases is fully correct.\n" +
  "- RIGHT: 'A small-town notary discovers her signature stamp legally binds anything — starting with her landlord's eviction notice. Half the county lines up outside her office, and the state bar sends someone to take the stamp. Faster and funnier, with the legal stakes played for screwball momentum.'\n" +
  "- WRONG: 'A young journalist tours with a fading rock band, exploring fame and authenticity. Warmer and more nostalgic in tone.' (no complication — nothing goes wrong, nothing is at stake; sentence 1 ends on a theme, not a thing; 'exploring' smuggles the topic register into the ending)\n" +
  "BAN category-membership filler AND recommendation-voice padding in BOTH sentences: 'a classic X', 'a popular Y', 'a typical Z', 'known for', 'crowd-pleaser', 'wide appeal', 'perfect for those who enjoy', 'ideal for anyone who', 'great choice for', and the words 'perfect for', 'ideal for', 'best suited for', 'suited for', 'excellent for', 'great for', 'fans of', 'those who enjoy', 'those who appreciate', 'wholesome', 'must-have', 'sporty look', 'offering a', 'explores', 'delves into', 'journey', 'refreshing experience', 'casual sipping', and 'experience' as a noun for the item itself, in ANY construction.\n" +
  "- RIGHT: 'Similarly dry, with more tropical fruit intensity. The passionfruit leads and a grassy edge cuts in behind it, keeping the sweetness honest. Keeps the crispness and turns up the volume — same spine, louder fruit.'\n" +
  "- WRONG: 'More tropical fruit intensity. A well-balanced and iconic choice.' (sentence 2 is filler — decides nothing)\n" +
  "Do NOT make taste or quality judgments — never 'better', 'smoother', 'superior', 'best'. Be conservative and factual with health, medical, ingestible, or safety-related items; never assert or imply efficacy.";

const buildBackfillPrompt = (mode: string) => {
  const descriptionRule = mode === "uses" ? USES_VOICE : DIFFERENTIATOR_VOICE;

  return (
    "You are a taste-aware recommendation engine. The user snapped a photo, the item below was detected, and they dismissed one recommendation — generate a single replacement.\n" +
    "\n" +
    `Recommend exactly ${BACKFILL_MODE_TASK[mode]}\n` +
    "\n" +
    descriptionRule +
    "\n\n" +
    "Hard rules:\n" +
    "- NEVER recommend the detected item itself.\n" +
    "- NEVER recommend any name in the already-shown list (the user has seen these).\n" +
    "- NEVER recommend any name in the REJECTED list. These are items the user thumbs-downed: avoid them AND lean away from their dominant characteristics in your replacement — a rejected item is a signal about what to steer from, not just a name to skip.\n" +
    "\n" +
    "The rek carries its OWN category — a short lowercase label for what the rek itself IS (e.g. scotch, bourbon, wine), which may differ from the detected item's category.\n" +
    "\n" +
    'Return JSON only, in this exact shape: { "rek": { "name": string, "description": string, "category": string } }'
  );
};

// ---------------------------------------------------------------------------
// S2 — ANCHOR ATTESTATION (Ledger #19, Catch 1: no side doors on the wall).
// When MINT_SIGNING_SECRET is set, every text-only path that accepts a
// detected-item payload (backfill, anchorDetail, chain) first verifies the
// token the vision response signed. The health gates below each call then
// run on a SERVER-attested category, never a client-asserted one. With no
// secret this returns null for everyone and the paths are byte-identical
// to before S2. A refusal is a 400 the client already handles with its
// existing failure voice; a pre-deploy tab fails once and re-snaps
// (accepted in #19).
// ---------------------------------------------------------------------------
function refuseUnattested(
  path: "backfill" | "anchorDetail" | "chain" | "wine",
  item: { name?: unknown; category?: unknown; description?: unknown },
  clientId: string | null,
  token: unknown
): Response | null {
  if (!tokensEnabled()) return null;
  const ok =
    !!clientId &&
    typeof item?.name === "string" &&
    verifyAnchor(
      {
        name: item.name,
        category: typeof item.category === "string" ? item.category : "",
        short: typeof item.description === "string" ? item.description : "",
        long: null,
        clientId,
      },
      token
    );
  if (ok) return null;
  console.warn(`[mintToken] ${path}: token missing/invalid — refused`, {
    hasClientId: !!clientId,
    hasToken: !!token,
  });
  const label = path === "anchorDetail" ? "anchor detail" : path;
  return Response.json({ error: `Bad ${label} request` }, { status: 400 });
}

async function handleBackfill(backfill: any): Promise<Response> {
  const item = backfill?.detectedItem;
  const mode = backfill?.mode;
  const cleanNames = (raw: unknown): string[] =>
    Array.isArray(raw)
      ? raw.filter((n: unknown): n is string => typeof n === "string")
      : [];
  // Two framings, one banned set: excludeNames are plain "already shown,
  // don't repeat"; rejectedNames were thumbs-downed this snap and also steer
  // the replacement away from their dominant characteristics.
  const excludeNames = cleanNames(backfill?.excludeNames);
  const rejectedNames = cleanNames(backfill?.rejectedNames);

  if (
    !item ||
    typeof item.name !== "string" ||
    typeof mode !== "string" ||
    !(mode in BACKFILL_MODE_TASK)
  ) {
    return Response.json({ error: "Bad backfill request" }, { status: 400 });
  }

  // Cross-session shading (raced, fail-soft): category-scoped prior
  // dislikes, with everything the session already frames stripped out.
  const clientId = cleanClientId(backfill?.clientId);
  const unattested = refuseUnattested("backfill", item, clientId, backfill?.token);
  if (unattested) return unattested;

  // Belt-and-braces twin of the vision response's wall: a health anchor
  // has no rek list (S2.4), so no backfill may generate one for it.
  const backfillCategory =
    typeof item.category === "string" ? item.category.trim().toLowerCase() : "";
  if (isHealthMedical(backfillCategory)) {
    return Response.json(
      { error: "Not available for this category" },
      { status: 403 }
    );
  }

  const prior = clientId
    ? await racePriorDislikes({
        clientId,
        category:
          typeof item.category === "string" && item.category.trim()
            ? item.category.trim().toLowerCase()
            : undefined,
      })
    : null;
  const priorBlock = buildPriorTasteBlock(
    stripSessionNames(prior, [item.name, ...excludeNames, ...rejectedNames]),
    false
  );

  const backfillUser =
      `Detected item: ${item.name}\n` +
      (typeof item.description === "string" && item.description
        ? `Its signature profile: ${item.description}\n`
        : "") +
      (typeof item.category === "string" && item.category
        ? `Category: ${item.category}\n`
        : "") +
      `Already shown (do not repeat): ${excludeNames.join(", ") || "(none)"}\n` +
      `REJECTED (user disliked these — avoid them and lean away from their dominant characteristics): ${
        rejectedNames.join(", ") || "(none)"
      }` + (priorBlock ? `\n${priorBlock}` : "");
  // S35 — an unparsed reply is asked again once, silently
  // (src/lib/parseRetry.ts); only a second miss is the failed backfill.
  const ofBooks = mode !== "uses" && goToCategoryFor(item.category) === "books";
  const backfillCall = () =>
    llmCall({
      step: "snap",
      temperature: 0.7,
      maxTokens: 300,
      system: ofBooks
        ? withBookAuthor(inBookVoice(buildBackfillPrompt(mode), DIFFERENTIATOR_VOICE, 1, bookEntryFor(item.name) + excludeNames.length))
        : buildBackfillPrompt(mode),
      user: backfillUser,
    });
  const backfillRead = await parseWithRetry(
    "backfill",
    { mode },
    backfillCall,
    backfillCall,
    (t) => JSON.parse(jsonText(t))
  );
  if (!backfillRead.ok) {
    return Response.json({ error: "Backfill failed" }, { status: 502 });
  }
  const parsed: any = backfillRead.value;

  const rek = parsed?.rek;
  const normalize = (s: string) => s.trim().toLowerCase();
  if (!rek || typeof rek.name !== "string" || !rek.name.trim()) {
    return Response.json({ error: "Backfill failed" }, { status: 502 });
  }
  // Belt-and-braces: the model was told, but never trust it — a repeat of the
  // detected item, an excluded name, or a rejected name is a failed backfill,
  // not a rek.
  const banned = new Set([
    normalize(item.name),
    ...excludeNames.map(normalize),
    ...rejectedNames.map(normalize),
  ]);
  if (banned.has(normalize(rek.name))) {
    return Response.json({ error: "Backfill failed" }, { status: 502 });
  }

  // The rek's own category, anchor's as the floor — a missing label never
  // fails a backfill.
  const rekCategory =
    (typeof rek.category === "string" ? normalize(rek.category) : "") ||
    (typeof item.category === "string" ? normalize(item.category) : "");

  // S51 — a book's line stands alone (§2.14), here as in its set of five.
  const line = typeof rek.description === "string" ? rek.description : "";
  const candidate = {
    name: rek.name,
    description: ofBooks ? unborrowed(dropComparingSentences(line, item.name).text) : line,
    category: rekCategory || undefined,
    ...(ofBooks ? bookAuthorOf(rek) : {}),
  };
  if (ofBooks && !isBlurb(candidate.description)) {
    return Response.json({ rek: null, reason: "no_text" }, { status: 200 });
  }

  // S1.5 — a backfill that invented its one title is worse than an empty
  // slot: the slot is honest. The client already handles `rek: null` by
  // leaving the slot alone and logging it, so an unresolved title takes
  // that path rather than a new one.
  const real = ofBooks
    ? await new BookChecks().keep([candidate], (r) => ({ title: r.name, author: "author" in r ? r.author : null }))
    : [candidate];
  const [survivor] = await dropUnresolvedMediaReks(real, {
    path: "snap-backfill",
    anchor: item.name,
    anchorCategory:
      typeof item.category === "string" ? item.category : undefined,
  });

  if (!survivor) {
    return Response.json({ rek: null, reason: "unresolved_title" }, { status: 200 });
  }

  // S6 — the rek's own attestation rides with it (Share on every card).
  const [signed] = withRekTokens([survivor], clientId, rekCategory);
  return Response.json({ rek: signed }, { status: 200 });
}

// ---------------------------------------------------------------------------
// ANCHOR DETAIL — lazy long tier for the detected-item card.
// Text-only (no image): fired when the user taps "Show details" on the
// anchor. The client sends the anchor's ALREADY-DISPLAYED two-sentence
// profile; the one non-negotiable is coherence — the long must DEEPEN the
// exact axis placement that profile established, never re-roll a fresh
// characterization the user would read as contradicting what's on screen.
// Separate prompt for the same reason as backfill: the Katrina-validated
// vision prompt is never touched.
// ---------------------------------------------------------------------------

// ANCHOR_DETAIL_PROMPT lives in src/lib/anchorDetailPrompt.ts (moved
// byte-identical in Session 2 so the snapshot completion can share it).

async function handleAnchorDetail(anchorDetail: any): Promise<Response> {
  const name = anchorDetail?.name;
  const shortDescription = anchorDetail?.shortDescription;
  const category =
    typeof anchorDetail?.category === "string"
      ? anchorDetail.category.trim().toLowerCase()
      : "";

  if (
    typeof name !== "string" ||
    !name.trim() ||
    typeof shortDescription !== "string" ||
    !shortDescription.trim()
  ) {
    return Response.json({ error: "Bad anchor detail request" }, { status: 400 });
  }

  const clientId = cleanClientId(anchorDetail?.clientId);
  const unattested = refuseUnattested(
    "anchorDetail",
    { name, category, description: shortDescription },
    clientId,
    anchorDetail?.token
  );
  if (unattested) return unattested;

  // Belt-and-braces twin of the client gate: health/medical anchors stay
  // structurally thin — no request path may generate a rich profile for them.
  if (isHealthMedical(category)) {
    return Response.json(
      { error: "Detail not available for this category" },
      { status: 403 }
    );
  }

  // S46 — a book's details are written in the Books cards' own voice
  // (src/lib/bookVoice.ts), not the photo lane's.
  const isBook = goToCategoryFor(category) === "books";

  // S35 — an unparsed reply is asked again once, silently
  // (src/lib/parseRetry.ts); only a second miss is "Detail failed".
  const detailCall = () =>
    llmCall({
      step: "detail",
      temperature: 0.7,
      maxTokens: 300,
      system: ANCHOR_DETAIL_PROMPT,
      user:
        `Item: ${name}\n` +
        (category ? `Category: ${category}\n` : "") +
        `Its displayed profile: ${shortDescription}`,
      schema: ANCHOR_DETAIL_SCHEMA,
    });
  const detailRead = isBook
    ? { ok: true, value: { long: await writeBookLong(name.trim(), shortDescription.trim()) } }
    : await parseWithRetry(
        "detail",
        {},
        detailCall,
        detailCall,
        (t) => JSON.parse(jsonText(t))
      );
  if (!detailRead.ok) {
    return Response.json({ error: "Detail failed" }, { status: 502 });
  }
  const parsed: any = detailRead.value;

  const long = parsed?.long;
  if (typeof long !== "string" || !long.trim()) {
    return Response.json({ error: "Detail failed" }, { status: 502 });
  }

  // S2 — the EXTENDED token: it covers the long tier too, so the snapshot
  // minted at save-tap can carry the long the user actually read. Null
  // (omitted) when tokens are off or the request had no client id.
  const extended = clientId
    ? signAnchor({
        name,
        category,
        short: shortDescription,
        long: long.trim(),
        clientId,
      })
    : null;

  return Response.json(
    { long: long.trim(), ...(extended ? { token: extended } : {}) },
    { status: 200 }
  );
}

// ---------------------------------------------------------------------------
// PRIOR TASTE — cross-session dislike shading (read-only; Supabase service
// role). The first true READ of reksnap_signals: this client's prior
// dislikes in the matching category ride the USER message of every
// generation path as soft steering — weight, not law. No prompt constant
// changes, no writes, fail-soft at every step: missing env, query error,
// timeout, or empty result all mean no block, and the prompt is
// byte-identical to today's. Every call site goes through racePriorDislikes
// (200ms cap) — a snap that waits on history would be a regression.
// ---------------------------------------------------------------------------

const PRIOR_WINDOW_DAYS = 60;
const PRIOR_MAX_GROUPS = 5;
const PRIOR_MAX_ITEMS_PER_GROUP = 12;

type PriorDislikeGroup = {
  category: string;
  items: { name: string; times: number }[];
  // Total dislike rows behind the group (drives the graduated opener) —
  // rows beyond the per-group item cap still count here.
  total: number;
};

// Reject junk ids without being precious about format — the client mints
// anon_<uuid> strings, but anything short or absent just means no history.
const cleanClientId = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  return id.length >= 8 && id.length <= 64 ? id : null;
};

// supabaseServer throws AT IMPORT TIME when its env vars are missing, so it
// is only ever loaded dynamically, behind an env check, memoized. A missing
// secret silently disables shading; it can never 500 a generation.
let signalsReaderPromise: Promise<SupabaseClient | null> | null = null;
const getSignalsReader = (): Promise<SupabaseClient | null> => {
  if (!signalsReaderPromise) {
    signalsReaderPromise =
      process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
        ? import("../../../src/lib/supabaseServer")
            .then((m) => m.supabaseServer)
            .catch(() => null)
        : Promise.resolve(null);
  }
  return signalsReaderPromise;
};

async function loadPriorDislikes(args: {
  clientId: string;
  // Omitted on the vision path — the category is unknown until the model
  // answers, so all recent groups ride along and the block tells the model
  // to apply only the group matching what it detects.
  category?: string;
}): Promise<PriorDislikeGroup[] | null> {
  const reader = await getSignalsReader();
  if (!reader) return null;

  const cutoff = new Date(
    Date.now() - PRIOR_WINDOW_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  let query = reader
    .from("reksnap_signals")
    .select("item_name, item_category, created_at")
    .eq("client_id", args.clientId)
    .eq("action", "dislike")
    .gte("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(args.category ? 24 : 60);
  if (args.category) {
    // ilike with no wildcards = case-insensitive equality. "wine" vs
    // "red wine" deliberately does NOT match — near-misses under-shade,
    // the fail-safe direction for a weight-not-law feature.
    query = query.ilike("item_category", args.category);
  }
  const { data, error } = await query;
  if (error) {
    logDbError("reksnap prior dislikes read", error);
    return null;
  }
  if (!Array.isArray(data)) return null;

  const normalize = (s: string) => s.trim().toLowerCase();
  // Rows arrive newest-first; insertion order keeps both the group list
  // and each item list fresh-biased. That window + cap IS the recency
  // mechanism — old rows age out, no decay math.
  const groups = new Map<
    string,
    Map<string, { name: string; times: number }>
  >();
  const totals = new Map<string, number>();
  for (const row of data) {
    if (typeof row?.item_name !== "string" || !row.item_name.trim()) continue;
    const cat =
      typeof row.item_category === "string" && row.item_category.trim()
        ? normalize(row.item_category)
        : "unknown";
    let items = groups.get(cat);
    if (!items) {
      if (groups.size >= PRIOR_MAX_GROUPS) continue;
      items = new Map();
      groups.set(cat, items);
    }
    totals.set(cat, (totals.get(cat) ?? 0) + 1);
    const key = normalize(row.item_name);
    const existing = items.get(key);
    if (existing) {
      existing.times += 1;
    } else if (items.size < PRIOR_MAX_ITEMS_PER_GROUP) {
      items.set(key, { name: row.item_name.trim().slice(0, 60), times: 1 });
    }
  }

  return Array.from(groups.entries()).map(([category, items]) => ({
    category,
    items: Array.from(items.values()),
    total: totals.get(category) ?? items.size,
  }));
}

// No double-counting: anything the session already frames (shown, rejected,
// the anchor itself) leaves the history block entirely — the session
// speaks, history whispers. Group totals shrink with the strip so the
// graduated opener can't overclaim from a mostly-stripped group.
const stripSessionNames = (
  groups: PriorDislikeGroup[] | null,
  sessionNames: string[]
): PriorDislikeGroup[] => {
  if (!groups) return [];
  const normalize = (s: string) => s.trim().toLowerCase();
  const banned = new Set(sessionNames.map(normalize));
  return groups
    .map((g) => {
      const items = g.items.filter((it) => !banned.has(normalize(it.name)));
      const removed = g.items.reduce(
        (n, it) => (banned.has(normalize(it.name)) ? n + it.times : n),
        0
      );
      return {
        category: g.category,
        items,
        total: Math.max(items.length, g.total - removed),
      };
    })
    .filter((g) => g.items.length > 0);
};

// Graduated accumulation language — the bands choose the VERB only, never
// inclusion or exclusion. No cliffs: one dislike is noise, a pile is a
// neighborhood.
const priorOpener = (total: number): string =>
  total <= 1
    ? "One earlier pass, barely a signal — shade only if it costs nothing"
    : total <= 3
    ? "The user has moved away from these in earlier sessions"
    : "The user consistently avoids the direction these share";

function buildPriorTasteBlock(
  groups: PriorDislikeGroup[],
  isVision: boolean
): string {
  if (groups.length === 0) return "";
  const lines: string[] = [
    "PRIOR TASTE — cross-session shading (WEIGHT, not law):",
  ];
  for (const g of groups) {
    lines.push(`${priorOpener(g.total)} (category: ${g.category}):`);
    for (const it of g.items) {
      lines.push(
        `- ${it.name}${it.times > 1 ? ` (disliked ${it.times}x)` : ""}`
      );
    }
  }
  if (isVision) {
    lines.push(
      "Apply ONLY the group whose category matches the item you detect; ignore every other group entirely."
    );
  }
  lines.push(
    "These are PRIOR sessions — a neighborhood to lean away from, never a fence: no name here is banned, and nothing here may be treated as an exclusion.",
    "Within-session signals (KEPT / REJECTED / NEVER-REPEAT) always outrank this block — the session speaks, history whispers.",
    "Never mention or allude to the user's history in any description.",
    "THE TANGENT IS EXEMPT: any honest-tangent slot in the set composition ignores this block entirely — it is the discovery slot and is never shaped by prior dislikes."
  );
  return lines.join("\n");
}

// The ONLY way generation paths reach loadPriorDislikes: capped at 200ms,
// resolves null on timeout or error — nothing ever waits on history.
const racePriorDislikes = (args: {
  clientId: string;
  category?: string;
}): Promise<PriorDislikeGroup[] | null> =>
  Promise.race([
    loadPriorDislikes(args).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 200)),
  ]);

// ---------------------------------------------------------------------------
// CHAIN — Slice Two steering. Two kinds, one branch:
//   kind "steer"  — "+ More like this" on a rek card. The anchor is the line
//     origin, the chained item the endpoint; the five new reks EXTRAPOLATE
//     that line (never average back). Trail marks shade/confirm, rejected
//     items steer away by attribute, and a trail-origin chain is
//     double-weighted (verdict + pursuit).
//   kind "reroll" — "+ More like this" on the anchor. A different job:
//     fresh five along the anchor's own line, everything seen this snap
//     banned. No direction block — there is no chained item.
// Text-only like backfill/anchorDetail — the vision prompt is never touched.
// ---------------------------------------------------------------------------

const CHAIN_MODE_TASK: Record<string, string> = {
  similar:
    "FIVE options that are LIKE the detected item — alternatives to consider.",
  uses:
    "FIVE ways to USE the detected item — recipes, pairings, cocktails, or applications.",
  alternatives:
    "FIVE items that serve a related but DIFFERENT need than the detected item.",
};

// Steer-only lane tasks: the lane must point the same way as the CATEGORY
// FRAME in the steer user message — at the direction being pursued, not the
// anchor — or the two rules resolve unpredictably. The reroll keeps
// CHAIN_MODE_TASK verbatim (a reroll IS the anchor's second throw), and
// uses-mode still names the detected item as the thing being used.
const CHAIN_STEER_MODE_TASK: Record<string, string> = {
  similar:
    "FIVE options that are LIKE the direction being pursued — alternatives to consider.",
  uses:
    "FIVE ways to USE the detected item — recipes, pairings, cocktails, or applications — steered toward the direction being pursued.",
  alternatives:
    "FIVE items that serve a related but DIFFERENT need, continuing the direction being pursued.",
};

const CHAIN_SET_SHAPE =
  "Each rek carries its OWN category — a short lowercase label for what that rek IS (e.g. scotch, bourbon, wine), which may differ from the detected item's category.\n" +
  'Return JSON only, in this exact shape: { "reks": [ { "name": string, "description": string, "category": string } ] } — exactly 5 items.';

// S50 — a set of books names each one's author too: the card shows it at
// once, and the cover is that author's book. The shape only; the voice and
// the rules are every other set's.
const withBookAuthor = (prompt: string): string => {
  const out = prompt.replace(/("reks?": (?:\[ )?\{ "name": string, )/, '$1"author": string, ');
  if (out === prompt) throw new Error("reksnap: book shape drifted");
  return out;
};
// S51 — and it speaks in the Books cards' own voice (bookVoice.ts), each
// close entered its own way: the photo lane's voice closed every book on
// "Slow and cold, with…". The rest of the prompt is the set's as it was.
const inBookVoice = (prompt: string, voice: string, count: number, from: number): string => {
  if (!prompt.includes(voice)) throw new Error("reksnap: book voice swap missing");
  return prompt.replace(voice, () => bookSetVoice(count, from));
};
const bookAuthorOf = (r: unknown): { author: string } | Record<string, never> => {
  const a = (r as { author?: unknown } | null)?.author;
  return typeof a === "string" && a.trim() ? { author: a.replace(/\s+/g, " ").trim().slice(0, 120) } : {};
};

const buildChainSteerPrompt = (mode: string) => {
  const voice = mode === "uses" ? USES_VOICE : DIFFERENTIATOR_VOICE;
  return (
    "You are a taste-aware recommendation engine. The user snapped a photo, the item below was detected, and they have been steering the results. They tapped '+ More like this' on one recommendation — the CHAINED ITEM below. Generate five fresh recommendations pursuing that direction.\n" +
    "\n" +
    `The lane: recommend exactly ${CHAIN_STEER_MODE_TASK[mode]}\n` +
    "\n" +
    "THE LINE — core rule: the ANCHOR (detected item) is the origin point; the CHAINED ITEM is where the user walked to. Two points make a line — EXTRAPOLATE it, do not average it. The five new options live BEYOND the chained item in the direction it points away from the anchor, never between the two points.\n" +
    "- RIGHT: anchor is an oaky Napa Cabernet, chained item is a Rioja Reserva → continue toward Old-World structure: Tempranillo crianzas, Brunello, aged Douro reds — leaner and more savory, further from Napa.\n" +
    "- WRONG: anchor is an oaky Napa Cabernet, chained item is a Rioja Reserva → five more Napa Cabernets. (that averages back toward the anchor — the user just told you which way they are walking)\n" +
    "KEPT items shade and CONFIRM the direction — let them sharpen the line, never redefine it. REJECTED items steer away: avoid them AND lean away from their dominant characteristics in every pick — a rejected item is a signal about what to steer from, not just a name to skip.\n" +
    "\n" +
    "SET COMPOSITION — exactly 5 items:\n" +
    "- Positions 1-3: strictly ON the extrapolated line.\n" +
    "- Exactly ONE of positions 4-5 is an honest tangent — an adjacent direction this taste would plausibly love, clearly related, never a category leap. The other of positions 4-5 stays on-line.\n" +
    "- Every card is a genuine recommendation. Zero deliberate duds, zero filler picks.\n" +
    "\n" +
    voice +
    "\n\n" +
    (mode === "uses"
      ? ""
      : "REFERENT OVERRIDE for this task: comparisons are ALWAYS against the CHAINED ITEM — the direction being pursued — not the detected item. The chained item is the implicit referent; do NOT repeat its name.\n\n") +
    "Hard rules:\n" +
    "- NEVER recommend the detected item or the chained item themselves.\n" +
    "- NEVER recommend any name in the NEVER-REPEAT list.\n" +
    "- NEVER recommend any name in the REJECTED list.\n" +
    "\n" +
    CHAIN_SET_SHAPE
  );
};

// S32 (Brad, 2026-10-31) — "+ More like this" on a card under a snapped
// or typed title (Movies/TV/Books) follows S31's More like this rule: the
// picks stay seeded on the tapped title, the lines stand alone. Only the
// instruction that made the lines comparative changes — the referent
// override is left out and the MEDIA clause's sentence-3 placement is
// swapped; the rest of the snap voice is byte-identical. Conditional:
// every other chain (wine, consumables, products, uses) keeps
// buildChainSteerPrompt exactly as it was.
const STANDALONE_MEDIA_SWAPS: [string, string][] = [
  [
    "Media anchor and media reks share one grammar — the anchor places against its CATEGORY, the reks place against the ANCHOR.",
    "Media anchor and media reks share one grammar — the anchor places against its CATEGORY; here each rek stands on its own and places against no other title.",
  ],
  [
    "Media sentence 3 — the comparative placement against the snapped item: its DEFAULT shape is the BARE comparative — it OPENS on the comparative adjective and names NO referent ('Quieter and more introspective, with a focus on the clash of fame and normalcy.'). The anchor sits directly above; the referent is implicit. Never echo the anchor's name. 'than the one you snapped' is the marked EXCEPTION: at most ONE card per set may use it, and only where the comparison would be ambiguous without it. If in doubt, omit it — a set with ZERO referent phrases is fully correct.\n",
    "Media sentence 3 — its register: the tone, pace, or texture of this title alone, as if it were the only title on the page, opening on that quality itself. It names no other title.\n",
  ],
  [
    "Faster and funnier, with the legal stakes played for screwball momentum.'",
    "Screwball from the first scene, with the legal stakes driving the momentum.'",
  ],
  ["Warmer and more nostalgic in tone.'", "Warm and nostalgic in tone.'"],
];
const STANDALONE_DIFFERENTIATOR_VOICE = STANDALONE_MEDIA_SWAPS.reduce((p, [from, to]) => {
  if (!p.includes(from)) throw new Error(`reksnap: standalone swap missing: ${from.slice(0, 40)}`);
  return p.replace(from, to);
}, DIFFERENTIATOR_VOICE);
// S37 (charter §2.14; Brad, 2026-11-01) — wine descriptions stand alone:
// all comparison lives in the "vs." line (vs_favorite) and the orange
// ring. Only the instruction that made the wine lines comparative changes
// — the differentiator sentence-1 placement, the CONSUMABLE clause's
// placement and verdict beats, and their RIGHT/WRONG pairs (a comparative
// WRONG example is still a comparative in the prompt). The media clause,
// the bans and the sentence count are byte-identical. Wine engine only.
const STANDALONE_WINE_SWAPS: [string, string][] = [
  [
    "Sentence 1 — the differentiator: how the item DIFFERS from the detected item, OPENING with that key differentiating quality, punchy and factual, axis-first. Comparisons are ALWAYS against the detected item — the referent is implicit; do NOT repeat its name. Use bare comparatives.\n",
    "Sentence 1 — the placement: where this item sits on the category's primary axis, OPENING with that quality, punchy and factual, axis-first, as if it were the only item on the page. It names no other item and measures against none.\n",
  ],
  [
    "The FIRST comparative must place the rek against the detected item on the category's primary axis — either a difference ('Slightly sweeter...') or an affirmation ('Similarly dry, but more tannic...'). Signature notes follow the axis placement, never replace it.\n",
    "The FIRST words must place the rek on the category's primary axis on its own terms ('Off-dry, leaning sweet...', 'Dry and firmly tannic...'). Signature notes follow the axis placement, never replace it.\n",
  ],
  [
    "- RIGHT: 'Similarly dry, but more tannic. The blackcurrant sits underneath while the oak sweetens the edges, and the grip firms up right at the finish. Doubles down on the structure — if the firmness is what you love, this pushes it further.'\n",
    "- RIGHT: 'Dry and firmly tannic. The blackcurrant sits underneath while the oak sweetens the edges, and the grip firms up right at the finish. Built on structure — if firmness is what you love, this is all of it.'\n",
  ],
  [
    "- WRONG: 'Richer with more oak influence. Features dark fruit and mocha flavors.' (richer HOW? never places it on the axis the buyer decides by)\n",
    "- WRONG: 'Rich with oak influence. Features dark fruit and mocha flavors.' (rich HOW? never places it on the axis the buyer decides by)\n",
  ],
  [
    "three sentences that all work off the anchor — the user knows the item they snapped, and every sentence spends that knowledge.",
    "three sentences about this item alone — each reads as if it were the only item on the page.",
  ],
  [
    "Consumable sentence 1 — placement against the anchor: the bare comparative on the category's primary axis, per the sentence 1 rule above, unchanged — bare-comparative default included, referent implicit.\n",
    "Consumable sentence 1 — placement on the category's primary axis, per the sentence 1 rule above: this item's own position.\n",
  ],
  [
    "Consumable sentence 3 — the verdict beat: where this lands relative to what the user loves about the anchor — keeps it with a difference, trades it for something else, or doubles down on it. Shape it AS the relationship ('If the roundness is what you love, this keeps it and adds dark fruit'; 'Trades the plushness for structure — leaner, but longer').",
    "Consumable sentence 3 — the verdict beat: what this one is about, in one plain call on its own character ('All roundness and dark fruit, with no edges to speak of'; 'Built on structure — lean, and it runs long').",
  ],
  [
    "The referent stays implicit here too — no 'than the one you snapped'.\n",
    "It names no other item and measures against none.\n",
  ],
  [
    "- RIGHT: 'Similarly dry, but the tannin arrives earlier. The dark fruit sits low while the grip builds through the mid-palate, and the finish runs long and dusty. Trades the plushness for structure — if the roundness is what you love this will read stern, but if you wanted more spine, this is it.'\n",
    "- RIGHT: 'Dry, with the tannin arriving early. The dark fruit sits low while the grip builds through the mid-palate, and the finish runs long and dusty. All structure, little plushness — if roundness is what you want this will read stern, but if you want spine, this is it.'\n",
  ],
  [
    "- WRONG: 'Similarly dry, but with more emphasis on red fruit. Elegant with notes of cherry and subtle oak.'",
    "- WRONG: 'Dry, with an emphasis on red fruit. Elegant with notes of cherry and subtle oak.'",
  ],
  [
    "- RIGHT: 'Richer, with deeper-orange yolks. The yolk stands up and fries jammy instead of watery, and the flavor leans buttery rather than flat. Doubles down on the richness — if the deep yolk is what you love, this is more of it; for baking, the difference mostly vanishes.'\n",
    "- RIGHT: 'Rich, with deep-orange yolks. The yolk stands up and fries jammy, and the flavor leans buttery. All about the yolk — fried or soft-boiled it shines; in baking it mostly disappears.'\n",
  ],
  [
    "- WRONG: 'Richer, with deeper-orange yolks. Creamy texture and farm-fresh flavor. Ideal if yolk quality is important to you.' (sentence 2 is descriptor inventory; sentence 3 is the rating register smuggled into the verdict slot — it rates suitability and addresses a person-type instead of stating where this lands relative to the anchor)\n",
    "- WRONG: 'Rich, with deep-orange yolks. Creamy texture and farm-fresh flavor. Ideal if yolk quality is important to you.' (sentence 2 is descriptor inventory; sentence 3 is the rating register smuggled into the verdict slot — it rates suitability and addresses a person-type instead of stating what this one is about)\n",
  ],
  [
    "- RIGHT: 'Similarly dry, with more tropical fruit intensity. The passionfruit leads and a grassy edge cuts in behind it, keeping the sweetness honest. Keeps the crispness and turns up the volume — same spine, louder fruit.'\n",
    "- RIGHT: 'Dry, with intense tropical fruit. The passionfruit leads and a grassy edge cuts in behind it, keeping the sweetness honest. A crisp spine under loud fruit — all volume, no flab.'\n",
  ],
  [
    "- WRONG: 'More tropical fruit intensity. A well-balanced and iconic choice.'",
    "- WRONG: 'Intense tropical fruit. A well-balanced and iconic choice.'",
  ],
];
const STANDALONE_WINE_VOICE = STANDALONE_WINE_SWAPS.reduce((p, [from, to]) => {
  if (!p.includes(from)) throw new Error(`reksnap: standalone wine swap missing: ${from.slice(0, 40)}`);
  return p.replace(from, to);
}, DIFFERENTIATOR_VOICE);

const REFERENT_OVERRIDE =
  "REFERENT OVERRIDE for this task: comparisons are ALWAYS against the CHAINED ITEM — the direction being pursued — not the detected item. The chained item is the implicit referent; do NOT repeat its name.\n\n";

const buildStandaloneChainSteerPrompt = (mode: string) => {
  const base = buildChainSteerPrompt(mode);
  if (!base.includes(REFERENT_OVERRIDE) || !base.includes(DIFFERENTIATOR_VOICE)) {
    throw new Error("reksnap: standalone chain prompt drifted");
  }
  return base.replace(REFERENT_OVERRIDE, "").replace(DIFFERENTIATOR_VOICE, STANDALONE_DIFFERENTIATOR_VOICE);
};

// S33 (Brad, 2026-10-31) — the re-roll ("+ More like this" on the snapped
// or typed title itself) follows the same rule for Movies/TV/Books: the
// same MEDIA sentence-3 swap, nothing else (the re-roll has no referent
// override to drop).
const buildStandaloneChainRerollPrompt = (mode: string) => {
  const base = buildChainRerollPrompt(mode);
  if (!base.includes(DIFFERENTIATOR_VOICE)) throw new Error("reksnap: standalone re-roll prompt drifted");
  return base.replace(DIFFERENTIATOR_VOICE, STANDALONE_DIFFERENTIATOR_VOICE);
};

const buildChainRerollPrompt = (mode: string) => {
  const voice = mode === "uses" ? USES_VOICE : DIFFERENTIATOR_VOICE;
  return (
    "You are a taste-aware recommendation engine. The user snapped a photo, the item below was detected, and they asked for a FRESH SET — a re-roll, not a steer. Five options along the same line the detected item's profile establishes, none of which they have seen.\n" +
    "\n" +
    `Recommend exactly ${CHAIN_MODE_TASK[mode]}\n` +
    "\n" +
    "RE-ROLL RULE: every previously seen name is banned, but the DIRECTION is unchanged — stay on the line the detected item's own profile establishes; do not drift to a new interpretation of the item. KEPT items shade and confirm what the user responded to. REJECTED items steer away: avoid them AND lean away from their dominant characteristics — a rejected item is a signal about what to steer from, not just a name to skip.\n" +
    "\n" +
    "SET COMPOSITION — exactly 5 items, ALL on the detected item's line (a re-roll has no tangent). Every card is a genuine recommendation. Zero deliberate duds, zero filler picks.\n" +
    "\n" +
    voice +
    "\n\n" +
    "Hard rules:\n" +
    "- NEVER recommend the detected item itself.\n" +
    "- NEVER recommend any name in the NEVER-REPEAT list.\n" +
    "- NEVER recommend any name in the REJECTED list.\n" +
    "\n" +
    CHAIN_SET_SHAPE
  );
};

async function handleChain(chain: any): Promise<Response> {
  const item = chain?.detectedItem;
  const mode = chain?.mode;
  const kind = chain?.kind;

  const cleanNames = (raw: unknown): string[] =>
    Array.isArray(raw)
      ? raw.filter((n: unknown): n is string => typeof n === "string")
      : [];

  if (
    !item ||
    typeof item.name !== "string" ||
    !item.name.trim() ||
    typeof mode !== "string" ||
    !(mode in CHAIN_MODE_TASK) ||
    (kind !== "steer" && kind !== "reroll")
  ) {
    return Response.json({ error: "Bad chain request" }, { status: 400 });
  }

  const chained = chain?.chained;
  if (
    kind === "steer" &&
    (!chained || typeof chained.name !== "string" || !chained.name.trim())
  ) {
    return Response.json({ error: "Bad chain request" }, { status: 400 });
  }

  const unattested = refuseUnattested(
    "chain",
    item,
    cleanClientId(chain?.clientId),
    chain?.anchorToken
  );
  if (unattested) return unattested;

  // Belt-and-braces twin of the client gate (same as anchorDetail): no
  // chain may generate for a health/medical anchor.
  const category =
    typeof item.category === "string" ? item.category.trim().toLowerCase() : "";
  if (isHealthMedical(category)) {
    return Response.json(
      { error: "Chaining not available for this category" },
      { status: 403 }
    );
  }

  // The chained item's own category (steer only) — generation labels it
  // below; absent from sets predating the field, so every consumer falls
  // back to the anchor's.
  const chainedCategory =
    kind === "steer" && typeof chained?.category === "string"
      ? chained.category.trim().toLowerCase()
      : "";
  // Belt-and-braces twin of the anchor gate above: a chain PURSUING a
  // health/medical direction is gated the same way.
  if (isHealthMedical(chainedCategory)) {
    return Response.json(
      { error: "Chaining not available for this category" },
      { status: 403 }
    );
  }

  const excludeNames = cleanNames(chain?.excludeNames);
  const rejectedNames = cleanNames(chain?.rejectedNames);
  const chainedOrigin = chain?.chainedOrigin === "trail" ? "trail" : "frontier";
  const rawDepth = Number(chain?.chainDepth);
  const chainDepth =
    Number.isFinite(rawDepth) && rawDepth >= 1 ? Math.round(rawDepth) : 1;

  // Cross-session shading (raced, fail-soft): category-scoped prior
  // dislikes, stripped of everything the session already frames. The block
  // rides BELOW the session tiers in commonTail — history whispers last.
  const clientId = cleanClientId(chain?.clientId);
  // On a steer the DIRECTION being pursued owns the shading scope — the
  // chained item's category (cognac → Glenlivet shades by scotch), the
  // anchor's otherwise.
  const prior = clientId
    ? await racePriorDislikes({
        clientId,
        category:
          (kind === "steer" ? chainedCategory || category : category) ||
          undefined,
      })
    : null;
  const priorBlock = buildPriorTasteBlock(
    stripSessionNames(prior, [
      item.name,
      ...(kind === "steer" ? [chained.name] : []),
      ...excludeNames,
      ...rejectedNames,
    ]),
    false
  );

  // KEPT tier: weights serialize as labeled ROLES, not scalars — the model
  // reads roles better. "pursued" = chained earlier this snap (strong).
  const trailMarks: string[] = (Array.isArray(chain?.trail) ? chain.trail : [])
    .filter((t: any) => t && typeof t.name === "string" && t.name.trim())
    .map((t: any) => {
      const mark =
        t.mark === "pursued"
          ? "pursued earlier this snap — strong"
          : t.mark === "saved"
          ? "saved"
          : "liked";
      return `- ${t.name} (${mark})`;
    });

  const commonTail =
    `KEPT THIS SNAP (shade and confirm — do not redefine the direction):\n${
      trailMarks.length ? trailMarks.join("\n") : "(none)"
    }\n` +
    `REJECTED THIS SNAP (steer away from their DOMINANT ATTRIBUTES, not just the names): ${
      rejectedNames.join(", ") || "(none)"
    }\n` +
    `NEVER REPEAT (full exclusion union): ${
      excludeNames.join(", ") || "(none)"
    }` + (priorBlock ? `\n${priorBlock}` : "");

  const userContent =
    kind === "steer"
      ? `ANCHOR (line origin): ${item.name}\n` +
        (typeof item.description === "string" && item.description
          ? `Its signature profile: ${item.description}\n`
          : "") +
        `DIRECTION (line endpoint — newest chained item): ${chained.name}` +
        (chainedCategory ? ` (${chainedCategory})` : "") +
        (typeof chained.description === "string" && chained.description
          ? ` — ${chained.description}`
          : "") +
        "\n" +
        // The anchor's category is a starting point, never a fence: the
        // chained item may have walked the session out of it (cognac →
        // Glenlivet), and asserting the anchor category as the sole frame
        // made the model extrapolate inside the wrong category.
        (category
          ? `CATEGORY FRAME: The session began with ${item.name} (${category}). The user has since walked to ${chained.name} — which may sit inside, adjacent to, or outside that starting category. Identify what the chained item actually IS from its name, and extrapolate in ITS category and direction. The starting category describes where the session began, not where it must stay.\n`
          : "") +
        (chainedOrigin === "trail"
          ? "Chain origin: TRAIL — the user had already KEPT this item, then chose to pursue it. Verdict + pursuit: treat this direction as strongly confirmed (double weight).\n"
          : "Chain origin: FRONTIER — pursued directly from the fresh set. Single weight.\n") +
        `CHAIN DEPTH this snap: ${chainDepth}\n` +
        commonTail
      : `Detected item: ${item.name}\n` +
        (typeof item.description === "string" && item.description
          ? `Its signature profile: ${item.description}\n`
          : "") +
        (category ? `Category: ${category}\n` : "") +
        commonTail;

  // S32 — a media card's "+ More like this" (the client says so): the
  // standalone lines. Never for uses-mode (its own grammar) or a chain
  // that isn't pursuing a Movies/TV/Books title.
  // S33 — and the re-roll on a Movies/TV/Books title.
  const standalone =
    chain?.standalone === true &&
    mode !== "uses" &&
    goToCategoryFor(kind === "steer" ? chainedCategory || category : category) !== null;
  const ofBooks = mode !== "uses" && goToCategoryFor(kind === "steer" ? chainedCategory || category : category) === "books";

  const prompt =
    kind === "steer"
      ? standalone
        ? buildStandaloneChainSteerPrompt(mode)
        : buildChainSteerPrompt(mode)
      : standalone
      ? buildStandaloneChainRerollPrompt(mode)
      : buildChainRerollPrompt(mode);
  // The five start one way in past the book above them.
  const seedName: string = kind === "steer" ? chained.name : item.name;
  const system = !ofBooks
    ? prompt
    : withBookAuthor(standalone ? inBookVoice(prompt, STANDALONE_DIFFERENTIATOR_VOICE, 5, bookEntryFor(seedName) + 1) : prompt);

  // S33 (Brad, 2026-10-31) — a reply that doesn't parse is retried once,
  // silently; only a second miss shows the failure line. Both attempts
  // are logged (src/lib/parseRetry.ts).
  // S52 — five books are checked to be real as each is named.
  const checks = ofBooks ? new BookChecks() : null;
  const chainCall = () => {
    const reader = new ItemReader();
    return llmCall(
      {
        step: "snap",
        temperature: 0.7,
        // Five cards at the backfill card budget.
        maxTokens: 1500,
        system,
        user: userContent,
      },
      checks
        ? (t) => {
            reader.push(t);
            checks.peek(reader.partial);
          }
        : undefined
    );
  };
  const chainRead = await parseWithRetry("chain", { kind }, chainCall, chainCall, (t) => JSON.parse(jsonText(t)));
  if (!chainRead.ok) return Response.json({ error: "Chain failed" }, { status: 502 });
  const parsed: any = chainRead.value;

  const normalize = (s: string) => s.trim().toLowerCase();
  // Belt-and-braces: the model was told, but never trust it. Violators are
  // FILTERED and the survivors returned (honest-short over canned-full);
  // 502 only when nothing survives.
  const banned = new Set([
    normalize(item.name),
    ...(kind === "steer" ? [normalize(chained.name)] : []),
    ...excludeNames.map(normalize),
    ...rejectedNames.map(normalize),
  ]);

  const raw: RawRek[] = Array.isArray(parsed?.reks) ? parsed.reks : [];
  const seen = new Set<string>();
  const reks: { name: string; description: string; category?: string; author?: string }[] = [];
  for (const r of raw) {
    if (!r || typeof r.name !== "string" || !r.name.trim()) continue;
    const key = normalize(r.name);
    if (banned.has(key) || seen.has(key)) continue;
    if (ofBooks && standalone) {
      const line = unborrowed(String(r.description ?? "")); // S51
      if (!isBlurb(line)) continue;
      r.description = line;
    }
    seen.add(key);
    reks.push({
      name: r.name,
      description: typeof r.description === "string" ? r.description : "",
      // The rek's own category, anchor's as the floor — a missing label
      // never drops a rek.
      category:
        (typeof r.category === "string" ? normalize(r.category) : "") ||
        category ||
        undefined,
      ...(ofBooks ? bookAuthorOf(r) : {}),
    });
    if (reks.length === 5) break;
  }

  // S32 — THE GUARANTEE (the prompt is pressure): a sentence that still
  // compares, or names the tapped title or the snapped one, never ships.
  // A card with nothing left doesn't ship either.
  if (standalone) {
    for (let i = reks.length - 1; i >= 0; i--) {
      const a = dropComparingSentences(reks[i].description, kind === "steer" ? chained.name : item.name);
      const b = dropComparingSentences(a.text, item.name);
      const dropped = [...a.dropped, ...b.dropped];
      if (!dropped.length) continue;
      console.warn("[chain] standalone: comparing sentences removed", { name: reks[i].name, dropped, kept: !!b.text });
      if (b.text) reks[i].description = b.text;
      else reks.splice(i, 1);
    }
    console.info("[chain] standalone", { kind, seed: kind === "steer" ? chained.name : item.name, reks: reks.length });
  }

  if (reks.length === 0) {
    return Response.json({ error: "Chain failed" }, { status: 502 });
  }

  // S1.5 — the guard runs AFTER the exclusion filter and BEFORE the
  // short-set warning, so the count in the log is the count that ships.
  const beforeGuard = reks.length;
  const real = checks ? await checks.keep(reks, (r) => ({ title: r.name, author: r.author })) : reks;
  const verified = await dropUnresolvedMediaReks(real, {
    path: "chain",
    anchor: item.name,
    anchorCategory: typeof item.category === "string" ? item.category : undefined,
  });

  // Every candidate was fiction. Never a 502 here: the chain worked, the
  // model simply could not name real neighbours, and saying so plainly is
  // the honest answer (charter §2.4). 200 with an empty set + the notice
  // lets the surface speak instead of reading as a transport failure.
  if (verified.length === 0) {
    console.warn(
      `RekSnap chain: all ${beforeGuard} reks dropped as unresolved titles (kind: ${kind})`
    );
    return Response.json(
      { reks: [], notice: NEW_TO_ME_NOTICE },
      { status: 200 }
    );
  }

  if (verified.length < 5) {
    console.warn(
      `RekSnap chain: only ${verified.length}/5 reks survived filtering + the real-title guard (kind: ${kind})`
    );
  }

  // S6 — every rek carries its own attestation (Share on every card).
  return Response.json(
    { reks: withRekTokens(verified, clientId, chainedCategory || category || "") },
    { status: 200 }
  );
}

// ---------------------------------------------------------------------------
// S3.0 — THE VISION CALL, STREAMED. Same model, prompt, temperature, cap
// and JSON mode as before; only the transport changed. `detected` resolves
// as soon as detected_item's closing brace arrives (the prompt's shape puts
// it first), or with null when the stream ends without one. `stop` aborts
// the rest; `done` resolves with the full text and usage — the same text
// the non-streamed call returned. A stream error rejects `done` and lands
// in POST's outer catch with every named-failure voice intact.
// ---------------------------------------------------------------------------
// S14 — a typed wine streams its text through the same reader.
type VisionContent = string | LlmPart[];

async function startVisionStream(content: VisionContent) {
  const controller = new AbortController();

  let buf = "";
  let usage: { prompt_tokens?: number; completion_tokens?: number } | null = null;
  // S8a — what the model said when a read fails: the finish reason and any
  // refusal text ride the [snap-read-fail] line.
  let finishReason: string | null = null;
  let refusal = "";
  let stopped = false;
  let detectedSettled = false;
  let settle: (v: Record<string, unknown> | null) => void = () => {};
  const detected = new Promise<Record<string, unknown> | null>((r) => {
    settle = r;
  });
  const settleDetected = (v: Record<string, unknown> | null) => {
    if (detectedSettled) return;
    detectedSettled = true;
    settle(v);
  };
  // S10 — the Similar list, the moment it closes (wine reads it and stops).
  let similarSettled = false;
  let settleSim: (v: unknown[] | null) => void = () => {};
  const similar = new Promise<unknown[] | null>((r) => {
    settleSim = r;
  });
  const settleSimilar = (v: unknown[] | null) => {
    if (similarSettled) return;
    similarSettled = true;
    settleSim(v);
  };

  // S13a — the provider switch (src/lib/llm.ts). Same prompt, cap and
  // (on OpenAI) temperature and JSON mode; the text deltas feed the same
  // buffer and extractors on either provider.
  const consumed = (async () => {
    try {
      const result = await llmCall(
        {
          step: "vision",
          temperature: 0.7,
          // Three lists of five is ~triple the output of the old single list —
          // raised well above 3x the old 1500 cap so the JSON never truncates.
          maxTokens: 4000,
          system: SYSTEM_PROMPT,
          user: content,
          signal: controller.signal,
        },
        (t) => {
          buf += t;
          if (!detectedSettled) {
            const d = extractCompleteObject(buf, "detected_item");
            if (d) settleDetected(d);
          }
          if (!similarSettled && detectedSettled) {
            const sim = extractCompleteArray(buf, "similar", "results");
            if (sim) settleSimilar(sim);
          }
        }
      );
      usage = result.usage;
      finishReason = result.finishReason;
      refusal = result.refusal;
      // Claude may fence its JSON; the full text the route parses is the
      // object itself (the extractors above already read past a fence).
      buf = jsonText(buf);
    } finally {
      settleDetected(null);
      settleSimilar(null);
    }
  })();
  // A deliberate stop is not an error; anything else surfaces via done().
  consumed.catch(() => {});

  return {
    detected,
    similar,
    stop: () => {
      stopped = true;
      controller.abort();
    },
    done: async () => {
      try {
        await consumed;
      } catch (err) {
        if (!stopped) throw err;
      }
      return { text: buf, usage, finishReason, refusal };
    },
  };
}

// ---------------------------------------------------------------------------
// S3.0 — A MOVIE/TV SNAP, TMDb PATH (Brad's architecture, 2026-10-12): the
// anchor's description is TMDb's overview verbatim; the five reks are
// chosen from TMDb's recommendations + similar and explained by the
// chooser (src/lib/mediaReks.ts). Returns null — and the vision path
// carries on exactly as before — when the item isn't media, the wall
// claims it, TMDb is off, or TMDb doesn't know the title.
// ---------------------------------------------------------------------------
async function tryMediaSnap(
  early: Record<string, unknown>,
  clientId: string | null,
  stopVision: () => void
): Promise<Response | null> {
  const name = typeof early.name === "string" ? early.name.trim() : "";
  const cat = typeof early.category === "string" ? early.category.trim().toLowerCase() : "";
  const kind = mediaKindFor(cat);
  if (!name || !kind || !mediaConfigured()) return null;
  if (isHealthMedical(cat) || healthLabelFromName(name)) return null;

  const started = Date.now();
  // S19c — the drop-set read (watched/disliked never in the first five):
  // started here, beside the TMDb lookups, waited for with a hang guard.
  const tasteEarly = kind === "any" ? null : guardTaste(clientId, kind, "snap");
  const hit = await resolveSnappedTitle(name, kind);
  if (!hit) {
    console.info("[media-snap] not on TMDb — vision path", { name, category: cat });
    return null;
  }
  const bundle = await loadMediaBundle(hit.kind, hit.id);
  if (!bundle) {
    console.warn("[media-snap] resolved but bundle failed — vision path", { name });
    return null;
  }
  // From here the TMDb path owns the answer; the fifteen model-written
  // reks still streaming are not needed.
  stopVision();

  const taste =
    tasteEarly && kind === bundle.kind ? await tasteEarly : await guardTaste(clientId, bundle.kind, "snap");
  const similar = await chooseMediaReks({
    anchor: { title: bundle.title, year: bundle.year, kind: bundle.kind, overview: bundle.overview },
    candidates: bundle.candidates,
    taste,
    path: "snap",
  });

  const category = mediaCategoryFor(bundle.kind);
  const token = clientId
    ? signAnchor({ name: bundle.title, category, short: bundle.overview, long: null, clientId })
    : null;
  console.info("[media-snap] tmdb path", {
    read: name,
    title: bundle.title,
    kind: bundle.kind,
    reks: similar.length,
    msAfterRead: Date.now() - started,
  });

  return Response.json(
    {
      detected_item: {
        name: bundle.title,
        description: bundle.overview,
        category,
        year: bundle.year,
      },
      ...(token ? { detected_item_token: token } : {}),
      mode: "similar",
      // S6 — every rek carries its own attestation (Share on every card).
      results: { similar: withRekTokens(similar, clientId, category), uses: [], alternatives: [] },
      media: {
        kind: bundle.kind,
        id: bundle.id,
        trailerUrl: bundle.completion.trailerUrl,
        watch: bundle.completion.watch,
        availability: bundle.completion.availability,
      },
      ...(similar.length === 0 ? { notice: NEW_TO_ME_NOTICE } : {}),
    },
    { status: 200 }
  );
}

// ---------------------------------------------------------------------------
// S3.0 — WINE BY NAME: does the typed text name one specific wine, or
// describe a style/mood? A small classify-first call (the recipe route's
// precedent). Null = a mood query; the search runs as before.
// ---------------------------------------------------------------------------
const TYPED_WINE_CLASSIFIER =
  "Decide whether the user's text names ONE specific wine a person could buy — a producer, brand, label or bottling (e.g. 'Caymus Cabernet', 'Whispering Angel', 'Meiomi Pinot Noir', 'Bonanza', 'La Crema Chardonnay') — or describes a style, grape, region, price, food or mood ('something bold', 'dry white under $20', 'Pinot Noir', 'Napa cab', 'wine for steak'). A grape, region or style alone is NOT a specific wine.\n" +
  'Return JSON only: { "specific": true | false, "name": "<the wine as commonly written>" | null }';
// S14 — Claude only: the shape the line above states, as a schema.
const TYPED_WINE_SCHEMA = {
  type: "object",
  properties: {
    specific: { type: "boolean" },
    name: { anyOf: [{ type: "string" }, { type: "null" }] },
  },
  required: ["specific", "name"],
  additionalProperties: false,
};

async function classifyTypedWine(raw: unknown): Promise<string | null> {
  const text = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
  if (!text) return null;
  // S35 — an unparsed reply is asked again once, silently
  // (src/lib/parseRetry.ts); a second miss searches as before.
  const classifyCall = () =>
    llmCall({
      step: "classify",
      temperature: 0,
      maxTokens: 60,
      system: TYPED_WINE_CLASSIFIER,
      user: text,
      schema: TYPED_WINE_SCHEMA,
    });
  const classifyRead = await parseWithRetry(
    "typed-wine",
    {},
    classifyCall,
    classifyCall,
    (t) => JSON.parse(jsonText(t))
  );
  if (!classifyRead.ok) {
    console.warn("[typed-anchor] wine classifier returned non-JSON — search as before");
    return null;
  }
  const parsed: any = classifyRead.value;
  const name = typeof parsed?.name === "string" ? parsed.name.trim() : "";
  const verdict = parsed?.specific === true && !!name;
  console.info("[typed-anchor] wine classify", { specific: verdict });
  return verdict ? name.slice(0, 120) : null;
}

// ---------------------------------------------------------------------------
// S44 — BOOK BY NAME ("Moby Dick" typed on the Books bar, or a book tapped
// in a list): the book itself lands as the anchor, as a typed movie or wine
// does. TMDb doesn't know books, so the test is the wine lane's: a small
// classify call, then Open Library must hold a book of that title (a title
// the model made up is never an anchor). Null = not one book; the search
// runs on the words as before.
//
// S46 — the card's text is written in the voice every Books search card
// has (src/lib/bookVoice.ts); S44 had used the photo read's older profile.
// The five follow from the client through the re-roll.
// ---------------------------------------------------------------------------
const TYPED_BOOK_CLASSIFIER =
  "Decide whether the user's text names ONE specific book — its title, with or without the author, allowing for small misspellings (e.g. 'Moby Dick', 'the great gatsby', 'Project Hail Mary Andy Weir', 'Dune') — or describes something else: a genre, mood, topic, setting or reader ('cozy mystery', 'books about the sea', 'something like Gone Girl'), an author alone ('Stephen King') or a whole series ('Harry Potter', 'Jack Reacher'). When the text is both a common genre or mood phrase and some book's title, it is NOT a specific book.\n" +
  'Return JSON only: { "specific": true | false, "name": "<the book\'s title only, as published, no subtitle>" | null, "author": string | null }';
const TYPED_BOOK_SCHEMA = {
  type: "object",
  properties: {
    specific: { type: "boolean" },
    name: { anyOf: [{ type: "string" }, { type: "null" }] },
    author: { anyOf: [{ type: "string" }, { type: "null" }] },
  },
  required: ["specific", "name", "author"],
  additionalProperties: false,
};

async function classifyTypedBook(text: string): Promise<{ name: string; author: string | null } | null> {
  const call = () =>
    llmCall({
      step: "classify",
      temperature: 0,
      maxTokens: 120,
      system: TYPED_BOOK_CLASSIFIER,
      user: text,
      schema: TYPED_BOOK_SCHEMA,
    });
  const read = await parseWithRetry("typed-book", {}, call, call, (t) => JSON.parse(jsonText(t)));
  if (!read.ok) {
    console.warn("[typed-anchor] book classifier returned non-JSON — search as before");
    return null;
  }
  const v: any = read.value;
  const name = typeof v?.name === "string" ? v.name.trim().slice(0, 200) : "";
  const author = typeof v?.author === "string" && v.author.trim() ? v.author.trim().slice(0, 120) : null;
  const verdict = v?.specific === true && !!name;
  console.info("[typed-anchor] book classify", { specific: verdict });
  return verdict ? { name, author } : null;
}

async function handleTypedBook(typed: any): Promise<Response> {
  const none = (fallback?: string) =>
    Response.json({ anchor: null, ...(fallback ? { fallback } : {}) }, { status: 200 });
  const text = typeof typed?.text === "string" ? typed.text.trim().slice(0, 200) : "";
  if (!text) return none();
  // A title tapped in a list is a title already: no classify call.
  const known = typed?.known === true;
  // The app's own genre and mood words are never a title (tmdbMedia.ts).
  if (!known && isGenreOrMood(text)) return none();
  const book = known ? { name: text, author: null } : await classifyTypedBook(text);
  if (!book) return none();
  if (healthLabelFromName(book.name)) return none();

  // Both at once: is it a real book, and its card's text.
  const [found, short] = await Promise.all([
    lookupBook({ title: book.name, author: book.author }, Date.now(), WAIT_TYPED_MS).catch(() => null),
    writeBookShort(book.name, book.author),
  ]);
  // Open Library not answering isn't a "no"; its clear "no" is, unless the
  // title came from the person's own list.
  if (!known && found && !found.found && !found.outage) {
    console.info("[typed-anchor] no such book on Open Library — search as before");
    return none("not_found");
  }
  if (!short) {
    console.error("[typed-anchor] FALLBACK no card text for this book — search ran instead");
    return none("unreadable");
  }
  const clientId = cleanClientId(typed.clientId);
  const token = clientId
    ? signAnchor({ name: book.name, category: "books", short, long: null, clientId })
    : null;
  console.info("[typed-anchor] book by name", { name: book.name, known, openLibrary: !!found?.found });
  return Response.json(
    {
      // S50 — the author rides along, so the card says it at once.
      detected_item: { name: book.name, description: short, category: "books", author: book.author ?? found?.author ?? null },
      ...(token ? { detected_item_token: token } : {}),
      mode: "similar",
      results: { similar: [], uses: [], alternatives: [] },
    },
    { status: 200 }
  );
}

// ---------------------------------------------------------------------------
// S8b — THE WINE SHELF. A wine anchor's Similar list comes from one wine
// generator (src/lib/wineReks.ts) on every path — the first set, a price
// chip, a thumbs-down replacement, More like this, the anchor re-roll —
// and passes the same response-site guarantees (finishWineReks). The
// anchor itself, Use it for and Instead try stay the vision prompt's.
// ---------------------------------------------------------------------------

// What the client sends about the visit: names shown so far, names
// thumbed down, the comparison reference, the chosen price chip.
// S26b — `favorite` is the reference the person chose in Compare to (or
// none: wine never auto-picks one from Favorites); `goTo` is the starred
// go-to's name, used only for "Your X is here" and to keep it off the
// picks, as before.
type WineInput = {
  seen: string[];
  rejected: string[];
  favorite: WineFavorite | null;
  goTo: string | null;
  chip: PriceChip | null;
};

const cleanNameList = (raw: unknown, cap: number): string[] =>
  Array.isArray(raw)
    ? raw
        .filter((n: unknown): n is string => typeof n === "string" && !!n.trim())
        .map((n) => n.trim().slice(0, 120))
        .slice(-cap)
    : [];

function cleanWineInput(raw: unknown): WineInput {
  const r = (raw ?? {}) as Record<string, unknown>;
  const f = (r.favorite ?? null) as Record<string, unknown> | null;
  const tasteOf = (v: unknown) =>
    typeof v === "number" && v >= 1 && v <= 5 ? Math.round(v) : null;
  return {
    seen: cleanNameList(r.seen, 400),
    rejected: cleanNameList(r.rejected, 200),
    favorite:
      f && typeof f.name === "string" && f.name.trim()
        ? {
            name: f.name.trim().slice(0, 120),
            description:
              typeof f.description === "string" ? f.description.slice(0, 600) : null,
            dry: tasteOf(f.dry),
            body: tasteOf(f.body),
          }
        : null,
    goTo: typeof r.goTo === "string" && r.goTo.trim() ? r.goTo.trim().slice(0, 120) : null,
    chip: isPriceChip(r.chip) ? r.chip : null,
  };
}

// Every wine this client ever thumbed down — the never-return memory
// (Brad: "Remember dislikes (e.g. Decoy) so they never return"). Unlike
// the 60-day shading block this is a GUARANTEE, so it is not windowed.
// S48 — from both lanes, newest word first (src/lib/wineDislikes.ts).
// Bounded, because a snap must not hang on history; past the guard (S19c's
// 2.5 s) the visit's own rejected list still holds, and the log says so.
const WINE_DISLIKES_GUARD_MS = 2500;
const raceWineDislikes = (clientId: string | null): Promise<string[]> =>
  !clientId
    ? Promise.resolve([])
    : Promise.race([
        getSignalsReader()
          .then((reader) => (reader ? loadWineDislikes(reader, clientId) : []))
          .catch(() => []),
        new Promise<string[]>((resolve) =>
          setTimeout(() => {
            console.warn("[wine] dislike memory timed out — visit list only");
            resolve([]);
          }, WINE_DISLIKES_GUARD_MS)
        ),
      ]);

type WineSetResult = {
  reks: WineRekOut[];
  anchorInfo: WineAnchorInfo;
  band: PriceBand | null;
  // S26b — the reference the lines were written against, with its taste
  // position (the orange ring). Null with no reference.
  reference: WineReference | null;
};

// S37 (charter §2.14) — THE GUARANTEE for wine's standalone descriptions:
// a sentence that still compares (to the snapped bottle, the chained one
// or the reference) never ships; a pick with nothing left is dropped
// before the guarantees count the set.
function standaloneWineReks<T extends { name?: unknown; description?: unknown }>(raw: T[], names: (string | null | undefined)[]): T[] {
  const measured = names.filter((n): n is string => typeof n === "string" && !!n.trim());
  return raw.filter((r) => {
    if (typeof r?.description !== "string" || !r.description.trim()) return true;
    const out = dropComparingWineSentences(r.description, measured);
    if (!out.dropped.length) return true;
    console.warn("[wine] standalone: comparing sentences removed", {
      name: typeof r.name === "string" ? r.name : null,
      dropped: out.dropped,
      kept: !!out.text,
    });
    r.description = out.text;
    return !!out.text;
  });
}

async function runWineSet(args: {
  kind: WineGenKind;
  need: number;
  anchor: { name: string; description: string; category: string };
  anchorPrice: number | null;
  anchorPriceSource: "tag" | "estimate" | null;
  shelf: ShelfBottle[] | null;
  shelfSnap: boolean;
  input: WineInput;
  chained: { name: string; description?: string } | null;
  kept: string[];
  clientId: string | null;
}): Promise<WineSetResult> {
  const { anchor, input } = args;
  const disliked = [...input.rejected, ...(await raceWineDislikes(args.clientId))];
  // S26b — the go-to stays off the picks (it used to ride as `favorite`).
  const seen = [
    ...input.seen,
    ...(args.chained ? [args.chained.name] : []),
    ...(input.goTo ? [input.goTo] : []),
  ];
  const presetBand = bandFor(args.anchorPrice, input.chip);
  // The shelf the model may still pick from: nothing shown, disliked, the
  // anchor or the favorite, and no tag outside the price range.
  const remaining = args.shelf
    ? args.shelf.filter(
        (b) =>
          !sameWine(b.name, anchor.name) &&
          !(input.favorite && sameWine(b.name, input.favorite.name)) &&
          !seen.some((s) => sameWine(s, b.name)) &&
          !disliked.some((d) => sameProducer(d, b.name)) &&
          inBand(b.price, presetBand, "tag")
      )
    : null;
  // Over-ask: the guarantees drop seen/disliked/out-of-band picks, and an
  // honest-short set is the price of a miss — never padding (§2.4).
  const count = args.kind === "backfill" ? 3 : 8;
  // S37 (charter §2.14) — wine descriptions stand alone.
  const ask = {
    kind: args.kind,
    count,
    anchor,
    anchorPrice: args.anchorPrice,
    anchorPriceSource: args.anchorPriceSource,
    band: presetBand,
    shelf: remaining,
    shelfSnap: args.shelfSnap,
    seen,
    disliked,
    favorite: input.favorite,
    chained: args.chained,
    kept: args.kept,
  };
  const gen = await generateWineReks(STANDALONE_WINE_VOICE, ask);
  const anchorInfo = cleanAnchorInfo(
    gen.anchor,
    anchor.name,
    args.shelf,
    args.anchorPriceSource === "tag" ? args.anchorPrice : null
  );
  // A price the visit already settled on stays put across re-runs.
  if (args.anchorPrice != null) {
    anchorInfo.price = args.anchorPrice;
    anchorInfo.priceSource = args.anchorPriceSource;
  }
  const band = presetBand ?? bandFor(anchorInfo.price, null);
  // S26b — the reference's taste: the snapped bottle's is the anchor's;
  // anything else is what the client knew, else the model's go_to.
  const reference: WineReference | null = input.favorite
    ? sameWine(input.favorite.name, anchor.name)
      ? { name: input.favorite.name, dry: anchorInfo.dry, body: anchorInfo.body }
      : referenceTaste(input.favorite, gen.goTo)
    : null;
  // S37 — the prompt is pressure; this is the guarantee (the over-ask
  // covers a dropped pick, else the set ships honest-short).
  const measured = [anchor.name, args.chained?.name, input.favorite?.name];
  const finish = (raw: RawWineRek[], alsoSeen: string[], need: number) => {
    const standing = standaloneWineReks(raw, measured);
    const done = finishWineReks(standing, {
      anchorName: anchor.name,
      anchorCategory: anchor.category,
      shelf: args.shelf,
      shelfSnap: args.shelfSnap,
      band,
      seen: [...seen, ...alsoSeen],
      disliked,
      favoriteName: input.favorite?.name ?? null,
      need,
    });
    return { reks: done.reks, log: { ...done.log, in: raw.length, droppedComparing: raw.length - standing.length } };
  };
  let { reks, log } = finish(gen.reks, [], args.need);

  // S47 (Brad, 2026-12-24: Caymus came back with one pick) — a set the
  // guarantees cut short is topped up once, as the AI search's is: told
  // what was just offered, and now the price range too, which the first
  // ask had to estimate. Every guarantee holds; a second miss ships
  // honest-short. A one-card swap keeps its single ask.
  let topUp: typeof log | null = null;
  if (args.kind !== "backfill" && reks.length < args.need) {
    const offered = gen.reks.map((r) => (typeof r?.name === "string" ? r.name.trim() : "")).filter(Boolean);
    try {
      const more = await generateWineReks(STANDALONE_WINE_VOICE, {
        ...ask,
        anchorPrice: anchorInfo.price,
        anchorPriceSource: anchorInfo.priceSource,
        band,
        shelf: ask.shelf ? ask.shelf.filter((b) => !offered.some((n) => sameWine(n, b.name))) : null,
        seen: [...seen, ...offered],
      });
      const second = finish(more.reks, reks.map((r) => r.name), args.need - reks.length);
      topUp = second.log;
      reks = [...reks, ...second.reks];
      if (args.shelfSnap) reks = [...reks.filter((r) => r.wine.onShelf), ...reks.filter((r) => !r.wine.onShelf)];
    } catch (err) {
      console.warn("[wine] top-up failed — the short set ships", {
        have: reks.length,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  console.info("[wine] picks", {
    kind: args.kind,
    anchor: anchor.name,
    shelfSnap: args.shelfSnap,
    shelfLeft: remaining?.length ?? 0,
    band: band ? `${band.min}-${band.max}${band.chip ? ` (${band.chip})` : ""}` : null,
    seen: seen.length,
    disliked: disliked.length,
    favorite: !!input.favorite,
    // S26b — which bottle the "vs." lines measure against, and whether
    // its ring position is known (tuning the reference path).
    reference: reference
      ? {
          name: reference.name,
          self: sameWine(reference.name, anchor.name),
          taste: reference.dry != null || reference.body != null,
        }
      : null,
    ...log,
    ...(topUp ? { topUp } : {}),
    shipped: reks.length,
  });
  if (reks.length < args.need) {
    console.warn("[wine] short set after guarantees", { kind: args.kind, out: reks.length, need: args.need });
  }
  return { reks, anchorInfo, band, reference };
}

// S8b — the text-only wine branch: price chip, replacement, More like this
// and the anchor re-roll on a wine anchor. Same attestation and walls as
// backfill/chain; the shelf rides back from the client (it only shapes
// this person's own picks).
async function handleWine(w: any): Promise<Response> {
  const item = w?.detectedItem;
  const kind: WineGenKind | null =
    w?.kind === "set" || w?.kind === "backfill" || w?.kind === "steer" ? w.kind : null;
  if (!item || typeof item.name !== "string" || !item.name.trim() || !kind) {
    return Response.json({ error: "Bad wine request" }, { status: 400 });
  }
  const chained =
    kind === "steer" && typeof w?.chained?.name === "string" && w.chained.name.trim()
      ? {
          name: w.chained.name.trim().slice(0, 120),
          description: typeof w.chained.description === "string" ? w.chained.description : "",
        }
      : null;
  if (kind === "steer" && !chained) {
    return Response.json({ error: "Bad wine request" }, { status: 400 });
  }
  const clientId = cleanClientId(w?.clientId);
  const unattested = refuseUnattested("wine", item, clientId, w?.token);
  if (unattested) return unattested;
  const category = typeof item.category === "string" ? item.category.trim().toLowerCase() : "";
  if (isHealthMedical(category) || !isWineCategory(category)) {
    return Response.json({ error: "Not available for this category" }, { status: 403 });
  }

  const shelf = w?.shelf ? cleanShelfRead({ scene: "shelf", bottles: w.shelf }).bottles : [];
  const anchorPrice =
    typeof w?.anchorPrice === "number" && w.anchorPrice > 0 ? w.anchorPrice : null;
  const set = await runWineSet({
    kind,
    need: kind === "backfill" ? 1 : 5,
    anchor: {
      name: item.name,
      description: typeof item.description === "string" ? item.description : "",
      category,
    },
    anchorPrice,
    anchorPriceSource:
      anchorPrice == null ? null : w?.anchorPriceSource === "tag" ? "tag" : "estimate",
    shelf: shelf.length ? shelf : null,
    shelfSnap: w?.shelfSnap === true && shelf.length > 0,
    input: cleanWineInput(w),
    chained,
    kept: cleanNameList(w?.kept, 20),
    clientId,
  });
  const signed = withRekTokens(set.reks, clientId, category);
  if (kind === "backfill") {
    return Response.json({ rek: signed[0] ?? null, band: set.band }, { status: 200 });
  }
  return Response.json(
    {
      reks: signed,
      band: set.band,
      anchor: set.anchorInfo,
      reference: set.reference,
      ...(signed.length === 0 ? { notice: WINE_NONE_LEFT } : {}),
    },
    { status: 200 }
  );
}

// S49 — wine asked for in words that name no bottle (src/lib/wineAsk.ts):
// the first set, and its price chip, replacement, Compare to and More like
// this. Text only; every guarantee the bottle path holds is held here, one
// pick at a time, so each can go up the moment it is written. No anchor is
// attested: the words are the person's own, and only the picks can be saved
// or shared.
async function handleWineAsk(w: any, hooks: SnapHooks): Promise<Response> {
  const ask = cleanWineAsk(w?.ask);
  const kind: WineGenKind | null =
    w?.kind === "set" || w?.kind === "backfill" || w?.kind === "steer" ? w.kind : null;
  if (!ask || !kind) return Response.json({ error: "Bad wine request" }, { status: 400 });
  const chained =
    kind === "steer" && typeof w?.chained?.name === "string" && w.chained.name.trim()
      ? {
          name: w.chained.name.trim().slice(0, 120),
          description: typeof w.chained.description === "string" ? w.chained.description.slice(0, 600) : "",
        }
      : null;
  if (kind === "steer" && !chained) return Response.json({ error: "Bad wine request" }, { status: 400 });

  const clientId = cleanClientId(w?.clientId);
  const input = cleanWineInput(w);
  const need = kind === "backfill" ? 1 : 5;
  const band = askBand(ask.text, input.chip);
  const disliked = [...input.rejected, ...(await raceWineDislikes(clientId))];
  const seen = [...input.seen, ...(chained ? [chained.name] : []), ...(input.goTo ? [input.goTo] : [])];
  const measured = [chained?.name, input.favorite?.name];

  const reks: ReturnType<typeof withRekTokens> = [];
  const log = { offered: 0, noText: 0, droppedComparing: 0, droppedSeen: 0, droppedDisliked: 0, droppedBand: 0, droppedSelf: 0 };
  // One written pick → on the card, or dropped and counted. True = full.
  const take = (raw: RawWineRek): boolean => {
    if (reks.length >= need) return true;
    log.offered++;
    if (typeof raw?.description !== "string" || !raw.description.trim()) {
      log.noText++;
      return false;
    }
    const standing = standaloneWineReks([raw], measured);
    if (!standing.length) {
      log.droppedComparing++;
      return false;
    }
    const done = finishWineReks(standing, {
      anchorName: "",
      anchorCategory: "wine",
      shelf: null,
      shelfSnap: false,
      band,
      seen: [...seen, ...reks.map((r) => r.name)],
      disliked,
      favoriteName: input.favorite?.name ?? null,
      need: 1,
    });
    log.droppedSeen += done.log.droppedSeen;
    log.droppedDisliked += done.log.droppedDisliked;
    log.droppedBand += done.log.droppedBand;
    log.droppedSelf += done.log.droppedSelf;
    if (!done.reks.length) return false;
    const [signed] = withRekTokens(done.reks, clientId, "wine");
    const rek = { ...signed, rank: reks.length + 1 };
    reks.push(rek);
    hooks.onRek?.(rek);
    return reks.length >= need;
  };

  const ctx = {
    kind,
    count: kind === "backfill" ? 3 : 8,
    ask,
    band,
    seen,
    disliked,
    favorite: input.favorite,
    chained,
    kept: cleanNameList(w?.kept, 20),
  };
  // Two asks at most: the second runs when the first left the set short, or
  // wrote nothing that could be read (S34, S47). A break after picks went
  // up ships those: honest-short.
  let goTo: unknown = null;
  const offered: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (reks.length >= need || (attempt === 2 && kind === "backfill" && log.offered > 0) || hooks.signal?.aborted) break;
    try {
      const read = await streamWineAsk(
        STANDALONE_WINE_VOICE,
        { ...ctx, seen: [...seen, ...offered] },
        take,
        hooks.signal
      );
      goTo = goTo ?? read.goTo;
      offered.push(...read.offered);
    } catch (err) {
      if (hooks.signal?.aborted) break; // they left; nothing failed
      if (reks.length === 0) throw err;
      console.warn("[wine] ask broke off — the picks already up stand", {
        have: reks.length,
        attempt,
        error: err instanceof Error ? err.message : String(err),
      });
      break;
    }
  }
  const reference: WineReference | null = input.favorite ? referenceTaste(input.favorite, goTo) : null;
  console.info("[wine] ask", {
    kind,
    words: ask.text.length,
    style: !!ask.style,
    band: band ? `${band.min}-${band.max}${band.chip ? ` (${band.chip})` : ""}` : null,
    seen: seen.length,
    disliked: disliked.length,
    reference: !!reference,
    ...log,
    shipped: reks.length,
  });
  if (kind === "backfill") return Response.json({ rek: reks[0] ?? null, band }, { status: 200 });
  return Response.json(
    { reks, band, reference, ...(reks.length === 0 && band ? { notice: WINE_NONE_LEFT } : {}) },
    { status: 200 }
  );
}

// Plain voice: the guarantees left nothing (the visit has seen every fit
// in this price range). Honest-short, never canned-full.
const WINE_NONE_LEFT =
  "No new bottles left in this price range. Try another price above.";

// S8a — the dense-shelf retry's framing, and its last word.
const stripsNote = (n: number) =>
  `This is ONE photo, cut into ${n} horizontal strips shown top to bottom. ` +
  "Neighbouring strips overlap slightly, so a bottle on a cut line can appear in two strips — it is one bottle. " +
  "Read the strips together as the single photo.";

const DENSE_SHELF_MSG = "That's a lot of bottles. Try one or two shelves.";

// S13b — early paint. With { stream: "ndjson" } the shelf read's bottles
// go out the moment it finishes; the final line carries the same status
// and body the JSON path returns.
// S49 — a wine ask's picks go out the same way, one line each; `signal`
// ends the model call when the person has left.
type SnapHooks = { body?: any; onShelf?: (read: ShelfRead) => void; onRek?: (rek: unknown) => void; signal?: AbortSignal };

async function handlePost(req: Request, hooks: SnapHooks = {}) {
  try {
    // Dev/preview-only: REKOMENDR_SIMULATE_OPENAI_FAILURE throws the
    // matching OpenAI-shaped error so the honest copy can be seen. Sits
    // above the dispatch so every branch (vision, backfill, detail, chain)
    // simulates alike.
    maybeSimulateOpenAIFailure();

    const body = hooks.body ?? (await req.json().catch(() => ({})));

    // S3.6: per-client daily caps (Ledger #19). The three text branches
    // share one key; the vision call has its own. 400 without a client id.
    const textBranch =
      (body?.backfill && typeof body.backfill === "object" && body.backfill) ||
      (body?.anchorDetail && typeof body.anchorDetail === "object" && body.anchorDetail) ||
      (body?.chain && typeof body.chain === "object" && body.chain) ||
      (body?.wine && typeof body.wine === "object" && body.wine) ||
      (body?.wineAsk && typeof body.wineAsk === "object" && body.wineAsk) ||
      null;
    if (textBranch) {
      const capped = await capGate(textBranch.clientId, "reksnap-text");
      if (capped) return capped;
    }

    // Backfill requests are text-only and carry no image.
    if (body?.backfill && typeof body.backfill === "object") {
      return await handleBackfill(body.backfill);
    }

    // Anchor-detail requests are text-only and carry no image.
    if (body?.anchorDetail && typeof body.anchorDetail === "object") {
      return await handleAnchorDetail(body.anchorDetail);
    }

    // Chain requests (steer / re-roll) are text-only and carry no image.
    if (body?.chain && typeof body.chain === "object") {
      return await handleChain(body.chain);
    }

    // S8b — wine re-runs (price chip, replacement, More like this,
    // re-roll) are text-only too.
    if (body?.wine && typeof body.wine === "object") {
      return await handleWine(body.wine);
    }

    // S49 — wine asked for in words that name no bottle.
    if (body?.wineAsk && typeof body.wineAsk === "object") {
      return await handleWineAsk(body.wineAsk, hooks);
    }

    // S3.0 — a TYPED wine (or other non-media item) by name: the same
    // snap prompt, the name in place of the photo. Media titles never come
    // here (they resolve through /api/anchor against TMDb).
    const typed =
      body?.typed && typeof body.typed === "object" ? body.typed : null;
    const image = typeof body?.image === "string" ? body.image : "";
    // S8a — the dense-shelf retry: the client cuts the ORIGINAL photo into
    // horizontal strips (one per shelf) after a failed read and sends them
    // here. Each strip reaches the model at roughly twice the resolution a
    // whole photo gets (high detail scales the short side to 768px).
    const strips: string[] = Array.isArray(body?.strips)
      ? body.strips
          .filter((s: unknown): s is string => typeof s === "string" && s.startsWith("data:image/"))
          .slice(0, 4)
      : [];
    // The bar's category at snap time — a hint only (never a gate).
    const wineHint = body?.category === "Wine";

    if (!typed && !image.startsWith("data:image/") && strips.length === 0) {
      return Response.json({ error: "Missing image" }, { status: 400 });
    }

    const capped = typed
      ? await capGate(typed.clientId, "reksnap-text")
      : await capGate(body?.clientId, "reksnap-vision");
    if (capped) return capped;

    // S44 — a typed (or tapped) book by name.
    if (typed?.kind === "book") return await handleTypedBook(typed);

    // Cross-session shading for the vision call: the category is unknown
    // until the model answers, so ALL recent groups ride the user message
    // and the block instructs the model to apply only the matching group.
    // Raced at 200ms and fail-soft — with no history the request is
    // byte-identical to today's.
    const clientId = cleanClientId(typed ? typed.clientId : body?.clientId);
    const prior = clientId ? await racePriorDislikes({ clientId }) : null;
    const priorBlock = buildPriorTasteBlock(prior ?? [], true);

    let text = "";
    // S34 — what the first read was given, for the one silent re-read.
    let readContent: VisionContent | null = null;
    let readTemperature = 0.7;
    let usage: { prompt_tokens?: number; completion_tokens?: number } | null = null;
    let finishReason: string | null = null;
    let refusal = "";
    // S10 — the vision read stopped after Similar (a wine anchor).
    let wineCut = false;

    // S8b — the wine shelf runs BESIDE the vision read. The shelf read
    // starts at once when the bar is on Wine, otherwise the moment the
    // streamed anchor says wine; the picks start as soon as the anchor is
    // known (they need only its name, profile and the shelf).
    const wineInput = cleanWineInput(body?.wineVisit);
    const shelfImages = strips.length > 0 ? strips : image ? [image] : [];
    let shelfP: Promise<ShelfRead | null> | null = null;
    const startShelfRead = () => {
      if (!shelfP && !typed && shelfImages.length > 0) {
        shelfP = readShelf(shelfImages);
        const onShelf = hooks.onShelf;
        if (onShelf) {
          void shelfP.then((read) => {
            if (!read || read.scene === "haul") return;
            // The same test wineSnap uses for a shelf.
            if (!((read.scene === "shelf" && read.bottles.length >= 2) || read.bottles.length >= 4)) return;
            // The health wall reaches this surface too (§2.2): a shelf the
            // Wine bar read that names anything health-side paints nothing.
            if (read.bottles.some((b) => healthLabelFromName(b.name))) {
              console.warn("[wine] early paint skipped — health label on the shelf");
              return;
            }
            onShelf(read);
          });
        }
      }
    };
    let wineP: Promise<WineSnap | null> | null = null;
    const startWine = (item: Record<string, unknown>): Promise<WineSnap | null> | null => {
      if (wineP) return wineP;
      const name = typeof item.name === "string" ? item.name.trim() : "";
      const cat = typeof item.category === "string" ? item.category.trim().toLowerCase() : "";
      if (!name || !isWineCategory(cat) || isHealthMedical(cat) || healthLabelFromName(name)) {
        return null;
      }
      startShelfRead();
      wineP = wineSnap({
        anchor: {
          name,
          description: stripPairingSentence(
            typeof item.description === "string" ? item.description : ""
          ),
          category: cat,
        },
        shelfP,
        input: wineInput,
        clientId,
        typed: !!typed,
      }).catch((err) => {
        console.warn("[wine] picks failed — the vision read's Similar ships, filtered", {
          error: err instanceof Error ? err.message : String(err),
        });
        return null;
      });
      return wineP;
    };
    if (wineHint) startShelfRead();

    if (typed) {
      const typedName = await classifyTypedWine(typed.text);
      if (!typedName) {
        return Response.json({ anchor: null }, { status: 200 });
      }
      // The Wine bar's category wins (field bug 2026-10-18: "Bonanza" read
      // as the TV western). The read is told the name is a wine, and a read
      // that still lands outside wine is never shipped: one retry, then
      // { anchor: null }, so the wine search runs on the text instead.
      let typedCategory = "";
      // The first read's category as streamed (a stopped read won't parse).
      let streamedCategory = "";
      const typedUser =
            `No photo this time: the user typed a wine's name on the Wine bar instead — "${typedName}". Treat that named wine as the item in the photo. It is a wine: its category is wine, and every rek is a wine.` +
            (priorBlock ? `
${priorBlock}` : "");
      readContent = typedUser;
      // The typed path's own second read runs cooler; the re-read matches it.
      readTemperature = 0.3;
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (attempt === 1) {
          // S14 — the first read streams, with the photo path's wine cut
          // (S10): the picks start the moment the bottle is named and the
          // stream stops once Similar closes. Claude writes all three lists
          // in full (~1,800 tokens, ~17 s on Sonnet); waiting for them made
          // a typed wine ~30 s.
          const vision = await startVisionStream(typedUser);
          const early = await vision.detected;
          const earlyCat = typeof early?.category === "string" ? early.category.trim().toLowerCase() : "";
          streamedCategory = earlyCat;
          if (early && isWineCategory(earlyCat) && startWine(early)) {
            const sim = await vision.similar;
            if (sim) {
              vision.stop();
              const d = await vision.done();
              text = JSON.stringify({
                detected_item: early,
                mode: "similar",
                results: { similar: sim, uses: [], alternatives: [] },
              });
              ({ usage, finishReason, refusal } = d);
              finishReason = finishReason ?? "wine_cut";
              wineCut = true;
              console.info("[wine] typed read cut after Similar", {
                anchor: early.name,
                similar: sim.length,
                charsRead: d.text.length,
              });
            }
          } else if (early) {
            // Not a wine: this read is retried below, so stop writing it.
            vision.stop();
          }
          if (!wineCut) ({ text, usage, finishReason, refusal } = await vision.done());
        } else {
          const completion = await llmCall({
            step: "vision",
            temperature: 0.3,
            maxTokens: 4000,
            system: SYSTEM_PROMPT,
            user: typedUser,
          });
          text = jsonText(completion.text);
          usage = completion.usage;
        }
        try {
          const cat = JSON.parse(text)?.detected_item?.category;
          typedCategory = typeof cat === "string" ? cat : "";
        } catch {
          typedCategory = attempt === 1 ? streamedCategory : "";
        }
        if (isWineCategory(typedCategory)) break;
        console.error("[typed-anchor] wine bar read landed outside wine", {
          attempt,
          category: typedCategory || null,
        });
      }
      if (!isWineCategory(typedCategory)) {
        return Response.json({ anchor: null, fallback: "not_wine" }, { status: 200 });
      }
      console.info("[typed-anchor] wine by name", { name: typedName });
    } else if (strips.length > 0) {
      // Not streamed and no media path: this only runs after a failed read,
      // and a strip set is a shelf, not a poster.
      readContent = [
        { type: "text", text: stripsNote(strips.length) },
        ...strips.map((url) => ({ type: "image" as const, url, detail: "high" as const })),
        ...(priorBlock ? [{ type: "text" as const, text: priorBlock }] : []),
      ];
      const completion = await llmCall({
        step: "vision",
        temperature: 0.7,
        maxTokens: 4000,
        system: SYSTEM_PROMPT,
        user: readContent,
      });
      text = jsonText(completion.text);
      usage = completion.usage;
      finishReason = completion.finishReason;
      refusal = completion.refusal;
      console.info("[snap-strips] read", { strips: strips.length, chars: text.length });
    } else {
      // S8a — detail "high" explicit (the default "auto" leaves the choice
      // to the API; a shelf of labels needs every pixel it can get).
      readContent = priorBlock
        ? [
            { type: "image", url: image, detail: "high" },
            { type: "text", text: priorBlock },
          ]
        : [{ type: "image", url: image, detail: "high" }];
      const vision = await startVisionStream(readContent);
      // S3.0 — a movie or TV snap takes the TMDb path the moment the
      // anchor is identified; the rest of the vision output is not needed.
      const early = await vision.detected;
      if (early) {
        const media = await tryMediaSnap(early, clientId, vision.stop);
        if (media) return media;
        // S10 (Brad, 2026-10-17) — a wine result shows Similar only, so the
        // stream stops once Similar closes (it is the engine's fallback);
        // Use it for / Instead try are never written. If Similar never
        // closes, the full read ships as before.
        if (startWine(early)) {
          const sim = await vision.similar;
          if (sim) {
            vision.stop();
            const d = await vision.done();
            text = JSON.stringify({
              detected_item: early,
              mode: "similar",
              results: { similar: sim, uses: [], alternatives: [] },
            });
            ({ usage, finishReason, refusal } = d);
            finishReason = finishReason ?? "wine_cut";
            wineCut = true;
            console.info("[wine] vision cut after Similar", {
              anchor: early.name,
              similar: sim.length,
              charsRead: d.text.length,
            });
          }
        }
      }
      if (!wineCut) ({ text, usage, finishReason, refusal } = await vision.done());
    }

    let parsed: any = null;
    // S8a — every failed read names itself (what the model actually said),
    // and a failed whole-photo read asks the client for strips once.
    const readFailed = (why: string): Response => {
      const readCategory =
        typeof parsed?.detected_item?.category === "string"
          ? parsed.detected_item.category
          : null;
      console.warn("[snap-read-fail]", {
        why,
        attempt: typed ? "typed" : strips.length > 0 ? "strips" : "photo",
        finishReason,
        refusal: refusal ? refusal.slice(0, 200) : null,
        outputChars: text.length,
        head: text.slice(0, 300),
        readCategory,
        wineHint,
        imageKB: image ? Math.round((image.length * 3) / 4 / 1024) : null,
        promptTokens: usage?.prompt_tokens ?? null,
        completionTokens: usage?.completion_tokens ?? null,
      });
      if (!typed && strips.length === 0) {
        return Response.json(
          { error: "Could not read that photo.", retry: "strips" },
          { status: 502 }
        );
      }
      const bottles = !typed && (wineHint || isWineCategory(readCategory));
      return Response.json(
        bottles
          ? { error: DENSE_SHELF_MSG, dense: true }
          : { error: "Could not read that photo." },
        { status: 502 }
      );
    };
    // S34 (Brad, 2026-10-31) — the first read of a photo (shelf, bottle,
    // poster, TV) or a typed bottle: a reply that doesn't parse is re-read
    // once, silently (same input, not streamed); only a second miss is
    // the failure line. Both attempts are logged (src/lib/parseRetry.ts).
    const attemptKind = typed ? "typed" : strips.length > 0 ? "strips" : "photo";
    const firstText = text;
    const read = await parseWithRetry(
      "snap-read",
      { attempt: attemptKind },
      async () => ({ text: firstText, finishReason }),
      async () => {
        const again = await llmCall({
          step: "vision",
          temperature: readTemperature,
          maxTokens: 4000,
          system: SYSTEM_PROMPT,
          user: readContent ?? "",
        });
        text = jsonText(again.text);
        usage = again.usage;
        finishReason = again.finishReason;
        refusal = again.refusal;
        return { text, finishReason };
      },
      (t) => JSON.parse(t)
    );
    if (!read.ok) return readFailed("unparseable");
    parsed = read.value;
    // A re-read poster or TV screen still takes the TMDb path, as the
    // first read would have once its anchor streamed.
    if (read.attempt > 1 && !typed && strips.length === 0 && parsed?.detected_item && typeof parsed.detected_item === "object") {
      const media = await tryMediaSnap(parsed.detected_item, clientId, () => {});
      if (media) return media;
    }

    const detected = parsed?.detected_item;
    const results = parsed?.results;

    if (
      !detected ||
      typeof detected.name !== "string" ||
      !results ||
      typeof results !== "object"
    ) {
      return readFailed("no_detected_item");
    }

    const normalize = (s: string) => s.trim().toLowerCase();
    const detectedName = normalize(detected.name);

    // Anchor category, normalized once — the response's detected_item value
    // and the per-rek floor in cleanList ("unknown" floor, as before).
    const rawAnchorCategory =
      typeof detected.category === "string" && detected.category.trim()
        ? normalize(detected.category)
        : "unknown";
    // S2.7 — a health anchor's category is CANONICALIZED to its label word
    // ("pain relief" → "medication"; "snacks" + name "cough drop" →
    // "medication"). The token signs this word, so every downstream gate
    // (backfill, chain, Show details, save, share, completion, public read,
    // client twins) sees a wall word whatever the model wrote, and the name
    // backstop can't be lost after this response.
    const wallLabel =
      healthLabel(rawAnchorCategory) ?? healthLabelFromName(detected.name);
    if (wallLabel && !isHealthMedical(rawAnchorCategory)) {
      console.info("[health-wall] walled by name", {
        rawCategory: rawAnchorCategory,
        label: wallLabel,
      });
    }
    const anchorCategory = wallLabel ? wallLabel.toLowerCase() : rawAnchorCategory;

    // Clean a single list: drop the detected item, drop intra-list dupes,
    // cap at 5, and normalise the rek shape.
    const cleanList = (raw: unknown, listName: string): SnapRekOut[] => {
      const arr: RawRek[] = Array.isArray(raw) ? raw : [];
      const seen = new Set<string>();
      const out: SnapRekOut[] = [];
      for (const r of arr) {
        if (!r || typeof r.name !== "string") continue;
        const key = normalize(r.name);
        if (key === detectedName) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          name: r.name,
          description: typeof r.description === "string" ? r.description : "",
          // The rek's own category, anchor's as the floor — a missing
          // label never drops a rek.
          category:
            (typeof r.category === "string" ? normalize(r.category) : "") ||
            anchorCategory,
          rank: typeof r.rank === "number" ? r.rank : out.length + 1,
        });
        if (out.length === 5) break;
      }
      // Re-rank sequentially so ranks are always 1..n after filtering.
      const ranked = out.map((r, i) => ({ ...r, rank: i + 1 }));
      if (ranked.length < 5) {
        console.warn(
          `RekSnap: only ${ranked.length} reks in "${listName}" after filtering (detected_item: "${detected.name}")`
        );
      }
      return ranked;
    };

    const cleanedRaw = {
      similar: cleanList(results.similar, "similar"),
      uses: cleanList(results.uses, "uses"),
      alternatives: cleanList(results.alternatives, "alternatives"),
    };

    // Fail only if every list is empty — a partial result is still usable.
    // This check runs BEFORE the real-title guard on purpose: an empty
    // result here means the photo could not be read, which is a different
    // (and honestly different-sounding) failure from "I read it fine and
    // the neighbours it offered were invented".
    // S10: a cut wine read has only Similar to judge by — an empty one is
    // still a failed read (S8a's strip retry depends on it).
    if (
      cleanedRaw.similar.length === 0 &&
      cleanedRaw.uses.length === 0 &&
      cleanedRaw.alternatives.length === 0
    ) {
      return readFailed("all_lists_empty");
    }

    // S1.5 — THE REAL-TITLE GUARD. This is the exact site of the field
    // failure: a 2026 A24 release the model could not place, five
    // fabricated titles, each wearing a Trailer and a Watch button. All
    // three lists are guarded (a media rek can appear in any of them);
    // the anchor is never touched.
    // S52 — under a snapped book, the books are checked to be real too. The
    // photo read names no author, so only a title nobody has heard of goes.
    const realOnly = async (list: SnapRekOut[]): Promise<SnapRekOut[]> =>
      goToCategoryFor(anchorCategory) === "books" ? new BookChecks().keep(list, (r) => ({ title: r.name })) : list;
    const [similar, uses, alternatives] = await Promise.all([
      realOnly(cleanedRaw.similar).then((list) =>
        dropUnresolvedMediaReks(list, { path: "snap", anchor: detected.name, anchorCategory: anchorCategory })
      ),
      dropUnresolvedMediaReks(cleanedRaw.uses, {
        path: "snap",
        anchor: detected.name,
        anchorCategory: anchorCategory,
      }),
      realOnly(cleanedRaw.alternatives).then((list) =>
        dropUnresolvedMediaReks(list, { path: "snap", anchor: detected.name, anchorCategory: anchorCategory })
      ),
    ]);

    // Ranks are 1..n by contract; re-rank after the guard so a dropped
    // title never leaves a hole in the numbering.
    const reRank = <T extends { rank: number }>(list: T[]): T[] =>
      list.map((r, i) => ({ ...r, rank: i + 1 }));

    // Health wall on the result tabs (charter §2.2). "Use it for" on a
    // supplement is a dosing/timing/benefit slot by construction (field
    // case: Vitafusion → "take after exercising to support muscle
    // recovery"), and "Instead try" frames a substitute as a remedy. A
    // prompt rule cannot guarantee a model writes no claim into a slot
    // built to hold one, so the slots themselves are withheld here,
    // before anything reaches the client.
    // S2.4 (Brad, 2026-10-11): Similar goes too. On a live vitamin snap it
    // carried "enhanced absorption and immune support" and "a slightly
    // more potent formula" — comparisons §2.2 forbids on health anchors,
    // through the same conservative-health prompt rule that already
    // failed. A health anchor ships with no rek list at all; the client
    // shows one plain line in its place.
    const anchorIsHealthMedical = isHealthMedical(anchorCategory);
    if (anchorIsHealthMedical) {
      // The usage rides this line so the cost of the three discarded lists
      // can be measured, not estimated (the prompt-side skip is a joint
      // session).
      console.info("[health-wall] rek lists withheld", {
        anchorCategory,
        similar: similar.length,
        uses: uses.length,
        alternatives: alternatives.length,
        promptTokens: usage?.prompt_tokens ?? null,
        completionTokens: usage?.completion_tokens ?? null,
      });
    }

    // S19c — a movie/TV anchor the TMDb path couldn't place still never
    // shows what this person watched or disliked: dropped here, at the
    // response site (the two-tier guarantee; §2.12). Media reks only.
    const anchorKind = mediaKindFor(anchorCategory);
    const tasteDrop =
      !anchorIsHealthMedical && clientId && (anchorKind === "movie" || anchorKind === "tv")
        ? await guardTaste(clientId, anchorKind, "vision")
        : null;
    const dropSet = new Set(
      tasteDrop ? [...tasteDrop.watched, ...tasteDrop.disliked].map(normalizeTitle).filter(Boolean) : []
    );
    let tasteDropped = 0;
    const keep = (list: SnapRekOut[]): SnapRekOut[] =>
      dropSet.size === 0
        ? list
        : list.filter((r) => {
            const out = !!mediaKindFor(r.category) && dropSet.has(normalizeTitle(r.name));
            if (out) tasteDropped++;
            return !out;
          });
    const cleaned: Record<"similar" | "uses" | "alternatives", SnapRekOut[]> = {
      similar: anchorIsHealthMedical ? [] : reRank(keep(similar)),
      uses: anchorIsHealthMedical ? [] : reRank(keep(uses)),
      alternatives: anchorIsHealthMedical ? [] : reRank(keep(alternatives)),
    };
    if (tasteDropped > 0) {
      console.info("[snap-watched] dropped watched/disliked from the vision lists", {
        anchor: detected.name,
        dropped: tasteDropped,
      });
    }

    // S8b — a wine anchor's Similar is the wine shelf engine's. If the
    // engine failed, the vision read's own Similar ships — through the same
    // guarantees (no repeats, no disliked producers), never unfiltered.
    let wineOut: WineResponse | null = null;
    if (!anchorIsHealthMedical && isWineCategory(anchorCategory)) {
      const ws = await (wineP ??
        startWine({ name: detected.name, description: detected.description, category: anchorCategory }));
      if (ws && ws.scene === "haul") {
        wineOut = {
          scene: "haul",
          shelfSnap: false,
          shelf: ws.shelf,
          anchor: null,
          band: null,
          favoriteHere: null,
          anchorPick: null,
          reference: null,
          autoRef: false,
        };
      } else {
        let picks = ws?.reks ?? [];
        if (!ws || picks.length === 0) {
          picks = finishWineReks(standaloneWineReks(similar, [ws?.topAnchor.name ?? detected.name, wineInput.favorite?.name]), {
            anchorName: ws?.topAnchor.name ?? detected.name,
            anchorCategory,
            shelf: ws?.shelf ?? null,
            shelfSnap: false,
            band: null,
            seen: wineInput.seen,
            disliked: [...wineInput.rejected, ...(await raceWineDislikes(clientId))],
            favoriteName: wineInput.favorite?.name ?? null,
            need: 5,
          }).reks;
          console.warn("[wine] engine gave no picks — vision Similar shipped through the guarantees", {
            anchor: detected.name,
            engine: ws ? "empty" : "failed",
            shipped: picks.length,
          });
        }
        cleaned.similar = picks.map((r, i) => ({ ...r, rank: i + 1 }));
        wineOut = ws
          ? {
              scene: ws.scene,
              shelfSnap: ws.shelfSnap,
              shelf: ws.shelf,
              anchor: ws.anchor,
              band: ws.band,
              favoriteHere: ws.favoriteHere,
              anchorPick: ws.anchorPick,
              reference: ws.reference,
              autoRef: ws.autoRef,
            }
          : null;
        // A shelf is a choosing context: Similar leads.
        if (ws?.shelfSnap) parsed.mode = "similar";
        // S27 — the shelf's top card is the read's most popular bottle,
        // not the one the photo centers on: the anchor the response ships,
        // the token signs and Show details expands is that bottle. The
        // vision read's text describes the other bottle, so the shelf
        // read's line about the pick replaces it (S28).
        if (ws && ws.topAnchor.name !== detected.name) {
          detected.name = ws.topAnchor.name;
          detected.description = ws.topAnchor.description;
        }
      }
    }

    // The guard emptied everything. NOT a 502 and NOT "Could not read
    // that photo" — the photo was read perfectly; the model just filled
    // the slots with fiction. The anchor still ships, with plain-voice
    // honesty in place of the invented five (charter §2.4: honest-short
    // over canned-full).
    // Read from the guard's own output, before the health wall: a wall
    // that leaves a supplement with no list is not "new to me".
    // S10: and only when nothing ships — a wine snap's engine picks fill
    // Similar even when the cut vision read's own Similar guard-emptied.
    const guardEmptiedAll =
      similar.length === 0 &&
      uses.length === 0 &&
      alternatives.length === 0 &&
      cleaned.similar.length === 0;

    const allowedModes = ["similar", "uses", "alternatives"] as const;
    let mode: (typeof allowedModes)[number] = allowedModes.includes(parsed?.mode)
      ? parsed.mode
      : "similar";
    // Never default to a mode whose list came back empty.
    if (cleaned[mode].length === 0) {
      mode =
        allowedModes.find((m) => cleaned[m].length > 0) ?? "similar";
    }

    // S2 — sign the anchor exactly as it ships (Ledger #19). The token is
    // what later lets /api/save persist THIS text and nothing else, and
    // what the text-only paths verify before they generate. Omitted when
    // tokens are off or the snap carried no client id.
    // S2.5/S2.6: a health anchor's short is its category alone, built here —
    // the model's own sentence never leaves the server, and the token signs
    // the replacement, so no later path can carry the model's text.
    const modelShort =
      typeof detected.description === "string" ? detected.description : "";
    // S8a — a wine anchor loses its pairing sentence ("Built for X, not
    // Y"), Brad's voice decision. Cut HERE, before the token signs the
    // short, so save, share and Show details all attest the cut text.
    const anchorIsWine = !anchorIsHealthMedical && isWineCategory(anchorCategory);
    const shortText = anchorIsHealthMedical
      ? healthAnchorShort(anchorCategory)
      : anchorIsWine
        ? stripPairingSentence(modelShort)
        : modelShort;
    if (anchorIsHealthMedical) {
      console.info("[health-wall] anchor short replaced", { anchorCategory });
    }
    if (anchorIsWine && shortText !== modelShort.trim()) {
      console.info("[wine] pairing sentence cut", { anchor: detected.name });
    }
    const detectedItemToken = clientId
      ? signAnchor({
          name: detected.name,
          category: anchorCategory,
          short: shortText,
          long: null,
          clientId,
        })
      : null;

    return Response.json(
      {
        detected_item: {
          name: detected.name,
          description: shortText,
          category: anchorCategory,
        },
        ...(detectedItemToken ? { detected_item_token: detectedItemToken } : {}),
        mode,
        // S6 — every rek carries its own attestation (Share on every card).
        results: {
          similar: withRekTokens(cleaned.similar, clientId, anchorCategory),
          uses: withRekTokens(cleaned.uses, clientId, anchorCategory),
          alternatives: withRekTokens(cleaned.alternatives, clientId, anchorCategory),
        },
        // Present ONLY when the guard left nothing to show. The client
        // renders it in plain voice where the five cards would have been.
        ...(guardEmptiedAll ? { notice: NEW_TO_ME_NOTICE } : {}),
        // S8b — the shelf, the anchor's price/taste, the price band.
        ...(wineOut ? { wine: wineOut } : {}),
      },
      { status: 200 }
    );
  } catch (err) {
    // Named service failures (out of credit, key refused, rate-limited,
    // unreachable) answer with honest copy + reason; the log line names
    // them. Every branch above throws into here, so a quota outage no
    // longer reads as "Could not read that photo."
    const failure = openAIFailureResponse("reksnap", err);
    if (failure) return failure;
    console.error("RekSnap route error:", err);
    return Response.json({ error: "Server error" }, { status: 500 });
  }
}

type SnapRekOut = {
  name: string;
  description: string;
  category: string;
  rank: number;
  // S8b — wine cards only: price, shelf, taste, favorite comparison.
  wine?: WineRekOut["wine"];
};

// S8b — one wine snap's shelf engine result, and what of it the client gets.
type WineSnap = {
  scene: ShelfRead["scene"];
  shelfSnap: boolean;
  shelf: ShelfBottle[];
  anchor: WineAnchorInfo;
  band: PriceBand | null;
  reks: WineRekOut[];
  favoriteHere: { name: string; price: number | null } | null;
  // S26b — the shelf's top card: the bottle the set anchored on and where
  // it stands in the shelf read, so the pick can be tuned. S27: by
  // "shelf-read" = the read's most popular bottle (with its reason),
  // "vision" = the vision read's main bottle (the read named none it
  // listed). visionName = the bottle the photo centers on. Null off a shelf.
  anchorPick: {
    name: string;
    shelfIndex: number | null;
    by: "shelf-read" | "vision";
    reason: string | null;
    visionName: string;
  } | null;
  // S27 — the anchor the set ran on (the vision read's, or the shelf's
  // most popular bottle). Server-side only: handlePost ships it.
  topAnchor: { name: string; description: string };
  // S26b — the reference the first set's lines measure against; autoRef =
  // the snapped bottle itself (a single-bottle snap).
  reference: WineReference | null;
  autoRef: boolean;
};

type WineResponse = Omit<WineSnap, "reks" | "anchor" | "topAnchor"> & { anchor: WineAnchorInfo | null };

async function wineSnap(args: {
  anchor: { name: string; description: string; category: string };
  shelfP: Promise<ShelfRead | null> | null;
  input: WineInput;
  clientId: string | null;
  typed: boolean;
}): Promise<WineSnap> {
  const read = args.shelfP ? await args.shelfP : null;
  const scene = read?.scene ?? (args.typed ? "single" : "other");
  const shelf = read?.bottles ?? [];
  // S26b — the starred go-to, by name (not the comparison reference).
  const favoriteHere = (() => {
    const goTo = args.input.goTo;
    const b = goTo ? matchShelf(goTo, shelf) : null;
    return goTo && b ? { name: goTo, price: b.price } : null;
  })();
  if (scene === "haul") {
    return {
      scene,
      shelfSnap: false,
      shelf,
      anchor: cleanAnchorInfo(null, args.anchor.name, shelf, null),
      band: null,
      reks: [],
      favoriteHere: null,
      anchorPick: null,
      reference: null,
      autoRef: false,
      topAnchor: { name: args.anchor.name, description: args.anchor.description },
    };
  }
  // A shelf: the read says so, or it found several different bottles.
  const shelfSnap = (scene === "shelf" && shelf.length >= 2) || shelf.length >= 4;
  // S27 — on a shelf the top card is the read's most popular bottle (Brad,
  // 2026-10-30): the best-known, most widely available one, not the one
  // the photo centers on. It becomes the anchor the set runs on, so the
  // five picks never repeat it and their lines stand beside it. The vision
  // read's description is of the other bottle: the swapped anchor carries
  // the shelf read's own sentence about the pick (S28), pairing-cut like
  // every wine anchor's, or none.
  const pickName = read?.anchorName ?? null;
  const swap =
    shelfSnap && !!pickName && !sameWine(pickName, args.anchor.name) && !healthLabelFromName(pickName);
  const anchor = swap
    ? { ...args.anchor, name: pickName!, description: stripPairingSentence(read?.anchorLine ?? "") }
    : args.anchor;
  // The read's anchor_price is the most popular bottle's tag: it prices
  // this anchor only when that is the bottle (or the read named none).
  const readPrice = !pickName || sameWine(pickName, anchor.name) ? read?.anchorPrice ?? null : null;
  const tag = matchShelf(anchor.name, shelf)?.price ?? readPrice;
  // S26b — a single-bottle snap compares to the snapped bottle itself
  // (Brad's S25 brief, item 4: the one automatic reference). Anything else
  // is neutral unless the person chose a reference.
  const autoRef = !shelfSnap && scene === "single" && !args.input.favorite;
  const input: WineInput = autoRef
    ? {
        ...args.input,
        favorite: { name: anchor.name, description: anchor.description, dry: null, body: null },
      }
    : args.input;
  let anchorPick: WineSnap["anchorPick"] = null;
  if (shelfSnap) {
    const i = shelf.findIndex((b) => sameWine(b.name, anchor.name));
    const byRead = !!pickName && sameWine(pickName, anchor.name);
    anchorPick = {
      name: anchor.name,
      shelfIndex: i >= 0 ? i : null,
      by: byRead ? "shelf-read" : "vision",
      reason: byRead ? read?.anchorReason ?? null : null,
      visionName: args.anchor.name,
    };
    console.info("[wine] shelf anchor", {
      ...anchorPick,
      bottles: shelf.length,
      tag: i >= 0 ? shelf[i].price : null,
      talker: i >= 0 ? shelf[i].talkerPoints : null,
      staffPick: i >= 0 ? shelf[i].staffPick : false,
    });
  }
  const set = await runWineSet({
    kind: "set",
    need: 5,
    anchor,
    anchorPrice: tag,
    anchorPriceSource: tag != null ? "tag" : null,
    shelf: shelf.length ? shelf : null,
    shelfSnap,
    input,
    chained: null,
    kept: [],
    clientId: args.clientId,
  });
  return {
    scene: shelfSnap ? "shelf" : scene,
    shelfSnap,
    shelf,
    anchor: set.anchorInfo,
    band: set.band,
    reks: set.reks,
    favoriteHere,
    anchorPick,
    reference: set.reference,
    autoRef,
    topAnchor: { name: anchor.name, description: anchor.description },
  };
}

// S13a — the dev-only provider override and diagnostics (src/lib/llm.ts);
// a pass-through on production.
export async function POST(req: Request) {
  return withLlmContext(req, async () => {
    const body = await req.json().catch(() => ({}));
    // S40 — a 5xx answer is counted as a server error shown to the person.
    const lane = (body?.wine && typeof body.wine === "object") || (body?.wineAsk && typeof body.wineAsk === "object") ? "wine" : "snap";
    if (body?.stream !== "ndjson") {
      try {
        const res = await handlePost(req, { body });
        if (res.status >= 500) await recordServer("error", lane);
        return res;
      } catch (err) {
        await recordServer("error", lane);
        throw err;
      }
    }
    const enc = new TextEncoder();
    const pipe = new TransformStream<Uint8Array, Uint8Array>();
    const w = pipe.writable.getWriter();
    const write = (o: unknown) => w.write(enc.encode(JSON.stringify(o) + "\n")).catch(() => {});
    void (async () => {
      let res: Response;
      try {
        res = await handlePost(req, {
          body,
          onShelf: (read) =>
            void write({
              type: "shelf",
              scene: read.scene,
              bottles: read.bottles.map((b) => ({ name: b.name, price: b.price })),
            }),
          onRek: (rek) => void write({ type: "rek", rek }),
          signal: req.signal,
        });
      } catch (err) {
        console.error("[reksnap] ndjson handler threw", err);
        res = Response.json({ error: "Server error" }, { status: 500 });
      }
      if (res.status >= 500) await recordServer("error", lane);
      const json = await res.json().catch(() => null);
      const diag = currentDiag();
      await write({ type: "final", status: res.status, body: json, ...(diag ? { diag } : {}) });
      await w.close().catch(() => {});
    })();
    return new Response(pipe.readable, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
    });
  });
}
