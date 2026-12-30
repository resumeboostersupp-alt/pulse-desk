# rise1: one reader for the 15-year price history, what we hold by year, and the first list of big rises

Run on 2026-12-30 from the deployed store through the site's own export (67 parts, 19,724,918 daily rows, 147.2 MB moved, 68 requests, one database window). No outside host was asked and no Marketstack request was spent. The whole history was read, not a sample.

Four entries were registered before any figure was read: `2026-12-30-rise1-held-back-years`, `-bar-fields-against-yahoo`, `-big-rises-list`, `-listings-gone-by-year`.

This round names **no cause** of any rise and looks at **nothing after** one.

## 1. The reader (rise1-a)

`src/lib/rise/bars.ts` is the one function that gives a listing's daily bars. Prices are on today's share basis, dividends not added back; the close as it was traded that day is given beside it. Splits go only through the site's registered repair steps. Days it refuses, and days it doubts, come with the reason.

### Is each field good enough to use?

| Field | Answer | Figures |
|---|---|---|
| Close | passed earlier, over one year | here 2.83% of 568,204 days apart from Yahoo over the longer span: 7.5% in 2011, 0.8% in 2026 |
| Volume | **did not pass** | 4.58% of 551,399 days apart (line 5%, met); 44 of 300 listings with over a tenth of their days apart (at most 30, **not met**) |
| Open, high, low | **not compared yet** | no deployed route gives them; one run once this round is live |

Where volume goes wrong, read after the result: from November 2025 to August 2026 the store's volume is often too low (a twentieth of the days hold about 70% of Yahoo's figure or less). It is back in line from September 2026. In 2026 as a whole 14.55% of days are apart, in 2024 1.44%. The likely reason is a feed that covered only some exchanges; that is a guess, not checked.

The $1 million a day line is hardly touched: 2 of 2,290 listing-years land on the other side of it by Yahoo's volume. As registered, the list of rises was still made, and it says volume did not pass.

A volume that failed comes back empty from the reader unless a caller asks for unchecked fields by name.

## 2. What we hold, by year (rise1-b)

| Year | US listings with daily bars | of them stocks on the site's lists | Results filings | Agreements | Deals closed | Other news 8-Ks | Insider-form days | Short-interest rows |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2011 | 2,980 | 1,923 | none | none | none | none | none | none |
| 2012 | 3,147 | 1,986 | none | none | none | none | none | none |
| 2013 | 3,332 | 2,070 | none | none | none | none | none | none |
| 2014 | 3,550 | 2,165 | none | none | none | none | none | none |
| 2015 | 3,744 | 2,265 | none | none | none | none | none | none |
| 2016 | 3,940 | 2,345 | none | none | none | none | none | none |
| 2017 | 4,151 | 2,431 | none | none | none | none | none | none |
| 2018 | 4,381 | 2,538 | none | none | none | none | none | none |
| 2019 | 4,557 | 2,617 | 9,367 | 4,060 | 531 | 13,206 | 89,130 | none |
| 2020 | 4,794 | 2,687 | 10,609 | 5,151 | 458 | 17,442 | 106,812 | none |
| 2021 | 5,703 | 3,071 | 11,767 | 5,687 | 708 | 18,529 | 125,682 | none |
| 2022 | 6,186 | 3,228 | 12,738 | 4,600 | 511 | 16,928 | 126,759 | none |
| 2023 | 6,728 | 3,321 | 13,250 | 4,993 | 485 | 18,734 | 134,834 | none |
| 2024 | 7,504 | 3,450 | 13,743 | 6,052 | 536 | 20,080 | 142,568 | none |
| 2025 | 8,586 | 3,579 | 14,139 | 6,852 | 647 | 22,356 | 143,218 | none |
| 2026 | 10,087 | 3,746 | 14,554 | 7,015 | 784 | 23,546 | 153,018 | 68,860 |

2011 is only its last two weeks. Filing counts begin in 2019: that is where the stored filing history starts.

**Who is missing.** Of 10,087 US listings with a history, **1** has no price in the last 30 days. So the history is of companies that are still here. Stocks that failed, were bought or went private before late 2026 are almost all missing. That leans every count of a past year low, more so the further back, and makes the survivors look like the normal case. A company bought at a high price is a rise we do not see; so is a company that jumped and later failed.

The ticker list we keep for research has 22,391 US stocks, of which 15,382 no longer trade. How many of each year's stocks those are, and how many we hold, is a registered count that runs on the server (`?rise=gone`); it has **not been run**, because the route is not live.

Leaving dates are recorded by the site only since 8 December 2026: 36 stocks and 4 ADRs so far.

**What this means for the search for causes.** 3,299 of the 16,846 rises on the main list ended before 2019, when we hold no filing at all. Their dates of results, deals or filings would have to be fetched first, or those years left out and named.

