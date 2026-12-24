#!/usr/bin/env node
/* S44 (Brad, 2026-12-24), in the browser:
 *  1. the lists' × is on screen and closes, on every tab, at every phone
 *     width, with long lists (it was pushed off the right edge);
 *  2. a book typed by name lands as the anchor with its five below, and a
 *     book tapped in Favorites opens the same way.
 * No AI spend, no writes: every API is answered here.
 * Run: node scripts/pw-s44-lists-books.cjs [baseUrl]   (PW_CHROME = a browser path, optional) */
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
const now = new Date().toISOString();
const TOKEN = { sig: "x".repeat(43), issued_at: Date.now() };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const LINE = "A one-legged captain bends a whole crew to one white whale. Slow and briny, with whole chapters given to rope and bone.";
const FIVE = ["The Sea-Wolf", "In the Heart of the Sea", "Lord Jim", "The Terror", "Already Read"];

async function open(browser, { width = 390, height = 844, many = 0, path = "/" } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block",
    extraHTTPHeaders: BYPASS ? { "x-vercel-protection-bypass": BYPASS, "x-vercel-set-bypass-cookie": "true" } : {},
  });
  await ctx.addInitScript(`
    localStorage.setItem("rekomendr.client_id", "anon_agent_s44_pw");
    localStorage.setItem("rekomendr.sender_name_asked", "1");
    localStorage.setItem("rekomendr.go_tos", JSON.stringify([{ category: "books", name: "Piranesi", year: 2020, tmdbKind: null, tmdbId: null, genreIds: [], at: "${now}" }]
      .concat(Array.from({ length: ${many} }, (_, i) => ({ category: "movies", name: "F" + i, year: 2000, tmdbKind: "movie", tmdbId: i + 1, genreIds: [], at: "${now}" })))));
    localStorage.setItem("rekomendr.recent", JSON.stringify(Array.from({ length: Math.min(30, ${many}) }, (_, i) => ({ category: "Movies", title: "R" + i, year: 2000, tmdbId: i + 1, posterPath: null, seasons: null, at: "${now}" }))));
  `);
  const page = await ctx.newPage();
  const log = { typed: [], chain: [], openai: 0 };
  const items = (k, n) => Array.from({ length: n }, (_, i) => ({ category: "Movies", title: k + i, year: 2000, at: now, rawCategories: ["movies"] }));
  await page.route("**/covers.openlibrary.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const body = JSON.parse(req.postData() || "{}");
    const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/api/saved") return json({ ok: true, saved: items("S", many * 2), watched: items("W", many * 8), savedWatched: [] });
    if (p === "/api/covers") return json({ ok: true, covers: body.items.map((i) => ({ title: i.title, coverUrl: `https://covers.openlibrary.org/b/id/${i.title.length}-M.jpg`, author: i.title === "Moby Dick" ? "Herman Melville" : "Someone" })) });
    if (p === "/api/openai") {
      log.openai++;
      return json(["Sea One", "Sea Two", "Sea Three", "Sea Four", "Sea Five"].map((t) => ({ title: t, year: 2015, short: `Line for ${t}.`, long: "x", genre: "Sea", vibeTags: [] })));
    }
    if (p === "/api/reksnap" && body.typed) {
      log.typed.push(body.typed);
      if (/about/.test(body.typed.text)) return json({ anchor: null });
      const name = body.typed.known ? body.typed.text : "Moby Dick";
      return json({ detected_item: { name, description: LINE, category: "books" }, detected_item_token: TOKEN, mode: "similar", results: { similar: [], uses: [], alternatives: [] } });
    }
    if (p === "/api/reksnap" && body.chain) {
      log.chain.push(body.chain);
      return json({ reks: FIVE.map((n) => ({ name: n, description: `${n}, on its own terms.`, category: "books", token: TOKEN })) });
    }
    if (p === "/api/card/open") return json({ ok: true, anchor: { detected_item: { name: "Moby Dick", description: LINE, category: "books" }, detected_item_token: TOKEN, mode: "similar", results: { similar: [], uses: [], alternatives: [] } } });
    if (p === "/api/prefs") return json({ ok: true, likedTitles: [], dislikedTitles: [], watchedTitles: ["Already Read"], shortlist: [] });
    return json({ ok: false });
  });
  await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 120000 });
  return { ctx, page, log };
}

