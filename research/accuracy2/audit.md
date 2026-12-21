# accuracy2 audit: leftovers from bets9, commodities4 and pipeline4 (owner 2026-12-20: "make sure all data is accurate and showing correctly", "give ourselves the best chances of winning")

Builder accuracy2, branch builder/accuracy2, base origin/main 260bdcc4 (bets9 and commodities4 merged), rebased before
delivery. Data read only through curl with the cron secret (/api/quotes?board=futures, /api/jobs?bets=record,
/api/jobs?marketstack=asof, /api/collect?only=reconcile&read=1, /api/version), GitHub run logs and live-check artifacts
(runs 50366114547, 50684924592, 50691113709, 50696760744). Nothing was asked of Kalshi, Yahoo or any refused host from
this Mac; the site was not opened in a browser. tabs20 was running: none of its files was edited before it merged
(the register and test ledger entries of item 1 were added after tabs20 reached main, see item 1).

## Value ranking (done in this order)

1. Item 2, futures prior closes: a wrong "vs prior close" on half the futures list every roll week, read by every
   Futures and Commodities visitor. Highest value.
2. Item 1, NFL closing-line value: the bookmakers' own test of an edge, registered first and shown described only.
3. Item 4, the Macro tab's FRED stocks read: three failing requests a gather, a backup that could never fill.
4. Item 5, the Futures pages' settle time: the live check's measure, not a page change.
5. Item 6, What to buy › Bets on a phone.
6. Item 3, bets cross and fair: a read and bets9's rule; no change was needed.

## Item 2: futures prior closes (patch a)

The brief's GC=F -1.52% against MGC=F -0.98% at the same price 3,677.90 was not a one-pair fault. The live check's
Futures list read on Friday 2026-12-18 at 1:49 PM ET (run 50366114547: every session trading, so the change is against
Yahoo's own previous close, the settlement before Friday's session of the quoted contract) and on Sunday 2026-12-20 at
5:52 PM ET (run 50691113709: every session over, so the change is against the board's after-session prior, the daily
bars' close before the session, or a full-size contract's) put the two priors more than 0.3% apart on 34 of the 65
futures read on both days. Every one is a contract that rolled in the December roll week (equity index quarterlies,
Treasuries, currencies, crude, metals, grains): the bars' close before Friday's session is the OLD contract's.

