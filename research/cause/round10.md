# Cause round 10: looked at again with fresh eyes (2027-01-01)

**Short answer.** The figures hold. A second program, written from the register's entries before the first ones were opened, finds the same picture. One reading on the stock pages was not what its words said, and is mended. No verdict moves, and nothing here is a tip.

- **What stands.** Results days bring big rises and big falls about equally: 42 and 42 in 1,000. What the results said tells many of the rises from the falls, but only once they are out. From the next open nothing was left.
- **What was wrong.** "Sales growth 5 points faster" had been counted in logarithms, not in points. Counted as written, 390 of 9,782 days change between a side and the middle, none from better to worse. Correction: `2027-01-01-cause10-sales-pace-in-points`.
- **What read too strong.** Lively stocks jumped on 128 and fell on 125 of 1,000 results days, beside 42 and 42 for all. Part of that gap, about a quarter, is only that they swing more anyway: like stocks had 66 and 61. The page now says so.
- **What cannot be mended.** Companies that have gone are missing. Every count of falls is too low, by how much nobody here can say.
- **Rounds 7 and 8 as first planned: no.** The lots do not hold enough (section 6).

Nothing was scored. 2023 and 2024 stayed closed. No open forward record was read.

## 1. The figures in use

Each figure on a page is held to its stored run by a test.

| Where a visitor meets it | Figure | Entry | Lot | Line of code |
|---|---|---|---|---|
| Stock page, "When results came out" | 42 rises and 42 falls in 1,000 results days; 128 and 125 after lively ones; like stocks 66 and 61 | `2026-12-30-cause9-state-when-news-lands` | `research/cause/round9.json`, 41,308 days | `NEWS_DAYS`, `src/lib/cause/state-words.ts` |
| Same place, what the results said | Sales 85/59 and 44/67; profit 73/45 and 36/69; margin 88/64 and 45/77; raised forecast 81/29, none read 45/51; words 64/38 and 41/70 | `2026-12-30-cause5-what-the-results-said` | `research/cause/round5.json` | `SAID`, `src/lib/cause/content-words.ts` |
| Same place, sales pace | 86/39 and 40/86 (was 85/38 and 40/83) | `2027-01-01-cause10-sales-pace-in-points` | `research/cause/round10.json` | same |
| Same place, which days | 2,687 big results days of 1,069 stocks, a letter a reading | cause5, pace by cause10 | `src/lib/cause/content-days.ts` | `resultsSaid`, `content.server.ts` |
| Small print there | "Our reading of a raised forecast is right about 8 times in 10" (92 of 110) | cause5 | `round5.md`, section 2 | `saidSmall` |
| Stock page, FDA news | 199 approvals: 14 rises, 3 falls. 27 refusals: 1 and 10. 4,687 trial results posted: 9 and 5 | `2026-12-30-cause6-drug-and-device-news` | `research/cause/cause6-score.json` | `ALL`, `src/lib/cause/drug-words.ts` |
| Stock page, its big rises | Of 6,435 rises, 2,052 with nothing we can name; on ordinary days 83 in 100. Small list: 7,422 and 4,233 | rise7, rise8 | `research/rise/` | `SEEN`, `src/lib/rise/beside-words.ts` |
| Same place, the day before | 6,683 rises; results due 67 and 48 in 1,000, like days 25 and 17 | `2026-12-30-rise9-before-the-rise` | `research/rise/` | `ALL`, `src/lib/rise/before-words.ts` |
| Same place, moved together | 210 of 1,748; 118 of 3,217; ordinary days 1.5 and 1.0 in 100 | `2026-12-30-rise8-stocks-that-moved-with-it` | `research/rise/` | `GROUPS`, `src/lib/rise/moved-words.ts` |
| No page; later rounds | 6,409 jumps, 4,903 falls; 1,194 and 997 with a news paper; 3,359 and 2,182 with none at all | `2026-12-30-cause3-companies-own-words` | `research/cause/cause3-counts.json` | `scripts/cause3-count.mjs` |
| No page; later rounds | 62 in 100 big moves named right by the one rule, against 51 | cause5 | `round5.json` | `content-judge.ts` |
| No page; later rounds | 99 in 100 stories carry a time in the same five minutes of the half hour | `2026-12-30-cause2-when-the-move-began` | `cause2-clock.json` | `story-clock.ts` |

