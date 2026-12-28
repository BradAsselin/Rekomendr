#!/usr/bin/env node
/* S48 (Brad, 2026-12-24), in the browser at phone width — the TV lane beside
 * Movies and Books:
 *  1. a show typed by name lands as the card, its five below, with no
 *     "Show details" (the old-style paragraph), Compare to unchecked;
 *  2. "ted laso" and "curb" open the show the mood parse read;
 *  3. "books about the sea" on TV or Movies searches Books and moves the
 *     bar; "a show about cooking" on Movies moves it to TV; "scary movies"
 *     on Books moves it to Movies; a title is never taken for a request;
 *  4. TV chips paint five with their facts; More like this and Not for me
 *     work on a TV card;
 *  5. sharing a show writes nothing under it.
 * No AI spend, no writes: every API is answered here.
 * Run: node scripts/pw-s48-tv.cjs [baseUrl]   (PW_CHROME = a browser path, optional) */
const { chromium } = require("playwright");
const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
let passed = 0;
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passed++ : failed++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)}, expected ${JSON.stringify(want)})`}`);
};
const TOKEN = { sig: "x".repeat(43), issued_at: Date.now() };
const SYN = "An American coach is hired to run an English soccer club he knows nothing about. He wins people over before he wins games.";
const show = (name, id, kind = "tv") => ({
  anchor: {
    detected_item: { name, description: SYN, category: kind === "tv" ? "tv" : "movies", year: 2020 }, detected_item_token: TOKEN, mode: "similar",
    results: { similar: [], uses: [], alternatives: [] },
    media: { kind, id, trailerUrl: "https://www.youtube.com/watch?v=x", watch: { link: "https://t.test", stream: [{ name: "Apple TV", url: "https://t.test" }], rentBuy: [] }, availability: null },
  },
});
const TITLES = { "ted lasso": ["Ted Lasso", 97546], "the bear": ["The Bear", 136315] };
const MISSPELT = { "ted laso": ["Ted Lasso", 97546], curb: ["Curb Your Enthusiasm", 4546] };
const FIVE = ["Shrinking", "Abbott Elementary", "Schitt's Creek", "Parks and Recreation", "Trying"];

