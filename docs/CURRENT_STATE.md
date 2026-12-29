# Rekomendr — current state

One page. Read it at the top of every session, before the session log; update it at the end (charter §3.14). The session log is the history; this page is the present.

**Updated:** 2026-12-28, Session 52.

## Last session
- **Session 52** — a Books search shows no invented books: each pick is checked on Open Library while it's being written — 2026-12-28 — branch `auto/s52-real-books`.
- **Session 51** — book endings stop repeating: one set of close rules for every writer of a book's text — 2026-12-28 — branch `auto/s51-book-endings`.
- **Session 50** — wine on the Movies/TV card, a wine Save that reaches the Saved list, a whole Undo everywhere, and the Books check (years, authors, covers, a/an) — 2026-12-28 — branch `auto/s50-wine-cards-and-books`.
- **Next free session number: 53.**

## Production
- `origin/release/v2` is at `48056f9` (PR #151, 2026-12-28): Sessions 1–51 are live. 52 is waiting for Brad.

## Models (as `/api/health` reports, 2026-11-10)
- Opus 5.5: shelf.
- Sonnet 5.5: vision, wine, lines, search, snap.
- Haiku 5.5: mood, detail, recipe, classify.
- OpenAI: moderation only. Health also reports db, tmdb and mint OK.

## What the app does today
1. **Home:** centered logo, ⋯ menu (with Add to Home Screen in a browser), four list tiles (Favorites, Watched — "Read" in Books, Recent, Saved), a search box with Go, genre and vibe chip rows, one split Say it / Snap it square with a rotating nudge (or, once, "Put Rekomendr on your home screen"). Fits one screen.
2. **Lists:** Favorites (starred go-tos), Watched, Recent, Saved; a hint line on each and a › on every row; tapping a title opens its card and starts More like this.
3. **Search types:** typed words, spoken words, chips (genre + vibe), a typed or spoken title, and snaps (a bottle, a poster, a TV screen, a product). Movies, TV, Books and Wine. Words that name a category move the bar to it (S48).
4. **Wine in words (S49):** "Meursault", "something bold for steak" or a style chip → the words on top, five wine cards one at a time, price chips, Compare to unchecked. A price in the words is a guarantee. **Wine shelf:** snap a shelf → "This shelf · most popular" top card with its own line, five picks with taste bars and price bands, a This shelf list to compare against.
5. **Compare to (§2.14):** one "Compare to [Reference] ☐/☑" row above the picks, "+" for up to three references; descriptions always stand alone and comparison lives only in the "vs." line (and wine's orange ring). Off by default, except wine with a typed or snapped bottle.
6. **Recent:** every search with its five picks, on the device only; reopening makes no request; opened picks get a blue dot.
7. **Share cards:** every card can be shared as a permanent link (`/a/<id>`, §2.13) with an image preview. The page has "5 more like this" (S46; was Open Rekomendr; opens the card in the app as a More like this set, "From [Name]") and Get the app (the home-screen steps).
8. A model reply that fails to parse is retried once, silently, on every path. An AI search's cards go up one at a time as they are written (S45).
9. **One card for Movies, TV, Books and Wine (S50):** ☆ · Save · ×, swipes, one Undo, Share. Books add an Open Library cover, the author and "Read it"; a wine has its price under the name and its taste bars. Snapped products keep thumbs. A shared book card keeps its own line; the card page shows the cover and author, looked up once and stored on the row.

## Standing rules in one place
- Self-merge to main when green. Never touch release/v2, never deploy --prod, never set Production env vars. Brad promotes.
- Never send Brad's email or other personal info to outside services.
- Only Brad changes §0. §2 changes only as Brad authorizes (§11.6).
- Single-instruction prompt changes Brad approves follow §2.3's exception; anything broader in voice is joint-session only.
- Every test client id starts with `anon_agent_`. `/api/stats` and the readout exclude that prefix; any other prefix counts as a real person.
- Test rows cleaned 2026-11-10 (Session 39): 3,484 rows deleted across 11 tables, backup `backups/2026-11-10-1221-s39.sql`; 0 test-pattern rows left.
- Real-device counts before 2026-11-10 are overstated: early browser tests (S2 chain, 2026-10-11) used real-format ids and cannot be separated.

## Open items (Session 48's review)
- `next` 14 gets no more security fixes (they start at 15.5): upgrade in its own PR. The image resizer, the worst of it, is off (S48).
- `/api/openai` takes the prompt from the browser: with a made-up device id anyone could spend the AI credit, 300 calls a day per id. Building prompts on the server is the fix; a monthly limit in the Anthropic console is the backstop.
- Dead code for Build 5: `/api/vision`, `app_backup*`, `test-supabase.*`, `public/index.html`, the old React pages and nine unused components, `react-router-dom`.
- The first search screen's Wine code in `ResultsV4` and the engine is dead since S50 (Build 5). Write regex literals: one built from a constant template string breaks in the production minifier (S49).

## Open items (Sessions 45–47)
- **Open Library is a free site with a limit** (S52): it asks for one request a second from an app that gives no contact address, three from one that does, and isn't meant to carry a busy app. A search asks about a dozen. Too many and it goes silent: cards still come, unchecked and without covers. Add a contact address (Brad's call which), and move off it before real growth. A snapped book and its first five still use the photo read's voice.
- `pw-s31`, `pw-s32`, `pw-s33` read TMDb live and haven't run since S43.
- Movies/TV throw the AI's write-up away for TMDb's synopsis; asking only for titles there would be faster still. A prompt change: Brad's call, after a side-by-side.
- "Time to results" for More like this and snaps read about 0 s before Session 45 and will look slower after it; that's the timing being fixed.

## Open items (Sessions 41–42)
- S41 migration done (S42b). The iOS 27 Safari steps are verified against Apple's guide, not on a real iPhone.
- Movies/TV D2 cards show "You liked this in …" since S43; a screen set's "Start with this one" still doesn't show on D2 (not asked).
- Book Share (S43) signs the card's own line, not a third-party text: guarded by a real-book check on Open Library, the share flip's moderation (fails closed) and the existing caps. A Ledger #19 amendment for books, by Brad's call.

## Open items (Session 40)
- House devices (confirmed by Brad 2026-11-10): `anon_89c…` Brad, `anon_3f5…` Katrina, `anon_4fe…` an older house id.
- "Gave up" is a server proxy: a backfill that lands after 90 s. A function killed before it finishes is not counted.
- Voice searches are timed from the parsed mood, not from the moment the person spoke.

## Open items (found, not fixed, Sessions 26–37)
- A wine description can still carry a referent-free comparative mid-sentence ("the bubbles are bigger and firmer"); the backstop catches openers and "than" only (S37).
- Recent's titles list covers Movies, TV, Books and Wine only, so whiskey and other product snap picks never get the blue dot (S36/S37).
- Reopening a wine snap entry from Recent starts Compare to checked again, even if it was unchecked when left (S37).
- A reopened snap-lane Movies/TV set re-reads `/api/saved` marks (not a search or model call) (S36).
- A failed search-lane backfill can now take two model calls inside the client's 90s abort; watch for aborts (S35).
- `/api/openai`'s legacy `pick_from_candidates` mode has no caller (S35; Build 5 removes it).
- The live shelf read and the top-card line are untested on a real shelf photo; every test used the stored sample (S27/S28).
- `src/lib/llm.ts` still falls back to OpenAI for generation if the Anthropic key is missing; Build 5 removes it.

## Where things are
- Launch docs: `docs/`, named by date and topic (charter §3.13), e.g. `docs/2026-11-10_housekeeping_launch.md`.
- Action plan: `docs/ACTION_PLAN_nov10.md` (Builds 1–5).
- Charter: `docs/BUILD_CHARTER.md`. Session log: `docs/SESSION_LOG.md` (Sessions 26 on); earlier entries in `docs/archive/SESSION_LOG_through_S25.md`.
- Promote link: https://github.com/BradAsselin/Rekomendr/compare/release/v2...main
- Health: https://www.rekomendr.ai/api/health
