/* eslint-disable no-console */
//
// scripts/validate-s47-wine-and-covers.cjs — S47 (Brad, 2026-12-24):
//   1. a wine set the guarantees cut short is topped up once (Caymus came
//      back with one pick), under the same guarantees;
//   2. a book whose cover came from a foreign edition shows an English one
//      (Moby-Dick showed a French comic's).
// The real route and lookup, stubbed model and Open Library. No network.
//
//   node scripts/validate-s47-wine-and-covers.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s47-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/reksnap/route.ts", "src/lib/openLibrary.ts", "--outDir", OUT, "--rootDir", ".", "--module", "commonjs", "--target", "es2020",
    "--moduleResolution", "node", "--esModuleInterop", "--skipLibCheck", "--jsx", "react-jsx", "--resolveJsonModule", "--lib", "es2020,dom"],
  { stdio: "inherit", cwd: ROOT, shell: process.platform === "win32" }
);
let pass = 0;
let fail = 0;
const say = console.log;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? pass++ : fail++;
  say(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`}`);
};
const infos = [];
console.info = (...a) => infos.push(a);
console.warn = console.error = console.log = () => {};
process.env.MINT_SIGNING_SECRET = "s47";
process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = "stub";
for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TMDB_API_KEY"]) delete process.env[k];
const seed = (f, exports) => { require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
seed(path.join(OUT, "src/lib/apiUsage.js"), { capGate: async () => null });

const ANCHOR = "Caymus Cabernet Sauvignon (Napa Valley)";
let asks = [];
let replies = [];
const llmFile = path.join(OUT, "src/lib/llm.js");
seed(llmFile, {
  ...require(llmFile),
  llmCall: async (o, onText) => {
    let v;
    if (o.system.startsWith("You are a taste-aware wine recommendation engine")) {
      asks.push(o);
      v = replies.shift();
      if (v instanceof Error) throw v;
      v = { anchor: { price_usd: 90, dry_sweet: 2, light_bold: 5 }, reks: v ?? [] };
    } else if (o.step === "classify") v = { specific: true, name: ANCHOR };
    else v = { detected_item: { name: ANCHOR, description: "Dry and plush.", category: "wine" }, mode: "similar", results: { similar: [{ name: "Vision Pick Merlot", description: "Dry.", category: "wine", rank: 1 }], uses: [{ name: "Steak night", description: "Sear it. Twenty minutes.", category: "food", rank: 1 }], alternatives: [] } };
    const text = JSON.stringify(v);
    onText?.(text);
    return { text, usage: null, finishReason: "stop", refusal: "" };
  },
});
let books = {};
let urls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  urls.push(`${init.method ?? "GET"} ${u}`);
  const hit = Object.keys(books).find((k) => u.startsWith(k));
  if (!hit) return new Response("no", { status: 404 });
  return books[hit] === true ? new Response(null, { status: 200 }) : new Response(JSON.stringify(books[hit]), { status: 200 });
};
const { POST } = require(path.join(OUT, "app/api/reksnap/route.js"));
const ol = require(path.join(OUT, "src/lib/openLibrary.js"));

const w = (name, price = 80, description = "Dry and full. The fruit sits low and the oak arrives late.") =>
  ({ name, description, category: "wine", price_usd: price, dry_sweet: 2, light_bold: 5, vs_favorite: "firmer, less vanilla" });
