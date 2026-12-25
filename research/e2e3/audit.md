# e2e3: data and formulas end to end, round 3 of 40 (2026-12-25)

Focus (briefs/focus-1225.md): G4 (data and formulas correct end to end) and G2 (buy records graded right) first. The
owner's items F and G (yes 2026-12-25) were built first, then e2e2's ranked list.

How it was checked:
- Code read hop by hop; two read-only tracing passes (every coin day-change figure; pipeline 9, options).
- Pure functions, quoteWide against fake answers, and PGlite with every migration (the board's cut, its plan, the Best
  buys grader end to end).
- Live reads, read-only, inside the 06:00Z window through cron-secret routes: `/api/collect?only=db-explain` (06:00:46Z),
  `/api/collect?only=db-audit` (06:00:48Z), `/api/jobs?mode=sig4-best-first-grade` (06:00:53Z).
- No outside host was asked from this machine; every test ran with scripts/no-real-fetch.mjs. Nothing was re-scored and
  no verdict, pass bar or scored entry changed.

## Owner items

### F. The bets board's 20,000-row cut by dollars a day (owner yes)

- Live, before (06:00Z): the board's read is `Limit (rows=20000) -> Index Scan using bets_volume on bets
  (rows=120238) Filter: seen_at > now() - 12h`; db-audit: bets 124,095 live rows. So about 120,000 rows are seen in the
  last 12 hours and the board keeps 20,000: the cut leaves out about 100,000 rows, ranked by raw `volume_day`, which is
  Kalshi contracts against Polymarket dollars. The venue split is not readable through an existing route; the new dry
  route below prints it (before and after, per venue) and should be run before and after the deploy.
- The plain DESC order also put any NULL volume first (NULLS FIRST), so rows without a volume took places in the cut.
- Fix: `BOARD_SQL` and `MOVER_SQL` order by `DOLLARS_DAY_SQL`, the SQL twin of bets-board.ts `dollarsDay` (Kalshi contracts
  x price, 0.5 without a price in 0..1; Polymarket dollars; a missing, negative or non-finite volume is 0), on the new
  expression index `bets_volume_dollars` (migration 0354, additive, migration-safety comment with the row count).
  Today's movers read keeps the same cut.
- Registered first (e2e3-a): `2026-12-25-e2e3-board-cut-dollars`, an amendment to the stored list five recorders choose
  from (bet-outside view, media v3, bets5 verdict, outside1 ladder, outside2 corpus). Their rules and grades are unchanged.
- Before/after (test, src/lib/e2e3/board-cut.test.ts, fails on main): 20,000 Kalshi rows of 10,000 contracts at 1 cent
  ($100 a day each) and five Polymarket rows of $5,000 a day. Before: the cut kept 0 of the 5 Polymarket rows. After: all
  5, first. The SQL figure equals dollarsDay on 12 edge rows (null, negative, NaN and infinite volume; price null, NaN,
  above 1). The plan is an index walk on bets_volume_dollars with no Sort.

### G. One coin day-change basis: the last 24 hours (owner yes; integrator chose 24 h)

Every coin figure that names a day change was listed (about 45 places). Before, the boards measured Yahoo coins (Bitcoin,
Ether and the other original coins, plus 11 added ones) and the 18 Kraken coins since 00:00 UTC, the Coinbase and other
exchanges' coins over 24 hours, while Live, the socket ticks, the exchange table and the coin page's exchange block were
all 24 hours. Now:
- A Yahoo-priced coin's change is Coinbase's own 24-hour change of the same product (the day summary the board already
  reads, so no new request), when Coinbase's last is within 2% of Yahoo's price; the price stays Yahoo's. Otherwise the
  row keeps Yahoo's figure and says "since 00:00 UTC".
- A Kraken coin's change is measured from the board's own sample of its price 24 hours back (one per half hour, kept 26
  hours, memory plus kv "coin-day-samples:v1" merged only inside the window). Until a sample is within 45 minutes of a day
  back (the first day after the deploy) the row keeps Kraken's 00:00 UTC figure and says so.
- Every board row carries `dayBasis`; day-basis.ts reads it first; the words are "over the last 24 h".
- Words changed: the price pages' breadth tile ("Coins up / down, 24 h", hover from the rows' own bases), My desk's column
  ("Day change", hover: coins over the last 24 h; CSV `day_change`), the MCP market_board tool (coins: "last 24 h" with a
  per-row changeBasis), Today's lead sentence ("… in 24 h) among coins"). desk.tsx (tabs44's file): the Crypto column's
  hover, its CSV header (`change_24h`), the source line (Kraken and the other exchanges named), Today's Bitcoin tile name
  ("Bitcoin over 24 h") and the coin page header's basis when the chart's candle change is shown (then "since 00:00
  UTC"): ~/.config/pulse-desk/patches/e2e3-desk.patch (applies on tabs44-r2 and uiux9).
- Before/after (test, src/lib/e2e3/coin-day.test.ts): Yahoo BTC 95,000 with a 00:00 UTC close of 94,000 (+1.06%) and
  Coinbase 95,100 against 90,000 a day back: before +1.06% "since 00:00 UTC"; after +5.67%, "over the last 24 h". Kraken
  XMR 330 against its 320 open: +3.13% "since 00:00 UTC" until a sample of 300 a day back exists, then +10.0%, 24 h.
- Not changed: the collector's scored quotes (scoredBoardQuotes, registered records' inputs), the daily candles' change on
  a coin's chart (a daily figure), screen-all's Kraken stream cell (Kraken's own change_pct is a rolling 24 hours; the
  cell's word "Coinbase stream" is a small mislabel left for the tabs track).

## G2: the Best buys 5-session grade path (record -> grader -> stored grade -> page)

- Record: estimates kind screener4-best-day, written by the nightly every-stock build (writeBest). Live 06:00Z: sessions
  2026-12-22 (top 10, pool 269), 12-23 (top 10, pool 59), 12-24 (top 10, pool 334, basis "usual" on all 10); SPY stored
  through 12-24; nothing graded; card cells 0/0/0.
- Grader: /api/jobs?screener=grade at 13:03 UTC daily (screener-grade.yml, waits for the window) -> runScreenerGrade ->
  gradeBestRecords: horizon day sessionAfter(day, 5) (12-22 -> 12-30, 12-23 -> 12-31, 12-24 -> 2027-01-04); needs SPY's
  close of that day in closes_daily, 95% of the top labelled (or 3 sessions' wait), then writes kind screener4-best-5 once
  (on conflict nothing) and the card kv screener4-best-card. So the 12-22 session's first grade is due on the 12-31 13:03Z
  run, if the 12-30 closes are stored by then.
- Traced in PGlite end to end (src/lib/e2e3/best-grade.test.ts): a 12-22 record, closes for 12-22 and 12-30; the dry read
  waits ("horizon close not stored") before 12-30 is stored, then says "would grade" with the same n, mean and SPY move the
  grader then writes, and "already graded" after. The dry read writes nothing.
- New dry route: `/api/collect?only=e2e3&step=best-grade&day=2026-12-22` prints the session's top with each name's label
  close on the day and the horizon day, the split names, the decided share, SPY's two closes, the grader's gate state and
  the grade it would write.
- The page side (Record tab report card, Best buys rows) reads the card kv; it was not re-traced here (sig track).

## e2e2's list

1. **The board on New York's date** (fixed). computeBoard and collectBoard used the UTC date, so from 7 pm New York the
   board, its scoreboard's days left and the alerts were dated tomorrow. Now e2e3/board-day.ts boardDayOf (New York's
   calendar date). Before: 2026-12-26T01:00Z read 2026-12-26; after: 2026-12-25. The alert mail's sent-ids row keeps its
   ids when the kept day is ahead of the board's (the evening of the change), so nothing is mailed twice. The scoreboard
   rows are display (days left); no registered record reads the board's day.
2. **"signals today" after "board"** (fixed without moving steps). The lane order comes from the collector's step list
   in ledger.server.ts (models2's file), and moving the step would change what the session's forward records read. Now
   the view re-reads whenever the tested board rules' firings change (boardFiredKey), not only when the board's UTC date
   changes; the next run after the board picks up later firings. The forward records (signals1-day, ratings4
   challengers) are written once (on conflict nothing), so they are unchanged.
3. **Squeeze above20/up5 by index**: not built this round (needs a new registered version with an expected answer and a
   stored corpus of digests; ranked first for next round).
4. **SEC TTM fallback to the filed year**: not built (needs a companyfacts corpus and a registration).
5. **Buying windows: a Yahoo failure shown as a failure on Today** (fixed). e2e3/windows-empty.ts
   reads the stored notes: a refusal or unread closes reads "No open window was found, but this run's closes were not all
   read (…), so a window may be missing." buying-windows.tsx (e2e2 has merged) uses it on this branch.
6. **Pipeline 9 (options)**: traced (below).

## Pipeline 9: options, traced

Sources: Alpaca snapshots and contracts, OCC daily volumes, Cboe. Stores: options-big-today, options-board, options-day.
Fixed:
- **Alpaca volume is the current session's.** parseChainPage read dailyBar.v without its date: before a contract's first
  trade of the day the bar is the previous session's, so the big-calls table and the chain read Friday's 5,000 as Monday's
  until the next re-read (2 hours). Now a bar dated another New York session gives 0 (fetchChainPages passes volumeDay;
  options-big passes its own vDay). Before: 5,000; after: 0.
- **A failed chain page marks the chain part read.** A page answering 500 became an empty last page (`truncated: false`),
  so totals and put/call were short with nothing said. Now `truncated: true` and the read stops.
- **The Screener's puts per call from one session.** It read every entry of options-big-today, which keeps a stock's read
  up to three days, under one "as of". Now only the newest session's entries.
Not fixed (each feeds a registered record or needs a corpus):
- OCC partial days used as a full prior session, and the prior window counted by stored rows (options-day,
  2026-12-02-options-unusual-forward): needs a registered amendment.
- The card's put/call by open interest counts missing OI as 0 while the chain and explorer blank below 80% (pcoi feeds
  options-card-day): registered input.
- The unusual-strike rule: card `> 500, > 3x OI` against explorer `>= 500, >= 3x max(OI, 1)` (ucs feeds
  2026-12-07-options-unusual-strikes-forward): registered input; the explorer side is display and could follow the card.
- European IV in the card and history against the American tree in the explorer: display nit.
- Plausible, not confirmed: the bars request's `end` as a bare date may drop the newest prior bar from the "own average".

## Upgrades with before and after

1. data, F: the bets cut by dollars a day (0 of 5 -> 5 of 5 Polymarket rows in the fixture; live: about 100,000 rows left
   out by a mixed unit). G4.
2. data, F: NULL volumes no longer take places at the head of the cut. G4.
3. data, F: a dry read of the cut per venue (before/after counts, dollars held, the biggest row left out). G4.
4. data, G: Yahoo coins over 24 hours from Coinbase's own figure (BTC +1.06% since 00:00 UTC -> +5.67% over 24 h in the
   fixture). G4.
5. data, G: Kraken coins over 24 hours from the board's own samples, honest fallback named. G4.
6. fix, G: every coin day-change label names 24 h (tile, column, CSV, MCP, Today's lead; desk.tsx as a patch). G4.
7. data, G2: the Best buys grade path traced end to end in PGlite; a dry route that prints the 12-22 grade inputs. G2.
8. fix: the board's day is New York's (01:00Z read tomorrow -> today). G4.
9. fix: signals today picks up board firings added later in the day. G4.
10. fix: Today's empty windows card says when closes were not read. G4.
11. data: options volumes are the current session's (5,000 -> 0 before the first trade). G4.
12. data: a failed options chain page marks the chain part read (truncated false -> true). G4.
13. data: the Screener's puts per call from one options session. G4.

## Weaknesses not fixed, and why

- Squeeze above20/up5 by index: registered input; new version next round.
- SEC TTM fallback, share count date, cheap-growth look-ahead: registered inputs; corpus and registration first.
- OCC partial days and the 20-row prior window; the card's P/C OI zeros; the unusual-strike rule split: registered inputs.
- desk.tsx `change ?? 0` (e2e2's item 2): desk.tsx is tabs44's and uiux9's file this round; not touched beyond the patch.
- screen-all Kraken stream cell's "Coinbase stream" word: minor label, tabs track.
- Kraken coins read "since 00:00 UTC" for the first day after the deploy (no sample a day back yet).
- The board's venue split before the change: no existing read-only route gives it; the new route does.

## Registrations

- e2e3-a: `2026-12-25-e2e3-board-cut-dollars` (amendment, descriptive), entered before the code, with a test-ledger row.

## Read-only checks for the integrator (inside the window, cron secret)

- `/api/collect?only=e2e3&step=board-cut` (new; one read after the deploy gives both orders, since the route works out
  the raw-volume cut and the dollars-a-day cut itself). It should print one row per venue; kalshi's and polymarket's
  `oldKept` add up to 20,000, and so do their `newKept`; expect polymarket's `newKept` above its `oldKept`, `dollarsNew`
  at least `dollarsOld` for the two venues together, and `lines` naming the biggest row each cut leaves out.
- `/api/collect?only=db-explain`: `board` should read `Index Scan using bets_volume_dollars on bets` under the Limit,
  with no Sort.
- `/api/collect?only=e2e3&step=best-grade&day=2026-12-22`: today it should print `state: "horizon close not stored"`,
  horizonDay 2026-12-30, 10 top names with closeOnDay filled. After 12-30's close is stored (from about 12-31 05:00Z) it
  should print `would grade` with decided at least 0.95, or `waits for 95% of the top`; after the 12-31 13:03Z grading run,
  `already graded` with the stored outcome. `/api/jobs?mode=sig4-best-first-grade` should then show 12-22 graded.
- `/api/quotes?board=crypto` (or the Crypto page): BTC-USD's row should carry `dayBasis: "rolling-24h"` and a change near
  Live's BTC tile; Kraken coins `dayBasis: "utc-day"` for the first day, then `rolling-24h` once kv coin-day-samples:v1
  holds a day of samples.
- `/api/health?detail=1` board row: board-today `day` equals New York's date after 19:00 ET.

## Owner questions

1. Options records (2026-12-02-options-unusual-forward, options-card-day, unusual strikes): may a registered amendment
   leave OCC partial days out of the 20-session window and count that window by sessions? Forward rows only.
2. Should the five bets recorders' amendment above (the board cut) also apply to records judged before 2027-01-31, or only
   from their next registered version? (As entered: rows written after the deploy.)

## Not verified

- The venue split of the cut, live (needs the new route after the deploy).
- The index's build time on 124,095 rows (expected seconds; plain CREATE INDEX blocks bets writes while it builds).
- How often a Yahoo coin's Coinbase price is more than 2% apart (then it stays since 00:00 UTC).
- The Kraken samples across Vercel instances (merged in the window only).
- The desk.tsx patch typechecks with this branch (narrow-tsc ran with it applied); not with tabs44-r2 and uiux9 applied first.
- No page was seen.

## Ranked next-round list

1. Squeeze above20/up5 in sessions as a new registered version (pipeline 6), with an expected answer.
2. Options records' prior window by sessions and partial days (owner question 1).
3. SEC TTM fallback to the filed year with a companyfacts corpus (pipeline 7).
4. Read the board-cut route live and the Best buys first grade (12-31 13:03Z).
5. desk.tsx `change ?? 0` once tabs44 and uiux9 merge.
6. Re-trace prices after G (Live vs boards on one basis), and the Kraken samples after a day.
7. Bets parse suspicions with a one-time stored sample, if the owner allows.

## Changelog lines

- data: The Kalshi and Polymarket boards now keep the questions with the most money traded in the day, counting both exchanges in dollars; before, Kalshi contracts and Polymarket dollars were compared as if they were the same unit.
- data: Every coin's day change is now over the last 24 hours, the same as the Live tiles; a coin whose source gives only the change since 00:00 UTC says so.
- fix: Today's board, its scoreboard and its alerts are now dated by New York's day, not the next day after 7 pm.
- fix: The Today signals strip now picks up stocks that a tested board rule names later in the same day.
- data: Options volumes on the big calls table and the chain are now the current session's; before a contract's first trade of the day it shows no volume instead of the day before's.
- data: An options chain that could not be read in full now says it is part read, instead of showing short totals as complete.
- fix: The Screener's puts per call column now reads one options session for every stock.
- fix: Today's Open buying windows card now says when the closes behind it could not be read, instead of saying no window is open.
