# Earn, round 7: what ran, the first words judged, and what waits (2026-12-31)

Register: `2026-12-31-earn7-kept-sentences-lot`, `2026-12-31-earn7-forecast-label-lot`, `2026-12-31-earn7-do-turns-pay`.
**No price after a company's turn was read.** 2023 and 2024 stay closed. Round 6's note is not changed; its estimates are
corrected here.

## 1. What ran, against round 6's estimates

Read from the site at 2026-12-31 02:30 UTC.

| What | Round 6 said | Measured |
|---|---|---|
| The page's build | not known | 7 seconds, 419,260 bytes, 4,215 companies, 290 turns, 2 industries. Round 6 counted 4,229 companies on its exports |
| Companies read for sales, margin, shares | 1,457, 1,512, 3,902 | 1,431, 1,491, 3,894 |
| Kept figures, a company | 5.6 kB | nothing yet: on since 01:05 UTC, 0 companies. The SEC readers rest until 15:36 UTC |
| Words, a report | 2 kB | nothing: the reader is off |
| Share of reports whose parts are found by form | not known | nothing yet |
| Reports and releases waiting | 43,019 and 40,797, about 125,000 requests | 44,703 and 39,439, 126,027 requests |
| Requests to mend the forecast label | 600 | 300 at most. The first half needed none: the site keeps the sentence |

One thing to watch: the store of filing lists holds 570 MB (1,990,354 papers) and stops by its own rule at 629 MB.

## 2. The first words judged, without one request to the SEC

The site keeps up to five long new sentences a section of each report it has read. 3,914 of them, from 700 companies drawn by
lot, gave a first lot. It is smaller than planned: some subjects are rare among such sentences. 176 sentences were drawn, 91 to
work on and 85 kept apart. Two AI readers started fresh labelled all of them blind. The labels of the half kept apart were
sealed in a commit (`round7-seals.json`), as was version 2 of the finders, before either was judged.

| Subject | There, of 83 clear | Version 1: right of taken | Version 2: right of taken | Version 2 found | Answer |
|---|---|---|---|---|---|
| Job cuts | 14 | 13 of 13 | 13 of 13 | 13 of 14 | **passed**, both versions |
| Demand | 7 | 3 of 3 | 6 of 6 | 6 of 7 | too few to tell |
| Hiring | 6 | 6 of 13 | 5 of 8 | 5 of 6 | too few to tell |
| Prices | 5 | 2 of 3 | 2 of 4 | 2 of 5 | too few to tell |
| Supply | 0 | 0 of 2 | 0 of 2 | none there | too few to tell |
| Backlog, customers, going concern | 0 | none | none | none there | too few to tell |

- The bar was 85 in 100 right, 70 in 100 found, 12 sentences. With 13 of 13 right, the sure lower end is 83 in 100.
- Weighed by all the sentences the lot was drawn from, version 2 finds only 24 in 100 of what is said of demand and 3 in 100 of prices. Most such sentences use words no rule looks for.
- The pass holds for long new sentences kept by the site, and for nothing else. The reader of whole reports still needs its own lot.
- Expected: layoffs and backlog pass, five of eight at most. Layoffs did; backlog hardly occurs here.
- No page uses a finder.

## 3. The forecast label

262 forecast sentences of 262 companies, one release each. 300 were planned, but only 12 with no label were there to draw.
131 were kept apart; the two readers differed on one of them.

| Label | The stored label, right of taken | New rules, right of taken | New rules found | New rules |
|---|---|---|---|---|
| Raised | 38 of 50 | 37 of 43 | 37 of 39 | **passed** (sure lower end 75 in 100) |
| Cut | 14 of 49 | 9 of 15 | 9 of 14 | did not pass |
| Kept | 18 of 25 | 18 of 23 | 18 of 20 | did not pass |

The old label "cut" is wrong seven times in ten here too. It stays stored, because a running record keeps it, and no page
gets it. The new "raised" may not be shown yet: part B, 150 whole releases, must first say how often a release's raise is
missed. That is 300 requests, last in line. "Cut" needs a new version, a new lot and a new entry.

## 4. J1 on the right clock

It ran once: 71 results filings have the SEC's own time kept. The three parts had 28 of 300, 17 of 100 and 0 of 100 cases.
**That is no answer.** The ledger now says so and shows it as open. The same route counts again as long as no part has
enough, and stops for good once one is judged. 43 of the 71 lacked a closing price. When enough will be in is not known.

## 5. Do turns pay? Ready, not run

The entry fixes one main question: over 63 trading days, did a good turn beat like stocks and a bad turn trail them?

- Clock: the day the last of the turn's reports was filed; buying at the next open.
- Beside: stocks alike in sector, size and swing on the same day. Costs are taken off. 2023 and 2024 are left out.
- Cases: 3,492, of 1,365 stocks, in 129 months. The smallest gap it can show is 1.8 points; a single group needs 4 to 4.5.
- Expected: nothing clear, 85 in 100.
- Two programs written apart agree on every event of five made-up markets, on every one of the 24 answers, and on all 5,564 real events (3,998 with like stocks), without a gain being read.
- Both take figures and turns from round 6's second program, so a fault there would be shared.
- 1,241 of 4,229 companies have no price series here. Companies that left the market are mostly missing.
- The real count refuses to start without `EARN7_GO=yes`, and runs once.

