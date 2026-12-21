# pipeline10 audit

Owner 2026-12-21: "make sure there are no errors to make sure we're achieving maximum accuracy" and "We must ensure no staleness".

## The question, and the bar, written before the counts

**Claim to test.** Yahoo's batched daily answer (v7 spark) leaves out a session whose close lies on the straight line between the closes beside it.

**Seen before the bar was written** (so not counted as a test of it): 12-17 for TK, NWL, HL, CARR, CUBE, KEYY and NSTR, the other 12-17 rows in part a's dry run, and CUBE 12-08.

**On the line** means: closes rounded to the cent (to a hundredth of a cent under $1), and twice the missing close equals the sum of the closes of the two sessions beside it. For a run of missing sessions, every one lies on the line between the closes either side of the run, counted in sessions, to within half a cent.

**Test 1, are missing sessions on the line?** Missing sessions whose close a second store holds, against all sessions of the same stocks and window in Marketstack's bars. *Decisive*: 30 or more missing sessions, at least 90% on the line, and at most 5% on the line among all sessions. *A cause, not the only one*: 50% to 90%. *Not held*: under 50%.

**Test 2, are sessions on the line always missing?** Sessions on the line by Marketstack's bars that one Yahoo answer could have dropped (inside the history written by the first two-year read, up to 2026-12-07): the share closes_daily lacks. *Complete rule*: at least 90%. Lower than that, a session on the line is not proof of a drop.

Only if both are met is "a dropped day equals the halfway close" put to the owner as a choice. It is not built here either way.

## Results (stored rows read 2026-12-21, 13:05 to 13:07Z; five reads of up to 20 symbols)

**Test 1: just short of the bar as written.** 27 sessions of 26 stocks were missing from the answers and since filled from Marketstack. By the measure written above (counted in sessions) 23 of 27 (85%) are on the line: under the 30 rows and the 90% asked for, so by the stated bar this is "a cause", not "decisive". The other four (AHCO, CLVT, DX, OPEN) are all Monday 12-07, and each lies exactly three quarters of the way from Friday to Tuesday, which is the line in clock time. Measured in clock time it is 27 of 27. **That second measure was written after seeing the four Mondays**, so it needs fresh rows: the read below gives them. Runs: ENJ 12-03 and 12-04 (18.31, 18.31), both on the line.

**By chance:** 21 of 2,109 closes (1.0%) in the board's stored 21-day charts are halfway closes. In Marketstack's bars of the sampled stocks 33 of 628 are on the line, the missing ones included; the sample was picked for its gaps.

**Test 2: held in the sample, too small to settle.** No session up to 12-07 on the clock-time line was found in closes_daily. The rule is narrower than "to the cent": the point must be on the line in single precision. Crude oil's 65.01, 65.46, 65.91 is a hair off in single precision and is in the saved answer. That is why coins, currencies and indices with many decimals almost never lose a day. The last point of an answer is never left out, so a session read on its own night is stored, and only later answers lack it.

**The other daily answer (v8 chart) does not do this:** the board's saved v8 charts hold their 21 halfway closes. No price source was called from this Mac to learn it.

**Size on real rows** (26 stocks, 15 sessions each): the 5-session move by position differs from the move by session on 94 stock-days, median 0.86 points, more than 1 point on 45, and on 10 with the opposite sign. Worst: CLVT 12-11, -2.4% by position and -11.7% by session. One-session move: 26 stock-days, median 0.42 points; CLVT 12-08, -5.2% against -1.4%. These stocks were picked for their gaps; the share of all stock-days is in the new read's `movesByPosition`.

## Readers of the batched daily answer

