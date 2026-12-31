# Earn, round 9: does an industry's reports show the same trend? (2026-12-31)

Register: `2026-12-31-earn9-trends-across-companies`. Rule: `src/lib/trends/waves.ts`. Results: `round9.json`.
**No price was read.** 2023 and 2024 stayed closed. No page was built.

## 1. The answer

**Too few to tell, so nothing is shown.** The rule was met 2 times in 964. The entry asked for 12 separate cases before
readers could judge it. Both cases are more shares at drug companies:

| Quarter | Industry | Now | A year before | All others now | All others a year before |
|---|---|---|---|---|---|
| January to March 2021 | Biotechnology: Pharmaceutical Preparations | 32 of 96 | 10 of 85 | 61 of 611 | 28 of 556 |
| October to December 2025 | Biotechnology: Biological Products | 13 of 34 | 3 of 33 | 59 of 839 | 63 of 758 |

In the newest quarter (July to September 2026) no industry meets the rule.

| Bar, fixed before | Result | Met |
|---|---|---|
| By lot, at most 5 in 100 quarters have a line | 0.3 in 100 | yes |
| At least 5 times as many lines as by lot | 2, against 0.125 on average | yes, but 3 of 200 deals also had 2 or more |
| At least 12 separate lines for the readers | 2 | **no** |
| Readers: right 90 in 100, found 70 in 100 | not asked | no answer |

- The two blind readers were not asked. With two lines the answer is "too few" whatever they say. The entry planned them; this is a step left out.
- Expected: 1 to 4 lines in 100. It was 0.2. I gave one chance in three to fewer than 12.
- A second program, in Python, agrees on all 964: every chance and every line.
- Read 45 days after the quarter's end, one of the two lines stands. At 150 days both do.

## 2. What is held

The files on this computer are the site's exports of 2026-12-30. A dry run of the site read the same 974 companies, with the same count
for each trend, so no new export was needed. 1,161 companies of 119 industries are left after banks, insurers, funds and those
with no industry.

Companies read, July to September 2026 / a year before. Industries with ten or more:

| Industry | Cash low | Keeps more | Fewer or more shares | Slower sales |
|---|---|---|---|---|
| Biotechnology: Pharmaceutical Preparations | 143 / 141 | 41 / 42 | 144 / 142 | 55 / 52 |
| Computer Software: Prepackaged Software | 78 / 78 | 70 / 70 | 67 / 71 | 70 / 70 |
| Biotechnology: Biological Products | 50 / 48 | 10 / 8 | 50 / 48 | 18 / 15 |
| Industrial Machinery/Components | 38 / 42 | 34 / 35 | 38 / 41 | 27 / 31 |
| Business Services | 37 / 36 | 20 / 19 | 35 / 35 | 33 / 32 |
| Medical/Dental Instruments | 34 / 35 | 33 / 34 | 34 / 35 | 28 / 28 |
| EDP Services | 30 / 31 | 21 / 22 | 27 / 30 | 26 / 28 |
| Oil & Gas Production | 28 / 29 | 4 / 4 | 26 / 28 | 22 / 24 |
| Major Chemicals | 26 / 28 | 21 / 22 | 26 / 28 | 22 / 24 |
| Semiconductors | 25 / 23 | 24 / 22 | 25 / 23 | 18 / 16 |
| Hotels/Resorts | 18 / 18 | 4 / 3 | 15 / 15 | 16 / 16 |
| Computer Software: Programming Data Processing | 18 / 18 | 16 / 14 | 9 / 13 | 14 / 15 |
| Telecommunications Equipment | 17 / 16 | 9 / 8 | 17 / 14 | 11 / 10 |
| Medical Specialities | 16 / 15 | 10 / 8 | 16 / 14 | 14 / 13 |
| Natural Gas Distribution | 13 / 15 | 6 / 5 | 13 / 15 | 11 / 11 |
| Auto Parts, O.E.M. | 12 / 12 | 10 / 9 | 12 / 12 | 7 / 7 |
| Industrial Specialties | 12 / 13 | 11 / 12 | 12 / 13 | 9 / 10 |
| Other Consumer Services | 12 / 13 | 6 / 6 | 12 / 12 | 11 / 10 |
| Professional Services | 12 / 11 | 8 / 7 | 11 / 11 | 9 / 10 |
| Restaurants | 11 / 14 | 4 / 2 | 11 / 14 | 9 / 12 |

