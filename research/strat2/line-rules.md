# What a bond of fixed length earned, worked out from published yields: the rules

Written 2026-12-30, before any line was worked out. Program one: `src/lib/strat2/line.ts`. Program two:
`research/strat2/second/line.py`, written by another writer from this page alone.

## The yields

The Federal Reserve Board's H.15 release, "Treasury constant maturities", daily, as one CSV file. The Board says its
information is in the public domain unless marked. The file was read once, on 2026-12-30, and is kept outside the repository
(`data/cache/strat2/h15-tcm-2026-12-30.csv`, sha256 d0811ae085261e9f72581d804657b02daa9eddd37912fbc21f8f157116631150).
Five lines of header; line 6 is the header of columns; then one row a day: the date, then 1-month, 3-month, 6-month, 1-, 2-,
3-, 5-, 7-, 10-, 20- and 30-year yields in percent a year. Empty or `ND`: not published. These are par yields with interest
paid twice a year.

A **published day** is a day on which the 10-year yield is there. Rows after 2026-12-01 are not read: the oldest open test
began on 2026-12-02.

**Gaps, stated and not filled.** 2-year: starts 1976-06-01. 7-year: starts 1969-07-01. 20-year: not published from 1987-01-01
to 1993-09-30. 30-year: starts 1977-02-15, and not published from 2002-02-19 to 2006-02-08. (H.15's file does carry 30-year
figures through that last stretch; Treasury sold no such bond then and published no yield for it. They are **not used**: every 30-year figure from
2002-02-19 to 2006-02-08 is taken as not published.)

## One day of one length

A bond of length n years is bought at par at the yield y of published day s, and priced on the next published day t at yield
z. d = calendar days from s to t. y and z as fractions (4.35% is 0.0435).

- z is the yield on day t **for the length that is left**, n - d/365.25: on the straight line between the published yield of n
  and that of the next shorter length published that day. Shorter lengths tried, in order, for each n: 2: 1. 5: 3. 7: 5.
  10: 7, then 5. 20: 10. 30: 20, then 10. With m the shorter length: z = z_n - (z_n - z_m) x (d/365.25) / (n - m).
- v = 1 / (1 + z/2). Price with the interest gathered so far, for 1 paid:
  **P = (1 + z/2)^(2d/365.25) x [ (y/2) x (v + v^2 + ... + v^(2n)) + v^(2n) ]**
  (all 2n payments are still ahead, each d days nearer than when the bond was new). The day's gain is P - 1.
- The gain exists only when n is published on both s and t. Otherwise there is none: the line of that length ends and a new
  one begins when it is published again.

A line starts at 100 on its first published day and is multiplied by P each day. So the holder sells each day and buys a
fresh bond of the full length at par. Nothing is charged for that: costs belong to the strategy.

**The long line ("20 to 30 years").** Each day's gain is that of the 20-year where it exists, else that of the 30-year. The
20-year has no gain from 1986-12-31 to 1993-10-01; the 30-year has one on each of those days. If a day has neither, the line ends there.

## Cash

13-week Treasury bills, the discount rate r (percent) kept as Yahoo's ^IRX from 1960
(`history-us-yahoo-IRX-from1927.json`, closes; a missing close is skipped; days by the exchange's own date). From published
day s to the next one t, with r the newest rate on or before s: growth = (1 - r/100 x 91/360)^(-d/91). Starts at 100 on 1962-01-02.

## The check against real funds, bars fixed now

By calendar month. A month's gain runs from the last day of the month before to the last day of the month, on days both the
fund and the line have. Funds: adjusted closes, interest added back, to 2026-12-01; whole months only, 2002-08 to 2026-11.
Yahoo's newest bar is dropped if it is after 2026-12-01.

| Fund | What it holds | Fee a year | Set against |
|---|---|---|---|
| SHY | 1 to 3 years | 0.15 | the 2-year line |
| VFITX | about 5 years | 0.20 | the 5-year line |
| IEF | 7 to 10 years | 0.15 | half 7-year, half 10-year |
| TLT | over 20 years | 0.15 | half 20-year, half 30-year; the 20-year alone while the 30-year is not published |

"Half and half" is the mean of the two gains of the month; the 30-year counts in a month only when its line runs unbroken from
the month's first of the two days to its last, else the 20-year stands alone. Files: `xasset-yahoo-VFITX.json`, `xasset-yahoo-IEF.json`,
`xasset-yahoo-TLT.json` (daily). SHY: the monthly chart `entry-spread-yahoo-SHY.json` for months to 2006-12, the daily chart
`entry-oc-yahoo-SHY.json` from 2007-01 on. In a monthly chart the bar stamped at the start of a month holds that month's last adjusted close.

For each of the four, all of these must hold:

A **daily** gain (points 4 and 6) runs between two neighbouring days that both the fund and the line have. For TLT the mix of a
pair of days is made as for a month. "One day earlier or later" pairs the fund's gain with the line's gain of the pair before or after in that list.

1. Correlation of the monthly gains at least 0.95; and at least 0.93 in each half (2002-08 to 2014-09, 2014-10 to 2026-11).
2. The fund's gain for one point of the line's (least squares, with a constant) between 0.80 and 1.20, in the whole and in each half.
3. Mean of (fund + fee/12 - line) x 12 within 0.5 points a year of zero; for TLT within 1.0.

And for the days between months, which the end-of-month question needs:

4. TLT's daily gains against the same mix: correlation at least 0.85, and higher on the same day than with the line one day earlier or one day later.

And for cash:

5. BIL (1 to 3 months, fee 0.1354 a year), monthly, 2007-07 to 2026-11: mean of (BIL + fee/12 - cash) x 12 within 0.25 points of zero.

**If any of 1 to 3 fails for a length, that length is not used. If 10-year or long fails, the round stops there and says why.
If 4 fails, the end-of-month question is not asked. If 5 fails, cash is mended first.**

Before the funds existed, and the yields themselves. Points 6 to 8 decide which older years may be used, not whether the lines stand:

6. The long line against VUSTX (fee 0.20, `xasset-yahoo-VUSTX.json`), 1986-06 to 2002-07: monthly correlation at least 0.95, gap within 1.0;
   daily correlation at least 0.80 and highest on the same day. If it fails, the end-of-month question ends in 1986-05.
7. The long line against the long government bond of Goyal and Welch's file (column `ltr` of
   `history-pred-goyal-welch-2024-monthly.csv`, a real 20-year bond, no fee), 1962-02 to 1986-05: correlation at least 0.90, gap within 1.0.
   If it fails, no question on the long line uses years before 1986-06.
8. The 5-year line against VFITX, 1991-11 to 2002-07: correlation at least 0.95, gap within 0.75. Shown for the older years; nothing hangs on it.

9. The same yields from the other publisher: Treasury's own daily files (`mortgage-treasury/par-yield-curve-rates-1990-2023.csv`,
   `-2024`, `-2025`, `-2026`, dates month/day/year), 1990-01-02 to 2026-12-01, lengths 2, 5, 7, 10, 20 and 30 as used above: of the days both
   have, at least 99 in 100 the same to 0.011. If a length fails, the days are listed and the round stops until it is understood.

And the two programs: every line on every day, and every figure of this check, the same to one part in a million.

## What the lines cannot do

- A yield is a quote for a made-up new bond, not a trade. From 1962 to 1982 it was read by eye off a curve.
- It is taken at about 15:30 in New York; a fund closes at 16:00.
- A fund sells bonds as they shorten and holds many; the line holds one length exactly. A visitor cannot buy the line.
