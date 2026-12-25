# e2e6: data and formulas end to end, round 6 of 40 (2026-12-25)

Focus (briefs/focus-1225.md): G4 (data and formulas correct end to end) and G2 (buy records graded right) first, then
G1. Started from research/e2e5/audit.md's ranked list (e2e5 not yet merged; read from its branch) and the brief's five
items.

How it was checked:
- Live reads, read only, inside the 14:30Z window through cron-secret routes (deployed build holds e2e4): e2e4's
  `ttm-corpus` over every kept SEC copy (14:30:11Z to 14:30:35Z, five pages), `opps-count&day=2026-12-24` (14:30:35Z),
  `squeeze-sessions` (14:30:35Z), audit1 `symbols` for 20 of the 82 outside-the-record BUYs (14:32:03Z),
  `/api/quotes?board=crypto` and `/api/feeds` (14:32:27Z), e2e3's `best-grade&day=2026-12-24` and
  `/api/health?detail=1` (14:32:57Z).
- Code read hop by hop: the Opportunities and Best buys writers (screener_rows -> readOppInputs -> filters -> the record
  row), the squeeze volume part (board chart -> squeezeChart -> view -> s1 record), and pipeline 12, commodities
  (Yahoo front months, listed months, ten-year closes; CFTC; EIA gas storage; spreads, curves, seasons; the weak4 gas
  forecast's RBOB input), first traced by any e2e round.
- Pure functions and hand-made rows (pglite for the record writers); before figures from main's own functions on the
  same inputs (research/e2e6/failing-first.log). No outside host was asked from this machine; every test ran with
  scripts/no-real-fetch.mjs. Nothing was re-scored; no verdict, pass bar or scored entry changed.

## Live readouts (14:30Z, 2026-12-25)

- **Opportunities 12-24** (`opps-count`, same as the 13:31Z read): 633 BUY rows read for 12-24 or later, 0 of another
  session, 82 read outside the registered data, 10 share classes left out, 541 kept; the stored record holds 461 and
  names 5 share classes left out (today's rows give 10). The Best buys card of 12-24 was written 2026-12-25 02:02:29Z
  (e2e3 best-grade: pool 334, ten names, horizon 2027-01-04, "horizon close not stored", as expected).
- **Why 82 outside the record** (brief item 1). OUTSIDE_RECORD_NOTE marks a reading whose stored pack holds Marketstack's
  closes or reaches back more than 401 days (screener-scan.ts outsideRecord). Of 20 of the 82 read through audit1
  `symbols`: 10 have Marketstack rows (AACI, ALF, BDCI, BEAG, CHEC, DBCA listed near $10, and ACRFF, ADRZY, AGMJF, AMBZ
  over the counter), 10 have none (APNHY, ARLUF, ASCC, BDIMF, BLSFY, CHCJY, CICOF, CTPCY, CYFL over the counter, COPL
  listed): young listings filled from Marketstack, and thin foreign listings read on two years of closes because they
  trade on fewer sessions. None is in closes_daily. So 82 is not a filter defect: it is 13% of a BUY list that now
  includes the thin over-the-counter names, against e2e4's guess of 11 to 16 made from a 477-row count taken earlier in
  the night. e2e4's expectation was arithmetic on a count that had moved, which is exactly what fix 1 prevents.
- **Why 461 against 541**: the record was written at 02:02Z, eight hours after the half-day close, once half of each
  part of the Screener was read (the registered session-read rule). Rows read on later laps of the same session add
  BUYs (and share classes: 5 at the write, 10 now). The store kept nothing to prove it; fix 1 keeps it from the next
  session on, with its expected answer registered first.
- **SEC twelve months** (`ttm-corpus`, all 5,442 kept copies): 3,884 four-quarter copies, 191 of them the newest fiscal
  year; 8 gain a figure under e2e4's rule (0.21%), 3 revenue (0.08%), by field revenue 3, free cash flow 3, operating
  cash flow 2, net income 1, earnings a share 1. e2e4's expected 0.2% to 3% (revenue under 1%) holds at its low end.
  4.2% of the same-year copies gained, so the 3,693 copies that are not the fiscal year are the larger pool: fix 5 counts
  how many of them lack a figure.
- **Squeeze sessions** (`squeeze-sessions`, view of 12-24 built 14:08Z): 329 rows, 186 with session parts; scored 313.
  Under $10 (171 rows): both parts agree on 171, 0 differ, 0 not read: e2e4's expected answer (2) "under 2% if the
  digest holds every session" holds, and its "not verified" line is answered (the digest's answer holds the sessions).
  Board (142 rows): all 142 not read by session. Not a defect of the parts: the board's chart reads for 12-24 were made
  before e2e4's deploy, and a rebuild from the store keeps each stored read's parts (explosive-board.ts barRead computes
  them at read time). The first board rows with session parts (and with fix 4's) come from the 2026-12-28 session's
  chart reads.
- **Coin day basis** (`quotes?board=crypto`, 208 rows): 190 `rolling-24h`, Kraken's 18 still `utc-day` (14:32Z; the
  read is due after 2026-12-26 09:00Z, brief item 4: not readable yet).
- **Feeds**: 172 ok, 2 late (`macro-extra:releases`, fixed by e2e5, not yet deployed; `market-wide:bis-cbpol`, the host),
  9 paused. Commodities: every feed on time except EIA's petroleum and days of supply (owner pause).
- **Kalshi requests by path** (`/api/health?detail=1`, e2e4's check): the current hour holds list shapes (events,
  markets by ticker, by series) and no `/markets/*/orderbook` shape. Whether a bets lane ran in that hour is not in the
  answer; read again right after a bets lane run.

## Pipelines traced, and where values broke

1. **Opportunities and Best buys writes** (G2). The writers' filters are right (the 633 = 0 + 82 + 10 + 541 arithmetic
   holds on today's rows). What breaks is what the record keeps: no count of what it was made from, so every later
   check compares against moved rows (fix 1, fix 2).
2. **Squeeze volume part** (G4, G1). rvol2Within5 counts by position, so across a session the bar parser dropped (Yahoo
   left its volume empty) "within 5 sessions" reaches 6 and the 50-session average spans 51 (fix 4, a descriptive third
   part of e2e4's record; the registered parts are unchanged).
3. **Commodities, pipeline 12** (first e2e trace). Re-derived from their definitions: the 3-2-1 crack ((2 x RBOB x 42 +
   heating oil x 42 - 3 x WTI) / 3), the board crush (meal x 0.022 + oil x 0.11 - beans / 100), gold/silver, soy/corn,
   their 52-week range (365 days, at least 300 days spanned) and year-ago (358 to 372 days); the curve's front-to-next and
   roll yield ((front / later - 1) x 12 / months apart); seasonality (month-end to month-end, the running month left
   out); the CFTC managed-money net, share of open interest and 3-year place (below / (weeks - 1)); EIA's weekly 5-year
   average (the same week in each of the five years before, within 4 days); the year-to-date base (last close of the
   year before, within 7 days). Three breaks:
   - A contract roll is joined only while it is the newest bar (commodities3). From the next session, week, month,
     year, year-to-date and 52-week figures read across the old contract's close again (corn's 12-14 roll inside its
     month figure until 2027-01-13), and the weak4 gas forecast's RBOB one-week change carries the roll's gap for 7 days
     after each monthly roll (fix 6, registered amendment).
   - EIA gas storage's year-ago figure took "the first row dated last year": in a report's first week of January the
     week before is dated last year, so the Explosive board's natural gas line would read the week's change as the
     year's (fix 7). Due on the report for the week ending 2027-01-01.
   - The CFTC "on the week" change was taken against the previous report however far back it was (fix 8).
   Not fixed (below): spreads read raw closes (no bad-print filter), the Futures tab's own roll joins, weekly petroleum
   week change without a 7-day check (paused feed).

## Fixes with before and after

| # | Gap | Fix | Before (main) | After |
|---|-----|-----|---------------|-------|
| 1 | G2 | The Opportunities record keeps detail.writeCounts at its write: BUYs read, of a later session, outside the record (by cause from each pack: Marketstack, more than 400 days, neither now), share classes left out, kept, and the four coverage counts the session-read rule was judged on (e2e6/write-counts.ts; screener-opps.server.ts sessionCoverage, writeCountsOf, writeOpps). Registered first: 2026-12-25-e2e6-record-write-counts. | Record detail keys: day, rows, columns, oneClass, valueAsOf, registerId, laggardAsOf (461 against 541 cannot be told apart afterwards) | The same plus writeCounts; hand-made session: 10 read, 0 later, 3 outside (1 Marketstack, 1 long span, 1 neither now), 0 classes, 7 kept, coverage 6 of 6 and 9 of 9; the counts add up |
| 2 | G2 | The Best buys card keeps the same counts, with not-tradable and pool (screener-best.server.ts writeBest), same entry | No counts | 10 read, 3 outside kept as tier c, 10 ranked, pool 10 |
| 3 | G2 | Read-only check `family=e2e6&step=write-counts&day=`: the stored counts of both records beside the same counts from today's rows, with the outside BUYs by cause | Only e2e4's opps-count, without causes or Best buys | Both records, both moments |
| 4 | G4, G1 | Squeeze volume part by NYSE session, board rows (squeeze.ts rvol2BySession, sessionsMissed; explosive-board.ts sq.sr; squeeze.server.ts view rows sr; e2e4/squeeze-sessions.ts third part: rows [8..11], counts.rvol2, missing55, watchChangedBoth). Registered first: 2026-12-25-e2e6-squeeze-rvol2-by-session. | A 3x volume day 6 sessions back with the 5th session back missing: rvol2Within5 true | RVOL2_S null (not read), MISSED55 1; with every session held both agree (false: the spike is outside the 5) |
| 5 | G4 | Read-only check `family=e2e6&step=ttm-past-year`: four-quarter copies that are not the fiscal year and lack a figure (an upper bound for a year-plus-year-to-date rule), and copies with no twelve months | Not countable | Counts by field, up to 60 names, paged |
| 6 | G4, G1 | A futures roll found at the newest bar is kept (kv commod-roll-log:v1, written only in the database window) and laid on every later read of the same closes (e2e6/roll-log.ts, roll-log.server.ts; outside/commodities.ts priceRows; commodities.server.ts). Registered first: 2026-12-25-e2e6-futures-rolls-kept-joined (amends weak4's gas forecast input). | Corn, the day after its roll: week +4.8% (447 against December's close); RBOB after a 5-cent roll: the forecast's one-week change 6 cents | Corn's week +0.8% on March alone; RBOB 1 cent; price and day change untouched |
| 7 | G4 | EIA gas storage year-ago is the week EIA names (year_ago), else last year's row within 4 days of the date, never the week before (outside/commodity-supply.ts parseWngsr) | Week ending 2027-01-01: year ago 3,858 (the week before), so the board's "against a year earlier" is -24 Bcf | 3,925, -91 Bcf; November weeks unchanged |
| 8 | G4 | CFTC managed-money and producer "on the week" changes only against the report exactly 7 days before (outside/commodities.ts parseCommodityCot) | A missed week: 40 contracts called the week's change | null (not shown); the net itself unchanged |

On main, src/lib/e2e6/e2e6.test.ts fails (its new functions do not exist there); the before figures above come from
main's own functions on the test's inputs (research/e2e6/failing-first.log).

## Weaknesses not fixed, and why

- SEC twelve months past the fiscal year end (brief item 2): the full corpus gives 8 gains (0.21%) under e2e4's rule;
  a kept copy holds three-month quarters and fiscal years only, so a year-plus-year-to-date rule's reach is not
  readable from the store. Fix 5 counts the upper bound after the deploy; register only if it is over 1% of four-quarter
  copies (corpus first). No registration this round.
- Squeeze v1, v2, v3 still read the position counts (registered); fix 4 measures first.
- The bar parser drops a bar whose volume Yahoo left empty: audit24's item 4 this round (its files); fix 4's MISSED55
  gives it the board's count.
- Kraken coins' 24-hour basis (brief item 4): due after 2026-12-26 09:00Z.
- The Futures tab (tab-extras.server.ts) joins a roll only at the newest bar too; the same kept log could serve it.
  Not done: the tab has its own history reads and board prints; next round.
- Spreads (crack, crush, ratios) read Yahoo's raw closes without the shared bad-print filter (price-quality.ts
  cleanBars) the price rows use; a one-day spike would set a 52-week low or high. No stored bars to measure it.
- Weekly petroleum leaf series (weeklyStat) take the week change from the previous row however far back; the feed is
  paused by the owner and the kept path (petroleum-kept.ts) already checks 7 days.
- SPAC-like listings (trust shares near $10) read as BUY on the Screener (6 of the 20 outside-record names sampled).
  They are outside the registered record (young listings filled from Marketstack), so no record is affected; the shown
  BUY is a model weakness for the next ratings round to count.
- Rolls before the deploy are not joined (the log starts empty); futures-roll.ts's statistical roll days (used for
  company betas) are not exact enough to back-fill joins.

