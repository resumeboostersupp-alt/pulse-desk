# e2e5: data and formulas end to end, round 5 of 40 (2026-12-25)

Focus (briefs/focus-1225.md): G4 (data and formulas correct end to end) first, then G2 and G1. Started from
research/e2e4/audit.md's ranked list (e2e4 is not merged or deployed yet; its audit was read from its branch).

How it was checked:
- Live reads, read-only, inside the 12:00Z window through cron-secret routes (deployed build 096d8fea, main's head,
  which holds e2e3 since 08:48Z and not e2e4): e2e3's `board-cut` (12:00:22Z), `db-explain` (12:00:27Z),
  `/api/quotes?board=crypto` (12:00:29Z), e2e3's `best-grade&day=2026-12-22` (12:00:30Z), `/api/feeds` (12:00:30Z),
  `/api/health?detail=1` (12:00:31Z); `/api/jobs?mode=sig4-best-first-grade` in the 12:30Z window.
- Code read hop by hop for pipeline 10 (macro and rates, research/e2e1/pipelines.md: 4 tabs, not traced by any earlier
  e2e round), the squeeze watch's volume part (rvol2Within5) and the stock bar parser behind it.
- Pure functions with hand-made rows; the before values re-run on main's copies of the changed files.
- No outside host was asked from this machine; every test ran with scripts/no-real-fetch.mjs. Nothing was re-scored and
  no verdict, pass bar or scored entry changed. No migration, no workflow.

## Live readouts (12:00Z, 2026-12-25)

- e2e3 board cut (`/api/collect?only=e2e3&step=board-cut`): 119,669 rows seen in the last 12 hours, 20,000 kept.
  Kalshi 105,119 seen: kept 14,509 by raw volume and 14,345 by dollars a day (13,475 in both), holding $13,871,072 and
  $13,872,424 of $13,873,320 a day. Polymarket 14,550 seen: kept 5,491 by raw volume and 5,655 by dollars a day (all
  5,491 old rows still kept), holding $30,080,528 and $30,081,122 of $30,081,123. The biggest row the new cut leaves out
  holds $1 a day (Kalshi $0.90, Polymarket $0.68); the old cut left out $5 rows. e2e3's expectations hold:
  oldKept and newKept each add to 20,000, Polymarket's newKept is above its oldKept, dollarsNew is at least dollarsOld.
  What it means: the about 100,000 rows the cut leaves out held about $900 a day in all under the new order (about
  $2,840 under the old); the old mixed unit cost little in dollars, and the new order keeps 164 more Polymarket questions.
- db-explain `board`: `Limit (rows=20000) -> Index Scan using bets_volume_dollars on bets (rows=119699) Filter: seen_at >
  now() - 12h`, no Sort. As e2e3 expected.
- Coin day basis (`/api/quotes?board=crypto`, 208 rows): every Yahoo-priced coin (28) reads `rolling-24h`, so none was
  more than 2% from Coinbase's last at this read (0 of 28). Coinbase 82, OKX 37, KuCoin 27, Gate 15, Bitstamp 1: all
  `rolling-24h`. Kraken 18: all `utc-day`, as expected less than a day after the deploy (no sample a day back yet).
  BTC 50,323.69, +4.24% over 24 h; ETH 1,609.23, +3.01%.
- Best buys 12-22 (`best-grade&day=2026-12-22`): `state: "horizon close not stored"`, horizonDay 2026-12-30, SPY stored
  through 2026-12-24 (728.70), 10 top names with closeOnDay filled (AMZN 272.83 ... CTAS 224.30), pool 269. As e2e3
  expected; the first grade is due on the 12-31 13:03Z run.
