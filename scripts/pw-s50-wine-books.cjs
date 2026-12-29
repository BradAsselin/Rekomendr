#!/usr/bin/env node
/* S50 (Brad, 2026-12-28), in the browser at phone width — wine on the
 * Movies/TV card, and the Books check:
 *  1. a wine search: ☆ · Save · × on every card, no thumbs, the price under
 *     the name, the bars under the text;
 *  2. Save reaches the Saved list; tapping it again takes it off; × leaves
 *     with an Undo that waits for its writes, brings the card back and lets
 *     the wine return; the swipes do the same;
 *  3. a named bottle: ☆ · Save, never ×;
 *  4. a wine search kept from before Session 49 reopens on these cards;
 *  5. books: a real year or none, the author before the cover, covers one
 *     at a time under a typed book.
 * Every API is answered here.
 * Run: node scripts/pw-s50-wine-books.cjs [baseUrl]   (PW_CHROME, SHOT optional) */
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
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const TOKEN = { sig: "x".repeat(43), issued_at: Date.now() };
const WINES = ["Louis Jadot Meursault", "Joseph Drouhin Meursault", "Louis Latour Meursault", "Domaine Matrot Meursault", "Vincent Girardin Meursault"];
const wine = (name, i) => ({
  name, description: `Dry and full. Lemon curd and hazelnut. All cream and stone.`, category: "wine", rank: i + 1, token: TOKEN,
  wine: { price: 70 + i, priceSource: "estimate", onShelf: false, offShelf: false, talkerPoints: null, talkerSource: null, staffPick: false, dry: 1, body: 4, vsFavorite: null },
});
const old = (title, i) => ({ id: -i - 1, title, year: 2026, short: `Dry. ${title} is all cherry.`, long: `Dry. ${title} is all cherry.`, tier: "T3" });
const OLD_ENTRY = {
  id: "e-old", kind: "typed", label: "“Meursault burgundy”", category: "Wine", at: new Date(Date.now() - 864e5).toISOString(),
  picks: ["Old Vine One", "Old Vine Two"].map((title) => ({ title, year: null, tmdbId: null, posterPath: null, category: "Wine" })),
  restore: { lane: "search", reks: ["Old Vine One", "Old Vine Two", "Old Vine Three", "Old Vine Four", "Old Vine Five"].map(old), header: "“Meursault burgundy”", mltSeed: null, screen: null, last: null, slot: null },
  facts: {},
};

