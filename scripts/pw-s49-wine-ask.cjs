#!/usr/bin/env node
/* S49 (Brad, 2026-12-28), in the browser at phone width — wine asked for in
 * words that name no bottle lands on the wine cards, not the first search
 * screen:
 *  1. "Meursault": the words on top, five cards one at a time, each with its
 *     price, taste bars, star and Share; no shortlist, no old card;
 *  2. a price chip, Not for me, More like this and Compare to answer the
 *     same words; a chip tapped mid-write ends the first list;
 *  3. "dry white under $20" lights its chip; a style chip runs the same way;
 *  4. Recent brings the set back without a request;
 *  5. a named bottle still opens as its own card.
 * Every API is answered here; the picks are dripped by a stand-in fetch.
 * Run: node scripts/pw-s49-wine-ask.cjs [baseUrl]   (PW_CHROME, SHOT optional) */
const { chromium } = require("playwright");
const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const GAP = 450;
let passed = 0;
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passed++ : failed++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)}, expected ${JSON.stringify(want)})`}`);
};
const SETS = {
  first: [["Louis Jadot Meursault", 70], ["Joseph Drouhin Meursault", 80], ["Louis Latour Meursault", 66], ["Domaine Matrot Meursault", 85], ["Vincent Girardin Meursault", 72]],
  chip: [["Mâcon House Villages", 18], ["Saint-Véran House Blanc", 19], ["Viré House Chardonnay", 17], ["Rully House Blanc", 19], ["Lugny House Mâcon", 14]],
  steer: [["Puligny House Montrachet", 95], ["Chassagne House Montrachet", 90], ["Rully Cuvée House", 38], ["Givry House Blanc", 36], ["Mercurey House Blanc", 41]],
};

