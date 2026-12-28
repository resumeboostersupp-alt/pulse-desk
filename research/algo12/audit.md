# algo12: the next judges, and whether the older ones score what their entries say (2026-12-28)

Not advice. No shown chance, test version, register entry or stored record changes in this round.

## 1. How each new judge reads its entry, written before its code and before any forward row was read

Where an entry's words allow more than one reading, the stricter is used: fewer rows count, or it is harder to pass. No entry is changed.

| Day | Entry | Readings the words allow | Used |
|---|---|---|---|
| 03-01 | Settlement day (`2026-12-26-bp4-weather-settlement-day-forward`) | "more than 7% of draws reach abs(t) above 2 in a half": (A) either half's own share is above 7%, (B) the average of the halves | A. Both signs count, as abs(t) says |
| the same | the placebo on a date with one station | no other station's high exists, so the date takes no part in the placebo. If no date can take part the placebo cannot void. The number of dates in it is printed |
| the same | too few rows and a void placebo at once | TOO FEW TO TELL first: under the counts nothing is judged |
| 03-06 | Gap sightings (`2026-12-06-h10-gap-sightings`) | which spells a kind holds: (A) every spell first seen on or before the day, as registered, (B) only those logged under the newest rule | A gives the word; B is printed beside it by the code audit23 wrote for that |
| the same | fewer than 30 spells | "otherwise fleeting" covers it. The word is printed with the count, so a short record can be seen |
| 03-31 | Shifted voices (`2026-12-24-models2-weather-voices-station-shift-forward`) | the unshifted chance: the stored figure in whole tenths with the 2.5 F spread, over the row's own stored ranges | one reading. A row that settled outside every stored range is left out and counted |
| 03-31 | Lean and next move (`2026-12-14-media5-lean-next-move`) | the p of the 0.01 bar: (A) the binomial over rows, (B) the sign test over days | B, as its last sentence says; A is printed |
| the same | a day whose hit share equals its expected share | gives no sign, so it is no draw. It still counts as a day with a lean row |
| the same | "closes_daily for stocks and funds", though the grader it points to reads the nightly scan | closes_daily, on one share basis, as the entry's own words name it |
| the same | the price "at the mark" | the last two-sided quote in `bet_ticks` at or before the mark and at most 24 hours old, or that UTC day's `bet_marks` price (written in the day's first run, before marks begin at 12:00 UTC), whichever is newer |
| the same | the first price "at least 24 hours after" from `bet_marks`, which stores a day and no time | the row of day D+2 is the first that is surely 24 hours later; the row of D+1 is not used. A `bet_ticks` quote is used at its own time |
| the same | "a scorer run once in GitHub Actions" | this round's brief puts every judge on the one route, which runs on the site against the same database and asks no host. The place differs; the rule does not |
| 03-31 | SEC filings (`2026-12-07-sec-fundamentals-history`) | see section 2: its judge existed and algo11 did not find it |
| 03-31 | Extra forecasts (`2026-12-08-s4-extra-forecasts`) | "no provider key found by 2027-03-31": the judge may not read keys, so it asks whether any forecast of a provider was ever stored | no stored forecast by the day gives TOO FEW TO TELL. If there are some, the look waits for 600 station-days or 2027-09-30 |
| the same | "re-centred" placebo | the other station's forecast, moved by the difference of the two stations' mean forecasts over the test's days |
| the same | the label "NWS CLI daily high", which stopped arriving on 2026-12-22 | the climate report where stored, else the ACIS reading of the same station-day (107 of 107 highs equal, register 2026-12-27-e2e12-climate-store-acis-feed). The count of each is printed |
| 03-31 | Tomorrow.io (`2026-12-09-unlock-tomorrow-forecast`) | "no recorder by 2027-03-31" | the recorder its entry describes was never built, so on the day the word is TOO FEW TO TELL. If someone builds it the judge must be extended, and a test says so |
| 04-07 | Weather correction (`2026-12-14-weather-correction-cli-forward`) | "the first made_at day's rows": (A) the first day of all rows of the station-day, (B) the first day among rows the correction reached | B: the entry's data line defines its rows first. Station-days never corrected are counted |
| the same | the day the errors are grouped by | the station-day's own climate date |
| the same | the counts (300 units, 45 days) are named for PASSES only; FAILS names t at or under -2 and no count | as written: a t at or under -2 FAILS at any count. Otherwise TOO FEW TO TELL under either count, else NO DIFFERENCE |

