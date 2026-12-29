/* eslint-disable no-console */
//
// scripts/validate-s50-wine-cards-books.cjs — S50 (Brad, 2026-12-28:
// "Change the wine cards to match movies and TV and you should check books
// while you're at it"):
//   1. Undo takes back both rows a verdict wrote, and nothing else;
//   2. the book lookup finds a book under any name it was published by, in
//      the right author's hands, and shows its English cover;
//   3. a book's year is its own or none; its author comes with the pick;
//   4. "a army doctor" never ships;
//   5. the wine card and the reopened old wine search.
// Real modules and routes; the database, the model and Open Library are stubs.
//
//   node scripts/validate-s50-wine-cards-books.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s50-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/reksnap/route.ts", "app/api/signals/undo/route.ts", "src/lib/openLibrary.ts", "src/lib/bookCard.ts", "src/lib/articles.ts", "src/lib/wineVisit.ts", "src/engine/rekomendrEngine.ts",
    "--outDir", OUT, "--rootDir", ".", "--module", "commonjs", "--target", "es2020",
    "--moduleResolution", "node", "--esModuleInterop", "--skipLibCheck", "--jsx", "react-jsx", "--resolveJsonModule", "--lib", "es2020,dom"],
  { stdio: "inherit", cwd: ROOT, shell: process.platform === "win32" }
);
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
let pass = 0;
let fail = 0;
const say = console.log;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? pass++ : fail++;
  say(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`}`);
};
console.info = console.warn = console.error = console.log = () => {};
Object.assign(process.env, { MINT_SIGNING_SECRET: "s50", ANTHROPIC_API_KEY: "stub", OPENAI_API_KEY: "stub", TMDB_API_KEY: "stub", SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "stub" });
const at = (p) => path.join(OUT, p);
const seed = (f, exports) => { require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const CLIENT = "anon_agent_s50_val";

// The database: real rows, real filters.
let TABLES = {};
const from = (t) => {
  const keep = [];
  let del = false;
  let cap = Infinity;
  let newest = false;
  const like = (p) => new RegExp(`^${p.replace(/\\([\\%_])/g, "$1").replace(/[.*+?^${}()|[\]]/g, "\\$&")}$`, "i");
  const q = {
    select: () => q,
    eq: (k, v) => (keep.push((r) => r[k] === v), q),
    ilike: (k, v) => (keep.push((r) => like(v).test(r[k])), q),
    in: (k, vs) => (keep.push((r) => vs.includes(r[k])), q),
    gte: (k, v) => (keep.push((r) => r[k] >= v), q),
    order: () => ((newest = true), q),
    limit: (n) => ((cap = n), q),
    insert: (r) => ((TABLES[t] ??= []).push(r), q),
    delete: () => ((del = true), q),
    maybeSingle: () => q,
    then: (done) => {
      let rows = (TABLES[t] ?? []).filter((r) => keep.every((f) => f(r)));
      if (newest) rows = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      rows = rows.slice(0, cap);
      if (del) TABLES[t] = TABLES[t].filter((r) => !rows.includes(r));
      return done({ data: rows, error: null });
    },
  };
  return q;
};
seed(at("src/lib/supabaseServer.js"), { ...require(at("src/lib/supabaseServer.js")), supabaseServer: { from } });

const CALLS = [];
let REPLIES = [];
const llmFile = at("src/lib/llm.js");
seed(llmFile, {
  ...require(llmFile),
  llmCall: async (req, onDelta) => {
    CALLS.push({ step: req.step, system: req.system, user: req.user });
    const text = REPLIES.shift() ?? "{}";
    onDelta?.(text);
    return { text, usage: null, finishReason: "stop", refusal: "", provider: "stub", model: "stub" };
  },
});
seed(at("src/lib/apiUsage.js"), { capGate: async () => null });

// Open Library.
const doc = (title, author, readers, cover, extra = {}) => ({ title, author_name: author ? [author] : undefined, readinglog_count: readers, cover_i: cover, ...extra });
const eng = (title, cover_i, key = "OL9M") => ({ editions: { docs: [{ key: `/books/${key}`, title, language: ["eng"], cover_i }] } });
const SHELF = {
  "the girl with the dragon tattoo": [
    doc("Män som hatar kvinnor", "Stieg Larsson", 807, 1, { first_publish_year: 2005, ...eng("the girl with the dragon tattoo", 11) }),
    doc("The girl with the dragon tattoo", "Denise Mina", 40, 2, { first_publish_year: 2012 }),
  ],
  "the alchemist": [
    doc("The Alchemist, 1612", "Ben Jonson", 768, 3, { edition_count: 200, ...eng("The Alchemist", 33) }),
    doc("O Alquimista", "Paulo Coelho", 11004, 4, { edition_count: 141, ...eng("The Alchemist", 44) }),
  ],
  "harry potter and the sorcerer's stone": [
    doc("Harry Potter and the Philosopher's Stone", "J. K. Rowling", 26098, 5, eng("Harry Potter and the Philosopher's Stone", 55)),
    doc("Harry Potter and the sorcerer's stone poster book", "Drew Struzan", 159, 6, eng("Harry Potter and the sorcerer's stone", 66)),
    doc("Harry Potter and the Sorcerer's Stone", "J. K. Rowling", 4, 7, eng("Literature Guide", 77)),
  ],
  "the little prince": [
    doc("Le petit prince", "Antoine de Saint-Exupéry", 5235, 8, { editions: { docs: [{ key: "/books/OL8M", title: "El Principito / The Little Prince", language: ["spa"], cover_i: 88 }] } }),
    doc("The Little Prince", "Thomas Barichella", 30, 9),
  ],
  "norwegian wood": [
    doc("ノルウェイの森", "村上春樹", 1307, 10, { ...eng("Norwegian Wood", 101), author_alternative_name: ["MURAKAMI", "Haruki MURAKAMI", "Murakami, Haruki", "Haruki Murakami", "Kharuki Murakami", "HARUKI MURAKAMI"] }),
  ],
  "the martian": [doc("The Martian Chronicles", "Ray Bradbury", 900, 12), doc("The Martian", "George du Maurier", 5, 13)],
  // S52 — a pick has to be a real book to ship.
  "two years before the mast": [doc("Two years before the mast", "Richard Henry Dana", 62, 15)],
  it: [],
  "it|stephen king": [doc("It", "Stephen King", 12378, 14)],
};
let asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const u = new URL(String(url));
  if (u.hostname !== "openlibrary.org" || u.pathname !== "/search.json") return new Response("{}", { status: 404 });
  const q = u.searchParams.get("q");
  const k = q ? q.replace(/^title:\((.*)\)$/, "$1") : `${u.searchParams.get("title").toLowerCase()}|${(u.searchParams.get("author") || "").toLowerCase()}`;
  return new Response(JSON.stringify({ docs: SHELF[k] ?? [] }), { status: 200, headers: { "content-type": "application/json" } });
};