- Feeds (`/api/feeds`): 182 warmed feeds, 170 on time, 2 late, 10 paused. The two late ones are both on the Macro tab:
  `macro-extra:releases` (last read 2026-12-23 08:08Z, "live 0.0% of the day" in the health page's day line) and
  `market-wide:bis-cbpol` (last read 12-22 22:33Z; the health source watch says stats.bis.org "has not answered for 40
  hours"). The first is a formula break, fixed below (fix 1). The second is the host not answering; nothing to fix here.
- Feed monitors: `agree:dgs10` reads "Treasury's newest date 2026-12-24, FRED's 2026-12-22; compared when they meet":
  the Treasury-against-FRED 10-year check compared nothing (fix 2).
- Every buy record's grade path (`/api/jobs?mode=sig4-best-first-grade`, 12:30:13Z): SPY and the quotes stored through
  2026-12-24; Best buys 12-22, 12-23, 12-24 wait for 12-30, 12-31 and 2027-01-04 ("horizon close not stored"); the
  Opportunities sessions 12-21 to 12-24 wait for 2027-01-21 to 01-26; Undervalued (formed 12-18) for 2027-03-23; the
  model portfolio's November row waits for the month-end step (2027-01-01 to 01-04 13:30Z); Picks: no list written yet.
  Each horizon day was recounted by hand in NYSE sessions (12-26 is a Saturday, 12-25 and 2027-01-01 holidays, 01-18
  Martin Luther King Day): all six agree. Nothing to fix on the G2 paths before the first grade.
- e2e4's checks (opps-count, ttm-corpus, squeeze-sessions) and its Kalshi `hourByPath` check: not readable, e2e4 is not
  deployed. The opps-count read for 2026-12-24 has a deadline, but a later one than e2e4's audit gives: e2e4 wrote
  "before the 2026-12-26 session's screener rows (about 21:00Z 12-26)", and 2026-12-26 is a Saturday. The next session
  is Monday 2026-12-28, so the 12-24 rows should be replaced after its close (about 21:00Z 12-28), if the nightly build
  writes only sessions (not checked here). Read it as soon as e2e4 is deployed all the same.

## Pipelines traced, and where values broke

1. **Pipeline 10, macro and rates** (first e2e trace). Hosts: home.treasury.gov (par curve CSV), FRED (macro readings),
   the New York Fed (EFFR, SOFR/BGCR/TGCR, reverse repo, SOMA), Fiscal Data (TGA, debt, monthly statement, auctions),
   TreasuryDirect, the CFTC (TFF), five central banks, BEA's release schedule (apps.bea.gov), BIS. Stores: feed:macro-*,
   macro-extra:*, rates-extra:*, market-wide:*, macro-readings. Re-derived from their definitions: curve spreads (10y less
   2y and 3m; a month = 21 published days back; a year = the last row on or before 365 days back, within 372), inverted
   days in the past year, TFF leveraged net and its 3-year place, the yield change in basis points (yield-change.ts),
   TGA in billions (millions / 1000), debt (/1e9), the monthly statement's deficit (outlays less receipts), SOMA four
   weeks and a year back (within 4 days), reverse repo by operation date, the week-ago Treasury yields, TSA a year back
   by 364 days. All hold. Two breaks:
   - BEA release times blank after each month's PCE release (fix 1): the two months asked about are "two months back,
     then last month". Last month's release comes out late in this month (2026-12-23 for November), and from then until
     the month ends both are past: no PCE line, and GDP is not asked either (the early return meant for a schedule not
     read). The kept line was dropped once past, so the Macro tab showed no BEA release time from 12-23 13:30Z, and the
     section stayed "late" (re-asked every 30 minutes: the feeds lane's apps.bea.gov lease shows the lane asking since
     12-23 08:08Z).
   - The Treasury-against-FRED 10-year agreement monitor compared only when both newest dates were the same day (fix 2).
     FRED's DGS10 is a day or two behind, so this happened only when the Treasury copy itself was stale.
   Not fixed (listed below): DTWEXBGS's 4-day lag in the scored macro states (published weekly, up to 7 days late).
2. **Squeeze watch's volume part, rvol2Within5** (brief item 3, traced; no code change). Like above20 and up5 it counts
   by position: "any of the last 5 bars at 2x the 50 bars before". The new finding is where the gaps come from: the stock
   bar parser (breakout-rules.ts parseYahooBars) drops a whole bar whose volume Yahoo left empty, even with a good close.
   So a stock session is missing from the board's chart exactly on the days Yahoo has no volume for it, which is most
   likely for the thin, cheap stocks the squeeze watch reads. Across such a gap, "within 5" reaches 6 sessions back and
   the 50-session average spans 51 sessions. The Under $10 list cannot be recounted by session at all: its digest keeps
   only the precomputed `flags.rvol2`, with no volumes. A by-session version needs e2e4's files (squeeze.ts,
   explosive-board.ts, squeeze.server.ts, e2e4/squeeze-sessions.ts), so it waits for e2e4's merge (next round, below,
   with the expected answer written there).
