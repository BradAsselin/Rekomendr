// src/lib/wineDislikes.ts — server-only. S48 (the code review): the wines
// this person said no to, from BOTH places a no is written.
//
// "Remember dislikes (e.g. Decoy) so they never return" (Brad, S8). A
// thumbs-down on a snapped or typed set lands in reksnap_signals; one on a
// style-chip set lands in user_likes. Each lane read only its own table, so
// a wine refused in one came back in the other.
//
// The newest word counts: a producer liked or saved after the no is off the
// list. Before this one slip of the thumb banned a producer for good.
if (typeof window !== "undefined") {
  throw new Error("wineDislikes.ts was imported in a browser bundle.");
}
import type { SupabaseClient } from "@supabase/supabase-js";
import { logDbError } from "./dbError";
import { isWineCategory, sameProducer } from "./wineShelf";

export type WineVerdict = { name: string; action: string; at: string };

// Newest first in the answer; one entry per disliked name.
export function standingDislikes(verdicts: WineVerdict[]): string[] {
  const newest = [...verdicts].sort((a, b) => b.at.localeCompare(a.at));
  const kept: string[] = [];
  const out: string[] = [];
  for (const v of newest) {
    const name = v.name.trim();
    if (!name) continue;
    if (v.action !== "dislike") kept.push(name);
    else if (!out.includes(name) && !kept.some((k) => sameProducer(k, name))) out.push(name);
  }
  return out;
}

const VERDICTS = ["dislike", "like", "save"];
const MAX_ROWS = 1000;

export async function loadWineDislikes(db: SupabaseClient, clientId: string): Promise<string[]> {
  const [snap, chips] = await Promise.all([
    db
      .from("reksnap_signals")
      .select("item_name, item_category, action, created_at")
      .eq("client_id", clientId)
      .in("action", VERDICTS)
      .order("created_at", { ascending: false })
      .limit(MAX_ROWS),
    db
      .from("user_likes")
      .select("title, action, created_at")
      .eq("client_id", clientId)
      .ilike("category", "wine")
      .in("action", VERDICTS)
      .order("created_at", { ascending: false })
      .limit(MAX_ROWS),
  ]);
  if (snap.error) logDbError("wine dislikes read (snap)", snap.error);
  if (chips.error) logDbError("wine dislikes read (chips)", chips.error);
  const verdicts: WineVerdict[] = [];
  for (const r of (snap.data ?? []) as any[]) {
    if (typeof r?.item_name === "string" && isWineCategory(typeof r.item_category === "string" ? r.item_category : "")) {
      verdicts.push({ name: r.item_name, action: String(r.action), at: String(r.created_at ?? "") });
    }
  }
  for (const r of (chips.data ?? []) as any[]) {
    if (typeof r?.title === "string") verdicts.push({ name: r.title, action: String(r.action), at: String(r.created_at ?? "") });
  }
  return standingDislikes(verdicts);
}