## 2. The second program

`scripts/cause10-again.py`, in another language. Its first version was committed before the code of rounds 3, 5, 6 and 9 was opened. It reads the kept price files and raw papers, one stock at a time. Three runs: as I read the entries; read the first programs' way; and that with sales pace in points. Counts: `round10.json`.

| Figure | Published | My own reading | Read the first way |
|---|---:|---:|---:|
| Results days | 41,308 | 41,483 | 41,308 |
| Rises / falls in 1,000 | 41.9 / 41.6 | 41.9 / 41.6 | 41.9 / 41.6 |
| After lively results: days | 4,951 | 5,002 | 4,952 |
| rises / falls | 128.3 / 125.2 | 128.5 / 123.4 | 128.2 / 125.2 |
| like stocks | 65.8 / 60.9 | 65.4 / 61.2 | 65.4 / 60.6 |
| Companies under $500 million: days | 3,539 | 3,823 | 3,785 |
| rises / falls | 91 / 88 | 91.8 / 86.6 | 91.9 / 86.4 |
| Profit up: rises / falls | 73.2 / 44.7 | 73.5 / 44.7 | 73.2 / 44.7 |
| Raised forecast | 80.7 / 29.0 | 80.6 / 28.9 | 80.7 / 29.0 |
| Profit up and sales faster | 103.2 / 27.2 | 106.8 / 28.5 (points) | 103.2 / 27.2 |
| The one rule: right / commoner side | 62.1 / 51.3 | 62.2 / 51.2 | 62.1 / 51.3 |
| Share of the move there at the open, rises / falls | 59 / 63 | 58.7 / 63.9 | 58.7 / 64.0 |
| Next open, 1, 5, 21 sessions, over SPY | about 0 | +0.01, -0.02, +0.01 points | +0.01, -0.02, +0.01 |
| One-day rises with a filing list, from the kept list | 6,435 | | 6,435 |
| The same rises made again from prices | 6,435 | 6,421 | |
| Jumps with a news paper; and no results | 1,194; 625 | 1,196; 625 | 1,198; 625 |
| Falls, by round 1's rule | 4,903 | | 4,914 |
| with a news paper; and no results | 997; 434 | | 995; 432 |
| FDA approvals, refusals | 14/3, 1/10 | 14/3, 1/10 | |
| Trial results posted | 4,687: 9/5 | 4,689: 9/5 | |
| Results due within five sessions | 67 / 48 | 67.8 / 45.8, on all days and not one in five | |

Of the published 41,308 days my own reading finds 41,294, and not one of their moves differs.

**Where they differ, and who is right**

| Difference | Size | Who is right |
|---|---|---|
| Sales pace in logarithms, not points | 390 of 9,782 days change side or middle | The second. Corrected |
| A fall within 3% of a plain split was thrown out as a split (cause1's lot of falls, also cause3's 4,903) | 240 in the open years; 228 have no stored split near and no doubt on the price; 98 of them had results | The second, for at least those 98. Falls in cause3 are about 1 in 20 too few. No page uses them. The drawn lots stay as drawn |
| An older sales row had to lie in the open years | a few days of early 2025 | The first. Mine was looser and is mended |
| Which sales heading a margin stands on | margin known on 5,162 days before, 6,228 after | The first |
| A share count from the closed years | small companies: 3,539 and mine 3,785 | The first is stricter. Mine is not brought fully level; the rates agree |
| Two papers within 20 sessions, doubt one day further | 14 days only theirs, 189 only mine | Either can be defended. The rates of all results days stay as they were to 0.1; those after lively results move by up to 2 in 1,000 |
| Share count and last reaction | 1,447 days for 1,565; 3,577 for 3,603 | Not settled. Both readings tell nothing in either program and are on no page |

## 3. The traps, each with its count

