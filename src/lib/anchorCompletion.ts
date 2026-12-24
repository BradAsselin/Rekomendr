// src/lib/anchorCompletion.ts — server-only.
// S2: the lazy long completion (blueprint Q5, decided option (i), #19).
//
// A snapshot minted from a collapsed anchor has no long tier. When its
// owner SHARES it, the long is generated here, server-side, from the
// row's OWN fields — fields that were token-attested at mint, so no
// client input reaches the prompt — and written once:
//   UPDATE ... SET long_description = $1 WHERE id = $2 AND long_description IS NULL
// Two completions racing each other both run; the IS NULL guard means
// only one lands.
//
// Kept OUT of anchorSnapshots.ts on purpose: the public page and the OG
// image import that file, and neither may ever import a model client.
// Generation happens only on an owner's action, never on a public read.
if (typeof window !== "undefined") {
  throw new Error("anchorCompletion.ts was imported in a browser bundle.");
}
import { createHash } from "crypto";
import { ANCHOR_DETAIL_PROMPT, ANCHOR_DETAIL_SCHEMA } from "./anchorDetailPrompt";
import { writeBookLong } from "./bookVoice";
import { MEDIA_CATEGORIES } from "./categoryGates";
import { goToCategoryFor } from "./goToCategory";
import { jsonText, llmCall } from "./llm";
import { isProductionRuntime } from "./envCheck";
import {
  LIMITS,
  isHealthCategory,
  reasonForDbError,
  type SnapshotRow,
} from "./anchorSnapshots";
import type { SupabaseClient } from "@supabase/supabase-js";

export type CompletionOutcome =
  | "completed"
  | "already_rich"
  | "synopsis_only"
  | "health_skipped"
  | "generation_failed"
  | "db_error";

export async function completeLongIfMissing(
  store: SupabaseClient,
  row: Pick<
    SnapshotRow,
    "id" | "item_name" | "item_category" | "short_description" | "long_description"
  >
): Promise<CompletionOutcome> {
  if (row.long_description) return "already_rich";

  // CATCH 2 — THE FIFTH TWIN (verbatim requirement, #19). The category was
  // token-verified at mint; it is re-checked against the CURRENT list, so
  // a word added to the wall after the save still stops the generation.
  if (isHealthCategory(row.item_category)) {
    console.warn("[snapshot-completion] health category — skipped", { id: row.id });
    return "health_skipped";
  }

  // S48 (Brad, 2026-12-24: "have tv drop the old style writing") — a movie
  // or show card is its synopsis; nothing is written under it. Cards sent
  // before this keep what they were sent with (§2.13).
  if (MEDIA_CATEGORIES.has(row.item_category.trim().toLowerCase())) return "synopsis_only";

  // Charter §3.7 — a new generation site gets a dev-only fingerprint. The
  // search-lane markers don't apply to this prompt; its identity does: the
  // hash must equal the "Show details" prompt's (d500c0cf5cf5…), which is
  // the proof the completion reads in the same voice.
  if (!isProductionRuntime()) {
    console.log("[prompt-diag] snapshot-completion", {
      promptSha: createHash("sha256").update(ANCHOR_DETAIL_PROMPT, "utf8").digest("hex").slice(0, 12),
      promptChars: ANCHOR_DETAIL_PROMPT.length,
    });
  }

  let long: string | null = null;
  try {
    // S46 — a book's long, as "Show details" now writes it.
    if (goToCategoryFor(row.item_category) === "books") {
      long = (await writeBookLong(row.item_name, row.short_description))?.slice(0, LIMITS.long) ?? null;
    } else {
      // Same step, model and settings as the user's own "Show details" tap
      // (handleAnchorDetail in /api/reksnap) — the same prompt, byte for
      // byte, so a completed snapshot reads like the one they'd have seen.
      const completion = await llmCall({
        step: "detail",
        temperature: 0.7,
        maxTokens: 300,
        system: ANCHOR_DETAIL_PROMPT,
        user:
          `Item: ${row.item_name}\n` +
          (row.item_category ? `Category: ${row.item_category}\n` : "") +
          `Its displayed profile: ${row.short_description}`,
        schema: ANCHOR_DETAIL_SCHEMA,
      });
      const parsed = JSON.parse(jsonText(completion.text));
      if (typeof parsed?.long === "string" && parsed.long.trim()) {
        long = parsed.long.trim().slice(0, LIMITS.long);
      }
    }
  } catch (err) {
    console.warn("[snapshot-completion] generation failed — row stays short-only", {
      id: row.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return "generation_failed";
  }
  if (!long) {
    console.warn("[snapshot-completion] empty generation — row stays short-only", {
      id: row.id,
    });
    return "generation_failed";
  }

  const { error } = await store
    .from("anchor_snapshots")
    .update({ long_description: long })
    .eq("id", row.id)
    .is("long_description", null);
  if (error) {
    console.warn("[snapshot-completion] write failed", {
      id: row.id,
      reason: reasonForDbError(error),
      code: error.code,
    });
    return "db_error";
  }
  console.info("[snapshot-completion] ok", { id: row.id });
  return "completed";
}
