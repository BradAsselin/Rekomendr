/* eslint-disable no-console */
//
// scripts/validate-s51-book-endings.cjs — S51 (Brad, 2026-12-28: "change the
// book writing instructions, we worked on tuning that out of the other
// lanes"). Books closed "You'll catch yourself…" or "Slow and cold, with…"
// card after card:
//   1. the rules: five ways in, one per card, and no worn line in them;
//   2. every writer of a book's text reads them, each call starting where it
//      should; Movies, TV and Wine prompts are byte-for-byte what they were;
//   3. a line of our own examples, or a stub, never ships as a card's text.
// The real modules and route; the model is a stub. How the wording performs
// was counted on the real AI: docs/SESSION_LOG.md, Session 51.
//
//   node scripts/validate-s51-book-endings.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s51-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/reksnap/route.ts", "src/engine/rekomendrEngine.ts",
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
Object.assign(process.env, { MINT_SIGNING_SECRET: "s51", ANTHROPIC_API_KEY: "stub", OPENAI_API_KEY: "stub", TMDB_API_KEY: "stub" });
for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
const at = (p) => path.join(OUT, p);
const seed = (f, exports) => { require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
const calls = [];
let replies = [];
seed(at("src/lib/llm.js"), {
  ...require(at("src/lib/llm.js")),
  llmCall: async (req) => { calls.push(req); return { text: JSON.stringify(replies.shift() ?? {}), usage: null, finishReason: "stop", refusal: "" }; },
});
seed(at("src/lib/apiUsage.js"), { capGate: async () => null });
const mem = {};
globalThis.localStorage = globalThis.sessionStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v), removeItem: (k) => delete mem[k] };

const C = require(at("src/lib/bookClose.js"));
const V = require(at("src/lib/bookVoice.js"));
const engine = require(at("src/engine/rekomendrEngine.js"));
const { POST } = require(at("app/api/reksnap/route.js"));
const { signAnchor } = require(at("src/lib/mintToken.js"));
const CLIENT = "anon_agent_s51_val";
// Which way in a prompt gives each place in its list (or its one card).
const ways = (p) => (p.match(/(?:item \d(?: \(and \d+\))?|this close) opens on ([^—]+) —/g) ?? []).map((l) => C.BOOK_ENTRIES.findIndex((e) => l.includes(`opens on ${e.opens} —`)));