| Trap | Count | What it does to the figures |
|---|---|---|
| **Headlines written because the price had moved** | The feed's 225 drawn windows hold 3,073 stories; our word rule marks 30 as talk of the move (1 in 100; 5 to 15 were expected). The rule has never been tried on headlines read by anyone | None: no figure in use reads a headline. The low count says the rule probably misses many |
| **Story times against the minute of the price** | 11,979 stories: 98.5 in 100 in the same five minutes of the half hour. Papers from the SEC: 573 of 573 to the minute. Of 24,757 results releases 646 came during the session, with 17 big moves | A story's minute cannot say what came first. The papers' can |
| **One event told by many** | Two or more kinds of company paper beside 810 of 6,421 jumps and 795 of 4,678 falls (under stocks of like price and trading). In 962 of 3,449 big results days one release held a better and a worse thing at once | Shares by kind add to more than the whole. The readings of cause5 are not separate causes. How many stories tell one event was not counted: it needs their words |
| **Big companies written about more** | Release read: 62 in 100 days in the least traded third, 63 in the middle, 55 in the most traded. Report the same evening: 27, 28, 22 | The reverse of the fear. All seven readings looked at point the same way in every third |
| **The archive grows by year** | Headlines: 995 of 1,220 drawn windows are from before the feed begins. Results days: 5,331 in 2019, 9,197 in 2026. Lively ones: 306 and 1,942 | Counting all days with the lively days' years gives 48 and 47, not 42 and 42. The like stocks (66 and 61) were always the fairer measure |
| **Companies that are gone** | Not in any lot; rise round 6 found 67 to 102 missing for every 100 held. If 50 were gone for every 100 and fell half again as often, falls would be 49 in 1,000, not 42. With 100 gone, falling twice as often: 62 | The largest hole. These are sums on a guess, not findings |
| **Days of one stock counted as if apart** | 41,308 days of 2,728 stocks; the big ones of 1,356 stocks, and 50 stocks hold 418 of 3,449. Lively big ones: 594 stocks | Small. Drawing stocks again in place of months leaves the ranges as wide: 118 to 138 against 117 to 138. A stock's first lively day only: 114 and 118 |
| **Prices changed by later splits and payouts** | The $5 line is read on the price as traded. On today's share basis 60 of 47,187 results papers would drop out and 364 come in; rises 1,982 for 1,960. On a payout's first day: 3 big results days, 6 jumps, 14 falls | None to speak of. The fault tests3 found elsewhere is not in these rounds |

And one more: 485 of 3,449 big moves lie between 15% and 16%. The line is a choice.

## 4. What survives, weakens, falls

| Finding | Now | Why |
|---|---|---|
| Results days bring rises and falls alike | Survives | Same count twice |
| Sales, profit, margin, a raised forecast, kinder words tell rises from falls afterwards | Survives | Both programs, all three sizes, either way of drawing again |
| Sales pace does too | Survives, corrected | The line was not in points |
| Nothing left at the next open | Survives | Within 0.02 points of SPY. The comparison with like stocks was not made again |
| One plain rule names 62 of 100 big moves | Survives | 62.2 and 62.1. It needs the results first |
| FDA refusals bring falls; posted trial results hardly anything | Survives | Same counts. Only 27 refusals |
| About half the jumps have no company paper | Survives | 3,359 of 6,409. "No paper" is not "no news" |
| Lively stocks jump three times as often | Weakens | Twice as often as stocks that swing alike |
| Results due: 67 and 48, so a lean to rises | Weakens | Falls of gone companies are missing. It was never told as a lean |
| 4,903 falls | Weakens | About 228 real falls thrown out as splits |
| Cash, debt, share count, last reaction | Stays out | Debt and cash lean the expected way, not clearly enough then, and nothing is scored again |
| "Talk of the move" can be sorted by our word rule | Falls, until tested | 1 in 100 marked |
| A headline can say what came first | Falls | The half-hour batch |

## 5. Mended

- Stock pages, sales pace: figures, and the days that name it. 53 days gain the line, 3 lose it, one of the gains being a day not listed before.
- Stock pages, results days: like stocks named beside the lively ones.
- `round5.md` carries the correction at its top. `round5.json` is as it was.

## 6. Rounds 7 and 8

**Round 7, forecasts and analysts: no.**

- Raised forecasts: enough, and already answered. 3,831 results days, 420 big moves. The 20 sessions after belong to an older test that is registered and not run.
- Cut forecasts: 2,616 papers marked "cut" in the open years' store, but the mark was right 24 times in 109. Perhaps 1 in 5 is real.
- Analysts: none. No rating or target of a past day is stored, and estimates only since late December 2026.

