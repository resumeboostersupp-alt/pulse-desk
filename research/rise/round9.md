# Round 9: before the rise, first of two rounds (2026-12-30)

**Short answer.** No. Nothing we could see at the close before pointed to a rise of 15% rather than a fall. How much a stock swings, and how far it has already moved, say most of what can be said, and they say it for falls too. We tested seven more things. Four add nothing we can measure. Three (results due, many new shares, new to the market) come before bigger moves, and within five sessions falls grew as much as rises or more.

In numbers: of 1,000 ordinary days of stocks at $5 or more, 35 were followed by a rise of 15% within five sessions and 27 by a fall of 15%. With results due it was 67 and 48; on like days without results due, 25 and 17.

**Companies that have gone are missing from every figure here.** We hold today's companies only. That flatters any sign of coming rises and makes falls too few.

Entry: `2026-12-30-rise9-before-the-rise`, alone in its commit before any day was split by a condition. 2023 and 2024 stay closed, also as the past of a 2025 day.

## 1. What was tried before (read, not scored again)

| Study | What it tried | What it found |
|---|---|---|
| `2026-12-02-exploder-anatomy` | 30 conditions: past returns, distance from highs and lows, swing, volume, price, industry fund, eleven market readings | 13 held twice; all were swing, a deep fall or a low price, and they brought collapses too |
| `2026-12-07-explosive-v2-history` | Coiled, coil break, quiet buying, quiet high, a peer's jump, results ahead (dates-only calendar), squeeze | Not better than the first version |
| `2026-12-07-explosive-v3-history` | 12 more, and filters against falls | Three passed one target and raised falls too; no filter worked |
| `2026-12-07-explosive-lifecycle-history` | Quiet gathering before a break | Came before fewer rises than any ordinary day |
| `2026-12-06-explosive-h6-max-effect` | The largest day of the past month | Failed |

`2026-12-14-catalysts5-explosion-precursors-history` asks a neighbouring question about filings (a rise of 50% in five sessions). It has not been run and was not scored here.

New here: like movers found from prices alone, results due by a company's own habit, and new shares from filed counts, all as additions to a fitted base.

## 2. How it was done

- **Days by lot.** One day in every five sessions for each of 3,746 stocks, 2012 to 2026, when the price then was at least $5 and usual trading at least $1 million a day: 604,207 days up to 2019 to fit the base, 488,416 days of 3,393 stocks in 2020 to 2022 and 2025 to 2026 to examine.
- **What followed.** The first close 15% above, and the first close 15% below, within 1, 5, 21 and 63 sessions. A day can have both.
- **The base.** Swing, gains over 21 and 63 sessions, price and dollars traded, fitted once on the days up to 2019.
- **Like days.** Days without the condition, in the same month and with the same base chance (in twentieths).
- **Lines set beforehand.** To "point to a rise": 1.25 times the rises of like days, clear of chance over 28 looks, in both halves, and at least 1.15 times as much more rises as falls.
- **Open forward records.** They cover practically every listed stock from 2026-12-02 on. No window here goes past 2026-12-01, so no outcome one of them holds was counted.