const cheap = ["Josh Cellars", "Bogle", "Decoy", "Robert Hall", "Substance", "Liberty School", "Louis Martini"].map((p) => w(`${p} Cabernet Sauvignon`, 18));
const napa = ["Silver Oak", "Jordan", "Cakebread", "Groth", "Heitz", "Duckhorn"].map((p) => w(`${p} Cabernet Sauvignon`));
const ask = async (r, wineVisit = {}) => {
  asks = [];
  infos.length = 0;
  replies = r;
  const res = await POST(new Request("http://x/api/reksnap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ typed: { text: "caymus", clientId: "anon_agent_s47" }, wineVisit: { seen: [], rejected: [], ...wineVisit } }) }));
  const body = await res.json();
  return { names: (body.results?.similar ?? []).map((x) => x.name.replace(" Cabernet Sauvignon", "")), log: infos.find((l) => l[0] === "[wine] picks")?.[1], body };
};

(async () => {
  say("\n1. A short wine set");
  let r = await ask([[w("Orin Swift Palermo Cabernet Sauvignon"), ...cheap], napa]);
  check("Brad's case: one of eight survives, so it asks once more and ships five", [r.names, asks.length], [["Orin Swift Palermo", "Silver Oak", "Jordan", "Cakebread", "Groth"], 2]);
  check("the second ask knows the price range", asks[1].system.includes("must sit inside $59–$122"), true);
  check("…and not to offer the same wines again", ["Josh Cellars", "Orin Swift Palermo"].map((n) => /NEVER REPEAT:.*/.exec(asks[1].user)[0].includes(n)), [true, true]);
  check("the log names what dropped them", [r.log.in, r.log.droppedBand, r.log.topUp.out, r.log.shipped], [8, 7, 4, 5]);
  r = await ask([napa]);
  check("a full set never asks twice", [r.names.length, asks.length], [5, 1]);
  r = await ask([[napa[0], ...cheap], [napa[0], napa[1], ...cheap]]);
  check("still short: honest-short, nothing doubled, no third ask", [r.names, asks.length], [["Silver Oak", "Jordan"], 2]);
  r = await ask([[napa[0]], new Error("busy")]);
  check("a failed second ask ships what there is", r.names, ["Silver Oak"]);
  r = await ask([[napa[0], ...cheap], napa], { rejected: ["Jordan Cabernet Sauvignon"], seen: ["Groth Cabernet Sauvignon"] });
  check("the second ask keeps every guarantee (disliked, already shown)", r.names, ["Silver Oak", "Cakebread", "Heitz", "Duckhorn"]);
  r = await ask([[napa[0], w("Shafer Cabernet Sauvignon", 85, "Richer than the bottle you snapped.")], napa]);
  check("a pick with only comparing words is counted", [r.log.droppedComparing, r.names.length], [1, 5]);

  say("\n2. The cover");
  const COMIC = { title: "Moby Dick", author_name: ["Herman Melville"], cover_i: 11, edition_count: 700, cover_edition_key: "OL1M", editions: { docs: [{ key: "/books/OL2M", language: ["eng"] }] } };
  const S = "https://openlibrary.org/search.json?q=title%3A%28"; // S50: the titles below in small letters, as asked
  const EN = "https://covers.openlibrary.org/b/olid/OL2M-M.jpg";
  const look = async (title, more) => { urls = []; books = more; return (await ol.lookupBook({ title })).coverUrl; };
  check("a French edition's cover gives way to an English one", await look("Moby Dick", { [S + "moby+dick"]: { docs: [COMIC] }, "https://openlibrary.org/books/OL1M.json": { languages: [{ key: "/languages/fre" }] }, [EN]: true }), EN);
  check("only the title went out", urls.map((u) => /melville|anon_/i.test(u)), urls.map(() => false));
  const ID = "https://covers.openlibrary.org/b/id/11-M.jpg";
  const t = (title) => ({ [S + title.toLowerCase()]: { docs: [{ ...COMIC, title }] } });
  check("an English edition's cover stays", await look("Dune", { ...t("Dune"), "https://openlibrary.org/books/OL1M.json": { languages: [{ key: "/languages/eng" }] }, [EN]: true }), ID);
  asked: {
    // S52 — printed in English only: nothing to ask about its cover.
    urls = [];
    books = { [S + "piranesi"]: { docs: [{ ...COMIC, title: "Piranesi", language: ["eng"] }] } };
    check("an English-only book asks no second question", [(await ol.lookupBook({ title: "Piranesi" })).coverUrl, urls.length], [ID, 1]);
    break asked;
  }
  check("no language on record: stays", await look("Emma", { ...t("Emma"), "https://openlibrary.org/books/OL1M.json": {}, [EN]: true }), ID);
  check("the English edition has no cover: stays", await look("Ulysses", { ...t("Ulysses"), "https://openlibrary.org/books/OL1M.json": { languages: [{ key: "/languages/ger" }] } }), ID);
  check("Open Library sends no edition facts: stays, one request", [await look("Beloved", { [S + "beloved"]: { docs: [{ title: "Beloved", cover_i: 11 }] } }), urls.length], [ID, 1]);

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { process.stderr.write(String(e.stack || e) + "\n"); process.exit(1); });
