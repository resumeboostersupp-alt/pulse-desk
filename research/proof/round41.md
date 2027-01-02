# proof41: can each open test still answer?

## 1. The sorting rule, written before any count was read (2 January 2027)

The rule is code: `src/lib/proof41/rule.ts`. In words, for every open entry, in this order:

0. **Not a running question.** An entry that only says how rows are read or written, or a study of past days nobody has run, is kept out of the six sorts and counted beside them.
1. **Does not collect.** No row though ten days have gone by since the first could exist, or no new row for 10 days (45 for a monthly record). A closed season is no fault.
2. **No judge.** Nothing in the code gives its answer, and no person's step is named for it.
3. **Double of another.** Same question, same rows, same days as another open entry, named by hand.
4. **Cannot answer by its day.** At the present pace it ends below the least number its own entry asks. Within a fifth of that number it is marked "tight".
5. **Only a large effect.** It gets its number, but the smallest true effect it finds 8 times in 10 is larger than one an honest person could hope for.
6. **Will answer.** The rest. "Answer" means yes or no by its own bar, not "yes".

Where neither a count nor a planned pace is known the word is "not counted", never "will answer".

What may be hoped for, and the scatter of one case, were fixed now and stand in the file with their source: 4 cents a $1 share for bets; the size left in our best weather idea for chances; 1 point over 20 sessions for stock lists; 0.03 for a rank; 5 points for a hit share or a range. Cases that overlap are not counted twice: 60 sessions of a 20-session hold are three cases.

Two inputs were settled after the rule, and change no line of it: a sport's closed months are taken out of the time left, and an entry whose rows are not its cases (a month's list, a flag) is counted in its cases.

Two inputs were settled after the rule, and change no line of it: a sport's closed months are taken out of the time left, and an entry whose rows are not its cases (a month's list, a flag) is counted in its cases.

## 2. The answer

The register holds 880 entries. **355 are open.** 90 of them only say how data is read, and 23 are studies of past days nobody has run. **242 are running questions.** 19 closed entries still have a day ahead and are listed apart.

| Sort | Tests |
|---|---|
| will answer | 20 |
| only a large effect | 100 |
| cannot answer by its day | 12 |
| does not collect | 13 |
| double of another | 9 |
| no judge | 31 |
| not counted | 57 |
| all | 242 |

| Kind | will answer | only a large effect | cannot answer by its day | does not collect | double of another | no judge | not counted | All |
|---|---|---|---|---|---|---|---|---|
| bet | 7 | 2 | 0 | 3 | 2 | 2 | 28 | 44 |
| coin | 0 | 8 | 1 | 0 | 0 | 2 | 2 | 13 |
| commodity | 0 | 3 | 0 | 0 | 0 | 1 | 4 | 8 |
| fund or currency | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| options | 0 | 1 | 0 | 6 | 0 | 5 | 3 | 15 |
| sports | 1 | 18 | 4 | 0 | 4 | 6 | 7 | 40 |
| stock | 9 | 45 | 5 | 2 | 2 | 14 | 10 | 87 |
| weather | 3 | 22 | 2 | 2 | 1 | 1 | 3 | 34 |

The whole list: [round41-table.md](round41-table.md), made by `scripts/proof41-table.mjs`. The hand-made part (what one case is, how long it is held, its own bar) is `src/lib/proof41/asks.ts`.

**What is new here: the tests are short of days, not of cases.** Of the 100 that can see only a large effect, 38 would need ten times as many days or more to see one that may be hoped for, 49 two to ten times, and 13 less than twice. A Props test with 10,000 lines still has about 29 game days, and lines of one day rise and fall together.

**How sure is this?** The scatter of one case is assumed (section 1), not measured. Many tests are under two weeks old, so their pace is a guess. Sorts can move when the counts are read again.

### One sentence for a page

> We are running 242 tests. We expect 20 of them to give a clear yes or no by their day. Another 100 would only notice a big effect, 57 are still to be counted, and 65 cannot give an answer the way they stand today.

## 3. The first thirty

The 18 nearest their look day (doubles left out), then 12 behind BUYs, ratings and Best bets. "More" is how many times as many days it would take to see an effect that may be hoped for. No bar, day or rule was changed.

