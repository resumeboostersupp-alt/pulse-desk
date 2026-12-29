# Tests audit, round 2 of 10: only what was known

2026-12-29. Did any test, stored forward row or live prediction use something that was not public yet when it was made? The rule and the expected answers were written first
(`round2-rule.md`). No outcome of an open test was read and no verdict, bar or date was changed.

## The answer for the owner

Mostly yes, our tests looked at the right things: only what was known at the time. We read the times in all 111,819 stored forward rows and followed 187,120 company filings from the SEC's own
stamp to their first use: no filing was used before it was public, and no Weather or Props chance used anything later than itself. Eight faults are named below. Two were in live records
and could be mended without touching the rule of a running test, and both are: the swing forecast on stock pages, and the live record of the BUY we show, closed before its first row. No verdict falls. One shown figure was too good:
the past average gains on the Under $10 lists. The pages now show them on prices as they traded, about half as big or less. The lists still find more big jumps than other cheap stocks.

What this round did not do: of 692 entries, 159 are checked (all 56 passed or partly passed ones among them), 63 checked in part, and 470 not: 146 are rules or repairs, 117 failed, and the rest
have no result, say nothing, or keep no time we could read. Each has its reason in `round2-checks.json`.

## Findings

| | What | Where | How big | Now |
|---|---|---|---|---|
| 1 | The swing forecast on stock pages wrote a row for an old session, with a newer fear reading (VIX), when a stock's chart was behind | live, `m5-vol` | 18 of 73 rows were written after the next session opened; 3 of the 26 traced by hand also carry a later VIX. None had been graded, so no verdict rests on it | Mended, tests first (2026-12-29-tests2-swing-forecast-rows-on-time) |
| 2 | The live record of the stock BUY we show could have taken a session after the next one had opened | live, starts 2027-01-04 | No row exists yet | Closed before the first row (2026-12-29-tests2-strict-buy-written-on-time) |
| 3 | Commodity direction: the VIX (16:15) and the CFTC's positions (Friday 15:30, weeks late in the 2025 shutdown) come after the futures' own close (13:30 to 14:30) | 2 passed-in-part history tests; 2 live records share the VIX part | Run again with both only once published: right 54.2 in 100 over 10 days against 54.4 (54.2 against 53.9 without positions), t 2.57 and 2.61. Both still pass | Reported; no verdict changed |
| 4 | Under $10 results choose stocks by a price that later splits had already changed | 3 history tests | On prices as they traded, 1.6% of stock-days leave the $1 to $10 group and 5.7% join, mostly stocks that later fell and merged their shares. Jumps: list A leads by 6.0 points, not 6.3; list B by 6.8, not 7.3. Average 20-session gain after costs: A 0.3%, not 1.5%; B 1.1%, not 2.2%; any cheap stock 0.1%, not 0.6%. From the flag day's own close, without costs: A 2.6%, not 3.8%; B 2.8%, not 3.9%; any 1.6%, not 2.1% | Every verdict stands, and no gain was ever claimed as proven. The pages now show the figures on traded prices, with one line on what they said before |
| 5 | Earnings weeks "held 57.4% of the time" counts a report only when trading that day was 1.5 times usual, known only afterwards | 2026-12-07-catalyst-range-coverage; Catalysts tab, evidence line, market card | With every listed date: 61.9%, a gap of 21.2 points and not 25.8. The verdict stands | Every page now counts every listed report, and says why it changed |
| 6 | The two Weather versions were picked from 21 inputs on the same days a second test then passed them on | 2026-12-28-algo6-weather-ranges-history | Nothing shown rests on it; the live tests decide | Its verdict line now says so |
| 7 | Evening inputs counted from the close before them: options volume, some filings and news | the open options, spark, buying-window and Under $10 growth records | At most one night of a 5 to 20 session span. The entries say which close they count from | Named; all open |
| 8 | The shown BUY, in history and live, counts from the very close it decides on. Its list is written about seven hours later, so nobody could buy at that price | 2026-12-27-buys1-strict-buy-forward and -history | One night of 20 sessions, for the stock and for SPY alike | The live record also keeps the figures from the next session's close, described only (2026-12-29-tests2-strict-buy-from-next-close) |

Known before and still true: today's list of companies stands in for the past one in most stock history; report days come from a calendar read afterwards (measured without them in
2026-12-14-m9-explosive4-earnings-short-ablation); the two short-dated VIX readings of 2026-12-07-combined-passed-signals-history are 15 minutes newer than the close.

## When each input is public, and when we count it