(async () => {
  say("\n1. The rules");
  check("five ways in, all different, each example tied to its own made-up novel", [C.BOOK_ENTRIES.length, new Set(C.BOOK_ENTRIES.map((e) => e.opens)).size, new Set(C.BOOK_ENTRIES.map((e) => e.novel)).size], [5, 5, 5]);
  const six = C.bookCloseRules(6, 3);
  check("a set: each place takes the next way, the sixth starts over", [ways(six), six.includes("item 1 (and 6) opens on")], [[3, 4, 0, 1, 2], true]);
  check("three cards get three ways", ways(C.bookCloseRules(3, 4)), [4, 0, 1]);
  const lone = C.bookCloseRules(1, 2);
  check("a lone card's prompt holds its one way and no other", [ways(lone), C.BOOK_ENTRIES.filter((e) => lone.includes(e.like)).length], [[2], 1]);
  const said = [...C.BOOK_ENTRIES.map((e) => e.like), six.match(/- RIGHT \(fictional title, full blurb\): '([^\n]+)'/)[1]];
  check("no example says \"You'll\", \"catch yourself\" or \"X and Y, with…\"", said.filter((l) => /you'll|(catch|find) yourself|^\w+ and \w+, with/i.test(l)), []);
  check("…and the only place the worn words stand is the line that retires them", six.split("\n").filter((l) => /(catch|find) yourself|you'll/i.test(l)).length, 1);
  const titles = ["Dune", "Beloved", "The Hobbit", "Educated", "Gone Girl", "Pride and Prejudice", "Sapiens", "The Road", "Lonesome Dove", "Frankenstein", "Moby-Dick", "1984"];
  check("titles spread over all five ways; a title always gets the same one", [new Set(titles.map(C.bookEntryFor)).size, C.bookEntryFor(" dune ") === C.bookEntryFor("Dune")], [5, true]);

  say("\n2. Every writer reads them");
  const prompts = [];
  const item = (t, short = `A clerk opens a box marked ${t}.`) => ({ title: t, year: 2001, author: "A. Writer", short, long: "Long.", genre: "Drama", vibeTags: [] });
  let reply = [];
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("/api/openai")) return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    prompts.push(JSON.parse(init.body).prompt);
    return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
  };
  const search = async (category, text) => {
    prompts.length = 0;
    await engine.getTop5FromEngine({ category, rawQuery: `${category}||||${text}||mode:ai`, likedTitles: [], dislikedTitles: [], watchedTitles: [], shortlist: [] }).catch(() => {});
    const of = (n) => prompts.find((p) => p.startsWith("You are Rekomendr") && new RegExp(`Generate ${n} `).test(p));
    return { recall: of(3), main: prompts.find((p) => !/THIS IS THE RECALL SLOT/.test(p)) };
  };
  reply = ["One", "Two", "Three", "Four", "Five", "Six"].map((t) => item(t));
  const b = await search("Books", "a cozy mystery");
  const main = ways(b.main);
  check("a search: the first four and the recall card are five different ways", [main.length, new Set([...main.slice(0, 4), ways(b.recall)[0]]).size], [5, 5]);
  check("…two searches needn't start alike", new Set((await Promise.all(["the sea", "a heist", "something funny", "a sad family story", "ghosts"].map(async (w) => C.bookEntryFor(`Vertical: Books | User text: ${w} | Mode: ai`))))).size > 1, true);

  const LINE = "A desert heir learns to ride what everyone else runs from.";
  const post = async (body) => (await POST(new Request("http://x/api/reksnap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))).json();
  const anchor = (name, category = "books") => ({ detectedItem: { name, description: LINE, category }, token: signAnchor({ name, category, short: LINE, long: null, clientId: CLIENT }) });
  replies = [{ short: "A desert heir learns to ride the worms. The spice runs out in ten days. The water in the glass starts to feel like a decision." }];
  await post({ typed: { text: "Dune", clientId: CLIENT, kind: "book", known: true } });
  const typed = calls.at(-1).system;
  check("a book by name: one way, chosen by its title", [ways(typed), typed === V.bookShortPrompt("Dune")], [[C.bookEntryFor("Dune")], true]);
  const chain = async (name, category, extra = {}) => {
    const a = anchor(name, category);
    return post({ chain: { kind: "reroll", mode: "similar", trail: [], excludeNames: [], rejectedNames: [], standalone: true, clientId: CLIENT, detectedItem: a.detectedItem, anchorToken: a.token, ...extra } });
  };
  await chain("Dune", "books");
  const five = calls.at(-1).system;
  check("its five: the Books voice, starting one way past the card above", [five.includes("TELL THE STORY"), five.includes("DIFFERENTIATOR RULE"), ways(five)[0]], [true, false, (C.bookEntryFor("Dune") + 1) % 5]);
  check("…and the set's own rules stand", ["RE-ROLL RULE: every previously seen name is banned", "exactly 5 items", '"author": string', "NEVER recommend any name in the REJECTED list"].filter((l) => !five.includes(l)), []);
  await chain("Dune", "books", { kind: "steer", chained: { name: "Hyperion", description: LINE, category: "books" } });
  check("a card's More like this too", [calls.at(-1).system.includes("TELL THE STORY"), ways(calls.at(-1).system)[0]], [true, (C.bookEntryFor("Hyperion") + 1) % 5]);
  const back = async (n) => {
    const a = anchor("Dune");
    return post({ backfill: { detectedItem: a.detectedItem, mode: "similar", excludeNames: Array.from({ length: n }, (_, i) => `Book ${i}`), rejectedNames: [], clientId: CLIENT, token: a.token } });
  };
  await back(5);
  const r1 = calls.at(-1).system;
  await back(6);
  check("each replacement card takes the next way", [r1.includes("TELL THE STORY"), ways(r1).length, (ways(r1)[0] + 1) % 5 === ways(calls.at(-1).system)[0]], [true, 1, true]);

  // Everyone else: the prompt function's other branches, untouched.
  const src = fs.readFileSync(path.join(ROOT, "src/engine/rekomendrEngine.ts"), "utf8").replace(/\r\n/g, "\n");
  check("the Movies and TV close is where it was", ["put the reader inside the night — what watching this actually feels like", "'Halfway in you stop checking your phone without noticing.'"].filter((l) => !src.includes(l)), []);
  const m = await search("Movies", "a heist");
  check("a Movies prompt holds none of this", [m.main.includes("made-up novels"), m.main.includes("put the reader inside the night")], [false, true]);
  await chain("Oban 14", "scotch", { standalone: false });
  check("nor does a scotch's", [calls.at(-1).system.includes("TELL THE STORY"), calls.at(-1).system.includes("DIFFERENTIATOR RULE")], [false, true]);

  say("\n3. What never ships");
  const good = "A captain hunts one whale. The crew signs on anyway.";
  check("a line of our own examples comes off the card", C.unborrowed(`${good} By the third chapter on ropes you’re reading the margins, not the page, and still hooked.`), good);
  check("…a line that only sounds like one stays", ["The lamp by the bed stays on past midnight.", "By the last party you're watching the green light, not the dancers.", "The gossip turns out to be the point."].map((l) => C.unborrowed(`${good} ${l}`) === `${good} ${l}`), [true, true, true]);
  reply = [item("Real One"), item("Stub", "Placeholder."), item("Stub Two", "Skip."), item("Real Two"), item("Real Three"), item("Real Four")];
  for (const k of Object.keys(mem)) delete mem[k];
  const set = await engine.getMoreLikeThisSet({ seed: { title: "Dune" }, category: "Books", rawQuery: "Books||||Dune||mode:ai" });
  check("\"Placeholder.\" and \"Skip.\" are not books' texts: no card", set.map((r) => r.title).filter((t) => /^Stub/.test(t)), []);
  replies = [{ reks: [{ name: "Hyperion", author: "Dan Simmons", description: `${good} His yellow raincoat ruins yellow raincoats. The table splits early.`, category: "book" }, { name: "Nothing", author: "X", description: "Skip.", category: "book" }] }];
  check("the same on the server", (await chain("Dune", "books")).reks.map((r) => [r.name, r.description]), [["Hyperion", `${good} The table splits early.`]]);

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { process.stderr.write(String(e.stack || e) + "\n"); process.exit(1); });
