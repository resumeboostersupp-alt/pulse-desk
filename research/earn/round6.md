# Earn, round 6: trends in company documents, the ground (2026-12-30)

The question: which documents of a company can show that something is turning, what do we hold, what would the rest cost,
and what can be shown now without reading anything new?

Register: `2026-12-30-earn6-company-trends`, `2026-12-30-earn6-industry-rule-stricter`, `2026-12-30-earn6-document-words`,
`2026-12-30-earn6-filing-reaction-right-clock`. Counts: `research/earn/round6.json`, written by `scripts/earn6-count.mjs`.
**No price was read in this round. No trend has been tested against prices.** 2023 and 2024 stay closed.

## 1. The ground

Held on 2026-12-30: 5,489 companies followed, the filing lists of 5,496 (1,989,639 papers since 2019, dates and kinds), and
the reading queue below. One request is one paper, but for a results release it is two (its index, then the release).

| Document | What it can say that the others do not | Held now | Companies | A year of all (2026) | Requests for that year |
|---|---|---|---|---|---|
| 10-K, yearly report | Risks, business, customers, orders in hand, debt due. Checked by an auditor | Figures, counts of words and changes, five new and five dropped sentences a section. No whole text | 3,997 with one read | 3,971 | 3,971 |
| 10-Q, quarterly report | The same figures three more times a year, and what management says moved them | As above | 4,221 | 12,298 | 12,298 |
| 8-K 2.02 with its release | The results weeks before the 10-Q, and the forecast | Word counts, tone and one forecast sentence. The label is not to be relied on (section 7) | 2,458 | 9,539 | about 19,100 |
| 8-K 4.01, 4.02 | Auditor leaves; old figures cannot be relied on | Read as warnings | 216 and 342 | 17 and 35 kept | small |
| Other 8-K (1.01, 2.01, 2.05, 2.06, 3.02, 5.02, 7.01, 8.01) | Contracts, layoffs, write-downs, new chiefs | Date and item numbers. cause3 reads a drawn part | all followed | not counted here | one each |
| NT 10-K, NT 10-Q | The report will be late, and why | Date, as a warning | 442 and 511 | 73 and 91 | none needed |
| 6-K, 20-F | The same for foreign companies | Dates. Yearly figures where they are tagged | the followed ones | not counted | one each |
| 40-F | The same for large Canadian companies | Nothing | none | not counted | list form to add |
| S-1, S-3, 424B, F-1, F-3 | New shares are coming: how many, at what price | Dates. The small-deals page reads some | the followed ones | not counted | one each |
| 13D, 13G | Somebody owns over 5%, and what they want | Dates | the followed ones | not counted | one each |
| Form 4 | What insiders bought and sold | Read by another part of the site | the scan's stocks | already read | none more |
| Forms 3, 5, 144 | First holdings; late small trades; planned sales | Nothing | none | not counted | low value |
| DEF 14A | Pay, votes, and who sits on the board | Nothing | none | about one a company | one each |
| Forms 25, 15 | Leaving the exchange; reports stop | Nothing | none | few | list form to add |
| Comment letters | What the SEC asked about the accounts | Nothing. Public weeks later | none | not counted | several each |
| 13F of funds | What funds hold | fund1's store | by stock | four sets | one large file a quarter |

"With one read" counts companies with at least one such paper read in the exports used here. Kinds marked "not counted" are
in the store by date only. Their yearly number is one store-only query for the next round, not a request.

**What one paper costs.** A yearly report is 5 to 15 MB to download. The shared pace is two requests a second, 14 minutes an
hour: at most about 1,680 requests an hour and 40,000 a day for every SEC reader together. A year of yearly and quarterly
reports (16,269) is about ten hours of those windows. All back years still queued are 43,019 reports and 40,797 releases:
about 125,000 requests, three to four days of the whole allowance if nothing else asked.

**Order of reading, newest first.**

1. Same-day papers: about 195 requests on an ordinary weekday, 350 to 450 for lists, 100 for the feed and figures. The busiest day of 2026 had 586 reports and 360 releases.
2. The 508 recent papers that wait: about 1,360 requests, from 2026-12-31 15:36 UTC, when the SEC's rest ends.
3. cause3's drawn list: one request each, at most 30 a run and 900 a day.
4. The fund reader: about 60 requests once, then about 30 a quarter.
5. Back years, from 2026 down to 2025, then 2022 down to 2019. 2023 and 2024 only when a registered test may read them.
6. New here, last: the words reader, at most 10 a run and 240 a day.
7. Later, each after its own count: 8-K 2.05, 2.06 and 1.01; S-3 and 424B; 13D; DEF 14A.

**Storage.** The database was 2,945 MB at 12:28 UTC against its own alarm at 2,000. So: counts, shares and short passages,
never a whole text. The figures below are estimates until a day of reading has been measured.

