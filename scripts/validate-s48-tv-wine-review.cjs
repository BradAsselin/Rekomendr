/* eslint-disable no-console */
//
// scripts/validate-s48-tv-wine-review.cjs — S48 (Brad, 2026-12-24):
//   1. typed titles, as the TV lane needs them (the show wins on the TV
//      bar, a name beats its spin-offs, how people really type);
//   2. "books about the sea" on another bar asks for books;
//   3. a misspelt or cut-short title still opens (typedIsTitle);
//   4. wine: the store rule follows the price; no's from both lanes, the
//      newest word first; a shared first word bans no stranger;
//   5. movie and show cards are their synopsis; nothing is written under it;
//   6. the review's guards: prompt size, the image resizer, telenovelas.
// The real modules, stubbed TMDb, model and database. No network.
//
//   node scripts/validate-s48-tv-wine-review.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s48-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/mood/route.ts", "app/api/share/route.ts", "app/api/prefs/route.ts", "app/api/openai/route.ts", "src/lib/wineReks.ts", "src/lib/askedCategory.ts",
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
Object.assign(process.env, { MINT_SIGNING_SECRET: "s48", ANTHROPIC_API_KEY: "stub", OPENAI_API_KEY: "stub", TMDB_API_KEY: "stub", SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "stub" });
const at = (p) => path.join(OUT, p);
const seed = (f, exports) => { require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

// TMDb: votes of the order the live API gave on 2026-12-24.
const M = (id, title, year, votes) => ({ id, title, original_title: title, release_date: `${year}-01-01`, vote_count: votes, overview: "o" });
const T = (id, name, year, votes) => ({ id, name, original_name: name, first_air_date: `${year}-01-01`, vote_count: votes, overview: "o" });
const MOVIES = [
  M(1, "Watchmen", 2009, 9400), M(2, "Snowpiercer", 2013, 10100), M(3, "Mr. & Mrs. Smith", 2005, 11500), M(4, "Star Trek", 2009, 9900),
  M(5, "Avatar", 2009, 32000), M(6, "Severance", 2006, 700), M(7, "Star Wars", 1977, 21500), M(8, "Star Wars: The Force Awakens", 2015, 20200),
  M(9, "The Lord of the Rings", 1978, 900), M(10, "The Lord of the Rings: The Fellowship of the Ring", 2001, 26000), M(11, "The Lord of the Rings: The Two Towers", 2002, 22800),
  M(12, "The Lord of the Rings: The Return of the King", 2003, 25300), M(13, "Godfather", 1991, 40), M(14, "The Godfather", 1972, 21900), M(15, "The Godfather Part II", 1974, 13300),
  M(16, "Ocean's Eleven", 2001, 12400), M(17, "It's a Wonderful Life", 1946, 4600), M(18, "WALL·E", 2008, 19500), M(19, "Batman", 1989, 8000), M(20, "The Batman", 2022, 11500),
  M(21, "Friends: The Reunion", 2021, 1300), M(22, "Open Season", 2006, 3300), M(23, "Open Season 2", 2008, 1200), M(24, "Open", 2019, 60), M(25, "Pirates of the Caribbean: The Curse of the Black Pearl", 2003, 21300),
  M(26, "Pirates of the Caribbean: Dead Man's Chest", 2006, 16500), M(27, "Pirates of the Caribbean: At World's End", 2007, 14800), M(28, "Love", 2015, 2200), M(29, "Holiday", 1938, 260), M(30, "Fall", 2022, 4000), M(31, "The Fall", 2006, 1300),
];
const SHOWS = [
  T(101, "Watchmen", 2019, 1500), T(102, "Snowpiercer", 2020, 1500), T(103, "Mr. & Mrs. Smith", 2024, 500), T(104, "Star Trek", 1966, 1000), T(105, "Star Trek: The Next Generation", 1987, 1900),
  T(106, "Avatar: The Last Airbender", 2005, 4500), T(107, "Avatar: The Last Airbender", 2024, 1100), T(108, "Severance", 2022, 2600), T(109, "Law & Order", 1990, 640), T(110, "Law & Order: Special Victims Unit", 1999, 3900),
  T(111, "Law & Order: Criminal Intent", 2001, 500), T(112, "It's Always Sunny in Philadelphia", 2005, 2700), T(113, "M*A*S*H", 1972, 700), T(114, "Friends", 1994, 8500), T(115, "The Office", 2005, 4600), T(116, "The Bear", 2022, 1200),
];
const FETCHED = [];
global.fetch = async (url) => {
  const u = new URL(url);
  FETCHED.push(u);
  const kind = u.pathname.endsWith("/movie") ? "movie" : "tv";
  // A loose word search, as TMDb's is: every typed word starts a word of
  // the title once the punctuation is gone.
  const flat = (t) => t.toLowerCase().replace(/&/g, "and").replace(/['’*.:]/g, "");
  const words = flat(u.searchParams.get("query") ?? "").split(/[^a-z0-9]+/).filter(Boolean);
  const num = (w) => ({ 2: "ii" })[w] ?? w;
  const rows = (kind === "movie" ? MOVIES : SHOWS).filter((r) => {
    const t = flat(r.title ?? r.name).split(/[^a-z0-9]+/);
    return words.every((w) => t.some((x) => x.startsWith(w) || x.startsWith(num(w))));
  });
  return { ok: true, status: 200, json: async () => ({ results: rows }) };
};

(async () => {
  const media = require(at("src/lib/tmdbMedia.js"));
  const open = async (text, bar) => {
    const h = (await media.resolveTypedTitleChecked(text, bar)).hit;
    return h ? `${h.kind === "tv" ? "show" : "film"} ${h.title} ${h.year}` : null;
  };
  const all = async (bar, pairs) => {
    for (const [typed, want] of pairs) check(`"${typed}" → ${want ?? "a search"}`, await open(typed, bar), want);
  };

  say("\n1. Typed on the TV bar");
  await all("tv", [
    ["Watchmen", "show Watchmen 2019"], ["Snowpiercer", "show Snowpiercer 2020"], ["Mr and Mrs Smith", "show Mr. & Mrs. Smith 2024"], ["Star Trek", "show Star Trek 1966"],
    ["Law & Order", "show Law & Order 1990"], ["law and order", "show Law & Order 1990"], ["Avatar", "show Avatar: The Last Airbender 2005"], ["Its Always Sunny in Philadelphia", "show It's Always Sunny in Philadelphia 2005"],
    ["MASH", "show M*A*S*H 1972"], ["Severance season 2", "show Severance 2022"], ["the office", "show The Office 2005"], ["Bear", "show The Bear 2022"], ["Star Wars", "film Star Wars 1977"], ["Star Trek 1987", "show Star Trek: The Next Generation 1987"],
  ]);
  say("\n   …and on the Movies bar");
  await all("movie", [
    ["Star Wars", "film Star Wars 1977"], ["The Lord of the Rings", "film The Lord of the Rings: The Fellowship of the Ring 2001"], ["Lord of the Rings", "film The Lord of the Rings: The Fellowship of the Ring 2001"],
    ["Godfather", "film The Godfather 1972"], ["the godfather part 2", "film The Godfather Part II 1974"], ["Oceans Eleven", "film Ocean's Eleven 2001"], ["its a wonderful life", "film It's a Wonderful Life 1946"], ["Wall E", "film WALL·E 2008"],
    ["Batman", "film Batman 1989"], ["Fall", "film Fall 2022"], ["Friends", "show Friends 1994"], ["Severance", "show Severance 2022"], ["Watchmen", "film Watchmen 2009"], ["Open Season 2", "film Open Season 2 2008"],
    ["Pirates of the Caribbean", "film Pirates of the Caribbean: The Curse of the Black Pearl 2003"], ["love", null], ["holiday", null], ["something funny", null],
  ]);

  say("\n2. The category the words ask for");
  const { askedCategory } = require(at("src/lib/askedCategory.js"));
  const asks = {
    Books: ["books about the sea", "a book about the sea", "show me books about the sea", "Books like Where the Crawdads Sing", "novels set in Italy", "beach reads", "a good read", "something to read on the plane", "i want to read a book about dogs", "book by stephen king"],
    Movies: ["movies about the sea", "movies based on books", "movies about writing books", "a scary movie", "films with a twist"],
    "TV Shows": ["tv shows about the sea", "shows like Lioness", "a show about cooking", "tv shows based on books", "crime shows"],
    Wine: ["wine for steak", "a wine that goes with salmon", "sweet red wine", "wines under $20"],
  };
  for (const [cat, list] of Object.entries(asks)) check(`${cat}: ${list.length} ways of asking`, list.filter((t) => askedCategory(t) !== cat), []);
  const never = ["Green Book", "The Book of Eli", "Book Club", "The Book Thief", "The Truman Show", "Scary Movie", "the office show", "show me something funny", "something about the sea", "Days of Wine and Roses", "The Good Place"];
  check(`titles and plain moods name none (${never.length})`, never.filter((t) => askedCategory(t) !== null), []);

  say("\n3. Only a title, misspelt or cut short");
  const { typedIsTitle } = require(at("src/lib/titleWords.js"));
  const yes = [["ted laso", "Ted Lasso"], ["only murders", "Only Murders in the Building"], ["curb", "Curb Your Enthusiasm"], ["severance season 2", "Severance"], ["the bare", "The Bear"], ["shashank redemption", "The Shawshank Redemption"], ["ET", "E.T. the Extra-Terrestrial"], ["seven", "Se7en"], ["barbie movie", "Barbie"]];
  const no = [["like ted lasso but darker", "Ted Lasso"], ["shows like Lioness", "Lioness"], ["funnier than the office", "The Office"], ["something funny", "Funny People"], ["love", "Love Actually"], ["books about the sea", "The Old Man and the Sea"], ["a scary movie", "Scary Movie"], ["movies with tom hanks", "Cast Away"]];
  check("opens", yes.filter(([a, b]) => !typedIsTitle(a, b)), []);
  check("stays a reference or a mood", no.filter(([a, b]) => typedIsTitle(a, b)), []);
  const page = read("app/page.tsx");
  check("the page: the title check first, then the misspelt title, then the category words", (() => { const a = page.indexOf("let typedAnchor = namedAnchor;"); const b = page.indexOf("if (mood?.isTitle && mood.goTo)"); const c = page.indexOf("askedCategory(typedText)"); const d = page.indexOf("if (typedAnchor) {"); return a > 0 && a < b && b < c && c < d; })(), true);
  check("the asked search runs once, with no title check", /\{ asked: true \}\);/.test(page) && page.includes("typedText && !parsedMood && !opts?.asked ? resolveTypedAnchor"), true);
  check("spoken books search Books", page.includes('if (askedCategory(transcript) === "Books") return booksSearch(true);'), true);

  say("\n4. Wine");
  const W = require(at("src/lib/wineShelf.js"));
  const R = require(at("src/lib/wineReks.js"));
  const ctx = (band, disliked = []) => ({ kind: "set", count: 8, anchor: { name: "Caymus Cabernet Sauvignon", description: "Plush.", category: "wine" }, anchorPrice: null, anchorPriceSource: null, band, shelf: null, shelfSnap: false, seen: [], disliked, favorite: null, chained: null, kept: [] });
  const first = "The PRICE range below comes first.";
  check("an unknown or high price: the range outranks the store", [R.buildWineReksPrompt("V", ctx(null)).includes(first), R.buildWineReksPrompt("V", ctx({ min: 59, max: 122, chip: null })).includes(first)], [true, true]);
  check("an everyday price keeps the store rule alone", R.buildWineReksPrompt("V", ctx({ min: 0, max: 20, chip: "under20" })).includes(first), false);
  check("strangers with a shared first word", [["Robert Mondavi Cabernet", "Robert Hall Cabernet"], ["Chateau Ste. Michelle Merlot", "Château Montelena Cabernet"], ["Black Box Merlot", "Black Stallion Cabernet"], ["Silver Oak Cabernet", "Silver Ghost Cabernet"]].filter(([a, b]) => W.sameProducer(a, b)), []);
  check("the same house still is", [["Decoy Cabernet Sauvignon", "Decoy Merlot"], ["Robert Mondavi Cabernet", "Robert Mondavi Private Selection Merlot"], ["Chateau Ste. Michelle Merlot", "Château Ste Michelle Riesling"], ["Josh Cellars Cabernet", "Josh Cellars Reserve Merlot"]].filter(([a, b]) => !W.sameProducer(a, b)), []);
  const eight = ["Cabernet", "Merlot", "Pinot Noir", "Zinfandel", "Rosé", "Chardonnay", "Sauvignon Blanc", "Red Blend"].map((g) => `Decoy ${g}`);
  check("the model hears each producer once", R.buildWineReksUser(ctx(null, [...eight, "Meiomi Pinot Noir"])).split("DISLIKED: ")[1], "Decoy Cabernet, Meiomi Pinot Noir");
  const D = require(at("src/lib/wineDislikes.js"));
  const v = (name, action, day) => ({ name, action, at: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z` });
  check("a producer liked after the no is off the list; one disliked after the like is on it", D.standingDislikes([v("Decoy Merlot", "dislike", 1), v("Decoy Cabernet", "like", 5), v("Meiomi Pinot Noir", "save", 2), v("Meiomi Pinot Noir", "dislike", 6), v("Apothic Red", "dislike", 3)]), ["Meiomi Pinot Noir", "Apothic Red"]);
  const TABLES = {
    reksnap_signals: [{ item_name: "Apothic Red", item_category: "wine", action: "dislike", created_at: "2026-12-02" }, { item_name: "Jaws", item_category: "movies", action: "dislike", created_at: "2026-12-02" }],
    user_likes: [{ title: "Decoy Merlot", action: "dislike", created_at: "2026-12-03", year: null }],
  };
  const from = (t) => { const q = {}; for (const k of ["select", "eq", "ilike", "in", "order", "gte", "limit", "insert", "maybeSingle"]) q[k] = () => q; q.then = (r) => r({ data: TABLES[t] ?? [], error: null }); return q; };
  seed(at("src/lib/supabaseServer.js"), { supabaseServer: { from } });
  check("the no's of both lanes, movies left out", await D.loadWineDislikes({ from }, "anon_agent_s48"), ["Decoy Merlot", "Apothic Red"]);
  const post = (route, body) => route.POST(new Request("http://t.test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  const prefs = require(at("app/api/prefs/route.js"));
  check("the chip lane reads both too", (await (await post(prefs, { clientId: "anon_agent_s48", category: "Wine" })).json()).dislikedTitles, ["Apothic Red", "Decoy Merlot"]);
  check("Movies reads its own table only", (await (await post(prefs, { clientId: "anon_agent_s48", category: "Movies" })).json()).dislikedTitles, ["Decoy Merlot"]);

  say("\n5. Movie and show cards");
  const llmFile = at("src/lib/llm.js");
  let wrote = 0;
  let reply = null;
  seed(llmFile, { ...require(llmFile), llmCall: async () => { wrote++; return { text: JSON.stringify({ long: "Old style." }), usage: null, finishReason: "stop", refusal: "" }; }, llmJson: async () => ({ parsed: reply, result: { provider: "stub", model: "stub" } }) });
  const { completeLongIfMissing } = require(at("src/lib/anchorCompletion.js"));
  const row = (cat) => ({ id: "00000000-0000-4000-8000-000000000048", item_name: "Lioness", item_category: cat, short_description: "S.", long_description: null });
  const store = { from: () => { const q = {}; for (const k of ["update", "eq", "is"]) q[k] = () => q; q.then = (r) => r({ error: null }); return q; } };
  const outcomes = [];
  for (const c of ["movies", "tv", "tv shows", "TV Shows", "film"]) outcomes.push(await completeLongIfMissing(store, row(c)));
  check("nothing is written under a movie or show's synopsis", [outcomes, wrote], [Array(5).fill("synopsis_only"), 0]);
  check("a product card still gets its details", [await completeLongIfMissing(store, row("kitchen tool")), wrote], ["completed", 1]);
  check("a card sent before keeps its text", await completeLongIfMissing(store, { ...row("tv"), long_description: "As it was sent." }), "already_rich");
  check("Share doesn't ask for one", /const needsCompletion = !row\.long_description && !MEDIA_CATEGORIES\.has\(/.test(read("app/api/share/route.ts")), true);
  const rs = read("src/components/RekSnapResults.tsx");
  check("no Show details on a movie or show anchor", rs.includes("expandable={!anchorIsHealthMedical && !anchorIsMedia}") && rs.includes("long={anchorIsHealthMedical || anchorIsMedia ? undefined : anchorLong ?? undefined}"), true);

  say("\n   The mood parse answers a misspelt title");
  seed(at("src/lib/apiUsage.js"), { capGate: async () => null });
  const mood = require(at("app/api/mood/route.js"));
  SHOWS.push(T(120, "Ted Lasso", 2020, 2100));
  const ask = async (transcript, source = "typed") => { const j = await (await post(mood, { clientId: "anon_agent_s48", transcript, barCategory: "TV Shows", source })).json(); return [j.isTitle, j.goTo?.name ?? null]; };
  reply = { category: "TV Shows", lane: "Comedy", refiner: null, keywords: [], go_to: "Ted Lasso", price: null, mapped: true, closest: [] };
  check('"ted laso" is the title', await ask("ted laso"), [true, "Ted Lasso"]);
  check('"like ted lasso but darker" is not', await ask("like ted lasso but darker"), [false, "Ted Lasso"]);
  check("a spoken one steers, as before", await ask("ted lasso", "voice"), [false, "Ted Lasso"]);

  say("\n6. The review");
  const openai = require(at("app/api/openai/route.js"));
  check("a prompt no search would send is refused", (await post(openai, { clientId: "anon_agent_s48", prompt: "x".repeat(100_001) })).status, 413);
  const nextConfig = require(path.join(ROOT, "next.config.js"));
  check("the unused image resizer is off", nextConfig.images, { unoptimized: true });
  check("telenovelas stay out of the TV pools", /if \(kind === "tv"\) without\.push\(10766\);/.test(read("src/lib/slotRecipe.ts")), true);
  check("trailers filed with no language count", (read("src/lib/tmdbMedia.ts").match(/include_video_language: "en,null"/g) ?? []).length, 2);

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();