Two notes on the judges as built. The corrected centre the "too" judges compare with is the last crowd row written before the climate date began in UTC. For the extra forecasts, two of the eight stations (KDEN, KPHL) store no centre in their crowd rows, so six stations can be compared.

## 2. The 94 judges that were elsewhere, against their entries

Read as code against the entry's words; no unjudged result was read. "Differed, mended" means the code now follows the entry and the day had not come. Where a verdict had been given, nothing was changed.

In all: 22 agree, 58 differed and were mended, 9 differ and were not, 5 are unclear.

"Kept once" is the commonest finding. Those records were worked out afresh on every pass, so a row graded after the day could have moved a verdict the entry says is given once. The first verdict is now kept under its own key. If a record already showed a verdict, that is the one kept.

| Day | Entry | Judge | Reading | What was found |
|---|---|---|---|---|
| 2026-12-21 | `2026-12-20-bets7-history-v2-backtest` | `bets7.ts#judgeV2` | agrees | verdict given; read only |
| 2026-12-21 | `2026-12-20-bets7-time-decay-backtest` | `bets7.ts#judgeV2` | agrees | verdict given; read only. The body of the decay grid was not followed line by line |
| 2026-12-21 | `2026-12-20-bets8-history-v3-backtest` | `bets8.ts#judgeV3` | agrees | verdict given; read only |
| 2026-12-31 | `2026-12-12-bet-outside-view-history` | `bet-outside/view.server.ts#judgeViewTests` | differed, mended | enough events with over 70% from one subject were called too few to tell; the entry says does not pass. Judged once and kept, so nothing already judged moves |
| 2027-03-07 | `2026-12-07-crypto-orderflow-forward` | `coin-flow-forward.ts#judgeNow` | agrees |  |
| 2027-03-22 | `2026-12-22-outside1-ladder-forward` | `outside1/ladder.server.ts#readForward` | differed, mended | an event whose first mark had no answer was graded at a later mark; each rung was corrected without the other's cells; the register was counted at an old size. Could change a verdict. Its second judging, from 06-30, is by hand |
| 2027-03-22 | `2026-12-22-outside3-disagreement` | `outside3/record.server.ts#readRecord` | agrees |  |
| 2027-03-31 | `2026-12-02-weather-forward-nbm` | `weather-forward.ts#forwardRecord` | agrees | one small point unclear, how the share of disagreeing days is taken. The verdict is worked out again on load |
| 2027-03-31 | `2026-12-07-sec-fundamentals-history` | `sec-history.ts#scoreSecHistory` | differs, not mended | its judge existed (algo11 said none was found). The stocks of a date need only the horizon's own close; the entry wants the closes at D, D+5 and D+20. It may already have been judged, so it is left |
| 2027-06-30 | `2026-12-06-cross-venue-lead-lag` | `bets-strategy.ts#leadStatus` | differed, mended | two runs either side of a run without a quote were read as consecutive; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-06-large-trade-imbalance` | `bets-strategy.ts#flowStatus` | differed, mended | an exit wider than 10 cents was dropped instead of sold at the bid, and an unknown Polymarket fee was charged as none; both made it easier. judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-06-paper-market-making` | `bets-strategy.ts#mmStatus` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-08-bm-flags-crypto-forward` | `bet-models/record.ts#familyRecord` | differed, mended | a flag with no close or graded after the day counted; Kalshi at a series' rate instead of 0.07; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-08-bm-flags-econ-forward` | `bet-models/record.ts#familyRecord` | differed, mended | a flag with no close or graded after the day counted; Kalshi at a series' rate instead of 0.07; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-08-bm-flags-fed-forward` | `bet-models/record.ts#familyRecord` | differed, mended | a flag with no close or graded after the day counted; Kalshi at a series' rate instead of 0.07; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-08-bm-flags-sports-forward` | `bet-models/record.ts#familyRecord` | differed, mended | a flag with no close or graded after the day counted; Kalshi at a series' rate instead of 0.07; judged again on every pass, so a verdict could move after its day; now kept once. A flag may be written after a game began; the entry does not forbid it |
| 2027-06-30 | `2026-12-08-bm-flags-weather-forward` | `bet-models/record.ts#familyRecord` | differed, mended | a flag with no close or graded after the day counted; Kalshi at a series' rate instead of 0.07; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-08-favourite-longshot-bands-forward` | `bet-value.ts#testA` | differed, mended | marks inside a day of the close or over six weeks before it counted, as did late gradings; Kalshi at a series' rate instead of 0.07; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-08-late-favourite-drift-forward` | `bet-value.ts#testC` | differed, mended | Kalshi's rate as above; judged again on every pass, so a verdict could move after its day; now kept once. Not mended: the last line does not print how many exits were missing |
| 2027-06-30 | `2026-12-08-picks-bets-forward` | `top-picks.ts#betsRecord` | differed, mended | a bet with no close time counted; judged again on every pass, so a verdict could move after its day; now kept once. Not mended: the cost stored with a Kalshi pick uses the series' rate |
| 2027-06-30 | `2026-12-12-bestbets-divergence-forward` | `best-bets-record.ts#reasonRecords` | agrees |  |
| 2027-06-30 | `2026-12-12-bestbets-lockin-forward` | `best-bets-record.ts#reasonRecords` | agrees |  |
| 2027-06-30 | `2026-12-12-bestbets-model-forward` | `best-bets-record.ts#reasonRecords` | agrees |  |
| 2027-06-30 | `2026-12-12-bestbets-outside-forward` | `best-bets-record.ts#reasonRecords` | agrees |  |
| 2027-06-30 | `2026-12-12-bestbets-saving-forward` | `best-bets-record.ts#reasonRecords` | agrees |  |
| 2027-06-30 | `2026-12-12-bet-outside-view-forward` | `bet-outside/view.server.ts#judgeViewTests` | differed, mended | the same word; Kalshi was charged a series' own rate, the entry names 0.07. Either could change a cell |
| 2027-06-30 | `2026-12-12-sentiment3-expert-blend-forward` | `sentiment3-day.ts#tallyS3` | differed, mended | as the media score |
| 2027-06-30 | `2026-12-12-sentiment3-media-score-forward` | `sentiment3-day.ts#tallyS3` | differed, mended | a stock with no SPY close was graded on its own return, not the excess; now left out, and the record waits for SPY to its usual limit. Could change a verdict |
| 2027-06-30 | `2026-12-13-sentiment3-analyst-trend-forward` | `sentiment3-day.ts#tallyS3` | agrees | shares the benchmark mend |
| 2027-06-30 | `2026-12-13-sentiment3-disagreement-forward` | `sentiment3-day.ts#tallyS3` | differed, mended | as the media score |
| 2027-06-30 | `2026-12-13-sentiment3-priced-in-forward` | `sentiment3-day.ts#pricedInVerdict` | differed, mended | its reading was written and nothing called it; now on the looks route |
| 2027-06-30 | `2026-12-14-bets5-verdict-forward` | `bet-verdict.ts#verdictRecord` | unclear | the page may say "worse than its prices implied so far" before the day; a reference whose source gives no time is let through. The entry settles neither |
| 2027-06-30 | `2026-12-14-learn1-wl-model-forward` | `learn/wl-forward.ts#judgeWl` | unclear | the entry counts sessions from 2026-12-15 and nothing checks that date; a missing stored close falls back to the recorded one, on another share basis. A change of verdict is unlikely |
| 2027-06-30 | `2026-12-14-signals1-indicator-rule-forward` | `signals/forward.ts#judge` | differs, not mended | the judge agrees. A hit rate is shown on Best buys from 10 graded sessions while it runs; the entry may be read as never |
| 2027-06-30 | `2026-12-19-bets6-ladder-forward` | `bets6.ts#ladderRecord` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once. Not mended: a pair whose other side bets5 already buys is not written, a recorder choice the entry does not name |
| 2027-06-30 | `2026-12-20-bets8-history-v2-forward` | `bets8.ts#forwardRecord` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-20-bets8-time-decay-forward` | `bets8.ts#forwardRecord` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-06-30 | `2026-12-20-screener2-wide-indicator-forward` | `screener-forward.ts#judge` | differs, not mended | as signals1 |
| 2027-06-30 | `2026-12-20-screener3-opportunities-forward` | `screener-opps.ts#summariseOpps` | agrees |  |
| 2027-06-30 | `2026-12-21-screener4-best-buys-forward` | `screener-best.ts#judgeBest` | agrees |  |
| 2027-06-30 | `2026-12-22-ratings4-buy-challengers-forward` | `ratings4/challengers.ts#cellReport` | differed, mended | no Holm step over the two cells, and sessions after the count could move it. The entry gives no level or side: 0.05 two-sided is used, the stricter |
| 2027-06-30 | `2026-12-22-sentiment7-live-record` | `sentiment7/live.ts#liveTally` | differed, mended | benchmark as above; rows graded before cannot be told apart. Not mended: a pass is said without the whole-register check, and one address shows the running count |
| 2027-06-30 | `2026-12-23-bets14-stance-first-seen-forward` | `bets14/stance-edge.ts#scoreAll` | agrees |  |
| 2027-06-30 | `2026-12-23-weak1-stance-fast-entry-forward` | `weak1/fast-entry.server.ts#runFastEntry` | differs, not mended | the whole-register step its entry asks for is applied by no code; the results script holds only the history's ids. Could change a verdict |
| 2027-06-30 | `2026-12-23-weak2-stance-maker-entry-forward` | `weak2/maker-entry.server.ts#runMakerEntry` | differs, not mended | as weak1 |
| 2027-09-30 | `2026-12-07-unusual-clusters-forward` | `options-tests.ts#tallyClusters` | differed, mended | judged the day after its date; a session was graded empty for good when the price read failed; judged again on every pass, so a verdict could move after its day; now kept once. Unclear: whether SPY, QQQ and IWM are "stocks" of its list |
| 2027-12-31 | `2026-12-02-cheap-growth-forward` | `cheap-growth.ts#judgeArm` | differed, mended | in the rare case of two groups due at once, the later one's base was cut at the first one's end |
| 2027-12-31 | `2026-12-02-gas-weekly-3day` | `exam-ledger.ts#scoreExam` | differed, mended | as mortgage and Treasury |
| 2027-12-31 | `2026-12-02-mortgage-treasury-conditional` | `exam-ledger.ts#scoreExam` | differed, mended | an event that closed after the last day could fill the count of 40. Now not |
| 2027-12-31 | `2026-12-06-explosive-board-forward` | `explosive-board.ts#boardTally` | differs, not mended | paused for its second version; no code will say its last word, too few to tell, on 2027-12-31. A dated ledger line is enough |
| 2027-12-31 | `2026-12-06-sentiment-agreement-forward` | `sentiment.ts#sentimentTally` | differed, mended | "fewer than 60% of written sessions count" was taken over graded sessions only; now over all written, as it says. Could turn a pass into a void |
| 2027-12-31 | `2026-12-07-after-hours-forward` | `after-hours.server.ts#gradeAfterHours` | differed, mended | groups with no figure were left out of the correction; empty sessions counted; judged again on every pass, so a verdict could move after its day; now kept once. See 3: as written it can only say too few to tell |
| 2027-12-31 | `2026-12-07-attention-accel-forward` | `sentiment-v2.ts#v2Tallies` | agrees |  |
| 2027-12-31 | `2026-12-07-big-calls-forward` | `options-flow.ts#flowTally` | differed, mended | judged a day late; judged again on every pass, so a verdict could move after its day; now kept once. Not mended: at most 12 flagged stocks a day are stored and confirmed |
| 2027-12-31 | `2026-12-07-buying-windows-forward` | `buying-windows.ts#tallyOf` | differed, mended | its last day and the 100 graded windows it then needs were not in the code; windows opened before its first session counted; judged again on every pass, so a verdict could move after its day; now kept once. Not mended: a window may open again before the earlier one ends, and an old anchor can be used |
| 2027-12-31 | `2026-12-07-buying-windows-tiers-forward` | `buying-windows.ts#recordOf` | differed, mended | last day missing, as above; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-07-catalyst-size-forward` | `catalyst-size.ts#forwardTally` | differed, mended | rows could be written after the report window opened; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-07-catalyst-window-forward` | `catalyst-window.ts#windowTally` | differed, mended | a report on the window's last session was called outside it; older rows are read again from their stored date; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-07-commodity-shock-headlines-forward` | `supply-shock.ts#recordTally` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-07-crypto-dev-forward` | `crypto-dev.ts#horizonStats` | unclear | 26 weeks are due once each has one graded coin, so the last week can be judged part-filled; the entry can be read either way |
| 2027-12-31 | `2026-12-07-dfs-projection-vs-salary-forward` | `dfs.ts#sportVerdict` | differed, mended | its last day was not in the code: a sport short of 20 slates would have run for ever. Not mended: the first 20 slates are picked on every load, so one graded late can still move the word |
| 2027-12-31 | `2026-12-07-headline-tone-v2-forward` | `sentiment-v2.ts#v2Tallies` | agrees |  |
| 2027-12-31 | `2026-12-07-options-gex-range-forward` | `options-tests.ts#tallyGex` | differed, mended | judged a day late; judged again on every pass, so a verdict could move after its day; now kept once. Unclear: a contract expiring that day with no reading of its own borrows another expiry's, which can turn the sign |
| 2027-12-31 | `2026-12-07-options-ivrank-forward` | `options-tests.ts#tallyIvRank` | differed, mended | stocks without the outcome counted towards the least number in a group; judged a day late; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-07-options-skew-forward` | `options-tests.ts#tallySkew` | differed, mended | stocks without the outcome counted towards the least number in a group; judged a day late; judged again on every pass, so a verdict could move after its day; now kept once. Not mended: when the expiry nearest 30 days cannot be read the next nearest is used, and the change is measured from the last read, not the last stored day |
| 2027-12-31 | `2026-12-07-options-unusual-strikes-forward` | `options-tests.ts#tallyStrikes` | differed, mended | only strikes within a stock's ten busiest contracts were counted, the entry counts all (from the deploy on: older rows cannot be rebuilt); judged a day late; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-07-squeeze-v2-forward` | `squeeze-v2.ts#v2Tally` | differed, mended | void before too few; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-07-squeeze-watch-forward` | `squeeze.ts#watchTally` | differed, mended | void before too few; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-08-coverage-spike-forward` | `bets13/coverage-grade.ts#coverageTally` | agrees |  |
| 2027-12-31 | `2026-12-08-explosive-board-forward-v2` | `explosive-board.ts#boardTally` | differed, mended | void was said before too few to tell; judged again on every pass, so a verdict could move after its day; now kept once. Not mended: the entry's fuel list includes a short share of 15% or more and the board passes none, so a stock whose only fuel is that is missed |
| 2027-12-31 | `2026-12-08-kalshi-dear-maker-tapes-forward` | `bets13/maker.ts#makerStatus` | differs, not mended | over 300 orders a day are cut by series in alphabetical order; the amendment says by the lowest hash over the whole day. Which orders are in the record changes, so it could change the verdict. A mend needs the day's whole list before any order is written |
| 2027-12-31 | `2026-12-08-picks-coins-forward` | `top-picks.ts#listRecord` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-08-picks-movers-forward` | `top-picks.ts#listRecord` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-08-revgrowth-forward` | `revgrowth-forward.ts#forwardTally` | differed, mended | judged the day after its date. Unclear: whether the second chance must clear the bar too; only the first is tested |
| 2027-12-31 | `2026-12-08-squeeze-v3-forward` | `squeeze-v3.ts#v3Tally` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once. Unclear: at 300 large moves but under 60 sessions the code waits, the entry can be read as judging then |
| 2027-12-31 | `2026-12-08-sw2-ensemble-forward` | `swing2-live.ts#tally2` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-08-swing-setups-forward` | `swing.ts#tallyOf` | differed, mended | a family not yet due entered the correction with its running p; now it counts as 1; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-12-confluence-forward` | `evidence.ts#tallyOf` | differed, mended | at its count or last day it only said "ready to judge": no cell had a word and no correction was applied; a day could be graded when 30 closes were in; judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-12-shortage-producers-forward` | `commodity-companies.ts#producerTally` | differed, mended | a group with no level the day before was read as below Tight; an event entered only on the first day after it, the entry says the first day that has the closes |
| 2027-12-31 | `2026-12-12-shortage-tightness-forward` | `shortage-grade.ts#gradeTightness` | agrees |  |
| 2027-12-31 | `2026-12-12-sw2-ensemble-forward-v2` | `swing2-v2.ts#tally2v2` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2027-12-31 | `2026-12-14-explosive-closes-only` | `explosive-closes.ts#closesTally` | differed, mended | the line now says the family correction is not applied, so it is not called a pass; judged again on every pass, so a verdict could move after its day; now kept once. Not mended: a session is written once 60% of the universe is stored |
| 2027-12-31 | `2026-12-14-m6-commodity-direction-roll-clean-forward` | `roll-clean-direction.server.ts#rollTally` | differed, mended | graded, never judged where it could be read; now on the looks route |
| 2027-12-31 | `2026-12-14-smalldeals-forward` | `smalldeals/forward.server.ts#judgeForward` | differs, not mended | the entry reads a price from the wide list, then the stored daily closes, then the names table; the code takes the last two the other way round. Two later entries want the verdict told for two subsets, which nothing prints |
| 2027-12-31 | `2026-12-20-media7-pdufa-runup-forward` | `media7/pdufa-forward.ts#judge` | differed, mended | its rule was written and nothing called it; now on the looks route. Not mended: a row closes for good if its last close is not stored in time |
| 2027-12-31 | `2026-12-22-ratings5-insider-cluster-forward` | `ratings6/insider-grade.ts#judgeCell` | differed, mended | a run that ran out of time could judge from part of the clusters, once and for all. Not mended: a stock whose later close never comes waits for ever and is not counted as lost |
| 2027-12-31 | `2026-12-24-sig4-si-change-forward` | `sig4/si-change.ts#judgeSiChange` | agrees |  |
| 2028-01-31 | `2026-12-02-exploder-score-forward` | `exploder-forward.ts#forwardTally` | unclear | the code also asks for 251 stored sessions, which the entry's words do not name; its header calls that the study's own definition |
| 2028-01-31 | `2026-12-07-explosive-v2-forward` | `explosive-v2-forward.ts#v2ForwardTally` | differed, mended | weeks graded after the last day could turn too few into a verdict; now kept once. Not mended: stocks that stopped trading are left out, though the week they come from grades them at their last price |
| 2028-06-30 | `2026-12-07-cheap-accel-forward` | `cheap-growth.ts#judgeArm` | agrees |  |
| 2028-06-30 | `2026-12-14-value1-value-score-forward` | `value/grade.ts#judge` | unclear | only for its second cell: a sector fund's close not caught in time leaves the row unlabelled for good, where waiting longer is the fuller reading |
| 2029-12-31 | `2026-12-08-picks-stocks-monthly-forward` | `top-picks.ts#monthlyRecord` | differed, mended | judged again on every pass, so a verdict could move after its day; now kept once |
| 2029-12-31 | `2026-12-20-learn2-laggard-forward` | `learn/laggard.ts#judge` | differs, not mended | lists are still written after it is judged, and the page's words are weaker than the entry's exact ones. Neither moves the verdict |
| 2029-12-31 | `2026-12-22-ratings6-lag-short-forward` | `ratings6/lag-short.server.ts#runLagShortGrade` | agrees |  |

