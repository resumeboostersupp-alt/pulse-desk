# tabs24 audit

Every tab, next round (owner: "Can we please keep upgrading each tab of the platform", "Let's continue upgrading all
tabs as well"). Base: refs/remotes/origin/main f424dae9 (tabs23 and bets10 merged). Baseline: the live check after
tabs23 (research-lc/tabs23-after, build 83550ba9, 77 of 522 loads over 0.1 of layout shift); the live check after
tabs22 (run 50734319098) where tabs23's had no row. Data was read only from those two runs' stored reports and the
repository; nothing was asked of any outside host from this Mac and the site was not opened in a browser.

Files out of reach this round (`git diff --name-only` against origin/builder/fresh1 and origin/builder/signals1 before
each commit, 70 files): desk.tsx, changelog.ts, package.json, register.json, feed-cache.server.ts, commodities*.tsx,
screener-best.tsx, screener-every*.ts(x), breakout-forward*.ts, under10-*.tsx, jobs.ts, and the rest of that list. So
the changelog lines below are for the integrator to add to src/lib/changelog.ts (it is fresh1's and signals1's file
too), and the new test runs from scripts/tabs24-suite.test.mjs (package.json is signals1's).

## Value ranking (done in this order)

1. Currencies in context: every central-bank policy rate and every pair's rate gap was empty on a cold server.
2. Undervalued: where each close sits in its 52-week range (a buy at the low is a different buy from one at the high).
3. Dividends: the next report in the row's drawer (a dividend is raised, held or cut with the results).
4. The slow Options tail and the long Everything views on ten tabs.
5. Layout shift on the pages the two checks named (13 holds).
6. Record views on a phone (60 market cards).
7. The live check names the tallest parts of a phone page over the height budget (cheap/price's trace).

## 1. What tabs23 left

| Item | Before | Cause | This round |
|---|---|---|---|
| sources/research 0.454 wide, 0.404 phone | report card 3,198 -> 4,884 px wide at 1.24 s | the whole card (no group) still drew one loading line, then about 1,700 px of table above "Upgrades tested this round" | fixed: the card draws its frame at once and holds every row's height (22 rows; 5rem a row wide, 6.5rem on a phone, from the measured growth); bets10's own Bets hold unchanged; its test now checks the new hold |
| fx/context: policy rates "not read" for all nine banks | every pair "no USD or … rate read" in both checks | a cold server answers after 4 s (tabs7's wait) while eight banks are read, and the read was kept only in that server's memory, so the next cold server again had none | fixed: the built set is kept in kv (fx-policy-rates) when a read completes; a late read answers with the kept copy when it is under 7 days old (rates change at meetings; each card already shows its own date, and the section's ReadAt chip shows the copy's age); the page still asks again for the fresh set |
| nfl/players and bets/markets phone heights | 31,691 and 35,385 px | NFL's page body is in desk.tsx; bet-board.tsx is free but the height is the board's 25 lists | not changed (desk.tsx); bets/markets: no fold that keeps the board's purpose |
| Today, Crypto list, Politics body, PickScore (desk.tsx) | | desk.tsx is signals1's this round | not built |
| cheap/price 38,853 px | no per-section trace | the "Flags still running" phone list is already 25 cards; the rest could not be attributed without opening the page | the live check now names up to three of a tall phone page's tallest parts (deepest blocks of 1,500 px or more) in its budget line, so the next round can fold the right section |
| Breakout growth gaps (PANW, CRWD, FTNT) | 21 of 30 rows "not read yet" in the check after tabs23 | "not read yet" is growthWhy's branch for no store entry at all (no `breakout-growth` entry for the symbol), so neither the kept SEC copy (`sec-fundamentals:<SYM>`) nor a live SEC read reached the store for them | not fixed: breakout-forward.server.ts is signals1's file and no deployed endpoint returns the store; next round (or signals1): read kv `breakout-growth` and `sec-fundamentals:PANW` on the server; if the kept copy exists, the tabs19 path is skipping it (check `keptQuarters`' shape test and the GROWTH_PER_RUN cap) |
| Record views 4.5-7x taller on a phone | econ/record 13,547 vs 1,909; politics/record 13,810 vs 2,111; bets/record 16,053 vs 3,207; weather/record 17,678 vs 3,967 | the strategy board's 60 market rows become ~200 px phone cards | fixed: a phone draws the first 12 cards and "Show all 60 markets"; a computer keeps every row |

## 2. Layout shift and speed (both checks' worst rows)

| Load | Shift (tabs22 -> tabs23) | What moved | This round |
|---|---|---|---|
| equity/catalysts wide | 0.547 | "Largest new federal contracts": "Reading…" -> 2,323 px | the reading line holds a screen |
| sources/research wide / phone | 0.454 / 0.404 | report card | held (above) |
| screener/opportunities phone | 0.444 | Best buys' loading lines -> 9,384 and 15,753 px | not touched: screener-best.tsx is signals1's |
| events/themes wide | 0.428 | Hugging Face, Epoch AI and FDA blocks' "Reading…" -> ~700, ~400, ~850 px | each holds about its height |
| works/all wide | 0.416 | What holds up (1,627 -> 4,653), the passed tests (-> 7,391), the holdings (115 -> 687) | each reading line holds a screen, the holdings 36rem |
| exploder/research phone / wide | 0.41 / 0.127 | the trials card filling its 920 px cap; "What moves stocks most" | the trials line holds 40rem; the event-study card's fallback is in desk.tsx (not touched) |
| sources/status wide | 0.417 -> 0.383 | Data status' rows needing a look (69 -> 1,805 wide, 3,639 phone) | a screen is held while the store is read |
| commodities/all phone | 0.347 -> 0.368 | the commodities section (399 -> 5,533) | not touched: commodities.tsx is fresh1's |
| events/all wide / phone | 0.343 / 0.357 | the news stream pushing the company headlines off the screen | Everything now folds the other sub-tabs (below) |
| swing/all wide | 0.341 | the ranking (240 -> 1,085) under an 8-row skeleton | the skeleton holds a screen |
| model/all wide | 0.351 -> 0.006 | (fixed between the checks) | the scorecard's line also holds a screen, for the Scorecard sub-tab |
| bets/all, polymarket/all phone | 0.548 -> 0.026 / 0.007 | bets10's board hold fixed most; the title and live line still each grow a line (header 186 -> 238 px at 2.6 s) | both hold two lines on a phone |

Speed: options/all settled at 7.4 s (tabs22) and 7.7 s (tabs23), the last thing drawn being "BTC options (Deribit)":
its read started only after the prints had arrived and the index strip mounted (Unusual alone 3.4-3.9 s). The Deribit
read now starts with the page, shared with the strip (kept 5 minutes). Everything on Options now folds the other
sub-tabs, so the eight waves of reads it made at once are gone from its first view. Stock pages (median 3.0 s / 3.2 s;
markets:* 7.0-9.4 s settle in the after-tabs23 check, waiting on "Reading the six families of evidence" and the
history chart): not changed this round; the slow calls are in market-page code shared with signals1's screens.

Expected after the merge (not measured: builder branches are not deployed): the rows above fall under 0.1 where
"held" is written, fx/context's cards and rate gaps fill on the first answer once one read has completed on any
server, options/all and options/unusual settle on the prints (about 3 s), and the phone pages below fall by their
folded parts. The proof is the live check dispatched at the end of this round.

## 3. Tab by tab (after-tabs23 row, main figure, the one built, the next three)

| Tab | Main view | Phone px | Settle wide / phone |
|---|---|---|---|
| Undervalued | undervalued | 6,693 wide | 3.2 s |
| Dividends | dividends/yield | | |
| Currencies | fx/context | 7,719 wide / 13,122 | 6.1 / 6.0 s |
| Options | options/all | 8,459 / 13,868 | 7.7 / 7.6 s |
| News | events/all | 13,198 / 23,273 | 6.2 / 6.1 s |

- **Undervalued** (undervalued-tab.tsx). Built: a "52-week place" column after Next report ("7% · near low" red at 10%
  or under, "93% · near high" green at 90% or over, "< 52 weeks", "not read"), one read of the page's rows from the
  Screener's stored rows (screener_rows.range52, the nightly split-adjusted closes); the hover names the close day and
  says when it differs from the score's. Next: (1) the rank's change since the last session; (2) the price target gap
  is stale since Nasdaq's refusal: drop it or say so in the column; (3) a filter "near the 52-week low".
- **Dividends** (dividends-tab.tsx). Built: the drawer's facts add "Next report" (the stored date, bold inside a week,
  amber when old). Next: (1) the yield against the payer's own 5-year range; (2) announced ex-days once Marketstack's
  comparison passes; (3) the payout ratio's trend.
- **Currencies** (fx-extra.tsx, tab-extras.server.ts). Built: policy rates kept in kv (item 1). Next: (1) the yen and
  NZ dollar rates (no free reader wired); (2) "daily history jumps" rows (25 of 59 in the 1-week to 1-year columns):
  read each pair's source check; (3) the next meeting date beside each rate.
- **Options** (options-unusual.tsx). Built: the Deribit read starts with the page; Everything folds. Next: (1) the
  slowest server call on Unusual (fn 863c288a7d30, 1.3-1.7 s in both checks); (2) put/call against its own 1-year
  range; (3) the chain explorer's phone height.
- **News** (events): Everything folds (23,273 px on a phone). Next: (1) the stream's own loading hold (302 -> 4,018 px);
  (2) each headline's market move since; (3) events/themes' remaining blocks.
- **Today, Crypto, Futures, Politics, NFL** (desk.tsx): Everything folds on Today and Crypto (page-views.ts); nothing
  else, desk.tsx being signals1's. Next lists as tabs23 gave them.
- **Bets, Kalshi, Polymarket** (bets.tsx, bets-strategy.tsx): the header's two lines held; Record views fold on a phone.
  Next: (1) the market board's 25 lists on a phone (35,385 px); (2) the time a stored price was read on each card;
  (3) the Record view's other tables.
- **Sources** (data-status.tsx, rating-report-card.tsx): the report card and Data status hold their place. Next: (1)
  each source's next read time; (2) a red source's last good read; (3) the System block's height.
- **Proof** (works.tsx, holds-up.tsx, passed-table.tsx): held. Next: (1) one line per passed test above its table; (2)
  the weekly digest's date; (3) works/all phone 16,621 px.
- **Swing** (swing2-panel.tsx): held; Everything folds. Next: (1) each candidate's days on the list; (2) the stop and
  target in price terms; (3) the history-test line's length.
- **Model, Macro, Windows, Picks, Live**: Everything folds on Macro, Windows, Picks and Live (19,279, 19,663, 18,682,
  19,314 px on a phone; Live settled 9.3 s on a phone).

Age chips (brief item 3): fresh1 is still running and has not handed back, so its gaps are not known on main; none
added here, to not double its work.

## Tests

src/lib/tabs24.test.ts (run from scripts/tabs24-suite.test.mjs, whose child env drops NODE_TEST_CONTEXT): the rates
pick (fresh, late, empty, old, none) and a cold-server answer from the kept copy that then keeps the fresh set; the
report card's hold and its size against the measured growth; Everything folding on ten tabs; the header, Data status,
scorecard and trials holds; the 52-week words, colours, hover, one query and the column's place; the Dividends
drawer's next report; the live check's tallest-parts words; the Deribit read's start; the after-tabs23 holds; the
Record views' phone fold. bets10.server.test.ts's report-card line follows the new hold. Every test that greps a
changed file ran normally and under scripts/clock-ahead.mjs.

## Skipped as low value

- A 52-week place on Under $10 rows: each already carries the flag's run and the next catalyst.
- Bets' time left before close coloured inside a day: BetFacts already says when each question closes.
- Deals' move since each filing: deals/strategic is drawn by strategic.tsx (fresh1's); the small-deals list already
  follows each deal from the first close after its filing.
- Folding Equity's Everything: equity/all is 8,017 px on a phone, under the budget.

## Changelog lines (for src/lib/changelog.ts, 2026-12-21; the integrator adds them: the file is fresh1's and signals1's)

- feature: Undervalued: each row says where its close sits in its 52-week range ("7% · near low", "93% · near high"), from the Screener's stored closes, so you can tell a cheap stock still falling from one that has already turned up.
- feature: Dividends: a row's drawer says when the company next reports, beside the estimated next ex-day, so you can see a payment decision coming with the results.
- fix: Currencies in context shows every central bank's policy rate and each pair's rate gap at once, from the last rates read (each with its own date), instead of empty cards and "no rate read" on every row while a cold server asks eight banks.
- fix: Options finishes loading seconds sooner: the Bitcoin and Ether options cards are read at the same time as the trades instead of after them, and Everything shows the trades and folds the other sub-tabs.
- fix: Everything on Options, News, Currencies, Crypto, Today, Windows, Macro, Picks, Live and Swing shows the main part and folds the rest, so a phone reaches the figures sooner (these were 13,800 to 28,000 px tall).
- fix: Pages stop jumping while they load: the report card and Data status on Sources, What holds up and the passed tests on Proof, the swing ranking, the federal contracts, AI and FDA blocks, the trials card and the Bets header hold their place until their figures arrive.
- fix: On a phone, every Record view shows the first 12 markets with "Show all" (they were 4.5 to 7 times as tall as on a computer).