(async () => {
  say("\n1. Undo takes back everything the tap wrote");
  const undo = require(at("app/api/signals/undo/route.js"));
  const post = async (body) => (await undo.POST(new Request("http://x/api/signals/undo", { method: "POST", body: JSON.stringify({ clientId: CLIENT, ...body }) }))).json();
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const W = "Louis Jadot Meursault";
  const fresh = () => {
    TABLES = {
      user_likes: [
        { id: 1, client_id: CLIENT, category: "Wine", title: W, action: "dislike", created_at: ago(1) },
        { id: 2, client_id: CLIENT, category: "Wine", title: W, action: "save", created_at: ago(4000) },
        { id: 3, client_id: "anon_agent_other", category: "Wine", title: W, action: "dislike", created_at: ago(1) },
      ],
      reksnap_signals: [
        { client_id: CLIENT, item_name: W, item_category: "white wine", action: "dislike", created_at: ago(1) },
        { client_id: CLIENT, item_name: W, item_category: "wine", action: "dislike", created_at: ago(9000) },
        { client_id: CLIENT, item_name: W, item_category: "wine", action: "save", created_at: ago(4000) },
        { client_id: CLIENT, item_name: W, item_category: "wine", action: "save", created_at: ago(5000) },
        { client_id: "anon_agent_other", item_name: W, item_category: "wine", action: "dislike", created_at: ago(1) },
      ],
    };
  };
  const left = (t, a) => TABLES[t].filter((r) => r.action === a).length;
  fresh();
  let r = await post({ category: "Wine", title: W, action: "dislike" });
  check("Not for me · Undo: this minute's dislike leaves both tables", [r, left("user_likes", "dislike"), left("reksnap_signals", "dislike")], [{ ok: true, removed: 1 }, 1, 2]);
  check("…an old dislike and another person's stay", TABLES.reksnap_signals.filter((x) => x.action === "dislike").map((x) => x.client_id), [CLIENT, "anon_agent_other"]);
  check("…and the saves aren't touched", [left("user_likes", "save"), left("reksnap_signals", "save")], [1, 2]);
  fresh();
  r = await post({ category: "Wine", title: W, action: "save", remove: true });
  check("un-save: gone from the list and from what later picks read", [r, left("user_likes", "save"), left("reksnap_signals", "save"), left("reksnap_signals", "dislike")], [{ ok: true, removed: 1 }, 0, 0, 3]);
  TABLES = { user_likes: [], reksnap_signals: [{ client_id: CLIENT, item_name: "Dune", item_category: "movie", action: "save", created_at: ago(1) }, { client_id: CLIENT, item_name: "Dune", item_category: "book", action: "save", created_at: ago(2) }] };
  r = await post({ category: "Books", title: "Dune", action: "save", remove: true });
  check("the book Dune's undo leaves the film's", TABLES.reksnap_signals.map((x) => x.item_category), ["movie"]);

  const mem = {};
  globalThis.sessionStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
  const visit = require(at("src/lib/wineVisit.js"));
  visit.noteWineRejected(W);
  visit.noteWineRejected("Decoy Cabernet");
  visit.unnoteWineRejected(W);
  check("the visit forgets the no, keeps the bottle as shown", [visit.wineVisit().rejected, visit.wineVisit().seen], [["Decoy Cabernet"], [W, "Decoy Cabernet"]]);

  say("\n2. The right book, author and cover");
  const ol = require(at("src/lib/openLibrary.js"));
  const id = (n) => `https://covers.openlibrary.org/b/id/${n}-M.jpg`;
  const look = async (title, more = {}) => { const x = await ol.lookupBook({ title, ...more }); return [x.author, x.coverUrl]; };
  check("a translated book is its own author's, in its English cover", await look("The Girl with the Dragon Tattoo"), ["Stieg Larsson", id(11)]);
  check("…whatever year the card carries", await look("The Girl with the Dragon Tattoo", { year: 2005 }), ["Stieg Larsson", id(11)]);
  check("two books, one name: the one people read", await look("The Alchemist"), ["Paulo Coelho", id(44)]);
  check("…unless the card names the other's author", await look("The Alchemist", { author: "Ben Jonson" }), ["Ben Jonson", id(33)]);
  check("an edition with both names on it", (await look("The Little Prince"))[0], "Antoine de Saint-Exupéry");
  check("Sorcerer's Stone, filed as Philosopher's Stone — not its study guide", await look("Harry Potter and the Sorcerer's Stone", { author: "J.K. Rowling" }), ["J.K. Rowling", id(55)]);
  check("an author filed in another script reads in ours", await look("Norwegian Wood"), ["Haruki Murakami", id(101)]);
  check("never another author's cover", await ol.lookupBook({ title: "The Martian", author: "Andy Weir" }), { coverUrl: null, author: "Andy Weir", found: false });
  asked = [];
  check("one small word asks beside its author first", [await look("It", { author: "Stephen King" }), asked.length], [["Stephen King", id(14)], 1]);
  check("Open Library is asked for the work's key (no editions come without it)", new URL(ol.bookLookupUrls({ title: "Dune" })[0]).searchParams.get("fields").startsWith("key,"), true);
  check("its query marks never leave a title", ol.bookLookupUrls({ title: "What If? (Vol. 1): \"Serious\" [Answers]" }).map((u) => new URL(u).searchParams.get("q")), ["title:(what if)"]);
  const { isOpenLibraryCover } = require(at("src/lib/bookCard.js"));
  check("a shared card keeps an English edition's cover", ["b/id/11-M.jpg", "b/olid/OL2M-M.jpg", "b/other/1-M.jpg"].map((p) => isOpenLibraryCover(`https://covers.openlibrary.org/${p}`)), [true, true, false]);

  say("\n3. Its year, and its author from the start");
  const route = require(at("app/api/reksnap/route.js"));
  const { signAnchor } = require(at("src/lib/mintToken.js"));
  const LINE = "A one-legged captain bends a whole crew to one white whale.";
  const token = signAnchor({ name: "Moby-Dick", category: "books", short: LINE, long: null, clientId: CLIENT });
  const snap = async (body) => (await route.POST(new Request("http://x/api/reksnap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))).json();
  const chain = (extra = {}) => ({ chain: { kind: "reroll", mode: "similar", trail: [], excludeNames: [], rejectedNames: [], standalone: true, clientId: CLIENT, detectedItem: { name: "Moby-Dick", description: LINE, category: "books" }, anchorToken: token, ...extra } });
  REPLIES = [JSON.stringify({ reks: [{ name: "Two Years Before the Mast", author: " Richard Henry  Dana Jr. ", description: "A army doctor's son ships out as a able seaman.", category: "book" }] })];
  let b = await snap(chain());
  check("a set of books says who wrote each", b.reks?.map((x) => x.author), ["Richard Henry Dana Jr."]);
  check("…asked for in the shape only", [CALLS.at(-1).system.includes('{ "reks": [ { "name": string, "author": string, "description": string'), CALLS.at(-1).system.includes("author")], [true, true]);
  check("…its line reads right, and is signed as shown", [b.reks[0].description, !!b.reks[0].token], ["An army doctor's son ships out as an able seaman.", true]);
  const wineToken = signAnchor({ name: "Oban 14", category: "scotch", short: LINE, long: null, clientId: CLIENT });
  REPLIES = [JSON.stringify({ reks: [{ name: "Talisker 10", description: "Smokier.", category: "scotch" }] })];
  await snap(chain({ standalone: false, detectedItem: { name: "Oban 14", description: LINE, category: "scotch" }, anchorToken: wineToken }));
  check("every other set's prompt is as it was", CALLS.at(-1).system.includes('"author"'), false);

  const engine = read("src/engine/rekomendrEngine.ts");
  const start = engine.indexOf("function sanitizeGeneratedRek(");
  const js = require("typescript").transpileModule(engine.slice(start, engine.indexOf("\n}\n", start) + 3), { compilerOptions: { target: "ES2020" } }).outputText;
  const { fixArticles } = require(at("src/lib/articles.js"));
  const clean = new Function("nextGeneratedId", "fixArticles", "unborrowed", "isBlurb", `${js}; return sanitizeGeneratedRek;`)(() => 1, fixArticles, (t) => t, () => true);
  const year = (y, cat = "Books") => clean({ title: "T", year: y, short: "S.", long: "L." }, cat).year;
  check("a book of any age keeps its year; one we don't know shows none, never this year's", [1851, 1605, "1887", 2018, -700, 0, undefined, "circa"].map((y) => year(y)), [1851, 1605, 1887, 2018, 0, 0, 0, 0]);
  check("…a film too", [year(1994, "Movies"), year(1851, "Movies"), year(undefined, "Movies")], [1994, 0, 0]);
  const facts = (author, cat = "Books") => clean({ title: "T", year: 2000, author, short: "S." }, cat).facts ?? null;
  check("the search card has its author at once (books only; the sample name never)", [facts("Herman Melville"), facts("First Last"), facts(undefined), facts("Someone", "Movies")], [["Herman Melville"], null, null, null]);
  const v4 = read("src/components/ResultsV4.tsx");
  check("no card prints year 0", [(v4.match(/year=\{rek\.year \|\| undefined\}/g) || []).length, /year=\{rek\.year\}/.test(v4)], [2, false]);

  say("\n4. a, an");
  check("fixed where every reader would", ["A army doctor back from Kabul.", "finds a American stabbed", "Gone. A out-of-work writer", "“A old friend” and a \"empty\" room", "a unwilling heir, a ugly dog"].map(fixArticles),
    ["An army doctor back from Kabul.", "finds an American stabbed", "Gone. An out-of-work writer", "“An old friend” and an \"empty\" room", "an unwilling heir, an ugly dog"]);
  const fine = ["Plan A is over", "a one-armed man", "a European, a unicorn, a unique case", "a UFO, a USB stick", "Vitamin A in orange juice", "a hotel", "a once-great town", "an old oak", ""];
  check("left alone otherwise", fine.map(fixArticles), fine);

  say("\n5. The wine card");
  const rs = read("src/components/RekSnapResults.tsx");
  const { wineFactWords } = require(at("src/lib/wineShelf.js"));
  const info = { price: 17.99, priceSource: "tag", talkerPoints: 92, talkerSource: "Wine Spectator", staffPick: true };
  check("the price line in words, as before", [wineFactWords(info), wineFactWords({ ...info, priceSource: "estimate", price: 70, talkerPoints: null, staffPick: false }), wineFactWords({ price: null, priceSource: null, talkerPoints: null, talkerSource: null, staffPick: false, offShelf: true })],
    [["$17.99 on this shelf", "92 pts, Wine Spectator (on shelf)", "Staff pick at this store"], ["about $70"], ["Not on this shelf"]]);
  check("Save and × on a wine write the Saved list's own category", /watchedCategory\(raw \?\? undefined\) \?\? \(isWineRaw\(raw\) \? "Wine" : null\)/.test(rs) && (rs.match(/const cat = likeCategory\(/g) || []).length === 2, true);
  check("…and Undo waits for both writes", rs.includes("const keys = [`${action}|${name}`, `snap-${action}|${name}`];"), true);
  check("a bottle is never looked up as a film or a book", rs.includes("if (isWineRaw(anchorCat)) return;"), true);
  const page = read("app/page.tsx");
  check("an old wine search reopens on the wine cards", page.includes('kept.lane === "search" && e.category === "Wine" ? { lane: "snap", result: wineAskSet(e, kept.reks, kept.header), mltSeed: null, mltWine: false } : kept'), true);

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { process.stderr.write(String(e.stack || e) + "\n"); process.exit(1); });
