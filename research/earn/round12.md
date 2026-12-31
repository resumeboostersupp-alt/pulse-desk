# Earn, round 12: can a company's own sentence about trouble be read right? (2026-12-31)

Register: part two of `2026-12-31-earn11-signs-of-trouble`; new: `2026-12-31-earn12-weak-controls-ws2`, `2026-12-31-earn12-doubt-ws3`,
`2026-12-31-earn12-weak-controls-ws4`, each entered alone, before its finder was written. Results: `round12.json`; seals:
`round12-doubt-seals.json`, `round12-seals.json`, `round12-seals-ws4.json`. **No price was read.** No table, no migration, no request.
Everything new is behind two switches, both off.

## 1. A label shown today is wrong too often

The stricter label **"Going-concern doubt"**, on since 14:33Z, rests on finder ws1. Judged now for the first time: **right 71 of 90 times (79 in
100)**. About one in five companies that carry it has a sentence that does not say so: a sentence cut in the middle, a doubt of earlier years, a
doubt that is over, or a tenant's doubt. The stricter label is still better than the old one: of all 150 stored sentences 82 said it (55 in 100).
The label "Material weakness" rests on ws1 as well, which had too few cases in earn11 and was not tried again.

The mend is built and passed its test: `company-signs-said-on` (section 6). It needs a yes.

## 2. The four judgings, each made once

| Finder | Sentences | Taken | Right | Low end | There | Found | Bar | Answer |
|---|---|---|---|---|---|---|---|---|
| Doubt, ws1 (earn11's part two) | 150 | 90 | 71 (79%) | 69% | 82 | 87% | 90 right, 70 found | **did not pass** |
| Doubt, ws3 | 400 | 243 | 238 (98%) | 95% | 267 | 89% | same | **passed** |
| Weak controls, ws2 | 400 | 24 | 18 (75%) | 55% | 28 | 64% | same | **did not pass** |
| Weak controls, ws4 | 400 | 39 | 36 (92%) | 80% | 38 | 95% | same | **passed**, on few |

- Expected before: ws3 right 89 to 97, found 78 to 92 (it did a little better). ws2 right 88 to 98, found 72 to 92 (wrong on both). ws4 right 85
  to 97, found 75 to 93 (right, found a little more).
- **Weak controls is the thinner pass.** It is the third version tried, each on sentences of its own. With 39 taken, one or two more wrong ones
  would have failed it, and the true share could be as low as 80 in 100.
- ws2 failed through a fault of mine: its pattern ran on to the last "material weakness" of a sentence, so "We have identified a material
  weakness ... and may identify additional ones" was lost.
- No finder was run on another finder's lot after its judging, except to write the next version.
- What the old label says: of the 800 sentences on weak controls read here, 66 said that the company has one (8 in 100, as in earn11).

**Readers.** Two fresh AI readers for each lot, one after the other, blind to each other, to the rule and to our answer; a third where they
differed (3, 16, 5 and 4 sentences). They are of the same model as the builder, and no person has labelled any of it. That they agree so often
may be because they are alike. A sentence that could not be told counts as "not there".

**Where the lots come from.** The site's own files, saved before the round: 671 stored sentences on doubt, 1,200 on weak controls (the route's
limit), one a company, papers of 2018 to 2022, 2025 and 2026, without round 7's 700 companies. The first eight or so sentences on doubt were seen by
the builder while the file was looked at; all of them fell in ws1's 150, whose finder was sealed long before. The file on weak controls was
not opened before ws2 was sealed and committed.

## 3. On the page

"Worth checking in its papers" can now hold two more facts, each with the company's own sentence, its report, date and link:

- **Said there is doubt that it can stay in business**, and **Said the checks on its own bookkeeping are weak**.
- What came afterwards: "We found no such sentence in its report of ...", with the words that this proves nothing; or that the newest report we
  read uses such words too, and that we did not check what they say.
