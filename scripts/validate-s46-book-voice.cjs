/* eslint-disable no-console */
//
// scripts/validate-s46-book-voice.cjs — S46 (Brad, 2026-12-24): a book
// asked for by name reads like every other book card, and shows its own
// cover.
//   1. src/lib/bookVoice.ts holds the search lane's rules word for word;
//   2. its details use them too, for a tap and for a shared card, and
//      nothing else's details change;
//   3. the cover is the book's own, not an adaptation's.
// No keys, no network.
//
//   node scripts/validate-s46-book-voice.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s46-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/reksnap/route.ts", "src/lib/bookVoice.ts", "src/lib/anchorCompletion.ts", "src/lib/openLibrary.ts", "src/lib/mintToken.ts",
    "--outDir", OUT, "--rootDir", ".", "--module", "commonjs", "--target", "es2020", "--moduleResolution", "node",
    "--esModuleInterop", "--skipLibCheck", "--jsx", "react-jsx", "--resolveJsonModule", "--lib", "es2020,dom"],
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
process.env.MINT_SIGNING_SECRET = "s46";
process.env.ANTHROPIC_API_KEY = "stub";
process.env.OPENAI_API_KEY = "stub";
for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];

const seed = (f, exports) => { require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
seed(path.join(OUT, "src/lib/apiUsage.js"), { capGate: async () => null });
const calls = [];
let reply = { long: "The long." };
const llmFile = path.join(OUT, "src/lib/llm.js");
seed(llmFile, { ...require(llmFile), llmCall: async (o) => { calls.push(o); return { text: JSON.stringify(reply), usage: null, finishReason: "stop", refusal: "" }; } });
const voice = require(path.join(OUT, "src/lib/bookVoice.js"));
const { ANCHOR_DETAIL_PROMPT } = require(path.join(OUT, "src/lib/anchorDetailPrompt.js"));
const { completeLongIfMissing } = require(path.join(OUT, "src/lib/anchorCompletion.js"));
const { signAnchor, verifyAnchor } = require(path.join(OUT, "src/lib/mintToken.js"));
const { pickDoc, normTitle } = require(path.join(OUT, "src/lib/openLibrary.js"));
const { POST } = require(path.join(OUT, "app/api/reksnap/route.js"));

(async () => {
  say("\n1. One voice, two places");
  const engine = fs.readFileSync(path.join(ROOT, "src/engine/rekomendrEngine.ts"), "utf8").replace(/\r\n/g, "\n");
  const prompt = engine.split("function buildAIPrompt(")[1].split("`.trim();\n}")[0];
  for (const k of ["SHORT_RULES", "BANNED_REGISTER", "LONG_RULES"]) {
    const missing = voice[k].split("\n").filter((l) => !prompt.includes(l));
    check(`${k}: every line is the search lane's own`, missing, []);
  }
  // …and the other way: a rule added to the search lane's no-comparison
  // branch has to come here too.
  const slice = (a, b) => { const i = prompt.indexOf(a); return prompt.slice(i, prompt.indexOf(b, i)); };
  const close = slice("- Sentence 3 — THE SIMULATION CLOSE", "`\n}\n- For Wine");
  check("the search lane's close rules are all here", close.split("\n").filter((l) => l.trim() && !voice.SHORT_RULES.includes(l)), []);
  check("nothing in either prompt compares or names an axis", [voice.BOOK_SHORT_PROMPT, voice.BOOK_LONG_PROMPT].map((p) => /primary-axis|NAMED close neighbors|seed title|\$\{/.test(p)), [false, false]);

  say("\n2. Show details");
  const ask = async (name, category) => {
    calls.length = 0;
    const clientId = "anon_agent_s46";
    const short = "A short.";
    const token = signAnchor({ name, category, short, long: null, clientId });
    const res = await POST(new Request("http://x/api/reksnap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ anchorDetail: { name, category, shortDescription: short, clientId, token } }) }));
    const body = await res.json();
    return { status: res.status, body, held: verifyAnchor({ name, category, short, long: "The long.", clientId }, body.token) };
  };
  let r = await ask("Moby-Dick", "books");
  check("a book: the Books voice, given the text on screen", [r.status, r.body.long, r.held, calls.length, calls[0].system === voice.BOOK_LONG_PROMPT, calls[0].user], [200, "The long.", true, 1, true, "Book: Moby-Dick\nIts short text: A short."]);
  r = await ask("Lagavulin 16", "scotch");
  check("anything else: the photo lane's details, unchanged", [r.body.long, calls[0].system === ANCHOR_DETAIL_PROMPT], ["The long.", true]);
  reply = { long: "" };
  r = await ask("Moby-Dick", "books");
  check("nothing written: the same quiet failure as before", r.status, 502);
  reply = { long: "The long." };

  const wrote = [];
  const store = { from: () => ({ update: (v) => { wrote.push(v); return { eq: () => ({ is: async () => ({ error: null }) }) }; } }) };
  calls.length = 0;
  const done = await completeLongIfMissing(store, { id: "1", item_name: "Moby-Dick", item_category: "books", short_description: "A short.", long_description: null });
  check("a shared book card gets the same details", [done, wrote[0], calls[0].system === voice.BOOK_LONG_PROMPT], ["completed", { long_description: "The long." }, true]);

  say("\n3. The cover");
  const comic = { title: "Moby Dick", author_name: ["Herman Melville", "Bill Sienkiewicz"], cover_i: 1, edition_count: 2, first_publish_year: 1990 };
  const novel = { title: "Moby Dick", author_name: ["Herman Melville"], cover_i: 2, edition_count: 700, first_publish_year: 1851 };
  check("the novel, not the comic the search listed first", pickDoc([comic, novel], { title: "Moby-Dick" }).cover_i, 2);
  check("…and under its full title", pickDoc([comic, { ...novel, title: "Moby Dick; or, The Whale" }], { title: "Moby-Dick" }).cover_i, 2);
  check("a year on the card still decides first", pickDoc([comic, novel], { title: "Moby Dick", year: 1990 }).cover_i, 1);
  check("no edition counts: the first, as before", pickDoc([{ title: "It", cover_i: 5 }, { title: "It", cover_i: 6 }], { title: "It" }).cover_i, 5);
  check("a different book is still never picked", pickDoc([{ title: "Moby Dick Coloring Book", cover_i: 9, edition_count: 900 }], { title: "Moby Dick" }), null);
  check("titles with an ordinary 'or' are whole", [normTitle("Dead or Alive"), normTitle("Frankenstein, or, The Modern Prometheus")], ["dead or alive", "frankenstein"]);

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { process.stderr.write(String(e.stack || e) + "\n"); process.exit(1); });