| Choice | MB | Ceiling in the code |
|---|---|---|
| First-filed figures of every company, one row each | 12 to 15 once, about 3 a year | 30 |
| Words: marks of the newest four reports | about 9 kB a company, 45 for 5,000 | 60 with the next row |
| Words: counts and passages | about 2 kB a report, 33 a year | as above |
| Words of the newest five reports of all companies | about 100: over the ceiling. 60 MB is enough for about 3,000 companies | the reader stops there |
| Whole texts, packed | not built. Hundreds of MB a year | none |

## 2. Turns in one company's figures

A turn up: the figure two quarters ago was the lowest of the seven quarters up to now and has risen twice since, by at
least a fixed amount; before the low it had fallen by at least that much, within the last twelve quarters. A turn down is
the mirror image. All sums cover twelve months, so a season is always set against the same season.

- A missing quarter breaks the line. It is never zero.
- Each figure is the one first filed for its quarter. A correction never replaces it.
- A turn is known on the day the last of its papers was filed.
- It has **turned back** if half the move or more is gone within the next two quarters.
- Nothing known in 2023 or 2024 is counted or shown. A company's older figures may still be part of a turn known in 2025.

Two programs written apart, one in TypeScript and one in Python from the register's words, agree on 20 made-up companies
(every turn put in was found) and on 200 real ones drawn by lot: 20,264 readings, 1,000 turns, no difference. They also
agree on all 4,229.

| Figure | Companies | Turned up / down now, of those that reported | Turns up / down per 100 quarters | Turned back, of 100 turns | The same changes in random order |
|---|---|---|---|---|---|
| Sales growth | 1,457 | 47 / 33 of 1,082 | 4.5 / 4.8 | 8 | 29 |
| Profit margin | 1,512 | 39 / 38 of 1,133 | 4.6 / 4.2 | 15 | 28 |
| Share count | 3,902 | 64 / 69 of 2,548 | 2.5 / 2.6 | 11 | 21 |
| Months of cash left | 2,423 | 38 / 72 of 846 | 4.2 / 7.6 | 30 | 28 |
| Long-term debt | 2,792 | 31 / 63 of 1,529 | 2.6 / 2.9 | 28 | 23 |

- Turns in sales growth, margin and share count last better than chance. Part of that is arithmetic: a twelve-month sum moves slowly.
- Turns in months of cash and in debt do not. They are noise by this measure and are **not on the page**.
- There are about as many turns as chance would make. A turn is common. It is not a discovery about a company.
- I expected more sales turns to turn back than did. That part of the answer written down first was wrong.

**Not held anywhere as first filed:** inventories, money owed by customers, debt due within a year, spending on plant. The
rules for them are written and tested on made-up companies. The site already downloads the file that holds them for each stock
page and throws them away. A switch keeps them, with no request more. It also takes sales and margin from about 1,750
companies to most of those followed, in about a week.

## 3. Industries

In a quarter, an industry is shown when at least ten of its companies have filed, at least half turn one way, clearly more
than the other way, clearly more than all companies do, and by more than three standard errors. Only companies that have filed
by that day are counted, on both sides, so many papers alone are no trend.

The first rule showed 30 of 100 industry quarters for sales growth. With companies dealt into
industries by lot it still showed 17. Half of it was luck. The stricter rule was registered before it was counted.

| Figure | Shown, of 100 industry quarters | The same by lot |
|---|---|---|
| Sales growth | 5.2 | 0.2 |
| Profit margin | 4.6 | 0.2 |
| Share count | 1.6 | 0.2 |

**Filing season.** Of the 18 sales trends shown 45 days after a quarter's end, 17 still stood at 150 days; margin 21 of 21;
share count 11 of 12. Shown now, on reports for July to September 2026: profit margins rising at 20 of 23 oil and gas
producers, and at 47 of 75 prepackaged software companies.

Two limits. Industry is today's label. Companies that have left the market are mostly missing from these figures.

## 4. The page

Catalysts, "Company documents". It takes the place of "Search filings" and holds that search below the new list: one entry,
and old links still work. It shows the industries, the companies with a fresh turn, since when, the two figures and both
reports with their dates. Each stock page has one line. It says that this does not tell if a stock will rise or fall, and
that nothing here has been tested against prices. It is worked out once a weekday from the store and asks nobody.

## 5. The reader of words: built, off, untested

It sets the risk factors and management's discussion of a report against the company's last four, and looks for eight subjects:
demand, prices, hiring, layoffs, backlog, supply, customers named, going concern. "Happened" and "could happen" are kept
apart. Last in line, 3 papers in its first run, then 10, at most 240 a day. It pauses with every other SEC reader on a 403 or
a 429, and stops by itself when five reports in a row are not in the expected shape. Nothing filed before 2025 is asked for.
The newest five reports of all companies would take about 27,000 requests, 114 days at 240 a day.

**The finders have not read one real passage.** The lot, the sheet, the seal and the judge are ready
(`scripts/earn6-corpus.mjs`): 300 passages, 30 for each subject and 60 that no finder took, at most two a company, two blind
readings, half kept apart and judged once. A finder must be right 85 times in 100 and find 70 in 100, on at least 12 passages.
Until then no finder is on a page. A "missed" sentence is searched for only among those that name a subject at all, so the
share found is somewhat flattering.