| Input | Public | The stamp we store | Counted as known | Too early? |
|---|---|---|---|---|
| Closes, opens | 16:00 New York (13:00 on half days); 09:30 | session day | the session's close | No. Eleven kinds of reading proved to use nothing after their day (`future-bars.test.ts`) |
| VIX | 16:15 | session day | the same close | **Yes**, 15 minutes for stocks, up to three hours for commodities (finding 3) |
| Commodity settlement | about 13:30 to 14:30 | day | its own close | No |
| Coins | midnight UTC | day | end of the UTC day | No |
| Company figures | the SEC's acceptance time | acceptance time, and the filing day | the first session closing after acceptance; live, when read | No: 187,120 filings, none used in a session that had closed when it was accepted. 51,337 came after a close and none of those was used the same day (half days checked from 2024) |
| Restatements | when the changed filing is accepted | the filing that carries them | from that filing | No (buys10, audit31) |
| Share counts | the filing's cover | filing day | from the read | No |
| Insider and other filings | acceptance, until 22:00 | acceptance time | the next session when after the close or without a time | No since dataaudit10 |
| Short interest | about 7 sessions after its day | when first seen | 8th session | No |
| Short sale volume | that evening | day | the next session | No |
| Options volume | that evening | day | the same close in live records, the next session in history tests | **Yes, by design** (finding 7) |
| Futures positions | Friday 15:30 for Tuesday | Tuesday | Friday's settlement | **Yes** (finding 3) |
| Weather forecasts | hours after the run starts | run time and read time | when read; in history, by age of 24 or 48 hours | No (algo7, algo9; and every stored row's stamps) |
| Station readings | their own stamp | the stamp | when read | No |
| Exchange quotes, book, trades | their own stamp | the stamp | when read | No. 4,000 daily bet prices from 20 places in the table: none taken after its bet closed; 481 older ones keep no time of day |
| News | later of its published time and first sight | both | first sight | No since sig1 |
| Player games, injuries | after the game; the report's stamp | kick-off, read time | 18 hours after kick-off in history; when read live | No (bp2, bp3, models5) |
| Report and event calendars | when the date is announced | first seen since models6 | live, when read | **History only**: a date read afterwards, said in the entries |
| Lists of today's companies | the day they are built | that day | in history, for all past years | **Yes**, known, said on the pages |
| Delisted and renamed names | the day the exchange's list changes | day left and time written | when written | No: 299 changes, each written within a day, none before its day |
| Index membership | the announcement | not stored | not used by any test found | Not applicable |
| Settlement words | when the exchange writes the result | when read | only for grading | No |

## Real rows traced

Chosen by the rule written first: the twenty lowest hashes of each kind, all when fewer, then the forced ones.

| Store | Rows read | Followed one by one | Result |
|---|---|---|---|
| Forward table, 98 kinds | all 111,819 (154,046 times) | 1,357 rows, 9,850 times | 12 groups of findings: 10 explained and dated in `round2-known.json`, 2 were places nobody had named, now named |
| Company filings | 187,120 | 20, then 20 accepted after a close or dated another day, 20 on half days, 20 on the days after clocks changed | all clean |
| Daily bet prices | 4,000 | 20 | all clean |
| Names that joined, left or changed | 299 | 20 | all clean |

Rows after a pause: the swing forecast's late rows, the first week of the sharp-rise list (written on 2 December as skipped) and the buying windows of 4 December (already marked) are the ones that matter.
25,226 forward rows keep no time of any input; 8 kinds keep none at all (analyst-target, best-bet, earnings-beat, game, nfl-top, props-book-tally, props-gate, props-gate-event). They cannot be shown clean from the row.

History studies keep no rows. For the passed ones the code or the timing words were read, one by one: `round2-checks.json` says which for each. Clock changes: the forward table begins after the
last one, so they were checked on filings accepted on those days and on made-up days in `known.test.ts`.

## Settings chosen on the days they were judged on

62 entries speak of days already read. Among passed or partly passed ones:

| Entry | What was chosen on judged days | Did it say so? |
|---|---|---|
| 2026-12-28-algo6-weather-ranges-history | which two of 21 inputs | It said it had seen them; its verdict line did not. Added |
| 2026-12-28-algo6-weather-joint-history | four inputs, on later days than judged | Yes: "not a clean proof" |
| 2026-12-13-m5-commodity-hp-history | nothing, but a second look at the same months | Yes |
| 2026-12-21-learn8-formula-fair-ties | nothing, but a second look at the same dates | Yes |
| 2026-12-14-m6-next-open-rescore, -m7-cheap-arms-vol-matched, -m9-explosive4-earnings-short-ablation | nothing: the same data measured another way | Yes |
| 2026-12-02-stock-fund-range-repair | the repair, after the same funds had failed | Yes; French data not used before decides |
| 2026-12-02-xasset-comovement-discover-confirm, 2026-12-07-history-extremes, -history-seasonality | later halves read earlier for other questions | Yes |
| 2026-12-28-algo7-props-line-refresh-history | nothing, but its weeks had been read | Yes |

No other passed entry was found to have chosen a line, window, list or side on its judged days. This was read from the entries' own words; a choice nobody wrote down cannot be found this way.

## Price levels on moved prices

A saved share price is changed by every split that came later. A gain between two days does not mind; a price level does ("$5 or more", "under $10", a cost by price band). `src/lib/tests2/price-basis.ts` names the
price basis of every results file with an average that a page opens, and `price-basis.test.ts` fails when a new one is not named, or when another study chooses by a level on moved prices. The entries of
40 studies do so today. Three are the Under $10 ones, whose pages now read the rerun. The others are named and not measured:

- **The shown BUY's past test** (buys1: 0.26% behind SPY, 0.59% ahead of equally tradable stocks): its $5 floor stands on today's share count. buys11 read the same rule with the traded floor over all sessions.
- The older ratings and their successors (learn2, 3, 5, 6, 8, the win-rate model), the misses veto (buys4) and the daily ranges study (models5-b): a $1 floor, and a 1% cost under $5.
- The two searches for an edge (ratings5, ratings6): $1 and $5 floors.
- Swing setups, both, and the two Bollinger studies: a $5 floor.
- Squeeze, big-move, drivers, ticker-header, sharp-rise exits and catalyst studies: a $1 floor. One squeeze study also charges by price band.
- The big-move upgrade (a mark for "under $10"), and two tables that collect other studies' figures.

With a floor of $1 or $5 the error should be smaller than for a $1 to $10 group, since only stocks near the floor move in or out. That is a guess until it is measured.

## The checker

`src/lib/tests2/known.ts` knows when each kind of input is public. `rows.ts` names every place in a stored row that holds a time. `research/tests/round2-check-rows.mjs` runs both over the
whole forward table and fails on a leak or on a time in a place nobody has named. Run again at 23:00 UTC on 2026-12-29 (Actions 52629437965): 114,006 rows of 99 kinds, nothing new. 25 planted leaks are each caught once; the same rows without the leak pass; a time that cannot be told is its own answer.
`future-bars.test.ts` replaces every later bar by a wild one and asks for the same reading to the last digit. The tests run in CI.

## For others

- **algo21:** at each look of 2026-12-27-buys1-strict-buy-forward, read the outcomes with `looksBoth` and print `nextCloseLine` (`src/lib/tests2/strict-next.ts`) beside the registered figures. No judge for this
  record exists yet. The registered reading inside it is `strictLook`, unchanged.
- **A later round:** the studies in "Price levels on moved prices", below, to be run on traded prices, the shown BUY's past test first.
- **tests1:** join `round2-checks.json` to the ledger by id, key "2".

## Changelog lines

- The swing forecast on a stock's page is now recorded only with what was known that day. When a stock's prices arrived late, a few records used a later market fear reading; none had been scored.
- The live test of the BUY we show will leave out any day it could not write down before the next day's trading began.
- We ran two commodity results again with only what was published at the time. They came out nearly the same.
- The Under $10 pages now show past gains on prices as they really traded: 0.3% for list A and 1.1% for list B from the next open after costs, against 0.1% for any cheap stock. They used to say 1.5%, 2.2% and 0.6%, on prices changed by later share splits and merges. Both lists still find more big jumps.
- Earnings weeks: the usual weekly range held 61.9% of the time, not 57.4%, now that every listed report is counted and not only the busy ones. The gap to other weeks is 21.2 points, and the result stands.
- The live test of the BUY we show will also print its figures from the next day's close, the first closing price you could really have got. That second reading decides nothing.

## After the deploy

1. On a day after the deploy, run `round2-check-rows.mjs` again in Actions: no new `m5-vol` finding with a slot after the deploy.
2. From 2027-01-05: every `buys1-strict-day` row's `made_at` is before 13:30 UTC on the session after its slot.

## Not verified, and skipped

- Company figures, insider trades, station readings and injury reports were followed through their stamps in the rows and the filings export, not back to the source's own site: no outside host was asked.
- Filings before 2024 were checked against 16:00 only, so a half day before 2024 could hide one (116,302 filings).
- When the CFTC caught up after the 2025 shutdown is from memory; a later date than the true one can only take information away.
- Failed tests were not opened, except where they share code with a passed one. `round2-checks.json` says "not checked, because" for each.
- Tests that are read by hand rest on the entry's words where no code or data was at hand; the line says "timing read".
- Expected and wrong: I expected 5 to 15% of the Under $10 group to leave, mostly under $1. It was 1.6%, mostly above $10.
- Skipped as low value: the site's calendar does not know the closure of 9 January 2025, a day before any live record; `after-hours-snap` stamps the end of its read, up to 7 minutes after the row; 14 coin ranges
  of 13 and 14 December start from a day still running; 5 stored copies of options files were filled in later.
