#!/usr/bin/env node
/* S45 (Brad, 2026-12-24), in the browser: an AI search's cards go up as
 * they are written. Every API is answered here (the AI reply is streamed
 * by a stand-in fetch, one pick every GAP ms). No AI spend, no writes.
 * Run: node scripts/pw-s45-stream.cjs [baseUrl]   (PW_CHROME = a browser path, SHOT = a folder, both optional) */
const { chromium } = require("playwright");
const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const GAP = 700;
let passed = 0;
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passed++ : failed++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)}, expected ${JSON.stringify(want)})`}`);
};

async function open(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block",
    extraHTTPHeaders: BYPASS ? { "x-vercel-protection-bypass": BYPASS, "x-vercel-set-bypass-cookie": "true" } : {},
  });
  await ctx.addInitScript((GAP) => {
    localStorage.setItem("rekomendr.client_id", "anon_agent_s45_pw");
    localStorage.setItem("rekomendr.sender_name_asked", "1");
    const real = window.fetch.bind(window);
    window.__asks = [];
    window.fetch = async (url, init) => {
      if (!String(url).endsWith("/api/openai")) return real(url, init);
      const body = JSON.parse(init.body);
      const recall = body.prompt.includes("THIS IS THE RECALL SLOT");
      const n = window.__asks.length;
      const ask = { recall, backfill: body.prompt.includes("Backfill request after thumbs action"), seeded: body.prompt.includes("Seed title:"), sent: 0, cancelled: false };
      window.__asks.push(ask);
      const it = (t) => ({ title: t, year: 2015, short: `Line for ${t}.`, long: "More.", genre: "Sea", vibeTags: [] });
      if (ask.backfill) {
        await new Promise((r) => setTimeout(r, 200));
        // S52: a book's replacement streams too.
        return new Response(JSON.stringify({ type: "item", item: it(`Swap ${n}`) }) + '\n{"type":"done"}\n', { headers: { "content-type": "application/x-ndjson" } });
      }
      const name = recall ? "Recall" : ask.seeded ? "Like" : "Pick";
      const enc = new TextEncoder();
      return new Response(new ReadableStream({
        async start(c) {
          for (let i = 1; i <= 12 && !ask.cancelled; i++) {
            await new Promise((r) => setTimeout(r, recall ? 50 : GAP));
            if (ask.cancelled) return;
            c.enqueue(enc.encode(JSON.stringify({ type: "item", item: it(`${name} ${n}-${i}`) }) + "\n"));
            ask.sent++;
          }
          c.enqueue(enc.encode('{"type":"done"}\n'));
          c.close();
        },
        cancel() { ask.cancelled = true; },
      }), { headers: { "content-type": "application/x-ndjson" } });
    };
  }, GAP);
  const page = await ctx.newPage();
  const log = { measured: [], covers: 0 };
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const body = JSON.parse(route.request().postData() || "{}");
    const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/api/signals" && body.event === "search") log.measured.push({ origin: body.origin, picks: body.picks, ms: body.ms });
    if (p === "/api/covers") { log.covers++; return json({ ok: true, covers: body.items.map((i) => ({ title: i.title, coverUrl: null, author: "Someone" })) }); }
    if (p === "/api/reksnap" && body.typed) return json({ anchor: null });
    if (p === "/api/prefs") return json({ ok: true, likedTitles: [], dislikedTitles: [], watchedTitles: [], shortlist: [] });
    return json({ ok: true });
  });
  await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 120000 });
  const sel = page.locator("select").first();
  if (await sel.count()) await sel.selectOption({ label: "Books" });
  else {
    await page.getByRole("button", { name: /^(Movies|TV|TV Shows|Books|Wine)$/ }).first().click();
    await page.getByText("Books", { exact: true }).last().click();
  }
  const box = page.locator("input[type=text], input[type=search], input:not([type])").first();
  await box.fill("books about the sea");
  await box.press("Enter");
  return { ctx, page, log };
}
const titles = (page) => page.evaluate(() => [...new Set(document.body.innerText.match(/\b(?:Pick|Recall|Like|Swap) \d+-?\d*/g) || [])]);
const coming = (page) => page.getByTestId("rek-coming").count();
const up = (page, t) => page.getByText(t, { exact: false }).first().waitFor({ timeout: 15000 });
const settled = (page) => page.waitForFunction(() => !document.querySelector("[data-testid=rek-coming]") && !document.querySelector(".animate-pulse"), null, { timeout: 20000 });

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ["--no-sandbox"] } : {});
  console.log("\nA slow search");
  {
    const { ctx, page, log } = await open(browser);
    const t0 = Date.now();
    await up(page, "Pick 1-1");
    const first = Date.now() - t0;
    check("the first card is up while four places still pulse", [await titles(page), await coming(page)], [["Pick 1-1"], 4]);
    const y1 = (await page.getByText("Pick 1-1").first().boundingBox()).y;
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/s45-first.png` });
    await settled(page);
    const all = Date.now() - t0;
    const set = await titles(page);
    check("five, the recall card third, no pulse left", [set, await coming(page)], [["Pick 1-1", "Pick 1-2", "Recall 0-1", "Pick 1-3", "Pick 1-4"], 0]);
    check("the first card never moved", Math.abs((await page.getByText("Pick 1-1").first().boundingBox()).y - y1) < 2, true);
    check("the generation stopped at what it needed", await page.evaluate(() => window.__asks.map((a) => [a.recall, a.sent <= 5])), [[true, true], [false, true]]);
    check("counted once, as five, with the whole wait", [log.measured.length, log.measured[0]?.picks, log.measured[0]?.ms >= 4 * GAP - 200], [1, 5, true]);
    console.log(`        first card ${first} ms, all five ${all} ms`);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/s45-five.png` });
    await ctx.close();
  }
  console.log("\nTapping while cards land");
  {
    const { ctx, page } = await open(browser);
    await up(page, "Pick 1-1");
    await page.getByRole("button", { name: /not for me|dismiss|thumbs down/i }).first().click();
    await up(page, "Pick 1-4");
    await up(page, "Swap 2");
    await settled(page);
    const set = await titles(page);
    check("a dismissed card is replaced once: five, none twice", [set.includes("Pick 1-1"), set.length, set.includes("Swap 2")], [false, 5, true]);
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open(browser);
    await up(page, "Pick 1-1");
    await page.getByRole("button", { name: "+ More like this" }).first().click();
    await up(page, "Like 2-1");
    const open1 = await coming(page);
    await page.waitForTimeout(GAP * 5);
    await settled(page);
    const set = (await titles(page)).filter((t) => !t.startsWith("Pick 1-1"));
    check("More like this on the first card: its five only, the old search's late cards never join", [set, open1 > 0], [["Like 2-1", "Like 2-2", "Like 2-3", "Like 2-4", "Like 2-5"], true]);
    check("…and its wait is timed", log.measured.filter((m) => m.origin === "mlt").map((m) => [m.picks, m.ms >= 4 * GAP]), [[5, true]]);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser);
    await up(page, "Pick 1-2");
    const box = page.locator("input[type=text], input[type=search], input:not([type])").first();
    await box.fill("books about bees");
    await box.press("Enter");
    await up(page, "Pick 3-1");
    await settled(page);
    const set = await titles(page);
    check("a new search takes over; nothing from the first one follows", [set.filter((t) => t.startsWith("Pick 1-")).length, set.length], [0, 5]);
    check("…and the first one was stopped", await page.evaluate(() => window.__asks.filter((a) => !a.recall)[0].cancelled), true);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
