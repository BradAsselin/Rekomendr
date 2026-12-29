"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, ChevronRight, Plus, Star } from "lucide-react";

import {
  isHealthMedical,
  MEDIA_CATEGORIES,
  categoryGetsRecipe,
  healthAnchorShort,
} from "../lib/categoryGates";
import { recordSnapSignal, type SnapMode } from "../lib/reksnapSignals";
import { compensatedCommit } from "../lib/scrollCompensation";
import { getAnonymousClientId } from "../lib/userPrefs";
import { isAIServiceError, readServiceFailure } from "../lib/aiServiceError";
import { asToken, postJson, snapshotForShare, type MintOutcome } from "../lib/shareSnapshot";
import {
  TrailerVerb,
  WatchLine,
  WhereToWatchVerb,
  titleInfoUrl,
  type WatchInfoView,
} from "./MediaVerbs";
import RekCard from "./RekCard";
import ShareRow from "./ShareRow";
import RekSkeleton, { RekSkeletonCard } from "./RekSkeleton";
import RekTrail, { TrailRow } from "./RekTrail";
import QuietTip from "./QuietTip";
import WineFacts from "./WineFacts";
import WineTopCard, { firstSentence } from "./WineTopCard";
import WineCompareSheet from "./WineCompareSheet";
import { fromLabel } from "../lib/cardShare";
import { CompareHeader } from "./CompareSheet";
import { sendMeasure } from "../lib/measureClient";
import { useMltCompare, vsLeadFor, type MltSeed } from "./MltCompare";
import { refPayload, sameRef, wineColorOf, type WineRef } from "../lib/wineCompare";
import GoToStar from "./GoToStar";
import { BAR_CATEGORY, goToCategoryFor } from "../lib/goToCategory";
import { WatchedButton, WatchedToast, UndoToast, isReadCategory, type UndoToastLabel } from "./WatchedControl";
import { useWatchedMarks, watchedCategory, type WatchedItem, TOAST_MS } from "../lib/useWatchedMarks";
import PosterThumb from "./PosterThumb";
import { setPostersHidden, usePostersOn } from "../lib/posterPref";
import { markKey, useServerMarks } from "../lib/useServerMarks";
import { recordLike, undoSignal } from "../lib/userPrefs";
import { noteRecent } from "../lib/recent";
import { isGoTo, logGoToEvent, onGoTosChange } from "../lib/goTos";
import HaulConfirm from "./HaulConfirm";
import {
  PRICE_CHIPS,
  SINGLE_BOTTLE_TIP,
  bottleImageUrl,
  formatPrice,
  isWineCategory,
  sameWine,
  shortWineName,
  wineFactWords,
  whereToBuyUrl as wineWhereToBuyUrl,
  type PriceBand,
  type PriceChip,
  type ShelfBottle,
  type WineAnchorInfo,
  type WineFavorite,
  type WineReference,
  type WineRekInfo,
  type WineScene,
} from "../lib/wineShelf";
import type { WineAsk } from "../lib/wineAsk";
import {
  getWineFavorite,
  noteWineRejected,
  noteWineShown,
  onWineFavoriteChange,
  setWineFavorite,
  unnoteWineRejected,
  wineVisit,
} from "../lib/wineVisit";

export type SnapRek = {
  name: string;
  description: string;
  // The rek's OWN generation-labeled category. Optional: sets generated
  // before the field shipped have none — every consumer falls back to the
  // anchor's detected category.
  category?: string;
  rank: number;
  // S3.0 — TMDb-path media reks: the card's short is the chooser's
  // comparison line and `long` is TMDb's overview ("Show details").
  long?: string;
  year?: number | null;
  // S50 — a book's author, when the set named it.
  author?: string;
  // S6 — the server's attestation of THIS rek (name, category, short):
  // what lets its Share mint a card. Absent → no Share on that card.
  token?: AnchorToken;
  // S8b — wine cards: price, shelf, taste, favorite comparison.
  wine?: WineRekInfo;
};

// S2 — the server's HMAC attestation of the anchor (Ledger #19). Opaque to
// the client: it rides back on every text-only call about this anchor and
// is what lets /api/save mint exactly this text. Absent when the server
// has no MINT_SIGNING_SECRET — and then nothing mints and Share never shows.
export type AnchorToken = { sig: string; issued_at: number };

export type SnapResult = {
  detected_item: {
    name: string;
    description: string;
    category: string;
    // S3.0 — TMDb-resolved media anchors carry their year.
    year?: number | null;
    // S50 — a typed book's author, as the title check read it.
    author?: string | null;
  };
  detected_item_token?: AnchorToken;
  mode: SnapMode;
  results: Record<SnapMode, SnapRek[]>;
  // S1.5 — plain-voice honest-short, present only when the real-title
  // guard dropped every rek the model offered. The anchor still ships;
  // this stands where the five cards would have been.
  notice?: string;
  // S4b — client-only: the anchor arrived already saved (a shared card the
  // person tapped Save on). The Save mark starts lit.
  saved?: boolean;
  // S41 — a shared card opened in the app: the name it was sent under (or
  // null). The anchor is labeled "From [Name]".
  from?: string | null;
  // S36 — client-only: a set reopened from Recent carries the card facts
  // and posters it had, so nothing is asked again.
  facts?: Record<string, { facts: string[]; posterPath: string | null }>;
  // S3.0 — present when the anchor is a TMDb-resolved movie/show (snapped
  // or typed): its official trailer and US watch providers.
  media?: {
    kind: "movie" | "tv";
    id: number;
    trailerUrl: string | null;
    watch: WatchInfoView | null;
    // No US service lists it yet: the release window, plain text.
    availability?: string | null;
  };
  // S8b — a wine anchor: what the shelf read found, the anchor's price and
  // taste, the price band the reks were held to, and the favorite if it
  // stands on this shelf.
  wine?: {
    scene: WineScene;
    shelfSnap: boolean;
    shelf: ShelfBottle[];
    anchor: WineAnchorInfo | null;
    band: PriceBand | null;
    favoriteHere: { name: string; price: number | null } | null;
    // S26b — the shelf's top-card pick (logged for tuning), and the
    // reference the first set compares to (autoRef: the snapped bottle).
    // S27: by "shelf-read" = the read's most popular bottle, with its reason.
    anchorPick?: { name: string; shelfIndex: number | null; by: string; reason?: string | null; visionName?: string } | null;
    reference?: WineReference | null;
    autoRef?: boolean;
    // S49 — wine asked for in words that name no bottle: no anchor card, a
    // header with the words, and every re-run answers the same words.
    ask?: WineAsk;
  };
};

// Graduation upward: a marked card (thumbed-up or saved) LEAVES the five
// and joins the compact trail under the anchor — the frontier list holds
// only unmarked candidates, so its length IS the capacity count. Each
// trail entry remembers its origin mode so toggle-off can reinsert there.
type TrailEntry = { rek: SnapRek; mode: SnapMode };

// S2.4 — stands on a health anchor where the reks would be. Plain voice
// (machinery, not Reks Ray); Brad tests the wording.
const HEALTH_ANCHOR_LINE = "Rekomendr doesn't recommend health products.";

// Plain-language labels + order for the mode toggle row.
const MODE_TABS: { mode: SnapMode; label: string }[] = [
  { mode: "similar", label: "Similar" },
  { mode: "uses", label: "Use it for" },
  { mode: "alternatives", label: "Instead try" },
];

type Props = {
  loading: boolean;
  result: SnapResult | null;
  error?: string | null;
  limitReached?: boolean;
  onSnapAgain?: () => void;
  // Opens the recipe modal (state lives in the page). Only food "uses" cards
  // call this; passes the tapped dish + the detected item it came from.
  onOpenRecipe?: (recipe: { dish: string; detectedItem: string }) => void;
  // S3.0 — a TYPED media anchor shows first; its five reks follow from a
  // second request. While it runs the list shows the skeleton; when it
  // lands it fills Similar in place (no reset — a Save or Share tapped
  // on the anchor meanwhile stands).
  reksPending?: boolean;
  // S49 — `grows`: a set still being written; each new pick joins the list.
  lateReks?: { reks: SnapRek[]; notice?: string; grows?: boolean } | null;
  // S8c — a haul was saved (the page refreshes the Bought list).
  onHaulSaved?: () => void;
  // S13b — early paint: the bottles a shelf snap read, while the picks
  // are still being written. Names and tag prices only, no new words.
  shelfPreview?: { name: string; price: number | null }[] | null;
  // S26b — the bar's category: on Wine a snap's wait reads "Reading the
  // shelf…", and moving the bar off it clears the wine references.
  barCategory?: string;
  // S16 — a card's "Watched" mark or undo; the page keeps its session
  // list, which every re-run excludes.
  onWatchedChange?: (item: WatchedItem, watched: boolean) => void;
  // S31 — this set came from More like this: a Movies/TV title (named,
  // unchecked, over the five) or, for wine, the bottle itself (its
  // comparison starts off; checking it shows the lines and ring).
  mltSeed?: MltSeed | null;
  mltWine?: boolean;
  // S36 — a card's More like this landed its five (Recent keeps the set),
  // and the cards learned their facts and posters (Recent keeps those too).
  // S45 — `startedAt`: when it was tapped, so its wait is timed like any search's.
  onChainSet?: (chainedName: string, set: SnapResult, seed: MltSeed | null, startedAt: string) => void;
  onFacts?: (facts: Record<string, { facts: string[]; posterPath: string | null }>) => void;
  // S41 — one quiet line under the picks (the page decides when).
  after?: React.ReactNode;
};

// S18b — the D2 card is Movies/TV's (wine keeps its own).
// S43 — books too (Brad, 2026-11-22): a snapped book's cards match a typed
// book's — the Open Library cover and author instead of TMDb's facts.
// S50 — and wine (Brad, 2026-12-28: "Change the wine cards to match movies
// and TV"): ☆ · Save · ×, the swipes, one Undo. A bottle has no poster; its
// price is the line under the name and its taste bars stay under the text.
const isWineRaw = (raw: unknown) => typeof raw === "string" && isWineCategory(raw);
const isD2Category = (raw: unknown) => {
  const c = goToCategoryFor(raw);
  return c === "movies" || c === "tv" || c === "books" || isWineRaw(raw);
};
const isBookCategory = (raw: unknown) => goToCategoryFor(raw) === "books";
// The server's marks that may light a D2 card: a book anchor's cards read
// Books rows, a movie/show anchor's read Movies/TV rows — a saved book
// "Dune" never lights the film "Dune".
const MEDIA_MARKS = new Set(["Movies", "TV Shows"]);
const BOOK_MARKS = new Set(["Books"]);
const WINE_MARKS = new Set(["Wine"]);
const marksFor = (anchorCategory: unknown) =>
  isWineRaw(anchorCategory) ? WINE_MARKS : isBookCategory(anchorCategory) ? BOOK_MARKS : MEDIA_MARKS;
// The Saved page's name for a card's category (user_likes): what Save and
// Not for me write. S50 — wine too: a bottle saved on a wine card never
// reached the Saved list. Null for products, which have no list.
const likeCategory = (raw: string | null | undefined): string | null =>
  watchedCategory(raw ?? undefined) ?? (isWineRaw(raw) ? "Wine" : null);

// S32 — "+ More like this" on a Movies/TV/Books card under a snapped or
// typed title: the chained card becomes the More like this seed (S31's
// rule — standalone lines, "Compare to [Title]" unchecked). Null for
// every other chain (wine, consumables, products, uses-mode), which keep
// the snap voice as it was.
const chainSeedFor = (rek: SnapRek, anchorCategory: unknown, mode: SnapMode): MltSeed | null => {
  if (mode === "uses" || rek.wine) return null;
  const c = goToCategoryFor(rek.category || anchorCategory);
  if (!c) return null;
  return {
    category: BAR_CATEGORY[c],
    name: rek.name,
    year: rek.year ?? null,
    tmdbKind: c === "movies" ? "movie" : c === "tv" ? "tv" : null,
    tmdbId: null,
  };
};

// One failure voice, shared verbatim with the search lane's AI misses.
// Chain failures only; auto-dismissed on the next successful chain.
const CHAIN_FAILED_MSG =
  "Reks Ray couldn’t fetch fresh picks — give it another go.";

// Warm, non-punitive notice when the session snap limit is hit.
const LimitCard = () => (
  <div className="w-full max-w-xl">
    <div className="bg-white border border-blue-300 rounded-2xl p-4 shadow-sm text-center">
      <Camera size={20} className="inline-block text-[#2D5AB5] mb-1.5" />
      <p className="text-[15px] text-gray-800 leading-relaxed">
        You&apos;ve used your 5 free Reks this session — sign in to keep snapping.
      </p>
    </div>
  </div>
);