- At most four signs, newest first. No score, no order, no call. No BUY reads any of it.
- A sentence on doubt that names a tenant, or somebody whose name is not in the company's, is left out. That rule came after the judging and can only
  take lines away.
- The words say that a program picks the sentences and is sometimes wrong, and the list tells how often.

**Two fresh readers** read five made-up companies. Both got what happened, when and what came afterwards right for all five, and saw no advice, score
or forecast. After the first: "go on" became "stay in business", "going concern" is explained, and the line on later reports was made clearer. After
the second: "They do not say that a company is in danger", under a quote about doubt, became "We do not judge if a company is in danger". Those
last words, which also stand on the part that is on today, were not read by a fresh reader.

## 4. The sentence picked from the whole report

The store keeps a report's **first** sentence with the words, often the auditor's standing words, and only when the report before had none. So a
company whose auditor writes those words each year never gets a new event when a real weakness comes. That is the largest thing still missed.

`scripts/filings-features.mjs` now also picks the first sentence that ws3 or ws4 takes from the whole report. The registered events of
2026-12-14 are untouched. The site keeps the picked ones only while `report-said` is on: one small row a company, its newest report, about 1 MB when
full, never over 4 MB, gone after 400 days. They stand on no page: picking one sentence out of thousands gives chance more tries, so they have a
test of their own, read once from 2027-04-15 (part two of the ws2 entry; ws3 and ws4 do the picking).

**The sooner this is switched on, the better:** most yearly reports come in February and March, and a report read before then is not read again.

## 5. Left out

- Keeping sentences that name another company (round10.md, second of the ten): not small. It needs a place to store and its own test.
- ws1 on the new lots of weak controls: the entry gives those lots to the later finders alone.

## 6. Routes, in order

Inside the database window, one at a time:

1. `/api/jobs?signs=status`: `saidOn` false, `picked.on` false, `on` true.
2. `/api/jobs?signs=build&dry=1&said=1`: writes nothing. Expected: late, withdrawn and cash low about as today (85, 32, 28); doubt 35 to 100,
   weak 30 to 80. Far outside: do not go on.
3. If the owner says yes: `/api/jobs?mode=company-signs-said-on`. The labels on lists and stock pages change at once. Then `/api/jobs?signs=build`: the two
   new facts show. After that company-trends.yml does it each weekday. Undo: `/api/jobs?mode=company-signs-said-off`; the facts are gone at once and the labels
   go back to ws1.
4. If the owner says yes: `/api/jobs?mode=report-said-on`. A day later `signs=status` shows `picked.reports` above 0 if a report came in.
5. From 2027-04-15: `/api/jobs?signs=lot&sign=picked`, saved outside the repository.

## 7. Decisions for the owner

1. Show the two new facts and let the labels use the finders that passed? Doubt is a clear pass, weak controls a thin one. One switch holds both.
2. Keep the picked sentences (about 1 MB, at most 4), so that they can be tested in April?

## 8. Not verified

- Nothing ran on the live store: not the counts in section 6, nor how long the build takes.
- Whether every company named is the one that wrote the sentence: the store says so, and nobody opened the papers.
- What the picker does on real reports: it was tried on made-up text only.
- "We found no such sentence" rests on the reader of 2026-12-14, which passes over sentences with "no" or "not" shortly before "material weakness".

## Changelog lines

- fix: The label "Going-concern doubt" was right only 71 of 90 times when we tested it. A better reading, right 238 of 243 times, is ready and off for now.
- feature: "Worth checking in its papers" can show when a company wrote that there is doubt it can stay in business, or that the checks on its own bookkeeping are weak. You see its own sentence, the date, a link and what came afterwards. It is off for now.
- data: We tested how well our program reads what companies write about weak checks on their bookkeeping. The second version failed. The third was right 36 of 39 times and passed.
- feature: The site can keep the one sentence in each new report that really says it, not just the first one with the words. It is off for now, and shows nowhere before a test in April 2027.
