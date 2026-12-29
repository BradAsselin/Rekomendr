/* eslint-disable no-console */
//
// scripts/validate-s52-real-books.cjs — S52 (Brad, 2026-12-28: the real-book
// check). A Books search could name a book that doesn't exist ("Rogue Heist"
// by "Various"). Films and shows have been checked since S1.5; now books:
//   1. the verdict: this author's book, under any name it has had;
//   2. asked while the card is being written, so nobody waits; a slow or
//      silent book site never holds a card long, and never empties a set;
//   3. the search stream carries the verdict and the engine drops the fakes;
//   4. the five under a typed book, a replacement and a snapped book too.
// The real modules and routes; the model and Open Library are stubs.
//
//   node scripts/validate-s52-real-books.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s52-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/reksnap/route.ts", "app/api/openai/route.ts", "src/engine/rekomendrEngine.ts",
    "--outDir", OUT, "--rootDir", ".", "--module", "commonjs", "--target", "es2020",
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
console.info = console.warn = console.error = console.log = () => {};
Object.assign(process.env, { MINT_SIGNING_SECRET: "s52", ANTHROPIC_API_KEY: "stub", OPENAI_API_KEY: "stub", TMDB_API_KEY: "stub" });
for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
const at = (p) => path.join(OUT, p);
const seed = (f, exports) => { require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();

// The model writes its reply in pieces, a tick apart.
let replies = [];
let tick = 0;
const wrote = []; // [text so far ends with…, when]
seed(at("src/lib/llm.js"), {
  ...require(at("src/lib/llm.js")),
  llmCall: async (req, onDelta) => {
    const next = replies.shift() ?? [];
    const text = typeof next === "string" ? next : JSON.stringify(next);
    for (let i = 0; i < text.length; i += 30) {
      if (req.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
      onDelta?.(text.slice(i, i + 30));
      await (tick ? wait(tick) : new Promise((r) => setImmediate(r)));
    }
    wrote.push(Date.now());
    return { text, usage: null, finishReason: "stop", refusal: "" };
  },
});
seed(at("src/lib/apiUsage.js"), { capGate: async () => null });

// Open Library: a shelf of titles, each with a mood.
const doc = (title, author, extra = {}) => ({ title, author_name: author ? [author] : undefined, ...extra });
const SHELF = {
  "the hot rock": [doc("The hot rock", "Donald E. Westlake")],
  "dune": [doc("Dune", "Frank Herbert")],
  "norwegian wood": [doc("ノルウェイの森", "村上春樹", { author_alternative_name: ["Haruki Murakami"] }), doc("Norwegian Wood", "Lars Mytting")],
  "rogue heist": [doc("Gentleman and a Thief", "Dean Jobb")],
  "the italian job": [doc("The Italian Job", "Gabriele Marcotti", { readinglog_count: 11 })],
  "saga": [doc("Saga, Vol. 1", "Brian K. Vaughan")],
  "beowulf": [doc("Beowulf", "Seamus Heaney")],
};
let site = "up"; // up | slow | down
let asked = [];
const openLibrary = async (url) => {
  const u = new URL(String(url));
  const q = u.searchParams.get("q");
  const k = (q ? q.replace(/^title:\((.*)\)$/, "$1") : u.searchParams.get("title")).toLowerCase();
  asked.push({ k, at: Date.now(), url: String(url) });
  if (site === "down") return new Response("busy", { status: 503 });
  if (site === "slow") await wait(60000).catch(() => {});
  return new Response(JSON.stringify({ docs: SHELF[k] ?? (/^real /.test(k) ? [doc(k, "A. Writer")] : []) }), { status: 200, headers: { "content-type": "application/json" } });
};
const { judgeReal } = require(at("src/lib/openLibrary.js"));
const { BookChecks, HOLD_MS } = require(at("src/lib/bookChecks.js"));
const { POST: OPENAI } = require(at("app/api/openai/route.js"));
const { POST: SNAP } = require(at("app/api/reksnap/route.js"));
const { signAnchor } = require(at("src/lib/mintToken.js"));
const mem = {};
globalThis.localStorage = globalThis.sessionStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v), removeItem: (k) => delete mem[k] };
const engine = require(at("src/engine/rekomendrEngine.js"));
const CLIENT = "anon_agent_s52_val";