**Round 8, contracts and takeovers: no.**

| What we hold | Days | Rises | Falls |
|---|---:|---:|---:|
| Agreements (contracts, loans and partners in one heap) | 9,847 | 74 | 45 |
| Deals closed | 956 | 6 | 3 |
| Private share sales | 1,035 | 34 | 12 |
| Takeover papers | 0 stored when counted | | |

Six rises cannot be split by anything. The 74 cannot be called contracts until the papers are read: 573 of 2,663 are. Companies taken over are mostly gone from the list, and they are the ones that jumped. Private share sales alone have a number worth a later look: 33 rises and 12 falls in 1,000.

## 7. What next

**Worth a round:**

1. **How much was left a minute after one could see the move?** `2026-12-30-cause2-what-was-left` is registered and its 47,968 stock-days of minute prices are all read. It is the only question of the program that could ever be acted on. Score it once.
2. **What did the companies' other papers say, and did they come before the move?** 625 jumps and 434 falls have a news paper and no results. Their times are good to the minute. 2,090 papers are still to be read, three days at the present pace; then the sorting rule is tested as round 3 laid down.

**Not worth one:** more states of a stock before results (ten tried, none points up); analysts' past views (nothing held); takeovers, until gone companies are; headlines before 29 April 2026; finer cuts of the ten readings on the same days; more on FDA dates (14 rises in eight years).

## 8. Looking back at the track

Ten rounds on causes and nine on rises. **None moved a judged score, a BUY or a rule.** What they gave is words on stock pages, and a few ideas closed for good.

- **Of use:** naming what stood beside a past move; what results said; the like-stock comparison; keeping papers with exact times.
- **Never of use for a pick:** states before the news, papers by their subject alone, what follows at the next open (rise3, rise4, rise7: did not pass).
- **Drop:** any round that only describes the same 41,308 days once more. From here on a round should either test something one could act on, or bring data we do not have.

Left out of this round as of little use: making the small list again, and the stocks that moved together.

## Changelog lines

- fix: On stock pages, "sales growth 5 points faster" now means points. Our count had used another scale for 1 results day in 25. 53 more big days now show it, and 3 no longer do.
- feature: Where a stock page says lively stocks make more big moves when results come out, it now also shows stocks that swing as much anyway, so you can see that about a quarter of the gap is just that.
- data: We worked out the main figures on what makes stocks jump a second time with a separate program. They hold: what results say explains many big moves, and nothing was left at the next open.

## For the integrator

1. Apply the patch. The register entry is alone in its commit and has a row in the test ledger. No migration, no switch, no request.
2. Make the strategy map and its table again if the merge asks for it.
3. Copy the changelog lines; this branch does not touch `changelog.ts`.
4. Nothing to run after the deploy. Look at one stock page with a past big results day.

## For the owner

| Question | Answer |
|---|---|
| Can I trust these figures? | Yes, as a description of companies that are still listed. Falls are counted too low. |
| Did anything change? | One line on stock pages is now counted the way it reads. |
| Can I act on it? | No. All of it is known only after the move. |
| To decide | Nothing needed. Prices of companies that have gone would mend the largest hole; that is a purchase, and yours to choose. |

In one paragraph: we had the work on why stocks jump done again by a separate program. It came out the same. When results are good, big moves are mostly up; when they are bad, mostly down; and by the time you can trade, it is over. One line on the stock pages had been counted on a slightly different scale than it said, and is put right. The companies that have disappeared are still missing, so real falls were more common than we show.

## Requests and storage

To our own site: four reads of counts, inside the window. To anyone else: none. No table, no migration. One file of counts.

## Not verified

- The mended lines have not been seen on a real page; their words and counts are tested.
- Not made again: the share of ordinary days with nothing beside them, the small list, the stocks that moved together, rise9's like days, cause9's papers other than results, and the lead over like stocks after the next open.
- Rises made again from prices are 6,421 and the kept list gives 6,435; falls 4,914 for 4,903. Doubtful prices and the days at the edge of a closed year are left out a little differently; not run down day by day.
- How many of the 130 split-sized falls without results are real.
- How many stories tell one event, and how many were written because of a move: needs the words read.
