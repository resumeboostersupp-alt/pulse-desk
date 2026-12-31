# Earn, round 8: trends in one company's own numbers (2026-12-31)

Register: `2026-12-31-earn8-number-trends`. Finder: `src/lib/trends/numbers.ts`. All results: `round8.json`; seals: `round8-seals.json`.
**No price was read, and whether these trends pay was not tested.** Earn7's test of similar turns found nothing clear.
Everything is behind two switches, both off.

## 1. The answer

Ten kinds of trend were judged once, on 304 real company-quarters of 304 companies kept apart. Five passed and may be shown.
The bar, fixed before: right at least 90 in 100, found at least 70 in 100, at least 12 taken and 12 there.

| Trend | Right of taken | Sure lower end | Found of there | Answer |
|---|---|---|---|---|
| Sales growth slowed or ended | 39 of 42 | 81% | 39 of 43 | **passed** |
| Keeps more of each $100 of sales (gross margin) | 31 of 31 | 89% | 31 of 38 | **passed** |
| Cash is running low (under 12 months) | 27 of 28 | 82% | 27 of 27 | **passed** |
| More shares | 28 of 28 | 88% | 28 of 39 | **passed** |
| Fewer shares | 25 of 25 | 87% | 25 of 34 | **passed** |
| Sales growing faster | 41 of 48 | 73% | 41 of 44 | did not pass: wrong too often |
| Keeps less of each $100 of sales | 27 of 28 | 82% | 27 of 39 | did not pass: misses too many (69 in 100) |
| First profit | 14 of 23 | 41% | 14 of 15 | did not pass: wrong too often |
| First loss | 9 of 10 | 60% | 9 of 12 | too few to tell |
| Cash from the business turned positive | 4 of 5 | 38% | 4 of 6 | too few to tell |

- Expected before: six to eight pass. Five did.
- The bar is on the share seen. None of the five has a sure lower end of 90%.
- Good and bad are both among the five, as the entry asks. But the good side is thin: two of five, and neither is about growth. The page says which trends it does not show.
- A failed kind needs a new version, a new lot and a new entry.

## 2. What is held

Counted on the files earlier rounds took from the site, so no request was needed: 2,013 companies, 1,161 after leaving out
banks, insurers, funds and those with no industry, 54,225 quarter-ends.

| Figure | Companies |
|---|---|
| Sales of 12 months | 972 |
| Net profit | 1,150 |
| Cash from the business | 1,149 |
| Gross margin, worked out | 865 |
| Share count | 1,153 |
| Months of cash | 663 |
| Operating profit, goods in store, bills owed by customers, debt due, spending on plant | none |

The last row waits for the kept figures (`company-figures`, on, empty until the SEC readers resume). Ten more kinds
that need them are written and registered as part two. None is worked out for a page before it has passed its own judging,
which waits for 1,000 companies.

## 3. How a trend is found, and what must not make one

Each figure is a sum of 12 months, set against the same a year before, as first filed. It must be steady over the last four
quarters. Left out, with how many times each caught one in the 304:

- **One quarter made most of it** (a purchase, a one-time item, one big order): 89.
- **A split or a merger's new shares** taken for a share trend: 23.
- **Corrected later** by the company: 6.
- **A changed year end or a missing quarter**: the line of quarters breaks there and nothing is said.
- **Banks, insurers and funds**: never read.

A merger is caught only by its jump. One paid for slowly, or a small one, can still look like growth. The finder does not know of any purchase by name.

## 4. The corpus, and its weak points

- Drawn by a fixed rule from 30,083 company-quarters of 1,090 companies, one a company: 360, of them 56 to work on and 304 kept apart. Papers filed in 2023 and 2024 were not drawn.
- Two AI readers answered from the figures alone, with no name, no date and no rule of ours. They differed on 41 of 1,520 answers; a third settled those. Answers were sealed before the finder read them.
- **The readers are AI, of the same model as each other and as the builder.** They can share a blind spot. No person has labelled any of it.
- The lot has more likely cases than chance would give. So "right" and "found" hold for such a lot, not for all companies.
- **The rules were mended once, on the 56 only.** The first version missed 40 to 80 in 100. The entry's bar allows mending on that part, but its stopping line says no number changes after the draw. The two do not agree, and we say so. The lot, the bar and the 304 did not change.
- What was mended: "steady" now means at least two of four steps that way and no more than half given back (before: three of four, with the last two). The limit on one quarter's share is now set by figure, 0.65 to 0.85 (before: 0.70 for all). The rule on sudden jumps no longer holds for sales or gross margin. A first profit counts as backed by cash also when the cash used fell by a third.

## 5. The page

- **Stock page**: "What the numbers show", at most three lines, one good and one bad first. Each has the two figures, their months and a link to each stored report. It takes the place of the one line of round 6 while it is on.
- **Catalysts, Company documents**: a filter by trend, newest report first, up to 100 companies, above the search.
- No score, no rank, no call. No BUY reads any of it. Both places say we found no proof that such trends move a stock.
- On the same files, with 2026-12-30 as the day: 974 companies can be read and 422 show a line. More of each $100 109, fewer shares 154, more shares 109, sales slowed 102, cash low 28. These are not live counts.
- Two fresh AI readers read the words on ten made-up companies, without the code or a key. Both got all ten right and saw no advice. Changed after them: the words for gross margin, the list of what could not be checked, a line that no trend does not mean all is well, and the list of how often we read the reports right. The new words were not read by a fresh reader.

## 6. Routes, in order

1. Migration 0413 (one new table, `company_figures_more`).
2. `/api/jobs?numbers=status`: both switches off, counts of what is held.
3. `/api/jobs?numbers=build&dry=1`: counts, writes nothing. Compare with section 5.
4. `/api/jobs?mode=number-figures-on`: keeps six more figures from the SEC file already downloaded. No request.
5. `/api/jobs?mode=number-trends-on`, then `/api/jobs?numbers=build`. The page shows from here. After that company-trends.yml does it each weekday.
6. Later, at 1,000 companies of kept figures: `?trends=part` and `?numbers=part` for part two.

Storage: at most 12 MB for the table (its own stop) and under 1 MB for the lines. Expected in all: about 11 MB.

## 7. Not verified

- Nothing ran on the live store: not the build's time there, the counts, nor how many lines find their report's link.
- The size of the six figures is worked out from a made-up row, not measured.
- Part two has judged nothing.

## Changelog lines

- feature: Stock pages can show "What the numbers show": up to three trends in the company's own reports, good and bad, each with its figures and a link to the report. It is off for now.
- feature: "Company documents" can list companies by trend: cash running low, sales growth slowed or ended, keeping more of each $100 of sales, fewer shares, more shares. It is off for now.
- data: We checked our trend finder on 304 real company reports. Five of ten trends were good enough to show. Sales growing faster and a first profit were wrong too often, so they are not shown.
- data: These trends are facts, not a forecast. We have found no proof that they move a stock up or down.
