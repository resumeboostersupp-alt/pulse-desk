# earn1: what the site holds of companies' filings, and the order of the work (2026-12-30)

Counts are from the live store at 11:36-11:37 and 12:00 UTC on 2026-12-30, through the site's own status, export and
size routes. No request was made to sec.gov for this round. No price or return was read and no registered test was run.

## In short

- Most of the collection exists and is running. Of the filings since 2018, 155,188 are read or logged and 90,264 still wait.
- **The reader will stop itself before it finishes.** Its tables hold about 325 MB of a 400 MB limit, and my estimate for
  finishing 2018 on is about 420 MB. At the limit it also stops for new filings. Raising it is a decision (below).
- None of the eight unrun tests can run today. Two of them could never have run: one waits for a count that cannot be
  reached, one asks for dates nobody holds.
- A visitor can now search the stored filings by company, kind, date and words.

## 1. What is stored

| What | Held | Still to come | Space |
|---|---|---|---|
| Filing lists (who filed what, when) | 1,989,619 filings of 5,496 companies, 2019 on | kept up weekly | 475.5 MB of 600 |
| Yearly and quarterly reports read (10-K, 10-Q) | 75,924, 2018 on | 44,667 | the reader's tables together: about 325 MB of 400 |
| Results releases read (exhibit 99 of an 8-K) | 71,347, 2018 on | 42,064 | in the same |
| Auditor changes read | 1,652 | 781 | in the same |
| Late notices, amended reports, withdrawn figures (no text read) | 6,265 logged | 2,752 | in the same |
| Could not be read | 875 | | |
| Figures as first stated, on each report | 118,338 reports; figures found for 4,319 of 5,489 companies, all asked | comes with each report | in the same |
| Figures day by day from 2009 | 1,792 companies, 88,274 company-days | 2,526 companies | 9.5 MB of 150 |
| Days and kinds of filings 2011 to 2018 (rise program; no text) | 59 of 3,042 companies | about 6,000 requests | about 8 MB when full |
| Reports of 2001 to 2017 | none | not started | none |

3,041 of 5,489 companies are finished for 2018 on. The database as a whole is 2,803 MB. The reader works company by
company in the order of their SEC numbers, so the 2,448 left are the newer registrants. Reports and releases read, by year:

| Year | Reports | Releases |
|---|---|---|
| 2018 | 10,530 | 5,818 |
| 2019 | 10,990 | 6,245 |
| 2020 | 11,550 | 6,973 |
| 2021 | 12,834 | 7,900 |
| 2022 | 13,627 | 8,524 |
| 2023 | 14,068 | 8,722 |
| 2024 | 14,499 | 8,878 |
| 2025 | 15,203 | 9,075 |
| 2026 | 16,262 | 9,212 |

These report counts (119,563) are higher than the 75,924 read because a report's figures can arrive before its text. The
rise by year is today's list of companies: those that have gone are not in it.

What is kept of a paper: its measures, section sizes, and up to five new and five dropped sentences a section; for a
release, its sentence about guidance; for a warning, its sentence. Whole papers are not kept.

**How late.** A company's list is read again after seven days, so a new filing can take up to a week to enter, then waits
its turn. The newest report read was accepted on 2026-12-24 (UTC), six days before this count. That is too late for "within
the hour" (round 2). Exact lateness could not be measured from outside; the new counts route measures it (below).

**Steady-state gap.** "What changed since last year" sentences are made only when last year's paper was read in the same
run. A report filed from now on will usually get none. Round 11 must keep something to compare with, or read both.

**What the pages show.** The stock page has "What the filings say" (changes, warnings, guidance sentence, all untested).
Row chips show warnings. Catalysts shows dates and the last 72 hours. Until today nothing searched across companies.

**What is left to ask of sec.gov** for 2018 on: about 130,400 paced requests (one a report, two a release or auditor
paper). The run at 10:57 UTC read 480 papers; at 48 runs a day that is about four days, at the average since 12-14 about
nine. For 2001 to 2017 my estimate is 130,000 more requests and about 210 MB.

## 2. The eight tests written down and never run

| Test | What stopped it | As registered, now? | Smallest step |
|---|---|---|---|
| filings-a1, reports that changed least | 2,448 companies unread; the scorer also asked for "every company finished", which each new filing undoes | No | Room, 4 to 9 days, then one push to `builder/filings-run`. The gate is fixed |
| filings-a2, the same from 2002 | Reports before 2018 not started | No | Finish 2018 on, then the older years and their room |
| filings-b1, warnings | As a1. Also 30 warnings an arm read by hand first | No | As a1, plus that hand check |
| filings-b2, guidance raised or cut | As a1, for releases. Also 300 releases labelled by hand and a check script, neither made | No | The labels, which are also round 15's corpus. Under 85% right means void |
| filings-c1, sorting by filed figures | A gate that could never open: 90% of companies with figures, when 79% have any. Its months start in July 2011 and the export starts in 2018 | No | An addendum naming the day-by-day figures from 2009 as the source, before any return is read; then the scorer reads them. About two days of reading left |
| filings-f1, tone | As a1. No scorer was ever written | No | Write the scorer. The tone is on every paper read so far |
| sig-07, moves against what options implied | Collecting, but only where the site stores an option chain | Not until it has 400 reports a half | Read one chain for each stock reporting next session. Judged by 2027-12-31 |
| sig-10, buying before a scheduled report | Needs dates known ten sessions ahead. Every saved calendar day was fetched on 2026-12-02, after the fact | Its own rule makes it void | Record the void |

