# earn, round 3: the filing clock

2026-12-30. The SEC's lists write acceptance times in UTC. The site read the digits as New York time, so every stored
time was 4 hours late in summer and 5 in winter. This round reads them right in one place, gives a way to put the stored
ones right, and says which records and studies used the late ones.

**What a late time does.** It is never early, so nothing was ever used before it was public. It moves a paper to a later
session in two cases only, always by one session:

- a paper from **11:00 in winter or 12:00 in summer to the close**: the session its news first moved was taken to be the next one;
- a paper from **before 9:30**: the first open after it was taken to be the next day's.

A paper from the evening, which is most results, keeps its session either way.

## 1. Every use of an acceptance time

| Where | What it decides | Before | Now | Live or study |
|---|---|---|---|---|
| `filings/clock.ts` `acceptedAt` | the one reading of the SEC's text | (did not exist) | right | both |
| `history/digest.ts`, `history/sec-filings.server.ts` | the stored list `sec_filings` | late | right | both |
| `filings/define.ts` `digestQueue`, `filings/reader.server.ts` | the reader's queue; what is served to the job; known time and entry session of features and warnings; the export | late | right | both |
| `filings/new.server.ts` | how late new papers reach the site; the alarm for a wrong clock | shown right by turning the column back | right, mended or not | live |
| `filings/search.server.ts`, `filings/view.server.ts` | times on the filings search and a stock's filings panel | shown right by turning the column back | right, mended or not | live |
| `filings/inventory.server.ts` | hours to the list and to being read | late column, so hours too few | right | live (builders) |
| `rise/early.ts`, `rise/early.server.ts` | the days in `early_filings` (2011 to 2018) and its 2019 check | late | right; kept rows read again | study |
| `history/keep.server.ts` `runFilingReactions` | J1's session, stored in `filing_reactions` | late | new rows right (clock 2) | study |
| `history/studies.server.ts` `runJ1` | J1 | late | its own late rows only (clock 1) | study |
| `smalldeals/reader.server.ts` | `small_deals.accepted_at` | late | right | live |
| `smalldeals/forward.server.ts` `writeEntries` | the entry session of the small-deals record | late | **late on purpose** (section 4) | record |
| `ratings6/insider-grade.server.ts` | the session of an insider cluster | late | **late on purpose** (section 4) | record |
| `screener-every.server.ts` | which insider purchases were known by the close, for Opportunities and Best buys | late | **late on purpose** (section 4) | record |
| `filings/forward.server.ts` `writeForward` | the day a filing's reading is written | late | **late on purpose** (section 4) | record |
| `catalysts5/export.server.ts`, `catalysts5/event-session.ts` | the day of every filing, Form 4, 13D and 13G, insider purchase and small deal in the studies' input | late | right, body marked `clock: "right"` | study |
| `sentiment7/descriptive.server.ts` | the session of an 8-K in the news-score description | late from one store, right from the other, so one paper could count on two sessions | right | live description |
| `scripts/filings-features.mjs`, `filings-score.mjs` | entry sessions, from what the site serves | late | right | study, not yet run |
| `scripts/buys2.mjs`, `learn-wl-challenger.mjs`, `catalysts5-study.mjs`, `sig21-fetch.mjs`, `rise2-events.mjs`, `rise3-after.mjs`, `rise4-kinds.mjs` | days read from the two exports | late in every run so far | right in any new export | study |
| `catalyst-id/filing-history.ts` (`catalyst_filings`) | the catalysts found on past moves | right | the same one reading | live |
| `revgrowth-fsds.ts`, `revgrowth-history.ts`, `buys5/study.ts` | when a filed figure was known | right: another SEC file, which is in New York time | unchanged | study |
| `filings/new.ts` | the feed and the daily index | reads no time | unchanged | live |
| `smalldeals/edgar.ts`, `outside/sec-form4.ts`, `calendar.server.ts`, `chart-catalysts`, `media6`, `short-interest`, `sig18` | use the filing day only | not affected | unchanged | both |

## 2. The mend

- **One reading.** `acceptedAt` takes a text that says it is UTC and nothing else. Any other text gives no time; it is never guessed.
- **What is shown is right in any order of deploy and mend.** Every page works the time out from the SEC's own text, kept
  beside the column. Only a row without that text has its column turned back, and the mend never touches such a row. So
  nothing is corrected twice.
- **The stored rows** (`filings/clock.server.ts`): `sec_filings` from its own text; `filing_queue` and `small_deals` take
  the text from `sec_filings` by the paper's number; then the known time and entry session of `filing_features` and
  `filing_events`. A chunk at a time, on from where it stopped, only rows that differ. Running it twice changes nothing.
- **Left out, by name:** rows without the text. The dry count lists how many and which forms. Queue rows among them are
  filled when their company's list is read again anyway, within about a week; no request is made for it.
