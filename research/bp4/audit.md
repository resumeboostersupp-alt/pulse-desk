# bp4: beat the price, round 4 of 30 (2026-12-26)

Owner decisions 2026-12-26 ("Yes to everything", bp1's questions) items 3 and 4: a settlement-day Weather write (the
observed high so far) is allowed, and Kalshi's 15-minute Bitcoin quote is stored on each window. This round turns both
into registered forward records and finds why Climate's own chance went silent. One new request only (item 2: one
Kalshi request per btc15 write, at most one per 15-minute window, as the brief allows); no new host, no migration, no
schedule, no workflow, no price read into any chance. Not advice: no orders, no sizing.

## Live readout (read-only routes, cron secret, inside the windows; the clock checked before every call)

`/api/jobs?mode=bp-scoreboard` at 18:00:15Z (bp2's route): first crowd row per contract, graded, t by due day.

| Group | Rows | Due days | Ours | Price | Gap (95% CI) | t | REL ours / price | RES ours / price |
|---|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | 0.2089 | +0.0085 [+0.0020, +0.0150] | 2.58 | 0.0028 / 0.0030 | 0.0299 / 0.0383 |
| Weather | 1,057 | 27 | 0.1223 | 0.0992 | +0.0232 [+0.0137, +0.0326] | 4.80 | 0.0020 / 0.0006 | 0.0170 / 0.0383 |
| Climate | 30 | 2 | 0.1189 | 0.0640 | +0.0548 [+0.0267, +0.0830] | 3.82 | 0.0191 / 0.0418 | 0.0595 / 0.1378 |

Unchanged since bp3's 15:30Z read (no new grades). Waiting for a grade: Props 893, Weather 90, Economy 17.
`mode=bp3-check` (18:00:16Z): props-book-v1 and v2 have spoken on 2 Props rows written 12-26 after the deploy (1 book
source, 1 game source); props-count-v1 0 rows yet. `mode=bp2-check` (18:00:17Z): props-role-v1 stamped on 6 rows of 12-26,
spoke on 6, changed 3, look-ahead 0. The main writes of both are the 12-27 00:08Z ledger.

Backup pages, key order, 5 rows each, 17:31:22-17:31:23Z (no btc15 outcome read): `bet_snaps` holds KXBTC15M snaps
(ids like `KXBTC15M-26DEC250645-45`) about one every three hours on 12-25 (11:39, 14:38, 17:09, 20:08, 22:39Z: the list
pass is partial); `bet_ticks` holds none; `bet_results` holds none. So the registered 12-13 comparison
(2026-12-13-m5-btc15-vs-exchange-forward) cannot pair a quote within 120 s of a btc15 row and has no exchange outcome.

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (earliest reads 2027-01-12
and 01-20, the main ones 02-15 to 03-01) and none was read early. This round adds one challenger that is expected to
beat our same-day Weather chance when judged on 2027-03-01 (wx-sday-v1; expected answer PASSES, because our current
same-day chance ignores the thermometer), and one comparison against the exchange (expected: the exchange better).

## Upgrades

### 1. Weather on the settlement day: a chance that knows the high observed so far (registered, written forward)

What the owner can now trust: from the first afternoon after deploy, every high station's ranges get, at 13:00, 14:00,
15:00 and 16:00 local standard time, a price-free chance that uses the airport's highest reading so far, written beside
the card's own same-day chance and the price, so on 2027-03-01 a registered record says whether it beats our chance.

- Before: 0 settlement-day rows ever. The crowd writer skips a day already under way (`forecast.day <= city.today`),
  so s4 (2026-12-08-s4-weather-observed-in-reference) and sig-13 (2026-12-08-sig-13-weather-intraday-observed), both
  registered 18 days ago, never had a row.
- After: a collector step `weather settlement day` (bets lane, store only: the Weather board answer the crowd step
  refreshes every run and the warm feeds step's METAR read) writes `estimates` kind `wx-sday`, one row per range and
  write hour (subject ticker, slot `<climate date>T<HH>`), or one `silent:<station>` row saying why. Rule frozen in
  src/lib/bp4/params.ts and settlement-day.ts: P(final high in range) = P(max(observed high, R) in range),
  R ~ Normal(ensemble + shift, spread), held to [0.01, 0.99]; beside it oursRef (the card's own chance, the same Normal
  without the observation), the board's `ours`, the price, the METAR read time, reports and the centre/spread.
  About 150 rows a day. A record by design (call-scorecard.ts RECORD_ONLY_KINDS; health cadence 30 h).
- Evidence (tests, src/lib/bp4/bp4.test.ts): chances over a partition add to 1; a range wholly above the observed high
  equals the card's chance exactly; a passed range gets nothing; the price never moves the chance; every silence rule of
  the entry fires with its words; a second run in the same hour adds nothing; outside the hours nothing is written.
- Differences from the 12-08 entries (disclosed in the registration, neither amended): s4's reference is "as stored in
  bet_refs", here the card's corrected centre; sig-13's rest-of-day centre is the NWS hourly maximum, which no stored
  read holds, here the card's centre.

### 2. Bitcoin 15 minutes: Kalshi's own price stored on each row (registered, written forward)

What the owner can now trust: the Bitcoin chance can finally be scored against the exchange's price for the same
window; until 500 pairs are read it stays worded "untested against the exchange price".

- Before: the btc15 row stored no exchange quote; the 12-13 entry's stored-list path holds about one snap in three hours
  and no result (live read above): 0 possible pairs.
- After: the btc step makes ONE Kalshi request per write (`/markets?series_ticker=KXBTC15M&min_close_ts=<now-2h>
  &max_close_ts=<window end+60s>&limit=20`, the site-wide Kalshi queue and refusal cooling-off, 6 s timeout) and stores
  `kx` {ticker, close, bid, ask, last, strike, up, at} for the window's open market and `kxPast` (the exchange's own
  yes/no results of earlier windows), or `kxWhy`. A failure never stops the row, and the step's note never carries
  kxWhy's words (a "failed" note would fail the step). Because the exchanges' hosts belong to the bets lane alone,
  `btc` moves from the grade lane to the bets lane (jobs/lanes.ts); the model and its rules are unchanged, so the 12-12
  and 12-13 entries keep running. Side effect: the grade lane (full at 264 of 264 s) loses one collecting step.
- Evidence: tests on the path, the parser (dollar strings and whole cents, a 0 bid or a 1 ask as no side, the closed and
  missing-window cases), exactly one request through the caller's reader, and the wiring.

### 3. Climate's own chance, silent since 11-29: found, and the rows now say why

What the owner can now trust: Climate's "silence" is the design, not a dead writer, and every Climate row says so.

- Cause (git history): commit dcb22ae9 (2026-11-30 15:40 ET) made the crowd writer skip every Climate card, because
  Climate's only numeric own chance was the ensemble chance on the temperature cards, and those same contracts are
  written as Weather rows with our corrected chance. The 30 Climate rows of 11-30 and 12-01 were written before that
  deploy. Commit 565eb05e (weak3, 12-24) logged Climate again for the monthly rain and global-temperature cards only;
  their `ours` is null by design (rain's own chances are the registered rain-month challengers oursRain / oursRain2,
  judged before they are shown; global temperature has no own chance, and is models9's to change).
- Fix forward: each Climate crowd row with no own chance carries `oursWhy` (bp4/check.server.ts climateOursWhy).
  No chance changed. Restoring a Climate "own chance" would mean showing an unjudged rain challenger or duplicating
  Weather rows; neither is done.

### 4. One read-only route for this round: `GET /api/jobs?mode=bp4-check`

Counts only (tested: no hit, outcome, grade, pAbove or result value selected): wx-sday rows by date and hour and the
silent reasons; btc15 rows by day: asked, quoted, up questions, quotes within 120 s of the row, results carried, and why
a quote is missing; Climate rows by write day with ours, oursRain, oursRain2 and oursWhy.

## Registrations (bp4-a, alone in its commit with their test-ledger rows, before any code)

- **2026-12-26-bp4-weather-settlement-day-forward** (wx-sday-v1). Primary: the 13:00 write against the card's own
  same-day chance, per station-day sum of binary log-loss differences, t by climate date, both halves, s4's placebo,
  >= 200 units on >= 30 dates, whole-register BH; judged once on 2027-03-01. EXPECTED: PASSES, mean d +0.05 to +0.50
  nats per station-day, t above 4, 250-380 station-days. Against the price (sig-13's question, reported only): THE PRICE
  BETTER, -0.40 to -0.03 nats, the price's lead larger at 15:00-16:00.
- **2026-12-26-bp4-btc15-exchange-quote-forward**. The 12-13 comparison on the quote stored on the row, outcome the
  exchange's own result; read at 500 pairs. EXPECTED: THE EXCHANGE BETTER, model's Brier gain -0.030 to -0.003, t <= -2,
  500 pairs 10-20 days after deploy; exchange result and site outcome disagree on 1-5% of pairs.

## Check routes (inside a window, cron secret)

- `/api/jobs?mode=bp4-check`, after the first afternoon (from about 18:07Z, Eastern stations' 13:00): `sday` rows for
  today's climate date with hour 13 (Eastern: Boston, Miami, Washington), then 13-14 for Chicago and Austin, then LA
  from 21:07Z; about 5-7 rows per station-hour; `sdaySilent` small (expected reasons: "METAR read too old" only if the
  warm feeds step stalls). `btc`: asked = rows, quoted near rows, up = quoted, within120 = quoted, pastResults about
  4-8 a row; `btcWhy` mostly empty. `climate`: rows from the first daily write carry `why` on every row without ours.
- `/api/jobs?mode=bp3-check` and `mode=bp2-check` after 12-27 00:08Z (brief item 4; not read this round, see below).

## Break-it checks

Seven mutations, each applied alone and then undone; each makes src/lib/bp4/bp4.test.ts fail: the observed high
ignored; the "METAR read after the write" guard dropped; a second run in the same station-hour allowed to write; a
result on a window closing after the read carried as past; a closed market used as the quote; btc moved back to the
grade lane; the [0.01, 0.99] hold dropped. (Two of these first passed unnoticed; the tests were tightened until they
failed.)

## Owner questions

1. None new needed for this round. One to note: the btc step now runs in the bets lane. If the owner would rather the
   Bitcoin writer never wait on the exchanges' lane, the alternative is a quote kept by a bets-lane step and copied at
   the write, which cannot promise the 120-second pairing the registered comparison needs.

## Not verified

- Nothing here ran on the deployed server: no settlement-day row, no btc15 quote and no Climate why exists yet.
- Kalshi's answer to `min_close_ts`/`max_close_ts` with `series_ticker` and no status is assumed from its public API
  documentation; it could not be tried from this Mac (Kalshi refuses this machine). If it is refused, every row says
  why (`kxWhy`) and bp4-check shows it; the fix would be a second registered version.
- KXBTC15M's question text is assumed to name "up" (the 12-13 entry's own rule); bp4-check's `up` count will show it.
- The board's two-event cut (weather.functions.ts keeps the two soonest events per series) is assumed to include the
  settlement day in the afternoon; silent rows "today not on the board" would show otherwise.
- The btc row's made_at shifts by the quote request (up to about 14 s with the queue); secondsLeft is stored as before.
- Brief item 4 (reads after 12-27 00:08Z): not done; this run ends before then.

## Ranked next round (bp5)

1. Read bp4-check after the first afternoon and the 12-27 00:08Z write; bp3-check / bp2-check / props-trace on 12-27.
2. If KXBTC15M's request is refused or answers no window market: register btc15-kx-v2 with the fix, expected answer first.
3. Weather challengers silent (bp1 rank 5): wx-nws / wx-ens counts from the 12-27 ledger.
4. NOAA NBM station text (owner yes item 5): docs, terms and robots once, then a dry route (bp1 rank 6).
5. Economy's 17 own rows (bp1 rank 10): why most rows carry no source.

Deliberately skipped as low value: a same-day NYC low version (the low is set at the day's edges; not this entry's
question); restoring a Climate own chance (would show an unjudged challenger or duplicate Weather rows).

## Changelog lines

- model: On each high station's settlement day, the site now writes, at 1, 2, 3 and 4 pm local time, its own range chances that take the airport's highest reading so far into account, beside the card's chance and the price, so a registered record will say on March 1 whether knowing the thermometer makes our same-day Weather chance better.
- data: Every Bitcoin 15-minute estimate now stores Kalshi's own price for the same window and the exchange's results for earlier windows, so the estimate can finally be scored against the exchange's price once 500 windows are paired.
- fix: Climate rows that carry no chance of our own now say why (rain's chances are the registered rain-month challengers; the global temperature card is price only), so the group no longer looks like a writer that stopped on November 30.