**News and the economy, by year: not counted yet.** The export does not carry them. `?rise=years` counts both (with Congress trades, IPO papers, dividends and splits) once the route is live.

One oddity: offering filings jump from 12,947 in 2025 to 106,324 in 2026. The likely source is banks' daily note prospectuses. Leave those out before offerings are used for anything.

## 3. The list of big rises (rise1-c)

3,746 US stocks, 3,766 sessions from 2011-12-27 to 2026-12-24. A rise counts when it beats both SPY and the middle of the stocks like it (same price band and trading size) by the line. It is listed on the first day it gets there, once a window. "Main" means that at the start the stock traded at $5 or more and $1 million or more a day; the rest are "smaller names".

| Window | Line | Main list: rises | Stocks | Over SPY's line alone | Taken out as suspect | Held back (2023, 2024) | Smaller names: rises | Smaller: suspect | Smaller: held back |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 15% | 8,637 | 2,118 | 9,608 | 66 | 1,983 | 13,236 | 521 | 3,355 |
| 21 | 40% | 5,301 | 1,689 | 6,128 | 43 | 1,129 | 5,996 | 230 | 1,784 |
| 63 | 75% | 2,004 | 1,085 | 2,259 | 26 | 476 | 2,379 | 161 | 854 |
| 252 | 150% | 742 | 588 | 848 | 21 | 299 | 860 | 80 | 455 |
| 756 | 300% | 162 | 155 | 171 | 9 | 160 | 245 | 25 | 222 |

Rises for which there were too few like stocks: 0 on the main list, 1 of smaller names. The same move is often on more than one window's list, so the rows cannot be added up as separate events.

Left out: 6,340 US listings the site's lists do not call a stock (funds, notes, preferred shares, warrants, and stocks too small or new for the lists), 60 foreign ones, 166 with only a two-year history.

### By year of the last day, main list

| Year | 1 session | 21 | 63 | 252 | 756 |
|---|---:|---:|---:|---:|---:|
| 2012 | 157 | 53 | 11 | 0 | 0 |
| 2013 | 171 | 106 | 46 | 31 | 0 |
| 2014 | 219 | 95 | 37 | 22 | 0 |
| 2015 | 269 | 130 | 40 | 32 | 21 |
| 2016 | 303 | 182 | 66 | 22 | 6 |
| 2017 | 275 | 149 | 53 | 42 | 13 |
| 2018 | 387 | 217 | 83 | 47 | 14 |
| 2019 | 383 | 223 | 82 | 30 | 19 |
| 2020 | 1,368 | 872 | 330 | 105 | 38 |
| 2021 | 925 | 569 | 213 | 141 | 34 |
| 2022 | 783 | 648 | 221 | 60 | 17 |
| 2025 | 1,621 | 868 | 321 | 0 | 0 |
| 2026 | 1,776 | 1,189 | 501 | 210 | 0 |

2025 has no 252-session rises, and 2025 and 2026 have no 756-session ones, because those windows reach back into the held-back years. The first years are empty for the same kind of reason: the window needs its history first. More stocks are in the store each year, so the counts also grow for that reason alone.

### By size at the start (dollars traded a day), main list

| Size | 1 session | 21 | 63 | 252 | 756 |
|---|---:|---:|---:|---:|---:|
| $10M-100M | 3,602 | 2,203 | 808 | 301 | 46 |
| $1M-10M | 3,444 | 2,216 | 880 | 360 | 106 |
| over $100M | 1,591 | 882 | 316 | 81 | 10 |

### By today's sector, main list

| Sector | 1 session | 21 | 63 | 252 | 756 |
|---|---:|---:|---:|---:|---:|
| Basic Materials | 220 | 220 | 78 | 30 | 0 |
| Consumer Discretionary | 1,770 | 967 | 358 | 143 | 36 |
| Consumer Staples | 120 | 85 | 25 | 11 | 5 |
| Energy | 346 | 356 | 154 | 64 | 2 |
| Finance | 638 | 285 | 99 | 27 | 6 |
| Health Care | 2,299 | 1,542 | 613 | 211 | 47 |
| Industrials | 881 | 482 | 183 | 73 | 10 |
| Miscellaneous | 106 | 72 | 22 | 9 | 2 |
| Other | 34 | 8 | 2 | 1 | 0 |
| Real Estate | 155 | 57 | 14 | 3 | 1 |
| Technology | 1,864 | 1,100 | 409 | 155 | 49 |
| Telecommunications | 75 | 47 | 15 | 7 | 2 |
| Utilities | 129 | 80 | 32 | 8 | 2 |

### Against what was expected