**The clock.** A paper counts from the first close by which the SEC had accepted it; a share count from the day it was filed. Dropped before measuring: "its industry rising" (we hold only today's industry label, so a company that changed business carries the later one) and the calendar of coming results (a day without an hour, and as later corrected). Distance under the year's high was dropped because it had been tried. A company's own habit took the calendar's place: by dates alone, results did come within five sessions for 64 in 100 such days, against 6 in 100 others.

### Days behind each condition, counted before any result

| Condition | Days known | Days there | 2020-22 / 2025-26 | Rises expected in 1 session | in 5 |
|---|---:|---:|---:|---:|---:|
| Its 20 like movers had risen together in the week before | 437,073 | 13,291 | 7,429 / 5,862 | 40 | 462 |
| Results in the last five sessions | 386,698 | 33,348 | 19,469 / 13,879 | 100 | 1,160 |
| Results due within five sessions, by its own habit | 386,698 | 19,874 | 11,956 / 7,918 | 60 | 691 |
| Three or more insider forms in ten sessions | 452,819 | 87,719 | 52,652 / 35,067 | 264 | 3,052 |
| An activist holder's paper in the last month | 452,819 | 16,552 | 9,236 / 7,316 | 50 | 576 |
| 5% or more new shares since the quarter before | 339,717 | 16,640 | 9,791 / 6,849 | 50 | 579 |
| New to the market (a year or less) | 481,848 | 16,020 | 13,894 / 2,126 | 48 | 557 |

Within one session five of the seven are "too few to tell". Within five sessions and more all can be settled.

## 3. The base: rises and falls in 1,000 days

| Within (sessions) | All days | Lowest fifth | Highest fifth | Highest twentieth | The base had said |
|---:|---:|---:|---:|---:|---:|
| 1 | 3.0 / 2.1 | 0.2 / 0.4 | 11 / 5.3 | 22 / 8.8 | 2 / 1 |
| 5 | 35 / 27 | 2.4 / 9.7 | 105 / 68 | 160 / 98 | 23 / 18 |
| 21 | 187 / 148 | 40 / 50 | 374 / 301 | 432 / 344 | 149 / 127 |
| 63 | 419 / 336 | 211 / 161 | 599 / 534 | 642 / 585 | 386 / 305 |

Fifths go by the base's chance of a rise. Where rises are common, falls are too. The base, fitted on calmer years, said too few of both; it is used only to find like days, so that does not tilt the comparison.

## 4. The seven conditions

Within five sessions:

| Seen at the close | Days | Rises / falls in 1,000 | Like days: rises / falls | Rises, times like days | Falls, times like days | Verdict |
|---|---:|---:|---:|---:|---:|---|
| Its 20 like movers had risen together in the week before | 13,291 | 57 / 59 | 62 / 51 | 0.91 (0.76 to 1.08) | 1.16 (0.93 to 1.67) | adds nothing we can measure |
| Results in the last five sessions | 33,348 | 32 / 24 | 39 / 28 | 0.83 (0.72 to 0.95) | 0.88 (0.73 to 1.02) | adds nothing we can measure |
| Results due within five sessions, by its own habit | 19,874 | 67 / 48 | 25 / 17 | 2.68 (2.14 to 3.29) | 2.82 (2.09 to 3.77) | a bigger move, not a direction |
| Three or more insider forms in ten sessions | 87,719 | 35 / 30 | 35 / 32 | 1.00 (0.94 to 1.06) | 0.96 (0.82 to 1.07) | adds nothing we can measure |
| An activist holder's paper in the last month | 16,552 | 53 / 40 | 54 / 39 | 0.97 (0.90 to 1.05) | 1.04 (0.96 to 1.12) | adds nothing we can measure |
| 5% or more new shares since the quarter before | 16,640 | 78 / 57 | 60 / 38 | 1.31 (1.19 to 1.43) | 1.53 (1.37 to 1.71) | a bigger move, not a direction |
| New to the market (a year or less) | 16,020 | 66 / 70 | 63 / 54 | 1.06 (0.96 to 1.18) | 1.29 (1.12 to 1.46) | a bigger move, not a direction |

Within 21 sessions:

| Seen at the close | Days | Rises / falls in 1,000 | Like days: rises / falls | Rises, times like days | Falls, times like days | Verdict |
|---|---:|---:|---:|---:|---:|---|
| Its 20 like movers had risen together in the week before | 13,291 | 284 / 232 | 257 / 209 | 1.11 (1.01 to 1.22) | 1.11 (0.95 to 1.32) | adds nothing we can measure |
| Results in the last five sessions | 33,348 | 170 / 141 | 193 / 161 | 0.88 (0.79 to 1.00) | 0.88 (0.77 to 0.96) | adds nothing we can measure |
| Results due within five sessions, by its own habit | 19,874 | 224 / 157 | 168 / 136 | 1.33 (1.24 to 1.43) | 1.16 (0.99 to 1.38) | a bigger move, not a direction |
| Three or more insider forms in ten sessions | 87,719 | 186 / 157 | 186 / 155 | 1.00 (0.94 to 1.07) | 1.01 (0.96 to 1.05) | adds nothing we can measure |
| An activist holder's paper in the last month | 16,552 | 244 / 196 | 243 / 194 | 1.01 (0.98 to 1.03) | 1.01 (0.96 to 1.06) | adds nothing we can measure |
| 5% or more new shares since the quarter before | 16,640 | 291 / 238 | 256 / 195 | 1.14 (1.08 to 1.21) | 1.22 (1.11 to 1.33) | adds nothing we can measure |
| New to the market (a year or less) | 16,020 | 249 / 341 | 254 / 277 | 0.98 (0.89 to 1.10) | 1.23 (1.16 to 1.30) | adds nothing we can measure |

Within 63 sessions:

| Seen at the close | Days | Rises / falls in 1,000 | Like days: rises / falls | Rises, times like days | Falls, times like days | Verdict |
|---|---:|---:|---:|---:|---:|---|
| Its 20 like movers had risen together in the week before | 13,291 | 527 / 444 | 495 / 423 | 1.06 (0.99 to 1.17) | 1.05 (0.93 to 1.19) | adds nothing we can measure |
| Results in the last five sessions | 33,348 | 399 / 340 | 418 / 348 | 0.95 (0.92 to 0.99) | 0.98 (0.94 to 1.01) | adds nothing we can measure |
| Results due within five sessions, by its own habit | 19,874 | 399 / 343 | 379 / 335 | 1.05 (1.00 to 1.09) | 1.02 (0.96 to 1.09) | adds nothing we can measure |
| Three or more insider forms in ten sessions | 87,719 | 427 / 351 | 419 / 342 | 1.02 (0.99 to 1.05) | 1.03 (0.99 to 1.06) | adds nothing we can measure |
| An activist holder's paper in the last month | 16,552 | 487 / 399 | 482 / 403 | 1.01 (0.99 to 1.03) | 0.99 (0.95 to 1.02) | adds nothing we can measure |
| 5% or more new shares since the quarter before | 16,640 | 508 / 449 | 501 / 411 | 1.01 (0.98 to 1.06) | 1.09 (1.03 to 1.17) | adds nothing we can measure |
| New to the market (a year or less) | 16,020 | 433 / 601 | 466 / 529 | 0.93 (0.85 to 1.01) | 1.14 (1.09 to 1.19) | adds nothing we can measure |

Within one session, for completeness:

| Seen at the close | Days | Rises / falls in 1,000 | Like days: rises / falls | Rises, times like days | Falls, times like days | Verdict |
|---|---:|---:|---:|---:|---:|---|
| Its 20 like movers had risen together in the week before | 13,291 | 5.7 / 2.9 | 6.0 / 5.1 | 0.95 (0.71 to 1.31) | 0.56 (0.38 to 1.27) | too few to tell |
| Results in the last five sessions | 33,348 | 3.4 / 1.6 | 3.5 / 2.4 | 0.96 (0.74 to 1.20) | 0.70 (0.46 to 0.93) | adds nothing we can measure |
| Results due within five sessions, by its own habit | 19,874 | 5.4 / 5.3 | 1.9 / 1.1 | 2.80 (1.91 to 4.06) | 4.81 (2.86 to 8.21) | too few to tell |
| Three or more insider forms in ten sessions | 87,719 | 3.4 / 2.4 | 3.1 / 2.6 | 1.08 (0.95 to 1.26) | 0.90 (0.47 to 1.09) | adds nothing we can measure |
| An activist holder's paper in the last month | 16,552 | 5.3 / 3.0 | 5.3 / 3.0 | 1.00 (0.78 to 1.23) | 0.99 (0.72 to 1.44) | too few to tell |
| 5% or more new shares since the quarter before | 16,640 | 8.5 / 4.0 | 5.4 / 2.9 | 1.58 (1.28 to 1.91) | 1.37 (1.04 to 1.74) | too few to tell |
| New to the market (a year or less) | 16,020 | 5.7 / 4.7 | 5.7 / 3.8 | 0.99 (0.76 to 1.23) | 1.24 (0.97 to 1.73) | too few to tell |

In words:

- **Results due** is the clearest of all: about 2.7 times the rises and 2.8 times the falls of like days within five sessions. It says that something will happen, not what. Within 21 sessions the rises stand out a little more than the falls (1.33 against 1.16 times). That was the nearest any condition came to a direction, and it can still be chance: the low end of the range of the gap is 0.95, and the line asked for more than 1.
- **Many new shares**: 78 rises against 60, and 57 falls against 38. More falls than rises were added.
- **New to the market**: falls 70 against 54; rises no more than on like days.
- **Results just out**: the opposite of results due. Fewer rises than on like days (0.83 times within five sessions); the line for this was not set beforehand, so it is only noted.
- **Like movers rising, insiders' forms, an activist's paper**: nothing measurable. The activist's figure is as close to like days as one can get (0.97 to 1.01).

Because none points to a rise, nothing was priced as a buy.

### Looking back from past rises (for the stock pages)

6,683 one-day rises of 15% or more over SPY since 2019, at $5 or more. How often in 100 each thing was there at the close before:

| | Before the rises | Same stocks, ordinary days |
|---|---:|---:|
| Among the fifth of stocks that swing the most | 67.5 | 61.0 |
| Up 15% or more over the month before | 31.7 | 23.6 |
| Down 15% or more over the month before | 22.7 | 17.3 |
| Its 20 like movers had risen together in the week before | 6.9 | 4.4 |
| Results in the last five sessions | 9.4 | 8.8 |
| Results due within five sessions, by its own habit | 14.1 | 4.8 |
| Three or more insider forms in ten sessions | 17.7 | 19.9 |
| An activist holder's paper in the last month | 6.4 | 6.5 |
| 5% or more new shares since the quarter before | 18.6 | 16.1 |
| New to the market (a year or less) | 10.5 | 10.4 |

This looks back from rises. It cannot say how often a rise follows; section 4 does.

## 5. Expected and found

| Expected beforehand | Found |
|---|---|
| The base carries nearly everything | Yes |
| Its highest twentieth has two to three times the rises and falls of all days within 21 sessions | Yes: 2.3 and 2.3 times |
| Results due: a bigger move, both ways alike | Yes, and larger than expected |
| New shares and new to the market: a little more of both, falls first | New shares yes; new to the market only falls |
| Like movers rising: a bigger move, not a direction | No: nothing measurable |
| Insiders, results just out, an activist: nothing | Yes |
| No condition points to a rise (75% sure) | Yes |

## 6. Checks

- **On made-up markets first.** With nothing hidden, four markets gave no finding. With an activist's paper made to bring rises, the program found that one and no other.
- **No look ahead.** A test changes every price and paper after a close: nothing seen at that close changes.
- **Worked out twice.** A second program in another language, written from the entry, made all 1,092,623 days, their readings, six of the conditions, what followed, the like days and all 28 verdicts again. Its last words: every day, reading, condition and verdict agrees. The like days differ in 4 of 112 counts, by less than one day in up to 30,000, because the results keep the weights to five decimals. The like movers were made again for 543 of the days (20 of them with the condition there): no difference.
- The base's weights were not fitted again by the second program; it shows that they are the best ones.

## 7. Limits

- Today's companies only (see the top).
- A touch at a close is not a price anyone got.
- Past traded dollars are not exact. They place a stock in the base and choose the main list.
- "Due" is a habit, not a date. A company that changes its reporting day is missed.
- 2020 to 2022 and 2025 to 2026 were lively years. The counts of rises are higher than in calm ones.
- A condition that matters for a few dozen stocks only would not show here.

## 8. For round 2: the final list, to be registered there

**Not registered here.** Round 2 opens 2023 and 2024 once. It should ask these four things, within five sessions, with nothing fitted again (weights in `research/rise/round9.json`, rules in `src/lib/rise/before.ts`), and nothing else:

| Statement | Success in 2023 and 2024, said now |
|---|---|
| The base orders the days | Its highest twentieth has at least 3 times the rises AND at least 2.5 times the falls of all days (here 4.6 and 3.7) |
| Results due bring a bigger move, both ways | Rises and falls each at least 1.5 times like days, p below 0.05/6 each (here 2.68 and 2.82) |
| Many new shares bring a bigger move, both ways | Rises at least 1.1 and falls at least 1.25 times like days, p below 0.05/6 each (here 1.31 and 1.53) |
| New to the market brings falls | Falls at least 1.15 times like days, p below 0.05/6 (here 1.29); rises not above 1.15 |

And the sentence a visitor reads, "none of these points to a rise rather than a fall", holds when for none of the three the rises' multiple is 1.15 times the falls' or more with the low end of its range above 1; for results due this is asked within 21 sessions too, because it came nearest there. If one is, the sentence comes off the page and the finding is reported as new, from one pair of years, not as proof.

Round 2 has 24 months instead of 51. Count the days behind each condition first; whatever has fewer than 100 expected rises or falls is said to be undecided. New listings were rare in 2023 and 2024: expect that one to be undecided. The four conditions that added nothing are not on the list and should not be tried again with other numbers.

## 9. Takeover papers

The filing list now keeps takeover and merger papers (425, S-4, F-4, the 14A and 14C merger papers, SC TO, SC 14D9, SC 13E3; first papers, not amendments). Only the list of kept forms changed.

- **Requests:** none added. The papers are named on the company lists the site already reads, each about once a week. The same-day reader does not look for them, and a test holds it to that.
- **Run length:** the same lists, a few rows more in a write that happens anyway.
- **Storage, an estimate and not a count:** 4,000 to 8,000 rows a year, about 1 to 2.5 MB at the 286 bytes a row the table takes now. The first reading also picks up what the same lists still show since 2019: perhaps 20,000 to 40,000 rows, 6 to 12 MB, once. This table has its own limit of 600 MB, not the filings store's 700 MB, and stood at 544 MB today, some of it room to be used again. Past its limit two of the readers stop adding lists.
- **Not complete for busy companies.** The SEC's list shows the newest 1,000 papers or one year, whichever is more. For large companies the older takeover papers have dropped off. They must be called "not held", never "no paper".
- **`2026-12-30-rise8-papers-beside-rises`** stays open for its takeover kind. None is stored yet. It can be finished about eight days after this goes live, when every list has been read again.

## Changelog lines

- model: We asked what could be seen the day before a stock rose 15%. Of seven things tested on 488,416 past stock-days, none pointed to a rise rather than a fall. Results due soon bring bigger moves in both directions.
- feature: A stock's page now says what was there the day before its past big one-day rises, how often the same things were there on ordinary days, and that most of it cannot be seen before.
- data: The site now keeps takeover and merger papers from the company filing lists it already reads, so they can later be checked beside big rises.

## For the owner

| Question | Answer |
|---|---|
| Could we have seen big rises coming? | Mostly no. Wild stocks and stocks already moving jump more often, and drop more often too. |
| Did anything new help? | Results due soon: 67 rises and 48 falls in 1,000 days, against 25 and 17. It says a big move is more likely, not which way. |
| Is there anything to buy on? | No. Nothing pointed up, so nothing was priced. |
| What is next? | One last look at 2023 and 2024, with the short list above, to see whether these answers hold in years nobody has looked at. |

## Requests and storage

No request to the site or to any outside source. No migration. One new server file of days and letters (48 KB), no prices. Takeover papers: section 9.

## Not verified

- The new paragraph has not been seen on a real page; its words and counts are tested.
- How many takeover papers the lists hold is an estimate until the next reading.
- The second program made the like movers again for a sample of days, not all.

