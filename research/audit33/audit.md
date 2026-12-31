# audit33: what was registered to run and never did, and who runs it

2026-12-31. Read from the code, the switches and the entries. No result, outcome or later price of an open record was read. No outside request was made.

## The answer

The register holds 840 entries. 250 are closed. 286 are changes to a running record, or descriptions, with nothing to run. The other 304 name a day, a count or a single run:

| Who runs it | Entries |
|---|---|
| By itself (a step, a workflow or a page that keeps the count) | 166 |
| Needs a call from a person | 20 |
| Nobody: no code can do it | 5 |
| Known, not judged yet (the list in `src/lib/algo11/judges.ts`) | 60 |
| A look back at history, not run yet | 33 |
| Counted on a page, never judged on a day | 3 |
| Names a day that is not its own | 17 |

Nothing is past its date today. Two readings are due from today and have no code.

"By itself" ends with a stored answer. A person still writes the word into the ledger. Until now nothing said so when nobody did.

## 1. Due before 2027-02-20 and nobody runs it

| From | Entry | What is missing |
|---|---|---|
| 2026-12-31 | 2026-12-22-outside3-combination | No code scores it. It is due with the outside view's history, which judges itself today. Its rows are kept: nothing in the code deletes them. |
| 2026-12-31 | 2026-12-22-outside2-view-history-age-split | The same reading told apart by the age of the source. No code works it out. |
| 2027-01-12 (last 02-15) | 2026-12-25-models4-props-current-record-read | `mode=models4-check` counts the rows. Nothing works out the figures. |
| 2027-01-20 (last 02-15) | 2026-12-25-models4-weather-obs-trail-read | The same: counts only. |
| 2027-02-16 | 2026-12-02-props-model-gate | **Mended here.** Its judge was listed, but the only script that called it handed it empty chances. Four tests of player props wait for this one. |
| 2027-02-17 | 2026-12-30-kpm151-where-buys-go-wrong | The two map programs exist. Nothing hands them rows. |

## 2. Needs a call before 2027-02-20

All inside the database window, with the site's own secret.

| From | Call | For |
|---|---|---|
| 2027-01-08 | `/api/collect?only=audit1&family=e2e9&step=kept-joins` | Was a futures contract change kept by 8 January (two entries) |
| before 2027-01-14 | `/api/jobs?mode=prices-missing-on&what=controls` | Only if the counts below may use listings that have left; the entry allows it before its first day and not after |
| 2027-01-14 (last 02-28) | `/api/jobs?mode=price-after-buy-counts` | For which kinds a test may be built |
| at 20 sessions, about 2027-01-25, or 2027-02-15 | `/api/collect?only=audit1&family=e2e4&step=sessions-read` | The squeeze chart by session (three entries) |
| 2027-02-16 after 10:00 UTC | `/api/jobs?mode=props-gate-decide`, then once with `&go=1` | The props gate |

Two history readings wait for one call and name no day: `/api/bets14?mode=maker-entry` (2026-12-23-weak2-stance-maker-entry-history) and `/api/sentiment3?part=events` (2026-12-22-sentiment7-event-score-change). Neither has a stored answer in this repository. Whether either was called could not be seen from the code.

Later: gap sightings 2027-03-06, the two outside view records 2027-03-22, two stance records 2027-06-30. The full list is in `READINGS` (`src/lib/audit33/dated.ts`) and at `/api/jobs?mode=test-days`.

## 3. The guard

- `src/lib/audit33/dated.test.ts` fails when an entry that is open or only described names a day after its own and has no judge, no call and no reason. The guard before it saw only entries with a verdict to come, and only days in a few fields.
- Tried on all 840 entries. The first run named 20 that nobody had to read on that day. Each now has a reason on a short list. A change that repeats the day of the entry it names is left alone.
- No test compares a day of the register with today, so no day that goes by can turn it red. It was run with the clock 120 and 400 days ahead.
- A list of "nothing in the code reads it" may only shrink: an entry after 2026-12-31 has to bring its reader.
- The Data status page has a new line, "Tests whose day has come". A week after a day passes with no answer written down, the test is named there, in amber. It also says whether an answer is stored and only waits to be written down. Only the name of the stored answer is looked at.
- What it cannot see: a day written in words ("in the spring"), a day in a field that looks back, and a step that runs and fails. The health page watches the last.

## 4. The props gate

The rule (`decideGate`) and the chances (`examUnits`) were both written and tested. Nothing joined them. `src/lib/audit33/gate-decision.server.ts` does, and makes no choice of its own:

- Before 2027-02-16 10:00 UTC it refuses and reads nothing.
- Without `go=1` it gives counts only.
- It refuses while a week's injury report is missing, or when two reads build different chances.
- With fewer than 2,850 units it keeps nothing and prints no score. The entry then waits for week 8 of 2027.
- A decision is stored once and given back unchanged.

Then `scripts/backtest-props-gate.mjs --decision <saved answer>` writes the results file that the four waiting tests read.

## 5. The SEC readers

Three readers asked again first, after every pause, for a paper the SEC had refused. Now a refused paper steps aside: a week in the company check and the cheap stock facts, three days in the sales history. The sales history then waits and never counts the paper as missing. A refusal still pauses the whole host as before. Requests stay the same or fall. The sales history has been scored, so that reader asks nothing more unless it is started again.