| | Entry | Asks | Next look | Has | Needs | Smallest true effect it can see | More | Sort | What would make it answer |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 12-27-bp9-props-late-news-worth-forward | How much does late injury news cost our Props chance? | 2027-01-08 | 151 (114 ready) | 300 | 0.57 of a day's scatter | 11.2 times | only a large effect | Nothing. Its first look on 8 January asks 450 cases; the week's games must bring them, or that look passes by and the next one counts. |
| 2 | 12-27-bp8-props-role-questionable-forward | Does counting Questionable teammates improve the role version? | 2027-01-13 | 32 (17 ready) | 150 | 0.90 of a day's scatter | 28.6 times | only a large effect | Nothing. Its look of 13 January asks 150 and 17 are ready: most likely that look passes by unread. |
| 3 | 12-27-src7-weather-more-stations-nbm-forward | Is the official blend a good chance on cities the page does not show? | 2027-01-18 | 231 (198 ready) | 300 | 0.56 of a day's scatter | 11 times | only a large effect | Nothing now. It is on course for its look of 18 January. |
| 4 | 12-27-algo3-clv-leads-weather-forward | Does the price moving our way foretell that we were closer on Weather? | 2027-01-20 | 7 | 100 | 32 in 100 | - | cannot answer by its day | More days: 7 cases came on one day. A new entry with a later last day could ask the same. |
| 5 | 12-27-algo4-clv-v2-props-last-price-forward | Does the price moving our way foretell that we were closer, using the last price? | 2027-01-30 | 0 | 20 | - | - | not counted | Not known. No day has 5 props with a last price yet. To be looked at after the games of 3 and 4 January; if it is still 0, the last price is not being kept. |
| 6 | 12-08-nfl-injury-benefit-forward | When an NFL starter is out, does the teammate we name gain most? | 2027-02-15 | 1 | 60 | 3.2 points a hold | - | cannot answer by its day | More seasons. Of 166 rows one is a settled case so far: a starter newly out, where our name differs from the depth chart's next man. The others are not such a case, or wait for the week's figures; the split was not counted. No fault was found in the code. |
| 7 | 12-23-models8-challengers-forward | Do those three corrections keep helping on new rows? | 2027-02-15 | 2014 (920 ready) | 300 | 0.42 of a day's scatter | 6.1 times | only a large effect | More days only. It has the cases many times over. |
| 8 | 12-24-models1-weather-nws-blend-forward | Is our Weather chance better with a quarter of the official forecast? | 2027-02-15 | 314 (270 ready) | 300 | 0.62 of a day's scatter | 13.5 times | only a large effect | More days only. |
| 9 | 12-24-weak3-weather-sharpened-forward | Is our Weather chance better when sharpened? | 2027-02-15 | 329 | 300 | 0.62 of a day's scatter | 13.5 times | only a large effect | More days only. |
| 10 | 12-24-weak3-props-stat-recalibrated-forward | Is our Props chance better when corrected for each statistic? | 2027-02-15 | 1409 (365 ready) | 300 | 0.84 of a day's scatter | 24.3 times | only a large effect | More game days, over several seasons. |
| 11 | 12-24-weak4-weather-observed-today-forward | Is tomorrow's Weather chance better using today's miss? | 2027-02-15 | 294 (282 ready) | 300 | 0.62 of a day's scatter | 13.5 times | only a large effect | More days only. |
| 12 | 12-25-models2-injury-report-pre-kickoff-read | Does reading the injury report again before kickoff help? | 2027-02-15 | 0 | 20 | - | - | cannot answer by its day | More seasons: 37 rows, none a case yet. It is read with the injury test above. |
| 13 | 12-25-models5-props-injury-team-week-forward | Is our Props chance better when injuries are read by each team's week? | 2027-02-15 | 101 (100 ready) | 150 | 1.03 of a day's scatter | 37.1 times | only a large effect | More game days. It replaces two older versions that ask the same. |
| 14 | 12-02-props-model-gate | Does the price nudged toward our props model beat the price? | 2027-02-16 | not counted | 2850 | 0.52 of a day's scatter | 9.5 times | only a large effect | Nothing. Its steps for 16 February are written (audit36). |
| 15 | 12-25-src4-sleeper-props-pre-kickoff-forward | Do lines on players the crowd is dropping settle YES less often than priced? | 2027-02-16 | 31 | 20 | 12 in 100 | 6.1 times | only a large effect | More game days. |
| 16 | 12-26-bp2-props-role-forward | Is our Props chance better when moved by the player's role? | 2027-02-16 | 1436 (394 ready) | 2000 | 0.84 of a day's scatter | 24.3 times | only a large effect | More game days. It gets its 2,000 cases easily; they all fall on about 29 days. |
| 17 | 12-26-bp3-props-book-v2-forward | Is the bookmaker-line version better once its anchor is exact? | 2027-02-16 | 186 (127 ready) | 400 | 0.84 of a day's scatter | 24.3 times | only a large effect | More game days. |
| 18 | 12-26-bp3-props-count-forward | Is a count model better on catches? | 2027-02-16 | 376 (153 ready) | 600 | 0.84 of a day's scatter | 24.3 times | only a large effect | More game days. |
| 19 | 12-28-bp13-props-after-fees-forward | Does acting on our Props chance make money after fees? | 2027-02-17 | 339 (15 ready) | 300 | 10.6 cents a $1 share | 7.1 times | only a large effect | Behind the site's Props chance. The next season, and its entry already runs to February 2028. |
| 20 | 12-28-bp13-weather-after-fees-forward | Does acting on our Weather chance make money after fees? | 2027-03-31 | 191 (151 ready) | 300 | 3.9 cents a $1 share | - | will answer | Nothing: it will answer. This is the best placed test behind something a visitor sees. |
| 21 | 12-31-kpm157-shown-buys-forward | Do the bet BUYs we show make money after fees? | 2027-07-01 | 109 (19 ready) | 100 | 3.4 cents a $1 share | - | will answer | Its leans will answer. The BUYs beside them are far behind: 6 by our own chance, 9 pairs of rungs and no pair across exchanges in the first days. |
| 22 | 12-12-bestbets-outside-forward | Do bets listed because outside sources disagree make money after fees? | 2027-06-30 | not counted | 200 | - | - | not counted | Not counted yet. The new count gives it. |
| 23 | 12-27-buys1-strict-buy-forward | Does the stock BUY we show now beat SPY after costs over 20 sessions? | 2028-01-31 | 0 | 200 | 2.2 points a hold | - | no judge | A judge (none is written) before January 2028. Its first list is that of 4 January, by design. |
| 24 | 12-28-buys8-strict-buy-stopped-forward | Does the shown stock BUY beat SPY when stopped companies are graded too? | 2028-01-31 | not counted | 200 | 2.2 points a hold | - | no judge | The same judge; it reads the same lists. |
| 25 | 12-28-buys13-steady-buy-forward | Does a sector-matched list of the older BUY beat SPY after costs? | 2027-12-31 | 0 | 200 | 0.5 points a hold | - | no judge | A judge before 31 December 2027. Its first list is that of 4 January or later, by design. |
| 26 | 12-14-learn1-wl-model-forward | Do stocks the model rates BUY beat SPY after costs? | 2027-06-30 | 13 (0 ready) | 40 | 3.8 points a hold | 14.9 times | only a large effect | Perhaps nothing will. It also asks 500 stocks in its BUY part. No stock has been shown as "leans up" in the 9 lists read; its own call may differ from the word shown, and that was not counted. |
| 27 | 12-14-signals1-indicator-rule-forward | Do stocks our older indicator rule calls BUY beat SPY over 20 sessions after costs? | 2027-06-30 | 13 (0 ready) | 40 | 3.5 points a hold | 12.7 times | only a large effect | More sessions, for years. By June it holds under six separate months. |
| 28 | 12-21-screener4-best-buys-forward | Do the Screener's first ten Best buys beat SPY after costs? | 2027-06-30 | 9 (0 ready) | 40 | 3.6 points a hold | 12.9 times | only a large effect | The same. |
| 29 | 12-20-screener3-opportunities-forward | Do BUYs with two agreeing readings beat BUYs with none? | 2027-06-30 | 9 (0 ready) | 40 | 3.6 points a hold | 12.9 times | only a large effect | The same. |
| 30 | 12-20-screener2-wide-indicator-forward | Does the older indicator rule work on smaller US stocks? | 2027-06-30 | 9 (0 ready) | 40 | 3.6 points a hold | 12.9 times | only a large effect | The same. |

