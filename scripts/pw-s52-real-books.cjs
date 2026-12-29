#!/usr/bin/env node
// scripts/pw-s52-real-books.cjs — Session 52, in the built app on a phone.
// The server is faked: it marks each pick real, invented, or "couldn't ask".
//   node scripts/pw-s52-real-books.cjs http://localhost:3042
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://localhost:3042";
let passed = 0;
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passed++ : failed++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)}, expected ${JSON.stringify(want)})`}`);
};

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ["--no-sandbox"] } : {});
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await ctx.addInitScript(() => {
    localStorage.setItem("rekomendr.client_id", "anon_agent_s52_pw");
    localStorage.setItem("rekomendr.sender_name_asked", "1");
  });
  const page = await ctx.newPage();
  const asks = [];
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const body = JSON.parse(route.request().postData() || "{}");
    const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (p === "/api/openai") {
      asks.push({ books: body.books, stream: body.stream, title: body.prompt.length });
      const recall = body.prompt.includes("THIS IS THE RECALL SLOT");
      const again = body.prompt.includes("Backfill request after thumbs action");
      const it = (title, real) => JSON.stringify({ type: "item", item: { title, author: "A. Writer", year: 2015, short: `Line for ${title}.`, long: "More.", genre: "Crime", vibeTags: [], real } });
      const items = recall
        ? [it("Fake Recall", false), it("Book R", true)]
        : again
        ? [it("Fake Swap", false), it("Book S", true), it("Book T", true)]
        : [it("Book 1", true), it("Fake 2", false), it("Book 3", null), it("Book 4", true), it("Fake 5", false), it("Book 6", true), it("Book 7", true)];
      return route.fulfill({ status: 200, contentType: "application/x-ndjson", body: items.join("\n") + '\n{"type":"done"}\n' });
    }
    if (p === "/api/covers") return json({ ok: true, covers: body.items.map((i) => ({ title: i.title, coverUrl: null, author: "A. Writer" })) });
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
  await box.fill("a heist story");
  await box.press("Enter");
  const settled = () => page.waitForFunction(() => !document.querySelector("[data-testid=rek-coming]") && !document.querySelector(".animate-pulse"), null, { timeout: 20000 });
  const titles = () => page.evaluate(() => [...new Set(document.body.innerText.match(/\b(?:Book [\dRST]|Fake \w+)\b/g) || [])]);
  await page.getByText("Book 1").first().waitFor({ timeout: 15000 });
  await settled();
  const set = await titles();
  check("five up, no invention; one the site couldn't answer for stays", [set.length, set.filter((t) => t.startsWith("Fake")), set.includes("Book 3")], [5, [], true]);
  check("both asks say they're for books", asks.map((a) => [a.books, a.stream]), [[true, "ndjson"], [true, "ndjson"]]);
  await page.getByRole("button", { name: /not for me|dismiss|thumbs down/i }).first().click();
  await page.getByText("Book S").first().waitFor({ timeout: 15000 });
  await settled();
  const after = await titles();
  check("a dismissed book is replaced by the first real one", [after.length, after.filter((t) => t.startsWith("Fake")), after.includes("Book S"), after.includes("Book T")], [5, [], true, false]);
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