Cheaper later: the filings job already downloads each new report. Once its first forward rows are safe, the finders can run
there and ask nothing more for new papers.

## 6. J1 and the tests that never ran

**J1** (`2026-12-13-datafound-j1-filing-reaction`) asked whether a results filing's time puts it on the session that holds
the news. It was never scored. Its 102,956 rows were placed with the SEC's time read 4 to 5 hours late. Its kill rule
says that rows which are not aligned are marked so and read by no study. Nobody needs a score to know that these are not, so
Data status now says it. Its entry and verdict are unchanged. The same check on the right time is registered and built, runs once, and is kept:
`datafound=j1-right`. **Not run.** `datafound=j1` must not be called.

**Never run.** 72 entries read "not yet run" in the ledger. Four kinds:

| Entries | Who runs them |
|---|---|
| filings a1, a2, b1, b2, c1, f1 (2026-12-14) | `filings-score.yml` by hand, when no paper their dates name waits. b2 also needs its 300 labels |
| buys2-quality-value-buy; cause2-what-was-left; weak2-stance-maker-entry-history; catalysts5 (2) with m9's companion; learn1 challenger b; explosive-closes-only | A program exists; each waits for its data or its day |
| Forward records: weather-forward-nbm, options-unusual, gas-weekly-3day, mortgage, catalyst-size and swing-scores against implied, kalshi-dear-maker (2), squeeze-v3, explosive4 (2), revgrowth-forward, signals1 formula, catalysts5-calendar, m7-cheap-arms, s4-extra-forecasts, unlock-tomorrow | Rows are written, or start when their condition is met. The judges' list (`src/lib/algo11/judges.ts`) names most. Two say in the ledger that no grading step exists: catalyst-size and swing-scores against implied |
| sig-01, 05, 06, 07, 08, 11, 13, 14, 16, 18, 20, 21, 22, 23, 24; s4 weather-observed, nbm-percentiles, eia-gasoline, global-temperature, cfb; survivor-free-rules, tiingo-rule-sweep, tiingo-explosive4 audit, revgrowth-extras, devig-two-way, commodity-producer-next-day, index-yield-range, explosive-h4 dealer delta, outside3-combination, value-ranking | **No program of its own was found by a search of the code for its name. Nobody runs them today** |

sig-10 is void: it was looked at before it was scored. The rest are amendments of a running record and have nothing to run
(our-pick-rule, audit1 and audit24, formulas1 (2), learn1 addenda and promotion rule, sentiment7 descriptive count), and this
round's J1. The search is by entry name, so a program that never names its entry would be missed.

**The scorer's repeats.** B1 says a repeat of one warning by one company within 365 days is no new event. The scorer counted
every repeat. It now drops them as the forward judge does, and says how many. The test was never run, so no result changes.

## 7. The stored "forecast cut" label

It was right 24 times in 109. The page no longer receives it, only the company's own sentence. It is still stored, because
the forward record that runs until its judge's day keeps it: that record must not change under way. One finished study read
it (cause5). Its answers rest on a label we do not trust and say so here. `filings-score.mjs` refuses B2 without labels.

**How to mend it.** The same way as section 5, as its own version beside the old: 300 forecast sentences drawn by lot from
results releases of 2025, 2026 and 2019 to 2022, 75 a class by the present rule (raised, cut, kept, none), at most two a company,
two blind readings, 150 to learn on and 150 kept apart, bar 0.85 right and 0.70 found for raised and for cut. "By hand" can
mean two blind AI readings, marked as such: about an hour's work, no paid model, and about 600 requests because the releases'
texts were not kept. Not before the SEC readers' queue is short.

## 8. Faults found on the way

- The stored change in share count is a logarithm. Both programs first read it as a plain ratio. They agreed with each other and were both wrong: two programs do not protect against one shared misreading. Found by a figure below what is possible, mended, counted again.
- The first industry rule let luck through (section 3).
- A company whose SEC file lacks one heading stopped the new figures program. Found by its test.

## 9. Not verified

No real report has been read by the words reader. The figures program has seen only made-up files. J1 on the right clock is
not run. Storage per company and the build's time on the site are estimates.

## Changelog lines

- feature: Catalysts has a new part, "Company documents". It lists the industries and companies whose reported sales growth, profit margin or share count has just turned, with both reports linked. It has not been tested against prices.
- feature: Each stock page now has one line that says if the company's reported figures have just turned.
- feature: The search of filings has moved into "Company documents". Old links still work.
- data: We count a turn only from the figures a company first reported. Later corrections and missing figures are never filled in.
- fix: The stock page no longer receives our own label for a raised or cut forecast, because "cut" was right only 24 times in 109. You still see the company's own sentence.
- fix: Our test of company warnings would have counted the same warning again and again. It now counts each once a year, as we wrote down before.