- 14 of 119 industries have 15 companies read for cash, 13 for share count, 11 for sales, 9 for what is kept of each sale.
- The other industries hold about 4 in 10 of the companies read. Nothing can be said of them.
- A quarter can be used only if it and the year before lie outside 2023 and 2024. That leaves 36 quarters, four of them recent.
- **Words**: the job-cuts finder needs kept new sentences. A lot of 700 companies was fetched in round 7. Of those in scope, 221 have such sentences, all from 2026 papers. Two industries reach 15. There is no year before here, so nothing was counted.

## 3. The rule

An industry has a line when all of this holds: at least 5 companies and 20 in 100 of those read show the trend; at least 10
points more than a year before; at least 10 points more than all others; and a rise at least 10 points greater than theirs.
Then two chances are worked out by counting: that a random group of the same size would show as many, and that it would rise
as much. The larger one must pass a correction (Holm, 5 in 100) for every industry and trend looked at in the quarter, 54 in the newest.

Filing season cannot make a line: shares are of companies read, and both years are read the same number of days after the quarter's end.

**What it misses.** An industry of 15 needs about half of its companies to show the trend. One of 38 needs about 4 in 10.

## 4. Why waiting alone will not mend it

- The sizes alone, without the correction for luck, were met 55 times. By lot it is 17.6 on average, and never more than 35 in 200 deals. So industries do move together more than luck explains. But about one in three such cases would be luck, and the rule cannot say which. This was looked at after the count: it is a hint, not a result.
- Those cases are not to be shown.
- 2,374 companies in scope have some stored paper, and 40 industries would reach 15 if all could be read. At the rate found here that is still under one line a quarter.
- So a new entry is needed, with a rule that finds more, judged on companies and quarters this count has not seen.

**Come back when both hold:**

1. `/api/jobs?numbers=industries` shows at least 25 industries under `enough` for at least three of the five trends. Today it should show 14 for cash and 11 for share count.
2. It is 2027-03-16 or later. Then October to December 2026 can be read, a quarter nobody has counted.

## 5. Who was first, who follows

Within an industry the day filed can say who showed a trend first. With no line in the newest quarter there is nothing to say.
Who follows as supplier or customer **cannot be said**: no such list is held, and none was made up.

## 6. Built

- The rule, its second program, the check by lot and the readers' draw, for the next entry.
- One route that only counts and writes nothing: `/api/jobs?numbers=industries`. It says how many companies can be read by industry, now and a year before, and how many have kept sentences. It never says how many show a trend.
- No page, no switch, no table, no storage, no request to anybody.

## 7. Routes, in order

1. `/api/jobs?numbers=industries`, inside the database window. Expect `quarter` 2026Q3 and `enough` near: cash 14, slower sales 11, keeps more 8, fewer and more shares 11. More if the SEC readers have filled figures since. `enoughWords` is not known.

## 8. Not verified

- The new route ran on a made-up store only. Its time on the live store is not known; it reads what `numbers=build&dry=1` reads, and the kept sentences on top.
- Industry is today's label. Companies that have left the market are missing, so past quarters show survivors.
- That nobody met the bar for readers means the rule itself was never checked by a reader.

## Changelog lines

- data: We checked whether whole industries show the same trend in their reports, such as slower sales or more shares. In 964 checks only two were clear enough, both more shares at drug companies. That is too few to trust, so we show no such list.