## 4. Writers and counters

**Mended**

- **explosive h3 and h4** (heavy call buying; dealers short calls). Their entries ask for 40 option chains on the evening of the day, until 23:59 UTC. The code read up to 100 stocks' prices first, and no stored session has a chain. The chains now come first; the prices have until 13:00 UTC of the next session. Right from the first evening after release. Whether the order was the only cause is not proven: the step's own note will say. h4 also needs the number of shares in issue, which the code never passes, so it still cannot give an answer.
- **m5-stage-b-forward**: the calendar counted a kind of row nothing writes. It now counts the weekly market states. Right from release. Only the count was wrong, no row was lost.

**Looked at, not a fault**

- strict BUY, its stopped twin, the steady BUY and the laggard lists have no row because their first list is January's.
- NFL chance during a game: no row until a few final scores prove how Polymarket writes its scores.
- NBA chance before a game: no row until ten results a team have been read, about 20 January.
- Fresh bookmakers' odds (kpm166): 89 questions kept, none with a flag. A flag is its case. It counts from 8 January.
- Drug-approval dates (media7): nothing stored yet fits its rule.

**Left, and why**

- big-calls, unusual-clusters, ivrank and skew have had no new option data since 8 December: the source refused our reader. Another source needs a new entry.
- MLB chance before a game: its recording is switched off. It must be on before the season starts at the end of March.
- s4-extra-forecasts and unlock-tomorrow have no forecast stored; nothing in the code records the second one.

