# pipeline11: one share basis across splits, and checks that say when they checked nothing

Owner, 2026-12-21: "Can we keep going thru our data and make sure there are no errors to make sure we're achieving
maximum accuracy" and "Let's also audit our formulas and implement any fixes we find".

Amendment `2026-12-21-pipeline11-share-basis` (research/register.json) was committed alone, before the code. It
names the registered tests that read the stored closes. No entry, grade, verdict or pass bar is changed.

Reads were taken on 2026-12-21 from 14:04Z to 14:07Z and on 2026-12-22 from 13:01Z to 13:05Z, all in the database
window and through the read-only routes. Nothing was written to live data.

## What was wrong, and on how many stocks

| # | Fault | Stocks / rows (as read) | Fixed by |
|---|-------|-------------------------|----------|
| 1 | The repair added scan rows on today's share basis where a recorded split says the row must be on the old one, so the adjusted view divided them by 3 again. | SITM, 2 rows (2026-11-24 and 11-25 read 42.03 and 42.90 where 126.10 and 128.71 are right). SITM's other 6 old-basis rows were never measured. | scan-repair.ts `remeasure` reads `price_adjustments` (rule 1) |
| 2 | A one-session move over 45% holds a stock's scan rows back as "a split not applied?". The step printed only a count. | 352 rows on 12-21, **375 after the scan of 12-21** (13:01Z read). 13 stocks named by hand account for 173 of the 352 (ABSI, AI, ATEC, BKV, COGT, CRCT, IOVA, MBX, NBTX, NRIX, SLS, SMMT, VCYT). Neither split list has a split near any of their moves, so they look like real moves. | `classifySteps`: a move Marketstack's closes show too, with no listed split within 4 days, is real and no longer holds rows back. Every move is listed (`remeasure.steps`). |
| 3 | The gap fill compared Marketstack's as-traded closes with split-adjusted stored ones. | All 27 gaps still left: MIN (1-for-6, 2026-10-08) 5, SENEB (5-for-1, 2026-11-17) 22. | `gapFills` checks again on today's basis through the splits both lists hold (rule 3) |
| 4 | One split counted twice where Marketstack's 3-decimal ratio and Yahoo's full ratio differ (0.167 and 1/6): `splitFactorAfter` deduped only exact equals, `splitMultiple` only within 1%. | Readers: Congress "since the trade", holdings "since paid", the value list's market value and P/E after a split. For MIN, "since the trade" would divide by 0.0278 instead of 0.1667 (6 times too much). The splits step called a 1-for-75 (0.013 against 0.01333) "another size". | `pipeline11/same-split.ts`: one rule for every reader, using the fuller ratio |
| 5 | CBSH's yearly 5% stock dividend of 2026-12-01 is in Marketstack's list only, so it was never applied. | CBSH: the day move on 12-01 shows -7.1% where the real move is about -2.4%. | `yearlyStockDividend` (rule 5). It applies through the splits step's own checks (as-traded close of 11-30 equals the stored one, and the 14-day wait). |
| 6 | CCZ: four sessions filled at 62.32 and the run at 64 are Marketstack bars with volume 0, so the price is carried from the last trade. Yahoo's own series carries it the same way. | CCZ; how many other fills are carried prices is not known until step=carried runs (502+ `marketstack-gap` rows). | Fills keep the carried price (as Yahoo does, a 0% day) but store volume 0. step=carried marks the older fills. |
| 7 | When a long answer on another share basis replaced a Screener pack, the volumes stayed on the old share count. After a 3-for-1, the usual volume read a third of the true figure and the volume ratio three times too high. | No live stock is known to be affected; this guards future splits. | `mergePack` scales the kept volumes by old close over new (rule 8) |
| 8 | After a repair, only Screen everything's history was forgotten. The breadth card, the Bollinger squeeze list and the Explosive closes view kept figures built from the rows before the repair (for example the scan rows rewritten at 12-21 14:02 to 14:03Z) until the next session. | 4 kept views | `pipeline11/kept-copies.server.ts`: one list, forgotten when a repair writes a row |
| 9 | The reconcile's "index-day-change" compared 0 rows on day 2026-12-21, yet the run read as "every copy agrees". | See below. | A kind that compares nothing now carries `nothing` (why) and Data status names it. The board's index rows come from the newest board copy that holds them. The page checks keep a kind they sampled nothing for. |

### index-day-change: blind or nothing to compare?

