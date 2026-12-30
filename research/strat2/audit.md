# strat2: Treasury bonds of fixed length, and four questions on them

2026-12-30. Register entries: 2026-12-30-strat2-bond-line-check (passed) and 2026-12-30-strat2-bond-batch (did not pass).

## A slip found after scoring, written down before anything was read again

Question 4 on the fund VUSTX showed a lead of 0.59 points a month over its own usual four days, while the bond line showed none. The fund books a
whole month's interest on one day: 193 of its 194 payments to June 2002 fall inside the four days. Its adjusted price therefore puts a month of interest
into them. That is bookkeeping, not a gain a buyer of those four days made: a holder is paid for each day held. The first reading stays in results.json.
The fund is read once more with each payment spread evenly over the days since the one before (a payment of 1% or more of the price, a yearly gain paid
out, stays on its day), into q4-fund-second.json. **Whatever it shows, no verdict can change**: question 4 failed on the line itself.
The same booking lowers the daily correlation of point 6 in the line check (0.87 for VUSTX, 0.96 for TLT). Monthly figures hold one payment each and are not touched.

The second reading: the lead over its own usual four days falls from 0.59 to 0.12 points a month (t 1.55), over cash to 0.18 (t 2.31). The bond line itself shows none.

## Short answer

Bonds of fixed length can be worked out from public yields, and the result follows real bond funds closely. Four published ideas were then tried on them once. **None passed.** No live record is started, so no switch was built.

## 1. The line

16,213 days, 1962-01-02 to 2026-12-01, lengths 2, 5, 10 and 20 to 30 years. Rules and bars: line-rules.md, registered before the line was worked out. All 23 bars held, and two programs written apart differ on no day.

| Fund | Months together (correlation) | Gap a year, points |
| --- | --- | --- |
| SHY, short | 0.99 | -0.04 |
| VFITX, middle | 0.98 | +0.20 |
| IEF, about ten years | 0.99 | -0.06 |
| TLT, long | 0.99 | -0.24 |

Gaps are left as gaps: no 2-year before June 1976, no 20-year from 1987 to September 1993, no 30-year from February 2002 to February 2006. The Federal Reserve's file does carry 30-year figures for those last years; Treasury published none, so they are not used.
The yields come from the Federal Reserve's H.15 file, a source already on the site's record: read once, no key. The FRED API was not used.

## 2. The four questions

Points a month (question 4: four days), after costs. Two times the error was the first bar; about four times is needed to survive the correction over 1,612 tests.

| Question | Decisions | Against | Lead | Times its error | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1. Ten-year bond only when the curve is steep, 1972 on | 383 | always holding it | +0.16 | 1.2 | cannot tell |
| | | cash | +0.40 | 3.1 | |
| 2. The length that gains most if the curve stays, 1976 on | 605 | the other lengths | +0.08 | 1.0 | cannot tell |
| | | always holding that length | -0.00 | -0.0 | |
| 3. More of the two-year with borrowed money, 1977 on | 593 | the ten-year | -0.02 | -0.3 | cannot tell |
| 4. Last four days of the month, 1962 to June 2002 | 485 | its usual four days | -0.02 | -0.4 | did not pass |
| | | cash | +0.01 | 0.1 | |

- Question 1's lead over holding all came in the first half (+0.35, then -0.02).
- Question 3 without the half point a year on borrowed money: +0.14 a month, 2.3 times its error. That line was printed beside the judged one, as the rules said, and is not a pass: its second half is behind, and nobody borrows at the bill rate.
- "Cannot tell" means a lead of one point a year is not ruled out. It is not a near miss.
- The expected answer, written first, was that nothing passes.

## 3. How weak the test was

A true lead of 2 points a year would have reached twice its error 24 times in 100 for questions 1 and 2, and about 80 times for 3 and 4. It would have survived the correction 16 times in 100 at best. Figures: power.json, stored before the entry.

## 4. For a visitor

Treasury yield pages (^IRX, ^FVX, ^TNX, ^TYX) and pages of listed bond funds now carry "What people try on bonds, and what we found", with a plain passage on what a rise of one point in yields takes off a bond of 2, 5, 10 and 30 years (rise.json). No arrow, no advice.

## 5. Changed in passing

- The strategy table counted a failed test of HOW MUCH a price moves as a fair test of a strategy that says WHICH WAY. That was wrong. Four kinds go back to "not tested": buying abroad, spreading risk evenly, bonds before a Fed day, and selling options. No verdict in the register changed.

## 6. Errors made on the way

- One flat curve (October 1989) split the two programs. A tie now goes to the shorter length in both. Found before the entry was registered and before any score.
- Against the mix alone, question 2 would say yes 23 times in 100 to nothing. Found in the power count; a second opponent was added before the entry.
- Question 1's yardstick would have missed the months after its last purchase in 2022. Fixed before the entry.
- The first check on GitHub failed: the new results file was missing from the list of files the "all figures" fold can open, and one test handed over the wrong type. Both fixed.
- Question 4 on its fund: see the slip at the top.

## 7. Skipped as low value

- Treasury futures pages (ZN, ZB and the like) do not carry the block: the table's figures are about bonds and funds.
- Forward rates, credit, inflation bonds, auctions, Fed days: not in the draft, or no data stored.

## Not verified

- The block was not looked at on a running site, only through its tests.
- The studies were not read: titles and authors only.

## Changelog lines

- feature: Treasury yield pages and bond fund pages now say which bond strategies we tested and what came of each. They also say in plain words how much a bond of 2, 5, 10 or 30 years loses when yields rise by one point.
- data: The research can now work out what a Treasury bond of a fixed length earned on any day since 1962. The result follows four real bond funds closely, so later bond tests can rest on it.
- model: Four well-known bond ideas were tested once and none passed, so no bond rating or signal was added.
- fix: The strategy table no longer counts a failed test of how much a price moves as a fair test of which way it goes. Four kinds of strategy now read "not tested" instead of "did not pass".
