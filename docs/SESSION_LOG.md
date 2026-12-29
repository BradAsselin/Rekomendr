# Rekomendr — Session Log

The record of the "Taste memory that illuminates" phase (see `docs/BUILD_CHARTER.md`).
Every autonomous session appends exactly one entry at the end of this file, in the
format from charter §8. The log, not any assistant's memory, is the record. Truth
lives on disk.

Entry format:

```
## Session <N> — <slug> — <date> — branch auto/s<N>-<slug> — PR #<n>
SHIPPED: <one line per change, user terms first, file/mechanism second>
FOUND, NOT FIXED: <anything outside the fence, with the file and line>
BRAD MUST: <paste-blocks, decisions, dashboard steps — or "nothing">
NEXT SESSION SHOULD KNOW: <state, gotchas, anything the charter should be updated to say>
VALIDATION: <the "Brad's twenty minutes" checklist, verbatim>
```

---
Entries before Session 26 (Sessions 0–25, Sept 12 – Oct 25, 2026) are in `docs/archive/SESSION_LOG_through_S25.md`, unchanged.

## Session 26 — Home fits one screen, Go, wine shelf Compare to — 2026-10-30 — branches auto/s26a-home-go, auto/s26b-shelf-compare (local agent mode, §11)

Brad's brief `docs/S25_HOME_GO_AND_SHELF_COMPARE_LAUNCH_PROMPT.md`. It's logged as S26 because S25 was already used. It shipped as two PRs to main. Production and release/v2 were not touched; no env changes, no SQL.

### SHIPPED
- **S26a, #93, merged as df51e38.** Items 1–3 and 8.
  - **Header.** The wordmark is top-left in the top bar with ⋯ on the right. The four list buttons are outlined tiles with colored icons (Favorites amber, Watched green, Recent gray, Saved blue). Search and chips follow.
  - **One screen.** The scroll came from `main.min-h-screen` sitting under the 57px bar. Body is now `min-h-[100dvh]`. The chip rows scroll inside a clip, so iOS's indicator can't draw a bar under them.
  - **Go.** It appears inside the field whenever the box has text. While listening, it stops the mic and runs the spoken words at once; the pause's own auto-run stays. Enter still works.
  - **Snap tips** no longer render under Say it / Snap it.