| | Expected | Found |
|---|---|---|
| 1 / 21 / 63 / 252 / 756 sessions | 6,000 / 5,000 / 3,000 / 1,500 / 400 | 8,637 / 5,301 / 2,004 / 742 / 162 |
| Most rises in | 2020 and 2021 | 2026 and 2025 for one day; 2026 and 2020 for 21 and 63 sessions |
| Largest sector | health care | health care |
| Smallest size has over half | yes | no: 40% of one-day rises, 42% of 21-session ones |
| Wrong in the hand check | about 3% | 2.5% |

### The 200 read one by one

200 rises drawn by lot, 40 a window. They were read by the AI model that built this round, not by a person.

- 195 right, **5 wrong**, none undecided: **2.5% wrong, 95% range 1.1% to 5.7%**.
- All 5 are the same fault: **the ticker belonged to another company then**. The price move is real, but today's company of that name did not make it (VG, ARRY, AKTS, SI, TLN). The history shows a long gap between the two companies in each case.
- No gain was found wrong through a bad price or split. NSP's gain is right, but the starting price printed beside it is not (see known faults).
- 73 of the 200 could be set beside Yahoo at both ends, and all 73 agree. The other 127 have no second source here and were judged on their own closes, volumes and splits.

As registered, nothing was removed because of this. Over the whole main list 277 rises (1.6%), of 61 stocks, come before a gap of 120 sessions or more, and 2,112 (9.3%) of the smaller names. Some of those gaps are trading halts or lost data, not a second company. **The next version should cut a history at such a gap; that is a new entry.**

### Known faults of the list

- The "price then" is doubled or worse for some stocks whose split is stored twice (NSP in 2016: $84.92 given, about $42 right). It decides only the $5 line and the price band, not the gain. 61 main-list rises start before a repaired split; at most 7 of them could belong on the other list.
- Sector is today's, not the sector then.
- **SPY has no row for five sessions of 2026** (7 and 8 April, 9, 10 and 15 June), though stocks do. As registered, windows run on SPY's rows, so 57 one-session rises on the main list and 46 of smaller names really span two or three sessions.
- **The last days are thin.** From 15 December 2026 on, fewer and fewer stocks have a bar: 476 of 3,746 on 24 December, because only the most traded names are priced daily while the history download runs. Read the list as complete to 14 December.

### Worked out twice

`scripts/rise1-second.py` is a second program in another language that shares no code with the first. Both lists agree row for row, figures included: 16,846 and 22,716 rises, and the same number held back in every window.

It took three runs to get there, and the first list was never changed. The second program first read names the site's lists had dropped and three holidays with a stray SPY row, and was stopped before a result. Its next run matched the whole main list and differed on 22 rows of smaller names: it had measured holes by SPY's rows, which lack five sessions. Measured in real sessions, nothing differs.

The list itself is not in this repository, because the provider's rows may not be passed on. Main list: 16,846 rows, sha256 `21f6da35e4e3cf4ad49fa27c1fa49aba8862ad5843a622293412c8cf83f0c37d`. Smaller names: 22,716 rows, sha256 `5b99c1ba2079052a1cb08982bd38726d2ea1774ab7c1fbcc9915c7e22a39d47e`.

## Not verified

- Open, high and low: not compared with anything.
- The two new counts (`?rise=years`, `?rise=gone`) and the paged reader (`?rise=bars`): tested on a made-up database only, never on the live one.
- The reader's second implementation starts from the site's export, so it covers the doubts and the traded price, not the split repair and refused days that come before the export, and not open, high and low.
- Why volume was low in late 2025 and 2026.
- 127 of the 200 hand-checked rises have no second source.

## Turning it on

1. Deploy. No migration and no setting is needed; nothing on any page changes.
2. In a database window: `node scripts/rise1-fetch.mjs bars <folder>`, then once `scripts/rise1-check.mjs bars <folder> <yahoo cache> <out.json>`; put the three answers in `FIELD_CHECK` of `src/lib/rise/bars.ts`.
3. In a window, read `/api/jobs?rise=gone` and `/api/jobs?rise=years` once each and add them to section 2.

## Left out on purpose

- A page for the list: it names no cause yet, and a table of past winners invites the wrong reading.
- Funds, warrants and preferred shares.
- The 5-minute and live prices: they do not reach back far enough.

## Changelog lines

- We made a first list of big stock rises since late 2011: 16,846 entries for stocks that were easy to trade at the time. One long climb can appear under more than one time span. In a check of 200, 5 belonged to an older company with the same ticker. Rises touching 2023 and 2024 are counted but kept closed for a later check. It does not say why they rose or what to buy.
- That history covers companies that still trade. Those that failed or were bought are almost all missing, so past years look better than they were.
- We checked our stored trading volume against a second source and it did not pass. The new price reader does not hand it out as a checked figure.
