// src/lib/wineAsk.ts — S49 (Brad, 2026-12-28: "Meursault" typed on the
// Wine bar came back on "a holdover from a much earlier build"). Pure, both
// bundles.
//
// A wine ASK is wine wanted in words that name no one bottle: a place, a
// grape, a style, a meal, a mood, or the style chips. S3.0 sent only a named
// bottle to the wine engine; every other wine search kept the first search
// screen (thumbs, "Your shortlist", no price, no taste bars, no Share). An
// ask now runs on the wine engine too and lands on the same cards, under a
// header with the person's words instead of a bottle.

import { bandFor, PRICE_CHIPS, type PriceBand, type PriceChip } from "./wineShelf";

export type WineAsk = {
  // The person's words ("" for a chip search).
  text: string;
  // The chips in force, in words, with the vibe's own meaning.
  style: string | null;
  // What the header says: the words in quotes, or the chips.
  label: string;
  // Wines this person liked before: a hint, never the ask.
  liked: string[];
};

const MAX_SPLURGE = 400;
const exactly = (min: number, max: number): PriceBand => {
  const chip = PRICE_CHIPS.find((c) => c.min === min && c.max === max);
  return { min, max, chip: chip?.id ?? null };
};

// "dry white under $20" → a price the picks are held to. Only plain money
// talk counts; "under 5 years old" and "12% or less" say nothing of price.
export function priceFromWords(raw: string): PriceBand | null {
  const t = (raw || "").toLowerCase().replace(/,/g, "");
  const ok = (n: number) => Number.isFinite(n) && n >= 5 && n <= 2000;
  const range = t.match(/\$\s?(\d+)\s*(?:-|–|to|and)\s*\$?\s?(\d+)/) ?? t.match(/\b(\d+)\s*(?:-|–|to)\s*(\d+)\s*(?:dollars|bucks)/);
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])];
    if (ok(a) && ok(b) && a < b) return exactly(a, b);
  }
  const cap =
    // A regex literal on purpose: built from a template string, the
    // production minifier turned its word boundary into a backspace (S49).
    t.match(/\b(?:under|below|less than|up to|no more than|cheaper than)\s*\$?\s?(\d+)\b(?!\s*(?:%|percent|years?|yrs?|calories|cal\b|abv|people|guests|minutes|bottles?))/) ??
    t.match(/\$\s?(\d+)\s*(?:or less|or under|max\b|tops\b)/);
  if (cap && ok(Number(cap[1]))) return exactly(0, Number(cap[1]));
  const floor = t.match(/\b(?:over|above|more than|at least)\s*\$\s?(\d+)/);
  if (floor && ok(Number(floor[1]))) return exactly(Number(floor[1]), Math.max(MAX_SPLURGE, Number(floor[1]) * 3));
  const near = t.match(/\b(?:around|about|near|roughly)\s*\$\s?(\d+)/) ?? t.match(/\$\s?(\d+)\b/);
  if (near && ok(Number(near[1]))) return bandFor(Number(near[1]), null);
  return null;
}

// A tapped (or spoken) price wins over the words.
export const askBand = (text: string, chip: PriceChip | null): PriceBand | null => bandFor(null, chip) ?? priceFromWords(text);

const line = (v: unknown, cap: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, cap) : "");

export function cleanWineAsk(raw: unknown): WineAsk | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const text = line(r.text, 200);
  const style = line(r.style, 300) || null;
  const label = line(r.label, 220);
  if (!text && !style && !label) return null;
  return {
    text,
    style,
    label: label || text || style || "",
    liked: (Array.isArray(r.liked) ? r.liked : []).map((n) => line(n, 120)).filter(Boolean).slice(-12),
  };
}