| Future | Friday's previous close (Thursday settlement) | Sunday's prior (bars) | Sunday showed | Right figure |
|---|---|---|---|---|
| GC=F | 3,734.72 | 3,734.67 | -1.52% | -1.52% (right: GC=F's bars did not roll) |
| MGC=F | 3,734.62 | 3,714.30 | -0.98% | -1.52% |
| CL=F | 80.91 | 81.51 | -1.01% | -0.27% |
| MCL=F | 80.91 | 81.51 (tabs13 copied CL=F's) | -1.01% | -0.27% |
| QM=F | 80.90 | 81.50 | -0.98% | -0.25% |
| ES=F / MES=F | 7,261.05 / 7,261.07 | 7,196.41 | +2.44% | +1.53% |
| NQ=F / MNQ=F | 27,667.4 / 27,667.2 | 27,387.0 | +2.67% | +1.63% |
| YM=F / MYM=F | 49,367.3 / 49,368.3 | 48,969.7 | +2.11% | +1.29% |
| RTY=F / M2K=F | 2,689.28 | 2,670.55 | +1.38% | +0.67% |
| SI=F / SIL=F | 43.73 | 43.32 | -0.42% | -1.34% |
| HG=F / MHG=F | 5.477 | 5.411 | +0.72% | -0.49% |
| ZB=F | 106.54 | 107.09 | -0.58% | -0.06% |

So which prior is wrong: for gold, MGC=F's (its Yahoo series rolled: the Futures in context table names it "rolled to
the next contract"; GC=F's did not). In general, the bars' prior is wrong across a roll and Yahoo's own previous close
while the session trades is right, and both contracts of every same-underlying pair agree on it (GC/MGC, ES/MES,
NQ/MNQ, YM/MYM, RTY/M2K, CL/MCL/QM, SI/SIL, HG/MHG, NG/QG, 6E/E7, 6J/J7: within 0.05% on Friday). tabs13's pair rule
(the micro takes the full-size contract's settled prior) had copied CL=F's wrong prior onto MCL=F, whose own figure
(-0.27%) had been right.

Fix at the source (futures-prior.ts, futures-session-prev.server.ts, market.functions.ts, outside/commodities.ts,
commodities.server.ts):
- While a session trades, each future's previous close as Yahoo gives it (price / (1 + change)) is kept per symbol for
  that trade date (sessionPrevOf): only from a print at most 20 minutes old (Yahoo's futures run about 10 minutes behind;
  a halted market or an ICE softs session closed at 1:30 p.m. gives none), and within a session the first read wins
  (the furthest from the session's end, when Yahoo's previous close turns into the session's own last trade).
- After the session, futuresPrior takes the kept close of that same session before the bars ("kept"), then the bars,
  then Yahoo's own figure (labelled "since last trade" as before).
- The kept closes live in each server's memory and are shared through kv "futures-session-prev:v1", read and merged
  only inside the collector's database window, at most every ten minutes per instance, never awaited by a page answer,
  and never on the market-hours refresh (store: false keeps the database asleep). The Commodities tab's price feed
  uses the same store.
- Not verified on the deployed site yet: it needs a session to end after deploy (Monday 2026-12-21, 5 p.m. ET).
  Integrator check after Monday's close: /api/quotes?board=futures, every pair above within 0.1 point, and
  `select value->'rows'->'MGC=F' from kv where key = 'futures-session-prev:v1'` (session 2026-12-21).
- Limit: a server instance that starts after the close outside the database window, with nothing in memory, still
  uses the bars until its first read inside the window (at most about 20 minutes). Outside a roll week the bars and the
  kept close agree (GC=F, HE=F, KE=F, ZC=F, ZW=F, LBR=F all 0.00% apart in the table), so this matters only then.
- Not settled: KC=F (coffee) and OJ=F differ by 3.6% between Friday's and Sunday's priors, but ICE softs close at
  1:30 p.m. inside the 18:00-to-18:00 trade date and Marketstack's coffee close differs from Yahoo's by 2.5%
  (commodities4); from this Mac it cannot be told which is right, and the fresh-print rule keeps no close for them
  after 1:50 p.m.

Tests (src/lib/accuracy2.test.ts, run by scripts/accuracy2-suite.test.mjs): the 65 real rows of both readings
(src/lib/__fixtures__/accuracy2/futures-roll-week.json): 34 apart; gold right on GC=F and wrong on MGC=F before, both
-1.52% after; every same-underlying pair within 0.1 point after; crude -0.27%, ES=F +1.53%; the kept close only while
trading, from a fresh print, for its own session; merge rules; the kv sync only inside the window, at most every ten
minutes, never with db off.

## Item 1: NFL closing-line value (patches e and f, register first)

Register entry 2026-12-21-accuracy2-nfl-closing-line-value (commit "accuracy2 e", alone, before the code in
"accuracy2 f"; test ledger entry of the same id, running). In short:
- Measure: a figure leans when it is at least 1 point of chance off the market chance written in its own row; its
  closing-line value is (closing home chance - written home chance), signed toward the lean.
- Stores joined: kv nfl-game-forward (market.home, model.home), kv nfl-anchored-forward (market, anchored), and the
  closing moneylines of the same nflverse games file, devigged by marketChance, on kv nfl-desk-core results[].close.
- Pass rule: judged once on 2028-01-10, for each figure on its own. It passes with at least 150 leaned games over
  12 or more season-weeks, a mean above 0 and t (clustered by season-week) of 2.24 or more. The placebo shuffles sides
  within each week, 200 seeds; if more than 5% of shuffles pass, a pass is void. Fewer games than the minimum means
  too few to tell.
- The expected result, stated before any row was read: no closing-line value (closing NFL lines are efficient).
- tabs20's register entry (2026-12-21-tabs20-history-price-screen) was delivered but not merged when this was
  committed. Both append to the end of research/register.json, so applying accuracy2-e after tabs20 conflicts there
  only: keep both entries, tabs20's first. The test-ledger line sits beside the NFL entries, away from tabs20's.

What is built (src/lib/nfl-clv.ts, nfl-data.ts, nfl-data.server.ts, nfl-desk.tsx, /api/jobs?nfl=clv):
- The core's played games carry `close`: the home chance from the games file's two moneylines read after the game,
  margin removed the way the written market is (marketChance). Cores stored before this patch carry none until the
  next core read (at most six hours).
- Each forward record's tally carries `clv`: joined games, leaned games, toward / against / unmoved, the mean in points
  of chance with t clustered by season-week, the weeks, and the market's mean move from the written read to the close.
- The NFL tab's two forward-record folds carry one line each, "Against the closing line (described, not tested yet;
  judged 2028-01-10): ...". No lean, pick or wording on any game changed.
- /api/jobs?nfl=clv (read only): both summaries and both placebo shares.
- Numbers: none yet. The kept core has no closing lines until its first read after deploy, so every figure reads "no
  game with a closing line yet" until then. Integrator after deploy (and after the next core read):
  `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/jobs?nfl=clv" | jq`.
  Expect weeks 14-15 (and 16 once played): about 30-48 joined games per figure. One honest caveat to read off it: the
  written market is the same nflverse file read up to about seven hours before kickoff, so if nflverse updates its lines
  rarely, most games will read "not at all" (the `unmoved` count says so).

## Item 3: bets cross and fair (no change)

/api/jobs?bets=record&keys=bets5 byKind on the deployed bets9 build (260bdcc4), 2026-12-21 00:35Z:

| Exchange | Kind | Written | Graded | Open | Closed, waiting for the result | Waiting for the other leg | Last close |
|---|---|---|---|---|---|---|---|
| Kalshi | cross | 5 | 0 | 5 | 0 | 0 | 2028-11-07 |
| Kalshi | ladder | 2 | 0 | 2 | 0 | 0 | 2026-12-22 |
| Kalshi | history | 12,484 | 1,780 | 10,678 | 26 | 0 | 2045-12-11 |
| Polymarket | fair | 12 | 1 | 11 | 0 | 0 | 2026-12-23 |
| Polymarket | history | 4,651 | 1,929 | 1,904 | 818 | 0 | 2029-01-20 |

bets9's rule: cross is written (5 rows, first 2026-12-19), so the writer works; all five are open, the furthest closing
in 2028, so 0 graded means "waiting for markets to close", not a writer fault. Fair: 12 written, 1 graded, 11 open, the
next closing 2026-12-23. No pair waits for its other leg. Kalshi fair and Polymarket cross have never been written: a
fair or cross edge is written only when it is a market's top edge, and cross only from the Kalshi listing (the
registered rule). No writer change; nothing re-scored. Worth watching: 818 Polymarket history rows closed and waiting
for Polymarket's result (Kalshi: 26).

## Item 4: the Macro tab's FRED stocks read (patch b)

macro-extra.server.ts no longer has the stocksFred section, FRED_STOCKS or its read: FRED has none of WCESTUS1,
WGTSTUS1, WDISTUS1 (all "missing" through the server's own key, commodities4), so while EIA refused, every Macro gather
made three failing FRED requests for a backup that could never fill. The weekly stocks card shows EIA's own section
(or its kept copy) only. The energy prices backup (GASREGW etc., which FRED does carry) is unchanged. The data-status
row and the sources list no longer say FRED gives the stocks.

## Item 5: the Futures pages' settle time (patch c): the live check's settle rule

Which one is honest: the live check's rule. The stream sentence ("85 of the 134 rows here ride the live stream; 49 are
priced by the 15-second poll ..." becoming "All 134 rows here ride the live stream.") says how the rows are connected,
not what they show, and the page should keep saying it as the subscription fills. In live check 50696760744 it was the
last change of futures/all@phone (5.7 s), futures/all@wide, futures/prices@phone (4.0 s) and fx/prices@phone and @wide,
after the figures had drawn. scripts/smoke-lib.mjs CONNECTION_LINE names exactly those two sentence forms (as
tableSplitText writes them, on a line of their own); the probe in scripts/smoke.mjs leaves them (and their element)
out of the page's size, so a change of that sentence alone no longer counts as the page still changing. Any other line,
and any figure, still counts. desk.tsx (tabs20's file) was not touched. Expected effect: those pages settle when their
last figure draws (about 3-4 s on the 12-21 run); the integrator sees it on the next live check's futures/fx rows.

## Item 6: What to buy › Bets on a phone (patch d)

Best bets right now draws its top 10 ranked rows until "Show all 40 rows (30 more, lower ranked)"; the list, its ranks,
its order and the 20 rows written down as picks each day are unchanged (BEST_SHOWN_FIRST, shownBestRows in
best-bets.ts). The phone page was 35,130 px on 2026-12-20 and 24,612 px on the 12-21 00:00Z check, most of it these
forty rows, each with its plain and its detailed reading. Today's card (top 3) is inside the ten. Height after deploy:
the next live check's buy/bets@phone.

## Checks

- Touched tests, normally and under scripts/clock-ahead.mjs: accuracy2 (11), test-ledger, board, evidence, edge-ledger, drivers-live, marketstack, tiingo-research, dataaudit3, tabs13-b, tabs14,
  commodities, commodities3, commodities4, warm-refresh, fast-lane, macro-extra, data-status, lineage, petroleum-fred,
  sources, best-bets, plain-read, smoke-lib, nfl* and models-regression, test-list: all pass.
- CI: builder/accuracy2 run 50703974520 green on a2b9ea98 (patches a-d); the final head is checked before hand-back.

## Skipped as low value, or not done

- KC=F / OJ=F priors: not decidable from this Mac (above).
- A per-instance kv read of the kept closes outside the database window: it would wake the database on every cold
  instance; the window read covers it within about 20 minutes.
- A softer "rolled" mark on the Futures list for the rows still on the bars after a cold start: adds words for a
  window of minutes.

## Changelog lines (for src/lib/changelog.ts; changelog.ts was tabs20's while this ran)

- fix: Futures and Commodities: after a session ends, each future's change is measured from the settlement Yahoo gave
  while that session traded, not from the daily bars, whose close before the session belongs to the old contract in a
  roll week. On Sunday 2026-12-20, 34 of 65 futures were more than 0.3% off, among them micro gold -0.98% for -1.52%,
  crude and micro crude -1.01% for -0.27%, and the S&P future +2.44% for +1.53%. You can trust a future's change over
  the weekend, and a micro contract now always reads the same as its full-size twin.
- feature: NFL › forward records: each figure (the game model and the market-anchored chance) now says how the closing
  line moved after it leaned away from the market, described only until its registered test is judged on 2028-01-10.
  You can see whether the desk's leans are beating the closing line, the bookmakers' own test of an edge.
- fix: Macro: the weekly oil and fuel stocks card no longer asks FRED for series FRED does not carry (three failing
  requests on every gather while EIA refuses). You can trust that the card's figures are EIA's own.
- fix: What to buy › Bets: Best bets right now shows its top ten rows first, with "Show all 40 rows" for the rest, so
  the phone page is a fraction of its 35,000 px. You can reach the other sections without scrolling past forty rows.
- fix (site check): the live check no longer counts the price tables' live-stream sentence as the page still loading,
  so the Futures and Currencies pages' load times measure their figures. You can trust the slow-page list to name real
  slow pages.