3. **Prices, the coin day basis** (brief item 2): one read so far (above); the Kraken samples need a day.

## Fixes with before and after

| # | Gap | Fix | Before (main) | After |
|---|-----|-----|---------------|-------|
| 1 | G4 | BEA release times (outside/release-times.ts pceCandidates): from the 20th of a month the months asked are last month and this month (before the 20th, two months back and last month, as before). Still two questions at most when the schedule is not read. | 2026-12-25 with BEA's dates: `[]` (no PCE line, GDP not asked); live: macro-extra:releases 2 days late, live 0.0% of the day | `December 2026, 2027-01-29T13:30Z` and `fourth quarter 2026, advance estimate, 2027-01-28T13:30Z` |
| 2 | G4 | The Treasury-against-FRED 10-year check compares on FRED's own date (feed-monitors.ts agreeOnFredDate; macro-markets.ts curveSpreads keeps each day's 10-year on its history point; feed-monitors.server.ts passes FRED's T10Y2Y). Copies read before the change fall back to the Treasury's 2s10s against FRED's T10Y2Y on that date. | Treasury newest 12-24, FRED 12-22: nothing compared, "compared when they meet" (green) | 12-22 against 12-22: green when within 0.015 points, amber at 5.02% vs 5.22%; the 2s10s fallback amber at 0.9 vs 1.2 |

The before figures come from main's copies of the changed files run on the same inputs:
`main: []` against `e2e5: [["December 2026","2027-01-29T13:30:00.000Z"],["fourth quarter 2026, advance estimate","2027-01-28T13:30:00.000Z"]]`.
On main, src/lib/e2e5/e2e5.test.ts fails 2 of its 3 tests (pceCandidates gives October and November on 12-25; the curve's
history point has no 10-year).

## Weaknesses not fixed, and why

- rvol2Within5 (and above20, up5) read across a session Yahoo left without volume: registered inputs of squeeze v1, v2
  and v3; the by-session record is e2e4's, whose files are not merged. Next round, after e2e4.
- The bar parser dropping a bar with an empty volume and a good close: it feeds registered records (squeeze, explosive,
  breakout). Keeping the bar would change their inputs; it needs a registered version.
- The scored macro states read the broad dollar (DTWEXBGS) with a 4-day lag (macro.ts MACRO_SERIES), but the Fed
  publishes it weekly, so a Monday's value comes out 7 days later: up to 3 days of look-ahead in that series' history test.
  Registered test; all 195 macro pairings kept none, so no false keep can come of it. A new version would need a
  registration; low value.
- SEC twelve months past the fiscal year end (brief item 4): needs e2e4's ttm-corpus count, which needs e2e4 deployed.
- e2e4's opps-count (sig9's 461 against 465, brief item 1): needs e2e4 deployed; the read has a deadline (below).
- Kraken coins across instances: all 18 still "since 00:00 UTC" at 12:00Z, less than a day after the deploy.
- stats.bis.org not answering for 40 hours: the host's failure, shown as late; not worked around.
- Weekly claims on the Macro card stop at the week of 12-12 while the Labor Department's host is paused after a refusal
  (the 12-19 week came out 12-24); the rule is not to switch host on a refusal, so FRED's copy is not used then.
