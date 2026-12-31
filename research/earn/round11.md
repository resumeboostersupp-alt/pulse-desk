# Earn, round 11: signs of trouble across one company's papers (2026-12-31)

Register: `2026-12-31-earn11-signs-of-trouble`, entered alone and first. Results: `round11.json`; seals: `round11-seals.json`.
**No price was read.** Papers of 2023 and 2024 stayed closed. No table, no migration, no request to anybody. Everything is behind two
switches, both off.

## 1. In short

- **Built:** "Signs of trouble in its papers", on the stock page and in Company documents. Three signs: a report announced late, old figures
  taken back, cash running low. Each has its paper, date and link, what came afterwards, and the good trends beside it.
- **Not shown:** a company's own sentences about weak controls or doubt that it can go on. The reading test had too few cases to tell.
- **A fault that is live today:** the label "Material weakness" on list rows and stock pages rests on such sentences. Of 102 read blind,
  **8** said that the company has such a weakness. Most of the others are the auditor's standing words about how an audit is done.
  911 companies carried that stored warning in the last 12 months. A switch mends the labels; it needs a yes (section 7).

## 2. What is held, last 12 months

From the site's own export of 2026-12-30, by company:

| Sign | Companies | On the page |
|---|---|---|
| Report announced late (NT 10-K, NT 10-Q) | 151 | yes |
| Old figures withdrawn (8-K 4.02) | 34 | yes |
| Cash running low (round 8, passed) | 28 in round 8's count | yes |
| New sentence on doubt about going on | 165 | no: waits for part two |
| New sentence on weak controls | 911 | no: too few to tell |
| Auditor resigned (from a sentence) | 16 | no |
| Auditor changed (4.01), exchange notice (3.01), debt due sooner (2.04), shares or debt on offer (S-3, F-3, 424B) | not in the copies here | the route counts them |

Of late, withdrawn and doubt together: 236 companies have one, 54 two, 2 all three. The export holds only papers already read, so the
site's own counts will be higher.

## 3. Is each sign right?

**Forms.** The date and the kind are facts. What needed a rule is what came afterwards:

- Late: the first report of the same kind **for the same period**, filed the same day or later. If a period is not held, the page says that
  we cannot tell.
- Withdrawn: the first changed report after it is named, with the words that we did not check if it holds the corrected figures.

**Sentences on weak controls, part one, judged once.** 102 kept sentences of 102 companies, two fresh AI readers one after the other. They
agreed on all 102, so no third was needed.

| | Result | Bar |
|---|---|---|
| Taken by the finder | 5 | 12 |
| Really there | 8 | 12 |
| Right of taken | 4 of 5 (sure low end 38%) | 90 in 100 |
| Found of there | 4 of 8 | 70 in 100 |
| Answer | **too few to tell** | |

- Expected before: taken 8 to 20, as likely as not too few; the live label right under 30 in 100. It took 5, fewer than expected.
- The finder misses "because of the material weakness described below" and "notwithstanding this material weakness". The entry sends the same
  finder to part two, where it would probably miss too many. **Better: a new version with its own entry before that lot is opened.** The 102
  may then be used to work on.
- **Doubt:** 18 sentences only, all used to write the finder. It takes 14 of the 18, and by my own reading all 14 are right. That is no judging.
- The readers are AI, of the same model as the builder. No person has labelled any of it.
- A stored sentence is the first in the report that holds the words. A report may say it further down, so a wrong sentence does not prove that
  a company has no such weakness.

**Left out on purpose.** An exchange notice (3.01) also covers a move to another exchange or a takeover, and no form says when it was
settled. Debt due sooner (2.04) also covers notes turned into shares. A date cannot tell these apart, so both are counted and not shown.

## 4. The page

- At most three signs, newest first, and up to four lines with the ordinary papers: a change of auditor, and papers for a sale of shares or debt.
  Those never stand without a sign and are called ordinary for many companies.
- Good trends of round 8 stand beside the signs. While "What the numbers show" is off, nothing of this shows.
- If figures were taken back, the page says that we do not know if the numbers shown are among them.
- No score, no number of signs, no call. No BUY reads any of it.
- A symbol that two companies in the store share, or that is not on our lists, names nobody.

**Two fresh readers read ten made-up companies.** Both got what happened, when and what came afterwards right for all ten, and saw no advice, rank
or score. Both said that the heading "Signs of trouble" is stronger than the words below it. Changed after them: "Put right" is gone (the date and the
days are given), the 15 or 5 extra days stand beside each notice, money raised since is said not to be counted, the warning on figures taken
back, and the words on what is left out. The last changes were not read by a fresh reader.

## 5. The labels that are wrong today

Switch `filing-label-strict`, off. With it on, "Material weakness" and "Going-concern doubt" stand only where the stored sentence says so. On
the 102: 5 labels in place of 102, 4 of them right; 4 real ones are lost. The finder has not passed, so the label keeps its word "untested". No stored row,
running record, judge or BUY changes.

## 6. Routes, in order

Inside the database window, one at a time:

1. `/api/jobs?signs=status`: both off. Compare `held.companies` with section 2.
2. Labels, if the owner says yes: `/api/jobs?mode=filing-label-strict-on`. Undo: `-off`.
3. `/api/jobs?numbers=status`: `show.on` must be true and built, or the signs stay hidden.
4. `/api/jobs?signs=build&dry=1`: writes nothing. Expected: 150 to 300 companies, late 130 to 220, withdrawn 30 to 60.
5. `/api/jobs?mode=company-signs-on`, then `/api/jobs?signs=build`. The page shows from here. After that company-trends.yml does it each weekday, right after the
   numbers. Undo: `/api/jobs?mode=company-signs-off`; it is gone at once.
6. For the next round: `/api/jobs?signs=lot&sign=doubt` and `&sign=weak`, saved outside the repository. **Keep `weak` closed until a new
   finder is registered.**

Storage: under 1 MB in the key store.

## 7. Decisions for the owner

1. Turn the stricter labels on? They take a wrong warning off most of the companies that carry it. The price: some right ones go too.
2. Show the signs? They need "What the numbers show" to be on.

## 8. Not verified

- Nothing ran on the live store: not the counts, the build's time, or that late notices carry their period there. If they do not, the page says "we cannot tell".
- A paper that names two listed companies is stored under one of them. The other then lacks a sign it should have.
- A changed yearly report may hold only other parts, not new figures. The page says we did not check.
- The second part of the brief (keep sentences that name another company) was not begun: it needs a table and changes the report reader.

- The first CI run was red for a test that is not of this round: the exchange pacer's (`src/lib/e2e4/e2e4.test.ts`) counts two requests a second
  apart and failed because the run crossed 12:50:00, the end of a ten-minute span. Its start now always lies inside one.

## Changelog lines

- feature: Stock pages can show "Signs of trouble in its papers": a report announced late, old figures taken back, or cash running low. Each has its date, a link and what came afterwards, with the good trends beside it. It is off for now.
- feature: "Company documents" can list the companies that said a report would be late or that old figures can no longer be relied on. It is off for now.
- data: We checked the sentences behind our "Material weakness" label. Only 8 of 102 really said that the company has weak controls. A stricter label is ready and off for now.
- data: We do not show what companies write about weak controls or about doubt that they can go on as a sign of trouble. We had too few cases to know if our program reads them right.