- **S26b, #94, merged as e588f9e.** Items 4–7.
  - **Off by default.** Wine compares to nothing unless picked; the go-to rides as `goTo`, a name only. Exception: a single-bottle (or typed) wine compares to itself (`autoRef`), with × to undo.
  - **Shelf reading.** "Reading the shelf…" then "… N bottles found", in place of the bottle pills.
  - **Top card.** "This shelf · most popular": name, price, one line, blue-dot bars, and no star, save or thumbs. The pick is returned as `wine.anchorPick` and logged as `[wine] shelf anchor`.
  - **Compare row and sheet.** "Your 5 from this shelf" sits beside Compare to. The sheet opens on "This shelf N": every bottle read, in shelf order, with the approved helper line.
  - **Picking a bottle.** The five re-run against it and may re-rank. The top card becomes "Comparing to · from this shelf" (amber, ×). Each pick gets "vs. [Short]:" and the orange ring at the bottle's taste position. × restores the earlier five without lines or rings. Up to 3 references; the first drives the lines.
  - **Prompt.** One conditional data line asks for `go_to` (the reference's taste) only when the client doesn't know it. Every existing line is byte-identical; the voice is untouched.

### CALLS (Brad's to overrule)
- **Wording not quoted in the brief:**
  - "Go" (the brief's name for the button);
  - "Comparing to" without "· from this shelf" for a Favorites/Recent/Saved reference;
  - the bare short name in the ring legend when the reference isn't the starred go-to;
  - the card's × screen-reader label reuses "vs. [Short] ×".
- **"Most popular"** is the vision read's main bottle, the one the photo centers on. A true popularity pick needs the locked vision prompt (§2.3), so it's a joint session; the pick and its shelf index are logged for tuning.
- **2–3 references:** the lines and ring measure against the first; the others ride as KEPT.
- **Single-bottle snap:** the top card stays the normal anchor card; the reference shows as the chip.
- **Shelf top card:** no Share row and no "Snap the shelf" button.
- **Price chips** stay between the top card and the "Your 5" row.

### VALIDATION
- **Harnesses:** new `validate-s26a` 20/20 and `validate-s26b` 44/44 (the real route with stubbed models). 48/48 suites green.
  - Updated: s13b, s13c, s17c, s24a/b, s25, s8b, s9. The s24a/s24b/s25 wine fences now diff their own merge commits.
  - tsc, lint and build are clean.
  - Note: the suites that shell out to `npx` need a shell on Windows. I ran them with a scratch preload shim that wasn't committed.
- **Playwright on the previews:**
  - `pw-s26a-home` 41/41: no scroll on all four categories at 390×844 and 375×667, the header order and colors, and Go for typed, Enter and spoken.
  - `pw-s26b-shelf` 42/42, using the stored fixture `scripts/fixtures/s26b-wine.json`.
- **Live model, preview:**
  - Comedy → Feel-good gave five cards in two taps.
  - A typed "Kim Crawford Sauvignon Blanc" auto-referenced, with 5/5 "vs. Kim Crawford:" lines and rings.
  - A Recent pick (Cloudy Bay) re-ran with 5 "vs. Cloudy Bay:" lines and rings at its position.

### TEST RESIDUE
`anon_agent_s26a_*`, `anon_agent_s26b_*` (api_usage rows). `/api/stats` excludes `anon_agent*`.

### PHONE CHECKLIST (iPhone, after promotion)
1. Home: logo top-left, ⋯ top-right, four colored list tiles, then search. No scrolling, and no blue bar under the chips.
2. Type a word: Go appears. Clear it: Go disappears. Say it: the words appear, Go appears, tap Go and the results come.
3. Wine → snap a shelf (or use the stored shelf shot): "Reading the shelf…" with no pile of bubbles. The top card is the shelf's main bottle, with no star or thumbs on it. The five picks have no "vs." lines.
4. Compare to → This shelf lists the bottles from the photo. Pick one you know.
5. That bottle is now the top card with an amber outline. Each pick says "vs. [it]:" and shows the orange ring on its sliders.
6. × goes back to step 3. The bottle is still in the This shelf list.
7. Snap a single bottle: it's compared automatically.
8. Movies still work: Comedy → Feel-good → five cards, two taps.

### PROMOTION
1. Promote `main → release/v2` (yours). No env changes, migrations or SQL.
2. Revert: `git revert -m 1 e588f9e` (S26b) and/or `git revert -m 1 df51e38` (S26a).

**§0 check: consistent.** Comparisons appear only for a bottle the person chose (or the bottle they just snapped), and each one names its reference. The home screen asks less effort (no scroll, Go never waits). The shelf list stays in the result on the device; nothing new is sent or stored.

## Session 27 — Shelf top card = the shelf's most popular bottle — 2026-10-30 — branch auto/s27-shelf-popular (local agent mode, §11)

**Brief (Brad, approved prompt change):** the shelf's top card is the best-known, most widely available bottle on the shelf, not the one the photo centers on. The label "This shelf · most popular" stays. Only that instruction changes. Log the pick and the reason in the result, add a test, and keep the go_to ring-taste line.

### SHIPPED
**#96 → 01fbc04**
- **Prompt (`SHELF_READ_PROMPT`):** the `anchor_price` instruction becomes `anchor_name / anchor_reason / anchor_price`. It asks for the best-known, most widely available bottle the read listed, and allows general label knowledge for that pick alone. The Return line gains those two fields. Every other line is byte-identical, and the go_to line is kept.
- **Parse:** `cleanShelfRead` keeps the pick only if it names a listed bottle, using the listing's spelling. The reason is capped at 120 characters.
- **Route (`wineSnap`):** on a shelf snap the set anchors on the pick, so detected_item, the token, the tag price and the exclusion from the five all follow it. The vision read's sentence describes the other bottle, so the swapped card has no short line. There is no swap on single-bottle snaps or for health-side names. The read's `anchor_price` is used only for the bottle it belongs to.
- **Result + log:** `wine.anchorPick = {name, shelfIndex, by: "shelf-read"|"vision", reason, visionName}` is in the response and in `[wine] shelf anchor`. `[wine] shelf read` also logs anchorName and anchorReason.

### TESTS
- `validate-s27`: 30/30.
- All 49 suites pass, with s13a now measured over S13's own range and s26b expecting the new shape. tsc, lint and build pass.
- Preview: `pw-s26b-shelf` 42/42, `pw-s26a-home` 41/41.
- The live shelf read is untested here because the repo has no shelf photo. It is on the phone checklist.

### YOUR CALLS
- The swapped top card shows no short line, because the vision text describes another bottle. Options: leave it as is, or generate one line for the pick (that would be a new prompt line).

### PHONE CHECKLIST (after promotion)
1. Snap a shelf where a famous bottle (e.g. Kim Crawford, La Marca) isn't in the center. The top card should be the famous one, with name, price and taste dot but no sentence.
2. The five picks never repeat the top card. The bottle in the center can appear as a pick.
3. Vercel logs: `[wine] shelf anchor` shows `by: "shelf-read"` and the reason.
4. A single bottle still compares to itself.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 01fbc04`.

**§0 check: consistent.** The top card is a fact about the shelf (its most popular bottle). It is labelled as such and not presented as a pick. Nothing new is sent or stored.

## Session 28 — The shelf top card's own sentence — 2026-10-30 — branch auto/s28-shelf-line (local agent mode, §11)

**Brief (Brad, approved prompt change):** add one prompt line so the shelf read writes one short sentence about the picked top-card bottle, in the same wine voice and length as the other card lines, and show it on the top card. Change nothing else in the prompt.

### SHIPPED
**#98 → b634c95**
- **Prompt:** one added line in `SHELF_READ_PROMPT` asks for `anchor_line`. It opens on dry vs. sweet, then gives concrete signature notes, with no filler, rating, occasion or pairing; it is null without a pick. Nothing else in the prompt changed, including the Return line.
- **Parse:** `cleanShelfRead.anchorLine` is kept only beside a listed pick and capped at 240 characters. It is logged in `[wine] shelf read`.
- **Route:** a swapped top card's short is that line, pairing-cut like every wine anchor's. detected_item, the token and the picks' "Its signature profile" line all use it. With no line there is no short. With no swap, the vision read's text stays.
- **Client:** no change. The top card already shows the first sentence of detected_item's description.

### TESTS
- `validate-s28`: 17/17. All 50 suites, tsc, lint and build pass.
- Preview `pw-s26b-shelf`: 42/42.
- The live shelf read is still untested here (no shelf photo in the repo).

### PHONE CHECKLIST (after promotion)
1. Snap a shelf where a famous bottle isn't in the center. The top card should be that bottle with one sentence under its name, opening on dry or sweet, with no pairing.
2. If the famous bottle is the one in the center, the card reads as before.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 b634c95`.

**§0 check: consistent.** One plain sentence about a labelled shelf fact. Nothing new is sent or stored.

## Session 28c — Home balance fix — 2026-10-31 — branch auto/s28c-home-balance

**Brief:** docs/S28_HOME_BALANCE_FIX.md. Brad's phone showed no Say it / Snap it under the chips, and the header felt crowded. No new wording.

### CAUSE (the missing buttons)
The S26a one-screen change did not cause this. The cause was the old `hasSnapped` gate in `app/page.tsx`. It hid the original hero snap button after the first snap in a session. S24b turned that hero into Say it / Snap it but kept the gate. The snap count lives in `sessionStorage`, so after any snap (for example, the S26b shelf test), every reload of the installed app came home with nothing under the chips. Tapping the logo would have brought them back; a reload would not. Reproduced in Playwright with `rekomendr.snap_count = 1`: the pair was missing before the fix and shows after it.

### SHIPPED
**#101 → 47bc3a2**
- The gate is gone, so Say it / Snap it always show on home (phone only, as before).
- Header: ⋯ alone in a 44px top-right row. The logo is centered on its own row at 34px, in the original logo's blue (#2D5AB5) and bold weight, with ~20px above and below. Then the tiles, then a 24px gap (was 12px) to search.
- Say it / Snap it fill the remaining height, because the body and main are now flex columns. They are at least 150px tall on a tall phone and 120px tall at ≤740px high. On screens ≤700px high, the logo drops to 26px and its padding to ~12px.
- `scripts/npx-shim.cjs` is committed: `node -r ./scripts/npx-shim.cjs scripts/validate-X.cjs` on Windows.

### TESTS
- New `pw-s28c-home`: 154/154 locally and on the preview. It covers Movies, TV, Books and Wine at 390×844 and 375×667, each with and without a prior snap: the pair is visible, inside the viewport and at least the minimum height, the logo is centered ±4px, and there is no page scroll. It also checks order, spacing and the logo size.
- On the preview, `pw-s26a-home` passed 41/41 (Go: typed, Enter and spoken) and `pw-s26b-shelf` passed 42/42.
- `validate-s17c`, `s24b` and `s26a` were updated for the new design. All 50 suites, tsc, lint and build pass.

### YOUR CALLS
- At 390×844 the pair fills ~414px of height (tall, narrow buttons), as the brief asks ("take up the remaining space"). As an installed app on an iPhone the visible height is smaller, so expect ~330px. If they look like pillars, a height cap is one line.

### PHONE CHECKLIST (after promotion)
1. Home: ⋯ top-right, then a big centered logo with space around it, the four tiles, a clear gap, search, then chips.
2. Say it and Snap it are back, big and side by side, and nothing scrolls. Also try it after a snap followed by a reload.
3. Type a word and Go appears. Tap Say it and the words appear with Go.
4. Same on Wine, TV and Books.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 47bc3a2`.

**§0 check: consistent.** It restores the two fastest starts (say or snap) to the home screen. Nothing new is sent or stored.

## Session 29 — Say it / Snap it square + rotating nudge — 2026-10-31 — branch auto/s29-home-square

**Brief (Brad, in chat):** replace the two pillars with one split square and add a rotating nudge line, using four approved lines. Keep the header exactly as it is.

### SHIPPED
**#104 → e30b817**
- **Square:** one centered square, 260px at 390×844 and 200px on screens ≤700px high. 34px corners, #2D5AB5, a soft shadow, and a 1px white/35% divider inset 18% from the top and bottom. Each half is its own button: Say it starts the mic, Snap it opens the camera picker.
- **Placement:** 48px under the chip row, top-aligned. The margin accounts for the bar's 11px progress strip.
- **Nudge:** the per-button hints are gone. One 14px gray line rotates every 5s through the four approved lines (`NUDGES` in `SayOrSnap.tsx`), with dots under it. powered by Reks Ray™ stays at the bottom.
- **Header:** untouched (checked against the S28c positions).

### TESTS
- New `validate-s29`: 10/10. `validate-s24b` was updated for the removed hints. All 51 suites, tsc, lint and build pass.
- New `pw-s29-home-square`: 53/53 locally and on the preview. The others also passed on the preview: `pw-s28c-home` 154/154, `pw-s26a-home` 41/41, `pw-s26b-shelf` 42/42.

### YOUR CALLS
- **Dots:** the brief said three dots, but there are four lines. I used one dot per line, so the lit dot shows which line is up. Switching to three is one line.
- **Nudge timing:** the nudge keeps rotating with reduced-motion on. It changes text only, with no animation.

### PHONE CHECKLIST (after promotion)
1. Home: one blue square, centered, with a fine line down the middle. Mic + Say it on the left, camera + Snap it on the right.
2. Tap Say it and the mic starts. Tap Snap it and the camera opens.
3. The gray line under it changes every 5 seconds, and the lit dot moves.
4. Nothing scrolls, including on Wine, TV and Books.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 e30b817`.

**§0 check: consistent.** The nudges show people the fastest ways to a choice (say a mood, snap a shelf). There is no urgency or nagging, and nothing new is sent or stored.

## Session 30 — List hint line + row chevrons — 2026-10-31 — branch auto/s30-list-hints

**Brief (Brad, in chat):** one approved hint line at the top of Favorites, Watched, Recent and Saved, and a small gray › at the right end of each row. Row taps behave as before. No other changes. Favorites had no hint line to replace (on main or in production), so I asked. Brad chose to remove "+ More like this" from Favorites rows.

### SHIPPED
**#107 → ed77b2f**
- **Hint:** "Tap any title for more like it, or to share it." in 13px gray-500 at the top of each tab with rows (`LIST_HINT` in `SavedPage.tsx`). Empty lists keep their existing empty lines.
- **›:** every row ends in a ChevronRight 16 in gray-400. The title still opens the card (not counted as a go-to "more"), and the › opens the same card. In Recent the › sits inside the row's one button. The row controls are unchanged.
- **Favorites:** "+ More like this" is gone from rows. The card it opens has More like this.
- **Test fix:** `pw-s29-home-square` now pauses its fake clock before load. A slow preview load had let the nudge turn before the first check.

### TESTS
- New `validate-s30-list-hints`: 8/8 (`validate-s30.cjs` is S3.0's, unrelated). `validate-s21-chip-rows` was updated for the removed button. All 52 suites, tsc, lint and build pass.
- New `pw-s30-list-hints`: 35/35 locally and on the preview, with every API POST stubbed so nothing is written. `pw-s29-home-square`: 53/53 on the preview, three runs in a row.

### PHONE CHECKLIST (after promotion)
1. Open each of Favorites, Watched, Recent and Saved. Each shows the gray hint line at the top and a › at the end of every row.
2. Tap a title and its card opens, as before. Tap a › and the same card opens.
3. Favorites rows show the star and ›, with no "+ More like this".
4. An empty list still shows its usual empty line, with no hint.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 ed77b2f`.

**§0 check: consistent.** One plain line tells people what a tap does. It's fewer buttons, not more. Nothing new is sent or stored.

## Session 31 — More like this: standalone lines, Compare to [Title] unchecked — 2026-10-31 — branch auto/s31-mlt-compare

**Brief (Brad, in chat):** More like this picks stay seeded on the tapped title. Each card's line stands alone (no "Same…, but…", "Trades X for Y" or "instead of…"). A "Compare to [Title] ☐" row starts unchecked. Checking it adds "vs. [Title]:" lines with no re-ranking; unchecking removes them; "+" works as now. The choice holds until the category changes or a new search starts. Wine follows the same rule. Change only the prompt instruction that made the lines comparative.

### SHIPPED
**#110 → 6f35b26**
- **Prompts:** Movies/TV chooser: `STANDALONE_CHOOSER_PROMPT` (six lines swapped) used only when `/api/anchor` reks gets `mlt: true`. `CHOOSER_PROMPT` is unchanged for every other path. Search-lane engine: `placeAgainstSeed` gates the line-writing branches, so Movies/TV/Books seeded sets get the no-seed sentence rules plus the pick line and the seed's name. Wine's seeded verdict grammar is untouched (§2.3).
- **Guarantee:** `src/lib/standaloneLine.ts` catches comparative phrasing or the seed's name. The chooser falls back to the synopsis's first sentence; the search lane drops the sentence (and the card if nothing is left). Both log.
- **Row:** `MltCompare.tsx` (`useMltCompare`), shared by ResultsV4 and RekSnapResults. `CompareHeader` gains `pendingName`. Lines come from the existing `/api/slots` lines action. Stored Compare to refs don't steer or line a More like this set. The choice clears on a new search, a snap, home, or a category change.
- **Wine:** More like this starts with no reference (blue dots only). Checking it shows the server's vs. lines and the orange rings, with no re-run. A typed bottle still auto-compares (S26b).
- **Not changed:** the snap-lane chain ("+ More like this" under a snapped or typed title). Its lines are the locked snap voice.

### TESTS
- New `validate-s31`: 26/26. 53 suites, tsc, lint and build pass.
- New `pw-s31-mlt`: 32/32 locally and on the preview. On the preview, `pw-s26b-shelf` 42/42, `pw-s26a-home` 41/41, `pw-s29-home-square` 53/53 and `pw-s30-list-hints` 35/35.
- Live model check: Movies More like this lines came back standalone with no fallback. One seeded Books set had the guard remove a comparing sentence.

### PHONE CHECKLIST (after promotion)
1. Favorites → tap a movie. The results show "Compare to [Title]" unchecked, and the lines don't mention or compare to it.
2. Check it. Each card gains "vs. [Title]:" (or "vs. your [Title]:" if starred), and the picks don't change. Uncheck it and the lines go away.
3. Tap "+" and the Compare to sheet opens as before.
4. Card "+ More like this" (search results) shows the row naming that card.
5. Start a new typed search or change the category, and the row is gone.
6. Wine: Bought → More. You see blue dots only and an unchecked row. Check it and the lines and orange rings appear.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 6f35b26`.

**§0 check: consistent.** Picks still follow what the person loved. Comparison is now their choice, not imposed. Nothing new is stored or sent.

## Session 32 — Snap-lane "+ More like this": standalone lines, Compare to [Title] unchecked — 2026-10-31 — branch auto/s32-snap-chain-mlt

**Brief (Brad, in chat; S31 call 1 approved):** "+ More like this" on a card under a snapped or typed title follows the same rule: standalone lines, Compare to [Title] unchecked. Change only the instruction that makes those lines comparative; leave the rest of the snap voice as it is.

### SHIPPED
**#112 → 77358a0**
- **Prompt:** `/api/reksnap` chain steer with `standalone`, for a Movies/TV/Books pursuit only. It drops the referent override and swaps the MEDIA clause's sentence 3 (placement against the anchor → the title's own register) plus its two examples. The rest of DIFFERENTIATOR_VOICE and the chain prompt is byte-identical. Wine, consumables, products and uses-mode chains are unchanged.
- **Backstop:** sentences that compare or name either title are removed, and a card with nothing left doesn't ship. `standaloneLine.ts` also now catches "further … than" and "than the source/original…" (from a live leak), which tightens S31 too.
- **Client:** the chained card becomes the Compare to seed once its set lands. An anchor re-roll or a new snap ends it, a second chain names the new card unchecked, and the seed never gets a line against itself.

### TESTS
- New `validate-s32`: 26/26. 54 suites, tsc, lint and build pass.
- New `pw-s32-snap-chain`: 19/19 locally and on the preview. Also on the preview: S31 32/32, S26b 42/42, S26a 41/41, S29 53/53, S30 35/35.
- **Live (Heat, 3 chains):**
  - The first prompt version made 13/15 third sentences open "It plays as…", copying its example. I removed the example and the next run varied.
  - All lines were standalone after the guard. It removed one "trades" sentence; one "further … than the source" slipped through and is now caught.
  - One chain returned 502: the model's JSON didn't parse. That is the existing failure path, and the user sees the existing failure line.

### PHONE CHECKLIST (after promotion)
1. Type a movie (e.g. Heat) and tap "+ More like this" on a card. The new five carry no comparison, and "Compare to [that card]" shows unchecked.
2. Check it. Each card gets "vs. [card]:" and the picks don't change. Uncheck it and the lines go.
3. Chain again. The row names the new card, unchecked.
4. Wine or a scotch snap: "+ More like this" on a card behaves as before.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 77358a0`.

**§0 check: consistent.** Picks still follow the direction the person chose, and comparing is opt-in. Nothing new is stored or sent.

## Session 33 — Title re-roll standalone + silent retry on an unparsed chain reply — 2026-10-31 — branch auto/s33-reroll-retry

**Brief (Brad, in chat; S32 call 1 approved):** the re-roll ("+ More like this" on the snapped or typed title itself) follows the standalone rule for Movies, TV and Books. Change only the instruction that makes those lines comparative, and leave wine and other products as they are. When the model's reply fails to parse, retry once silently before showing the failure line, and log both attempts.

### SHIPPED
**#114 → 8afdd4a**
- **Re-roll:** `buildStandaloneChainRerollPrompt` applies S32's MEDIA sentence-3 swap and nothing else (the re-roll has no referent override). It runs only with `standalone`, outside uses-mode, for a Movies/TV/Books anchor. Wine, other products, uses-mode and unflagged calls are byte-identical. The guarantee strips sentences that compare or name the title. The client makes the title the Compare to seed (with its TMDb id), so "Compare to [Title]" shows unchecked.
- **Retry:** `handleChain` (steer and re-roll, every category) makes up to 2 attempts when JSON.parse fails.
  - Attempt 1 logs a warn (`[chain] parse failed — retrying`), with chars, finish reason and the error.
  - A success on the retry logs an info line.
  - Attempt 2 logs an error (`… giving up`), then the existing 502 and failure line.
  - The wine branch and the vision call are not covered.

### TESTS
- New `validate-s33`: 31/31. `validate-s32` was updated for the re-roll seed. 55 suites, tsc, lint and build pass.
- New `pw-s33-reroll`: 9/9 locally and on the preview. Also on the preview: S32 19/19, S31 32/32, S26b 42/42, S26a 41/41, S29 53/53, S30 35/35.
- Live: three standalone re-rolls on Heat gave 15/15 standalone lines, with no guard hits and no parse failures.

### PHONE CHECKLIST (after promotion)
1. Star a movie, type it, then tap "+ More like this" on the title. The new five carry no comparison, and "Compare to [Title]" shows unchecked.
2. Check it. Each card gets "vs. your [Title]:" and the picks don't change. Uncheck it and the lines go.
3. On a wine bottle, tap "+ More like this" on the title. It behaves as before.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 8afdd4a`.

**§0 check: consistent.** Comparing is opt-in on every More like this, and a parse miss is retried instead of shown. Nothing new is stored or sent.

## Session 34 — Silent retry on an unparsed reply: wine picks, shelf read, first photo read — 2026-10-31 — branch auto/s34-retry-wine-vision

**Brief (Brad, in chat; S33 call 1 approved):** extend the silent one-time retry to wine's re-roll and card chain, and to the first read of a photo (shelf, bottle, poster, TV). Log the same way.

### SHIPPED
**#116 → 48f8109**
- **Helper:** `src/lib/parseRetry.ts` (`parseWithRetry`) is used at every site.
  - Attempt 1 logs a warn `[tag] parse failed — retrying`.
  - A success on attempt 2 logs an info `[tag] parse retry succeeded`.
  - A miss on attempt 2 logs an error `[tag] parse failed — giving up`.
  - Each line carries attempt, of, chars, finishReason and the error. Only parse misses retry.
- **Tags:**
  - `chain` (S33, moved onto the helper; same lines).
  - `wine`: every `generateWineReks` caller, which covers the card chain, re-roll, first set, price chip and replacement.
  - `wine-shelf`: the shelf read. A second miss falls into the existing fail-soft.
  - `snap-read`: the first read of a whole photo, strips or a typed bottle. The re-read is not streamed and uses the same input and prompt. A second miss gives the existing `[snap-read-fail]` and failure line.
- A re-read poster or TV screen still takes the TMDb path.
- `validate-s8a/s10/s13a` were updated for the re-read: there is now a fourth `SYSTEM_PROMPT` call, and the refusal fixtures refuse twice.

### TESTS
- New `validate-s34`: 28/28. 56 suites, tsc, lint and build pass.
- On the preview: S33 9/9, S32 19/19, S31 32/32, S26b 42/42, S26a 41/41, S29 53/53, S30 35/35.
- Live: a typed wine and a wine re-roll each made one call and logged no retries.

### NOT COVERED
Backfill (one replacement card), Show details, the typed-wine classifier and the search lane's /api/openai still fail on one bad reply.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 48f8109`.

**§0 check: consistent.** A bad model reply is retried instead of shown, so there are fewer dead ends. Nothing new is stored or sent.

## Session 35 — Silent retry on the last four calls; end of build round — 2026-10-31 — branch auto/s35-retry-rest

**Brief (Brad, in chat; S34 call 1 approved):** extend the shared retry to the non-wine thumbs-down replacement, Show details, the typed-wine check and the search lane's picks. Merge when green. This ends the build round.

### SHIPPED
**#119 → 92aca22**
- **New tags** on `parseWithRetry`, with the same three log lines as S34:
  - `backfill` (with mode): a second miss is `Backfill failed` 502, as before.
  - `detail` (Show details): a second miss is `Detail failed` 502, as before.
  - `typed-wine`: a second miss logs the old non-JSON line, and the search runs as before.
  - `search` (`/api/openai` prompt mode): it retries only when the engine's own reader finds no array. `extractJsonArray` moved verbatim to `src/lib/jsonArray.ts` and is shared by the engine and the route. A second miss returns the last reply unchanged, so the engine fails as before.
- No wording, prompt, env or SQL changes.
- Every model reply the snap route parses now goes through the helper.
- `/api/openai`'s legacy `pick_from_candidates` mode has no caller and was left alone.

### TESTS
- New `validate-s35`: 26/26. `validate-s31` now accepts the verbatim move. 57 suites, tsc, lint and build pass; the build warning is the existing Supabase one.
- On the preview: S26a 41/41, S26b 42/42, S28c 154/154, S29 53/53, S30 35/35, S31 32/32, S32 19/19, S33 9/9.
- Live on the preview, one real call each: all returned 200.
  - backfill (seeded from a typed Whispering Angel anchor)
  - Show details
  - the typed-wine check (a named bottle → anchor; a mood → search)
  - search (5 items)

### NOTES
- A failed search-lane backfill now takes up to two model calls inside the client's 90s abort. Watch for aborts in the field.

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 92aca22`.

**§0 check: consistent.** A bad model reply is retried instead of shown, on every lane. Nothing new is stored or sent.

## Session 36 — Recent remembers your searches; typed/spoken title follows S31 — 2026-11-01 — branch auto/s36-recent-searches — PR #123

**Brief (Brad, in chat):** commit the charter's new §2.14 on its own branch and merge it, then build `docs/S35_RECENT_SEARCHES.md` (the spec's own name; logged as Session 36 because Session 35 was the retry round), following §2.14. Merge when green.

### SHIPPED
**#122 → 9ec142c:** charter §2.14 "One compare control, the same everywhere" (Brad's text, approved in chat; §11.6).

**#123 → 5d740b6**
- **Recent entries:** `src/lib/recentSearches.ts` keeps them in localStorage (`rekomendr.recent_searches`), on this device only, with no network call. Newest first, 50 max. Labels:
  - voice and typed: “words”
  - chips: `Comedy · Feel-good` (a vibe tapped right after its genre refines the same entry)
  - snap: `Snapped: [name]` (a snapped screen uses its service)
  - More like this: `More like [Title]` (a tapped list title or go-to, a card's MLT in either lane; re-rolls are not recorded)
  - Compare to re-runs and health sets are never entries.
- **Reopen:** an entry comes back from storage. No search, model or facts request is made, and the voice set isn't re-sent.
- **Recent tab:**
  - Searches and opened titles are merged newest first.
  - Each search shows its icon, label, time, and five posters (names for wine, books and other snaps).
  - A pick opens its card. An opened pick gets a blue dot.
  - Clear recent clears both lists. The hint line is unchanged.
- **§2.14 rule:**
  - A typed title's five use S31's standalone chooser (`mlt: true`) under an unchecked "Compare to [Title]".
  - A title named in a mood keeps its ranking request but sends `lines: false`: the slots route skips the writer and the cards keep their TMDb synopses.
  - Refs chosen in Compare to keep their lines. Wine is unchanged.
  - No prompt text changed.

### TESTS
- New `validate-s36-recent`: 50/50. 58 suites, tsc, lint and build pass.
- `validate-s12a/s15-screen/s16b/s19a/s25` had literal-text checks updated to the reshaped code (the behavior they guard is unchanged).
- **Note:** I wrote the new suite as `validate-s36.cjs` at first, which overwrote S3.6's suite of that name. It was restored from main before any commit (59/59) and the new suite was renamed.
- On the preview:
  - `pw-s36-recent` 37/37
  - S31 32/32, S32 19/19, S33 9/9: their "typed title has no row" checks were updated to the §2.14 rule
  - S30 35/35, S29 53/53, S28c 154/154, S26a 41/41, S26b 42/42
- Live: a steered `/api/slots` with `lines:false` returned five cards with `vsGoTo: null` and their synopses.

### FOUND, NOT FIXED
- Snap-lane card opens don't note a Recent title, so those picks never get a dot.
- A reopened snap-lane Movies/TV set makes the existing `/api/saved` marks read (useServerMarks). It isn't a search or model request.
- Stored Compare to refs still apply automatically to new chips/voice searches (pre-§2.14).

### PROMOTION
Promote `main → release/v2` (yours). There are no env, SQL or migration changes. Revert: `git revert -m 1 5d740b6` (and `9ec142c` for the charter).

**§0 check: consistent.** The person keeps their own path, on their own device only. Nothing new is sent, and picks are still chosen on fit first.

## Session 37 — Compare to defaults: wine ☑ with standalone lines, new searches start off, snap-lane opens in Recent — 2026-11-01 — branch auto/s37-compare-defaults — PR #125

**Brief (Brad, in chat):** S36 follow-ups under §2.14. Build the skipped wine part of `docs/S35_RECENT_SEARCHES.md` (approved: change only the instruction that makes wine description lines comparative); a new search starts with Compare to off; snap-lane card opens land in Recent with the dot. The four S36 wording and layout calls are approved as built. Merge when green.

### SHIPPED
**#125 → 182927e**
- **Wine, a typed or snapped single bottle:** "Compare to [Bottle] ☑", already checked.
  - Descriptions stand alone. The wine engine (its one call site) gets `STANDALONE_WINE_VOICE`: the snap voice with only the comparative instruction swapped (sentence-1 placement, the CONSUMABLE placement and verdict beats, their RIGHT/WRONG pairs). A swap that stops matching throws. `vs_favorite` is untouched.
  - Wine More like this lost its "descriptions compare against" override; the direction still steers.
  - Backstop: `dropComparingWineSentences` (standaloneLine.ts) on the engine and the vision fallback; a pick with nothing left is dropped and logged.
  - Unchecking hides the vs. lines and rings; checking again shows them with no request (unchecked re-runs still write the bottle's lines, hidden).
- **The shared header's checked state:** a named reference alone reads "Compare to [Name] ☑" with "+", on wine and on every S31 More like this row (was a "vs. [Name] ×" chip).
- **New searches start off:** chips, voice, typed, snap and More like this clear the stored Compare to set; Compare to and steer re-runs keep it. The sheet's lists are untouched. Recent stores the refs a set was shown with; reopening restores them, or strips stale lines.
- **Snap lane:** Show details on the anchor, a frontier or a trail card notes it in Recent (device-only), so the entry's pick gets its dot.

### TESTS
- New `validate-s37` 58/58 (real route, stubbed model). All suites, tsc, lint and build pass.
- `validate-s21`'s mock line no longer opens on "Similar…" (the wine fallback now drops it); `validate-s26b/s32` literal checks updated.
- On the preview: S26b 45/45, S31 36/36, S32 20/20, S33 10/10, S36 40/40 (updated to ☑, plus re-check-with-no-call, stored-set-cleared and snap-lane-dot checks); S26a 41/41, S28c 154/154, S29 53/53, S30 35/35.
- Live, real model: "Josh Cellars Cabernet Sauvignon" and "La Marca Prosecco" typed — standalone descriptions, five vs. lines, rings; uncheck/re-check made no request.

### FOUND, NOT FIXED
- A live description can still carry a referent-free comparative mid-sentence ("the bubbles are bigger and firmer"); the backstop catches openers and "than", not these.
- Recent's titles list covers Movies, TV, Books and Wine only, so a whiskey or other snap pick never gets a dot (unchanged from S36).
- Reopening a wine snap entry starts checked again, even if it was unchecked when left.

### PROMOTION
Promote `main → release/v2` (yours). No env, SQL or migration changes. Revert: `git revert -m 1 182927e`.

**§0 check: consistent.** The person meets each pick on its own terms first, comparison only where they're holding the reference, and nothing new leaves the device.

## Session 38 — Housekeeping: charter truth-up, lighter log, CURRENT_STATE.md, test-row report — 2026-11-10 — branch auto/s38-housekeeping — PR #128

**Brief:** `docs/2026-11-10_housekeeping_launch.md` (Build 1 of `docs/ACTION_PLAN_nov10.md`). Brad approved the §1 charter edits word for word (§11.6) and said merge when green. Docs only; nothing in `src/` or `app/` changed.

### SHIPPED
**#128 → 13f4cdc**
- **Charter:** §2.10 replaced (Claude per step by env var; `/api/health` is the truth; OpenAI moderation only). §2.3 gets the single-instruction exception. The exception sentence is added to §3.9, §10.4 and §11.6. New §3.13 Names and §3.14 Current state. There are no other charter changes.
- **Session log:** Sessions 0–25 moved unchanged to `docs/archive/SESSION_LOG_through_S25.md`, with one pointer line. 455 + 3,145 = 3,600 lines = the original 3,599 + the pointer.
- **`docs/CURRENT_STATE.md`:** the one-page present. Next free session number: 39.
- The launch doc and the Nov 10 action plan are now committed.

### TESTS
- New `validate-s38-housekeeping`: 25/25. It checks the charter equals main @0dea5fa plus exactly the six approved edits, byte for byte, and that the log split loses nothing.
- All 60 suites, tsc, lint and build pass. Vercel preview is green.

### PRODUCTION VS MAIN
`origin/release/v2` (f6a42f8, PR #127, 2026-11-01) contains all of `origin/main` up to 0dea5fa. Sessions 36 and 37 are live. Only S38's docs are waiting, and they don't need promotion.

### TEST-ROW REPORT (read-only transaction; nothing deleted)
The database is shared by previews and production. Real clients are `anon_<uuid>` (137 ids, 1,832 rows) or the old `anon_<base36>_<rand>` form (4 ids, 466 rows).

| table | `anon_agent_` rows (ids) | other test prefixes |
|---|---|---|
| api_usage | 1,884 (571) | `s27test-` 291 (123 ids), `anon_s3N-live`/`anon_s3N_live` 35 (7), `anon_test_` 6 (2) |
| goto_events | 475 (198) | — |
| voice_moods | 255 (31) | — |
| voice_events | 252 (27) | — |
| go_tos | 136 (56) | — |
| user_likes | 54 (25) | — |
| reksnap_signals | 30 (14) | — |
| wine_marks | 29 (10) | — |
| card_events | 22 (6) | — |
| anchor_snapshots | 13 (9) | — |
| client_profiles | 2 (2) | — |
| account_devices | 0 | — |

Total: 3,152 `anon_agent_` rows + 332 other test rows = 3,484.

- **Shared cards (§2.13):** 10 of the 13 agent `anchor_snapshots` were shared, and all 10 are revoked (0 links still open). Deleting them still deletes shared cards, so it needs Brad's explicit approval under §2.13.
- **Links:** `card_events.card_id` references `anchor_snapshots`, with no cascade. All 18 events on agent cards are agent events, so no real person's open would be lost. 2 agent events sit on real people's cards, and deleting them corrects those cards' open counts. `voice_events` cascade from `voice_moods`, and no real rows reference agent moods.
- **`/api/stats` excludes only `anon_agent*`.** The 332 `s27test-`/`anon_s3N-live`/`anon_test_` api_usage rows are counted as real people today.
- **Not separable:** earlier fresh Playwright clients (S2 chain, 2026-10-11) used real-format `anon_<uuid>` ids, so they look like real phones.

Proposed DELETEs (Brad's call, §11.7; take a `pg_dump` first per §11.2):
```sql
begin;
delete from card_events      where client_id like 'anon\_agent\_%';            -- 22
delete from anchor_snapshots where client_id like 'anon\_agent\_%';            -- 13 (10 shared, all revoked) — §2.13 approval
delete from voice_events     where client_id like 'anon\_agent\_%';            -- 252
delete from voice_moods      where client_id like 'anon\_agent\_%';            -- 255
delete from goto_events      where client_id like 'anon\_agent\_%';            -- 475
delete from go_tos           where client_id like 'anon\_agent\_%';            -- 136
delete from user_likes       where client_id like 'anon\_agent\_%';            -- 54
delete from reksnap_signals  where client_id like 'anon\_agent\_%';            -- 30
delete from wine_marks       where client_id like 'anon\_agent\_%';            -- 29
delete from client_profiles  where client_id like 'anon\_agent\_%';            -- 2
delete from api_usage        where client_id like 'anon\_agent\_%'
                                or client_id like 's27test-%'
                                or client_id like 'anon\_test\_%'
                                or client_id ~ '^anon_s3[0-9]+[-_]live';        -- 1,884 + 332
-- check the counts above match, then:
commit;
```
From now on every test client id starts with `anon_agent_` (in CURRENT_STATE.md).

### CHARTER STILL OUT OF STEP (listed, not changed)
- §2.8 still says sessions never push to main and "Brad merges". §4 says "Brad merges" too. In practice sessions self-merge under §10.3/§11.4.
- §10.4 still bars self-merging any §2 change. This session merged one on Brad's explicit instruction.
- §2.10 says OpenAI is moderation only. But `src/lib/llm.ts` falls back to OpenAI for generation when `ANTHROPIC_API_KEY` is missing, and `REKS_MODEL_PROVIDER=openai` is the rollback (Build 5).
- The header ("Phase: September 2026"), §0 "How to use" ("one session from §6"), §6 sequence, §7 calls and §9 definition of done describe the September plan. Sessions now come from launch docs.
- §3.10's stale-bundle rule and the `[prompt-diag]` markers (`hasSimulationClose`…) refer to the 4o-mini search prompt era.
- §8's log format (`SHIPPED:` lines) no longer matches the `### SHIPPED` sections sessions actually write.
- §3.3's "the spec" list names July–September blueprints, most of them built or superseded.

### BRAD MUST
- Decide on the test-row DELETEs above. Deleting the 13 agent cards needs your §2.13 approval. They can also be left in place and the other deletes run.

**§0 check: consistent.** No user-facing change. Nothing new is stored or sent. The test-row report keeps stats honest, which serves "measure, don't estimate."

## Session 39 — Test-row cleanup (approved, NOT run) + charter part 2 — 2026-11-10 — branch auto/s39-cleanup-charter2
**Brief:** `docs/2026-11-10_test_row_cleanup_and_charter_part2.md`. Brad approved §A (the eleven Session 38 DELETEs, including the 13 agent cards under §2.13) and the §B charter edits word for word. Merge when green. No app change.

### SHIPPED
- **Charter (§B):** §2.8 reworded, §4's "Brad merges." sentence, the §10.4 exception for Brad-approved §2 wording, and the "How sessions run now" note above §0. There are no other changes.
- **CURRENT_STATE.md (§C):** the real-device overcount line, the `llm.ts` OpenAI fallback open item, and the cleanup marked approved but not run. Next free session number: 40.
- **`docs/sql/2026-11-10_s39-delete-test-rows.sql`:** the eleven approved DELETEs in order, in one transaction. Each is checked against its re-count; any mismatch raises, and nothing commits.

### TEST-ROW CLEANUP — steps 1–3 done, step 4 BLOCKED
1. **Backup:** `backups/2026-11-10-1221-s39.sql`, 996,529 bytes, with data for all 12 public tables (`COPY public.*`).
2. **Re-count (read-only), identical to Session 38:**
   - card_events 22, anchor_snapshots 13, voice_events 252, voice_moods 255
   - goto_events 475, go_tos 136, user_likes 54, reksnap_signals 30, wine_marks 29, client_profiles 2
   - api_usage 2,216 (1,884 agent + 332 other test ids)
   - No tests have run since S38.
3. **Real ids are safe:**
   - 0 real-format ids match any pattern (137 uuid ids / 1,832 rows; 4 old ids / 466 rows).
   - The `voice_moods` cascade would take 0 non-agent rows.
   - 0 non-agent events sit on agent cards.
4. **The DELETE was not run.** The session's permission check (auto mode) blocked the command. Nothing was deleted; the database is as it was.

### BRAD MUST
- Run the cleanup yourself, or allow the session to run it. It checks every count and rolls back on any mismatch:
  `! bash -c 'cd "F:/Rekomendr/Rekomendr-App" && "/c/Program Files/PostgreSQL/17/bin/psql" "$(grep -E "^SUPABASE_DB_URL=" .env.local | cut -d= -f2- | tr -d "\"\r")" -X -f docs/sql/2026-11-10_s39-delete-test-rows.sql'`
- After that, the next session does the readback (§A steps 5–6) and removes the open item from CURRENT_STATE.md.

### TESTS
- New `validate-s39-charter2`: 8/8. The charter equals main @aac610e plus exactly the four B edits, byte for byte.
- All 61 suites, tsc, lint and build pass.

**§0 check: consistent.** No user-facing change, and nothing new is stored or sent.

## Session 39b — Test-row cleanup run + readback — 2026-11-10 — branch auto/s39b-cleanup-done
**Brad ran** `bash scripts/run-s39-delete.sh` (`docs/sql/2026-11-10_s39-delete-test-rows.sql`) himself, after the session's permission check blocked it. It ran as one transaction, every count matched its re-count, and it ended in `COMMIT`.

### DELETED (per table)
- api_usage 2,216 · goto_events 475 · voice_moods 255 · voice_events 252
- go_tos 136 · user_likes 54 · reksnap_signals 30 · wine_marks 29
- card_events 22 · anchor_snapshots 13 (the agent test cards, approved under §2.13) · client_profiles 2
- **Total: 3,484.** Backup: `backups/2026-11-10-1221-s39.sql`.

### READBACK (read-only)
- 0 rows left matching any test pattern.
- Real clients are unchanged: 137 uuid ids / 1,832 rows, and 4 old-format ids / 466 rows. No ids of any other shape remain.

### PRODUCTION CHECKS
- **Save, saved list and remove:** all OK on www.rekomendr.ai (`/api/signals` → `/api/saved` → `/api/signals/undo` removed 1), using client `anon_agent_s39check_1794333095`. Its `api_usage` row is agent-tagged and excluded.
- **Share link:** a real shared card (`/a/7da27455-…`) returned 200.
- **`/api/stats` on Production:** 404 with the `.env.local` key. Production's `STATS_KEY` is Brad's and evidently differs; the route answers 404 for any wrong key.
- **`/api/stats` on the main preview** (same database): 200. The readout loads, and `&agents=1` is all zeros.

### BRAD MUST
- Open `https://www.rekomendr.ai/api/stats?key=<your Production STATS_KEY>` once to confirm the Production readout.

`scripts/run-s39-delete.sh` is committed alongside, as the record of what was run.

**§0 check: consistent.** The numbers are more honest now, and no real person's data or links were touched.

## Session 40 — Measure: THE TEST, quality and use counters; "Did you watch one of these?" — 2026-11-10 — branch auto/s40-measure — PR #132
**Brief:** `docs/2026-11-10_measure_launch.md` (Build 2). Brad approved the one new Compare to event and the wording "Did you watch one of these?" / "Not yet". Merge when green.

### SHIPPED
- **Stats page:** three new blocks (THE TEST from 10-16; Quality and Use from 11-10). Each is by week (Monday, New York), newest first, for everyone and outside the house. Every existing number stays. "Voice: cards ignored" is now "Voice: cards with no tap", and "ignored (%)" is now "no tap (%)". The Session 38 overcount note is on the page.
- **Server counters** (`src/lib/measure.ts`):
  - parse retries and retry failures, inside `parseWithRetry`;
  - 5xx answers from openai, slots, anchor, mood, screen and reksnap;
  - backfills that land after the 90 s client abort ("gave up", a proxy).
- **Client counts** (`/api/signals` kind `measure`, `src/lib/measureRow.ts` allow-lists):
  - `search` (origin, category, lane, picks, ms) — **flagged for Brad's approval in the PR**;
  - `compare_on` (category);
  - `nudge_asked`, `nudge_poster`, `nudge_not_yet` (no device stored).
- **Home:** "Did you watch one of these?"
  - When: the newest Movies/TV search in Recent is 3 h to 7 days old and none of its picks is marked Watched.
  - Shows: up to five posters plus "Not yet", in the nudge line's space.
  - A poster tap writes the usual Watched mark, with Undo. It asks once per search, ever. It skips when posters are hidden.

### MIGRATION — BLOCKED, Brad runs it
- Backup taken: **`backups/2026-11-10-1921-s40.sql`** (647,228 bytes, dump-complete footer, 50 tables).
- The permission check blocked the DDL, as in S39. Nothing was created.
- **BRAD MUST:** `! bash scripts/run-s40-measure.sh` (Blocks 1→4 of `docs/sql/2026-11-10_s40-measure.sql`; Block 1 stops it if either table exists). Then check the output against the EXPECTED lines. Block 2b seeds the house list.
- The house seed is the two most active real devices since 10-16:
  - `anon_89c…`: 407 events, 272 searches/snaps, 6 cards sent, 50 home-screen launches, last 11-11 UTC;
  - `anon_3f5…`: 58 events, 37 searches/snaps, 7 home-screen launches, last 11-01.
- Over all time, `anon_4fe…` is second (190 rows, almost all likes since June; 10 rows since 10-16). Brad confirms which are his and Katrina's.

### FIRST REAL READOUT (preview, same database, Block 1 only)
- Cards shared: week of 10-12 **3**, 10-19 **1**, 10-26 **2**, 11-02 **0**, 11-09 **0** (total 6).
- Shared cards opened by another device: 10-12 **3**, 10-19 **1**, others 0 (total 4).
- Receiving devices (first event is someone else's card): **3**, all in the week of 10-12. Receivers who made their own: **0** (0%).
- Outside the house: not shown until `house_devices` exists.
- Voice: cards with no tap **57**, no tap **93.4%**.

### TESTS
- `validate-s40` 85/85; `pw-s40-watch-ask` 25/25 (three runs); `pw-s29-home-square` 53/53.
- All 62 validator suites (with `npx-shim` on Windows), tsc, lint and build pass.
- Preview: a wrong or missing key gets 404; the right key gets 200.
- s16b, s24a and s25 got a pass-through `measure` stub.

**§0 check: consistent.** Counts only: no titles, words, photos or names. Server and nudge rows can't hold a device id. The ask appears once per search, takes one tap, can be waved off, and exists to learn what the person chose.

## Session 40b — Measure migration run + grant proof — 2026-11-10 — branch auto/s40b-migration-done
**Brad ran** `bash scripts/run-s40-measure.sh` after the session's permission check blocked the DDL. Backup: `backups/2026-11-10-1921-s40.sql`.

### READBACK (against the SQL file's EXPECTED lines)
- Block 1: `|` (neither table existed). Block 2: the twelve expected lines, ending in `COMMIT`.
- Block 2b: seeded `anon_89c…` and `anon_3f5…`.
- Block 3:
  - RLS `t` on both tables, 0 policies, 0 anon/authenticated grants;
  - sequence usage `t`;
  - service_role holds DELETE, INSERT, SELECT and UPDATE, and also REFERENCES, TRIGGER and TRUNCATE. Those three extras are Supabase defaults still applied to service_role, one difference from the file's EXPECTED line; nothing is widened for clients.
- Block 4: both POSITIVE CONTROLs `t`, 11 PASS, 0 FAIL, then ROLLBACK.

### GRANT PROVEN THROUGH THE SERVER PATH (§11.2a)
- The S40 preview's `/api/signals` wrote `{kind: measure, event: compare_on, category: tv, title: …}` as client `anon_agent_s40proof_…`. Answer: `{ok:true}`.
- The stored row is `compare_on | tv` only; the title was dropped.
- A title sent as the category was refused (`bad_request`).
- `/api/stats?agents=1` reads it back as Compare to 1 (1 device). The agent row is excluded from the real readout.

### FIRST FULL READOUT (real devices)
- **THE TEST, everyone:**
  - cards shared: 3 / 1 / 2 / 0 / 0 for the weeks of 10-12 / 10-19 / 10-26 / 11-02 / 11-09;
  - opened by another device: 3 / 1 / 0 / 0 / 0;
  - receivers: 3, all in the week of 10-12; made their own: 0.
- **Outside the house:** cards shared 0 (all 6 came from house devices). Opened by another device: 4, with the same 3 receivers.
- **Quality and Use (week of 11-09):** all zeros. Since the start of 11-10 New York time, the only real activity is one home-screen launch on `anon_89c…`; there have been no searches or snaps since.
- Pre-11-10 device counts are overstated (S38), so the 3 receivers in the week of 10-12 may include early browser tests.

**§0 check: consistent.** No app change. One agent-tagged test row was written to prove the grant.

## Session 40c — House devices confirmed, search count approved — 2026-11-10 — branch auto/s40c-house-confirmed
- **Brad approved** the per-search `search` count as built (S40).
- **House devices:** Brad confirmed `anon_89c…` (Brad) and `anon_3f5…` (Katrina) and added `anon_4fe…` (an older house id).
  - The session ran this in one transaction; the permission check did not block it: two note updates and one insert. The `anon_4fe` prefix matches exactly one device.
  - Readback: three rows — Brad, Katrina, older house id.
- **Readout after the change:** unchanged. `anon_4fe…` has shared and opened no cards.
  - THE TEST, everyone: cards shared 3 / 1 / 2 / 0 / 0, and opened by another device 3 / 1 / 0 / 0 / 0, for the weeks of 10-12 / 10-19 / 10-26 / 11-02 / 11-09. Receivers: 3 (all in the week of 10-12). Made their own: 0.
  - Outside the house: 0 cards shared, 4 opened, 3 receivers, 0 made their own.
  - Quality and Use (week of 11-09): all zeros. There have been no real searches or snaps since the start of 11-10 New York time.

**§0 check: consistent.** No app change.

## Session 41 — Get the app (shared card → home screen) + wine Compare to by color — 2026-11-22 — branch auto/s41-get-the-app
**Brief:** `docs/2026-11-22_get_the_app_launch.md` (boards H1–H4). Brad approved the wording listed in the doc. Merge when green.

### SHIPPED
- **Shared card page (H1):** the "Rekomendr" title bar is replaced by a header: the Rekomendr.AI logo, "[Name] sent you a pick", **Open Rekomendr** and **Get the app**, and "Free · no App Store needed · find more like this one". Save reads **Save it for later**. "Snap your own →" is now **Find more like this →** and goes where Open Rekomendr goes. In standalone mode Get the app and its line are hidden and Open Rekomendr fills the row. The snapshot text, og tags and the one same-origin script are unchanged (checked byte for byte against main's page and against production for two real cards).
- **Get the app (H2):** one sheet, written once (`src/lib/getAppSheet.ts`) and shown both on the card page (`public/card.js`) and in the app (`GetAppHost.tsx`). Android uses Chrome's stored install prompt when there is one. Never shown when installed.
- **Open Rekomendr (H3):** the card opens on top with **From [Name]**, its star and save, and its picks below as a More like this set: Compare to [Title] ☐ for movies and TV, standalone lines, and a Recent entry "More like [Title]". A wine card opens as the wine anchor (typed-bottle path), so Compare to starts checked. In the browser, after the picks: "Like it? Put Rekomendr on your home screen." with Get the app and ×.
- **Home (H4):** "Put Rekomendr on your home screen" with How and ×, in the nudge line's place. It shows in the browser only, after the first search that showed results. After × or Got it it waits 14 days; after three dismissals it never returns (device only). "Did you watch one of these?" wins. **Add to Home Screen** is in the ⋯ menu (hidden when installed).
- **Home-screen icon:** opens home, never the card. The per-save manifest now carries only the claim (`/?claim=…`). The app adopts the saving browser's id and lands on home. The card page links the static manifest (start_url "/"). The S4b coach that popped up after a Save is retired.
- **Icon:** the 192/512 icons were marked "any maskable" but the ring runs to the edge, so Android would clip it. They are now "any", with padded maskable copies. Name ("Rekomendr") and splash color (#2D5AB5) checked; unchanged.
- **Counts:** eight count-only kinds (getapp_open, install_accepted, install_dismissed, getapp_got_it, home_ask_shown, home_ask_how, home_ask_x, card_open_app) through `/api/signals` kind "measure". Each stores its kind only, no device id. They show in the stats page's Use block. Home-screen launches stay counted as before.
- **Wine Compare to by color:** same color as the result first, the rest under "Other styles", on every tab. Color comes from the label's words (grape, style, region); an unknown bottle stays in the first group. Nothing is blocked.

### iOS SAFARI STEPS AS BUILT, AND HOW THEY WERE VERIFIED
- Safari 27+ (Brad's screenshot layout): 1. Tap the menu ≡ at the bottom of Safari. 2. Tap Share. 3. Tap Add to Home Screen, then Add. The arrow points bottom-left.
- Safari 26: the same steps, starting with ⋯ at the bottom right.
- Older Safari: Share at the bottom → Add to Home Screen → Add.
- Chosen by Safari's own version in the user agent (`Version/27`); an unreadable version gets the newest steps.
- Verified against Apple's iPhone User Guide ("Open as Web App": page menu → Share → Add to Home Screen → Add; Open as Web App is on by default) and reports on iOS 27's compact bar (the bottom-right button now opens tabs; Share moved during the betas). **Not verified on a real iPhone**: Brad's check, step 2.

### MIGRATION — BLOCKED, Brad runs it
- Backup taken: **`backups/2026-11-22-1659-s41.sql`** (722,195 bytes, dump-complete footer, 53 tables).
- The permission check blocked the DDL, as in S39/S40. Nothing was changed.
- **BRAD MUST:** `! S41_BACKUP=backups/2026-11-22-1659-s41.sql bash scripts/run-s41-get-app-counts.sh` (widens `measure_events_kind_check`; adds a no-device check for the new kinds; Block 4 ends in ROLLBACK). Compare the output with the EXPECTED lines in `docs/sql/2026-11-22_s41-get-app-counts.sql`.
- Until then the new counts are refused by the table and logged (`[signals] … insert`); nothing changes for the person.

### YOUR CALL (not in the approved list)
- The sheet's other variants: Safari 26 (⋯ at the bottom right), older Safari (Share at the bottom), Android menu steps ("Tap the menu ⋮ at the top of Chrome", "Add to Home screen", "Install").
- In another app's browser: "Open this page in Safari first, then tap Get the app." (Chrome on Android), "Copy link" → "Link copied".
- People who moved Safari's tabs to Top or Bottom see Share directly; the steps assume the default compact bar.
- Stats page labels for the eight counts.

### TESTS
- New `validate-s41-get-app` 80/80; new `pw-s41-get-app` 37/37 at 390×844 and 375×667 (a real movie card and a real wine card, read only).
- `pw-s40-watch-ask` 25/25, `pw-s29-home-square` 53/53.
- All 63 validator suites, tsc, lint and build pass. s4b and s24b updated where they pinned what this build changes (icon opens the card, "Snap your own →", the after-Save coach, menu and home words).

**§0 check: consistent.** The ask is quiet, appears at most once every 14 days, stops for good after three no's, and never shows to someone who already has the app. Counts hold no device and no content. The card's text is untouched.

_(Session 41 merged as `3baa0bc`, PR #136, after the preview check: `pw-s41-get-app` 37/37 on the preview; a live wine card opened in the app, `pw-s41-wine-live` 4/4.)_

## Session 42 — Books get the Movies/TV card, with "Read it" — 2026-11-22 — branch auto/s42-books-card
**Brief:** `docs/2026-11-22_books_card_launch.md`. Brad approved "Read it", "Read", "Mark as read" and the tile reading "Read" in Books. Merge when green.

### SHIPPED
- **The card:** Books results use the D2 card (`ResultsV4`, `layout="d2"`), the same component Movies/TV use. Cover on the left (the poster's box, 76×114, same radius; Show/Hide posters applies), title and year, the author in the facts line, the description, Show details, + More like this, Read it bottom left. Swipe left = Not for me, right = Save, each with Undo, as on Movies/TV.
- **Top right:** ☆ · Save · ×, no thumbs.
- **Tag line ("Mystery · Cozy"): dropped.** Movies/TV D2 cards have none.
- **"You liked this in November."** stays on Books cards. The D2 card now draws its marker line, and only Books passes one.
- **Covers:** Open Library (free, no key, no account), through `/api/covers` (`src/lib/openLibrary.ts`). It looks up the ISBN cover first, then searches by title plus author. Only the title (author and ISBN when known) leave the server: no cookies, no client id, a generic User-Agent. The year only picks between same-titled editions, on our server. Cached in memory (hits 30 days, misses 1 day) and through Next's fetch cache. An outage isn't remembered. A miss shows the poster placeholder. Covers load with no referrer.
- **Read it:** the pill reads Read it, then Read; the screen-reader label is "Mark as read"; the toast is "Read · Undo". It is the same Watched mark (`/api/signals/watched`, category Books).
- **Lists:** the top-bar tile and the sheet's tab read Read while the bar is on Books (`src/lib/barCategory.ts`, this visit only), Watched otherwise. The count and the list are unchanged. Book rows in the list are labeled Read. Compare to's Watched tab reads Read in Books.
- **Snap lane:** book cards there say Read it / Read too (they keep their older card).
- "Did you watch one of these?" stays Movies/TV (unchanged).

### COVER HIT RATE (live Open Library, 20 books, title + year only)
- **19/20 covers, 19/20 authors**, 166–1,960 ms each, uncached.
- The miss, *A Man Called Ove*, is correct: Open Library's records of that book have no cover, and the only covered results are "Summary of…" knockoffs, which the matcher refuses.
- Books tried: The Thursday Murder Club, Magpie Murders, The Maid, Arsenic and Adobo, Murder at the Vicarage, The No. 1 Ladies' Detective Agency, A Man Called Ove, Project Hail Mary, The House in the Cerulean Sea, Gone Girl, The Silent Patient, Tomorrow, and Tomorrow, and Tomorrow, Lessons in Chemistry, The Seven Husbands of Evelyn Hugo, Where the Crawdads Sing, Legends & Lattes, The Cuckoo's Calling, Dial A for Aunties, The Guest List, Death on the Nile.

### HOW THE OLD THUMBS MAP
- **Thumbs down → ×.** Both write `dislike` and dismiss with a backfill; × adds Undo (the row is removed again).
- **Thumbs up → Save (bookmark).** Thumbs up wrote `like` and moved the card to the trail; Save writes `save` and does the same. Both count as a past like for "You liked this in …" and steering (`LIKE_ACTIONS`: like, save, more_like_this). ☆ (go-to) is the stronger mark.
- **`like` is no longer written from book cards**, the same as Movies/TV since S17.
- **Save → Save.** Unchanged, except that un-saving now removes the row (the D2 rule).

### FOUND, NOT FIXED
- D2 cards (Movies/TV) never drew their marker line, so "Start with this one" on a screen set and "You liked this in …" haven't shown on Movies/TV since S17. Left as is so Movies/TV stay unchanged.
- **No Share on book cards.** The doc lists Share, but the search lane's Share signs TMDb's synopsis and books have no signed source. Signing Open Library text, or the line itself, is a minting decision (ledger #18/#19) for Brad.
- Snap-lane book cards (a snapped book's picks) keep the older card with thumbs; only their wording changed.
- The empty Watched list still says "Nothing marked watched yet." under a Read tab in Books (no approved wording for it).

### YOUR CALL
- The author line: the bare name ("Anthony Horowitz"), with no "by".
- The facts line has no page count or series.
- Books keep "You liked this in …" while Movies/TV don't show it (above).

### TESTS
- New `validate-s42-books` 33/33 and `pw-s42-books` 20/20.
- `pw-s31-mlt` 36/36 (Movies, Books, Wine), `pw-s29-home-square` 53/53, `pw-s40-watch-ask` 25/25, `pw-s36-recent` 40/40, `pw-s30-list-hints` 35/35, `pw-s33-reroll` 10/10, `pw-s26b-shelf` 45/45, `pw-s41-get-app` 36/36.
- All 64 validator suites, tsc, lint and build pass. s15, s16a, s17b and s24b were updated where they pinned "D2 = Movies/TV only" and the Watched wording.

**§0 check: consistent.** Book cards now read and act like the rest; the lookup carries a book's title and nothing about the person.

## Session 42b — S41 migration run by Brad — 2026-11-22 — branch auto/s42b-migration-done
- _(Session 42 merged as `9016b34`, PR #137.)_
- Brad ran `scripts/run-s41-get-app-counts.sh` on backup `backups/2026-11-22-1659-s41.sql` (722,195 bytes, footer present). Every line matched EXPECTED:
  - Block 1: '1'.
  - Block 2: BEGIN, three ALTER TABLEs, COMMIT.
  - Block 3: `measure_events_getapp_no_device` and `measure_events_kind_check`, client grants 0, RLS on.
  - Block 4: positive controls 1 and 2 both true; five PASS (unknown kind, get-app row with a device id, card-open row with a device id, nudge row with a device id, anon INSERT); ROLLBACK.
- No live write through `/api/signals` was made to prove the path. These rows hold no device id, so a test row could not be told apart from a real one in the stats. Positive control 1 covers the write.
- No app change.


## Session 43 — Book follow-ups — 2026-11-22 — branch auto/s43-book-followups
- _(Brad approved as built: the Safari 26, older-Safari and Android steps; the in-app browser line with Copy link / Link copied; the stats labels; the bare author name; no page count.)_

### WHAT CHANGED
1. **Empty Read list.** In Books, the empty Read tab says "Nothing marked read yet." Other categories keep "Nothing marked watched yet."
2. **Share on book cards.** Typed book cards (frontier and trail) get Share.
   - The shared text is the card's own description line (`baseShort`, never a "vs." line).
   - `/api/anchor` action `book-card` signs it only if Open Library has a book with that exact (normalized) title; otherwise `not_found`, and no card. Then `/api/save` and the `/api/share` flip as for every card (moderation on name and text, fails closed; 30 mints and 20 flips a day).
   - The card page (`/a/<id>`) and its link image show the Open Library cover and the author. They are looked up once by title and stored on the row (`poster_path` = the cover URL, `providers` = `{ book: { author } }`), like a movie's poster. The card's text columns are never written (§2.13). CSP allows `https://covers.openlibrary.org`.
   - The lookup sends the title only.
3. **Snapped books use the typed-book card.** D2 now covers Movies, TV and Books in the snap lane. Snapped books ask `/api/covers` (title and year) instead of TMDb's facts. Server marks follow the anchor's kind: a book anchor reads Books rows, a movie or show anchor reads Movies/TV rows, so a saved film never lights a same-named book.
4. **"You liked this in …" on Movies/TV.** Every D2 card in the search lane passes its resurfaced note.

### THE SHARE TRADE-OFF (Ledger #19 amendment, for Brad)
- Movies/TV cards sign TMDb's synopsis, which the server fetched. The search lane's book line is written in the browser's request, so the server cannot prove it wrote it.
- Guards instead: the book must exist on Open Library under that title; the text passes moderation at the flip (fails closed); the existing mint and flip caps hold. A person could still share a made-up but clean line about a real book.

### TESTS
- New `validate-s43-book-followups` 24/24 and `pw-s43-books` 12/12.
- `pw-s42-books` 20/20, `pw-s41-get-app` 26/26, `pw-s31-mlt` 36/36, `pw-s36-recent` 40/40, `pw-s26a-home` 41/41, `pw-s26b-shelf` 45/45.
- All 65 validator suites, tsc, lint and build pass. s15-screen, s18b, s18c, s42-books, s4a and s7 were updated where they pinned the old behavior.

**§0 check: consistent.** Books now share and read like the rest; the cover lookup carries a title and nothing about the person.

## Session 44 — The lists' ×; books by name — 2026-12-24 — branch auto/s44-lists-close-typed-books (cloud session)

**Brief (Brad, in chat):** the × on the Watched/Saved lists is off the screen, so a list can't be closed without picking something; typing Moby Dick on Books gives books about the sea, not Moby Dick.

### SHIPPED
- **Lists:** the four tabs with their counts side by side were wider than a phone and pushed the × off the right edge (383–405 px on a 390 px screen with short lists; 408–430 with long ones). Now four equal columns, the count under its label, and an × that never shrinks (48 px).
- **Books by name:** `resolveTypedAnchor` had no Books branch, so every title ran the theme search; a book tapped in Favorites, Saved, Read or Recent went the same way.
  - `/api/reksnap` `typed.kind: "book"`: a classify call (one specific book?), Open Library must hold that title, and the snap prompt's own `detected_item` for the card's text (voice unchanged; the stream stops there). Genre and mood words never ask. A tapped title skips the classify.
  - The five come from the existing re-roll with `standalone: true`, minus read and disliked titles. "Compare to [Title] ☐" sits above them. No Use it for / Instead try pills when those lists are empty.
- **New model instruction (not app wording):** `TYPED_BOOK_CLASSIFIER` and the one-line typed-book note, both modeled on wine's.

### TESTS
- New `validate-s44-typed-books` 18/18 and `pw-s44-lists-books` 42/42 (320, 375, 390, 430 px). All 66 suites, tsc, lint and build pass.
- `validate-typed-category` pinned "Books never resolves a typed anchor"; Brad changed that rule. s9, s16b, s42 literal checks and a pw-s43 stub updated.
- Not run: pw-s31/s32/s33 (live TMDb) and any real model or Open Library call. pw-s29's logo position is 5 px off here without the iPhone font, the same on main.

### PROMOTION
No env, SQL or migration changes.

**§0 check: consistent.** Asking for a book by name gives that book. Open Library is sent the title and author, nothing about the person.

## Session 45 — An AI search shows each pick as it's written — 2026-12-24 — branch auto/s45-ai-search-streams (cloud session)

**Brief (Brad, in chat):** the stats page showed typical searches at 30 s this week (three of four were Books). Show each pick as it's ready instead of holding all five to the end.

### WHY IT WAS SLOW
The AI search (Books topics, and Movies/TV words the fast path can't hold) asks for 10–12 full write-ups so that five survive the filters, and nothing showed until the last one was written.

### SHIPPED
- **`/api/openai` `stream: "ndjson"`:** each pick is read out of the model's reply when its closing brace arrives (`src/lib/itemStream.ts`) and sent as one line. Nothing answers before the first pick, so a named service failure keeps its status and honest copy. S35's one silent retry still runs when a reply holds no pick at all.
- **The engine grows one set** (`growingFive`): each pick passes the same filters and title check, then joins the end. Cards never move. The recall slot stays third: its place waits for it, and the main set's next pick takes it if none comes. At five, both generations stop, so the unused write-ups are never written or paid for.
- **On screen:** the first card replaces the loading list, and a pulse holds each open place. A card can be used at once. A new search, home or More like this ends the old one, and its late cards never join.
- **More like this in the search lane** lands the same way.
- **Honest timing:** More like this and snap searches were timed from when they landed, so the stats page counted them as about 0 s. They're now timed from the tap, so those medians will go up. "Time to results" is still the time to all five.
- Not changed: every prompt, the models, the one-card swap, the slot recipe, wine.
- `rankMovieCandidates` no longer runs on a streamed set. It scored every AI pick 0 (they carry no lane or tags it reads), so the order is the same.

### TESTS
- New `validate-s45-stream` 34/34 and `pw-s45-stream` 10/10. The real route was also run against a slow stand-in model: picks arrived one at a time through `next start`, and leaving early stopped the model.
- `validate-s31` compared the whole engine file with an old commit; it now pins the prompt function, which is what it was for. `validate-s36-recent` has the new argument.
- Not run here: any real model, TMDb or Open Library call; pw-s31/s32/s33 (live TMDb).

### YOUR CALL (not built)
For Movies/TV the card shows TMDb's synopsis, and the AI's own write-up is thrown away. Asking only for titles there could cut most of what's left of the wait. It changes the prompt, so it needs a side-by-side on picks first.

### PROMOTION
No env, SQL or migration changes.

**§0 check: consistent.** Less waiting to get to a choice; nothing new is sent or stored.

## Session 46 — A book asked for by name reads like the other book cards — 2026-12-24 — branch auto/s45-ai-search-streams, with Session 45 (cloud session)

**Brief (Brad, in chat, with a screenshot of Moby-Dick):** the anchor works, but "the description sounds like an older version of description we moved on from."

### WHAT WAS WRONG
- Session 44 took the card's text from the photo read's `detected_item` (a two-sentence profile) and its details from the photo lane's "Show details" prompt, which asks for a "primary axis" and named neighbors. Hence "the real axis here" and "Set beside … Treasure Island", which also breaks §2.14 (descriptions stand alone).
- The cover was a comic adaptation: the lookup took the first same-titled book with a cover.

### SHIPPED
- **`src/lib/bookVoice.ts`:** a typed or tapped book's text now uses the Books search cards' own rules, copied word for word from `buildAIPrompt`'s nothing-to-compare branch. `validate-s46-book-voice` fails if either copy moves alone.
- **Show details for every book card in the snap lane** (typed, tapped, snapped) and the details written when a book card is shared use the same rules. Every other category's details are unchanged.
- **New instructions, for Brad's OK (VOICE):** the framing lines; "This is a book: where a rule says watching, a viewer or the night, it means reading, a reader and the time spent with it."; and "If you don't know it, return an empty text, never guess a premise" (the theme search runs instead).
- **Covers:** among same-titled books, the one with the most editions wins, after the card's year when it has one. "Moby Dick; or, The Whale" counts as Moby Dick. The lookup still sends only title, author and ISBN.
- The S45 prompt pins in s16b, s31 and s42 stopped partway through the prompt; they now cover all of it.

- **The shared card's main button** reads "5 more like this" instead of "Open Rekomendr" (wording approved by Brad, 2026-12-24). It opens the same screen and counts under the same kind. The card itself, its link, its text-message preview and sending it are untouched.
- **A shared book card opened from that button** gets standalone picks and "Compare to [Title] ☐" (§2.14), closing Session 44's open item.

### NOT DONE
- A book SNAPPED from its cover still opens with the photo read's short text; only its details changed.
- No real model or Open Library call was made here: read a few cards on the preview first.

### PROMOTION
No env, SQL or migration changes. Cards already shared keep their text and cover (§2.13).

**§0 check: consistent.**

## Session 47 — A short wine set asks once more; English covers — 2026-12-24 — branch auto/s47-wine-five-covers (cloud session)

**Brief (Brad, in chat, with screenshots):** typing Caymus gave the anchor "but only one other card." His preview check of PR #143 went well (book text "spot on"); his Moby-Dick screenshot still shows the comic's cover.

### WINE
- The engine asks for eight and drops what breaks a guarantee: outside the price range, already shown this visit, a disliked producer, the bottle itself, or a description that only compares. It never asked again, so a set could ship with one.
- **Not known: which rule dropped Caymus's picks.** Production's logs couldn't be read from here.
- **Now** a set or More like this that comes up short is topped up once, told what was just offered and the price range (the first ask had to estimate it). Every guarantee holds; still short ships honest-short; a failed second ask ships the first. Only a short set waits for the second ask.
- `[wine] picks` now logs `droppedComparing`, `topUp` and `shipped`, so the cause shows next time.

### COVERS
- Session 46 picked the right book; Open Library's own cover for it comes from a French comic edition. When the cover's edition isn't in English and Open Library offers an English one with a cover, that one shows. Otherwise nothing changes. Two more small Open Library reads, only for such books; still the title, author and ISBN only.
- Not tried against the real Open Library.

### TESTS
New `validate-s47-wine-and-covers` 15/15; all 69 suites, tsc, lint and build pass. s42, s43 and s44 pinned the lookup's address.

### FOUND, NOT FIXED
- "books about the sea" typed with the bar on Movies searches Movies: the words name another category.
- A shared movie card's second paragraph is written by the photo lane's details prompt ("Against Cast Away it has…"), the register Session 46 retired for books.

### PROMOTION
No env, SQL or migration changes.

**§0 check: consistent.**

## Session 48 — The TV lane, wine's short sets, category words, a code review — 2026-12-24 — branch auto/s48-tv-wine-review, with Session 47 (cloud session)

**Brief (Brad, in chat):** Caymus came back with two, "Im wondering if its because i may have disliked several"; "yes and fix the books search and have tv drop the old style writing and check to make sure tv is working like movies and books I haven't tested that lane. This is the perfect day for a code review."

### WINE
- Measured on the live app with a new device and no dislikes: Caymus gave 3, 3 and 5; Silver Oak 3; Whispering Angel 5. So dislikes aren't the main cause.
- **The store rule fought the price.** The picks were told to favor grocery and big-box labels while the range was about $59–$122; the cheap ones were then dropped. **Prompt change, one line, for Brad's OK:** above about $40 the price range comes first, with labels a wine shop, Total Wine or Costco sells at that price.
- **Dislikes did overreach.** The same producer was judged on its first word alone, so a no on Robert Mondavi banned Robert Hall, and one Château every Château. A shared first word now needs the next one too. The prompt lists each disliked producer once (it listed bottles, and stopped at 60).
- **Dislikes had two homes (review).** A no on a style-chip card and a no on a snapped or typed set were kept in different tables, and each path read one. Both now read both (`src/lib/wineDislikes.ts`), and the newest word counts: a producer liked or saved after the no is off the list.

### TYPED TITLES (`resolveTypedTitleChecked`)
Live on the TV bar, Watchmen, Snowpiercer, Mr. & Mrs. Smith and Star Trek opened the films, Law & Order opened SVU, and "Its Always Sunny…", "MASH", "Curb", "Only Murders", "Severance season 2" and "ted laso" opened nothing. On Movies, Star Wars, Spider-Man, The Lord of the Rings, Mission Impossible and names typed without their apostrophe opened nothing.
- On the TV bar a known show of that name wins outright. Movies keeps S3.0's weighing.
- The plain name beats its sequels and spin-offs unless it is obscure beside them; a series with no title of that plain name opens at its start. **This replaces S19b's "ambiguous → search"** (its table sent Spider-Man, Mission Impossible and Star Wars to a search).
- Apostrophes, spaces, hyphens, II for 2, a missing "The" and a trailing "season 2" don't matter. "love", "holiday", "christmas" and a dozen subjects are moods, not titles.
- Still no title: when the mood parse named one and every typed word is one of its words, give or take a slip, that title opens (`src/lib/titleWords.ts`; `/api/mood` answers `isTitle`). No extra model call.

### CATEGORY WORDS
"books about the sea" on any bar searches Books and moves the bar, typed or spoken; so do words that name movies, shows or wine (`src/lib/askedCategory.ts`). Only the thing asked for counts, and titles are checked first (Green Book, The Book of Eli).

### CARDS
- A movie or show card is its synopsis: no second paragraph is written on Share, and its card in the app has no "Show details". Cards already sent keep their text (§2.13). Products and books are unchanged.
- **Share sat four pixels behind the frame** of every main card (live). It's clear of it now and easier to hit.

### THE TV LANE OTHERWISE
All 15 chips answered in under a second with facts and posters, and More like this gave five good lines in 3–4 s. Telenovelas (Rebelde led Comedy) are out of the TV pools. Trailers TMDb files with no language now count.

### CODE REVIEW — FIXED
- 25 known package holes are down to 4 (`next` 14.2.35 and safe updates); the four need Next 15.5.
- Next's public image resizer, unused by the app and the subject of its worst holes, is off.
- A search prompt over 100,000 characters is refused.
- The watched and disliked lists the "never again" rule reads held 300 rows; now 1,000.

### CODE REVIEW — CLEAN
No secret was ever committed (whole history, public repo). Every write is keyed to its own device; saved cards are private until shared; shared cards run no inline script; the stats page answers 404 without its key; health items stay walled on every path read.

### CODE REVIEW — FOUND, NOT FIXED
See CURRENT_STATE: Next 15.5, prompts from the browser, dead code.

### TESTS
New `validate-s48-tv-wine-review` 63 checks and `pw-s48-tv` 24; every suite, tsc, lint and build pass. s16b, s19a, s19b, s21 and s22 pinned lines that changed on purpose. Not run here: real TMDb, wine or AI calls on this code.

### PROMOTION
No env, SQL or migration changes.

**§0 check: consistent.** The typed name opens the thing typed; the bar follows the words.

## Session 49 — Wine asked for in words lands on the wine cards — 2026-12-28 — branch auto/s49-wine-in-your-words, with Sessions 47–48 (cloud session)

**Brief (Brad, in chat, with a screenshot of the live app):** "I read about Meursault burgandy France and I typed it in and got the response in the image. Do you think you can fix it. I think it's a holdover from a much earlier build."

### WHAT WAS WRONG
- He's right. S3.0 sends typed wine to the wine engine only when the words name ONE bottle. A place, grape, style, meal or mood, and every wine style chip, kept the first search screen: thumbs, "Your shortlist", no price, no taste bars, no Share, no Compare to. S17 moved Movies and TV off that screen and left wine for later.
- That path's prompt has no rule about what a person can buy: his first two picks were Arnaud Ente and Roulot, scarce bottles, with no price shown.
- It also skipped the wine lane's guarantees: dislikes by producer, no repeats in a visit, the price range.

### SHIPPED
- **A wine ask** (`src/lib/wineAsk.ts`; `/api/reksnap` `wineAsk`; `streamWineAsk` in `wineReks.ts`): typed, spoken and chip searches on Wine that name no bottle. Same cards as a snapped or named bottle, under a header with the words. Picks go up one at a time and the call stops at five; a short set is asked once more (S47's rule).
- The price chips, Not for me, More like this and Compare to all answer the same words. Compare to starts unchecked.
- A price in the words ("under $20") or spoken is now a guarantee and lights its chip. It was a hint in the prompt.
- **The prompt, for Brad's OK:** the locked wine voice is unchanged. New framing: a place, grape or style is literal; producers a person can really find in the US; prices people normally pay, never a collector's bottle; with a price range that place doesn't sell in, the closest-tasting wines that do.
- The words are never signed as a card, so nobody can share a card made of their own text; the picks are signed as before.
- **Gone from Wine with the old screen:** the "Your shortlist" row (S17 dropped it from Movies and TV). Earlier likes still hint at the picks.

### FOUND
- The production minifier turned `\\b` inside a template-string regex into a backspace, so a check that passed in tests failed in the build. Only this session's new line was hit (the whole build was searched). The browser test covers it.

### TESTS
New `validate-s49-wine-ask` 29/29 and `pw-s49-wine-ask` 20/20; all 71 suites, ten other browser suites, tsc, lint and build pass. s6, s9 and s36 pinned lines that changed on purpose. Not run: a real model call on this path, so the preview is the live check of the picks.

### PROMOTION
No env, SQL or migration changes.

**§0 check: consistent.** The words typed get the lane's best answer, priced, sooner on screen.

## Session 50 — Wine on the Movies/TV card, and the Books check — 2026-12-28 — branch auto/s50-wine-cards-and-books (cloud session)

**Brief (Brad, in chat):** "Change the wine cards to match movies and TV and you should check books while you're at it."

### WINE CARDS
- Every wine card (search, shelf, named bottle, the ones kept above the list) is the D2 card: ☆ · Save · ×, swipe left and right, one Undo toast. The price is the line under the name; the taste bars stay under the words. A named bottle has ☆ · Save, never ×. No thumbs, no "#1".
- The star stays wine's one go-to (S8).
- A wine search kept in Recent from before Session 49 reopens on these cards, with no request. Such a set has no prices or bars: none were ever written.

### FOUND AND FIXED ON THE WAY
- **A wine saved on a wine card never reached the Saved list** (snaps and named bottles since S17; every wine search since S49, live since PR #148 that afternoon). Save and × now write `user_likes` as Movies do.
- **Undo was half an undo, in every category:** the card came back but the snap lane's own dislike row stood, so the title or wine stayed off later sets. `/api/signals/undo` now takes back both rows, under the same limits, and waits for both writes; a wine also leaves the visit's no list.

### THE BOOKS CHECK (live app, then code)
Right: typed titles open the right book in 3–5 s, first card in 4–6 s and five in 11–18 s, details, Read it, chips, More like this, × and Undo. Wrong, and fixed:
- **"Moby-Dick (2026)", "A Study in Scarlet (2026)":** any year before 1900 became this year. A book keeps its own year (1000 on); an unknown one shows none, on films and shows too.
- **Wrong author or cover on translated books:** Open Library's title search only knows a translated book by its first name. "The Girl with the Dragon Tattoo" said Denise Mina (a comic); "The Alchemist" would have said Ben Jonson. The lookup now matches any name a book was published under, takes the one most readers keep, and never shows another author's cover. 23 of 24 hard titles right against the live site by title alone; the 24th (Sorcerer's Stone) is right with its author.
- **The author now comes with the pick** (search, a typed book and its five), so it's there before the cover and picks the right book. One JSON field in the prompt, Books only; no wording changed.
- **Missing covers:** the lookup gave up at 4 s and Open Library took 2.4–6.7 s that day. It waits 9 s now, holding nothing back; under a typed book each cover lands by itself.
- **S47's English covers never ran live:** Open Library sends no editions unless the work's key is asked for. It is now. A shared card was also refusing that kind of cover address.
- **"A army doctor", "a American businessman":** three of ten cards. `src/lib/articles.ts` fixes a/an on the way out, every snap-lane line and every search card.

### FOR BRAD (wording, not changed)
- All five More like this closes began "You'll be …", and nearly every typed book's last sentence begins "You'll catch yourself …", though the rule says no two alike. The rule's own example is a "You'll catch yourself" line.
- The five under a typed book use the snap voice's clipped third sentence ("Fast and snarky, with …"), not the Books cards' voice.

### TESTS
New `validate-s50-wine-cards-books` 33/33 and `pw-s50-wine-books` 26/26; every suite and 14 browser suites pass on the production build (pw-s29's logo is 5 px off here without the iPhone font, the same on main). s12a, s16b, s18b, s31, s42, s43, s44 and s47 pinned lines that changed on purpose. The new Books reply was run once against the real AI (right authors; the Odyssey's -700 shows no year). Not run: the preview itself (it needs a Vercel sign-in), a snapped book photo, pw-s31/s32/s33 (live TMDb).

### PROMOTION
No env, SQL or migration changes. Sessions 47–49 went live the same afternoon (PR #148).

**§0 check: consistent.** One card to learn, a save that stays saved, and a book that is the book.

## Session 51 — Book endings stop repeating — 2026-12-28 — branch auto/s51-book-endings (cloud session)

**Brief (Brad, in chat):** "Yes change the book writing instructions we worked on tuning that out of the other lanes." (VOICE, his OK given; he merges.)

### COUNTED FIRST (live app, real AI)
| | Before | After |
|---|---|---|
| Closes opening "You'll…" (typed books, searches) | 18 of 30 | 0 of 46 |
| "catch yourself" / "find yourself" anywhere (same) | 12 of 30 | 0 of 46 |
| "Slow and cold, with…" (the five under a typed book) | 14 of 15 | 0 of 20 |

### WHY IT HAPPENED
- The rule said no two closes alike, but its own model blurb closed on "You'll catch yourself". The July rule holds: examples outrank rules.
- A typed book is one card: it had no set to differ from, so it took the favorite every time.
- The five under a typed book, a card's More like this and a replacement were still in the photo lane's voice, whose third sentence is a tone line.

### THE CHANGE
- `src/lib/bookClose.ts`, one copy, read by every writer of a book's short text. Still the simulation close (inside the reading). Five ways in: a moment, a changed ordinary thing, the pace, the clock or house, the argument it starts. Each card is given its own, by its place in the set or by its title when it stands alone; a lone card's prompt holds only that one.
- The five under a typed book, More like this and × replacements now use the Books voice (`bookSetVoice`).
- **Two guarantees:** a sentence carrying six words in a row of our own examples comes off the card; a stub ("Placeholder.", "Skip.") is no card.
- Movies, TV and Wine prompts are byte-for-byte unchanged. Sentences 1 and 2, the banned list and Show details are too.

### TRIED AND THROWN OUT (each run on the real AI, 20 to 76 closes)
1. The book as the subject of the sentence: varied, but it told ABOUT the book ("The book is narrated in…"), against the Prime Rule.
2. Loose examples: "for about a week" in three of four, "Two people can finish it the same weekend…" in ten of 76, three examples copied whole in 36.
3. "The reader winces…" four times in one set, once "You" stopped opening the line: one clause fixed it.
4. What worked: each example tied to its own made-up novel. Copied whole: none in 76; half of one in the next 36, hence the guarantee.

### FOUND, NOT FIXED
- **Books can be invented.** Nothing checks a searched book is real, as TMDb does for films. "a heist story" gave "Ocean's Eleven Style: The Score" on the live app, and others like it on each run; one more turned up in "something funny". Open Library now gives a reliable yes or no (S50), at 2–7 s a book.
- A book snapped from its cover, and its first five, still come from the photo read's voice.

### TESTS
New `validate-s51-book-endings` 21/21; every suite, tsc, lint and build pass, with the five Books browser suites. The built app's search prompt was compared with the measured one: identical. Pins moved on purpose: s15, s16b, s31, s32, s33, s42, s45, s46, s50. About 200 test calls went to the live AI under `anon_agent_s51_voice`.

### PROMOTION
No env, SQL or migration changes. Session 50 (#149) is on main and not promoted; the two can go together.

**§0 check: consistent.** Five cards that each say their own thing are easier to choose between.

## Session 52 — No invented books — 2026-12-28 — branch auto/s52-real-books (cloud session)

**Brief (Brad, in chat):** "Want me to add that real-book check next?" "Yes".

### THE CHECK
- Every pick in the Books lane is looked up on Open Library by title and author. No such book by that author: no card, and the next pick takes its place.
- It is asked the moment the title and author are written, about three seconds before the card is finished. The answer takes about one, so nobody normally waits for it. A slow one holds a card 2.5 s at most.
- **No answer is not a no.** With the site slow or down the card goes up unchecked. This differs from TMDb's check on films on purpose: nearly every pick is real, and somebody else's bad day must not empty the lane.
- Covers: searches, More like this, × replacements, the five under a typed book, and the lists under a snapped book.
- A × replacement for a book now streams too: the first real one ends the wait. Its 90 s limit runs to the last card, not the first byte (§2.11).
- `src/lib/openLibrary.ts` (`isRealBook`, `judgeReal`), `src/lib/bookChecks.ts`, `/api/openai` (`books: true` in, `real` out), the engine, `/api/reksnap`.

### MEASURED (real AI, real Open Library)
| | |
|---|---|
| Picks checked | 168, from 28 varied searches |
| Refused | 6: two inventions ("Rogue Heist" by "Various"), two real books under a made-up name, two pinned on the wrong author |
| Real books refused | 0 (one on the first pass, "Saga, Volume 1": fixed, below) |
| Time to an answer | 1.0 s typical, 1.7 s for nine in ten |

- 24 awkward ones on purpose (Beowulf by "Anonymous", Lao Tzu, Ovid, Richard Bachman, Robert Galbraith, Sorcerer's Stone, "It", 1984, and six inventions) and 20 comics, numbered volumes and plays: all judged right at the end.
- Volume numbers are filed every which way ("Vol. 1", "Volume One"), so they're left off the question.

### GENTLER ON THE SITE
- My own test burst (over 100 questions at once) made Open Library stop answering that computer for a good while. The app was not affected. Its published limit: one request a second, three for an app that gives a contact address.
- So covers are asked for a third of a second apart, not all at once, and a book printed only in English no longer asks a second question about its cover.

### FOUND, NOT FIXED
- Open Library isn't meant to carry a busy app. Fine at today's traffic; needs another source, or its own data files, before real growth. A contact address triples the limit: Brad's call which.
- A real book under a slightly wrong name is dropped with the inventions: its cover, and "I've read it", would point at nothing.

### TESTS
New `validate-s52-real-books` 32/32 and `pw-s52-real-books` 3/3; every suite, tsc, lint and build pass, with the Books browser suites. Pins moved on purpose: s42, s43, s47, s50, `pw-s45`, `pw-s50`. No prompt changed.

### PROMOTION
No env, SQL or migration changes.

**§0 check: consistent.** A book that can't be found is the opposite of a satisfying choice.