## 3. For the owner or the integrator: the register was kept in each case

- **Two station placebos will almost certainly void their tests.** `2026-12-26-bp4-weather-settlement-day-forward` (03-01) voids when more than 7% of draws pass 2 in a half. With so few stations a real effect shared by all of them moves the draws too, so the word will most likely be VOID even if the version works. `2026-12-08-s4-extra-forecasts` has the same rule. Only an amendment before the day can change that.
- **The after-hours record can only say too few to tell.** It is judged once at 120 sessions, and its rule needs 12 months, which 120 sessions never reach.
- **Four more than algo11 knew:** the SEC filings judge existed; three other rules (the FDA run-up, the roll-clean direction, the priced-in reading) existed and nothing called them.
- **Two readings of the stance records** (weak1, weak2) need the whole-register step before any pass is told.
- **The strategy trio's joint correction** is in no code. It should not change a word while the family's first test stands at p 0.0003: that takes the first of four places, each of these needs t of 2 (p at most 0.023), and the second place allows 0.025.

## 4. A last look with too few days

The shared design said DID NOT PASS at a last look with too few days. The basketball playing-time entries say TOO FEW TO TELL. The judge now prints the entry's words, and only for entries that word it so.

## 5. Changed in what is stored or shown

No shown chance, version, or gate changes. Kept verdicts are new keys named `verdict-kept:<entry>`. Some running counts will drop a little where rows outside an entry's own terms no longer count (bet flags, value tests, buying windows). The looks route judges the three rules of section 2 that nothing called.