It is blind, by how its input is kept. The check reads the board's kv copy `board-quotes:v1:all`. Only a page view
writes that copy, and the pages now ask for the board one kind at a time (`/api/quotes?board=equity` and so on), each
kept under its own key. On 2026-12-22 at 13:04Z, Data status' feed check showed the newest board copy was the stocks'
alone (1,935 quotes, all equity, read 2 hours earlier). The whole-board copy, the only one holding the indexes, is
therefore older. Its Asia and Europe rows are then from another session than the overnight backdrop's, more than
2 hours apart, and nothing is compared. The kv copy itself could not be read from here, so this cause is inferred from
that check, not seen directly.

The fix reads every `board-quotes:v1:*` copy and takes each row from the newest copy that holds it (the futures copy
holds the indexes). A pair that still does not meet now says so in the kind's `nothing` field. The field names each
index and both times (for example "^HSI: board 2026-12-19 08:09 UTC, backdrop 2026-12-22 10:30 UTC"). The first
reconcile after deploy will show which case holds. If the futures copy is also seldom written, the check stays blind
and says so. The lasting fix would be a collector-kept copy of the index rows, which is outside this round (the board
writer is market.functions.ts).

The same rule now applies to every kind. Coins, currencies, futures and dividends already added a note when their
store was missing; they now also carry `nothing` when they compare 0. The page checks (pipeline7/pages.server.ts)
used to drop a kind with no sample; they now keep it with its reason.

### SRPT, EAI and MECPF: previous closes taken from an older session? (prev-close check of 2026-12-22)

No bars were lost. The day-quotes reader already gives no older close: since pipeline9 a missing session before
becomes a "gap" note, settled from the stored closes or left empty (day-listing.ts `prevFrom`, prev-close.server.ts).
The check itself was wrong. Yahoo gives the previous close to the cent, while closes_daily keeps more places.
SRPT's previous close 13.80 is its 2026-12-18 close of 13.795 rounded. The check accepts only an exact match
(1e-5), so it looked for an older session holding exactly 13.80 and found 2026-12-10. EAI is the same: 18.07 is 12-18's
18.065, which matched 12-14's 18.07. The 9 rows counted "apart" in the same read (BGC 10.69 against 10.685, SLM, HBNB,
LAMR, MORN, NKTR, SBAC, SNEX, VEON) are the same half cent. These were not runs of sessions on one line, and the
answer did hold the session before. The day changes shown were off only by the rounding: SRPT -1.449% against -1.414%.

MECPF is another case, and the applied "fix" probably made it worse. The row closed 0.005 on 12-18 with a previous
close of 0.007. universe_bars holds 0.154 for 12-17, 22 times higher, so the correction made the day -96.8% instead
of -28.6%. The 0.154 looks like a bad bar or another listing in the pack. The integrator should look at MECPF's
every-stock row and put back 0.007 if the pack's bar is wrong.

The fix is in pipeline9/prev-repair.ts `judgePrev`. A previous close within half a cent of the stored close of the
session before is right. A stored close more than 1.45 times away from the row's own close, and further from it
than the shown previous close, is "apart" and never used to correct the row. TK's real two-session close (pipeline9)
is still found.

## What changed, file by file

- `src/lib/pipeline11/same-split.ts`: `sameRatio`, `oneEach`. Used by `split-after.ts`, `value/score.ts` and `pipeline7/splits.ts`.
- `src/lib/pipeline7/scan-repair.ts`: `factorAfter`, `stepDays`, `classifySteps`, `remeasure(…, opts)` (adjust, real), `gapFills(…, opts)` (splits, volume), `onTodayBasis`.
- `src/lib/pipeline7/scan-repair.server.ts`: reads `price_adjustments`, judges each step against Marketstack's daily bars and, when those lack a session, its stored history (at most 40 packs a run), lists `steps`, and passes splits and volumes to the gap fill (`throughSplit`, `noTrade`).
- `src/lib/pipeline7/splits.ts` and `.server.ts`: the rounding rule, Yahoo's ratio, one split dated twice, the yearly stock dividend, history packs for the session before (at most 60 a run, only where the stored jump cannot settle it), and `notRecorded` and `yearly` listed by name.
- `src/lib/pipeline7/run.server.ts`: steps `carried` and `basis`; `wroteRows`; kept copies forgotten only when a row was written.
- `src/lib/pipeline11/carried.server.ts`, `basis.server.ts`, `kept-copies.server.ts`.
- `src/lib/screener-every.ts` `mergePack`: volumes put on the new shares.
- `src/lib/reconcile/reconcile.ts` and `.server.ts`, `src/lib/pipeline7/pages.server.ts`: `nothing` on a kind that compared nothing, `mergeBoards`, `indexChangesRead`, and the sentence.
- Tests: `src/lib/pipeline11/pipeline11.test.ts` (10) and `pipeline11.server.test.ts` (6), run from `scripts/pipeline11-suite.test.mjs`. Three existing assertions were changed to the new behaviour: `screener-every.test.ts` (the volume 300 is 30 after a 1-for-10), `pipeline8/figures.server.test.ts` and `reconcile/reconcile.test.ts` (kinds with nothing sampled are kept).