## Registrations (e2e6-a, alone, before the code)

- `2026-12-25-e2e6-record-write-counts` (amends the Opportunities and Best buys forward records; descriptive fields).
  Expected first: the counts add up exactly; otherSession 0 at the write; on at least half of the first 5 sessions the
  other listings are under 90% read at the write; outsideRecord 8% to 18% of the BUYs, Marketstack the larger cause on
  at least 4 of 5 sessions, "neither now" under 5%. Disclosed: the 20-name sample above was read after the entry and
  splits 10 and 10 by Marketstack rows (a row there is not proof the pack holds Marketstack's closes).
- `2026-12-25-e2e6-squeeze-rvol2-by-session` (amends e2e4's s1 record, descriptive). Expected first: RVOL2_S differs on
  under 1% of board rows where both are read (position count true where they differ); MISSED55 above 0 on 1% to 8% of
  board rows; watch calls changed by both session parts under 0.3%.
- `2026-12-25-e2e6-futures-rolls-kept-joined` (amends 2026-12-24-weak4-gas-rbob-forward's RBOB input). Expected first:
  an RBOB join kept by 2027-01-08; rbobWeek differs only on rows in the 7 days after a kept roll, by the gap (1 to 15
  cents a gallon for the January to February roll); the entry's own expected answer unchanged.

## Read-only checks for the integrator (inside the window, cron secret, after this branch is deployed)

- `/api/collect?only=audit1&family=e2e6&step=write-counts&day=2026-12-24`: `opportunities.stored.line` should read
  "written before e2e6: no counts kept at the write", `opportunities.now.buysRead` about 633 with `outsideBy` set
  (marketstack + longSpan + notNow = outsideRecord, about 82), `best.stored.line` the same "written before e2e6".
  After the 2026-12-28 session's records are written (about 05:00Z 12-29 at the earliest): `day=2026-12-28` should show
  `stored.writeCounts` with `addsUp: true` for both, `otherSession: 0`, and `coverage` (compare restRead/rest with the
  expected answer); the collector note reads "opportunities record written (N BUYs)" with N = writeCounts.kept.
- `/api/collect?only=audit1&family=e2e6&step=ttm-past-year` (then `&offset=800` while `next` is set; 5,442 copies, so 7
  pages at the default 800, or `&limit=2000` for 3): `lines[0]` gives the not-the-fiscal-year copies that lack a figure.
  Over 1% of four-quarter copies (about 39 of 3,884): register a year-plus-year-to-date amendment next round.
- `/api/collect?only=audit1&family=e2e4&step=squeeze-sessions` after the 12-28 board's chart reads (12-28 evening):
  `counts.rvol2` and `counts.missing55` appear; `rowsWithSessionParts` near `rows`. The first `squeeze-sessions-day` row
  after the deploy: the collector note adds "rvol2 on N" and "M of K board rows miss a session in their last 55".
- Commodities: after the next roll found at the newest bar (RB=F and CL=F roll at the end of December), kv
  `commod-roll-log:v1` holds the join (no route reads it; `/api/collect?only=audit1&family=symbols` does not either).
  The Commodities tab's row for that market keeps `rollsJoined` from the next session on. A dry way to see it: the
  kept `feed:commod-prices` row (any kv reader) shows `rollsJoined` on that market's row.
- e2e4's opps-count for 12-24 again before the 12-28 rows replace it (about 21:00Z 12-28), and the Kraken basis after
  2026-12-26 09:00Z (`/api/quotes?board=crypto`: all 18 `rolling-24h`).

## Owner questions

None new. Open from earlier rounds (not acted on): the options partial-day amendment; the bets cut's amendment for
records judged before 2027-01-31.

## Not verified

- Every new field live: they need the deploy and the next session's writes (12-28).
- Whether a roll is found at the newest bar on the end-of-December rolls (it needs Yahoo's prints within the session
  and the step to differ from the board's day change by more than half a point; commodities3's rule).
- Whether the commodities kv write happens on the collector's read (feed:commod-prices is a warmed feed read by the
  collector inside the window; a read outside the window keeps nothing).
- The year-ago gas fix live: due on the report for the week ending 2027-01-01 (released about 2027-01-07).
- The board's squeeze session parts live: first chart reads 12-28.
- No page was seen.

## Ranked next-round list

1. Read write-counts for 12-28 against the registered expected answer (G2), then the first Best buys grade (12-31
   13:03Z) through e2e3's best-grade route.
2. ttm-past-year's upper bound; register a year-plus-year-to-date amendment only if over 1% (G4).
3. The squeeze s1 record's first board rows with all three parts (12-28 on); MISSED55 sizes audit24's parser finding.
4. The Futures tab's roll joins from the same kept log (G4), and the spreads through the shared bad-print filter.
5. Kraken's 24-hour basis after 12-26 09:00Z; Yahoo coins against Coinbase over several reads.
6. Trace the next untraced pipeline: 20 (dividends).
7. Count SPAC-like BUYs on the Screener (trust shares near $10) for the ratings track.

## Skipped as low value

- A page line for the record write counts: the counts are for checks; no shown figure changes.
- The petroleum leaf week-change check: the feed is paused and the kept path already checks.

## Checks run

- Related tests (scripts/related-tests.mjs: 523 files, 524 with this round's suite), in batches of 20, before the
  rebase: normally 3,791 passing and 1 failing (sig4's wiring test greps the two record writers' JSON literals: the
  writers now keep those literals and add the counts beside them; the batch then 90 and 0); under the clock-ahead import
  3,814 and 1 (src/lib/ux1.test.ts "ten years of daily closes replay in well under a second", 4,097 ms under load; 18 and
  0 alone, a timing-only failure, not this round's).
- After the rebase onto main (sig10 and models4's track patches: explosive-board.ts, desk.tsx, changelog.ts): the 234
  files that test explosive-board.ts, every scripts/*.test.mjs, the ledger, list and figures tests and this round's, in
  both modes: 1,246 passing and 0 failing in each.
- narrow-tsc on the 16 changed TypeScript files: exit 0. Failing first: research/e2e6/failing-first.log. Secret scan:
  0 findings. The personal-information grep: 0 hits.

## Changelog lines

- fix: The Commodities tab's week, month, year and 52-week figures no longer count a futures contract roll as a price move once the roll has been seen, and the gas forecast's wholesale input compares one contract.
- fix: Natural gas storage's year-ago figure in a report's first week of January is the same week a year back, not the week before.
- fix: The hedge-fund positioning change "on the week" is shown only when the report before is exactly a week earlier.
- data: The Opportunities and Best buys records now keep, from the next session, how many BUY rows they were made from, how much of the session had been read, and why each name left out was left out.
- data: The short squeeze watch now also records, each session, the 2x-volume reading counted by trading session and how many sessions each stock's chart is missing.