The looks route used to answer nothing for a whole group when one entry's rows could not be read. Now that entry is named under `failed` and the others still answer.

## 6. After the deploy

1. `GET /api/jobs?mode=looks&dry=1` answers ok and lists the eight new entries and the three uncalled ones, each with counts and no look.
2. The nightly looks step says no error for them.
3. `select key from kv where key like 'verdict-kept:%'` holds only entries already decided before the deploy. For any key that appears later, check that its entry's day or count had come.
4. The bets, options, swing and buying-window pages still show their records as filling in.
5. The next sentiment grading pass grades or waits; it does not fail.

## 7. Not verified

- Nothing was read from the live database, so how many rows each mend removes is not known.
- Sentiment rows graded before this round without a benchmark stay as they are.
- The options strike count is right from the deploy on; earlier rows may be too low.
- Where a judge "agrees", its code was read, not proved on rows, unless its own tests did so before.

## 8. Skipped as low value

The small unclear points above that cannot move a verdict; a second way to tell a smalldeals verdict (its first look is a year away); the words of pages whose judge agrees.

What the owner can now trust: a test's verdict comes from the rule written before the results, on its day, and does not change afterwards, except in the rows marked "not mended" or "unclear".

## Changelog lines

- fix: We checked the code behind 94 tests against the rules written down before they began. Where the two differed and the day had not come, most now follow the written rule, and the rest are listed.
- model: Eleven more tests now get their verdict from one place on their own day, and a verdict given by the mended tests no longer changes afterwards.