const RekSnapResults: React.FC<Props> = ({
  loading,
  result,
  error,
  limitReached,
  onSnapAgain,
  onOpenRecipe,
  reksPending,
  lateReks,
  onHaulSaved,
  shelfPreview,
  barCategory,
  onWatchedChange,
  mltSeed = null,
  mltWine = false,
  onChainSet,
  onFacts,
  after,
}) => {
  const mltWineRef = useRef(mltWine);
  mltWineRef.current = mltWine;
  const onChainSetRef = useRef(onChainSet);
  onChainSetRef.current = onChainSet;
  const onFactsRef = useRef(onFacts);
  onFactsRef.current = onFacts;
  // S31 — wine More like this: the bottle the set came from, offered
  // unchecked as "Compare to [Bottle]" (the server already wrote its lines).
  const [winePending, setWinePending] = useState<WineRef | null>(null);
  const winePendingRef = useRef<WineRef | null>(null);
  winePendingRef.current = winePending;
  // S32 — the card a chain pursued, when it is a Movies/TV/Books title.
  const [chainSeed, setChainSeed] = useState<MltSeed | null>(null);
  // Thumb marks and saves are independent per item name (a card can be
  // thumbed-up AND saved). Thumbs are one-active-within-thumbs and toggle on
  // repeat tap — same grammar as the search lane.
  const [thumbSignals, setThumbSignals] = useState<
    Record<string, "like" | "dislike">
  >({});
  const [savedNames, setSavedNames] = useState<Record<string, boolean>>({});

  // The decided trail (cross-mode): marked cards graduate up here in
  // compact form and stop occupying frontier slots. The anchor never
  // joins it — anchor marks stay in place, as before.
  const [trail, setTrail] = useState<TrailEntry[]>([]);

  // Local copy of the three lists so thumbs-down can dismiss + backfill.
  // Reset from the prop whenever a new snap result arrives.
  const [lists, setLists] = useState<Record<SnapMode, SnapRek[]> | null>(
    result?.results ?? null
  );
  // Names dismissed this snap — excluded from every backfill generation.
  const [dismissedNames, setDismissedNames] = useState<string[]>([]);
  // Card mid-exit-animation (keyed by name; names are unique per list).
  const [exiting, setExiting] = useState<string | null>(null);
  // Card mid-migration animation — marked, fading up out of the frontier.
  const [migrating, setMigrating] = useState<string | null>(null);
  // Card just reinserted from the trail (toggle-off) — drops in from above.
  const [entering, setEntering] = useState<string | null>(null);
  // In-flight backfills per mode; each shows one skeleton card in that list.
  const [pending, setPending] = useState<Record<SnapMode, number>>({
    similar: 0,
    uses: 0,
    alternatives: 0,
  });

  // Chain (steering) state: which mode's list is mid-regeneration — the
  // five-skeleton wait treatment renders only on that list — plus the one
  // inline failure notice (chain failures only).
  const [chainingMode, setChainingMode] = useState<SnapMode | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);
  // S3.0 — one open rek card at a time (the search lane's rule), the
  // anchor's where-to-watch list, and a late-arriving honest notice.
  const [openRek, setOpenRek] = useState<string | null>(null);
  const [watchOpen, setWatchOpen] = useState(false);
  const [lateNotice, setLateNotice] = useState<string | null>(null);
  // S49 — the list a growing set belongs to.
  const growEpochRef = useRef(0);

  // Anchor long tier — lazy-loaded on first "Show details" tap, then cached
  // for the life of the snap (re-toggles are local, no re-fetch).
  const [anchorLong, setAnchorLong] = useState<string | null>(null);
  const [anchorLoading, setAnchorLoading] = useState(false);
  const [anchorOpen, setAnchorOpen] = useState(false);
  // detail_expand is written once per snap, on the tap that triggers the
  // fetch — re-toggles are visual-only, same noise philosophy as thumbs.
  const [anchorExpandSignaled, setAnchorExpandSignaled] = useState(false);
  // S2 — the anchor-detail response's EXTENDED token (it also covers the
  // long). Only with it may a snapshot carry the long the user read.
  const [anchorLongToken, setAnchorLongToken] = useState<AnchorToken | null>(null);

  // S2 — the snapshot minted at the anchor's save-tap, and its Share.
  // mintRef holds the latest mint for THIS result so Share can await it
  // (a Share tapped a beat after Save must not mint twice).
  const mintRef = useRef<{
    forResult: SnapResult;
    promise: Promise<string | null>;
  } | null>(null);

  // Guards late backfill responses from a previous snap result.
  const resultRef = useRef(result);

  // State mirrors for deferred work — migration commits fire after the
  // exit animation and backfill responses after a fetch, so both must
  // read at FIRE time, not call time.
  const thumbSignalsRef = useRef(thumbSignals);
  const savedNamesRef = useRef(savedNames);
  const listsRef = useRef(lists);
  const pendingRef = useRef(pending);
  const dismissedNamesRef = useRef(dismissedNames);
  const trailRef = useRef(trail);
  useEffect(() => {
    thumbSignalsRef.current = thumbSignals;
  }, [thumbSignals]);
  useEffect(() => {
    savedNamesRef.current = savedNames;
  }, [savedNames]);
  useEffect(() => {
    listsRef.current = lists;
  }, [lists]);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);
  useEffect(() => {
    dismissedNamesRef.current = dismissedNames;
  }, [dismissedNames]);
  useEffect(() => {
    trailRef.current = trail;
  }, [trail]);

  // Rendered frontier card elements by name — the scroll-compensation
  // reference lookup at migration-commit time (see compensatedCommit).
  const cardEls = useRef(new Map<string, HTMLDivElement>());

  // Per-snap chain bookkeeping (never rendered — plain refs):
  // - chainBusyRef: SYNCHRONOUS re-entrancy guard, set at TAP. State-based
  //   guards lag a render, and the frontier chain commits 250ms after its
  //   tap — a second tap in that window must bounce.
  // - chainDepthRef: 1-based count of chain-taps this snap (re-rolls don't
  //   count — they aren't pursuit).
  // - pursuedNamesRef: items chained earlier — serialized as strong keeps.
  // - everShownRef: every name ever rendered in ANY list this snap — the
  //   spine of the chain exclusion union; it survives wipes/regenerations.
  // - listEpochRef: per-mode generation counters. A chain/re-roll bumps its
  //   mode's epoch so stale backfill responses can never insert into a
  //   regenerated list (races R2/R5); other modes' backfills stay live.
  const chainBusyRef = useRef(false);
  const chainDepthRef = useRef(0);
  const pursuedNamesRef = useRef<Set<string>>(new Set());
  const everShownRef = useRef<Set<string>>(new Set());
  const listEpochRef = useRef<Record<SnapMode, number>>({
    similar: 0,
    uses: 0,
    alternatives: 0,
  });

  // S8b — the wine shelf: the starred go-to (mirror; any card can change
  // it), the price chip in force, and the band the last set was held to.
  const [favorite, setFavorite] = useState<WineFavorite | null>(null);
  useEffect(() => {
    setFavorite(getWineFavorite());
    return onWineFavoriteChange(() => setFavorite(getWineFavorite()));
  }, []);
  // S12 — re-render when any go-to star moves (the starred anchor shows
  // its "+ More like this" collapsed).
  const [, setGoToTick] = useState(0);
  useEffect(() => onGoTosChange(() => setGoToTick((n) => n + 1)), []);
  const [priceChip, setPriceChip] = useState<PriceChip | null>(null);
  const priceChipRef = useRef<PriceChip | null>(null);
  const [wineBand, setWineBand] = useState<PriceBand | null>(null);
  // S8c — the haul confirm: open by itself on a cart/basket photo, or via
  // "I bought these" under a multi-bottle snap. Closed = the normal result.
  const [haulOpen, setHaulOpen] = useState(false);
  // S26b — wine's Compare to (Brad's S25 brief, items 4–7): the references
  // (≤3; the first is what "vs." lines and the orange ring measure
  // against), the five as they stood before the first one (× brings them
  // back), the sheet, and every taste position this result has seen.
  const [wineRefs, setWineRefs] = useState<WineRef[]>([]);
  const wineRefsRef = useRef<WineRef[]>([]);
  const preCompareRef = useRef<SnapRek[] | null>(null);
  const [wineSheetOpen, setWineSheetOpen] = useState(false);
  const tasteSeenRef = useRef(new Map<string, { dry: number | null; body: number | null }>());

  // Which intent list is on screen. Defaults to the model's inferred mode;
  // all three lists are already loaded, so switching is instant (no API call).
  const [activeMode, setActiveMode] = useState<SnapMode>(result?.mode ?? "similar");
  /* -----------------------------
   * S18b — THE D2 CARD IN THE SNAP LANE (Movies/TV anchors: a snapped
   * poster or screen, a typed title, a title opened from the Saved page).
   * Same card and grammar as the search lane (S17b): poster, ☆ · Save ·
   * ×, commitment + where, one Undo toast. The anchor is never dismissed
   * (☆ · Save only). Marks open right: what this client already saved or
   * watched (server-side) shows filled.
   * ----------------------------- */
  const d2 = !!result && isD2Category(result.detected_item.category) &&
    !isHealthMedical((result.detected_item.category ?? "").trim().toLowerCase());
  const postersOn = usePostersOn();
  const serverMarks = useServerMarks(d2);
  // Names this snap's person already acted on: a server read that was in
  // flight before their tap must not re-light (or re-clear) them.
  const touchedRef = useRef(new Set<string>());

  const [toast, setToast] = useState<{ label: UndoToastLabel; undo: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (label: UndoToastLabel, undo: () => void) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ label, undo });
    toastTimer.current = setTimeout(() => {
      toastTimer.current = null;
      setToast(null);
    }, TOAST_MS);
  };
  const dropToast = () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = null;
    setToast(null);
  };
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  // Commitment + where and the poster, by name (snap cards carry no TMDb
  // id; /api/facts matches them with the title check's own lookup).
  const [cardFacts, setCardFacts] = useState<Record<string, { facts: string[]; posterPath: string | null; coverUrl?: string | null }>>({});
  const factsAskedRef = useRef(new Set<string>());
  // The like-table writes in flight, by "action|name": an Undo waits for
  // its write before deleting (the search lane's rule).
  const writesRef = useRef(new Map<string, Promise<void>>());
  // The newest render's D2 save, for a toast's Undo (which outlives the
  // render that made it).
  const d2SaveRef = useRef<(name: string, category?: string, year?: number | null) => void>(() => {});

  // S16 — "Watched" on the anchor and every Movies/TV/Books rek card.
  // S18b — on a D2 anchor the lane's one toast speaks for Watched too.
  // S18c — a title watched here (this snap, or any earlier visit: the
  // server's list) never comes back on a backfill or chain.
  const watchedNamesRef = useRef(new Set<string>());
  const serverWatchedRef = useRef<string[]>([]);
  const watched = useWatchedMarks(
    (item, on) => {
      if (on) watchedNamesRef.current.add(item.title);
      else watchedNamesRef.current.delete(item.title);
      onWatchedChange?.(item, on);
    },
    { silent: d2 }
  );

  // A new snap result resets the view to its inferred mode and clears all
  // per-snap state (highlights, dismissals, local lists, pending backfills).
  useEffect(() => {
    resultRef.current = result;
    if (result) {
      // Health wall (charter §2.2): a health anchor has no rek list at
      // all (S2.4; S2.1 removed the tabs). The server already withholds
      // every list; this twin holds even against an older server.
      const health = isHealthMedical(
        (result.detected_item.category ?? "").trim().toLowerCase()
      );
      // S9 — a wine anchor has no tabs, so it always shows Similar
      // (the model may infer uses/alternatives for a bottle).
      setActiveMode(
        health || isWineCategory(result.detected_item.category) ? "similar" : result.mode
      );
      setThumbSignals({});
      setSavedNames(result.saved ? { [result.detected_item.name]: true } : {});
      setTrail([]);
      setLists(
        health
          ? { similar: [], uses: [], alternatives: [] }
          : result.results
      );
      setDismissedNames([]);
      setExiting(null);
      setMigrating(null);
      setEntering(null);
      setPending({ similar: 0, uses: 0, alternatives: 0 });
      setChainingMode(null);
      setChainError(null);
      chainBusyRef.current = false;
      chainDepthRef.current = 0;
      pursuedNamesRef.current = new Set();
      everShownRef.current = new Set(
        [
          ...result.results.similar,
          ...result.results.uses,
          ...result.results.alternatives,
        ].map((r) => r.name)
      );
      // Belt on top of the resultRef staleness guard: nothing from the old
      // snap's generations may land in the new one's lists.
      listEpochRef.current = {
        similar: listEpochRef.current.similar + 1,
        uses: listEpochRef.current.uses + 1,
        alternatives: listEpochRef.current.alternatives + 1,
      };
      setAnchorLong(null);
      setAnchorLoading(false);
      setAnchorOpen(false);
      setAnchorExpandSignaled(false);
      setAnchorLongToken(null);
      mintRef.current = null;
      setOpenRek(null);
      setWatchOpen(false);
      setLateNotice(null);
      // S49 — a price in the words ("under $20") lights its chip.
      priceChipRef.current = result.wine?.ask ? result.wine.band?.chip ?? null : null;
      setPriceChip(priceChipRef.current);
      growEpochRef.current = listEpochRef.current.similar;
      setHaulOpen(result.wine?.scene === "haul");
      // S18b — a new anchor: its own facts, marks and toast.
      // S36 — a set reopened from Recent brings the facts it had.
      // Every card in it counts as asked: reopening sends nothing.
      setCardFacts(result.facts ?? {});
      factsAskedRef.current = new Set(
        result.facts
          ? [
              ...Object.keys(result.facts),
              markKey(result.detected_item.name),
              ...[...result.results.similar, ...result.results.uses, ...result.results.alternatives].map((r) => markKey(r.name)),
            ]
          : []
      );
      touchedRef.current = new Set();
      watchedNamesRef.current = new Set();
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = null;
      setToast(null);
      setWineBand(result.wine?.band ?? null);
      // S26b — a new snap starts neutral, except a single-bottle snap,
      // which compares to the snapped bottle (the server wrote the lines).
      const autoRef: WineRef[] =
        result.wine?.autoRef && result.wine.scene !== "haul"
          ? [
              {
                name: result.detected_item.name,
                price: result.wine.anchor?.price ?? null,
                priceSource: result.wine.anchor?.priceSource ?? null,
                dry: result.wine.reference?.dry ?? result.wine.anchor?.dry ?? null,
                body: result.wine.reference?.body ?? result.wine.anchor?.body ?? null,
                from: "anchor",
              },
            ]
          : [];
      // S31 — a More like this wine set starts off: the bottle waits,
      // unchecked, in the Compare to row. S37 (charter §2.14) — a typed or
      // snapped single bottle starts on, as "Compare to [Bottle] ☑": the
      // row always names the bottle, so unchecking and checking again
      // only hide and show the lines and ring the server already wrote.
      const startOff = mltWineRef.current && autoRef.length > 0;
      setWinePending(autoRef[0] ?? null);
      setChainSeed(null);
      wineRefsRef.current = startOff ? [] : autoRef;
      setWineRefs(startOff ? [] : autoRef);
      preCompareRef.current = null;
      setWineSheetOpen(false);
      tasteSeenRef.current = new Map();
      // S8b — the visit remembers every wine it showed (no repeats).
      if (!health && isWineCategory(result.detected_item.category)) {
        // S49 — never the words of an ask: "Meursault" as a shown wine
        // would rule out every Meursault for the visit.
        noteWineShown(
          [...(result.wine?.ask ? [] : [result.detected_item.name]), ...result.results.similar.map((r) => r.name)],
          result.detected_item.name
        );
      }
    }
  }, [result]);

  // S3.0 — the typed anchor's reks land into Similar in place. Only into
  // an empty list: if the user already re-rolled the anchor, theirs wins.
  useEffect(() => {
    if (!lateReks || !resultRef.current) return;
    // S49 — a wine ask's picks join one by one, and only while the list is
    // still theirs (a price chip or More like this starts another list).
    if (lateReks.grows) {
      if (growEpochRef.current !== listEpochRef.current.similar) return;
      const fresh = lateReks.reks.filter((r) => !everShownRef.current.has(r.name));
      if (fresh.length) {
        fresh.forEach((r) => everShownRef.current.add(r.name));
        noteWineShown(fresh.map((r) => r.name), resultRef.current.detected_item.name);
        setLists((prev) =>
          prev ? { ...prev, similar: [...prev.similar, ...fresh].slice(0, 5).map((r, i) => ({ ...r, rank: i + 1 })) } : prev
        );
      }
      setLateNotice(lateReks.reks.length === 0 ? lateReks.notice ?? null : null);
      return;
    }
    const current = listsRef.current;
    if (current && current.similar.length > 0) return;
    setLists((prev) => (prev ? { ...prev, similar: lateReks.reks } : prev));
    lateReks.reks.forEach((r) => everShownRef.current.add(r.name));
    setLateNotice(lateReks.reks.length === 0 ? lateReks.notice ?? null : null);
  }, [lateReks]);

  // S18b — commitment + where and the poster for every D2 card on screen,
  // asked once per name per anchor; a late answer for an old anchor drops.
  useEffect(() => {
    if (!d2 || !result) return;
    const forResult = result;
    const anchorCat = forResult.detected_item.category;
    if (isWineRaw(anchorCat)) return; // a bottle has neither
    const kindOf = (c?: string) => (goToCategoryFor(c ?? anchorCat) === "tv" ? "tv" : "movie");
    const ask: Record<string, unknown>[] = [];
    // S43 — books ask Open Library (/api/covers: the title only goes out).
    const bookAsk: { title: string; author: string | null; year: number | null }[] = [];
    const add = (name: string, body: Record<string, unknown>, category?: string) => {
      const k = markKey(name);
      if (factsAskedRef.current.has(k)) return;
      factsAskedRef.current.add(k);
      if (isBookCategory(category ?? anchorCat)) {
        bookAsk.push({
          title: name,
          author: typeof body.author === "string" && body.author ? body.author : null,
          year: typeof body.year === "number" ? body.year : null,
        });
        return;
      }
      ask.push(body);
    };
    const anchorName = forResult.detected_item.name;
    add(
      anchorName,
      forResult.media
        ? { kind: forResult.media.kind, id: forResult.media.id }
        : {
            kind: kindOf(),
            title: anchorName,
            year: forResult.detected_item.year ?? undefined,
            author: forResult.detected_item.author ?? undefined,
          },
      forResult.media ? "Movies" : anchorCat
    );
    const shown = [
      ...(lists?.similar ?? []),
      ...(lists?.uses ?? []),
      ...(lists?.alternatives ?? []),
      ...trail.map((e) => e.rek),
    ];
    for (const r of shown) {
      if (!isD2Category(r.category ?? anchorCat)) continue;
      add(r.name, { kind: kindOf(r.category), title: r.name, year: r.year ?? undefined, author: r.author }, r.category ?? anchorCat);
    }
    // S50 — one ask per book: each cover lands when it's found, instead of
    // all of them waiting for the slowest. S52 — a third of a second apart:
    // six at once is more than Open Library asks an app to send.
    for (let i = 0; i < bookAsk.length; i++) {
      const book = bookAsk[i];
      void new Promise((r) => setTimeout(r, i * 333))
        .then(() =>
          fetch("/api/covers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: [book] }),
          })
        )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (resultRef.current !== forResult) return;
          const next: Record<string, { facts: string[]; posterPath: string | null; coverUrl: string | null }> = {};
          for (const c of Array.isArray(data?.covers) ? data.covers : []) {
            if (typeof c?.title !== "string") continue;
            next[markKey(c.title)] = {
              facts: typeof c.author === "string" && c.author ? [c.author] : [],
              posterPath: null,
              coverUrl: typeof c.coverUrl === "string" ? c.coverUrl : null,
            };
          }
          if (Object.keys(next).length > 0) setCardFacts((p) => ({ ...p, ...next }));
        })
        .catch(() => console.warn("[covers] request failed — cards keep the placeholder"));
    }
    for (let i = 0; i < ask.length; i += 12) {
      void fetch("/api/facts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: ask.slice(i, i + 12) }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (resultRef.current !== forResult) return;
          const next: Record<string, { facts: string[]; posterPath: string | null }> = {};
          for (const f of Array.isArray(data?.facts) ? data.facts : []) {
            const key =
              typeof f?.title === "string"
                ? markKey(f.title)
                : forResult.media && f?.id === forResult.media.id
                ? markKey(anchorName)
                : null;
            if (key) next[key] = { facts: Array.isArray(f.facts) ? f.facts : [], posterPath: f.posterPath ?? null };
          }
          if (Object.keys(next).length > 0) {
            setCardFacts((p) => ({ ...p, ...next }));
            onFactsRef.current?.(next);
          }
        })
        .catch(() => console.warn("[facts] request failed — cards keep no line"));
    }
  }, [d2, result, lists, trail]);

  // S18b — open with the right marks: a title this client already saved
  // or watched (Movies/TV rows, server-side) shows filled. Never over a
  // tap made this snap.
  const seedWatched = watched.seed;
  // Newest first (the Saved page's order); the prompt list stays bounded.
  serverWatchedRef.current = d2
    ? serverMarks.watched
        .filter((x) => marksFor(result?.detected_item.category).has(x.category))
        .slice(0, 60)
        .map((x) => x.title)
    : [];
  const watchedExclude = (): string[] => [...Array.from(watchedNamesRef.current), ...serverWatchedRef.current];
  useEffect(() => {
    if (!d2 || !result || !serverMarks.ready) return;
    const media = (l: { category: string; title: string }[]) =>
      new Set(l.filter((x) => marksFor(result.detected_item.category).has(x.category)).map((x) => markKey(x.title)));
    const savedKeys = media(serverMarks.saved);
    const watchedKeys = media(serverMarks.watched);
    const names = [
      result.detected_item.name,
      ...(lists?.similar ?? []).map((r) => r.name),
      ...(lists?.uses ?? []).map((r) => r.name),
      ...(lists?.alternatives ?? []).map((r) => r.name),
      ...trail.map((e) => e.rek.name),
    ].filter((n) => !touchedRef.current.has(markKey(n)));
    const toSave = names.filter((n) => savedKeys.has(markKey(n)));
    if (toSave.length > 0) {
      setSavedNames((p) => {
        let next = p;
        for (const n of toSave) {
          if (next[n]) continue;
          if (next === p) next = { ...p };
          next[n] = true;
        }
        return next;
      });
    }
    seedWatched(names.filter((n) => watchedKeys.has(markKey(n))));
  }, [d2, result, lists, trail, serverMarks, seedWatched]);

  // S8b — is this list the wine shelf engine's? (Similar under a wine
  // anchor; Use it for / Instead try keep the vision prompt's paths.)
  const wineList = (forResult: SnapResult | null, mode: SnapMode) =>
    !!forResult &&
    mode === "similar" &&
    isWineCategory(forResult.detected_item.category) &&
    !isHealthMedical((forResult.detected_item.category ?? "").trim().toLowerCase());

  // The shared body of every wine re-run: the anchor (attested), the shelf
  // as read, the anchor's settled price, the chip, and the visit's memory.
  const winePayload = (forResult: SnapResult, extra: Record<string, unknown>) => {
    const visit = wineVisit();
    const ask = forResult.wine?.ask;
    return {
      ...(ask
        ? { ask }
        : {
            detectedItem: forResult.detected_item,
            token: forResult.detected_item_token,
            shelf: forResult.wine?.shelf ?? [],
            shelfSnap: !!forResult.wine?.shelfSnap,
            anchorPrice: forResult.wine?.anchor?.price ?? null,
            anchorPriceSource: forResult.wine?.anchor?.priceSource ?? null,
          }),
      clientId: getAnonymousClientId(),
      chip: priceChipRef.current,
      seen: Array.from(new Set([...visit.seen, ...buildExcludeNames()])),
      rejected: Array.from(new Set([...visit.rejected, ...dismissedNamesRef.current])),
      // S26b — the comparison reference (the first Compare to pick, or the
      // snapped bottle on a single-bottle snap; none by default) and the
      // starred go-to by name only.
      // S37 — unchecked, the snapped bottle still rides: its lines are
      // written but hidden, so checking it again needs no call.
      favorite: refPayload(wineRefsRef.current[0] ?? winePendingRef.current, forResult.detected_item.description),
      goTo: getWineFavorite()?.name ?? null,
      ...extra,
    };
  };

  // S49 — which of the server's two wine branches answers this result.
  const wineBranch = (forResult: SnapResult) => (forResult.wine?.ask ? "wineAsk" : "wine");

  const switchMode = (mode: SnapMode) => {
    if (!result || mode === activeMode) return;
    setActiveMode(mode);
    // Log the flip as its own signal, tagged with the mode switched TO.
    recordSnapSignal({
      itemName: result.detected_item.name,
      itemCategory: result.detected_item.category,
      action: "context_flip",
      flipToMode: mode,
    });
  };

  // Graduation upward: a marked frontier card animates out of the five in
  // place (transform/opacity only — layout-inert), then ONE compensated
  // commit moves it to the trail, renumbers the frontier, and backfills
  // the freed slot. Layout never changes outside that commit, so the
  // page can't lurch (see compensatedCommit). No-ops for the anchor and
  // for already-graduated trail cards — neither is in the frontier list.
  const migrateToTrail = (itemName: string) => {
    const current = listsRef.current;
    if (!current) return;
    const mode = activeMode;
    const rek = current[mode].find((r) => r.name === itemName);
    if (!rek) return;
    setMigrating(itemName);
    setTimeout(() => commitMigration(rek, mode), 250);
  };

  const commitMigration = (rek: SnapRek, mode: SnapMode) => {
    const forResult = resultRef.current;
    const current = listsRef.current;
    setMigrating((cur) => (cur === rek.name ? null : cur));
    if (!forResult || !current) return;
    const list = current[mode];
    const idx = list.findIndex((r) => r.name === rek.name);
    if (idx === -1) return; // dismissed mid-animation
    // Mark toggled off mid-animation: only still-marked cards graduate
    // (the cleared migrating state fades the card back in where it is).
    if (
      thumbSignalsRef.current[rek.name] !== "like" &&
      !savedNamesRef.current[rek.name]
    ) {
      return;
    }

    // Scroll reference: the neighbor the user reads next (below, else
    // above). When the origin list isn't on screen (mode flipped mid-
    // animation), any rendered card works — the whole visible frontier
    // sits below the trail and shifts identically.
    const refName = list[idx + 1]?.name ?? list[idx - 1]?.name ?? null;
    let refEl = refName ? cardEls.current.get(refName) ?? null : null;
    if (!refEl) {
      for (const [name, el] of Array.from(cardEls.current.entries())) {
        if (name !== rek.name) {
          refEl = el;
          break;
        }
      }
    }

    // Trail names must be excluded explicitly now — graduated cards are
    // no longer in the list that used to carry them into exclusions.
    const excludeNames = [
      forResult.detected_item.name,
      ...list.map((r) => r.name).filter((n) => n !== rek.name),
      ...trailRef.current.map((e) => e.rek.name),
      rek.name,
    ];
    const needBackfill = list.length - 1 + pendingRef.current[mode] < 5;

    compensatedCommit(refEl, () => {
      setLists((prev) => {
        if (!prev) return prev;
        const remaining = prev[mode]
          .filter((r) => r.name !== rek.name)
          .map((r, i) => ({ ...r, rank: i + 1 }));
        return { ...prev, [mode]: remaining };
      });
      setTrail((prev) =>
        prev.some((e) => e.rek.name === rek.name)
          ? prev
          : [...prev, { rek, mode }]
      );
      if (needBackfill) {
        void backfillSlot(mode, excludeNames, dismissedNamesRef.current);
      }
    });
  };

  // Toggle-off return: the card leaves the trail and re-enters the
  // frontier AT THE TOP — just across the boundary from where it sat.
  // The frontier may briefly hold six; that's the existing carried-sixth
  // policy (no dismissal, no backfill — the next dismissal's response
  // guard declines instead). The visible frontier is held pixel-stable;
  // the returning card takes the space the trail row gives up.
  const returnToFrontier = (itemName: string) => {
    const entry = trailRef.current.find((e) => e.rek.name === itemName);
    if (!entry) return;

    const firstName = listsRef.current?.[activeMode][0]?.name ?? null;
    const refEl =
      firstName && firstName !== itemName
        ? cardEls.current.get(firstName) ?? null
        : null;

    compensatedCommit(refEl, () => {
      setTrail((prev) => prev.filter((e) => e.rek.name !== itemName));
      setLists((prev) => {
        if (!prev) return prev;
        const list = prev[entry.mode];
        if (list.some((r) => r.name === itemName)) return prev;
        const next = [entry.rek, ...list].map((r, i) => ({
          ...r,
          rank: i + 1,
        }));
        return { ...prev, [entry.mode]: next };
      });
      setEntering(itemName);
    });
    // Release the entrance state a tick later so the drop-in plays.
    setTimeout(() => setEntering((cur) => (cur === itemName ? null : cur)), 30);
  };

  // Thumbs-down keeps its meaning on a trail card: record + dismiss —
  // the same grammar as thumbing down a liked frontier card. It vacates
  // no frontier slot, so there is nothing to backfill.
  // S50 — a verdict's snap signal, kept while it's in flight: Undo deletes
  // it, and a delete that overtakes the write would leave it standing.
  const keepSnapWrite = (itemName: string, itemCategory: string, action: "dislike" | "save") => {
    writesRef.current.set(`snap-${action}|${itemName}`, recordSnapSignal({ itemName, itemCategory, action }).catch(() => {}));
  };

  const handleDislikeFromTrail = (itemName: string, category?: string) => {
    if (!result) return;
    if (isWineCategory(category || result.detected_item.category)) noteWineRejected(itemName);
    keepSnapWrite(itemName, category || result.detected_item.category, "dislike");
    setThumbSignals((prev) => {
      const next = { ...prev };
      delete next[itemName];
      return next;
    });
    setSavedNames((prev) => {
      const next = { ...prev };
      delete next[itemName];
      return next;
    });
    setDismissedNames((p) => [...p, itemName]);
    const firstName = listsRef.current?.[activeMode][0]?.name ?? null;
    const refEl = firstName ? cardEls.current.get(firstName) ?? null : null;
    compensatedCommit(refEl, () => {
      setTrail((prev) => prev.filter((e) => e.rek.name !== itemName));
    });
  };

  // Thumbs mark and graduate: liking a frontier card migrates it up to
  // the trail (and backfills its slot). Second tap on the active thumb
  // un-marks — visual-only (no signal write), same as the search lane;
  // re-recording the same signal on repeat taps was data noise. When no
  // Save is still holding it, un-marking returns the card from the trail
  // to the top of the frontier (trail membership = marked, always).
  // `category` is the tapped card's own label (rek cards pass it, the
  // anchor's call sites don't — the fallback IS the anchor's category).
  const toggleThumb = (
    itemName: string,
    action: "like" | "dislike",
    category?: string
  ) => {
    if (!result) return;
    if (thumbSignals[itemName] === action) {
      setThumbSignals((prev) => {
        const next = { ...prev };
        delete next[itemName];
        return next;
      });
      // No-op for the anchor — it was never in the trail.
      if (action === "like" && !savedNames[itemName]) {
        returnToFrontier(itemName);
      }
      return;
    }
    setThumbSignals((prev) => ({ ...prev, [itemName]: action }));
    recordSnapSignal({
      itemName,
      itemCategory: category || result.detected_item.category,
      action,
    });
    if (action === "like") migrateToTrail(itemName);
  };

  // Save marks and graduates, same as a thumb-up. Second tap un-marks —
  // visual-only (no signal write); the original save signal stands and
  // the schema is untouched. When no like is still holding it, un-saving
  // returns the card from the trail to the top of the frontier.
  const handleSave = (itemName: string, category?: string) => {
    if (!result) return;
    if (savedNames[itemName]) {
      setSavedNames((prev) => {
        const next = { ...prev };
        delete next[itemName];
        return next;
      });
      if (thumbSignals[itemName] !== "like") returnToFrontier(itemName);
      return;
    }
    setSavedNames((prev) => ({ ...prev, [itemName]: true }));
    keepSnapWrite(itemName, category || result.detected_item.category, "save");
    // S2 mint (#18): the ANCHOR's save also mints a private snapshot. Rek
    // cards never mint. Fire-and-forget: a mint failure never blocks or
    // unmarks the save, and the signal write above is untouched.
    // Never for a health anchor: /api/save refuses it (403) anyway; this
    // twin just doesn't send the doomed request.
    if (
      itemName === result.detected_item.name &&
      !isHealthMedical(
        (result.detected_item.category ?? "").trim().toLowerCase()
      )
    ) {
      mintRef.current = {
        forResult: result,
        promise: mintAnchorSnapshot(result),
      };
      void mintRef.current.promise;
    }
    migrateToTrail(itemName);
  };

  // POST /api/save with exactly what the server attested. The long rides
  // ONLY with the extended token that covers it; otherwise the snapshot
  // mints short-only (the lazy completion fills it on share). Resolves to
  // the snapshot id, or null on any refusal — every refusal is also named
  // in the server log.
  const mintAnchorSnapshot = async (
    forResult: SnapResult,
    // Passed when the long tier has JUST arrived and state hasn't caught up.
    fresh?: { long: string; token: AnchorToken }
  ): Promise<string | null> => {
    const baseToken = forResult.detected_item_token;
    if (!baseToken) return null; // feature off on the server — nothing to mint
    const long = fresh?.long ?? anchorLong;
    const longToken = fresh?.token ?? anchorLongToken;
    const withLong = !!(long && longToken);
    try {
      const res = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: getAnonymousClientId(),
          payload: {
            name: forResult.detected_item.name,
            category: forResult.detected_item.category,
            short: forResult.detected_item.description,
            long: withLong ? long : null,
            mode: activeMode,
          },
          token: withLong ? longToken : baseToken,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || typeof data?.id !== "string") {
        console.warn("[snapshot] mint did not land", {
          status: res.status,
          reason: data?.reason ?? null,
        });
        return null;
      }
      return data.id;
    } catch (err) {
      console.warn("[snapshot] mint request failed", err);
      return null;
    }
  };

  // S6 — Share never depends on Save (src/lib/shareSnapshot.ts). The
  // anchor's snapshot: the Save tap's mint if it landed, else its own.
  // The URL, flip, name and sheet live in ShareRow, shared with the reks.
  const anchorSnapshot = async (): Promise<MintOutcome> => {
    const forResult = resultRef.current;
    const token = forResult?.detected_item_token;
    if (!forResult || !token) return { id: null, reason: "no_token" };
    const minted = await snapshotForShare({
      item: {
        name: forResult.detected_item.name,
        category: forResult.detected_item.category,
        short: forResult.detected_item.description,
        token,
        long: anchorLong,
        longToken: anchorLongToken,
        mode: activeMode,
      },
      clientId: getAnonymousClientId(),
      post: postJson,
      pending:
        mintRef.current && mintRef.current.forResult === forResult
          ? mintRef.current.promise
          : null,
    });
    // Later taps (and a later Save) reuse this row, not a failed mint.
    if (minted.id && resultRef.current === forResult) {
      mintRef.current = { forResult, promise: Promise.resolve(minted.id) };
    }
    return minted;
  };

  // One-tap (S2.2): sharing the anchor is keeping it, so the Save mark
  // lights up with it — never a toggle-off of an existing save.
  const markAnchorSaved = () => {
    const forResult = resultRef.current;
    if (forResult && !savedNames[forResult.detected_item.name]) {
      // S18b — on a D2 anchor the save is a real one (the Saved page).
      if (d2) d2Save(forResult.detected_item.name, undefined, forResult.detected_item.year);
      else handleSave(forResult.detected_item.name);
    }
  };

  // S6 — a rek card's snapshot: minted from the rek's own attestation,
  // short-only. Sharing a rek doesn't save it (the card would graduate to
  // the trail mid-share); Save stays its own verdict.
  const rekSnapshot = (rek: SnapRek, mode: SnapMode) => (): Promise<MintOutcome> =>
    rek.token && rek.category
      ? snapshotForShare({
          item: {
            name: rek.name,
            category: rek.category,
            short: rek.description,
            token: rek.token,
            mode,
          },
          clientId: getAnonymousClientId(),
          post: postJson,
        })
      : Promise.resolve({ id: null, reason: "no_token" });

  // Thumbs-down on a ranked rek: record, dismiss with the exit animation,
  // then backfill the slot with a fresh single-card generation (text-only
  // /api/reksnap backfill branch — the vision prompt is never re-run).
  const handleDislikeRek = (rek: SnapRek) => {
    if (!result || !lists) return;

    if (isWineCategory(rek.category || result.detected_item.category)) noteWineRejected(rek.name);
    keepSnapWrite(rek.name, rek.category || result.detected_item.category, "dislike");
    // Drop any contender mark so the item isn't marked liked AND dismissed.
    setThumbSignals((prev) => {
      const next = { ...prev };
      delete next[rek.name];
      return next;
    });
    setDismissedNames((p) => [...p, rek.name]);
    setExiting(rek.name);

    // Snapshot before removal. Two framings for the generator: what's still
    // on screen is a plain "do not repeat" list; everything thumbs-downed
    // this snap (including this card) is REJECTED — avoided AND steered away
    // from in the replacement.
    const mode = activeMode;
    // R5: captured at TAP — if a chain commits during the exit animation,
    // this dismissal's backfill belongs to the dead generation.
    const epochAtTap = listEpochRef.current[mode];
    const excludeNames = [
      result.detected_item.name,
      ...lists[mode].map((r) => r.name).filter((n) => n !== rek.name),
      // Graduated keeps left the list but must stay excluded.
      ...trail.map((e) => e.rek.name),
    ];
    const rejectedNames = [...dismissedNames, rek.name];

    setTimeout(() => {
      setLists((prev) => {
        if (!prev) return prev;
        const remaining = prev[mode]
          .filter((r) => r.name !== rek.name)
          .map((r, i) => ({ ...r, rank: i + 1 }));
        return { ...prev, [mode]: remaining };
      });
      setExiting(null);
      void backfillSlot(mode, excludeNames, rejectedNames, epochAtTap);
    }, 250);
  };

  const backfillSlot = async (
    mode: SnapMode,
    excludeNames: string[],
    rejectedNames: string[],
    // R5: a dismissal's 250ms exit animation is a window a chain-wipe can
    // commit inside — the dismissal captures its epoch at TAP and passes it
    // here. Callers that run at commit time (migration) omit it and the
    // entry capture below is equivalent.
    epochAtStart?: number
  ) => {
    const forResult = resultRef.current;
    if (!forResult) return;

    // R2/R5 epoch guard: a chain/re-roll bumped this mode's generation —
    // this backfill belongs to a list that no longer exists.
    const epoch = epochAtStart ?? listEpochRef.current[mode];
    if (epoch !== listEpochRef.current[mode]) return;

    setPending((p) => ({ ...p, [mode]: p[mode] + 1 }));
    try {
      const res = await fetch("/api/reksnap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          // S8b — a wine Similar slot is refilled by the shelf engine:
          // the remaining shelf first, in the price band, never a repeat.
          wineList(forResult, mode)
            ? {
                [wineBranch(forResult)]: winePayload(forResult, {
                  kind: "backfill",
                  seen: Array.from(
                    new Set([...wineVisit().seen, ...buildExcludeNames(), ...excludeNames])
                  ),
                  rejected: Array.from(new Set([...wineVisit().rejected, ...rejectedNames])),
                }),
              }
            : {
                backfill: {
                  detectedItem: forResult.detected_item,
                  mode,
                  excludeNames: Array.from(new Set([...excludeNames, ...watchedExclude()])),
                  rejectedNames,
                  // Keys the server's cross-session dislike shading (fail-soft).
                  clientId: getAnonymousClientId(),
                  // S2 — the anchor's attestation; verified server-side first.
                  token: forResult.detected_item_token,
                },
              }
        ),
      });
      // A named service failure throws with its reason so the log line
      // below names it; the slot still just stays empty (list runs short).
      if (!res.ok)
        throw (await readServiceFailure(res)) ?? new Error(`backfill ${res.status}`);
      const data = await res.json();
      const rek = data?.rek;
      if (!rek || typeof rek.name !== "string" || !rek.name.trim()) return;
      // A new snap arrived while this was in flight — the response belongs to
      // the old result; drop it.
      if (resultRef.current !== forResult) return;
      // The list this backfill was replacing into was chain-regenerated.
      if (epoch !== listEpochRef.current[mode]) return;

      // Every generated name joins the exclusion spine, even if the insert
      // below declines (capacity/dupe) — the model produced it, never re-ask.
      everShownRef.current.add(rek.name);
      if (rek.wine) noteWineShown([rek.name], forResult.detected_item.name);

      setLists((prev) => {
        if (!prev) return prev;
        const list = prev[mode];
        // Marked cards live in the trail now, so the frontier list itself
        // is the unmarked count. A carried sixth (toggle-off return)
        // parks the list at capacity and this guard declines.
        if (list.length >= 5) {
          return prev;
        }
        const key = rek.name.trim().toLowerCase();
        if (list.some((r) => r.name.trim().toLowerCase() === key)) return prev;
        return {
          ...prev,
          [mode]: [
            ...list,
            {
              name: rek.name,
              description:
                typeof rek.description === "string" ? rek.description : "",
              category:
                typeof rek.category === "string" && rek.category
                  ? rek.category
                  : undefined,
              author: typeof rek.author === "string" && rek.author ? rek.author : undefined,
              token: asToken(rek.token),
              wine: rek.wine ?? undefined,
              rank: list.length + 1,
            },
          ],
        };
      });
    } catch (err) {
      // Failed backfill: the slot just stays empty (list runs one short).
      console.error("RekSnap backfill failed:", err);
    } finally {
      // Epoch-stale decrements are skipped: the chain commit that killed
      // this generation already zeroed the mode's pending count, and a late
      // decrement here would eat a NEW generation's skeleton.
      if (
        resultRef.current === forResult &&
        epoch === listEpochRef.current[mode]
      ) {
        setPending((p) => ({ ...p, [mode]: Math.max(0, p[mode] - 1) }));
      }
    }
  };

  // ------------------------------------------------------------------
  // CHAIN — Slice Two steering. "+ More like this" on a rek card migrates
  // it to the trail (a chain is a super-charged like — local mark only,
  // the 'chain' signal row subsumes the like) and regenerates the frontier
  // along the anchor→item line. On the anchor it re-rolls the set along
  // the anchor's own line; the anchor never moves. One chain in flight at
  // a time, per snap.
  // ------------------------------------------------------------------

  // The full exclusion union: everything ever shown in any list this snap
  // (survives wipes), everything trailed, everything dismissed.
  const buildExcludeNames = (): string[] => {
    const names = new Set<string>(everShownRef.current);
    trailRef.current.forEach((e) => names.add(e.rek.name));
    dismissedNamesRef.current.forEach((n) => names.add(n));
    watchedExclude().forEach((n) => names.add(n));
    return Array.from(names);
  };

  // KEPT-tier mark for the prompt: pursued (chained earlier — strong)
  // outranks saved outranks liked.
  const markFor = (name: string): "pursued" | "saved" | "liked" =>
    pursuedNamesRef.current.has(name)
      ? "pursued"
      : savedNamesRef.current[name]
      ? "saved"
      : "liked";

  // The shared wipe, ONE compensated commit: flush every still-marked
  // frontier card straight to the trail (R1 — no mark may strand when the
  // list dies; the same instant-flush the search lane's MLT uses), bump
  // the mode's epoch (R2/R5), zero its pending skeletons, wipe the list,
  // and raise the chain skeletons. Returns what the fetch needs: the
  // restore list for fail-soft and the trail as it will exist post-commit
  // (trailRef won't reflect the flush until the next render).
  const commitChainWipe = (args: {
    mode: SnapMode;
    // The chained card, when this wipe follows a frontier chain — trailed
    // unconditionally (a chain is not toggleable).
    chainedRek?: SnapRek;
  }): { restoreList: SnapRek[]; trailForPrompt: TrailEntry[] } | null => {
    const current = listsRef.current;
    if (!current) return null;
    const { mode, chainedRek } = args;
    const list = current[mode];

    const marked = list.filter(
      (r) =>
        r.name === chainedRek?.name ||
        thumbSignalsRef.current[r.name] === "like" ||
        savedNamesRef.current[r.name]
    );
    setMigrating(null);
    setExiting(null);
    setEntering(null);
    listEpochRef.current[mode] += 1;

    const restoreList = list
      .filter((r) => !marked.some((m) => m.name === r.name))
      .map((r, i) => ({ ...r, rank: i + 1 }));

    const additions = marked
      .filter((m) => !trailRef.current.some((e) => e.rek.name === m.name))
      .map((m) => ({ rek: m, mode }));
    const trailForPrompt = [...trailRef.current, ...additions];

    // Scroll reference: the wiped list's first card; else any rendered one.
    const firstName = list[0]?.name ?? null;
    let refEl = firstName ? cardEls.current.get(firstName) ?? null : null;
    if (!refEl) {
      const iter = cardEls.current.values().next();
      refEl = iter.done ? null : iter.value;
    }

    compensatedCommit(refEl, () => {
      if (additions.length > 0) {
        setTrail((prev) => [
          ...prev,
          ...additions.filter(
            (a) => !prev.some((e) => e.rek.name === a.rek.name)
          ),
        ]);
      }
      setLists((prev) => (prev ? { ...prev, [mode]: [] } : prev));
      setPending((p) => ({ ...p, [mode]: 0 }));
      setChainingMode(mode);
    });

    return { restoreList, trailForPrompt };
  };

  const buildSteerPayload = (args: {
    chained: SnapRek;
    origin: "frontier" | "trail";
    depth: number;
    mode: SnapMode;
    trailEntries: TrailEntry[];
    // S32 — a Movies/TV/Books title pursued: standalone lines.
    standalone?: boolean;
  }) => {
    const forResult = resultRef.current!;
    return {
      kind: "steer",
      ...(args.standalone ? { standalone: true } : {}),
      detectedItem: forResult.detected_item,
      mode: args.mode,
      chained: {
        name: args.chained.name,
        description: args.chained.description,
        // The chained item's own category — the server scopes steer shading
        // by it and health-gates the pursued direction; absent on sets
        // predating the field (server falls back to the anchor's).
        category: args.chained.category,
      },
      chainedOrigin: args.origin,
      chainDepth: args.depth,
      // The chained item is the DIRECTION, not a shade — it never rides the
      // KEPT tier too.
      trail: args.trailEntries
        .filter((e) => e.rek.name !== args.chained.name)
        .map((e) => ({ name: e.rek.name, mark: markFor(e.rek.name) })),
      rejectedNames: dismissedNamesRef.current,
      excludeNames: buildExcludeNames(),
      // Keys the server's cross-session dislike shading (fail-soft).
      clientId: getAnonymousClientId(),
      // S2 — the anchor's attestation; verified server-side first.
      anchorToken: forResult.detected_item_token,
    };
  };

  // Shared fetch + fail-soft: on any failure the wiped list is restored
  // (the migration, if any, stands — the pursuit happened; only the
  // generation failed) and the one failure voice shows. A short set is
  // rendered as-is: honest-short over canned-full.
  const fetchChainSet = async (
    payload: Record<string, unknown>,
    mode: SnapMode,
    restoreList: SnapRek[],
    // S8b — "wine" sends the payload to the shelf engine's branch.
    branch: "chain" | "wine" = "chain",
    // S32 — the More like this seed once the set lands (null ends it;
    // undefined leaves it as it is).
    seedAfter?: MltSeed | null,
    // S36 — a More like this chain (not a re-roll): the card it pursued,
    // so Recent can keep the set as "More like [Title]".
    chainedName?: string
  ) => {
    const forResult = resultRef.current;
    if (!forResult) return;
    const startedAt = new Date().toISOString();
    try {
      const res = await fetch("/api/reksnap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [branch === "wine" ? wineBranch(forResult) : branch]: payload }),
      });
      // A named service failure (out of credit, key refused, …) carries
      // honest plain-voice copy from the route; it replaces the Reks Ray
      // failure voice below.
      if (!res.ok)
        throw (await readServiceFailure(res)) ?? new Error(`chain ${res.status}`);
      const data = await res.json();
      const raw = Array.isArray(data?.reks) ? data.reks : [];
      const cleaned: SnapRek[] = raw
        .filter(
          (
            r: unknown
          ): r is {
            name: string;
            description?: unknown;
            category?: unknown;
            token?: unknown;
            author?: unknown;
            wine?: WineRekInfo;
          } =>
            !!r &&
            typeof (r as { name?: unknown }).name === "string" &&
            !!(r as { name: string }).name.trim()
        )
        .map((r, i) => ({
          name: r.name,
          description:
            typeof r.description === "string" ? r.description : "",
          category:
            typeof r.category === "string" && r.category
              ? r.category
              : undefined,
          author: typeof r.author === "string" && r.author ? r.author : undefined,
          token: asToken(r.token),
          wine: r.wine ?? undefined,
          rank: i + 1,
        }));
      if (resultRef.current !== forResult) return; // new snap mid-flight
      if (branch === "wine" && data?.band !== undefined) setWineBand(data.band ?? null);
      // S26b — the reference's taste position (the orange ring), when the
      // client didn't know it.
      if (branch === "wine" && data?.reference && typeof data.reference.name === "string") {
        const ref = data.reference as WineReference;
        const cur = wineRefsRef.current;
        if (cur[0] && sameRef(cur[0], ref) && cur[0].dry == null && cur[0].body == null) {
          const next = [{ ...cur[0], dry: ref.dry ?? null, body: ref.body ?? null }, ...cur.slice(1)];
          wineRefsRef.current = next;
          setWineRefs(next);
        }
      }
      if (cleaned.length === 0) {
        // S1.5 — the chain succeeded and the guard emptied it: every
        // title offered was fiction. That is not a chain FAILURE, so it
        // does not get the Reks Ray failure voice; the route's plain-voice
        // notice says what actually happened. The previous list is
        // restored so the user is not left staring at nothing.
        const notice =
          typeof data?.notice === "string" && data.notice ? data.notice : null;
        if (notice) {
          setLists((prev) => (prev ? { ...prev, [mode]: restoreList } : prev));
          setChainError(notice);
          return;
        }
        throw new Error("chain returned no reks");
      }

      cleaned.forEach((r) => everShownRef.current.add(r.name));
      if (branch === "wine") noteWineShown(cleaned.map((r) => r.name), forResult.detected_item.name);
      setLists((prev) => (prev ? { ...prev, [mode]: cleaned } : prev));
      if (seedAfter !== undefined) setChainSeed(seedAfter);
      setChainError(null);
      if (chainedName) {
        const { facts: _facts, ...base } = forResult;
        onChainSetRef.current?.(
          chainedName,
          { ...base, mode, results: { ...(listsRef.current ?? forResult.results), [mode]: cleaned } },
          seedAfter ?? null,
          startedAt
        );
      }
    } catch (err) {
      console.error("RekSnap chain failed:", err);
      if (resultRef.current !== forResult) return;
      setLists((prev) => (prev ? { ...prev, [mode]: restoreList } : prev));
      setChainError(isAIServiceError(err) ? err.message : CHAIN_FAILED_MSG);
    } finally {
      chainBusyRef.current = false;
      if (resultRef.current === forResult) setChainingMode(null);
    }
  };

  // Frontier chain: signal → local like mark → the existing graduation
  // animation → one commit that trails the card, wipes the list, and fires
  // the fetch. The fetch waits for the commit (not parallel): a response
  // landing before the wipe would be wiped by it.
  const handleChainRek = (rek: SnapRek) => {
    const forResult = resultRef.current;
    if (!forResult || chainBusyRef.current) return;
    chainBusyRef.current = true;
    const mode = activeMode;

    chainDepthRef.current += 1;
    const depth = chainDepthRef.current;
    pursuedNamesRef.current.add(rek.name);
    setChainError(null);

    recordSnapSignal({
      itemName: rek.name,
      itemCategory: rek.category || forResult.detected_item.category,
      action: "chain",
      chainDepth: depth,
      chainOrigin: "frontier",
    });

    setThumbSignals((prev) => ({ ...prev, [rek.name]: "like" }));
    setMigrating(rek.name);
    setTimeout(() => {
      setMigrating((cur) => (cur === rek.name ? null : cur));
      if (resultRef.current !== forResult) {
        chainBusyRef.current = false;
        return;
      }
      // Re-assert the mark: a mid-animation thumb toggle must not strand
      // the chained card outside both the trail and the wiped list.
      setThumbSignals((prev) =>
        prev[rek.name] === "like" ? prev : { ...prev, [rek.name]: "like" }
      );
      const wipe = commitChainWipe({ mode, chainedRek: rek });
      const seed = chainSeedFor(rek, forResult.detected_item.category, mode);
      if (!wipe) {
        chainBusyRef.current = false;
        return;
      }
      void fetchChainSet(
        wineList(forResult, mode)
          ? winePayload(forResult, {
              kind: "steer",
              chained: { name: rek.name, description: rek.description },
              kept: wipe.trailForPrompt.map((e) => e.rek.name),
            })
          : buildSteerPayload({
              chained: rek,
              origin: "frontier",
              depth,
              mode,
              trailEntries: wipe.trailForPrompt,
              standalone: !!seed,
            }),
        mode,
        wipe.restoreList,
        wineList(forResult, mode) ? "wine" : "chain",
        wineList(forResult, mode) ? undefined : seed,
        rek.name
      );
    }, 250);
  };

  // Trail chain: the item was already kept and is now pursued — double
  // weight. The chain inherits the entry's ORIGIN mode and the view flips
  // to it (programmatic — no context_flip signal; the chain row carries
  // the intent). No migration: the card is already in the trail.
  const handleChainTrail = (entry: TrailEntry) => {
    const forResult = resultRef.current;
    if (!forResult || chainBusyRef.current) return;
    chainBusyRef.current = true;
    const mode = entry.mode;

    chainDepthRef.current += 1;
    const depth = chainDepthRef.current;
    pursuedNamesRef.current.add(entry.rek.name);
    setChainError(null);

    recordSnapSignal({
      itemName: entry.rek.name,
      itemCategory: entry.rek.category || forResult.detected_item.category,
      action: "chain",
      chainDepth: depth,
      chainOrigin: "trail",
    });

    setActiveMode(mode);
    const wipe = commitChainWipe({ mode });
    const seed = chainSeedFor(entry.rek, forResult.detected_item.category, mode);
    if (!wipe) {
      chainBusyRef.current = false;
      return;
    }
    void fetchChainSet(
      wineList(forResult, mode)
        ? winePayload(forResult, {
            kind: "steer",
            chained: { name: entry.rek.name, description: entry.rek.description },
            kept: wipe.trailForPrompt.map((e) => e.rek.name),
          })
        : buildSteerPayload({
            chained: entry.rek,
            origin: "trail",
            depth,
            mode,
            trailEntries: wipe.trailForPrompt,
            standalone: !!seed,
          }),
      mode,
      wipe.restoreList,
      wineList(forResult, mode) ? "wine" : "chain",
      wineList(forResult, mode) ? undefined : seed,
      entry.rek.name
    );
  };

  // Anchor re-roll: a different signal — dissatisfaction with the set, not
  // pursuit of an item. Fresh five along the anchor's original line with
  // everything seen this snap excluded. The anchor never moves, and depth
  // doesn't increment (a re-roll is not pursuit).
  const handleAnchorReroll = () => {
    const forResult = resultRef.current;
    if (!forResult || chainBusyRef.current) return;
    chainBusyRef.current = true;
    const mode = activeMode;

    setChainError(null);
    recordSnapSignal({
      itemName: forResult.detected_item.name,
      itemCategory: forResult.detected_item.category,
      action: "anchor_reroll",
    });

    const wipe = commitChainWipe({ mode });
    if (!wipe) {
      chainBusyRef.current = false;
      return;
    }
    if (wineList(forResult, mode)) {
      void fetchChainSet(
        winePayload(forResult, { kind: "set", kept: wipe.trailForPrompt.map((e) => e.rek.name) }),
        mode,
        wipe.restoreList,
        "wine"
      );
      return;
    }
    const anchorSeed = chainSeedFor(
      {
        name: forResult.detected_item.name,
        description: "",
        category: forResult.detected_item.category,
        rank: 0,
        year: forResult.detected_item.year ?? null,
      },
      forResult.detected_item.category,
      mode
    );
    const seed: MltSeed | null =
      anchorSeed && forResult.media
        ? { ...anchorSeed, tmdbKind: forResult.media.kind, tmdbId: forResult.media.id ?? null }
        : anchorSeed;
    void fetchChainSet(
      {
        kind: "reroll",
        detectedItem: forResult.detected_item,
        mode,
        trail: wipe.trailForPrompt.map((e) => ({
          name: e.rek.name,
          mark: markFor(e.rek.name),
        })),
        rejectedNames: dismissedNamesRef.current,
        excludeNames: buildExcludeNames(),
        // Keys the server's cross-session dislike shading (fail-soft).
        clientId: getAnonymousClientId(),
        // S2 — the anchor's attestation; verified server-side first.
        anchorToken: forResult.detected_item_token,
        // S33 — a Movies/TV/Books title re-rolled: standalone lines.
        ...(seed ? { standalone: true } : {}),
      },
      mode,
      wipe.restoreList,
      "chain",
      // S33 — the re-rolled title is the More like this seed ("Compare to
      // [Title]" unchecked); null for any other anchor.
      seed
    );
  };

  // S8b — a price chip: one tap re-runs the wine Similar list in that
  // range; tapping the lit chip clears it (back to the anchor's ±35%).
  // Same wipe + epoch machinery as the anchor re-roll (async lifespan).
  // S26b — Compare to on a wine result. A new first reference re-runs the
  // five against it (they may re-rank toward it; the five on screen may
  // come back, so they leave the no-repeat list for this one call); the
  // other references ride as KEPT pressure. Removing every reference puts
  // the five from before back, without the lines and rings.
  const applyWineRefs = (next: WineRef[]) => {
    const forResult = resultRef.current;
    if (!forResult || chainBusyRef.current) return;
    const prev = wineRefsRef.current;
    // S40 — Compare to switched on (off → on): counted, category only.
    if (prev.length === 0 && next.length > 0) sendMeasure({ event: "compare_on", category: "wine" });
    wineRefsRef.current = next;
    setWineRefs(next);
    setWineSheetOpen(false);
    if (next.length === 0) {
      const before = preCompareRef.current;
      preCompareRef.current = null;
      if (before) {
        const gone = new Set([...trailRef.current.map((e) => e.rek.name), ...dismissedNamesRef.current]);
        listEpochRef.current.similar += 1;
        setPending((p) => ({ ...p, similar: 0 }));
        setLists((l) =>
          l ? { ...l, similar: before.filter((r) => !gone.has(r.name)).map((r, i) => ({ ...r, rank: i + 1 })) } : l
        );
      }
      return;
    }
    const firstSame = !!prev[0] && sameRef(prev[0], next[0]);
    const grew = next.some((r) => !prev.some((p) => sameRef(p, r)));
    if (firstSame && !grew) return; // only a later reference left: nothing to re-run
    // S37 — the five measured against the snapped bottle count as "before"
    // too: clearing the references brings them (and their lines) back.
    const fromBottle = prev.length === 1 && !!winePendingRef.current && sameRef(prev[0], winePendingRef.current);
    if ((prev.length === 0 || fromBottle) && !preCompareRef.current) preCompareRef.current = listsRef.current?.similar ?? null;
    chainBusyRef.current = true;
    setChainError(null);
    if (activeMode !== "similar") setActiveMode("similar");
    const frontier = new Set((listsRef.current?.similar ?? []).map((r) => r.name));
    const wipe = commitChainWipe({ mode: "similar" });
    if (!wipe) {
      chainBusyRef.current = false;
      return;
    }
    const visit = wineVisit();
    void fetchChainSet(
      winePayload(forResult, {
        kind: "set",
        seen: Array.from(new Set([...visit.seen, ...buildExcludeNames()])).filter((n) => !frontier.has(n)),
        kept: [...wipe.trailForPrompt.map((e) => e.rek.name), ...next.slice(1).map((r) => r.name)],
      }),
      "similar",
      wipe.restoreList,
      "wine"
    );
  };
  const applyWineRefsRef = useRef(applyWineRefs);
  applyWineRefsRef.current = applyWineRefs;

  // S26b — moving the bar off Wine clears the references (the brief's
  // "category change"); the bar mounting isn't a change.
  const lastBarRef = useRef(barCategory);
  useEffect(() => {
    const was = lastBarRef.current;
    lastBarRef.current = barCategory;
    if (was !== undefined && was !== barCategory && wineRefsRef.current.length) applyWineRefsRef.current([]);
  }, [barCategory]);

  const handlePriceChip = (chip: PriceChip) => {
    const forResult = resultRef.current;
    if (!forResult || chainBusyRef.current) return;
    const next = priceChipRef.current === chip ? null : chip;
    chainBusyRef.current = true;
    priceChipRef.current = next;
    setPriceChip(next);
    setChainError(null);
    if (activeMode !== "similar") setActiveMode("similar");
    const wipe = commitChainWipe({ mode: "similar" });
    if (!wipe) {
      chainBusyRef.current = false;
      return;
    }
    void fetchChainSet(
      winePayload(forResult, { kind: "set", kept: wipe.trailForPrompt.map((e) => e.rek.name) }),
      "similar",
      wipe.restoreList,
      "wine"
    );
  };

  // Lazy long tier for the anchor: same text-only /api/reksnap pattern as
  // backfill, same resultRef staleness guard. On failure the cache stays
  // null, so closing and re-opening retries for free.
  const fetchAnchorLong = async () => {
    const forResult = resultRef.current;
    if (!forResult) return;

    setAnchorLoading(true);
    try {
      const res = await fetch("/api/reksnap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          anchorDetail: {
            name: forResult.detected_item.name,
            category: forResult.detected_item.category,
            // The displayed short, verbatim — the prompt deepens the axis
            // this text established.
            shortDescription: forResult.detected_item.description,
            // S2 — attestation in, extended attestation (covering the
            // long) back out.
            clientId: getAnonymousClientId(),
            token: forResult.detected_item_token,
          },
        }),
      });
      if (!res.ok) throw new Error(`anchor detail ${res.status}`);
      const data = await res.json();
      if (typeof data?.long !== "string" || !data.long.trim()) return;
      // A new snap arrived while this was in flight — drop the response.
      if (resultRef.current !== forResult) return;
      setAnchorLong(data.long);
      if (data?.token && typeof data.token.sig === "string") {
        const longToken = data.token as AnchorToken;
        setAnchorLongToken(longToken);
        // Saved first, opened after: the snapshot learns the long the user
        // is reading now. /api/save dedupes to the same row and fills its
        // long (IS NULL guarded) — the saved thing gets richer, never a
        // second row.
        if (savedNamesRef.current[forResult.detected_item.name]) {
          mintRef.current = {
            forResult,
            promise: mintAnchorSnapshot(forResult, { long: data.long, token: longToken }),
          };
          void mintRef.current.promise;
        }
      }
    } catch (err) {
      console.error("RekSnap anchor detail failed:", err);
    } finally {
      if (resultRef.current === forResult) setAnchorLoading(false);
    }
  };

  // S37 — opening a card lands it in Recent (this device only, never
  // sent), as in the search lane: the entry's pick then shows its dot.
  const noteOpened = (card: { name: string; category?: string; year?: number | null }) => {
    const r = resultRef.current;
    const f = cardFacts[markKey(card.name)];
    noteRecent({
      category: card.category || r?.detected_item.category,
      title: card.name,
      year: card.year ?? null,
      posterPath: f?.posterPath ?? null,
      facts: f?.facts ?? null,
    });
  };

  const toggleAnchorDetails = () => {
    if (!result) return;
    const opening = !anchorOpen;
    setAnchorOpen(opening);
    if (!opening) return;
    noteOpened({ name: result.detected_item.name, category: result.detected_item.category, year: result.detected_item.year ?? null });
    if (!anchorExpandSignaled) {
      setAnchorExpandSignaled(true);
      recordSnapSignal({
        itemName: result.detected_item.name,
        itemCategory: result.detected_item.category,
        action: "detail_expand",
      });
    }
    if (anchorLong === null && !anchorLoading) void fetchAnchorLong();
  };

  /* -----------------------------
   * S18b — D2 acts. Each writes the like table (user_likes: what the Saved
   * page and later searches read) beside the snap signal it always wrote,
   * and each has the lane's one Undo.
   * ----------------------------- */
  const writeLike = (name: string, category: string | undefined, year: number | null | undefined, action: "dislike" | "save") => {
    const cat = likeCategory(category ?? result?.detected_item.category);
    if (!cat) return;
    const p = recordLike({ category: cat, title: name, year: year ?? undefined, action }).catch(() => {});
    writesRef.current.set(`${action}|${name}`, p);
  };
  const unwriteLike = (name: string, category: string | undefined, action: "dislike" | "save", remove = false) => {
    const cat = likeCategory(category ?? result?.detected_item.category);
    if (!cat) return;
    // S50 — the snap signal too: the route takes back both, so neither may
    // still be on its way in.
    const keys = [`${action}|${name}`, `snap-${action}|${name}`];
    const pending = Promise.all(keys.map((k) => writesRef.current.get(k)));
    keys.forEach((k) => writesRef.current.delete(k));
    void pending.then(async () => {
      const res = await undoSignal({ category: cat, title: name, action, ...(remove ? { remove: true } : {}) });
      if (!res.ok) console.warn("[signal-undo] not persisted", { action, reason: res.reason });
    });
  };

  // Save / un-save. Un-saving is real (every save row of the title leaves,
  // the Saved page's remove), including a save from an earlier visit.
  const d2Save = (name: string, category?: string, year?: number | null) => {
    touchedRef.current.add(markKey(name));
    if (savedNames[name]) {
      handleSave(name, category);
      unwriteLike(name, category, "save", true);
      dropToast();
      return;
    }
    handleSave(name, category);
    writeLike(name, category, year, "save");
    showToast("Saved", () => {
      dropToast();
      if (savedNamesRef.current[name]) d2SaveRef.current(name, category, year);
    });
  };
  d2SaveRef.current = d2Save;

  // Put a card back where it was (Undo). A backfill that already landed
  // makes a carried sixth for a moment — the existing policy.
  const restoreRek = (rek: SnapRek, mode: SnapMode, index: number) => {
    setLists((prev) => {
      if (!prev) return prev;
      const list = prev[mode];
      if (list.some((r) => r.name === rek.name)) return prev;
      const next = [...list];
      next.splice(Math.max(0, Math.min(index, next.length)), 0, rek);
      return { ...prev, [mode]: next.map((r, i) => ({ ...r, rank: i + 1 })) };
    });
    setExiting((cur) => (cur === rek.name ? null : cur));
  };
  const unDismiss = (name: string) =>
    setDismissedNames((p) => {
      const i = p.lastIndexOf(name);
      return i < 0 ? p : [...p.slice(0, i), ...p.slice(i + 1)];
    });

  // × / swipe left on a frontier card: Not for me (dismiss + backfill).
  const d2NotForMe = (rek: SnapRek) => {
    touchedRef.current.add(markKey(rek.name));
    const mode = activeMode;
    const index = (listsRef.current?.[mode] ?? []).findIndex((r) => r.name === rek.name);
    handleDislikeRek(rek);
    writeLike(rek.name, rek.category, rek.year, "dislike");
    showToast("Not for me", () => {
      dropToast();
      unDismiss(rek.name);
      unnoteWineRejected(rek.name);
      unwriteLike(rek.name, rek.category, "dislike");
      setTimeout(() => restoreRek(rek, mode, index), 260);
    });
  };
  // × on a trail card: it leaves the trail; Undo puts it (and its Save) back.
  const d2NotForMeTrail = (entry: TrailEntry) => {
    const name = entry.rek.name;
    touchedRef.current.add(markKey(name));
    const wasSaved = !!savedNames[name];
    handleDislikeFromTrail(name, entry.rek.category);
    writeLike(name, entry.rek.category, entry.rek.year, "dislike");
    showToast("Not for me", () => {
      dropToast();
      unDismiss(name);
      unnoteWineRejected(name);
      unwriteLike(name, entry.rek.category, "dislike");
      setTrail((prev) => (prev.some((e) => e.rek.name === name) ? prev : [...prev, entry]));
      if (wasSaved) setSavedNames((p) => ({ ...p, [name]: true }));
    });
  };

  // A watched frontier card leaves the five (it's decided) and the slot
  // backfills, as in the search lane; the anchor and trail cards just dim.
  const leaveFrontier = (rek: SnapRek, mode: SnapMode) => {
    const forResult = resultRef.current;
    const current = listsRef.current;
    if (!forResult || !current) return;
    const epochAtTap = listEpochRef.current[mode];
    const excludeNames = [
      forResult.detected_item.name,
      ...current[mode].map((r) => r.name).filter((n) => n !== rek.name),
      ...trailRef.current.map((e) => e.rek.name),
      rek.name,
    ];
    setExiting(rek.name);
    setTimeout(() => {
      setLists((prev) => {
        if (!prev) return prev;
        const remaining = prev[mode].filter((r) => r.name !== rek.name).map((r, i) => ({ ...r, rank: i + 1 }));
        return { ...prev, [mode]: remaining };
      });
      setExiting(null);
      void backfillSlot(mode, excludeNames, dismissedNamesRef.current, epochAtTap);
    }, 250);
  };
  const d2ToggleWatched = (name: string, year: number | null | undefined, category: string | undefined, rek?: SnapRek) => {
    const cat = watchedCategory(category ?? result?.detected_item.category);
    if (!cat) return;
    touchedRef.current.add(markKey(name));
    const item = { title: name, year: year ?? null, category: cat };
    if (watched.isWatched(name)) {
      watched.toggle(item);
      dropToast();
      return;
    }
    watched.toggle(item);
    let restore: (() => void) | null = null;
    if (rek) {
      const mode = activeMode;
      const index = (listsRef.current?.[mode] ?? []).findIndex((r) => r.name === rek.name);
      if (index >= 0) {
        leaveFrontier(rek, mode);
        restore = () => restoreRek(rek, mode, index);
      }
    }
    showToast(isReadCategory(cat) ? "Read" : "Watched", () => {
      dropToast();
      watched.undo(item);
      if (restore) setTimeout(restore, 260);
    });
  };

  // S31 — Movies/TV More like this: the tapped title, unchecked, over
  // the five; checked, each card carries the "vs." line for it.
  // S44 — a book typed by name (or tapped in a list) too: the page names
  // it as the seed; a snapped book has none and is unchanged.
  const mediaCat = result?.media
    ? result.media.kind === "movie"
      ? "Movies"
      : "TV Shows"
    : isBookCategory(result?.detected_item.category)
      ? "Books"
      : null;
  // S32 — a chained Movies/TV/Books card is the seed once its set lands.
  const activeSeed = chainSeed ?? (mltSeed && mediaCat && mltSeed.category === mediaCat ? mltSeed : null);
  const mediaMlt = useMltCompare(
    activeSeed,
    [...trail.map((e) => e.rek), ...(lists?.[activeMode] ?? [])].map((r) => ({ title: r.name, year: r.year ?? null }))
  );
  const mltLine = (name: string) => (mediaMlt.on ? mediaMlt.lineFor(name) : null);
  const mltShort = (r: SnapRek) => mltLine(r.name)?.short ?? r.description;
  const mltLead = (r: SnapRek) => {
    const l = mltLine(r.name);
    return l && activeSeed ? vsLeadFor(activeSeed.category, l.vsGoTo) : undefined;
  };

  if (loading) {
    // S13b — once the shelf is read the label moves on to the picks.
    // S26b — no pile of bottle pills (Brad's S25 brief, item 5): one quiet
    // status line, "Reading the shelf…", and its count once the read is in.
    const early = shelfPreview && shelfPreview.length > 0 ? shelfPreview : null;
    return (
      <div className="w-full flex flex-col items-center px-4 pt-2 pb-14 select-none">
        <div className="w-full max-w-xl">
          {(early || barCategory === "Wine") && (
            <div className="mb-3 px-1 text-[14px] text-gray-300 sm:text-gray-600" data-testid="shelf-status" aria-live="polite">
              {early ? `Reading the shelf… ${early.length} bottles found` : "Reading the shelf…"}
            </div>
          )}
          <RekSkeleton
            label={early ? "Reks Ray™ is finding your reks…" : "Reks Ray™ is reading your photo…"}
            count={early ? 5 : 3}
          />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full flex flex-col items-center px-4 pt-2 pb-14 select-none">
        {limitReached ? (
          <LimitCard />
        ) : (
          <div className="w-full max-w-xl">
            <div className="bg-white border border-amber-300 rounded-2xl p-4 shadow-sm">
              <div className="text-sm text-gray-800">{error}</div>
              <div className="mt-3">
                <button
                  onClick={() => onSnapAgain?.()}
                  className="px-3 py-2 rounded-xl text-sm bg-gray-900 text-white hover:opacity-90"
                >
                  <Camera size={16} className="inline-block mr-1" />
                  Snap again
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!result) {
    if (limitReached) {
      return (
        <div className="w-full flex flex-col items-center px-4 pt-2 pb-14 select-none">
          <LimitCard />
        </div>
      );
    }
    return null;
  }

  // One normalized category drives every gate below — the anchor-richness
  // gates (long tier AND completion verbs) and the recipe push-through —
  // so they can never drift apart.
  const detectedCategory = (result.detected_item.category ?? "")
    .trim()
    .toLowerCase();
  const anchorIsHealthMedical = isHealthMedical(detectedCategory);
  // S2 — Share exists only for a server-attested, non-health anchor.
  // S2.2: no longer waits for Save — tapping Share saves first (§12.3).
  const anchorShareable =
    !anchorIsHealthMedical && !!result.detected_item_token;
  const anchorIsMedia = MEDIA_CATEGORIES.has(detectedCategory);
  // S8a — a wine anchor: titles show the bottle (image search, new tab),
  // and the anchor's verbs are the bottle and where to buy it instead of
  // "View recipe" (the "Use it for" pairing cards keep theirs — food).
  const anchorIsWine = !anchorIsHealthMedical && isWineCategory(detectedCategory);
  // S16 — "Watched" for a card in a watchable category (Movies/TV/Books),
  // never under a health anchor (§2.2); wine keeps its own actions.
  const watchCatFor = (category?: string) =>
    anchorIsHealthMedical ? null : watchedCategory(category ?? detectedCategory);
  const watchedOn = (name: string, category?: string) => !!watchCatFor(category) && watched.isWatched(name);
  const watchedFor = (name: string, year: number | null | undefined, category?: string) => {
    const cat = watchCatFor(category);
    return cat ? (
      <WatchedButton
        on={watched.isWatched(name)}
        read={isReadCategory(cat)}
        onToggle={() => watched.toggle({ title: name, year: year ?? null, category: cat })}
      />
    ) : undefined;
  };

  // S18b — the D2 card's parts: Watched (the lane's toast; a frontier card
  // fades out), the poster (or nothing: posters hidden → D1), and the
  // commitment + where line. On the anchor, where-to-watch keeps its own
  // tappable line (WatchLine), so its facts line is the commitment only.
  const d2WatchedFor = (name: string, year: number | null | undefined, category?: string, rek?: SnapRek) =>
    watchCatFor(category) ? (
      <WatchedButton on={watched.isWatched(name)} read={isReadCategory(watchCatFor(category))} onToggle={() => d2ToggleWatched(name, year, category, rek)} />
    ) : undefined;
  const hidePosters = () => {
    setPostersHidden(true);
    showToast("Posters hidden", () => {
      dropToast();
      setPostersHidden(false);
    });
  };
  const factsFor = (name: string) => cardFacts[markKey(name)];
  const posterFor = (name: string): React.ReactNode =>
    postersOn && !anchorIsWine ? (
      factsFor(name)?.coverUrl ? (
        <PosterThumb key={factsFor(name)?.coverUrl ?? "none"} url={factsFor(name)?.coverUrl} onHide={hidePosters} />
      ) : (
        <PosterThumb key={factsFor(name)?.posterPath ?? "none"} path={factsFor(name)?.posterPath} onHide={hidePosters} />
      )
    ) : undefined;
  const factsLineFor = (name: string, isAnchor = false, author?: string | null) => {
    const all = factsFor(name)?.facts ?? (author ? [author] : []);
    const list = isAnchor && result.media?.watch ? all.filter((f) => !/^on /.test(f)) : all;
    return list.length > 0 ? list.join(" · ") : undefined;
  };

  // The title link for any card under this anchor: media → info page,
  // wine → the bottle. A rek labeled with a non-wine category under a wine
  // anchor (a cheese in "Use it for") keeps a plain title.
  const titleLinkFor = (name: string, category?: string): string | undefined =>
    anchorIsMedia
      ? titleInfoUrl(name)
      : anchorIsWine && isWineCategory(category ?? detectedCategory)
        ? bottleImageUrl(name)
        : undefined;
  // S6 — Share on every rek card: only with the rek's own attestation
  // (the server withholds it for anything health), and never under a
  // health anchor (whose lists are empty anyway — the client twin).
  const rekShare = (rek: SnapRek, mode: SnapMode) =>
    !anchorIsHealthMedical && rek.token && rek.category ? (
      <ShareRow
        title={rek.name}
        getSnapshot={rekSnapshot(rek, mode)}
      />
    ) : undefined;
  const anchorWatch = anchorIsMedia ? result.media?.watch ?? null : null;
  // TMDb-path media anchors offer Similar only; a row with one pill is not
  // a choice (the S2.1 precedent). S9: wine anchors drop the tabs too —
  // the reks sit straight under the price chips.
  // S44 — so does a book that came by name or by a shared card: the other
  // two lists were never written, so their pills would open on nothing.
  const bookSimilarOnly =
    isBookCategory(result.detected_item.category) &&
    result.results.uses.length === 0 &&
    result.results.alternatives.length === 0;
  const showModePills = !anchorIsHealthMedical && !result.media && !anchorIsWine && !bookSimilarOnly;

  // "uses"-mode cards push through to a recipe only when the anchor is
  // actually something you eat or drink. S1.5 flipped this from a
  // deny-list to an ALLOW-list (categoryGetsRecipe in lib/categoryGates.ts):
  // a deny-list showed the button for everything nobody had thought to
  // ban, which is how a snapped logo and a snapped advert both got
  // "View recipe". Unknown now suppresses. Trail cards keep the
  // push-through of their ORIGIN mode.
  const usesGetRecipes = categoryGetsRecipe(detectedCategory);

  // S8a — the wine anchor's two verbs. See the bottle (LEFT — learn) is
  // the collapsed one; Where to buy (MIDDLE — complete) joins it expanded.
  const seeBottleVerb = (
    <a
      href={bottleImageUrl(result.detected_item.name)}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:underline"
    >
      See the bottle
    </a>
  );
  const wineBuyVerb = (
    <a
      href={wineWhereToBuyUrl(result.detected_item.name)}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:underline"
    >
      Where to buy
    </a>
  );

  // S8b — the wine shelf on screen.
  const wineMeta = anchorIsWine ? result.wine ?? null : null;
  const anchorWine = wineMeta?.anchor ?? null;
  const anchorShelfPrice =
    wineMeta?.shelfSnap && anchorWine?.priceSource === "tag"
      ? formatPrice(anchorWine.price, "tag")
      : null;
  const isFavoriteName = (name: string) =>
    !!favorite && favorite.name.trim().toLowerCase() === name.trim().toLowerCase();
  const anchorIsStarred =
    !anchorIsHealthMedical &&
    (anchorIsWine
      ? isFavoriteName(result.detected_item.name)
      : isGoTo(detectedCategory, result.detected_item.name));
  // The star: the go-to mark, separate from Save (one tap stars, one tap on
  // the lit star un-stars; a new star replaces the old one).
  const starFor = (
    name: string,
    description: string,
    info: { dry: number | null; body: number | null; price?: number | null } | null,
    category?: string
  ) =>
    // S12 — movies, shows and books: the go-to star (go_tos, many per
    // category). Under a non-media anchor a rek keeps no star unless it
    // is a book under a book anchor; health never reaches here.
    !anchorIsHealthMedical && goToCategoryFor(category ?? detectedCategory) ? (
      <GoToStar
        item={{
          category: category ?? detectedCategory,
          name,
          year: name === result.detected_item.name ? result.detected_item.year ?? null : null,
          tmdbKind: name === result.detected_item.name ? result.media?.kind ?? null : null,
          tmdbId: name === result.detected_item.name ? result.media?.id ?? null : null,
        }}
      />
    ) : anchorIsWine && isWineCategory(category ?? detectedCategory) ? (
      <button
        type="button"
        aria-label={isFavoriteName(name) ? "Your go-to wine (tap to unstar)" : "Make this my go-to wine"}
        aria-pressed={isFavoriteName(name)}
        title={isFavoriteName(name) ? "Your go-to" : "Make it my go-to"}
        onClick={() =>
          void setWineFavorite(
            isFavoriteName(name)
              ? null
              : {
                  name,
                  // Only the anchor's profile stands alone; a rek's line is
                  // written relative to another bottle, so it isn't kept.
                  description: name === result.detected_item.name ? description : null,
                  dry: info?.dry ?? null,
                  body: info?.body ?? null,
                  price: info?.price ?? null,
                }
          )
        }
        className="p-1 -m-1 transition active:scale-90"
      >
        <Star
          size={18}
          strokeWidth={1.8}
          className={isFavoriteName(name) ? "fill-amber-400 text-amber-500" : "text-gray-400 hover:text-amber-500"}
        />
      </button>
    ) : undefined;
  // S26b — "vs." lines and the orange ring measure against the Compare to
  // reference (none by default); "your" only when it's the starred go-to.
  const reference = anchorIsWine ? wineRefs[0] ?? null : null;
  const refIsGoTo = !!reference && isFavoriteName(reference.name);
  const isReferenceName = (name: string) => !!reference && sameWine(reference.name, name);
  const wineLead = (rek: SnapRek) =>
    reference && rek.wine?.vsFavorite && !isReferenceName(rek.name)
      ? `vs. ${refIsGoTo ? "your " : ""}${shortWineName(reference.name)}: ${rek.wine.vsFavorite}.`
      : undefined;
  // S50 — the price (and what the shelf said) is a wine card's facts line,
  // where a movie's length and service stand.
  const wineLineFor = (info: Parameters<typeof wineFactWords>[0] | null | undefined) =>
    (info && wineFactWords(info).join(" · ")) || undefined;
  const wineFactsFor = (rek: SnapRek) =>
    rek.wine ? (
      <WineFacts barsOnly info={rek.wine} favorite={reference} isFavorite={isReferenceName(rek.name)} refIsGoTo={refIsGoTo} />
    ) : undefined;
  // Taste positions this result knows, for the sheet's rows.
  [...(lists?.similar ?? []), ...trail.map((e) => e.rek)].forEach((r) => {
    if (r.wine && (r.wine.dry != null || r.wine.body != null)) {
      tasteSeenRef.current.set(r.name.trim().toLowerCase(), { dry: r.wine.dry, body: r.wine.body });
    }
  });
  const tasteFor = (name: string) => {
    if (sameWine(name, result.detected_item.name) && anchorWine) return { dry: anchorWine.dry, body: anchorWine.body };
    const exact = tasteSeenRef.current.get(name.trim().toLowerCase());
    if (exact) return exact;
    for (const [k, v] of Array.from(tasteSeenRef.current.entries())) if (sameWine(k, name)) return v;
    const ref = wineRefs.find((r) => sameRef(r, { name }) && (r.dry != null || r.body != null));
    return ref ? { dry: ref.dry, body: ref.body } : null;
  };
  // The shelf's top card (board W1/W3) replaces the anchor card on a shelf
  // snap; the compare row sits over the five on any wine Similar list.
  const shelfTop = !!wineMeta?.shelfSnap && wineMeta.scene !== "haul";
  // S49 — an ask has no bottle on top: the words stand there, as on a
  // Movies search, and a Compare to bottle takes the shelf's amber card.
  const askTop = wineMeta?.ask ?? null;
  const wineCompareOn = !!wineMeta && wineMeta.scene !== "haul" && activeMode === "similar";
  const clearAllLabel = reference ? `vs. ${shortWineName(reference.name)} ×` : undefined;

  /* Recipe open lives ONLY on this button (not the whole card) so it
     won't collide with the swipe-to-dismiss gesture (frontier) or the
     tap-to-collapse wrapper (trail). Native <button> gives
     role/focus/Enter-Space for free. */
  const recipeButton = (dish: string) => (
    <button
      type="button"
      onClick={() =>
        onOpenRecipe?.({ dish, detectedItem: result.detected_item.name })
      }
      className="-mr-1 flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-xs font-medium text-[#2D5AB5] transition hover:bg-[#2D5AB5]/10 active:scale-95"
    >
      View recipe
      <ChevronRight size={14} />
    </button>
  );

  // Completion verbs are pure link handoffs — same YouTube-search pattern as
  // trailers/recipes, and neutral Google searches for where-to-buy /
  // where-to-watch. No availability lookup, no affiliate logic. The media
  // pair (Trailer + Where-to-watch) lives in shared MediaVerbs components,
  // which the search lane's expanded cards render too.
  const showMeHowUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `how to use ${result.detected_item.name}`
  )}`;
  const whereToBuyUrl = `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(
    result.detected_item.name
  )}`;

  // The LEFT-zone ▶ video verb for non-media anchors ("Show me" — the verb
  // truncates, the ▶ and the how-to-use URL stay).
  const showMeVerb = (
    <a
      href={showMeHowUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:underline flex items-center gap-1"
    >
      <span>▶</span> Show me
    </a>
  );

  // S8c — names for the haul list: what the shelf read found, else the
  // anchor alone.
  const haulNames =
    wineMeta && wineMeta.shelf.length > 0
      ? wineMeta.shelf.map((b) => b.name)
      : [result.detected_item.name];
  // "I bought these" — a few bottles, not a whole aisle.
  const canClaimHaul =
    !!wineMeta && wineMeta.scene !== "haul" && wineMeta.shelf.length >= 2 && wineMeta.shelf.length <= 8;

  if (haulOpen && anchorIsWine) {
    return (
      <div className="w-full flex flex-col items-center px-4 pt-2 pb-14">
        <div className="w-full max-w-xl">
          <HaulConfirm
            key={`${result.detected_item.name}|${result.detected_item_token?.issued_at ?? 0}`}
            initial={haulNames}
            onCancel={() => setHaulOpen(false)}
            onSaved={() => onHaulSaved?.()}
          />
        </div>
        {!limitReached && (
          <button
            onClick={() => onSnapAgain?.()}
            className="mt-6 px-4 py-2 rounded-xl text-sm border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 flex items-center gap-1.5"
          >
            <Camera size={16} />
            Snap another
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col items-center px-4 pt-2 pb-14 select-none">
      {limitReached && (
        <div className="w-full flex justify-center mb-4">
          <LimitCard />
        </div>
      )}

      {/* Detected item — no label: top position and the accent treatment
          (blue edge bar + tint) carry the anchor's identity. */}
      <div className="w-full max-w-xl">
        {askTop && (
          <div
            data-testid="results-header"
            className={`truncate text-[13px] font-medium text-gray-300 sm:text-gray-600 ${reference ? "mb-2" : ""}`}
          >
            {askTop.label}
          </div>
        )}
        {(shelfTop || askTop) && anchorIsWine ? (
          reference ? (
            <WineTopCard
              label={reference.from === "shelf" ? "Comparing to · from this shelf" : "Comparing to"}
              name={reference.name}
              titleHref={bottleImageUrl(reference.name)}
              info={{
                price: reference.price,
                priceSource: reference.priceSource,
                talkerPoints: null,
                talkerSource: null,
                staffPick: false,
                dry: reference.dry,
                body: reference.body,
              }}
              onClear={() => applyWineRefs([])}
              clearLabel={clearAllLabel}
            />
          ) : askTop ? null : (
            <WineTopCard
              label="This shelf · most popular"
              name={result.detected_item.name}
              titleHref={titleLinkFor(result.detected_item.name)}
              short={firstSentence(result.detected_item.description)}
              info={anchorWine}
            />
          )
        ) : (
        <>
        {/* The detected item is the anchor the whole result hangs off, so it
            is never dismissed — both thumbs mark in place (and toggle).
            Anchor richness (the lazy long tier + its expand affordance, and
            the completion verbs) is structurally gated for health/medical
            anchors: nothing renders, so the fetch/handoff can never fire —
            the client twin of the server-side 403 in /api/reksnap. */}
        <RekCard
          accent
          fromLine={result.from ? fromLabel(result.from) : undefined}
          layout={d2 ? "d2" : undefined}
          poster={d2 ? posterFor(result.detected_item.name) : undefined}
          factsLine={d2 ? (anchorIsWine ? wineLineFor(anchorWine) : factsLineFor(result.detected_item.name, true, result.detected_item.author)) : undefined}
          noDismiss={d2}
          title={result.detected_item.name}
          year={result.detected_item.year ?? undefined}
          /* S2.5/S2.6: a health anchor shows its category only — the
             twin of the server's replacement, holding even against an older
             server that still sent the model's sentence. */
          short={
            anchorIsHealthMedical
              ? healthAnchorShort(result.detected_item.category)
              : result.detected_item.description
          }
          /* Media titles link out — same anchorIsMedia gate as the media
             verbs; expand stays reachable via "Show details". */
          titleHref={titleLinkFor(result.detected_item.name)}
          /* S48 (Brad, 2026-12-24) — a movie or show has its whole synopsis
             on the card already; the second paragraph behind "Show details"
             was the old style of writing, so it's gone here. */
          long={anchorIsHealthMedical || anchorIsMedia ? undefined : anchorLong ?? undefined}
          expandable={!anchorIsHealthMedical && !anchorIsMedia}
          markerLine={anchorIsHealthMedical ? HEALTH_ANCHOR_LINE : undefined}
          /* S3.0 — the "where can I watch it?" answer, visible collapsed:
             one quiet line, one tap target (§2.6), opening the direct
             links. The expanded row's Watch opens the same list. */
          infoSlot={
            anchorWatch ? (
              <WatchLine
                watch={anchorWatch}
                open={watchOpen}
                onToggle={() => setWatchOpen((o) => !o)}
              />
            ) : anchorIsMedia && result.media?.availability ? (
              <div className="mb-1 text-[15px] text-gray-900">
                {result.media.availability}
              </div>
            ) : anchorWine ? (
              <WineFacts
                barsOnly
                info={anchorWine}
                favorite={reference}
                isFavorite={isReferenceName(result.detected_item.name)}
                refIsGoTo={refIsGoTo}
              />
            ) : undefined
          }
          starSlot={starFor(
            result.detected_item.name,
            result.detected_item.description,
            anchorWine
          )}
          detailsLoading={anchorLoading}
          detailsOpen={anchorOpen}
          onToggleDetails={toggleAnchorDetails}
          thumbSignal={thumbSignals[result.detected_item.name] ?? null}
          saved={!!savedNames[result.detected_item.name]}
          onThumbUp={() => toggleThumb(result.detected_item.name, "like")}
          onThumbDown={() => toggleThumb(result.detected_item.name, "dislike")}
          onSave={() =>
            d2
              ? d2Save(result.detected_item.name, undefined, result.detected_item.year)
              : handleSave(result.detected_item.name)
          }
          watchedSlot={
            d2
              ? d2WatchedFor(result.detected_item.name, result.detected_item.year)
              : watchedFor(result.detected_item.name, result.detected_item.year)
          }
          dimmed={watchedOn(result.detected_item.name)}
          /* Anchor verbs follow the SAME category gates as the rek cards
             (categoryGates.ts) so the two can never drift, in fixed zones —
             with PROGRESSIVE DISCLOSURE (cold-tester validated): collapsed,
             the anchor reads as an ANSWER, not a menu, so it shows at most
             the category's single most instinctive verb in its usual slot —
             media → ▶ Trailer (LEFT); recipe-gate pass (food/drink/alcohol,
             the rek cards' usesGetRecipes verbatim) → View recipe (MIDDLE);
             products and health/medical → none. Expanded (anchorOpen — a
             category fact, so the row renders during the long-tier pulse),
             the full standard row: LEFT Trailer/Show-me, MIDDLE
             Watch/View-recipe/Buy, RIGHT "+ More like this" — the anchor
             RE-ROLL, behind the expand too. Collapse re-hides symmetrically
             (no sticky state). Same handlers, gates, and URLs — render
             location only. Mode-independent by design — the anchor is the
             snapped subject, so its verbs never flip with the pills. */
          verbLeft={
            anchorIsHealthMedical ? undefined : anchorIsMedia ? (
              <TrailerVerb
                name={result.detected_item.name}
                href={result.media?.trailerUrl ?? undefined}
              />
            ) : anchorIsWine ? (
              seeBottleVerb
            ) : anchorOpen ? (
              showMeVerb
            ) : undefined
          }
          verbMiddle={
            anchorIsHealthMedical ? undefined : anchorIsMedia ? (
              anchorOpen ? (
                anchorWatch ? (
                  <button
                    type="button"
                    onClick={() => setWatchOpen((o) => !o)}
                    className="hover:underline"
                  >
                    Watch
                  </button>
                ) : (
                  <WhereToWatchVerb name={result.detected_item.name} />
                )
              ) : undefined
            ) : anchorIsWine ? (
              anchorOpen ? (
                anchorShelfPrice ? (
                  <span className="text-gray-900">{anchorShelfPrice} here</span>
                ) : (
                  wineBuyVerb
                )
              ) : undefined
            ) : usesGetRecipes ? (
              recipeButton(result.detected_item.name)
            ) : anchorOpen ? (
              <a
                href={whereToBuyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                Buy
              </a>
            ) : undefined
          }
          verbRight={
            /* S12 — a starred anchor (a go-to) keeps "+ More like this"
               visible collapsed: it is the reason to have starred it. */
            anchorIsHealthMedical ||
            !(anchorOpen || anchorIsStarred) ? undefined : (
              <button
                onClick={() => {
                  if (anchorIsStarred) logGoToEvent("goto_more", anchorIsWine ? "wine" : detectedCategory);
                  handleAnchorReroll();
                }}
                className="hover:underline"
              >
                + More like this
              </button>
            )
          }
        />

        {/* S2 — SHARE: the one new affordance (§2.6). Visible from the
            start (S2.2) whenever the server attests anchors (token
            present), and never for a health/medical anchor — the client
            twin of the server's walls. Tapping it on an unsaved anchor
            saves it too. S6: the row is ShareRow, the same one every rek
            card carries; keyed per result so a new snap starts fresh. */}
        {anchorShareable && (
          <ShareRow
            key={`${result.detected_item.name}|${result.detected_item_token?.issued_at ?? 0}`}
            variant="anchor"
            title={result.detected_item.name}
            getSnapshot={anchorSnapshot}
            onTap={markAnchorSaved}
            showNameLink
          />
        )}
        </>
        )}

        {/* S9 — the shelf shot, one tap from the anchor. Opens the same
            camera as Snap another; the anchor stays where it is. */}
        {anchorIsWine && !limitReached && wineMeta?.scene !== "haul" && !shelfTop && !askTop && (
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={() => onSnapAgain?.()}
              className="px-4 py-2 rounded-xl text-sm border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 flex items-center gap-1.5"
            >
              <Camera size={16} />
              Snap the shelf
            </button>
          </div>
        )}

        {/* S8b — after a single-bottle wine snap, one quiet line toward
            the shelf shot (dismissible, at most 3 times). */}
        {canClaimHaul && (
          <div className="mt-2 px-1 text-right">
            <button
              type="button"
              onClick={() => setHaulOpen(true)}
              className="text-[13px] text-blue-300 sm:text-[#1E3A8A] hover:underline"
            >
              I bought these
            </button>
          </div>
        )}
        {wineMeta?.scene === "single" && (
          <QuietTip storageKey="shelf-after-single" text={SINGLE_BOTTLE_TIP} className="mt-3 px-1" />
        )}

        {/* S8b — the go-to, spotted on this shelf. */}
        {wineMeta?.favoriteHere && (
          <div className="mt-3 rounded-2xl border border-amber-300 bg-white p-3 text-[15px] text-gray-900 shadow-sm">
            <Star size={16} className="mr-1.5 inline-block -mt-0.5 fill-amber-400 text-amber-500" />
            Your {shortWineName(wineMeta.favoriteHere.name)} is here
            {wineMeta.favoriteHere.price != null
              ? `, $${wineMeta.favoriteHere.price.toFixed(2)}.`
              : " on this shelf."}
          </div>
        )}

        {/* THE TRAIL — the user's decided keeps, compact, directly under
            the anchor and above the mode pills. Cross-mode: a keep from
            any list stays visible while browsing the others. Tapping a
            row expands it in place to a full RekCard; trail cards never
            get `swipeable`, so keep-protection is structural. */}
        {trail.length > 0 && (
          <RekTrail>
            {trail.map((entry) => (
              <TrailRow
                key={entry.rek.name}
                title={entry.rek.name}
                hint={mltShort(entry.rek)}
                thumbed={thumbSignals[entry.rek.name] === "like"}
                saved={!!savedNames[entry.rek.name]}
                titleHref={titleLinkFor(entry.rek.name, entry.rek.category)}
                trailing={
                  /* Compact chain affordance — a trail chain is double-
                     weighted (verdict + pursuit). Health/medical: none. */
                  anchorIsHealthMedical ? undefined : (
                    <button
                      type="button"
                      aria-label="More like this"
                      title="More like this"
                      onClick={() => handleChainTrail(entry)}
                      className="p-1 rounded-full border border-gray-300 text-gray-500 hover:border-[#2D5AB5] hover:text-[#2D5AB5] transition"
                    >
                      <Plus size={14} strokeWidth={1.8} />
                    </button>
                  )
                }
              >
                <RekCard
                  layout={d2 ? "d2" : undefined}
                  poster={d2 ? posterFor(entry.rek.name) : undefined}
                  factsLine={d2 ? (anchorIsWine ? wineLineFor(entry.rek.wine) : factsLineFor(entry.rek.name, false, entry.rek.author)) : undefined}
                  title={entry.rek.name}
                  year={entry.rek.year ?? undefined}
                  short={mltShort(entry.rek)}
                  long={entry.rek.long || undefined}
                  detailsOpen={openRek === entry.rek.name}
                  onToggleDetails={() => {
                    if (openRek !== entry.rek.name) noteOpened(entry.rek);
                    setOpenRek((cur) =>
                      cur === entry.rek.name ? null : entry.rek.name
                    );
                  }}
                  titleHref={titleLinkFor(entry.rek.name, entry.rek.category)}
                  thumbSignal={thumbSignals[entry.rek.name] ?? null}
                  saved={!!savedNames[entry.rek.name]}
                  onThumbUp={() =>
                    toggleThumb(entry.rek.name, "like", entry.rek.category)
                  }
                  onThumbDown={() =>
                    d2 ? d2NotForMeTrail(entry) : handleDislikeFromTrail(entry.rek.name, entry.rek.category)
                  }
                  onSave={() =>
                    d2
                      ? d2Save(entry.rek.name, entry.rek.category, entry.rek.year)
                      : handleSave(entry.rek.name, entry.rek.category)
                  }
                  shareSlot={rekShare(entry.rek, entry.mode)}
                  watchedSlot={
                    d2
                      ? d2WatchedFor(entry.rek.name, entry.rek.year, entry.rek.category)
                      : watchedFor(entry.rek.name, entry.rek.year, entry.rek.category)
                  }
                  dimmed={watchedOn(entry.rek.name, entry.rek.category)}
                  infoSlot={wineFactsFor(entry.rek)}
                  shortLead={wineLead(entry.rek) ?? mltLead(entry.rek)}
                  starSlot={
                    entry.rek.wine || anchorIsWine || goToCategoryFor(entry.rek.category)
                      ? starFor(entry.rek.name, entry.rek.description, entry.rek.wine ?? null, entry.rek.category)
                      : undefined
                  }
                  /* Media reks carry their verbs into the trail; recipe
                     push-through keeps its ORIGIN mode. RIGHT = chain. */
                  verbLeft={
                    anchorIsMedia ? (
                      <TrailerVerb name={entry.rek.name} />
                    ) : undefined
                  }
                  verbMiddle={
                    anchorIsMedia ? (
                      <WhereToWatchVerb name={entry.rek.name} />
                    ) : entry.mode === "uses" && usesGetRecipes ? (
                      recipeButton(entry.rek.name)
                    ) : undefined
                  }
                  verbRight={
                    anchorIsHealthMedical ? undefined : (
                      <button
                        onClick={() => handleChainTrail(entry)}
                        className="hover:underline"
                      >
                        + More like this
                      </button>
                    )
                  }
                />
              </TrailRow>
            ))}
          </RekTrail>
        )}
      </div>

      {/* Ranked reks — no header; the mode pills are the section separator */}
      <div className="w-full max-w-xl mt-5">
        {/* The one chain-failure voice — auto-dismissed on the next
            successful chain and on every new snap. */}
        {chainError && (
          <div className="bg-white border border-amber-300 rounded-2xl p-4 shadow-sm mb-3">
            <div className="text-sm text-gray-800">{chainError}</div>
          </div>
        )}
        {/* Mode toggle — all three lists are preloaded, so this is instant.
            Health anchors get no toggle at all: their only list is Similar,
            and a row with one pill is not a choice. */}
        {showModePills && (
        <div className="flex justify-center gap-2 mb-3">
          {MODE_TABS.map(({ mode, label }) => {
            const active = mode === activeMode;
            return (
              <button
                key={mode}
                onClick={() => switchMode(mode)}
                aria-pressed={active}
                className={[
                  "px-3 py-1.5 rounded-full text-sm border transition-colors",
                  active
                    ? "bg-[#2D5AB5] border-[#2D5AB5] text-white"
                    : "bg-white border-gray-300 text-gray-600 hover:border-[#2D5AB5] hover:text-[#2D5AB5]",
                ].join(" ")}
              >
                {label}
              </button>
            );
          })}
        </div>
        )}

        {/* S8b — price chips on a wine snap's Similar list. Same bubble as
            the mood chips; one tap re-runs in that range, a second tap on
            the lit chip clears it. With no chip the reks sit within ±35%
            of the anchor's price, said in one quiet line. */}
        {wineMeta && wineMeta.scene !== "haul" && activeMode === "similar" && (
          <div className="mb-3">
            <div
              className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1"
              style={{ scrollbarWidth: "thin" }}
              aria-label="Price"
            >
              {PRICE_CHIPS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handlePriceChip(c.id)}
                  aria-pressed={priceChip === c.id}
                  className={[
                    "shrink-0 rounded-full border px-3 py-1.5 text-[13px] transition-colors",
                    priceChip === c.id
                      ? "border-[#2D5AB5] bg-[#2D5AB5]/5 text-[#2D5AB5]"
                      : "border-gray-300 bg-white text-gray-800 hover:border-gray-400",
                  ].join(" ")}
                >
                  {c.label}
                </button>
              ))}
            </div>
            {!priceChip && wineBand && !askTop && (
              <div className="mt-1 px-1 text-[12px] text-gray-300 sm:text-gray-600">
                Near the price of this bottle: ${wineBand.min}–${wineBand.max}
              </div>
            )}
          </div>
        )}

        {/* S31 — Movies/TV More like this: "Compare to [Title] ☐". */}
        {mediaMlt.active && !anchorIsHealthMedical && (
          <div
            className="mb-3 flex items-center gap-2"
            data-testid="mlt-compare-row"
            data-lines-pending={mediaMlt.pending || undefined}
          >
            {mediaMlt.row}
          </div>
        )}

        {/* S26b — wine's Compare to row (board W1): "Your 5 from this
            shelf" on a shelf snap, and the movie header's own button and
            chips on the right. */}
        {wineCompareOn && !anchorIsHealthMedical && (
          <div className="mb-3 flex items-center gap-2" data-testid="wine-compare-row">
            {shelfTop && (
              <span className="text-[13px] font-medium text-gray-300 sm:text-gray-600">Your 5 from this shelf</span>
            )}
            <CompareHeader
              refs={wineRefs.map((r) => ({ name: shortWineName(r.name) }))}
              pendingName={winePending ? shortWineName(winePending.name) : undefined}
              onOpen={() => {
                if (chainBusyRef.current) return;
                // S31 — checking the bottle turns on the lines the server
                // already wrote against it: no re-run.
                // S40 — Compare to switched on: counted, category only.
                if (!wineRefs.length && winePending) sendMeasure({ event: "compare_on", category: "wine" });
                if (!wineRefs.length && winePending) {
                  wineRefsRef.current = [winePending];
                  setWineRefs([winePending]);
                  return;
                }
                setWineSheetOpen(true);
              }}
              onRemove={(short) => applyWineRefs(wineRefs.filter((r) => shortWineName(r.name) !== short))}
            />
          </div>
        )}

        <div className="space-y-3">
          {/* S1.5 — honest-short. The photo was read, the anchor is right
              above, and every neighbour the model offered turned out not
              to exist. Plain voice (machinery, not Reks Ray) standing
              exactly where the five cards would have been — the charter's
              honest-short over canned-full, made visible. */}
          {(result.notice || lateNotice) &&
            !reksPending &&
            (lists?.[activeMode] ?? []).length === 0 && (
            <div className="bg-white border border-amber-300 rounded-2xl p-4 shadow-sm">
              <div className="text-sm text-gray-900">{result.notice || lateNotice}</div>
            </div>
          )}

          {/* The frontier — five full, unmarked candidates still being
              judged. The plain wrapper div carries the DOM handle the
              scroll-compensated migration commit measures against; all
              card animation stays transform/opacity on the RekCard so
              the wrapper's layout only ever changes inside that commit. */}
          {(lists?.[activeMode] ?? []).map((rek) => (
            <div
              key={rek.name}
              ref={(el) => {
                if (el) cardEls.current.set(rek.name, el);
                else cardEls.current.delete(rek.name);
              }}
            >
              <RekCard
                layout={d2 ? "d2" : undefined}
                poster={d2 ? posterFor(rek.name) : undefined}
                factsLine={d2 ? (anchorIsWine ? wineLineFor(rek.wine) : factsLineFor(rek.name, false, rek.author)) : undefined}
                // S18b — swipe left = Not for me, right = Save for later.
                onSwipeLeft={d2 ? () => d2NotForMe(rek) : undefined}
                onSwipeRight={d2 ? () => d2Save(rek.name, rek.category, rek.year) : undefined}
                title={rek.name}
                year={rek.year ?? undefined}
                rank={rek.rank}
                short={mltShort(rek)}
                long={rek.long || undefined}
                detailsOpen={openRek === rek.name}
                onToggleDetails={() => {
                  if (openRek !== rek.name) noteOpened(rek);
                  setOpenRek((cur) => (cur === rek.name ? null : rek.name));
                }}
                titleHref={titleLinkFor(rek.name, rek.category)}
                // Swipe grammar (touch only): a committed swipe in either
                // direction dismisses + backfills (thumbs-down). Liked or
                // saved cards don't arm. The anchor card above never gets
                // swipeable — it never dismisses.
                swipeable={!d2}
                thumbSignal={thumbSignals[rek.name] ?? null}
                saved={!!savedNames[rek.name]}
                onThumbUp={() => toggleThumb(rek.name, "like", rek.category)}
                onThumbDown={() => (d2 ? d2NotForMe(rek) : handleDislikeRek(rek))}
                onSave={() => (d2 ? d2Save(rek.name, rek.category, rek.year) : handleSave(rek.name, rek.category))}
                shareSlot={rekShare(rek, activeMode)}
                watchedSlot={
                  d2 ? d2WatchedFor(rek.name, rek.year, rek.category, rek) : watchedFor(rek.name, rek.year, rek.category)
                }
                dimmed={watchedOn(rek.name, rek.category)}
                infoSlot={wineFactsFor(rek)}
                shortLead={wineLead(rek) ?? mltLead(rek)}
                starSlot={
                  rek.wine || anchorIsWine || goToCategoryFor(rek.category)
                    ? starFor(rek.name, rek.description, rek.wine ?? null, rek.category)
                    : undefined
                }
                className={[
                  "transition-all duration-300 ease-out motion-reduce:transition-none",
                  migrating === rek.name
                    ? "opacity-0 -translate-y-2 scale-[0.97]" // graduating up to the trail
                    : entering === rek.name
                    ? "opacity-0 -translate-y-2" // dropping back in from the trail
                    : exiting === rek.name
                    ? "opacity-0 translate-x-3 scale-[0.97]" // dismissed sideways
                    : "opacity-100",
                ].join(" ")}
                /* Media anchors give every rek card always-visible media
                   verbs (the reks ARE movies/shows); otherwise the only
                   completion verb is uses-mode recipe push-through, in the
                   MIDDLE zone. RIGHT = "+ More like this" — the chain:
                   graduate this card and extrapolate its direction. */
                verbLeft={
                  anchorIsMedia ? <TrailerVerb name={rek.name} /> : undefined
                }
                verbMiddle={
                  anchorIsMedia ? (
                    <WhereToWatchVerb name={rek.name} />
                  ) : activeMode === "uses" && usesGetRecipes ? (
                    recipeButton(rek.name)
                  ) : undefined
                }
                verbRight={
                  anchorIsHealthMedical ? undefined : (
                    <button
                      onClick={() => handleChainRek(rek)}
                      className="hover:underline"
                    >
                      + More like this
                    </button>
                  )
                }
              />
            </div>
          ))}
          {/* Chain regeneration: the visible list re-rolls in place — the
              same five-skeleton wait treatment as a fresh generation.
              Renders only on the chaining mode's list, so pill flips
              mid-chain still show the other lists intact. */}
          {(chainingMode === activeMode ||
            (reksPending && !lateReks?.grows && (lists?.[activeMode] ?? []).length === 0)) && (
            <RekSkeleton label="Reks Ray™ is finding your reks…" count={5} />
          )}
          {/* One inline pulse per in-flight backfill for the visible mode —
              same single-slot swap pattern as the search lane. */}
          {/* S49 — the rest of a set that is still being written. */}
          {!!lateReks?.grows &&
            reksPending &&
            growEpochRef.current === listEpochRef.current.similar &&
            Array.from({ length: Math.max(0, 5 - lateReks.reks.length) }).map((_, i) => <RekSkeletonCard key={`coming-${i}`} />)}
          {Array.from({ length: pending[activeMode] }).map((_, i) => (
            <RekSkeletonCard key={`backfill-${i}`} />
          ))}
        </div>
      </div>

      {after && <div className="mt-4 w-full max-w-xl">{after}</div>}

      {!limitReached && !askTop && (
        <button
          onClick={() => onSnapAgain?.()}
          className="mt-6 px-4 py-2 rounded-xl text-sm border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 flex items-center gap-1.5"
        >
          <Camera size={16} />
          Snap another
        </button>
      )}
      {wineSheetOpen && wineCompareOn && (
        <WineCompareSheet
          shelf={wineMeta?.shelfSnap ? wineMeta.shelf : null}
          applied={wineRefs}
          tasteFor={tasteFor}
          color={wineColorOf(result.detected_item.name, result.detected_item.category, result.detected_item.description)}
          onClose={() => setWineSheetOpen(false)}
          onDone={(next) => {
            const key = (l: WineRef[]) => l.map((r) => r.name.trim().toLowerCase()).join("|");
            if (key(next) !== key(wineRefs)) applyWineRefs(next);
            else setWineSheetOpen(false);
          }}
        />
      )}
      {d2 ? (
        <UndoToast label={toast?.label ?? null} onUndo={() => toast?.undo()} />
      ) : (
        <WatchedToast item={watched.toast} onUndo={watched.undo} />
      )}
    </div>
  );
};

export default RekSnapResults;