| Reader | Reached | What a left-out day did | Now |
|---|---|---|---|
| Nightly scan (`ledger.server.ts collectScreen`): Stocks, Screener, moves, volatility z, 3-month highs and lows | yes | no row that night when the session before was missing (since pipeline7) | measured from the filled closes the same night |
| Plays grader (`gradePlays`) | month ends only | the close of the day before the month end | filled |
| Wider scan (`symbol-master.server.ts`): Screener's wider flags | yes | not measured | filled |
| Explosive board, squeeze, drivers (`explosive-board.server.ts spark`) | yes | 5-session window one session long; no grade when the start day was the missing one | filled |
| Under $5 candidates and grades, factor tilts, congress trades, buying windows (`cheap-forward.server.ts sparkSeries`) | yes | outcomes one session late | filled |
| Options activity, flow, unusual (`options-activity.server.ts sparkSeries`) | yes | 1-, 5- and 20-session returns one session late | filled |
| Cheap growth 60-session grades (`cheap-growth.server.ts`) | yes | 60th close is the 61st | filled |
| Stocks page 5- and 20-day columns, fund rows (`board-trends.functions.ts`) | yes | a 6-day change under "5 day" | US rows counted by session and filled; the footnote counts the filled ones |
| Live tab, sector strip | shown as "–" since pipeline9 | empty 5-day change | filled; a dot and the store's name on hover |
| Commodities day change (`futures-prior.ts`) | yes, rarely | measured from two sessions before | Yahoo's own previous close when the session before is missing |
| Screener year of closes (`universe_bars`) | first long read only | RSI, averages, 52-week and BUY rule one close short | pipeline9 fills from closes_daily; listings outside it now from Marketstack's bars |
| Thumbnails | drawing only | one point fewer | left |
| Coins, currencies, indices | almost never | - | left; no second stored close |
| Futures charts | about 3 of 250 days a year in the saved corn answer | drawing only | left |
| v8 chart readers | no | - | - |

Closes the answer holds are never changed. A fill needs the store's closes on both sides to agree within 0.2%. `closes_daily` is still written from the answer as received. A session no store holds stays missing.

**Registered tests:** the 73 entries named in amendment `2026-12-21-pipeline10-dropped-days` (committed before the code). No stored entry, grade or verdict is rewritten. Not known: how many past outcomes ran one session long, because the answers they were graded from are not kept.

## Reads for the integrator (none was run from here)

1. `/api/collect?only=audit1&family=dropped-days` (read only; replaces `family=midpoints`, which hit the statement limit). Prints `missing.judged`, `missing.onLine` (clock time, to the cent), `inRuns`, `chance`, `heldOnLine.held` (exact single-precision cases the answers up to 12-07 held: near 0 supports Test 2), `movesByPosition`. Without history most sessions print under `noClose`.
2. The same with `&history=1`: also Marketstack's stored history. This is the fresh test: about 500 more sessions judged. At least 90% on the line confirms it.
3. `/api/collect?only=pipeline7&step=gaps&history=1`: dry. Should print about 529 gaps, most now filled. Then `&apply=1`, then `step=remeasure` and `step=pack-holes`, dry before applied.
4. After the next nightly scan: its note ends with "N sessions the answer left out: ...", and "days held back" falls.

## For the owner to choose (not built)

If read 2 gives at least 90% on the line and almost none held: a left-out session no store holds could be filled with the close on the line, labelled "worked out, Yahoo leaves out days on a straight line". Advice: not needed while the stores fill nearly all of them.

## Left out on purpose

- Thumbnails, futures charts, coins and currencies: see the table.
- A shared parser for the seven spark readers: tidier, no figure changes.
- `day_quotes` rows still wrong after pipeline9 that are not on the line (HDGHF, MONI, SOUTF, XCRT): thin over-the-counter names, another cause.

## Failing first

`src/lib/pipeline10/pipeline10.test.ts` shows the old result beside the new: no scan row, a 6th session read as the 5th, no grade for a missing start, XLB's empty 5-day change, a fund's 6-session "5 day", a future measured from two sessions before.

## Changelog lines

- Stock moves and test results no longer count one day too many when Yahoo leaves a day out of its price history. The site fills the day from its own stored closes, so you can trust that "5 days" means five trading days.
- A stock whose previous day is missing from Yahoo's answer now gets its row in the nightly scan the same night.
- Live tab: a sector's 5-day change is filled from a stored close when Yahoo leaves the day out. A dot marks it, and hovering names the source.