async function open(browser, bar, saved = []) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block",
    extraHTTPHeaders: BYPASS ? { "x-vercel-protection-bypass": BYPASS, "x-vercel-set-bypass-cookie": "true" } : {},
  });
  await ctx.addInitScript(([entry]) => {
    if (sessionStorage.getItem("s50.seeded")) return;
    sessionStorage.setItem("s50.seeded", "1");
    localStorage.setItem("rekomendr.client_id", "anon_agent_s50_pw");
    localStorage.setItem("rekomendr.sender_name_asked", "1");
    localStorage.setItem("rekomendr.recent_searches", JSON.stringify([entry]));
  }, [OLD_ENTRY]);
  const page = await ctx.newPage();
  const log = { signals: [], undo: [], order: [], wine: [], covers: [], errors: [], other: [] };
  let slow = 0;
  page.on("pageerror", (e) => log.errors.push(e.message));
  await page.route("**/covers.openlibrary.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const body = JSON.parse(route.request().postData() || "{}");
    const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/api/signals" && body.kind !== "measure") {
      log.signals.push([body.kind, body.category ?? body.itemCategory, body.title ?? body.itemName, body.action]);
      if (body.action === "dislike") await new Promise((r) => setTimeout(r, 700)); // slower than the Undo tap
      log.order.push(`wrote ${body.kind} ${body.action}`);
      return json({ ok: true });
    }
    if (p === "/api/signals/undo") {
      log.undo.push([body.category, body.title, body.action, body.remove === true]);
      log.order.push(`undid ${body.action}`);
      return json({ ok: true, removed: 1 });
    }
    if (p === "/api/saved") return json({ ok: true, saved, savedWatched: [], watched: [] });
    if (p === "/api/prefs") return json({ ok: true, likedTitles: [], dislikedTitles: [], watchedTitles: [], shortlist: [] });
    if (p === "/api/openai") {
      return json([
        { title: "Moby-Dick", year: 1851, author: "Herman Melville", short: "A one-legged captain bends a crew to one white whale. The sea keeps its own count. You'll smell the rope.", long: "Slow.", genre: "Classic", vibeTags: [] },
        { title: "The Odyssey", year: -700, author: "Homer", short: "A army captain spends ten years getting home. Every island wants to keep him. You'll root for the dog.", long: "Slow.", genre: "Classic", vibeTags: [] },
        { title: "Don Quixote", year: 1605, author: "Miguel de Cervantes", short: "A old reader takes his books at their word. The windmills don't. You'll laugh, then stop.", long: "Slow.", genre: "Classic", vibeTags: [] },
        { title: "Circe", year: 2018, author: "Madeline Miller", short: "A nymph with a mortal's voice is sent to an island. Ships find it. You'll side with the witch.", long: "Slow.", genre: "Myth", vibeTags: [] },
        { title: "The Terror", year: 2007, author: "Dan Simmons", short: "Two ships freeze in the Arctic. Something is on the ice. You'll check the thermostat.", long: "Slow.", genre: "Horror", vibeTags: [] },
      ]);
    }
    if (p === "/api/covers") {
      log.covers.push(body.items.map((x) => [x.title, x.author]));
      await new Promise((r) => setTimeout(r, body.items[0].title === "Artemis" ? 2500 : 900));
      return json({ ok: true, covers: body.items.map((x) => ({ title: x.title, coverUrl: "https://covers.openlibrary.org/b/id/1-M.jpg", author: x.author })) });
    }
    if (p === "/api/reksnap" && body.wineAsk) {
      log.wine.push(body.wineAsk);
      if (body.wineAsk.kind === "backfill") return json({ rek: wine(["Swap House Meursault", "Second Swap Meursault", "Third Swap Meursault"][slow++ % 3], 0), band: null });
      return json({ reks: WINES.map(wine), band: null });
    }
    if (p === "/api/reksnap" && body.typed) {
      if (/caymus/i.test(body.typed.text))
        return json({ detected_item: { name: "Caymus Cabernet Sauvignon", description: "Dry and plush.", category: "wine" }, detected_item_token: TOKEN, mode: "similar",
          wine: { scene: "single", shelfSnap: false, shelf: [], anchor: { price: 90, priceSource: "estimate", dry: 2, body: 5, talkerPoints: null, talkerSource: null, staffPick: false }, band: { min: 59, max: 122, chip: null }, favoriteHere: null },
          results: { similar: [wine("Jordan Cabernet Sauvignon", 0)], uses: [], alternatives: [] } });
      if (/hail mary/i.test(body.typed.text))
        return json({ detected_item: { name: "Project Hail Mary", description: "A teacher wakes alone on a spaceship.", category: "books", author: "Andy Weir" }, detected_item_token: TOKEN, mode: "similar", results: { similar: [], uses: [], alternatives: [] } });
      return json({ anchor: null });
    }
    if (p === "/api/reksnap" && body.chain)
      return json({ reks: [["The Martian", "Andy Weir"], ["Artemis", "Andy Weir"], ["Rendezvous with Rama", "Arthur C. Clarke"], ["The Three-Body Problem", "Cixin Liu"], ["Children of Time", "Adrian Tchaikovsky"]].map(([name, author], i) => ({ name, author, description: `${name} in one line.`, category: "book", rank: i + 1, token: TOKEN })) });
    log.other.push(p);
    return json({ ok: true });
  });
  await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: /^(Movies|TV|TV Shows|Books|Wine)$/ }).first().click();
  await page.getByText(bar, { exact: true }).last().click();
  return { ctx, page, log };
}
const type = async (page, text) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = page.locator("input[type=text], input[type=search], input:not([type])").first();
  await box.fill(text);
  await box.press("Enter");
};
const cardOf = (page, text) => page.locator("div.rounded-2xl", { has: page.locator("[data-rek-title]").getByText(text, { exact: true }) }).last();
const titles = (page) => page.locator("[data-rek-title]").allInnerTexts();
const btn = (card, name) => card.getByRole("button", { name, exact: true });
const shot = (page, n, opt = {}) => (process.env.SHOT ? page.screenshot({ path: `${process.env.SHOT}-${n}.png`, ...opt }) : null);

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ["--no-sandbox"] } : {});
  console.log("\n1. A wine search on the Movies/TV card");
  {
    const { ctx, page, log } = await open(browser, "Wine", [{ category: "Wine", title: WINES[4], year: null, rawCategories: ["Wine"] }, { category: "Movies", title: WINES[3], year: null, rawCategories: ["Movies"] }]);
    await type(page, "Meursault");
    await page.getByText(WINES[4]).first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    check("☆ · Save · × on all five; no thumbs", [await page.getByRole("button", { name: "Make this my go-to wine" }).count(), await page.getByRole("button", { name: /^Saved?$/ }).count(), await page.getByRole("button", { name: "Not for me" }).count(), await page.getByRole("button", { name: /thumb/i }).count(), await page.getByText(/^#\d$/).count()], [5, 5, 5, 0, 0]);
    const first = cardOf(page, WINES[0]);
    check("name, price, words, bars, Share · More like this — in that order", (await first.innerText()).replace(/\s*\n\s*/g, " | "), `${WINES[0]} | about $70 | Dry and full. Lemon curd and hazelnut. All cream and stone. | Dry | Sweet | Light | Bold | approx. | Share | + More like this`);
    check("no poster hole on a bottle", await page.locator("[data-poster]").count(), 0);
    check("a wine already saved shows it; a film of the same name doesn't light one", [await btn(cardOf(page, WINES[4]), "Saved").count(), await btn(cardOf(page, WINES[3]), "Save").count()], [1, 1]);
    await shot(page, "wine");

    console.log("\n2. Save, Not for me, Undo");
    await btn(first, "Save").click();
    await page.getByText("Swap House Meursault").first().waitFor({ timeout: 8000 });
    check("Save: the Saved list's row and the snap signal", log.signals.filter((x) => x[3] === "save"), [["snap", "wine", WINES[0], "save"], ["like", "Wine", WINES[0], "save"]]);
    check("…with one Undo", /Saved\s*·?\s*Undo/.test(await page.locator("body").innerText()), true);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await page.waitForTimeout(700);
    check("Undo: off the list, back among the five", [log.undo.at(-1), (await titles(page)).includes(WINES[0])], [["Wine", WINES[0], "save", true], true]);

    log.order.length = 0;
    await btn(cardOf(page, WINES[1]), "Not for me").click();
    await page.waitForTimeout(150);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await page.waitForTimeout(1500);
    check("× then Undo: the delete waits for both writes", log.order, ["wrote snap dislike", "wrote like dislike", "undid dislike"]);
    check("…and the card is back", (await titles(page)).includes(WINES[1]), true);
    await btn(cardOf(page, WINES[2]), "Not for me").click();
    await page.waitForTimeout(900);
    const sent = log.wine.at(-1);
    check("the next pick hears the real no, not the one taken back", [sent.kind, sent.rejected.includes(WINES[2]), sent.rejected.includes(WINES[1])], ["backfill", true, false]);

    const swipe = async (name, dx) => {
      const box = await cardOf(page, name).boundingBox();
      const cdp = await ctx.newCDPSession(page);
      const y = box.y + 60;
      const x0 = dx < 0 ? 330 : 60;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (dx * i) / 10, y }] }); await page.waitForTimeout(16); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(900);
    };
    await cardOf(page, WINES[3]).scrollIntoViewIfNeeded();
    await swipe(WINES[3], 240);
    check("swipe right saves", log.signals.at(-1), ["like", "Wine", WINES[3], "save"]);
    check("no page errors", log.errors, []);
    await ctx.close();
  }

  console.log("\n3. A named bottle");
  {
    const { ctx, page, log } = await open(browser, "Wine");
    await type(page, "Caymus");
    await page.getByText("Jordan Cabernet Sauvignon").first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    const a = cardOf(page, "Caymus Cabernet Sauvignon");
    check("☆ · Save, never ×, no thumbs", [await btn(a, "Make this my go-to wine").count(), await btn(a, "Save").count(), await btn(a, "Not for me").count(), await a.getByRole("button", { name: /thumb/i }).count()], [1, 1, 0, 0]);
    const t = await a.innerText();
    check("its price, bars and See the bottle", [/about \$90/.test(t), /approx\./.test(t), /See the bottle/.test(t)], [true, true, true]);
    await shot(page, "bottle");
    await btn(a, "Save").click();
    await page.waitForTimeout(400);
    check("saving it reaches the Saved list", log.signals.filter((x) => x[0] === "like"), [["like", "Wine", "Caymus Cabernet Sauvignon", "save"]]);
    check("no page errors", log.errors, []);

    console.log("\n4. An old wine search from Recent");
    const n = log.wine.length + log.other.filter((p) => p === "/api/openai").length;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId("topbar-Recent").click();
    await page.getByText("“Meursault burgundy”").first().click();
    await page.getByText("Old Vine Five").first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    const body = await page.locator("body").innerText();
    check("the words on top, the five as they were, on the same cards", [await page.getByTestId("results-header").innerText(), (await titles(page)).length, await page.getByRole("button", { name: "Not for me" }).count(), await page.getByRole("button", { name: /thumb/i }).count()], ["“Meursault burgundy”", 5, 5, 0]);
    check("no shortlist, no made-up year, nothing asked", [/shortlist/i.test(body), /\(2026\)/.test(body), log.wine.length + log.other.filter((p) => p === "/api/openai").length - n], [false, false, 0]);
    await btn(cardOf(page, "Old Vine One"), "Not for me").click();
    await page.waitForTimeout(900);
    check("× asks for the same words again", [log.wine.at(-1)?.kind, log.wine.at(-1)?.ask?.text], ["backfill", "Meursault burgundy"]);
    await shot(page, "old");
    await ctx.close();
  }

  console.log("\n5. Books");
  {
    const { ctx, page, log } = await open(browser, "Books");
    await type(page, "books about long journeys");
    await page.locator("[data-rek-title]").nth(4).waitFor({ timeout: 15000 });
    check("a real year, or none", await titles(page), ["Moby-Dick (1851)", "The Odyssey", "Don Quixote (1605)", "Circe (2018)", "The Terror (2007)"]);
    check("the author is there before any cover", [(await cardOf(page, "Moby-Dick (1851)").innerText()).includes("Herman Melville"), await page.locator("img[data-poster]").count()], [true, 0]);
    check("“An army captain”, “An old reader”", [/An army captain/.test(await page.locator("body").innerText()), /An old reader/.test(await page.locator("body").innerText())], [true, true]);
    await page.locator("img[data-poster]").first().waitFor({ timeout: 8000 });
    check("the cover is looked up by title and author", log.covers.flat().find((x) => x[0] === "Moby-Dick"), ["Moby-Dick", "Herman Melville"]);
    log.covers.length = 0;
    await type(page, "Project Hail Mary");
    await page.getByText("Children of Time").first().waitFor({ timeout: 15000 });
    check("a typed book: its author and the five's, at once", await Promise.all(["Project Hail Mary", "The Martian", "The Three-Body Problem"].map(async (n) => (await cardOf(page, n).innerText()).split("\n").map((s) => s.trim()).filter(Boolean)[1])), ["Andy Weir", "Andy Weir", "Cixin Liu"]);
    await page.waitForTimeout(2300); // S52: asked a third of a second apart
    check("covers land one by one; a slow one holds up nobody", [log.covers.length, log.covers.every((c) => c.length === 1), await cardOf(page, "The Martian").locator("img[data-poster]").count(), await cardOf(page, "Artemis").locator("img[data-poster]").count()], [6, true, 1, 0]);
    await cardOf(page, "Artemis").locator("img[data-poster]").waitFor({ timeout: 8000 });
    await shot(page, "book");
    check("no page errors", log.errors, []);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
