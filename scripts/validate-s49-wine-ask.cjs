/* eslint-disable no-console */
//
// scripts/validate-s49-wine-ask.cjs — S49 (Brad, 2026-12-28: "Meursault"
// typed on the Wine bar landed on the first search screen). Wine asked for
// in words runs on the wine engine:
//   1. a price in the words is a price range;
//   2. the prompt: the ask is literal for a place or grape, buyable bottles,
//      the locked wine voice untouched;
//   3. the route: picks go out one by one, every guarantee holds, the call
//      stops at five, a short set is asked once more, picks alone are signed;
//   4. the page and the cards: no Wine search reaches the old screen.
// The real modules and route; the model and the database are stubs.
//
//   node scripts/validate-s49-wine-ask.cjs
//
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, "node_modules", ".cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(CACHE, "s49-validate-"));
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "app/api/reksnap/route.ts", "src/lib/wineAsk.ts",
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
Object.assign(process.env, { MINT_SIGNING_SECRET: "s49", ANTHROPIC_API_KEY: "stub", OPENAI_API_KEY: "stub", TMDB_API_KEY: "stub", SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "stub" });
const at = (p) => path.join(OUT, p);
const seed = (f, exports) => { require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

// The model: writes its reply in small pieces and stops when told to.
const CALLS = [];
let REPLIES = [];
const llmFile = at("src/lib/llm.js");
seed(llmFile, {
  ...require(llmFile),
  llmCall: async (req, onDelta) => {
    const reply = REPLIES.shift() ?? '{"reks":[]}';
    const call = { step: req.step, system: req.system, user: req.user, sent: 0, of: reply.length, stopped: false };
    CALLS.push(call);
    if (reply === "BREAK") throw new Error("model down");
    for (let i = 0; i < reply.length; i += 40) {
      if (req.signal?.aborted) { call.stopped = true; throw Object.assign(new Error("aborted"), { name: "AbortError" }); }
      onDelta?.(reply.slice(i, i + 40));
      call.sent = Math.min(reply.length, i + 40);
      await new Promise((r) => setImmediate(r));
    }
    return { text: reply, usage: null, finishReason: "stop", refusal: "", provider: "stub", model: "stub" };
  },
});
seed(at("src/lib/apiUsage.js"), { capGate: async () => null });
const TABLES = { reksnap_signals: [], user_likes: [{ title: "Bouchard Père & Fils Beaune", action: "dislike", created_at: "2026-12-03", year: null }] };
const from = (t) => { const q = {}; for (const k of ["select", "eq", "ilike", "in", "order", "gte", "limit", "insert", "maybeSingle"]) q[k] = () => q; q.then = (r) => r({ data: TABLES[t] ?? [], error: null }); return q; };
seed(at("src/lib/supabaseServer.js"), { ...require(at("src/lib/supabaseServer.js")), supabaseServer: { from } });

const rek = (name, price, extra = {}) => ({ name, description: `Dry and full. ${name.split(" ")[0]} sits in lemon curd and hazelnut. All cream and stone.`, category: "wine", price_usd: price, dry_sweet: 1, light_bold: 4, ...extra });
const reply = (...reks) => JSON.stringify({ reks });

(async () => {
  say("\n1. A price in the words");
  const A = require(at("src/lib/wineAsk.js"));
  const P = [
    ["dry white under $20", [0, 20, "under20"]], ["something bold under 20 dollars", [0, 20, "under20"]], ["a red for $20-35", [20, 35, "20to35"]], ["pinot noir between $25 and $50", [25, 50, null]],
    ["cabernet around $40", [26, 54, null]], ["champagne over $60", [60, 400, "splurge"]], ["$15 rosé", [10, 20, null]], ["bordeaux $50 or less", [0, 50, null]],
    ["Meursault", null], ["wine under 12% alcohol", null], ["a red less than 5 years old", null], ["wine for 20 people", null], ["19 Crimes", null],
  ];
  check(`read or left alone (${P.length})`, P.filter(([t, w]) => { const b = A.priceFromWords(t); return JSON.stringify(b ? [b.min, b.max, b.chip] : null) !== JSON.stringify(w); }).map(([t]) => [t, A.priceFromWords(t)]), []);
  check("a tapped price wins over the words", A.askBand("dry white under $20", "35to60"), { min: 35, max: 60, chip: "35to60" });
  check("an ask with nothing in it is none", [A.cleanWineAsk({}), A.cleanWineAsk({ text: " " })], [null, null]);

  say("\n2. The prompt");
  const R = require(at("src/lib/wineReks.js"));
  const ctx = (x = {}) => ({ kind: "set", count: 8, ask: { text: "Meursault", style: null, label: "“Meursault”", liked: [] }, band: null, seen: [], disliked: [], favorite: null, chained: null, kept: [], ...x });
  const p = R.buildWineAskPrompt("VOICE", ctx());
  check("a place or grape is literal, bottles a person can buy, no collector's prices", [/literal: every pick comes from that place/.test(p), /over rare, allocated, cult or winery-only bottles/.test(p), /never a collector's bottle/.test(p)], [true, true, true]);
  check("no price range, no stand-ins; with one, the closest-tasting", [/closest-tasting/.test(p), /closest-tasting/.test(R.buildWineAskPrompt("V", ctx({ band: { min: 0, max: 20, chip: "under20" } })))], [false, true]);
  check("nothing asks for a comparison until Compare to does", [/vs_favorite|go_to/.test(p), /vs_favorite/.test(R.buildWineAskPrompt("V", ctx({ favorite: { name: "Bonanza" } })))], [false, true]);
  check("the words lead what the model reads", R.buildWineAskUser(ctx()).split("\n")[0], "THE ASK: Meursault");
  check("chips and likes ride behind them", R.buildWineAskUser(ctx({ ask: { text: "Meursault", style: "Bold Red", label: "x", liked: ["Silver Oak"] } })).split("\n").slice(1, 3), ["Also picked: Bold Red", "LIKED BEFORE (a hint of their taste; THE ASK decides): Silver Oak"]);

  say("\n3. The route");
  const route = require(at("app/api/reksnap/route.js"));
  const run = async (wineAsk, stream = true) => {
    const res = await route.POST(new Request("http://t.test/api/reksnap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(stream ? { stream: "ndjson" } : {}), wineAsk: { clientId: "anon_agent_s49", kind: "set", chip: null, seen: [], rejected: [], goTo: null, ...wineAsk } }) }));
    const text = await res.text();
    return stream ? text.trim().split("\n").map((l) => JSON.parse(l)) : [res.status, JSON.parse(text)];
  };
  const ask = { text: "Meursault", style: null, label: "“Meursault”", liked: [] };
  REPLIES = [reply(rek("Louis Jadot Meursault", 70), rek("Bouchard Père & Fils Meursault", 75), rek("Joseph Drouhin Meursault", 80), rek("Olivier Leflaive Meursault", 78), rek("Louis Latour Meursault", 66), rek("Domaine Matrot Meursault", 85), rek("Michel Bouzereau Meursault", 95), rek("Vincent Girardin Meursault", 72))];
  CALLS.length = 0;
  let lines = await run({ ask, seen: ["Olivier Leflaive Meursault"] });
  const names = lines.filter((l) => l.type === "rek").map((l) => l.rek.name);
  check("five, one line each, then the whole set", [names, lines.at(-1).type, lines.at(-1).body.reks.length], [["Louis Jadot Meursault", "Joseph Drouhin Meursault", "Louis Latour Meursault", "Domaine Matrot Meursault", "Michel Bouzereau Meursault"], "final", 5]);
  check("the place's own name drops nothing; the seen and the disliked house do", [names.length, names.some((n) => /Leflaive|Bouchard/.test(n))], [5, false]);
  check("one call, stopped at the fifth", [CALLS.length, CALLS[0].stopped, CALLS[0].sent < CALLS[0].of], [1, true, true]);
  check("each pick has a price, its taste and its own signature", lines[0].rek.wine.price === 70 && lines[0].rek.wine.dry === 1 && lines[0].rek.wine.body === 4 && typeof lines[0].rek.token.sig === "string", true);
  check("the words are never signed as a card", JSON.stringify(lines.at(-1)).includes("detected_item"), false);
  check("the locked wine voice rides unchanged", CALLS[0].system.includes("Consumable sentence 3 — the verdict beat: what this one is about"), true);

  REPLIES = [reply(rek("Cheap One Chardonnay", 14), rek("Dear Two Chardonnay", 45), rek("Fine Three Chardonnay", 18)), reply(rek("Fourth House Chardonnay", 12), rek("Fifth House Chardonnay", 16), rek("Sixth House Chardonnay", 19))];
  CALLS.length = 0;
  lines = await run({ ask: { ...ask, text: "chardonnay under $20" } });
  check("the words' price holds, and a short set is asked once more", [lines.at(-1).body.reks.map((r) => r.wine.price), CALLS.length, lines.at(-1).body.band.chip], [[14, 18, 12, 16, 19], 2, "under20"]);
  check("…told what was offered", /NEVER REPEAT:.*Dear Two Chardonnay/.test(CALLS[1].user), true);

  REPLIES = [reply(rek("Compare House Merlot", 20, { description: "Richer than most Merlot from here." }), rek("Plain House Merlot", 20)), reply()];
  lines = await run({ ask: { ...ask, text: "merlot" } });
  check("a line that compares never ships (§2.14); short stays short", lines.at(-1).body.reks.map((r) => r.name), ["Plain House Merlot"]);

  REPLIES = ["no json here", reply(rek("Second Try Malbec", 20))];
  lines = await run({ ask: { ...ask, text: "malbec" } });
  check("an unreadable reply is asked again", lines.at(-1).body.reks.length, 1);
  REPLIES = [reply(rek("First Up Malbec", 20)), "BREAK"];
  lines = await run({ ask: { ...ask, text: "malbec" } });
  check("a break after picks went up keeps them", [lines.at(-1).status, lines.at(-1).body.reks.length], [200, 1]);
  REPLIES = [reply(rek("Dear Only Meursault", 80)), reply(rek("Dear Again Meursault", 90))];
  lines = await run({ ask, chip: "under20" });
  check("nothing in that price: said plainly", [lines.at(-1).body.reks.length, /Try another price/.test(lines.at(-1).body.notice)], [0, true]);

  REPLIES = [reply(rek("Swap House Meursault", 70), rek("Other House Meursault", 72))];
  CALLS.length = 0;
  check("Not for me: one replacement", (await run({ ask, kind: "backfill" }, false))[1].rek.name, "Swap House Meursault");
  REPLIES = [JSON.stringify({ go_to: { dry_sweet: 2, light_bold: 5 }, reks: ["Ada", "Bea", "Cal", "Dov", "Eli"].map((n) => rek(`${n} House Meursault`, 70, { vs_favorite: "lighter, no oak" })) })];
  const cmp = (await run({ ask, favorite: { name: "Caymus Cabernet" } }, false))[1];
  check("Compare to: the lines and the ring", [cmp.reks[0].wine.vsFavorite, cmp.reference], ["lighter, no oak", { name: "Caymus Cabernet", dry: 2, body: 5 }]);
  CALLS.length = 0;
  REPLIES = [reply(...["Ada", "Bea", "Cal", "Dov", "Eli"].map((n) => rek(`${n} House Chablis`, 40)))];
  await run({ ask, kind: "steer", chained: { name: "Louis Jadot Meursault", description: "x" } }, false);
  check("More like this follows the card, not the words", /Recommend wines like Louis Jadot Meursault/.test(CALLS[0].system), true);
  check("no ask, no call", (await run({ ask: {} }, false))[0], 400);

  say("\n4. The page and the cards");
  const page = read("app/page.tsx");
  const rs = read("src/components/RekSnapResults.tsx");
  const askAt = page.indexOf('if (nextCategory === "Wine") {');
  check("a named bottle first, then every other wine search; none reaches the old screen", [page.indexOf("if (typedAnchor) {") < askAt, askAt < page.indexOf("next = await getTop5FromEngine({")], [true, true]);
  check("the ask's words are never remembered as a wine shown", rs.includes("...(result.wine?.ask ? [] : [result.detected_item.name])"), true);
  check("re-runs go to the ask's own branch", (rs.match(/wineBranch\(forResult\)/g) ?? []).length, 2);
  check("a set still being written stops at another list", rs.includes("if (growEpochRef.current !== listEpochRef.current.similar) return;"), true);
  check("a spoken price is held like a tap", page.includes("{ winePrice: data.price ?? null }"), true);

  say(`\n${pass} passed, ${fail} failed`);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();