Left as it is: the shared read of the SEC's ticker list in `company-fundamentals.server.ts` can still be asked first once its copy is over 30 days old.

## 6. J1, the filing times

2026-12-30-earn6-filing-reaction-right-clock is the version on the right clock, so no new entry was needed. It also settles J1's late rows by J1's own kill rule: they are not aligned, no study may read them, and J1 is never scored. `datafound=j1` now refuses. The right-clock version was run once and had too few filings. It may be run again as filings are stored: `datafound=j1-right`, about 2027-02-20, after the February reports.

The repeat rule of the filing warnings (B1, 365 days) was already in place: `firstWarnings` in `scripts/filings-score-lib.mjs`, from earn6, with its test.

## 7. Not done, and not verified

- Nothing was run on the live site. The props gate step was tried on made-up games only.
- Whether each switch is on was taken from the code and the integrator's notes.
- The hours of the daily closes (`/api/jobs?clock=closes`) need a week of data: read it about 2027-01-07.
- No record for currency ranges around the end of the day: no page would use it yet.
- The five readings without code were not built. They are in the next brief.

## Changelog lines

- fix: The test of our player props model can now be decided on its day, 16 February 2027. The step that puts its rule and its chances together was missing, and four other tests wait for it.
- feature: The Data status page names every test whose day passed a week ago without a written answer.
- fix: Every test on this site that names a day now has a judge, a call or a stated reason. Five readings still have no program, and the list says which.
- fix: When the SEC refuses one paper, our readers of company facts, cheap stocks and sales history set it aside instead of asking for it first each time.

## 8. The full table

The 304 entries that are still open, or are only described, and that name a day, a count or a single run. In order of their day. "By itself" means a step or a workflow runs it. The word itself is still written into the ledger by a person.