async function open(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block",
    extraHTTPHeaders: BYPASS ? { "x-vercel-protection-bypass": BYPASS, "x-vercel-set-bypass-cookie": "true" } : {},
  });
  await ctx.addInitScript(`localStorage.setItem("rekomendr.client_id", "anon_agent_s48_pw"); localStorage.setItem("rekomendr.sender_name_asked", "1");`);
  const page = await ctx.newPage();
  const log = { resolve: [], open: [], reks: [], prompts: [], slots: [], typed: [], share: [], signals: [], detail: 0, errors: [] };
  page.on("pageerror", (e) => log.errors.push(e.message));
  await page.route("**/image.tmdb.org/**", (r) => r.abort());
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const body = JSON.parse(route.request().postData() || "{}");
    const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/api/prefs") return json({ likedTitles: [], dislikedTitles: [], watchedTitles: [], shortlist: [] });
    if (p === "/api/anchor") {
      if (body.action === "resolve") {
        log.resolve.push([body.category, body.text]);
        const t = TITLES[body.text.toLowerCase()];
        return json(t ? show(...t) : { anchor: null });
      }
      if (body.action === "open") { log.open.push([body.kind, body.id, body.name]); return json(show(body.name, body.id, body.kind)); }
      if (body.action === "reks") { log.reks.push([body.kind, body.id, body.mlt ?? false]); return json({ reks: FIVE.map((n, i) => ({ name: n, description: `${n}, on its own terms.`, long: "Full synopsis.", category: "tv", year: 2020, rank: i + 1, token: TOKEN })) }); }
    }
    if (p === "/api/mood") {
      const m = MISSPELT[body.transcript.toLowerCase()];
      const cat = /show|series/.test(body.transcript) ? "TV Shows" : /movie/.test(body.transcript) ? "Movies" : body.barCategory;
      return json({ ok: true, moodId: null, transcript: body.transcript, category: cat, lane: null, refiner: null, keywords: [], unresolved: [], goTo: m ? { name: m[0], starred: false, tmdbKind: "tv", tmdbId: m[1] } : null, isTitle: !!m, price: null, mapped: !!m, closest: [] });
    }
    if (p === "/api/slots") {
      log.slots.push([body.category, body.lane, body.count ?? 5]);
      const list = body.count === 1 ? ["Fresh Swap"] : ["Slot One", "Slot Two", "Slot Three", "Slot Four", "Slot Five"];
      return json({ ok: true, reks: list.map((t, i) => ({ title: t, year: 2021, tmdbId: 900 + i + (body.count === 1 ? 50 : 0), kind: "tv", genreIds: [35], genre: "Comedy", slot: "pool", short: `${t} line.`, long: `${t} full synopsis.`, facts: ["2 seasons · 20 episodes", "on Hulu"], trailerUrl: null, posterPath: null })) });
    }
    if (p === "/api/reksnap") {
      if (body.anchorDetail) { log.detail++; return json({ long: "OLD STYLE PARAGRAPH", token: TOKEN }); }
      if (body.typed) { log.typed.push(body.typed.text); return json({ anchor: null }); }
    }
    if (p === "/api/openai") {
      log.prompts.push(body.prompt);
      return json(["Pick One", "Pick Two", "Pick Three", "Pick Four", "Pick Five"].map((t) => ({ title: t, year: 2015, short: `Line for ${t}.`, long: "x", genre: "Sea", vibeTags: [] })));
    }
    if (p === "/api/verify/titles") return json({ enabled: true, verdicts: (body.items ?? body.titles ?? []).map((t) => ({ title: t.title, resolved: true, tmdbId: 1, tmdbYear: t.year })) });
    if (p === "/api/save") return json({ ok: true, id: "00000000-0000-4000-8000-000000000048" });
    if (p === "/api/share") { log.share.push(body.action); return json({ ok: true, id: body.id, needsCompletion: false }); }
    if (p === "/api/signals") { log.signals.push([body.kind, body.category ?? body.itemCategory ?? null, body.action ?? body.event]); return json({ ok: true }); }
    return json({ ok: false });
  });
  await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 120000 });
  return { ctx, page, log };
}
const bar = async (page, category) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: /^(Movies|TV|TV Shows|Books|Wine)$/ }).first().click();
  await page.getByText(category, { exact: true }).last().click();
};
const barNow = (page) => page.getByRole("button", { name: /^(Movies|TV|TV Shows|Books|Wine)$/ }).first().innerText();
const type = async (page, text) => {
  const box = page.locator("input[type=text], input[type=search], input:not([type])").first();
  await box.fill(text);
  await box.press("Enter");
};
const body = (page) => page.locator("body").innerText();

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ["--no-sandbox"] } : {});
  console.log("\n1. A show typed by name");
  {
    const { ctx, page, log } = await open(browser);
    await bar(page, "TV Shows");
    await type(page, "Ted Lasso");
    await page.getByText("Shrinking").first().waitFor({ timeout: 15000 });
    const t = await body(page);
    check("the show is the card, its synopsis whole, its five below", [t.includes(SYN), t.indexOf(SYN) < t.indexOf("Shrinking"), FIVE.every((n) => t.includes(n))], [true, true, true]);
    const anchorEnd = t.indexOf("Shrinking");
    check('no "Show details" on it; the five keep theirs', [t.slice(0, anchorEnd).includes("Show details"), (t.match(/Show details/g) ?? []).length], [false, 5]);
    check("the five are asked on their own terms", log.reks, [["tv", 97546, true]]);
    check("Compare to names it, unchecked", /Compare to\s*Ted Lasso/.test(t) && !t.includes("vs. Ted Lasso"), true);
    check("where to watch and a trailer", [/Apple TV/.test(t), /Trailer/.test(t)], [true, true]);
    const gap = await page.evaluate(() => {
      const share = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Share");
      const frame = [...document.querySelectorAll("div")].find((e) => getComputedStyle(e).borderTopWidth === "3px");
      const name = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "add your name");
      const box = share.getBoundingClientRect();
      return [box.top >= frame.getBoundingClientRect().bottom, name.getBoundingClientRect().top >= frame.getBoundingClientRect().bottom, box.height >= 36];
    });
    check("Share and the name sit clear of the card's frame", gap, [true, true, true]);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-typed.png` });
    await page.getByRole("button", { name: /share/i }).first().click();
    await page.waitForTimeout(900);
    check("sharing it asks for no second paragraph", [log.share, log.detail], [["share"], 0]);
    check("no page errors", log.errors, []);
    await ctx.close();
  }
  console.log("\n2. Misspelt or cut short");
  for (const [typed, name, id] of [["ted laso", "Ted Lasso", 97546], ["curb", "Curb Your Enthusiasm", 4546]]) {
    const { ctx, page, log } = await open(browser);
    await bar(page, "TV Shows");
    await type(page, typed);
    await page.getByText("Shrinking").first().waitFor({ timeout: 15000 });
    check(`"${typed}" opens ${name}, no AI search`, [log.open, (await body(page)).includes(name), log.prompts.length], [[["tv", id, name]], true, 0]);
    await ctx.close();
  }
  console.log("\n3. The words name the category");
  for (const [from, words, to] of [["TV Shows", "books about the sea", "Books"], ["Movies", "books about the sea", "Books"], ["Wine", "a good book for the beach", "Books"], ["Movies", "a show about cooking", "TV Shows"], ["Books", "scary movies", "Movies"]]) {
    const { ctx, page, log } = await open(browser);
    if (from !== "Movies") await bar(page, from);
    await type(page, words);
    await page.getByText("Pick One").first().waitFor({ timeout: 15000 });
    const p = log.prompts[0] ?? "";
    const word = { Books: /\bbooks\b/i, "TV Shows": /\btv\b/i, Movies: /\bmovies\b/i }[to];
    check(`${from}: "${words}" → ${to}`, [await barNow(page), p.includes(words), word.test(p.split("\n").slice(0, 400).join("\n"))], [to, true, true]);
    check("   …as a search: no title check on the second bar", [log.resolve.filter(([c]) => c === to).length, to === "Books" ? log.typed.length : 0].map((n, i) => (i === 0 ? n : from === "Wine" ? n - 1 : n)), [0, 0]);
    await ctx.close();
  }
  console.log("\n4. TV chips, More like this, Not for me");
  {
    const { ctx, page, log } = await open(browser);
    await bar(page, "TV Shows");
    await page.getByRole("button", { name: "Comedy", exact: true }).first().click();
    const go = page.getByRole("button", { name: /^Go$/i });
    if (await go.count()) await go.first().click();
    await page.getByText("Slot One").first().waitFor({ timeout: 15000 });
    const t = await body(page);
    check("a chip paints five shows with seasons and where", [["Slot One", "Slot Two", "Slot Three", "Slot Four", "Slot Five"].every((n) => t.includes(n)), (t.match(/2 seasons · 20 episodes/g) ?? []).length, log.prompts.length], [true, 5, 0]);
    check("the request is TV's", log.slots[0]?.[0], "TV Shows");
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-chips.png`, fullPage: true });
    await page.getByRole("button", { name: /not for me/i }).first().click();
    await page.getByText("Fresh Swap").first().waitFor({ timeout: 15000 });
    check("Not for me is kept as a TV no, and the card is replaced", [log.signals.some(([k, c, a]) => k === "like" && c === "TV Shows" && a === "dislike"), log.slots.at(-1)?.[2]], [true, 1]);
    check("no page errors", log.errors, []);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
