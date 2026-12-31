# Earn, round 13: why few companies hold a sentence on doubt, and which company names which (2026-12-31)

Register: `2026-12-31-earn13-who-names-whom`, entered alone before its finder was written. Counts: `round13.json`; fingerprints:
`round13-seals.json`. **No price was read, nothing was judged, no page changed.** One migration, `0421_report_names.sql`. Everything new that
writes is behind one switch, off.

## 1. Why the count was under what round 12 expected

Round 12 expected 35 to 100 companies with doubt and 30 to 80 with weak checks. The site counted 22 and 26 at 18:35Z, and 24 and 26 at 21:31Z.
The bar stays, and `company-signs-said` stays off.

**The finder does not look like the cause. The expectation was wrong.** It used the share found among all companies. The page counts only companies on
our own stock lists, and those are larger: their stored sentence is more often the auditor's standing words.

| Reports after 2025-12-31, one a company | Stored | Taken | Share |
|---|---|---|---|
| Doubt, on our lists | 40 | 16 | 40% |
| Doubt, not on our lists | 76 | 43 | 57% |
| Weak checks, on our lists | 165 | 11 | 7% |
| Weak checks, not on our lists | 44 | 12 | 27% |

- **Doubt:** 63 companies on our lists hold a stored sentence. 40 in 100 of 63 is 25; the site says 24.
- **Weak checks:** 770 hold one. 7 in 100 would be 51, the site says 26. The saved file draws one report a company from many years, so companies that wrote
  such words once count for too much in it. In round 7's copy, which has no such fault, 4 of 107 were taken: 29 in 770. That is a small number to lean on.
- **Did the finders miss any?** In round 12's judged sentences from the same time and the same companies, the readers saw 12 with doubt and the finder took 9,
  all right; of 2 with weak checks it took both. The rule that leaves out a tenant or another company dropped none of 16.
- **Fewer reports read than assumed: also true.** A stored sentence needs the report before it, so a company counts only when its back years are read. On
  30 December that was 3,176 of 5,489 companies (58 in 100).

No sentence of the two saved files was read for this. The sealed finders were run over them for counts only.

**What to wait for.** If the companies still unread are like those read, 24 becomes 35 when about 85 in 100 are read, and 26 becomes 30 at about 67 in 100.
The reader did 300 to 600 companies a day between 27 and 30 December, when the SEC did not pause it. So look again about a week from now.
`/api/jobs?signs=status` now says it under `sentences`: `backYearsRead` of `followed`, and for both signs `stored`, `aboutAnother` and `taken`. When
`backYearsRead` is 85 in 100 of `followed` or more, ask for the dry count again. Both inside round 12's numbers: go on. If all back years are read and doubt is
still under 35, it stays off and the owner decides; the bar is not moved to fit.

The reader stops taking back years when its tables near their own limit. By their size on 30 December that is at about 95 in 100 companies: close, but enough.

## 2. The yearly gap: how fast picked sentences come in

`report-said` is off, so 0 are held and no speed can be measured. **Will 100 be held by 2027-04-15? Likely, if it is on before the yearly reports of February;
not proven.** It keeps a sentence for each report read, also of a doubt that is not new. From stored sentences alone, at least 59 of the companies read so far
state doubt in a report of the last year. The companies already read by the test's readers (up to about 2,050) are left out of the lot; some 3,400 remain.
Check `picked.doubt` and `picked.weak` in `signs=status` on 1 March; under 60 together, the test will most likely end as too few to tell.

## 3. Which company names which

The site's count of today says that there is enough to judge: in reports of 2026, **491 sentences** could go into a lot (300 needed), 179 stand beside
a word for a tie, and the rarest kind, supplier, has 24 (24 needed).

**The finder, tn1** (`src/lib/trends/name-ties.ts`), reads one sentence and one name: is that company a customer, a supplier, a partner or a rival, and did something
between the two get **better** (new, longer, larger) or **worse** (ended, smaller, late, in dispute)? These two are the good and bad clues to search for later. It says nothing
for lenders, mergers, courts, a person's earlier work, and somebody else's customers. It was written on round 10's 68 sentences and on made-up ones, and is sealed.

**It is not judged.** On the last 24 made-up sentences, before it was mended for them, it was right in 12, silent in 11 and wrong in one. So it will
probably miss much, and may fail the bar on what it finds. Six kinds are judged one by one, and one of six may pass by luck.

**Sentences from whole reports.** The site keeps only the five longest new sentences of a section and throws the report's text away. With `report-names` on it also keeps, for each
company, up to five sentences of its newest yearly report and up to two of its newest quarterly report. One of each tie comes first.

| | |
|---|---|
| Requests | none more: the reports are read anyway |
| Size, every place full with sentences of 400 characters | 2,851 bytes a company, 15.6 MB for 5,489 |
| Limit | 20 MB with its index; then nothing is added |
| End | a row goes 400 days after its report was filed, also while the switch is off |

These have a test of their own from 2027-04-15 (part two of the entry), because picking a few sentences out of thousands gives chance more tries.

## 4. Routes, in order

Migration 0421 first. Then, inside the database window, one at a time:

1. `/api/jobs?signs=status`: `sentences.doubt.taken` about 24 and `sentences.weak.taken` about 26, or a little more. They are the dry count's numbers.
2. `/api/jobs?numbers=names-kept`: `on` false, no kinds, some 16 to 32 KB.
3. `/api/jobs?numbers=names&lot=1&year=2026`, gzipped, **saved outside the repository and not opened**. If `next` in it is not null, again with `&after=` and that value, each
   part its own file. Expected: more rows than 491, because the script, not the route, leaves out a company's third sentence. A year of rows may be some MB from the database.
4. If the owner says yes: `/api/jobs?mode=report-names-on`. A day later `names-kept` shows reports above 0. Undo: `report-names-off`.
5. The next round judges part one: `scripts/earn13-names.mjs lot kept`, two blind readers, a third where they differ, `seal`, `judge`, once. A finder changed before that is a
   new version with a new entry.
6. From 2027-04-15: `/api/jobs?numbers=names-kept&lot=1`, for part two.

`company-signs-said` stays off (section 1). `report-said-on` waits for the owner as before.

## 5. Decisions for the owner

1. Keep the sentences that name another company (at most 20 MB, no request)? The database is over its alarm size, so this is a real choice. The sooner, the more of the
   yearly reports of February and March are in it. Part one can be judged without it.

## 6. Left out

- A page or a search of ties: nothing may be shown before the finder passed.
- A check by readers that each company named wrote its sentence (first item of the brief): it needs `company-signs-said` on.
- Mending ws3 or ws4: closed by their entries, and nothing here says that they need it.

## 7. Not verified

- Nothing new ran on the live store: not the routes, their time, nor how many sentences whole reports give. No real whole report was put through the picker.
- Which companies are "on our lists" was rebuilt here from an older copy of company numbers and may differ a little from the site's.
- That unread companies are like those read. The reader goes by company number, and later numbers are younger companies.
- Names that are not in our lists are missed: subsidiaries, short forms, private and most foreign companies.

## Changelog lines

- data: We found out why few companies show a sentence on doubt or weak checks: many older reports are still to be read, and the companies on our lists write such sentences less often than small ones. That part stays off until more is read.
- model: A program that reads if a company calls another one its customer, supplier, partner or rival, and if things between them got better or worse, is written. It is not tested yet and shows nowhere.
- feature: The site can keep the few sentences of each new report that name another listed company. It is off for now, and shows nowhere before a test in April 2027.