// The browser's calls go to the real route; the route's go to Open Library.
const bodies = [];
globalThis.fetch = async (url, init) => {
  const s = String(url);
  if (s.includes("openlibrary.org")) {
    const answer = openLibrary(url);
    const signal = init?.signal;
    if (!signal) return answer;
    return Promise.race([answer, new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))))]);
  }
  if (s.includes("/api/openai")) {
    bodies.push(JSON.parse(init.body));
    return OPENAI(new Request("http://x/api/openai", { method: "POST", headers: { "content-type": "application/json" }, body: init.body }));
  }
  return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
};
const pick = (title, author = "A. Writer") => ({ title, year: 2001, author, short: `A clerk opens a box marked ${title}. The box is warm. The lunch goes cold beside it.`, long: "Long.", genre: "Drama", vibeTags: [] });

(async () => {
  say("\n1. The verdict");
  const J = (docs, t, a) => judgeReal(docs, t, a);
  check("this author's book", J(SHELF["the hot rock"], "The Hot Rock", "Donald Westlake"), true);
  check("a translated one, by its own author, whatever it was first called", J(SHELF["norwegian wood"], "Norwegian Wood", "Haruki Murakami"), true);
  check("…filed only in another script: can't tell the author, but the search knew the title", J([doc("Преступление", "Достоевский")], "Преступление", "Fyodor Dostoevsky"), null);
  check("no such book", [J(SHELF["rogue heist"], "Rogue Heist", "Various"), J([], "Big Little Breakdown", "Liane Moriarty")], [false, false]);
  check("a real title, someone else's book: the card would credit the wrong person", J(SHELF["the italian job"], "The Italian Job", "Troy Kennedy Martin"), false);
  check("…unless it's so widely read that the slip is likelier ours", J([doc("Emma", "Jane Austen", { readinglog_count: 1465 })], "Emma", "J. Austin"), null);
  check("anonymous books stand on their title", [J(SHELF.beowulf, "Beowulf", "Anonymous"), J(SHELF.beowulf, "Beowulf: A New Telling", "Unknown")], [true, true]);
  check("no author named: a known title is real, silence isn't, anything else can't be told", [J(SHELF.dune, "Dune", null), J([], "Dune Buggy Nights", null), J(SHELF.dune, "Dune Buggy Nights", null)], [true, false, null]);
  check("\"Na'ima\" and \"Unknown Pleasures\" are not nobody", [J([], "X Y Z", "Na'ima B. Robert"), J([doc("Joy", "Peter Hook")], "Joy", "Peter Hook")], [false, true]);

  {
    // "Saga, Volume 1" is filed under other spellings of its number.
    const { isRealBook } = require(at("src/lib/openLibrary.js"));
    const ways = ["Saga, Volume 1", "Saga Vol. 1", "Saga: Book One", "Saga, Volume 1: The Will"];
    check("a numbered volume is asked for by its series", await Promise.all(ways.map((t) => isRealBook(t, "Brian K. Vaughan"))), ways.map(() => true));
    asked = [];
    await isRealBook("The No. 1 Ladies' Detective Agency", "Alexander McCall Smith");
    check("…and a number inside a title stays", /no 1 ladies/.test(asked[0].k), true);
    asked = [];
  }

  say("\n2. While it's being written");
  tick = 5;
  asked = [];
  replies = [[pick("The Hot Rock", "Donald E. Westlake"), pick("Rogue Heist", "Various"), pick("Dune", "Frank Herbert")]];
  const lines = async (body) => {
    const res = await OPENAI(new Request("http://x/api/openai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "p", clientId: CLIENT, stream: "ndjson", ...body }) }));
    const got = [];
    const rd = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { got.push({ ...JSON.parse(buf.slice(0, i)), at: Date.now() }); buf = buf.slice(i + 1); }
    }
    return got;
  };
  let got = await lines({ books: true });
  const cards = got.filter((l) => l.type === "item");
  check("each pick goes out with its verdict", cards.map((l) => [l.item.title, l.item.real]), [["The Hot Rock", true], ["Rogue Heist", false], ["Dune", true]]);
  check("asked before its card was finished, once each", [asked.map((a) => a.k), asked[0].at < cards[0].at, asked[2].at < cards[2].at], [["the hot rock", "rogue heist", "dune"], true, true]);
  check("the title and author go out, nothing about the person", asked.every((a) => !a.url.includes(CLIENT) && [...new URL(a.url).searchParams.keys()].sort().join() === "fields,limit,q"), true);
  check("…and not the slow part (editions)", asked.some((a) => a.url.includes("editions")), false);
  asked = [];
  replies = [[pick("The Hot Rock")]];
  got = await lines({});
  check("other searches ask nothing and look as they did", [asked.length, "real" in got[0].item, got.at(-1).type], [0, false, "done"]);

  const c = new BookChecks();
  asked = [];
  c.peek('{"title": "Real Quoted \\"Title\\"", "year": 2001');
  c.peek('{"title": "Real Quoted \\"Title\\"", "year": 2001, "author": "A. Wri');
  check("not asked on half an author", asked.length, 0);
  c.peek('{"title": "Real Quoted \\"Title\\"", "year": 2001, "author": "A. Writer"');
  c.peek('{"title": "Real Quoted \\"Title\\"", "year": 2001, "author": "A. Writer", "short": "A clerk');
  check("asked once when both are whole, quotes and all", asked.map((a) => a.k), ["real quoted title"]);

  site = "slow";
  let t = Date.now();
  const held = await new BookChecks().verdict("Real Slow One", "A. Writer");
  const took = Date.now() - t;
  check("a silent book site holds a finished card a moment, then it goes up", [held, took >= HOLD_MS - 50 && took < HOLD_MS + 600], [null, true]);
  t = Date.now();
  await new BookChecks().keep([1, 2, 3, 4, 5].map((n) => `Real Slow ${n}`), (x) => ({ title: x, author: "A. Writer" }));
  check("…five together wait no longer than one", Date.now() - t < HOLD_MS + 600, true);
  site = "down";
  check("a book site that's down empties nothing", (await new BookChecks().keep(["Real Down 1", "No Such Book"], (x) => ({ title: x, author: "A. Writer" }))).length, 2);
  site = "up";
  check("…and its silence isn't remembered", await new BookChecks().verdict("Real Down 1", "A. Writer"), true);

  say("\n3. The set of five");
  tick = 0;
  const top5 = async (words) => {
    for (const k of Object.keys(mem)) delete mem[k];
    bodies.length = 0;
    return engine.getTop5FromEngine({ category: "Books", rawQuery: `Books||||${words}||mode:ai`, likedTitles: [], dislikedTitles: [], watchedTitles: [], shortlist: [], onCards: () => true });
  };
  const isRecall = (b) => /RECALL SLOT/.test(b.prompt);
  // Recall and main start together, recall first.
  replies = [[pick("Real R1"), pick("Real R2")], [pick("Real 1"), pick("Rogue Heist", "Various"), pick("Real 2"), pick("Big Little Breakdown"), pick("Real 3"), pick("Real 4")]];
  let r = await top5("a heist story");
  check("five, all real, none of the inventions", [r.reks.length, r.reks.map((x) => x.title).filter((x) => !/^Real /.test(x))], [5, []]);
  check("the search says it's for books", bodies.map((b) => b.books), bodies.map(() => true));
  replies = [[pick("Fake R")], [pick("Fake 1"), pick("Fake 2")], [pick("Fake 3")], [pick("Fake 4")]];
  r = await top5("nothing real");
  check("nothing real at all: it says so, plainly, with no cards", [r.reks.length, /couldn't confirm is real/.test(r.notice ?? "")], [0, true]);
  site = "down";
  replies = [[pick("Any R")], [pick("Any 1"), pick("Any 2"), pick("Any 3"), pick("Any 4"), pick("Any 5")]];
  r = await top5("the site is down");
  check("the book site down: the five still come", r.reks.length, 5);
  site = "up";

  for (const k of Object.keys(mem)) delete mem[k];
  bodies.length = 0;
  replies = [[pick("Fake 9"), pick("Real 9"), pick("Real 10"), pick("Real 11")]];
  const swap = await engine.getBackfillRek?.({ category: "Books", rawQuery: "Books||||a heist story||mode:ai", current: [], likedTitles: [], dislikedTitles: [], watchedTitles: [] }).catch((e) => ({ err: String(e) }));
  if (swap) {
    check("a replacement: the first real one, taken as it's written", [swap.rek?.title, bodies[0]?.stream, bodies[0]?.books], ["Real 9", "ndjson", true]);
  }

  {
    // A reply that starts and never ends: the clock runs past the first byte.
    const realTimeout = global.setTimeout;
    const realFetch = global.fetch;
    global.setTimeout = (fn, ms, ...x) => realTimeout(fn, ms === 90000 ? 60 : ms, ...x);
    global.fetch = async (url, init) =>
      new Response(new ReadableStream({ start: (c) => init.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError"))) }), { headers: { "content-type": "application/x-ndjson" } });
    for (const k of Object.keys(mem)) delete mem[k];
    const hung = await Promise.race([
      engine.getBackfillRek({ category: "Books", rawQuery: "Books||||a heist story||mode:ai", current: [], likedTitles: [], dislikedTitles: [], watchedTitles: [] }),
      new Promise((r) => realTimeout(() => r("hung"), 3000)),
    ]);
    global.setTimeout = realTimeout;
    global.fetch = realFetch;
    check("a replacement whose reply never ends gives up", hung, { rek: null, exhausted: false });
  }

  say("\n4. The snap lane");
  const LINE = "A desert heir learns to ride what everyone else runs from.";
  const snap = async (body) => (await SNAP(new Request("http://x/api/reksnap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))).json();
  const token = signAnchor({ name: "Dune", category: "books", short: LINE, long: null, clientId: CLIENT });
  const anchor = { name: "Dune", description: LINE, category: "books" };
  const rek = (name, author = "A. Writer") => ({ name, author, description: `A clerk opens a box marked ${name}. The box is warm. The lunch goes cold.`, category: "book" });
  tick = 5;
  asked = [];
  wrote.length = 0;
  replies = [{ reks: [rek("Real A"), rek("Rogue Heist", "Various"), rek("Real B"), rek("Real C"), rek("Real D")] }];
  let s = await snap({ chain: { kind: "reroll", mode: "similar", trail: [], excludeNames: [], rejectedNames: [], standalone: true, clientId: CLIENT, detectedItem: anchor, anchorToken: token } });
  check("the five under a typed book: four real ones, not five with an invention", s.reks?.map((x) => x.name), ["Real A", "Real B", "Real C", "Real D"]);
  check("…asked while they were being written", asked.slice(0, 4).every((a) => a.at <= wrote[0]), true);
  const back = (name, author) => {
    replies = [{ rek: rek(name, author) }];
    return snap({ backfill: { detectedItem: anchor, mode: "similar", excludeNames: [], rejectedNames: [], clientId: CLIENT, token } });
  };
  check("a replacement that doesn't exist is no card; a real one is", [(await back("Rogue Heist", "Various")).rek, (await back("Real E")).rek?.name], [null, "Real E"]);
  asked = [];
  replies = [{ reks: [{ name: "Oban 14", description: "Smokier. Salt and honey. Long.", category: "scotch" }] }];
  const scotch = signAnchor({ name: "Talisker 10", category: "scotch", short: LINE, long: null, clientId: CLIENT });
  s = await snap({ chain: { kind: "reroll", mode: "similar", trail: [], excludeNames: [], rejectedNames: [], clientId: CLIENT, detectedItem: { ...anchor, name: "Talisker 10", category: "scotch" }, anchorToken: scotch } });
  check("a scotch is never looked up as a book", [s.reks?.length, asked.length], [1, 0]);

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { process.stderr.write(String(e.stack || e) + "\n"); process.exit(1); });