- /api/feeds text for an owner-paused feed ("paused after a refusal 2 hours ago; asked again a day after it" for
  feed:eia-weekly, last read 12-18): the refusal time is re-stamped each day by the gate and the words contradict the
  reason line beside them. Wording on the status page, no figure a decision reads; low value.

## Registrations

None this round (no e2e5-a): neither fix touches a registered record's inputs.

## Read-only checks for the integrator (inside the window, cron secret)

- After this branch deploys, `/api/feeds?state=late`: `macro-extra:releases` should be gone within a collector run
  (the section reads when due). Then the Macro tab's release line names December 2026's personal income (BEA's date, if
  its file lists 2027 dates) and GDP's fourth-quarter advance estimate. If BEA's file holds no 2027 date yet, the line
  stays empty and the section stays late: then the file, not the formula, is the cause.
- `/api/health?detail=1` (feeds monitors): after the next Treasury curve read (every 6 hours) and the next monitor run,
  `agree:dgs10` should read "10-year yield on <FRED's date> (FRED's newest date): Treasury and FRED agree (x%)"; before
  that read, the 2s10s words "10-year less 2-year on <date> ... agree". An amber line is a real disagreement.
- e2e4's checks once e2e4 deploys, unchanged (research/e2e4/audit.md): `opps-count&day=2026-12-24` before the next
  session's screener rows (Monday 2026-12-28 after about 21:00Z; 12-26 is a Saturday), then ttm-corpus and
  squeeze-sessions.
- `/api/quotes?board=crypto` after 2026-12-26 09:00Z: Kraken rows should read `dayBasis: "rolling-24h"` once kv
  coin-day-samples:v1 holds a sample within 45 minutes of a day back; any still `utc-day` then names a gap in the
  samples across instances.

## Owner questions

None new. Open from earlier rounds (not acted on): the options partial-day amendment; the bets cut's amendment for
records judged before 2027-01-31.

## Not verified

- Whether BEA's schedule file already lists 2027 dates (the fix finds the date only if it does). No request was made.
- The Macro page itself was not seen; the release line's wording is unchanged, only which months are asked.
- The monitor's new words live: they need the deploy, a Treasury read and a monitor run.
- Kraken samples across instances; Yahoo against Coinbase more than 2% apart over a day (one read: 0 of 28).

## Ranked next-round list

1. After e2e4 deploys: opps-count for 12-24 before about 21:00Z 12-28, the next session's close (closes sig9's 461
   against 465), then ttm-corpus and squeeze-sessions.
2. Squeeze by session, third part: rvol2Within5 counted by NYSE session on the board chart (the digest has no volumes),
   as a registered descriptive version beside e2e4's s1 record. Expected answer first: rvol2 differs from the position
   count on under 1% of the board's rows, and where it differs the position count says true (a spike 6 sessions back);
   the watch call changes on under 0.3%. With the squeeze-sessions counts, measure how many board rows have a session
   missing in their last 55, to size the bar parser's empty-volume drops.
3. SEC twelve months past the fiscal year end, if ttm-corpus shows a material count (registration first).
4. Re-read the coin basis after a day: Kraken rows on rolling-24h, Yahoo coins over 2% apart across several reads.
5. Best buys first grade (12-31 13:03Z) through e2e3's best-grade route and sig9's paths check.
6. Trace the next pipeline not yet traced: 12 (commodities) or 20 (dividends).

## Skipped as low value

- The owner-pause wording on /api/feeds (status page words, no figure behind a decision).
- A new version of the macro states for the dollar's lag (no state was kept; nothing shown changes).

## Changelog lines

- fix: The Macro tab names the next personal income and GDP release times again after each month's release; for the last days of every month it showed none.
- fix: The site's check that the Treasury's 10-year yield matches FRED's copy now compares them on FRED's newest day; before, it compared only on the rare days both had the same newest date.