## Dry-run routes for the integrator (in the window; nothing is written without apply=1)

1. `?only=pipeline7&step=splits`: `notRecorded` lists every split not recorded by name (about 150 "another size" or unclear, and about 400 not in Yahoo's list). `yearly` should hold CBSH 2026-12-01 1.05. `applied` should hold CBSH for screen_days and for closes_daily (12-01 is more than 14 days ago), and no new row for MIN, SITM, EMBJ or SENEB. Read `applied` before apply=1. Any ratio near 1.25 there needs a look, as in the earlier amendment.
2. `?only=pipeline7&step=gaps`: `throughSplit` should list MIN's 5 and SENEB's 22 sessions, each with its multiple (1/6 and 5), and `left` should shrink by 27. `noTrade` counts fills on days with no trade.
3. `?only=pipeline7&step=remeasure`: `steps` lists each move over 45% (stock, day, before, after, Marketstack's before and after, verdict, rows held, rows still held). Expect the 13 stocks above as "real", unless Marketstack lacks the two sessions, and no SITM row "apart". `changed` should include SITM 2026-11-24 and 11-25 with the why "on today's share basis before a recorded split".
4. `?only=pipeline7&step=carried`: `noTrade` and `rows` list the filled closes on days Marketstack shows no trade, CCZ among them. With apply=1, `marked` is the number set to volume 0, and a second run marks 0.
5. `?only=pipeline7&step=basis` (read only): for each pair of stores, the stocks whose closes differ by a steady ratio. Marketstack against the long store should list the recent splits (MIN 6, SENEB 0.2, SITM 3, EMBJ 4, CBSH 1.05 until applied). The scan-against-long-store pair should list SITM until step 3 is applied.
6. After an apply that writes, the run's answer holds `forgotten` (up to 4 keys).

## Formulas checked

Where the stored rows were enough, each figure was worked out again by hand. Ten split stocks were read in the window
(MIN, SITM, SENEB, EMBJ, KRSA, CTVA, MSGK, SKYD, IESC, CBSH). Results are in the hand-check section below.

| Formula | Where | Result |
|---------|-------|--------|
| 52-week high and low, distance from high | screener-every.server.ts scanRowsOf, screen-all history (HISTORY_WITH: close x adj_factor, else screen_days_adj) | Right: on today's basis |
| Day, 5- and 20-session moves | screens.ts sessionMetrics on the adjusted series | Right, except the SITM rows (fault 1) and CBSH (fault 5) |
| Breadth (above the 50-session average, highs and lows) | live-now.server.ts computeBreadth (HISTORY_WITH) | Right basis; forgotten after a repair now (fault 8) |
| Volume ratio, dollar volume | screener-scan.ts msAdjusted (volume x later factors: right); screener-every.ts mergePack (fault 7) | Fixed |
| Market value = shares x price | value/score.ts marketValue, sec-facts valuation | Right formula; the split count was wrong (fault 4) |
| P/E just after a split | sec-facts: EPS divided by the splits since filing | Right, given fault 4 fixed |
| Forward P/E and target after a split | value/score.ts, view.server.ts | Refused after a split ("a split since the forecast was read"): right |
| Dividend yield across a split | dividend-yield basisBreak | Right |
| "Since the trade" (Congress), "since paid" (holdings) | split-after.ts splitFactorAfter | Fault 4, fixed |
| Short interest as a share of shares out | value view shortOf with sharesOut via splitMultiple | Right, given fault 4 fixed |
| Gap-fill factor | scan-repair gapFills | Fault 3, fixed |

Not checked this round: beta and the factor tilt (drivers), realised volatility and drawdowns on the swing and drivers
pages. They read the adjusted series (HISTORY_WITH and loadUnion), so they inherit the fixes above. Their own
arithmetic was not worked by hand.

## Hand check: ten split stocks (read 2026-12-22 13:30Z)

Read with `?only=audit1&family=symbols` (the last 15 sessions of each store) and `?only=audit1&family=screener` (the
Screener's stored row worked out again from the closes) for MIN 1-for-6 (10-08), SITM 3-for-1 (12-07), SENEB 5-for-1
(11-17), EMBJ 4-for-1 (11-16), KRSA 1-for-7 (09-09), CTVA 6.665 (10-01, a spin-off), MSGK 1.328 (10-27, a spin-off),
SKYD 2-for-1 (10-14), IESC 2-for-1 (08-24) and CBSH 5% (12-01).

- The 2026-12-21 day move worked by hand from closes_daily (close x adj_factor) equals the scan row's for all ten: MIN +0.50%, SITM -1.60%, SENEB +3.04%, EMBJ +1.08%, KRSA +0.55%, CTVA +0.39%, MSGK +0.79%, SKYD +1.08%, IESC -0.61%, CBSH -0.64%.
- Scan row against closes_daily over the 15 sessions: a ratio of 1.0000 on every day for nine stocks. SITM reads 3.0000 on its four sessions before the split, the as-traded basis that its recorded split turns into today's. Marketstack against closes_daily: 1.0000 wherever both hold the day, and 3.0000 on SITM's same four sessions.
- The Screener's shown close, day, 5- and 20-session moves, z, 52-week range, 52-week high and 63-session flags, recomputed: 10 of 10 the same on every column. The reading differs for SITM ("sell" shown, "other" recomputed); this round did not look into it. The volume ratio is blank for all ten, so it could not be compared.
- Also seen: Marketstack lists IESC's 2-for-1 twice, on 08-14 and 08-24. That is ten days apart, outside the five-day "one split" window. The integrator should check whether Yahoo's list holds one split or two before any Marketstack-only reader uses them.

## Deliberately skipped (lower value)

- Spin-offs listed as splits (MOD 1.086, FDX 1.241, CTVA 6.665, MSGK 1.328, WDC 1.323). When a share count predates a spin-off, the value list multiplies it by the spin-off's ratio. Today no live case is known: each company's newest count is dated after its spin-off. Telling the two apart needs a source column on the three split queries and a rule of its own, so it is left for a later amendment.
- Rebasing the scan stocks' Screener packs after a split from closes_daily: pack-holes and the scan already re-read them, and no stock is known affected.
- Rewriting the 16 closes-step-no-cause rows of 2025 to mid-2026 (ABVX and others): they lie outside every window a page reads.
- universe-step's 33 sub-penny OTC steps (TROO, HCAI, FFTT, JUNS): no split is listed near any of them, and their cause was not established. They are not in any registered input.

## Not verified

- Nothing has run on the deployed server. Every count above is from the dry-run expectations and the 12-21 and 12-22 reads.
- Whether the 13 named moves are all confirmed by Marketstack: its daily bars may lack the session before for older moves (October). The history packs cover those only up to 40 a run.
- The index-day-change cause (inferred from the feed check, not from the kv copy itself).

## Changelog lines (for the integrator; English)

- fix: A stock's rows from before a recorded split are kept on the share count of their own day, so the price chart and moves no longer show a split as a fall (SITM).
- fix: A gap in a stock's daily closes beside a split is filled from the second price source on the same share basis, so MIN and SENEB have no missing days.
- fix: A split that both price sources list is counted once everywhere, so the Congress tab's "since the trade" and the value list's market value are right after a reverse split.
- data: A yearly stock dividend (CBSH's 5% each December) is applied to the stored closes like a split, so its day move reads the real change.
- data: A large one-day move that the second price source shows too is treated as a real move, and every such move is listed with its reason.
- data: A day with no trade, filled with the last price, is marked as no trade, so it is never read as one.
- fix: After a split, the Screener's usual volume and volume ratio are on the new share count.
- fix: After the stored rows are repaired, the breadth card, the squeeze list and the Explosive closes view are worked out again from the corrected rows.
- fix: A nightly cross-check that compared nothing now says so and why, instead of reading as all agreeing.
- fix: The previous-close check no longer calls a close given to the cent wrong, and never takes a stored close that is far from the day's own price to correct it.
