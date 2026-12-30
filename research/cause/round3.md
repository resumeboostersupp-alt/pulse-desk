# cause3: the companies' own words

Entry `2026-12-30-cause3-companies-own-words`, alone in its commit, before one such paper was read. Built and OFF. No price after any day was read.

**In short.** A company's own news paper that is not about results stands beside about 1 in 10 big jumps (625 of 6,409) and 1 in 11 big falls (434 of 4,903), against 1 in 30 ordinary days. So its words can name a cause for a tenth of the jumps at most. About half the jumps have no paper of any kind. **This reader does not replace the headline archive.** It covers all open years, to the minute, for the tenth it covers.

## 1. How many papers

Papers read: 8-K on 1.01, 1.02, 2.01, 5.01, 7.01 or 8.01, without results (2.02). "Beside" means it could first move the stock on the day of the move or the session before. Source: the filing days stored for rise7 and rise8; `scripts/cause3-count.mjs`, all figures in `cause3-counts.json`.

| All big moves of the open years | Days | A news paper | of these without results | Results | No paper at all |
|---|---:|---:|---:|---:|---:|
| Jumps | 6,409 | 1,194 (18.6%) | 625 (9.8%) | 2,033 | 3,359 (52.4%) |
| Falls | 4,903 | 997 (20.3%) | 434 (8.9%) | 1,927 | 2,182 (44.5%) |
| Like stocks, same days | 21,330 | 1,032 (4.8%) | 756 (3.5%) | 975 | 18,863 (88.4%) |
| Same stocks, ordinary days | 21,153 | 845 (4.0%) | 703 (3.3%) | 481 | 19,370 (91.6%) |

| Days drawn in cause1 | Days | A news paper | without results | Results | No paper at all |
|---|---:|---:|---:|---:|---:|
| Jumps | 660 | 117 (17.7%) | 57 (8.6%) | 238 | 328 (49.7%) |
| Falls | 660 | 133 (20.2%) | 50 (7.6%) | 275 | 279 (42.3%) |
| Like stocks | 2,518 | 108 (4.3%) | 75 (3.0%) | 116 | 2,232 (88.6%) |
| Ordinary days | 2,466 | 98 (4.0%) | 91 (3.7%) | 59 | 2,240 (90.8%) |

Days with a news paper and no results, all big moves, by year:

| | 2019 | 2020 | 2021 | 2022 | 2025 | 2026 |
|---|---:|---:|---:|---:|---:|---:|
| Jumps | 28 of 308 | 138 of 1,225 | 91 of 864 | 54 of 743 | 164 of 1,579 | 150 of 1,690 |
| Falls | 35 of 365 | 86 of 910 | 77 of 585 | 56 of 715 | 95 of 1,108 | 85 of 1,220 |

By subject, days beside all jumps / falls (a day can count twice): 7.01 or 8.01: 1,119 / 931. 1.01: 228 / 165. 2.01 or 5.01: 30 / 13. 1.02: 18 / 20. The stored days do not tell 7.01 from 8.01.

**Papers to read:** 283 to 523 beside the drawn days; 2,414 to 4,429 beside all of them, drawn ones included. Two bounds, because the stored days do not say when two subjects are one paper. The site counts them exactly, by subject and year, without a request to the SEC, once this is deployed (`papers=enroll` without `go=1`). A foreign company's paper (6-K) stands beside 330 jumps and 329 falls; these are counted, not read.

## 2. Requests

| Way | Requests a paper |
|---|---:|
| Index page, main paper, release | 3 |
| Index page, release | 2 |
| **The filing's one text file, read until the release is in** | **1** |

The third is built. The file also carries the SEC's own minute, which checks the stored one paper by paper. Its form is from the SEC's documentation and **was not seen live**, so the reader takes three papers a run until three were read well, and stops after five answers in a row that look different.

| List | Papers | Time, if every turn comes |
|---|---:|---|
| 1. Drawn days | 283 to 523 | 5 to 9 hours |
| 2. All big moves with matched days | up to 4,429 with the first | 3 to 5 days |
| 3. By lot, without looking at the move | 6,000 stock-days, a paper or more each | 7 days or more |