| Entry | Day | Who | How |
|---|---|---|---|
| 2026-12-12-bet-outside-view-history | 2026-12-31 | by itself | bet-outside/view.server.ts#judgeViewTests |
| 2026-12-22-outside2-view-history-age-split | 2026-12-31 | nobody runs it | The outside view's history told apart by the age of its source. No code works it out. |
| 2026-12-22-outside3-combination | 2026-12-31 | nobody runs it | Scored once beside the outside view's history. No code scores it. |
| 2026-12-25-e2e6-futures-rolls-kept-joined | 2027-01-08 | needs a call | /api/collect?only=audit1&family=e2e9&step=kept-joins |
| 2026-12-26-e2e9-futures-tab-kept-rolls-direction | 2027-01-08 | needs a call | /api/collect?only=audit1&family=e2e9&step=kept-joins |
| 2026-12-27-bp9-props-late-news-worth-forward | 2027-01-08, 2027-01-15, 2027-02-17 | by itself | night step, mode=looks |
| 2026-12-25-models4-props-current-record-read | 2027-01-12 to 2027-02-15 | nobody runs it | no route works out its figures |
| 2026-12-27-bp8-props-role-questionable-forward | 2027-01-13, 2027-01-28, 2027-02-17 | by itself | night step, mode=looks |
| 2026-12-31-algo34-price-after-buy-counts | 2027-01-14 to 2027-02-28 | needs a call | /api/jobs?mode=price-after-buy-counts |
| 2026-12-27-src7-weather-more-stations-nbm-forward | 2027-01-18, 2027-02-08, 2027-03-01 | by itself | night step, mode=looks |
| 2026-12-25-models4-weather-obs-trail-read | 2027-01-20 to 2027-02-15 | nobody runs it | no route works out its figure |
| 2026-12-27-algo3-clv-leads-weather-forward | 2027-01-20, 2027-02-10, 2027-03-03 | by itself | night step, mode=looks |
| 2026-12-27-algo3-clv-leads-props-forward | 2027-01-27, 2027-02-24 | by itself | night step, mode=looks |
| 2026-12-27-algo4-clv-v2-props-last-price-forward | 2027-01-30, 2027-02-24 | by itself | night step, mode=looks |
| 2026-12-08-nfl-injury-benefit-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-23-models8-challengers-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-24-models1-weather-nws-blend-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-24-weak3-props-stat-recalibrated-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-24-weak3-weather-sharpened-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-24-weak4-props-injury-news-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-24-weak4-weather-observed-today-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-25-e2e4-squeeze-chart-by-session | 2027-02-15 | needs a call | /api/collect?only=audit1&family=e2e4&step=sessions-read |
| 2026-12-25-e2e6-squeeze-rvol2-by-session | 2027-02-15 | needs a call | /api/collect?only=audit1&family=e2e4&step=sessions-read |
| 2026-12-25-models2-injury-report-pre-kickoff-read | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-25-models3-props-injury-late-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-25-models5-props-injury-team-week-forward | 2027-02-15 | by itself | night step, mode=looks |
| 2026-12-26-sig14-sessions-read-v1-stocks | 2027-02-15 | needs a call | /api/collect?only=audit1&family=e2e4&step=sessions-read |
| 2026-12-02-props-model-gate | 2027-02-16 | needs a call | /api/jobs?mode=props-gate-decide |
| 2026-12-25-src4-sleeper-props-pre-kickoff-forward | 2027-02-16 | by itself | night step, mode=looks |
| 2026-12-26-bp2-props-role-forward | 2027-02-16 | by itself | night step, mode=looks |
| 2026-12-26-bp3-props-book-forward | 2027-02-16 | by itself | night step, mode=looks |
| 2026-12-26-bp3-props-book-v2-forward | 2027-02-16 | by itself | night step, mode=looks |
| 2026-12-26-bp3-props-count-forward | 2027-02-16 | by itself | night step, mode=looks |
| 2026-12-28-algo6-props-shape-forward | 2027-02-17, 2027-11-17, 2028-02-16 | by itself | night step, mode=looks |
| 2026-12-28-bp13-props-after-fees-forward | 2027-02-17, 2027-11-17, 2028-02-16 | by itself | night step, mode=looks |
| 2026-12-30-kpm151-where-buys-go-wrong | 2027-02-17 | nobody runs it | Player props first, weather from 2027-03-31, the rest from 2027-06-30. The two map programs exist; nothing hands them rows. |
| 2026-12-27-algo2-learning-rule-forward | 2027-02-20 | by itself | night step, mode=looks |
| 2026-12-26-e2e9-roll-clean-roll-day-raw-step | 2027-02-26 | needs a call | /api/collect?only=audit1&family=e2e9&step=kept-joins |
| 2026-12-25-models3-weather-voices-ensemble-forward | 2027-02-28 | by itself | night step, mode=looks |
| 2026-12-26-bp4-weather-settlement-day-forward | 2027-03-01 | by itself | night step, mode=looks |
| 2026-12-27-algo4-conformal-weather-coverage-forward | 2027-03-03 | by itself | night step, mode=looks |
| 2026-12-06-h10-gap-sightings | 2027-03-06 | needs a call | /api/collect?only=audit23&step=rules |
| 2026-12-07-crypto-orderflow-forward | 2027-03-07 | by itself | coin-flow-forward.ts#judgeNow |
| 2026-12-26-bp5-weather-nbm-centre-forward | 2027-03-15 | by itself | night step, mode=looks |
| 2026-12-22-outside1-ladder-forward | 2027-03-22 | needs a call | /api/jobs?outside1=forward |
| 2026-12-22-outside3-disagreement | 2027-03-22 | needs a call | /api/jobs?outside3=record |
| 2026-12-02-weather-forward-nbm | 2027-03-31 | by itself | weather-forward.ts#forwardRecord |
| 2026-12-07-sec-fundamentals-history | 2027-03-31 | by itself | sec-history.ts#scoreSecHistory |
| 2026-12-08-s4-extra-forecasts | 2027-03-31 | by itself | night step, mode=looks |
| 2026-12-09-unlock-tomorrow-forecast | 2027-03-31 | by itself | night step, mode=looks |
| 2026-12-14-media5-lean-next-move | 2027-03-31 | by itself | night step, mode=looks |
| 2026-12-24-models2-weather-voices-station-shift-forward | 2027-03-31 | by itself | night step, mode=looks |
| 2026-12-28-algo5-weather-which-model-forward | 2027-03-31, 2027-06-30, 2027-09-30, 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-28-algo5-weather-width-forward | 2027-03-31, 2027-06-30, 2027-09-30, 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-28-algo6-weather-joint-forward | 2027-03-31, 2027-06-30, 2027-09-30, 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-28-algo9-weather-morning-after-fees-forward | 2027-03-31, 2027-06-30, 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-28-algo9-weather-morning-forward | 2027-03-31, 2027-06-30 | by itself | night step, mode=looks |
| 2026-12-28-bp13-weather-after-fees-forward | 2027-03-31, 2027-06-30, 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-14-weather-correction-cli-forward | 2027-04-07 | by itself | night step, mode=looks |
| 2026-12-30-kpm158-coins-own-chance-forward | 2027-04-20, 2027-07-20, 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-30-algo29-before-start-nhl-forward | 2027-05-01 | by itself | night step, mode=looks |
| 2026-12-30-algo29-score-buys-nhl-forward | 2027-05-01 | by itself | night step, mode=looks |
| 2026-12-31-kpm166-game-lines-forward | 2027-05-15, 2027-09-15, 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-06-cross-venue-lead-lag | 2027-06-30 | by itself | bets-strategy.ts#leadStatus |
| 2026-12-06-large-trade-imbalance | 2027-06-30 | by itself | bets-strategy.ts#flowStatus |
| 2026-12-06-paper-market-making | 2027-06-30 | by itself | bets-strategy.ts#mmStatus |
| 2026-12-07-crypto-drivers-forward | 2027-06-30 | known: not judged | reason 2 |
| 2026-12-08-bet-media-forward | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-08-bm-flags-crypto-forward | 2027-06-30 | by itself | bet-models/record.ts#familyRecord |
| 2026-12-08-bm-flags-econ-forward | 2027-06-30 | by itself | bet-models/record.ts#familyRecord |
| 2026-12-08-bm-flags-fed-forward | 2027-06-30 | by itself | bet-models/record.ts#familyRecord |
| 2026-12-08-bm-flags-sports-forward | 2027-06-30 | by itself | bet-models/record.ts#familyRecord |
| 2026-12-08-bm-flags-weather-forward | 2027-06-30 | by itself | bet-models/record.ts#familyRecord |
| 2026-12-08-favourite-longshot-bands-forward | 2027-06-30 | by itself | bet-value.ts#testA |
| 2026-12-08-late-favourite-drift-forward | 2027-06-30 | by itself | bet-value.ts#testC |
| 2026-12-08-picks-bets-forward | 2027-06-30 | by itself | top-picks.ts#betsRecord |
| 2026-12-08-s4-nbm-percentiles | 2027-06-30 | known: not judged | reason 9 |
| 2026-12-08-s4-weather-observed-in-reference | 2027-06-30 | known: not judged | reason 9 |
| 2026-12-08-sig-01-weather-prob-vs-price | 2027-06-30 | known: not judged | reason 9 |
| 2026-12-08-sig-13-weather-intraday-observed | 2027-06-30 | known: not judged | reason 9 |
| 2026-12-09-bet-media-forward-v2 | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-12-bestbets-divergence-forward | 2027-06-30 | by itself | best-bets-record.ts#reasonRecords |
| 2026-12-12-bestbets-lockin-forward | 2027-06-30 | by itself | best-bets-record.ts#reasonRecords |
| 2026-12-12-bestbets-model-forward | 2027-06-30 | by itself | best-bets-record.ts#reasonRecords |
| 2026-12-12-bestbets-outside-forward | 2027-06-30 | by itself | best-bets-record.ts#reasonRecords |
| 2026-12-12-bestbets-saving-forward | 2027-06-30 | by itself | best-bets-record.ts#reasonRecords |
| 2026-12-12-bet-outside-view-forward | 2027-06-30 | by itself | bet-outside/view.server.ts#judgeViewTests |
| 2026-12-12-sentiment3-expert-blend-forward | 2027-06-30 | by itself | sentiment3-day.ts#tallyS3 |
| 2026-12-12-sentiment3-media-score-forward | 2027-06-30 | by itself | sentiment3-day.ts#tallyS3 |
| 2026-12-13-bet-media-forward-v3 | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-13-sentiment3-analyst-trend-forward | 2027-06-30 | by itself | sentiment3-day.ts#tallyS3 |
| 2026-12-13-sentiment3-disagreement-forward | 2027-06-30 | by itself | sentiment3-day.ts#tallyS3 |
| 2026-12-13-sentiment3-priced-in-forward | 2027-06-30 | by itself | night step, mode=looks |
| 2026-12-14-bet-media-forward-v4 | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-14-bet-media-forward-v5 | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-14-bet-media-forward-v6 | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-14-bets5-verdict-forward | 2027-06-30 | by itself | bet-verdict.ts#verdictRecord |
| 2026-12-14-learn1-wl-model-forward | 2027-06-30 | by itself | learn/wl-forward.ts#judgeWl |
| 2026-12-14-media6-entity-features-forward | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-14-sentiment4-asset-ic | 2027-06-30 | known: not judged | reason 5 |
| 2026-12-14-sentiment4-bet-gap | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-14-sentiment4-bet-leadlag | 2027-06-30 | known: not judged | reason 6 |
| 2026-12-14-sentiment4-event-study | 2027-06-30 | known: not judged | reason 5 |
| 2026-12-14-sentiment4-mood-calibration | 2027-06-30 | known: not judged | reason 10 |
| 2026-12-14-signals1-indicator-rule-forward | 2027-06-30 | by itself | signals/forward.ts#judge |
| 2026-12-19-bets6-ladder-forward | 2027-06-30 | by itself | bets6.ts#ladderRecord |
| 2026-12-20-bets8-history-v2-forward | 2027-06-30 | by itself | bets8.ts#forwardRecord |
| 2026-12-20-bets8-time-decay-forward | 2027-06-30 | by itself | bets8.ts#forwardRecord |
| 2026-12-20-screener2-wide-indicator-forward | 2027-06-30 | by itself | screener-forward.ts#judge |
| 2026-12-20-screener3-opportunities-forward | 2027-06-30 | by itself | screener-opps.ts#summariseOpps |
| 2026-12-21-screener4-best-buys-forward | 2027-06-30 | by itself | screener-best.ts#judgeBest |
| 2026-12-21-signals1-indicator-forward | 2027-06-30 | known: not judged | reason 10 |
| 2026-12-22-ratings4-buy-challengers-forward | 2027-06-30 | needs a call | ratings4/challengers.ts#cellReport |
| 2026-12-22-sentiment7-live-record | 2027-06-30 | by itself | sentiment7/live.ts#liveTally |
| 2026-12-23-bets14-stance-first-seen-forward | 2027-06-30 | by itself | bets14/stance-edge.ts#scoreAll |
| 2026-12-23-models8-wl-chance-shrunk-forward | 2027-06-30 | known: not judged | reason 2 |
| 2026-12-23-weak1-stance-fast-entry-forward | 2027-06-30 | needs a call | /api/bets14?mode=fast-entry&part=forward |
| 2026-12-23-weak2-stance-maker-entry-forward | 2027-06-30 | needs a call | /api/bets14?mode=maker-entry&part=forward |
| 2026-12-24-weak4-gas-rbob-forward | 2027-06-30 | known: not judged | reason 1 |
| 2026-12-24-weak4-rain-month-forward | 2027-06-30 | known: not judged | reason 1 |
| 2026-12-24-weak7-rain-month-normals-forward | 2027-06-30 | known: not judged | reason 1 |
| 2026-12-26-bp4-btc15-exchange-quote-forward | 2027-06-30 | by itself | night step, mode=looks |
| 2026-12-30-kpm156-outside-view-v2-forward | 2027-06-30 | by itself | kpm156/record.ts#gradeMarks |
| 2026-12-31-card7-nba-before-start-forward | 2027-07-01 | by itself | night step, mode=looks |
| 2026-12-31-kpm157-shown-buys-forward | 2027-07-01 | by itself | night step, mode=looks |
| 2026-12-31-kpm159-practice-cards-forward | 2027-07-01 | by itself | night step, mode=looks |
| 2026-12-31-card5-btc15-after-fees-forward | 2027-07-08 | by itself | night step, mode=looks |
| 2026-12-07-unusual-clusters-forward | 2027-09-30 | by itself | options-tests.ts#tallyClusters |
| 2026-12-08-s4-eia-retail-gasoline | 2027-09-30 | known: not judged | reason 9 |
| 2026-12-08-sig-05-sportsbook-consensus-vs-exchange | 2027-09-30 | known: not judged | reason 9 |
| 2026-12-13-catalysts4-explode-next-forward | 2027-09-30 | by itself | night step, mode=looks |
| 2026-12-21-signals1-best-buys-formula-challenger | 2027-09-30 | known: not judged | reason 6 |
| 2026-12-02-options-unusual-forward | 2027-10-10 | known: not judged | reason 2 |
| 2026-12-02-cheap-growth-forward | 2027-12-31 | by itself | cheap-growth.ts#judgeArm |
| 2026-12-02-gas-weekly-3day | 2027-12-31 | by itself | exam-ledger.ts#scoreExam |
| 2026-12-02-mortgage-treasury-conditional | 2027-12-31 | by itself | exam-ledger.ts#scoreExam |
| 2026-12-06-explosive-board-forward | 2027-12-31 | by itself | explosive-board.ts#boardTally |
| 2026-12-06-explosive-h2-dtc-catalyst-rvol-forward | 2027-12-31 | known: not judged | reason 3 |
| 2026-12-06-explosive-h3-otm-calls-forward | 2027-12-31 | known: not judged | reason 3 |
| 2026-12-06-explosive-h4-dealer-delta-forward | 2027-12-31 | known: not judged | reason 3 |
| 2026-12-06-explosive-h5-gap-rvol-5min-forward | 2027-12-31 | known: not judged | reason 3 |
| 2026-12-06-sentiment-agreement-forward | 2027-12-31 | by itself | sentiment.ts#sentimentTally |
| 2026-12-07-after-hours-forward | 2027-12-31 | by itself | after-hours.server.ts#gradeAfterHours |
| 2026-12-07-attention-accel-forward | 2027-12-31 | by itself | sentiment-v2.ts#v2Tallies |
| 2026-12-07-big-calls-forward | 2027-12-31 | by itself | options-flow.ts#flowTally |
| 2026-12-07-buying-windows-forward | 2027-12-31 | by itself | buying-windows.ts#tallyOf |
| 2026-12-07-buying-windows-tiers-forward | 2027-12-31 | by itself | buying-windows.ts#recordOf |
| 2026-12-07-catalyst-size-forward | 2027-12-31 | by itself | catalyst-size.ts#forwardTally |
| 2026-12-07-catalyst-window-forward | 2027-12-31 | by itself | catalyst-window.ts#windowTally |
| 2026-12-07-commodity-shock-headlines-forward | 2027-12-31 | by itself | supply-shock.ts#recordTally |
| 2026-12-07-congress-trades-forward | 2027-12-31 | known: not judged | reason 6 |
| 2026-12-07-crypto-dev-forward | 2027-12-31 | by itself | crypto-dev.ts#horizonStats |
| 2026-12-07-dfs-projection-vs-salary-forward | 2027-12-31 | by itself | dfs.ts#sportVerdict |
| 2026-12-07-drivers-ensemble-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-07-drivers-readings-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-07-explosive-direction-commodity-forward | 2027-12-31 | known: not judged | reason 2 |
| 2026-12-07-headline-tone-v2-forward | 2027-12-31 | by itself | sentiment-v2.ts#v2Tallies |
| 2026-12-07-news-press-events-forward | 2027-12-31 | known: not judged | reason 4 |
| 2026-12-07-options-gex-range-forward | 2027-12-31 | by itself | options-tests.ts#tallyGex |
| 2026-12-07-options-ivrank-forward | 2027-12-31 | by itself | options-tests.ts#tallyIvRank |
| 2026-12-07-options-skew-forward | 2027-12-31 | by itself | options-tests.ts#tallySkew |
| 2026-12-07-options-unusual-strikes-forward | 2027-12-31 | by itself | options-tests.ts#tallyStrikes |
| 2026-12-07-pm-source-vs-mid-forward | 2027-12-31 | by itself | pm-edge.ts#scoreForward |
| 2026-12-07-squeeze-v2-forward | 2027-12-31 | by itself | squeeze-v2.ts#v2Tally |
| 2026-12-07-squeeze-watch-forward | 2027-12-31 | by itself | squeeze.ts#watchTally |
| 2026-12-08-catalyst-size-vs-implied-forward | 2027-12-31 | known: not judged | reason 9 |
| 2026-12-08-coverage-spike-forward | 2027-12-31 | by itself | bets13/coverage-grade.ts#coverageTally |
| 2026-12-08-explosive-board-forward-v2 | 2027-12-31 | by itself | explosive-board.ts#boardTally |
| 2026-12-08-explosive4-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-08-explosive4-implied-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-08-kalshi-dear-maker-tapes-forward | 2027-12-31 | by itself | bets13/maker.ts#makerStatus |
| 2026-12-08-picks-coins-forward | 2027-12-31 | by itself | top-picks.ts#listRecord |
| 2026-12-08-picks-movers-forward | 2027-12-31 | by itself | top-picks.ts#listRecord |
| 2026-12-08-revgrowth-forward | 2027-12-31 | by itself | revgrowth-forward.ts#forwardTally |
| 2026-12-08-sig-07-earnings-realized-vs-implied | 2027-12-31 | known: not judged | reason 9 |
| 2026-12-08-sig-08-longshot-by-category-horizon | 2027-12-31 | known: not judged | reason 9 |
| 2026-12-08-sig-23-crypto-threshold-options-implied | 2027-12-31 | known: not judged | reason 9 |
| 2026-12-08-squeeze-v3-forward | 2027-12-31 | by itself | squeeze-v3.ts#v3Tally |
| 2026-12-08-sw2-ensemble-forward | 2027-12-31 | by itself | swing2-live.ts#tally2 |
| 2026-12-08-swing-scores-vs-implied-forward | 2027-12-31 | known: not judged | reason 10 |
| 2026-12-08-swing-setups-forward | 2027-12-31 | by itself | swing.ts#tallyOf |
| 2026-12-12-confluence-forward | 2027-12-31 | by itself | evidence.ts#tallyOf |
| 2026-12-12-explosive-top10-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-12-shortage-producers-forward | 2027-12-31 | by itself | commodity-companies.ts#producerTally |
| 2026-12-12-shortage-tightness-forward | 2027-12-31 | by itself | shortage-grade.ts#gradeTightness |
| 2026-12-12-sw2-ensemble-forward-v2 | 2027-12-31 | by itself | swing2-v2.ts#tally2v2 |
| 2026-12-13-explosive-fuel-spark-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-13-under10-setup-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-14-catalysts5-calendar-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-14-explosive-closes-only | 2027-12-31 | by itself | explosive-closes.ts#closesTally |
| 2026-12-14-filings-d1-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-14-filings-f1-tone | 2027-12-31 | known: not judged | reason 7 |
| 2026-12-14-m6-commodity-direction-roll-clean-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-14-m9-sw2-ensemble-vol-companion | 2027-12-31 | known: not judged | reason 10 |
| 2026-12-14-smalldeals-forward | 2027-12-31 | by itself | smalldeals/forward.server.ts#judgeForward |
| 2026-12-20-media7-pdufa-runup-forward | 2027-12-31 | by itself | night step, mode=looks |
| 2026-12-22-ratings5-insider-cluster-forward | 2027-12-31 | needs a call | /api/jobs?mode=ratings6-insider-grade |
| 2026-12-24-sig4-si-change-forward | 2027-12-31 | by itself | sig4/si-change.ts#judgeSiChange |
| 2026-12-25-src2-cflmi-unemployment-chance-forward | 2027-12-31 | known: not judged | reason 2 |
| 2026-12-28-buys13-steady-buy-forward | 2027-12-31, 2028-07-31, 2029-01-31 | known: not judged | reason 2 |
| 2026-12-29-sig23-coins-page-reading-record | 2027-12-31 | needs a call | /api/jobs?mode=sig23-describe |
| 2026-12-29-sig23-commodities-page-reading-record | 2027-12-31 | needs a call | /api/jobs?mode=sig23-describe |
| 2026-12-29-sig23-currencies-page-reading-record | 2027-12-31 | needs a call | /api/jobs?mode=sig23-describe |
| 2026-12-31-card1-coin-cards-forward | 2028-01-08 | by itself | night step, mode=looks |
| 2026-12-31-card13-weather-cards-forward | 2028-01-08 | by itself | night step, mode=looks |
| 2026-12-31-card13-weather-high-forward | 2028-01-08 | by itself | night step, mode=looks |
| 2026-12-06-nfl-game-anchored-forward | 2028-01-10 | known: not judged | reason 2 |
| 2026-12-21-accuracy2-nfl-closing-line-value | 2028-01-10 | known: not judged | reason 2 |
| 2026-12-21-bets11-nfl-exchange-closing-line | 2028-01-10 | known: not judged | reason 2 |
| 2026-12-30-earn-filings-readings-forward-right-clock | 2028-01-18 | by itself | night step, mode=looks |
| 2026-12-02-exploder-score-forward | 2028-01-31 | by itself | exploder-forward.ts#forwardTally |
| 2026-12-07-explosive-v2-forward | 2028-01-31 | by itself | explosive-v2-forward.ts#v2ForwardTally |
| 2026-12-08-s4-cfb-reference | 2028-01-31 | known: not judged | reason 9 |
| 2026-12-08-s4-global-temperature | 2028-01-31 | known: not judged | reason 9 |
| 2026-12-27-buys1-strict-buy-forward | 2028-01-31, 2029-01-31, 2030-01-31 | known: not judged | reason 2 |
| 2026-12-28-buys8-strict-buy-stopped-forward | 2028-01-31, 2029-01-31, 2030-01-31 | known: not judged | reason 2 |
| 2026-12-30-algo29-before-start-nfl-forward | 2028-02-20 | by itself | night step, mode=looks |
| 2026-12-30-algo29-score-buys-nfl-forward | 2028-02-20 | by itself | night step, mode=looks |
| 2026-12-06-explosive-h8-crypto-flush-forward | 2028-06-30 | known: not judged | reason 3 |
| 2026-12-07-cheap-accel-forward | 2028-06-30 | by itself | cheap-growth.ts#judgeArm |
| 2026-12-12-congress-lean-forward | 2028-06-30 | known: not judged | reason 2 |
| 2026-12-14-value1-value-score-forward | 2028-06-30 | by itself | value/grade.ts#judge |
| 2026-12-31-card7-nba-cards-forward | 2028-07-01 | by itself | night step, mode=looks |
| 2026-12-31-card2-line-cards-forward | 2028-07-08 | by itself | night step, mode=looks |
| 2026-12-12-dividend-safety-cut-forward | 2028-07-15 | known: not judged | reason 8 |
| 2026-12-12-dividend-portfolios-forward | 2028-08-15 | known: not judged | reason 8 |
| 2026-12-31-card10-mlb-before-start-forward | 2028-11-20 | by itself | night step, mode=looks |
| 2026-12-08-sig-06-iv-spread | 2028-12-31 | known: not judged | reason 9 |
| 2026-12-26-models9-gtemp-ytd-forward | 2029-03-31 | known: not judged | reason 1 |
| 2026-12-27-models10-gtemp-rule-line-forward | 2029-03-31 | known: not judged | reason 1 |
| 2026-12-07-history-signals-forward | 2029-12-31 | known: not judged | reason 2 |
| 2026-12-08-picks-stocks-monthly-forward | 2029-12-31 | by itself | top-picks.ts#monthlyRecord |
| 2026-12-08-sig-16-implied-borrow | 2029-12-31 | known: not judged | reason 9 |
| 2026-12-20-learn2-laggard-forward | 2029-12-31 | by itself | learn/laggard.ts#judge |
| 2026-12-22-ratings6-lag-short-forward | 2029-12-31 | needs a call | /api/jobs?mode=ratings6-lag-short-grade |
| 2026-12-28-buys7-ten-fastest-forward-60 | 2029-12-31, 2032-01-31, 2034-01-31 | known: not judged | reason 2 |
| 2026-12-28-buys7-ten-fastest-forward-120 | 2031-06-30, 2033-01-31, 2035-01-31 | known: not judged | reason 2 |
| 2026-12-02-our-pick-rule | no day | history not run | - |
| 2026-12-02-outside-forward | at 100 settled blocks a source | by itself | outside-ledger.ts#verdictOf |
| 2026-12-02-props-sportsbook-line | at 1500 matched units | needs a call | props-book-line.ts#decideBook |
| 2026-12-05-breakout-rules-forward | at 200 flagged rows a rule over 6 months | by itself | breakout-forward.ts#keepJudged |
| 2026-12-05-nfl-game-model-forward | at 400 graded games | count only | nfl-data.ts, shown on NFL |
| 2026-12-07-nfl-role-news-forward | at 150 graded events | by itself | night step, mode=looks |
| 2026-12-07-props-usage-matchup-forward | at 400 graded agreeing units | by itself | night step, mode=looks |
| 2026-12-07-sports-exchange-favourites-forward | at 30 graded games a price band | count only | sports-slate.server.ts; a record, never judged |
| 2026-12-08-revgrowth-extras-history | no day | history not run | - |
| 2026-12-08-sig-10-earnings-announcement-premium | no day | history not run | - |
| 2026-12-08-sig-11-opportunistic-insider-buys | no day | history not run | - |
| 2026-12-08-sig-14-weekly-industry-adj-reversal | no day | history not run | - |
| 2026-12-08-sig-21-stress-conditioned-ranges | no day | history not run | - |
| 2026-12-08-sig-24-dividend-initiations | no day | history not run | - |
| 2026-12-08-survivor-free-rules-history | no day | history not run | - |
| 2026-12-09-tiingo-explosive4-bars-survivor-audit | no day | history not run | - |
| 2026-12-09-tiingo-rule-sweep-sample | no day | history not run | - |
| 2026-12-12-m5-btc15-forward | at 1000 graded windows | by itself | chance-record.ts#scoreBtc |
| 2026-12-12-m5-chance-table-forward | at 20 sessions (300 rows) | by itself | chance-table.ts#scoreTableForward |
| 2026-12-12-m5-conformal-stocks-forward | at 12 graded weeks | by itself | range-record.ts#modelRecord |
| 2026-12-12-m5-shown-ranges-forward | at 60 graded ranges a model, over 12 periods | by itself | range-record.ts#modelRecord |
| 2026-12-13-m5-conformal-assets-forward | at 120 graded ranges a horizon, over 12 weeks | by itself | range-record.ts#modelRecord |
| 2026-12-13-m5-drawer-horizons-forward | at 20 sessions (300 rows) | by itself | chance-table.ts#scoreTableForward |
| 2026-12-13-m5-stage-b-forward | at 20 origin weeks | by itself | stage-b-record.ts#scoreVolForward |
| 2026-12-13-m5-vol-forward-pages | at 300 graded rows a horizon | by itself | stage-b-record.ts#scoreVolForward |
| 2026-12-14-catalysts5-explosion-precursors-history | 2027-01-02 | history not run | - |
| 2026-12-14-catalysts5-setup-lift-history | no day | history not run | - |
| 2026-12-14-commodity-producer-next-day | no day | history not run | - |
| 2026-12-14-filings-a1-lazy-prices-daily | no day | history not run | - |
| 2026-12-14-filings-a2-lazy-prices-long | no day | history not run | - |
| 2026-12-14-filings-b1-event-flags | no day | history not run | - |
| 2026-12-14-filings-b2-guidance | no day | history not run | - |
| 2026-12-14-filings-c1-fundamental-sorts | no day | history not run | - |
| 2026-12-14-index-yield-range-coverage | no day | history not run | - |
| 2026-12-14-learn1-wl-model-history-spy-addendum | no day | history not run | - |
| 2026-12-14-learn1-wl-model-history-spy-addendum-2 | no day | history not run | - |
| 2026-12-14-m7-cheap-arms-survivor-free | at 1200 names in the research store, 150 of them delisted | count only | tiingo-research.server.ts |
| 2026-12-14-m9-catalysts5-vol-companion | no day | history not run | - |
| 2026-12-14-m9-live-vs-history-read | 2027-06-30 | not its day | reason 4 |
| 2026-12-19-learn1-wl-challenger-b-survivorship | no day | history not run | - |
| 2026-12-19-learn1-wl-promotion-rule | no day | history not run | - |
| 2026-12-21-audit1-dividend-marks-impossible-excluded | no day | history not run | - |
| 2026-12-21-formulas1-cboe-sessions-calendar | 2026-12-28 | history not run | - |
| 2026-12-21-formulas1-sentiment4-session-close | no day | history not run | - |
| 2026-12-21-ratings2-scan-stock-label-closes | 2026-12-22, 2027-01-04 | not its day | reason 1 |
| 2026-12-22-bets13-kalshi-dear-maker-recorder-rules | no day | history not run | - |
| 2026-12-22-sentiment5-inputs-fresh-and-matched | 2027-01-29 | not its day | reason 2 |
| 2026-12-22-sentiment7-corpus-pool-widened | 2026-12-29 | not its day | reason 2 |
| 2026-12-22-sentiment7-event-score-change | no day | history not run | - |
| 2026-12-22-sentiment7-no-lean-and-v3 | 2026-12-23, 2027-01-20 | not its day | reason 2 |
| 2026-12-23-bets14-stance-model-key-amendment | 2026-12-24 | not its day | reason 1 |
| 2026-12-23-weak2-stance-maker-entry-history | no day | history not run | - |
| 2026-12-24-sig8-first-one-class-records-read | 2026-12-25 | not its day | reason 5 |
| 2026-12-25-audit24-bars-b2-proposal | no day | history not run | - |
| 2026-12-25-sig13-blank-check-trust-band | 2026-12-26 | not its day | reason 1 |
| 2026-12-25-src4-props-gate-archive-amendment | 2027-02-01 | not its day | reason 3 |
| 2026-12-27-algo4-clv-censoring-read | 2026-12-28 | not its day | reason 5 |
| 2026-12-27-algo4-conformal-intervals-read | 2026-12-28 | not its day | reason 5 |
| 2026-12-27-buys2-quality-value-buy | no day | history not run | - |
| 2026-12-28-algo5-stock-records-watch-read | 2026-12-31, 2027-01-04 | not its day | reason 5 |
| 2026-12-28-algo7-weather-family-one-count | 2027-02-15 | not its day | reason 4 |
| 2026-12-28-bp13-buy-gate-map-read | 2027-12-31 | not its day | reason 3 |
| 2026-12-29-algo22-catalysts-calendar-rows | 2026-12-30 | not its day | reason 3 |
| 2026-12-29-tests2-strict-buy-written-on-time | 2027-01-04 | not its day | reason 1 |
| 2026-12-30-cause2-what-was-left | no day | history not run | - |
| 2026-12-30-earn5-filings-forward-judge-rows | 2027-12-30, 2028-01-14 | not its day | reason 4 |
| 2026-12-31-card8-nfl-before-start-forward | no day | by itself | night step, mode=looks |