## 5. Proposed, not done

**To close.** Each is the integrator's and the owner's step.

| Tests | Reason |
|---|---|
| bet-media v1 to v5 | v6 asks the same and will answer |
| m5-btc15-vs-exchange | no pair ever came; bp4 asks the same with a price that exists |
| models3-props-injury-late, weak4-props-injury-news | models5's version asks the same and has the rows |
| explosive-board v1, filings-d1, bp3-props-book v1, clv-leads-props | a later version asks the same |
| big-calls, unusual-clusters, options-ivrank, options-skew | their source is gone |
| s4-extra-forecasts, unlock-tomorrow-forecast | nothing is recorded |
| explosive-h4 | the code cannot work out its figure |
| sig-05, sig-06, sig-16 | no writer (audit37) |
| sig-07, sig-08, sig-23, swing-scores-vs-implied | cannot be judged as written (audit38) |
| s4-nbm-percentiles | audit38's proposal stands: close it, or enter a twin without the faulty check |

**To widen, by a new entry**

- clv-leads-weather: the same question with a last day in summer.
- The Weather and Props versions of our chance: no new entry. Fewer versions on the same days is the better road, as algo10 already said.

**To write:** one judge for the strict BUY, its twin and the steady BUY. They stand behind a BUY a visitor sees and nothing in the code gives their answer.

## 6. Settled before, not done again

- **kpm180**: the bar a new test must clear with the whole register counted. Used here.
- **kpm179**: which bet test can answer first, and why no new one was entered.
- **card42**: how many hockey and other cards will be there by their day.
- **algo10**: too many versions on the same Weather and Props days; 16 proposed to stop at their next look.
- **audit36 and audit38**: who judges what, the steps for 16 February, and why the percentile test will most likely end void.
- **tests1 and buytest1**: what each test asks, in plain words, and what a buy test must hold. The questions in the table are theirs.

## 7. Steps for the integrator

1. Merge and release. No migration, no register entry, no change to a page. Storage: about 0 MB a month (up to 40 more option chains a session are boiled down to two figures each).
2. In minutes :00-:09 or :30-:39 UTC, with the cron secret: `/api/jobs?mode=open-tests-counts`. It gives counts and days only. Save the answer and run `node --experimental-strip-types scripts/proof41-table.mjs <saved file>`. It fills in most of the 57 not counted; 11 keep their rows where no counter reaches yet, and 6 have no row yet.
3. The evening after release, read the note of the step "explosive forward": it says how many chains were read, or why none.
4. `cheap-yes-forward` and `live-scorecard-tier-test` are past their day. Their answers are kept and wait to be written down. They were not opened here.
5. `m5-btc15-forward` has the 1,000 cases it asks. Its reading is due.
6. After the games of 3 and 4 January, count `clv-v2-props` again.

## 8. Not verified

- The new route has not run on the live store, only on a test store with the real tables.
- The cause of the missing option chains (see section 4).
- The model's own BUY calls behind `learn1-wl-model-forward`.
- The assumed scatter of one case.

## 9. Owner decisions

1. May the tests in section 5 be closed? Recommended: yes. It hides nothing, and leaves fewer tests to correct for.
2. Should the next judge written be the one for the stock BUY? Recommended: yes.

## 10. Skipped as low value

A page for the sentence (it comes later), counters for the last 11 tests (prices and matches kept in other shapes), and new entries for tests that are only short of days.

## Changelog lines

- fix: Two tests of heavy option buying now read the option prices first, in the evening they were meant for. Until now none had been stored.
- data: We can now count, in one go and without seeing any result, how many cases each of our open tests has.
- fix: The test of our weekly market states is now counted by the rows it really writes.

## For the owner, in one paragraph

You can now see, for every test we run, whether it can still answer. Of 242 running tests, about 20 should give a clear yes or no by their day, 100 would only notice a big effect, 65 cannot answer as they stand, and 57 are still to be counted. Most are short of days, not of cases, so more tests on the same days will not help. The test of our Weather chance after fees is well placed. The stock BUY you see has no written judge yet; that should come next. No result was looked at, and no BUY, card or list was changed.