const bar = async (page, category) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  const sel = page.locator("select").first();
  if (await sel.count()) return void (await sel.selectOption({ label: category }));
  await page.getByRole("button", { name: /^(Movies|TV|TV Shows|Books|Wine)$/ }).first().click();
  await page.getByText(category, { exact: true }).last().click();
};

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ["--no-sandbox"] } : {});
  console.log("\nThe lists' ×");
  for (const width of [320, 375, 390, 430]) {
    for (const many of [0, 15]) {
      const { ctx, page } = await open(browser, { width, many });
      for (const tab of ["Favorites", "Watched", "Recent", "Saved"]) {
        await page.getByTestId(`topbar-${tab}`).click();
        const x = await page.getByTestId("saved-close").boundingBox();
        const cut = await page.locator("[role=tab] > span:first-child").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
        const ok = x && x.x >= 0 && x.x + x.width <= width && x.y >= 0 && x.width >= 44 && x.height >= 44;
        await page.getByTestId("saved-close").click();
        const closed = (await page.getByTestId("saved-page").count()) === 0;
        check(`${width}px, ${many ? "long" : "short"} lists, ${tab}: × on screen, 44px, closes; no label cut`, [ok, closed, cut], [true, true, 0]);
      }
      await ctx.close();
    }
  }

  console.log("\nA typed book");
  {
    const { ctx, page, log } = await open(browser);
    await bar(page, "Books");
    const box = page.locator("input[type=text], input[type=search], input:not([type])").first();
    await box.fill("Moby Dick");
    await box.press("Enter");
    await page.getByText("The Sea-Wolf").first().waitFor({ timeout: 15000 });
    const text = await page.locator("body").innerText();
    check("the book is the anchor, with its line and author", [text.includes(LINE), text.includes("Herman Melville")], [true, true]);
    check("the anchor sits above the five", text.indexOf(LINE) < text.indexOf("The Sea-Wolf"), true);
    check("no theme search ran", log.openai, 0);
    check("the five are asked standalone", log.chain.map((c) => [c.kind, c.standalone, c.detectedItem.name]), [["reroll", true, "Moby Dick"]]);
    check("Compare to names it, unchecked", /Compare to\s*Moby Dick/.test(text) && !text.includes("vs. Moby Dick"), true);
    check("no Use it for / Instead try pills (their lists are empty)", [text.includes("Use it for"), text.includes("Instead try")], [false, false]);
    check("the book already passed on is dropped", text.includes("Already Read"), false);
    await page.getByTestId("compare-open").click();
    await page.getByTestId("compare-checked").waitFor({ timeout: 5000 });
    check("one tap checks it", await page.getByTestId("compare-checked").count(), 1);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open(browser);
    await bar(page, "Books");
    const box = page.locator("input[type=text], input[type=search], input:not([type])").first();
    await box.fill("books about the sea");
    await box.press("Enter");
    await page.getByText("Sea One").first().waitFor({ timeout: 15000 });
    check("a topic still searches", [log.openai > 0, log.chain.length], [true, 0]);
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open(browser);
    await page.getByTestId("topbar-Favorites").click();
    await page.getByTestId("saved-item").filter({ hasText: "Piranesi" }).click();
    await page.getByText("The Sea-Wolf").first().waitFor({ timeout: 15000 });
    check("a book tapped in Favorites opens its own card", [log.typed.map((t) => [t.text, t.known]), (await page.locator("body").innerText()).includes(LINE), log.openai], [[["Piranesi", true]], true, 0]);
    await ctx.close();
  }
  {
    // S46 — "5 more like this" on a shared book card.
    const { ctx, page, log } = await open(browser, { path: "/?card=00000000-0000-4000-8000-000000000046" });
    await page.getByText("The Sea-Wolf").first().waitFor({ timeout: 15000 });
    const text = await page.locator("body").innerText();
    check("a shared book opens on its own card, with five standalone picks", [text.indexOf(LINE) >= 0 && text.indexOf(LINE) < text.indexOf("The Sea-Wolf"), log.chain.map((c) => c.standalone)], [true, [true]]);
    check("…and Compare to names it, unchecked", /Compare to\s*Moby Dick/.test(text) && !text.includes("vs. Moby Dick"), true);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