"Known: not judged", by reason:

1. Rows are kept with counters only (weak4, weak7, models9, models10 checks); no code gives the verdict its rule asks for. Low counts a month, so the dates are far off.
2. The code that writes its rows names it, and some have a grader or a running tally; no function that says pass or fail on its day was found.
3. Its tally says decided at the count and gives the Fisher p, but never HOLDS or FAILS, and nothing makes it decide on 2027-12-31 (h8: 2028-06-30).
4. Its tally judges at 100 rows a kind, but its caller never hands it the day, so a kind short of 100 would not be judged on 2027-12-31.
5. Its cells give a word as soon as they have enough sessions, not once on 2027-06-30, and do not stop at records written by 2027-05-31.
6. The module its rows come from names it; no function that scores this entry was found.
7. Its scorer is meant to run in Actions at the judging day (scripts/filings-score.mjs is the history's scorer); no script names this entry yet.
8. Due 2028: the scores are shown as untested and kept; the scorer against later dividend cuts and returns is not written.
9. Named only in a list of tests or sources (signals/registry, sources4/catalog, bet-models/types, pm-edge); no scorer was found in the code.
10. No code names it at all: neither a writer nor a scorer was found, so it may hold no rows. Check that before its date.

"Not its day", by reason:

1. The day its rows, its code or its first list begins, not a day it is read on.
2. The day a stopped source or an old row drops out of a moving window, or a fallback that was not needed.
3. An example, a forecast or a count that ends on that day; nothing is read then.
4. The day of another test, which has a judge of its own.
5. Read already; the day is the end of the rows it read, or the day they were written.
