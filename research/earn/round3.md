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
- To go on: `/api/jobs?mode=filings-before-2019-on`, any time after this is live.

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