The third list is new. Papers beside big moves are chosen by what the stock did, so they can never say what usually follows. 6,000 stock-days are drawn from the 56,661 that had such a paper, 1,000 a year (`scripts/cause3-lot.mjs`).

**Last in line.** It asks only from minute 8 of a half hour, when the filings job has made its last call; only if the reader of the same day's papers ran in that very window and left nothing; under the same lease, pace (half a second) and pause as the others. At most 30 a run and 900 a UTC day. A 403 or 429 pauses every SEC reader for a day, and a paper refused with 403 is not asked again. On a busy results day it may get no turn at all; that is meant. The older reports still waiting (84,142 papers at 20:00 UTC on 2026-12-30) lose no minute to it.

## 3. What is kept

`cause_papers` (migration 0389): number, list, state, whether the words are a release's, title (240 characters at most), first paragraphs (1,100 at most), minutes between the file's time and the stored one. Kind, direction and rule version stay empty until the rules pass. Date and subjects are not copied; `sec_filings` has them.

About 1.2 kB a paper, estimated: under 1 MB for the first list, about 5 MB with the second, about 13 MB with all three. In paper years: about 2 MB a year of 2019 to 2022, 2025 and 2026. The reader stops at 30 MB of its own, and earlier if all filings together pass 640 MB (406 MB now; the last 60 MB of 700 stay with new papers). It does not grow by itself.

Words are behind the cron secret, on no page, in no log and in no file here. Closed years are kept out in four places: the list of days, the choice of papers, the reading, and a red line on Data status if one ever got in.

## 4. Sorting them

19 kinds; direction for seven. No text of such papers is held anywhere, **nor of the results releases**: the site keeps only a forecast sentence from those, and the older small-company sample is empty. So there was nothing real to rehearse on; the program ran on made-up papers.

1. **Pool:** once 1,000 papers are read, they are fixed. Lot by number: 300 to learn from, 300 more kept aside (150 was the least asked; with 150, a kind that is 1 paper in 20 would have 7).
2. **Sheet:** number, subjects, title, first paragraphs. Not the list, not the move, not the rule's answer.
3. **Labels:** an AI reader's, and called so. Those kept aside are labelled before the rule is run on them and sealed by a checksum. 60 are labelled twice; under 51 alike, the test is void.
4. **Bars for a kind:** at least 10 papers sorted into it, 85 in 100 right, the lower end of the 90% range at 70, and 70 in 100 of its papers found. Direction for trials, FDA and forecasts: 90 in 100 agree, at most 3 the other way round. The whole: 80 in 100.
5. **A kind that misses is never named in a study.**

`src/lib/cause/sort.ts` holds **version 0: a draft, untested**, so the program runs from end to end. The judge refuses it. Version 1 is written after the first 300 labels.

Expected, from the entry: a release in 7 of 10 papers; routine and other 4 in 10 or more; rules good for buyback, dividend, share sale, chief and being bought; not for contract against partner, product, or the direction of a trial; about 7 in 10 right overall at the first try, under the bar.

## 5. Plan for the round that uses it

One entry for all kinds together, before any price is read beside a kind. Three parts:

- **What came first.** For each jump and each fall with a sorted paper: the paper's minute against the first minute of the move (cause2). "Price first" can mean the newswire was first: said each time.
- **What the kinds are.** Share of jumps and of falls with each kind, beside like stocks and ordinary days. Lists 1 and 2.
- **What was left.** All papers of a kind from list 3, by direction: how many jumped, fell, did nothing; then 5 and 21 sessions from the next price one could get, against like stocks, after costs. List 3 only.

**Power** for the last part. The spread of one paper's result after 21 sessions is about 14 points against like stocks (from rise4's stored cells for agreements); 5 sessions are taken as that scaled by time, about 7. For 80% power under a correction for about 100 questions:

| Papers of a kind | Smallest lead seen, 5 sessions | 21 sessions |
|---:|---:|---:|
| 100 | 2.8 points | 5.8 points |
| 300 | 1.6 | 3.3 |
| 600 | 1.1 | 2.4 |
| 1,500 | 0.7 | 1.5 |

A round trip costs about 0.65. With 6,000 papers a kind that is 1 in 20 has 300: only a large lead can show. Kinds under 100 papers get counts and no verdict. rise4 found all "other news" together level with like stocks, so a small lead is the most one should hope for, in single kinds.

**It would replace** cause4 and cause5 for papers, the forecast half of cause7, and cause8, as one round, **cause4**. Not replaced: analysts (no paper tells of them; they need headlines and go to cause11, attention), and talk of a deal that the company never wrote about.

**The freed rounds, so that there are still 15:**

| Round | New question | Needs |
|---|---|---|
| cause5 | Results days are the largest known group: 2,033 jumps and 1,927 falls. What in the figures and the forecast sets a jump apart from a fall and from nothing? | Only what is stored |
| cause7 | The other side of the deal: when a paper names another listed company as customer, partner or target, does that stock move, and later? | These papers |
| cause8 | The half with no paper at all: how do those jumps begin, by the minute, against jumps with a paper? Slowly or at once, before the open or in the day? | Minute prices (cause2) |

## 6. Brief for the next round: cause3b, reading and sorting

1. **Clock and shape first.** After the first three papers: `/api/jobs?papers=status`. "sameMinute" must equal "compared". If more than 2 in 100 differ by over a minute, time no paper to the minute until it is explained. If papers are set aside as "not in the expected shape", mend `readSoFar`, raise `PAPERS_VERSION`, and tell nobody a count until then.
2. Read 20 papers whole on the sheet for the program's sake: is the title the title? Mend `wordsOfRelease` before the pool is fixed, never after.
3. At 1,000 papers: fetch the parts (`papers=part`, 500 each, `after=` the last number) into a folder outside the repository; `scripts/cause3-labels.mjs pool`, then `sheet ... learn`. Commit the pool's numbers.
4. Label 300. Write version 1 in `sort.ts`, set `SORT_TESTED` only after it passed. Add up to 40 papers of rare kinds for learning.
5. Label the 300 kept aside **without running the rule on them**; `seal`; commit the checksum; label 60 again without the first; `judge`, once.
6. Better if another AI reader than the rule's author labels those kept aside. Say who did.
7. Store kind, direction and version only for kinds that passed.
8. No price, no move, no list number beside a kind in that round. That is cause4, after its own entry.
9. 2023 and 2024 stay closed: their papers are not even listed.

## Changelog lines

- data: We counted the news papers companies file with the SEC beside every big one-day move since 2019, leaving out 2023 and 2024. One that is not about results stands beside about 1 in 10 jumps, and about half the jumps have no paper at all.
- data: A reader for those papers is built and off. It will read only after the day's new filings are done, for our own study, and its words are never shown.
- model: How a rule must sort those papers, and how often it must be right, is fixed before one was read. A kind it gets wrong too often will not be used.

## For the owner

| Question | Answer |
|---|---|
| Will the companies' own papers tell us why stocks jump? | For about 1 jump in 10. Another 3 in 10 come with results. About half have no paper at all. |
| Does it replace the old headlines? | No. It fills a part of the hole, for all years, with exact times. |
| Is it running? | No. It is off and has read nothing. |
| What does it cost? | No money. One request a paper to the SEC, always after the day's new filings. |
| Can you act on this? | No. It is groundwork. |

## Requests and storage

To the SEC: none. To our own site: four reads of counts, inside the window. No table filled; migration 0389 adds one, empty.

## Not verified

- The form of the SEC's text file, and that one request is enough: from documentation.
- Exact numbers of papers, and 7.01 apart from 8.01: the site's own count after the deploy.
- 1.2 kB a paper: an estimate; no real paper was packed.
- The sorting rules: a draft, untested.