- **Room.** Changing a row leaves its old copy until it is cleared. The run clears every 100,000 rows, and stops if a table
  has grown 90 MB in one call, if the old copies cannot be cleared, or if the lists reach 580 MB of their 600.
- **Undo** puts the late times back from the same text. Run it before an older build is put back, not after.
- **Migration 0374** only adds: the text on `filing_queue` and `small_deals`, and a clock number on `early_filings` and
  `filing_reactions`, 1 for every row there is.

Routes, in the database window, in this order:

1. `/api/jobs?clock=dry` and `/api/jobs?clock=moves` (reads only)
2. `/api/jobs?clock=mend`, again until it says done; `/api/jobs?clock=status` between
3. `/api/jobs?clock=dry`: nothing left to mend but the rows left out
4. `/api/jobs?clock=mend&again=1` once, half an hour after the deploy, for rows an older instance may have written meanwhile

## 3. Filings from 2011 to 2018

- The table keeps days, not times, so its rows cannot be mended. Each carries clock 1 now. Such a company counts as unread
  and is asked again; the row is replaced when it answers. Nothing is deleted.
- `/api/jobs?rise=early` says how many are to be read again.
- The 2019 check compares only companies read on the right clock with the stored times worked out from the SEC's own text.
  It works before or after the mend.
- Only days are kept, so the clock is checked while reading: a company with more than 5% of its times outside the SEC's
  hours is marked and not kept, and each run says how many such times it met. This is part b, so switch the reading on after it.
- To go on: `/api/jobs?mode=filings-before-2019-on`, once part b is live.

## 4. Records still running

Their rule and their written rows are not changed. Each reads the late time by name (`lateAcceptedSql`), so putting the
column right does not change them. Without that, the insider record would form old clusters again on another day and count
them twice.

| Record | What the late time does to it | What its entry says about a fault | Proposal |
|---|---|---|---|
| `2026-12-14-smalldeals-forward` | a deal filed from 11:00 or 12:00 to the close enters at the next close, a session late | rows are written once and never rewritten; no change of parameters | keep as registered, with a note. A version beside it only if the owner wants one: the deals are few and one session is a small part of its holding time |
| `2026-12-22-ratings5-insider-cluster-forward` | the later of the SEC's time and the time we stored it decides, so the late time matters only if we stored the form within 5 hours | "a change is a new entry" | keep as registered, with a note |
| `2026-12-23-sig1-insider-evidence-known-by-close` (Opportunities, Best buys) | an insider purchase filed in the middle of the day counts from the next session | rows written stay; a change applies to sessions written after it | keep as registered, with a note |
| `2026-12-14-filings-d1-forward` | a paper from before the open is entered a day late | "New York wall clock as digest.ts reads it": the entry names the reading itself | a new version beside it on the right clock, from the first session after the owner's yes. A morning paper is common here, and the next day's open misses the whole first day |

The filings tests that have not run yet (`filings-a1`, `a2`, `b1`, `b2`, `c1`, `e1`, `f1`) have read no result. They will
run on the right clock.

## 5. Studies already judged

No verdict and no figure is changed. The register's entry `2026-12-30-earn3-filing-clock-correction` names each one.

How many papers change their session, from the 192,900 papers of the filings export of 2026-12-30 (results papers: 71,347
of about 114,000):

| Papers | Counted | The news session was one late | The next open was one late |
|---|---|---|---|
| Results (8-K item 2.02) | 71,347 | 2.6% (1,862) | 35.6% (25,399) |
| Quarterly reports | 90,137 | 15.5% | 14.4% |
| Yearly reports | 29,356 | 16.1% | 13.3% |
| Late notices | 1,393 | 10.9% | 15.7% |
| Auditor changes | 224 | 13.4% | 10.7% |
| Other warning papers | 381 | 5.5% | 15.2% |

Agreements, changes of chiefs, other news, stakes, offering papers, insider forms and small deals can only be counted from
the whole store: `/api/jobs?clock=moves`, which reads no price.

**Which way it leans.** A moved paper is entered one session late, so one session of what follows the news is left out. A
real effect looks smaller, up or down. It cannot make one out of nothing. The figure "how much was gone by the open" also
starts a session late for these papers.