**sig-10 in figures.** Its rule: under half the reports in a half dated in advance makes that half void. The saved calendar
holds 75,050 reports in the first half (from 2008) and 140,454 in the second. Reports whose date was saved before the
day: none, in both. No return was read. The verdict is not written in the ledger here: about ten generated files repeat
its state and must change together, which is a small round of its own. A new test could use dates predicted from past ones.

**Tests that cover the same ground.** The quality and value test of buys2 used some of c1's figures; c1's report must
say so. No outcome that an open test holds was read here.

## 3. The order of rounds 2 to 50

| Order | Rounds | Why here | Shared with the rise rounds |
|---|---|---|---|
| 1 | 2 with 7: new filings the same day, and an alarm for lateness | The largest gap for a visitor. The small-deals reader already reads the SEC's daily index, which names every filing: no extra request to notice one, one list read per company that filed | Small-deals index |
| 2 | 3, 4: releases and figures | Built. Only finish 2018 on | None |
| 3 | 15, then 9: labelled corpus, guidance | The labels unlock b2 and every clue. 300 is the least | None |
| 4 | 31, 33, 35, 32 as c1, a1, b1, b2, f1 | Each the day its data is whole, unchanged | The test bench, gone companies |
| 5 | 10, 12, 14: 8-K item by item, cash and shares, one-off items | Cash, debt and share counts are stored figures, so they need no text finder | The kinds of news of rise4 |
| 6 | 11: what changed since last year | After the steady-state gap is closed | None |
| 7 | 16 to 20, 22: clue finders, bad news, blind check | Only after the corpus. Nothing shown under 9 in 10 | None |
| 8 | 23 to 25, 28: search page, words, filters, timeline | First piece shipped today; clue filters wait for the finders | None |
| 9 | 8, 13, 21, 26, 27, 29, 30: figures against expectations, orders, strength, lists, brief, this week, saved searches | Each needs one of the above. Orders and backlog need more of the text than is kept | None |
| 10 | 5, 6: years before 2018, missing companies | Big in requests and room, serves only a2 and c1 | Days and kinds 2011 to 2018 |
| 11 | 36, 37: repairs, several clues | Only for finders that passed | Test bench |
| 12 | 39 to 50 | As written; 40 to 42 only show, never rank, until a test passes | Proof page |

**Dropped or cut down.** 32 (drift after good reports) and 34 (kinds of 8-K): the rise program tested 56 and 196 cells on
these dates (rounds 3 and 4) and none held. Running them again on the same dates would be fishing. 38 (good report,
falling price) only if it is written as a new entry for dates not yet seen. Call transcripts stay out.

## 4. What was built

- **Catalysts, "Search filings".** Company or ticker, kind, last 7 to 365 days, words or an exact phrase. Each row has the
  company, what was filed, the New York time the SEC took it in, a link to the paper and the sentence found. It says that
  only kept sentences are searched, and how many companies are read. Nothing is called good news.
- **The guidance line on the stock page** now shows the release's own sentence. It used to say "Guidance raised" or
  "cut", from a rule whose accuracy has never been checked.
- **The scorer's gates** (`scripts/filings-score-lib.mjs` `readiness`) now ask whether any paper inside a test's own dates
  is unread. No bar, window or rule of a test changed.
- **Older years stop 60 MB short of the limit**, so new filings always have room.
- **`/api/jobs?filings=inventory`**: counts by kind and year, lateness, sentences kept, room, requests left. Store only.
- **The limit raised from 400 to 700 MB** is a commit and patch of its own, to take or leave.

No migration is needed (0374 is unused). No route here asks an outside host.

## 5. Limits

- Only companies listed today: those that left are missing, in the search as in the tests.
- The size and time estimates are mine, from today's sizes and rates.
- The search has run on a made-up database of the live store's size (under a fifth of a second), not on the live one.
- The words are those a rule kept. A paper can say a thing the search does not find.

## Changelog lines

- feature: You can now search companies' results, reports and SEC news on the Catalysts page, by company, kind, date and words. Each result links to the paper and shows when it became public.
- fix: A stock's filings panel no longer says "guidance raised" or "guidance cut". That sorting has not been checked for accuracy yet, so the page shows the company's own sentence instead.
- data: The search covers the sentences we keep from each paper, not the whole paper, and a new filing can take about a week to appear. The page says so.

## For the owner

You can now look through company earnings and filings in one place, and read what each said about its forecast in its own
words. It does not yet pick out the good news. For that the site must first show that it reads such sentences right at
least nine times in ten, and that work comes next. Of the eight older filing tests, none can run yet: most wait for papers
still being read, which takes four to nine more days if the storage limit is raised. Nothing here is a reason to buy.