## 6. Papers held by date only, and the one to read next

Counted from an export of 2026-12-30: stored papers by the day they could first move a price, listed stocks only.

| Paper | 2019 | 2020 | 2021 | 2022 | 2025 | 2026 | All six |
|---|---|---|---|---|---|---|---|
| 8-K 2.05, costs of closing or job cuts | 109 | 152 | 62 | 132 | 193 | 191 | 839 |
| 8-K 2.06, write-down | 49 | 51 | 32 | 25 | 55 | 43 | 255 |
| 8-K 2.03, new debt | 1,733 | 2,455 | 2,318 | 1,984 | 2,655 | 2,751 | 13,896 |
| 8-K 3.03, change to holders' rights | 302 | 368 | 402 | 360 | 666 | 787 | 2,885 |
| 8-K 5.07, votes | 2,467 | 2,726 | 3,038 | 3,413 | 4,023 | 4,275 | 19,942 |
| 6-K, foreign company's news | 11,501 | 13,472 | 15,053 | 17,993 | 23,866 | 25,965 | 107,850 |

S-3, 424B, 13D, late notices and the other 8-K items are not in that export. `/api/jobs?filings=forms` counts them all by year
in one query over the store, with how many were ever opened.

**Proposal: read 8-K item 2.05 next, and only that.** One request a paper: 839 for the six open years, about half an hour of
the SEC readers' shared allowance, then about four a week. It says how many jobs go, what it costs and until when, which
no stored figure says before the next quarterly report. It is also the one subject whose finder passed. About 2 MB once, at
2 kB a paper: an estimate.

## 7. What waits, one command each

- **The four kept figures** (unsold goods, money owed by customers, debt due soon, plant spending): `scripts/earn7-ready.mjs figures`. It fetches the kept figures, lays both programs side by side on 200 companies, counts only if they agree in full, and writes a sheet of 20 reports to check by hand. It waits for 1,000 companies. Both programs agree on made-up files in the site's own shape. The kept figures begin in December 2019, so there will be fewer turns to judge. The sheet needs the filed papers opened by a person or by the site; this computer may not ask the SEC.
- **The lot of the words reader**: `scripts/earn7-ready.mjs words`. It fetches, draws the lot and writes both sheets. The reader must be on first.

## 8. Entries nobody runs

By what each entry says it needs. Whether every store it names is filled was not checked. **No verdict is changed here.**

| Proposal | Entries | Why |
|---|---|---|
| Build first, cheap: data stored or one small public file | devig-two-way; commodity-producer-next-day; index-yield-range; outside3-combination; sig-08; sig-21 | Hours each. No new reader |
| Build once, as one weather program | sig-01, sig-13, s4 weather-observed, s4 nbm-percentiles | Same stations, prices and outcomes |
| Build once, as one program on companies that have since gone | survivor-free-rules, tiingo-rule-sweep, tiingo-explosive4 audit, sig-14, m7-cheap-arms | One store. Check first how full it is |
| Build later: needs months of stored option prices or odds | sig-05, sig-06, sig-07, sig-16, sig-23, s4-eia-gasoline, s4-cfb, s4-global-temperature | Worth it only if the rows are there |
| Build later: a large bulk file | sig-11, sig-24, revgrowth-extras | A reader of its own |
| Close as "will not be run" | explosive-h4 dealer delta (no source of open interest we may read); sig-18 (no history of later months' prices); sig-20 and sig-22 (8 and 12 cases a year: years until the count is reached); learn1 value-ranking (an order of what to try, with nothing to run) | Cost without an answer |

## 9. The words of the page

A fresh AI reader who had not seen the page was given ten rows and four questions: what changed, since when, how sure, what
it does not say. It could answer the first. It had to guess the second, and tripped over "half undone", "a clear amount" and
"by chance". The old words also called a fall that slows from 57% to 19% "sales growth turned up". Now each row says what the
company does now ("Sales are still falling, but more slowly"), after which month it turned, before and now, each with its report. How often
such a change lasted stands above the list. A second fresh reader could say what changed for all eleven, and named five more
phrases that could be read two ways; those are mended too, but not read by a third. The page was drawn at phone and desktop
width from the stored build and looked at.

## 10. Not verified

Nothing on the site was changed or drawn there. The kept figures and the words reader have seen no real paper. Labels are an
AI reader's. The count of S-3, 424B and 13D papers waits for the new route.

## Changelog lines

- fix: "Company documents" now says in plain words what a company's sales, profit or share count is doing, when that changed, and what it was before. Before, sales that fell more slowly were called "turned up".
- feature: Each list in "Company documents" says how often such a change lasted the next half year: 92, 85 and 89 of 100 past cases for sales, profit and share count.
- fix: "Company documents" shows the names of more companies, not only their tickers.
- data: We checked our word finders on report sentences they had not seen. Only the one for job cuts was good enough, on long new sentences. No page uses it yet.
- data: A new way to tell from a company's own sentence that it raised its forecast was right 37 times in 43. The one for a cut was right 9 times in 15 and is not used.