| Study | What moved | Worth running again |
|---|---|---|
| `rise3` after results | 2.6% of results filings; where the results calendar has the day too, only the size of the first move, not the entry | yes, with rise4 |
| `rise4` after seven kinds of news | every event is dated by the filing time | yes |
| `rise5` sector waves | 57% of its jumps and drops are dated with a filing's time (counted in `research/rise/round5.md`); some waves are missing, some a day late, and the lean is not known | yes, by a new entry |
| `rise2` first look | some news of a rise's first day stood on the next day | no: it looks at the days around the start |
| `learn3` event family and combined score | results 2.6%; insider purchases, 14 events | no |
| `learn8` edge scan: late reports, offerings, activist stakes | entered a session late, 20 and 60 sessions held | no |
| `ratings5` listing notices | the short opened a session late | no: few events |
| `learn1`, `learn2`, `learn6`, `learn7` stock models | filing counts and filed figures known a session late | no: slow inputs |
| `learn5` best-buy formula and its fair ties | none: insider purchases got a weight of 0 | no |
| small deals, insider clusters, filings record | still running (section 4) | see there |
| `catalysts5`, the filings tests, J1 | not run or not scored yet | they run on the right clock; J1 keeps its own rows |
| `buys5`, `buys7`, `buys2` sales growth, `revgrowth` | none: they read another SEC file that is in New York time | no |

**The one batch.** `2026-12-30-earn3-company-news-right-clock`: rise3's 56 and rise4's 196 cells as one family of 252,
expected answer first, in a commit of its own. The kept parts hold days and not times, so it cannot run from them. It
needs `/api/jobs?catalysts5=days` live. Everything else is ready:

```
SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs days <right days dir>
SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs days <late days dir> late
# for each of the two: a list dir of its own holding board.json, board.bin, opens.bin and opens.json of the kept list
node --max-old-space-size=2500 --experimental-strip-types scripts/rise2-events.mjs <closes dir> <results calendar dir> <its list dir> <counts.json> <its days dir>
# the late one first: the count of events against the first runs (the entry's 2% line), then the right one
RISE_RUN=earn3 node ... scripts/rise3-after.mjs counts|score <list dir> <out.json> [gone.json]
RISE_RUN=earn3 node ... scripts/rise4-kinds.mjs part <list dir> <kind> <part.json>     (seven kinds)
RISE_RUN=earn3 node ... scripts/rise4-kinds.mjs join <list dir> <out.json> <table.json> <gone.json> <seven parts>
python3 -I scripts/rise3-second.py ...                                                  the second program, as before
```

- The path was tried on the kept parts: the days taken out, put through the new way in, give the first runs' events file
  back byte for byte.
- Each script corrects its own part. The entry asks for one family, so the words come from `scripts/earn3-family.mjs
  <out.json> <results right> <news right> <results late> <news late>`, which also prints the 2% check.

**Which prices.** The runs again use the price files kept from the first runs. Since 2026-12-30, 14:02 UTC the study
export may read the repaired price history; the kept files do not hold that repair. Fetching prices anew would change
two things at once, so only the days are fetched.

**Sector waves.** Same two list folders, `scripts/rise5-waves.mjs` and `scripts/rise5-second.py`. Its new entry is drafted
and is put on the register, with the time of that moment, before the run. Its list of tests already says "provisional",
so no second line is shown there.

**Order.** (1) days, late and right; (2) the late side's counts against the first runs; (3) the batch; (4) the waves'
entry, then the waves. Not run in this round: the route was not live yet. **Run on 2026-12-30: see `round4.md`. No answer changed.**

## 6. What a visitor sees

- **The list of tests:** one short line under each test that used the late times: what was late, that it was never early,
  and whether the answer stands, the test goes on by its rule, or it is run once more.
- **Every idea we searched for an edge:** one line naming the four ideas that start from a filing.
- **Small-company deals, the forward test:** it said each deal is followed from the first close after the filing. It now
  says that a deal from the middle of the day is followed from the next day's close.
- Times shown on the filings search and a stock's panel were put right in round 2.

## 7. Not verified

- The mend on the live tables: how long it takes and how much they grow. Tried on a small database only.
- Whether the SEC's own times before 2019 are in UTC too. The pages have the same form; the 2019 check covers 2019 only.
  The reading now says in its note how many times fall outside the SEC's hours: near none means yes.
- The shares above leave out holidays and half days.

## Changelog lines

- fix: Filing times are now read right everywhere on the site, not only where they are shown. They had been read four to five hours late, never early.
- fix: Tests that used the late times now say so in one line. No answer was changed, and the two tests of what stocks do after company news will be run once more with the right times.
- data: Company filings from 2011 to 2018 will be read again with the right times before any test uses them.

## For the owner

The SEC writes its times in one clock and we read them in another, so the site took every filing to be four to five hours
later than it was. It was never early, so no test ever used news before it was public. What it did do is count news from
the middle of the day a trading day late, about 3 in 100 results papers and 16 in 100 quarterly and yearly reports. That
hides a little of what happens right after news. We now read the times right in one place and can put the stored ones
right. No past answer was changed. The two studies of what stocks do after news are written down to be run once more. The
records that are still running keep the rule they started with. Nothing here is a reason to buy.
