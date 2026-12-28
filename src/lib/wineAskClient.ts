// src/lib/wineAskClient.ts — S49, client side: runs a wine ask (wineAsk.ts)
// and hands each pick over as it is written.
//
// The answer is /api/reksnap's NDJSON: { type: "rek", rek } lines, then one
// { type: "final", status, body } holding the whole set.

import { getAnonymousClientId } from "./userPrefs";
import type { WineAsk } from "./wineAsk";
import type { PriceBand, PriceChip, WineRekInfo } from "./wineShelf";

export type AskRek = {
  name: string;
  description: string;
  category?: string;
  rank: number;
  token?: { sig: string; issued_at: number };
  wine?: WineRekInfo;
};
export type AskAnswer = { reks: AskRek[]; band: PriceBand | null; notice?: string; failed?: string };

function askRek(raw: any, rank: number): AskRek | null {
  if (!raw || typeof raw.name !== "string" || !raw.name.trim()) return null;
  const t = raw.token;
  return {
    name: raw.name,
    description: typeof raw.description === "string" ? raw.description : "",
    category: typeof raw.category === "string" && raw.category ? raw.category : undefined,
    rank,
    token: t && typeof t.sig === "string" && typeof t.issued_at === "number" ? { sig: t.sig, issued_at: t.issued_at } : undefined,
    wine: raw.wine ?? undefined,
  };
}

// `onReks` gets the set as it stands after each pick; answering false (the
// person moved on) ends the read, and with it the model call. Never throws.
export async function fetchWineAsk(
  ask: WineAsk,
  opts: {
    chip: PriceChip | null;
    visit: { seen: string[]; rejected: string[]; goTo: string | null };
    onReks: (reks: AskRek[]) => boolean;
  }
): Promise<AskAnswer> {
  const reks: AskRek[] = [];
  let band: PriceBand | null = null;
  let notice: string | undefined;
  let failed: string | undefined;
  const stop = new AbortController();
  const finish = (status: number, body: any) => {
    band = body?.band ?? null;
    if (status >= 200 && status < 300) {
      const whole = (Array.isArray(body?.reks) ? body.reks : []).map((x: any, i: number) => askRek(x, i + 1)).filter(Boolean) as AskRek[];
      for (const k of whole) if (!reks.some((q) => q.name === k.name)) reks.push({ ...k, rank: reks.length + 1 });
      if (typeof body?.notice === "string" && body.notice) notice = body.notice;
    } else {
      // A named service failure carries its own plain-voice words.
      failed = typeof body?.reason === "string" && typeof body?.error === "string" ? body.error : "";
    }
  };
  const take = (raw: string) => {
    if (!raw.trim() || stop.signal.aborted) return;
    let msg: any = null;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg?.type === "rek") {
      const k = askRek(msg.rek, reks.length + 1);
      if (!k) return;
      reks.push(k);
      if (!opts.onReks([...reks])) stop.abort();
    } else if (msg?.type === "final") finish(Number(msg.status) || 500, msg.body);
  };
  try {
    const res = await fetch("/api/reksnap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stream: "ndjson",
        wineAsk: { ask, kind: "set", chip: opts.chip, clientId: getAnonymousClientId(), ...opts.visit },
      }),
      signal: stop.signal,
    });
    if (!(res.headers.get("content-type") ?? "").includes("ndjson") || !res.body) {
      finish(res.status, await res.json().catch(() => null));
    } else {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          take(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
        }
      }
      take(buf);
    }
  } catch (err) {
    if (!stop.signal.aborted) {
      console.warn("[wine-ask] broke off", { have: reks.length, error: err instanceof Error ? err.message : String(err) });
      failed = failed ?? "";
    }
  }
  return { reks, band, ...(notice ? { notice } : {}), ...(failed !== undefined ? { failed } : {}) };
}