async function open(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block",
    extraHTTPHeaders: BYPASS ? { "x-vercel-protection-bypass": BYPASS, "x-vercel-set-bypass-cookie": "true" } : {},
  });
  await ctx.addInitScript(([GAP, SETS]) => {
    localStorage.setItem("rekomendr.client_id", "anon_agent_s49_pw");
    localStorage.setItem("rekomendr.sender_name_asked", "1");
    const real = window.fetch.bind(window);
    window.__asks = [];
    const TOKEN = { sig: "x".repeat(43), issued_at: Date.now() };
    const rek = ([name, price], i, vs) => ({
      name, description: `Dry and full. ${name} sits in lemon curd and hazelnut. All cream and stone.`, category: "wine", rank: i + 1, token: TOKEN,
      wine: { price, priceSource: "estimate", onShelf: false, offShelf: false, talkerPoints: null, talkerSource: null, staffPick: false, dry: 1, body: 4, vsFavorite: vs ? "lighter, no oak" : null },
    });
    window.fetch = async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      if (!String(url).endsWith("/api/reksnap") || !body.wineAsk) return real(url, init);
      const w = body.wineAsk;
      const ask = { text: w.ask.text, style: w.ask.style, kind: w.kind, chip: w.chip, seen: w.seen, rejected: w.rejected, chained: w.chained?.name ?? null, favorite: w.favorite?.name ?? null, stream: body.stream ?? null, sent: 0, cancelled: false };
      window.__asks.push(ask);
      const list = (w.kind === "steer" ? SETS.steer : w.chip ? SETS.chip : SETS.first).map((r, i) => rek(r, i, !!w.favorite));
      const json = (b) => new Response(JSON.stringify(b), { headers: { "content-type": "application/json" } });
      if (w.kind === "backfill") { await new Promise((r) => setTimeout(r, 150)); return json({ rek: rek(["Swap House Meursault", 71], 0), band: null }); }
      const answer = { reks: list, band: w.chip ? { min: 0, max: 20, chip: w.chip } : null, reference: w.favorite ? { name: w.favorite.name, dry: 2, body: 5 } : null };
      if (body.stream !== "ndjson") { await new Promise((r) => setTimeout(r, 300)); return json(answer); }
      const enc = new TextEncoder();
      return new Response(new ReadableStream({
        async start(c) {
          for (const k of list) {
            await new Promise((r) => setTimeout(r, GAP));
            if (ask.cancelled) return;
            c.enqueue(enc.encode(JSON.stringify({ type: "rek", rek: k }) + "\n"));
            ask.sent++;
          }
          c.enqueue(enc.encode(JSON.stringify({ type: "final", status: 200, body: answer }) + "\n"));
          c.close();
        },
        cancel() { ask.cancelled = true; },
      }), { headers: { "content-type": "application/x-ndjson" } });
    };
  }, [GAP, SETS]);
  const page = await ctx.newPage();
  const log = { openai: 0, typed: [], measured: [], errors: [] };
  page.on("pageerror", (e) => log.errors.push(e.message));
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const body = JSON.parse(route.request().postData() || "{}");
    const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/api/openai") { log.openai++; return json([]); }
    if (p === "/api/signals" && body.event === "search") log.measured.push([body.origin, body.category, body.picks]);
    if (p === "/api/prefs") return json({ ok: true, likedTitles: ["Silver Oak Alexander Valley Cabernet Sauvignon"], dislikedTitles: [], watchedTitles: [], shortlist: [{ title: "Silver Oak Alexander Valley Cabernet Sauvignon", year: null, likedAt: null }] });
    if (p === "/api/reksnap" && body.typed) {
      log.typed.push(body.typed.text);
      if (!/caymus/i.test(body.typed.text)) return json({ anchor: null });
      return json({ detected_item: { name: "Caymus Cabernet Sauvignon", description: "Dry and plush.", category: "wine" }, detected_item_token: { sig: "x".repeat(43), issued_at: Date.now() }, mode: "similar",
        wine: { scene: "single", shelfSnap: false, shelf: [], anchor: { price: 90, priceSource: "estimate", dry: 2, body: 5, talkerPoints: null, talkerSource: null, staffPick: false }, band: { min: 59, max: 122, chip: null }, favoriteHere: null },
        results: { similar: [{ name: "Jordan Cabernet Sauvignon", description: "Dry.", category: "wine", rank: 1 }], uses: [], alternatives: [] } });
    }
    return json({ ok: true });
  });
  await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: /^(Movies|TV|TV Shows|Books|Wine)$/ }).first().click();
  await page.getByText("Wine", { exact: true }).last().click();
  return { ctx, page, log };
}
const type = async (page, text) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = page.locator("input[type=text], input[type=search], input:not([type])").first();
  await box.fill(text);
  await box.press("Enter");
};
const body = (page) => page.locator("body").innerText();
const asks = (page) => page.evaluate(() => window.__asks);
const names = (set) => SETS[set].map(([n]) => n);
const shown = async (page, set) => { const t = await body(page); return names(set).filter((n) => t.includes(n)).length; };
const land = (page, set) => page.getByText(names(set)[4]).first().waitFor({ timeout: 15000 });

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ["--no-sandbox"] } : {});
  console.log('\n1. "Meursault"');
  const { ctx, page, log } = await open(browser);
  await type(page, "Meursault");
  await page.getByText(names("first")[0]).first().waitFor({ timeout: 15000 });
  const early = await shown(page, "first");
  await land(page, "first");
  await page.waitForTimeout(400);
  check("the first card is up before the fifth is written", early < 5, true);
  check("all five, in order", (await body(page)).match(/[^\n]*Meursault(?= \(|$|\n)/gm)?.filter((l) => names("first").includes(l.trim())).slice(0, 5), names("first"));
  const t = await body(page);
  check("the words stand on top; no shortlist", [(await page.getByTestId("results-header").innerText()), /YOUR SHORTLIST/i.test(t)], ["“Meursault”", false]);
  check("each has a price, taste bars and Share", [(t.match(/about \$\d+/g) ?? []).length, (t.match(/approx\./g) ?? []).length, await page.getByRole("button", { name: "Share", exact: true }).count()], [5, 5, 5]);
  check("each can be the go-to (☆)", await page.getByRole("button", { name: "Make this my go-to wine" }).count(), 5);
  check("the price chips and Compare to are there, unchecked", [["Under $20", "$20–35", "$35–60", "Splurge"].every((c) => t.includes(c)), /Compare to/.test(t), /vs\. /.test(t)], [true, true, false]);
  check("nothing speaks of a bottle that isn't there", /Near the price of this bottle|Snap the shelf|I bought these/.test(t), false);
  check("the old search never ran", log.openai, 0);
  check("counted once, as a typed wine search of five", log.measured, [["typed", "wine", 5]]);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-meursault.png`, fullPage: true });

  console.log("\n2. The same words, from every button");
  await page.getByRole("button", { name: /not for me|dislike|thumbs down/i }).first().click();
  await page.getByText("Swap House Meursault").first().waitFor({ timeout: 8000 });
  let a = await asks(page);
  check("Not for me: replaced for the same words", [a.at(-1).kind, a.at(-1).text, a.at(-1).rejected.includes(names("first")[0])], ["backfill", "Meursault", true]);
  await page.getByRole("button", { name: "Under $20" }).click();
  await land(page, "chip");
  a = await asks(page);
  check("Under $20: five more, nothing shown before, never the word itself as a wine", [a.at(-1).chip, a.at(-1).text, a.at(-1).seen.includes("Louis Latour Meursault"), a.at(-1).seen.includes("Meursault")], ["under20", "Meursault", true, false]);
  await page.getByRole("button", { name: "+ More like this" }).first().click();
  await land(page, "steer");
  a = await asks(page);
  check("More like this follows that card", [a.at(-1).kind, a.at(-1).chained], ["steer", names("chip")[0]]);
  check("no page errors", log.errors, []);

  console.log("\n3. A chip tapped while the five are still landing");
  await type(page, "Meursault");
  await page.getByText(names("first")[1]).first().waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Under $20" }).click();
  await land(page, "chip");
  await page.waitForTimeout(GAP * 5);
  check("only the second list stands", [await shown(page, "chip"), (await body(page)).includes(names("first")[4])], [5, false]);

  console.log("\n4. A price in the words; a style chip");
  await type(page, "dry white under $20");
  await page.getByText(names("first")[4]).first().waitFor({ timeout: 15000 });
  check("Under $20 is lit", await page.getByRole("button", { name: "Under $20" }).getAttribute("aria-pressed"), "true");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: "Bold Red", exact: true }).first().click();
  await page.waitForTimeout(300);
  const go = page.getByRole("button", { name: /^Go$/i });
  if (await go.count()) await go.first().click();
  await page.waitForFunction(() => window.__asks.at(-1).style?.startsWith("Bold Red"), null, { timeout: 8000 });
  await land(page, "first");
  a = await asks(page);
  check("Bold Red lands on the same cards", [a.at(-1).style, a.at(-1).text, await page.getByTestId("results-header").innerText(), log.openai], ["Bold Red", "", "Bold Red", 0]);

  console.log("\n5. Recent");
  await page.waitForTimeout(500);
  const before = (await asks(page)).length;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByTestId("topbar-Recent").click();
  await page.getByText("“Meursault”").first().waitFor({ timeout: 8000 });
  await page.getByText("“Meursault”").last().click();
  await land(page, "first");
  check("the set comes back, no request", [(await asks(page)).length - before, await shown(page, "first"), await page.getByTestId("results-header").innerText()], [0, 5, "“Meursault”"]);
  await ctx.close();

  console.log("\n6. Compare to, and a named bottle");
  {
    const { ctx, page, log } = await open(browser);
    await page.evaluate(() => localStorage.setItem("rekomendr.wine_favorite", JSON.stringify({ name: "Caymus Bonanza Cabernet Sauvignon", dry: null, body: null })));
    await type(page, "Meursault");
    await land(page, "first");
    await page.waitForTimeout(500);
    await page.getByTestId("compare-open").first().click();
    await page.getByTestId("compare-sheet").waitFor();
    await page.getByTestId("compare-row").first().click();
    await page.getByTestId("compare-done").click();
    await page.getByText(/vs\..*lighter, no oak/).first().waitFor({ timeout: 8000 });
    check("the lines and the amber card, under the same words", [(await body(page)).match(/lighter, no oak/g).length, await page.getByTestId("wine-compare-card").count(), await page.getByTestId("results-header").innerText()], [5, 1, "“Meursault”"]);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-compare.png` });
    const n = (await asks(page)).length;
    await type(page, "Caymus");
    await page.getByText("Jordan Cabernet Sauvignon").first().waitFor({ timeout: 8000 });
    check("Caymus opens as its own card, no ask", [(await asks(page)).length - n, (await body(page)).includes("Snap the shelf"), await page.getByTestId("results-header").count()], [0, true, 0]);
    check("no page errors", log.errors, []);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
