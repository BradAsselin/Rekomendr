/* eslint-disable no-console */
//
// scripts/validate-s44-typed-books.cjs — S44 (Brad, 2026-12-24): a book
// typed by name ("Moby Dick") lands as the anchor, not a set about the sea.
// Drives /api/reksnap from source with the model and Open Library stubbed.
// No keys, no network.
//
//   node -r ./scripts/npx-shim.cjs scripts/validate-s44-typed-books.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s44-validate-"));
const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
execFileSync(
  "npx",
  ["tsc", "app/api/reksnap/route.ts", "src/lib/mintToken.ts", "--outDir", OUT, "--rootDir", ".", "--module", "commonjs", "--target", "es2020", "--moduleResolution", "node", "--esModuleInterop", "--skipLibCheck", "--jsx", "react-jsx", "--resolveJsonModule", "--lib", "es2020,dom"],
  { stdio: "inherit", cwd: ROOT }
);
const out = (l) => process.stdout.write(`${l}\n`);
let pass = 0;
let fail = 0;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? pass++ : fail++;
  out(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`}`);
};
for (const l of ["warn", "info", "log", "error"]) console[l] = () => {};

process.env.MINT_SIGNING_SECRET = "s44-secret";
process.env.ANTHROPIC_API_KEY = "stub";
process.env.OPENAI_API_KEY = "stub";
delete process.env.SUPABASE_URL;

const seed = (f, exports) => {
  require.cache[f] = { id: f, filename: f, loaded: true, exports };
};
seed(path.join(OUT, "src/lib/apiUsage.js"), { capGate: async () => null });

// The model: a classify answer, and the snap read as a stream.
let calls = [];
let classify = { specific: true, name: "Moby Dick", author: "Herman Melville" };
let readCategory = "books";
const LINE = "A one-legged captain bends a whole crew to one white whale. Slow and briny, with whole chapters given to rope and bone.";
const llm = require(path.join(OUT, "src/lib/llm.js"));
const real = { ...llm };
seed(path.join(OUT, "src/lib/llm.js"), {
  ...real,
  llmCall: async (o, onText) => {
    calls.push({ step: o.step, user: o.user, stream: !!onText, system: o.system });
    if (o.step === "classify") return { text: JSON.stringify(classify), usage: null, finishReason: "stop", refusal: "" };
    const head = `{"detected_item":{"name":"Moby-Dick","description":${JSON.stringify(LINE)},"category":"${readCategory}"}`;
    onText?.(head);
    await new Promise((r) => setTimeout(r, 5));
    if (o.signal?.aborted) throw new Error("aborted");
    return { text: head, usage: null, finishReason: "stop", refusal: "" };
  },
});

let ol = [];
let olMode = "hit";
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  ol.push(String(url));
  if (olMode === "down") return new Response("no", { status: 503 });
  const docs = olMode === "hit" ? [{ title: u.searchParams.get("title"), author_name: ["Herman Melville"], cover_i: 7 }] : [];
  return new Response(JSON.stringify({ docs }), { status: 200, headers: { "content-type": "application/json" } });
};

const { POST } = require(path.join(OUT, "app/api/reksnap/route.js"));
const CLIENT = "anon_agent_s44_test";
const ask = async (text, extra = {}) => {
  calls = [];
  ol = [];
  const res = await POST(
    new Request("http://x/api/reksnap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ typed: { text, clientId: CLIENT, kind: "book", ...extra } }),
    })
  );
  return { status: res.status, body: await res.json() };
};

(async () => {
  out("\nA typed title lands as the anchor");
  let r = await ask("moby dick");
  check("200 with the book itself", [r.status, r.body.detected_item], [200, { name: "Moby Dick", description: LINE, category: "books" }]);
  check("no picks yet (the re-roll fetches them)", r.body.results.similar, []);
  const { verifyAnchor } = require(path.join(OUT, "src/lib/mintToken.js"));
  const att = { name: "Moby Dick", category: "books", short: LINE, long: null, clientId: CLIENT };
  check("the token holds for this text and no other", [verifyAnchor(att, r.body.detected_item_token), verifyAnchor({ ...att, short: "Else." }, r.body.detected_item_token)], [true, false]);
  check("one classify, one streamed read", calls.map((c) => [c.step, c.stream]), [["classify", false], ["vision", true]]);
  check("the read is told the title and author", /"Moby Dick" by Herman Melville/.test(calls[1].user), true);
  check("the read uses the snap prompt, unchanged", calls[1].system.startsWith("You are a taste-aware recommendation engine reading a single photo."), true);
  check("Open Library gets title and author only", [...new URL(ol[0]).searchParams.keys()].sort(), ["author", "fields", "limit", "title"]);
  check("no client id leaves for Open Library", ol.some((u) => u.includes(CLIENT)), false);

  out("\nWhat is not a title still searches");
  r = await ask("mystery");
  check("a genre word: no model call at all", [r.body.anchor, calls.length], [null, 0]);
  classify = { specific: false, name: null, author: null };
  r = await ask("books about the sea");
  check("a topic: no anchor, no read", [r.body.anchor, calls.length], [null, 1]);
  classify = { specific: true, name: "The Whale Accountant", author: null };
  olMode = "miss";
  r = await ask("the whale accountant");
  check("a title Open Library doesn't have is refused", [r.body.anchor, r.body.fallback], [null, "not_found"]);

  out("\nFailures");
  olMode = "down";
  classify = { specific: true, name: "Piranesi", author: null };
  r = await ask("piranesi");
  check("Open Library down: the title still lands", r.body.detected_item?.name, "Piranesi");
  olMode = "hit";
  readCategory = "movies";
  classify = { specific: true, name: "Jaws", author: null };
  r = await ask("jaws");
  check("a read that lands outside books is never an anchor", [r.body.anchor, r.body.fallback], [null, "unreadable"]);
  readCategory = "books";

  out("\nA title tapped in a list");
  olMode = "miss";
  r = await ask("My Friend's Zine", { known: true });
  check("known: no classify, and it lands without Open Library", [r.body.detected_item?.name, calls.map((c) => c.step)], ["My Friend's Zine", ["vision"]]);
  r = await ask("Classic", { known: true });
  check("known: a genre word that is a title in the list lands", r.body.detected_item?.name, "Classic");

  out("\nThe page (source)");
  const page = src("app/page.tsx");
  check("the five are standalone and skip read and disliked books", /standalone: true,\s+exclude: \[\.\.\.prefs\.watchedTitles, \.\.\.prefs\.dislikedTitles\]/.test(page), true);
  check("the exclusion is a filter, not only a prompt line", page.includes(".filter((r) => !drop.has(r.name.trim().toLowerCase()))"), true);
  check("Compare to names the book, unchecked (a seed, no stored refs)", page.includes('? { category: "Books", name: typedAnchor.detected_item.name'), true);

  out(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();
