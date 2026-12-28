# buys10: quality and value, made ready to score; one trial file, built and off (accurate BUY ratings, round 10, 2026-12-28)

Answer: the quality and value test has not scored and no return was read. 255 of 4,319 companies are loaded. The figures are right about dates and mostly right about amounts; three faults are counted below. The run now refuses to score a part-loaded history. No BUY changes.

**Loading has stopped until 2026-12-29T05:08Z.** The SEC refused a request at about 05:08Z on 12-28, so every SEC reader is paused for a day, as designed. The pace is 40 companies a half hour, not 80. With no further refusal the history is full about 2026-12-31 08:30Z, later if weekly list reads take turns first. The 255 companies already loaded are then read once more (section 12), about 6.4 half hours.

## 1. New since round 9

- What the owner can now trust: the one scoring of quality and value cannot be spent on whichever companies happened to load first.
- A fault in the loader is fixed before it could bite (shipped with the priority patch, section 12). A company with figures but no 10-K or 10-Q row to keep was never marked read, so it would have been asked for again every half hour. Forty such companies would have stopped the loading. None is among the 255 read so far (255 served, 255 kept).
- The one-file trial for failed companies' prices is built and switched off.

## 2. Are the inputs right? (counts only)

Run: Actions 52232926477, 255 companies, 16,046 company-days, 2009-07 to 2026-12. Counts in `inputs.json`. Companies load in order of SEC number, so these lean to older and larger companies.

| Check | Result |
|---|---|
| Used before it was filed? | No. 0 of 16,046 rows hold a period ending after the filed day. Typical wait from period end to filing: 39 days |
| Filed day against the SEC's quarterly data sets | 11,667 filings: 92.0% same day, 7.9% one to four days later in ours, 2 earlier, 6 missing. Later is the safe side |
| Against the site's earlier read of the same filings | 35,396 figures in both: all equal |
| Restated figures | 19 rows change a period already filed. The old figure stands until the new one's day |
| Yearly sales growth against the quarterly data sets | 8,128 pairs: 79% within 2 points, 87% within 5. The two sides are not worked out the same way, so this is a rough check |
| Company value against the listing's own (November) | 136 companies: 94% within 20%, 4 far off (CHTR, WMB, TDS, BRK-A) |
| Thousands filed as dollars, or the reverse | 16 rows in 9 companies |

**Faults found. None was changed: the entry fixes these measures.**

1. **Part-only sales.** The reader takes sales from the first of four tags a company files. Banks, insurers, tower and property companies file that one for a small part. American Tower reads $0.8 billion of sales beside $5.7 billion of operating cash; Crown Castle and MetLife are the same. At least 42 of 255 companies and 3.3% of rows (5% since 2019; 17% in Finance, 12% in property trusts). This counts only rows where sales are below cash or profit, so it is a floor. VALUE uses sales as one of four inputs.
2. **Splits read as new shares.** 3.4% of rows, 95 companies. A share split makes a company look like a heavy issuer in QUALITY (Netflix, Booking).
3. **Old or empty share counts.** 3.4% of rows use a count over 200 days old, 17 companies (UPS's is from 2010, Berkshire's from 2011). 216 rows in 25 companies hold zero or less; those get no market value.

**Other gaps**

- Fiscal years of 52 or 53 weeks ending early in a month: blank, not wrong. Profit is there in 32% of such rows against 99% of others. They are 4% of rows.
- Finance: gross profit in 11% of rows and F-score in 8%, so QUALITY rests on three inputs there, the least it allows. Property trusts: 30% and 21%.
- A company that files 20-F or 40-F has no figures and cannot be in any arm.

**The 30-company comparison is not done.** The site's other copy of company figures is only in the database and no route showed it. `/api/jobs?mode=buys10-figures` now compares 200 companies, the 30 largest named one by one. It works from the first deploy. Both copies choose the sales tag the same way, so agreement there does not clear fault 1.

## 3. When the run may score

Entry `2026-12-28-buys10-quality-value-readiness-addendum`, written before any return. All must hold, read by the run itself:

1. The entry's own trigger: both scores on at least half of the liquid company-dates in every year 2013 to 2025.
2. At most 1% of companies with filed figures still wait for their history.
3. The export holds at least 99% of the companies kept.
4. The table is under its size cap.

Why: among loaded companies 90% to 97% of company-dates have each score, so rule 1 alone could pass at a little over half loaded. The current run refuses: 6% loaded. Otherwise the run writes coverage and reasons only, which is not a result.

**To score:** once this is on main, start the workflow `buys10-run.yml` by hand there (`run-steps.txt` already says `quality`). If it refuses, start it again later. If it scores, that is the one result: do not start it again.

**Proof on made-up companies** (`proof.json`, the same code the real run uses):

| Case | Result |
|---|---|
| A planted gain of 30% a year for the top fifth on quality | Found at 60 and 120 sessions; too few stretches at 250 |
| The same, with 60% of companies loaded | Refuses. The registered trigger alone would have let it score |
| An export cut short | Refuses |
| A gain that comes only before the filing day | Not found, as it should be |
| No gain, 40 made-up markets, 360 cells | 0 passed |

The planted gain is large on purpose. It proves the machinery, not the power; that is next.

## 4. What size of gain could this test see?

Worked out from the spreads that buys2 and buys3 published for BUY lists on the same companies and dates. The smallest true gain found four times in five:

| Hold | Against | At t of 2 | At the bar for one lone pass (about 720 ideas counted) |
|---|---|---|---|
| 60 sessions | SPY | 1.5 points | 2.6 points |
| 60 | other liquid companies | 1.4 | 2.6 |
| 120 | SPY | 2.9 to 4.3 | 6.1 to 8.4 |
| 120 | other liquid companies | 2.3 to 2.4 | 4.6 to 5.1 |
| 250 | either | too few stretches | too few stretches |

- **250 sessions cannot pass.** Seven separate stretches exist from 2019 and eight are needed.
- A pass needs both comparisons and the right-hand bar. The entry expects half a point to one point. **This test would almost surely miss a gain of that size.** "Did not pass" will mean "no large gain", not "no gain".

Beside each cell the run prints how far companies missing from the prices could move it (buys3's bound: 2.5%, 4.5% and 8.5% of filers gone at 60, 120 and 250 sessions), the smallest gain that cell could see, and the arms again without the faults above. None of these can change a verdict. The part-sales reading has its own entry, `2026-12-28-buys10-quality-value-part-sales-addendum`, written after the fault was counted and before any return.

## 5. The one-file trial

`2026-12-28-buys8-fails-file-prices-dry`, built as registered: one file, counts only, the file dropped.

- **Off.** `/api/jobs?mode=buys10-fails-trial-on` switches it on; `mode=buys10-fails-trial` runs it.
- It holds the filings reader's lock, keeps its spacing, the shared pause and the database window. A refusal pauses every SEC reader and stops this trial for good. A missing file is asked for twice at most. Once counted, it never asks again.
- **Wait until 2027-01-04.** The kept list of leavers starts 2026-12-08, so the November file cannot answer how near to the end the prices reach. The code waits by itself for a half month that holds a leaver.
- **Share of vanished companies priced, and how near the end: unknown until it runs.** Expected in the entry: usable for the last weeks, not a full history.
- A difference to know: closes come from every stock in the $1 billion scan and one in five of the others, to keep the read small.

## 6. What kind of bet the stricter list is

**It is a momentum bet, not a sector or size bet.** Described only: no return after any date was read (`lean.json`, run 52240857164).

The 41 names of 12-24 could not be read here. The stored closes a run can use reach 12-24 for 433 of about 1,900 easily traded stocks, mostly the largest; 11 names come out of those. So the rule was worked out again on 12-01, the newest session nearly every stock has (39 names), and on ten earlier months' first sessions. April 1 is out: SPY was under its average and the list was empty.

| Average of 11 sessions, January to December 2026 | Stricter BUY | Every BUY as easy to trade | Every stock as easy to trade |
|---|---|---|---|
| Names | 32 | 195 | 1,859 |
| Typical past year's return | +67% | +50% | +14% (SPY +19%) |
| Up over 50% / over 100% on the year | 53% / 27% | 46% / 24% | 24% / 11% |
| Down on the year | 2% | 8% | 35% |
| Over $200B / $10B to $200B / $2B to $10B / under $2B | 4 / 42 / 44 / 9% | 5 / 44 / 42 / 9% | 4 / 42 / 43 / 11% |
| Technology / consumer discretionary / industrials | 20 / 17 / 16% | 18 / 17 / 15% | 16 / 20 / 14% |
| Finance / energy | 8 / 9% | 12 / 7% | 14 / 4% |
| Yearly swing of a typical name | 42% | 40% | 39% |

- **Size and swing are those of any easily traded stock.** Sizes are November 2026's on every date, so past winners look a little larger than they were.
- **Over a year the sectors are close to the market's; on one day they are not.** The largest sector held 12 of 39 on 12-01, 20 of 51 (energy) on 05-01 and 12 of 24 (technology) on 10-01.
- What that means: these are stocks that have already risen a lot, often several from one trade. If past winners fall together, most of the list falls together. That is a risk of the kind, not a forecast.
- After the deploy, `mode=buys10-figures` gives the live list's sectors and sizes (`strictList`).

## 7. Looking back over rounds 1 to 10

Judged scores only. "Moved" means a registered test passed.

| Round | Upgrade | Judged result |
|---|---|---|
| 1 | 47 splits of the Signal card's BUY | did not pass |
| 1 | Stricter BUY, past dates | did not pass (ahead of like stocks 0.59 points, t 2.0; behind SPY 0.26) |
| 2 | Revenue speeding up | did not pass at 60 and 120 sessions; too few to tell at 250 |
| 3 | Holding 120 or 250 sessions | did not pass |
| 4 | Leaving likely laggards out; no-call days | both did not pass |
| 5 | Early or late filers | did not pass |
| 6, 9 | Stricter BUY shown; its word through the evening | display only, not judged |
| 7, 8 | Forward records | running, no look due before 2028 |
| 10 | This round | nothing scored |

- **Moved a judged score: none.** The nearest is the stricter BUY.
- **Never have:** splitting the Signal card's BUY, longer holds, market no-call days, filing timing.
- **Dropped:** those four kinds, on past dates.
- **Kept:** forward records, company figures (this one scoring), and work that makes failed companies count.

## 8. Defects outside this round

- **Shown sales too low for the same companies:** taken up by round sig19, which shows such a figure as not known. The judged cells here keep the figure as registered.
- Which request the SEC refused at 05:08Z was not found in the logs.

## 9. After the deploy

Database calls inside minutes 0 to 9 of each half hour.

1. `/api/jobs?filings=history-dry`: `companiesWithNone` is present. From 2026-12-29T05:30Z `requestsLeft` falls by about 40 a half hour. If it stays the same over two half hours with no pause, loading is stuck.
2. `/api/jobs?mode=buys10-figures`: `ok` true, `largest` has 30 rows, `figures` above 95% the same outside sales. Read `differ`. `strictList` gives the live BUY list by sector and size.
3. `/api/jobs?mode=buys10-fails-trial`: answers that it is built and off, `asked` false.
4. Test ledger: two rows named 2026-12-28-buys10-*, both "descriptive record".

## 10. Not verified

- The 30-company comparison (section 2) and everything in section 9.
- The live list of 41 names: opening the page needed an approval that was not given, and stored closes give 11 of them (section 6).
- The 40 largest companies' figures were looked over by eye only, with no second source.
- Whether the full history meets rule 1 in every year.

## 11. Next rounds

1. Score quality and value once the run allows it, about 12-31.
2. Once every row holds its sales by heading: the part-sales reading again with corrected sales, described only.
3. From 2027-01-04, the one-file trial, if switched on.
4. If quality and value does not pass: stop testing single company figures on past dates, and wait for the forward records.

Skipped as low value: a page for these checks; a second look at the 60 to 250 session holds; repairing early-month fiscal years, which are blank rather than wrong.

## 12. Every sales heading kept (the priority patch, buys10-h)

**Answer.** From this deploy each filing day in `filing_history` also keeps the twelve-month sum of every sales heading the company files under, so a part-only sales figure can be put right later without asking the SEC for about 4,300 files again. Nothing that is judged changes.

### What is stored

- A row was `[filed day, period end, shares day, 13 values]`. It may now carry a fifth value: `{ heading: twelve-month sum }`, as known on that filed day. The headings are sig19's list (`REVENUE_EVIDENCE_TAGS`, 16 of them), imported, not copied. `{}` means it was read and no heading has twelve months.
- The first four values are the same to the last digit, and no row is added: a day on which only another heading was filed makes no row. A test compares old and new rows and what `historyFigures` returns, which is all the quality and value test reads.
- Both buys10 addenda of 2026-12-28 stand. The judged cells still use the old sales figure. A corrected reading may only be described.
- The export the judged run reads gives the first four values only. `&sales=1` on the same address adds the fifth.
- Old rows, new rows and a mix are all accepted. A mix counts as old.

### What is asked

- No request is added to a company's read: the headings are in the same file.
- The 255 companies kept without the fifth value are read once more, after every other company that is due, inside the same 40 each half hour. One that comes back with nothing new keeps its rows and is not asked a third time. This is 6.4 half hours on top of about 102.
- A company with nothing to keep is now marked as read. Before, it stayed due and could have been asked again every half hour.
- The size limit on one answer goes from 9 to 12 MB before compression, so the extra headings do not cut the 40 companies short. The limit of 40 is unchanged, and so is the pause after a refusal.

### Size

| | |
|---|---|
| Today, 255 companies, 16,046 rows | 1.6 MB, about 102 bytes a row |
| Full, without the fifth value | about 28 MB |
| Fifth value, made-up company with 2, 3 or 5 headings | 89, 154 or 249 bytes a row before compression |
| Full, with it | about 50 to 95 MB |
| Cap | 150 MB; the load stops there by itself |

The full size is an estimate from made-up companies. `filings=history-dry` prints `bytes`, `bytesWhenFull` and `capBytes`; read it again after the first few hundred new companies.

### After the deploy

`GET /api/jobs?filings=history-dry` in the database window (it asks no outside host and writes nothing):

1. Before 2026-12-29 05:08Z: `readAgainLeft` 255, `companiesWithSales` 0.
2. After the first half hour that reads: `companiesWithSales` up by about 40, `readAgainLeft` still 255.
3. After about 300 companies: `bytesWhenFull` under `capBytes`. It mixes old and new rows, so it reads low at first.
4. At the end: `requestsLeft` 0, then `readAgainLeft` 0.

### Not verified

- No real filing was read with the other headings: SEC reads are paused. The tests use made-up files.
- The size with real companies.

## Changelog lines

- data: We checked the loaded company figures before using them. They match the site's earlier copy, and no figure counts before the day it was filed. The faults found are written down: stock splits can look like new shares, some share counts are old, and some banks, insurers and property companies show only part of their sales.
- model: The one test of whether high-quality or cheap companies make better BUYs now waits until all company figures are loaded. No rating changes, and no result has been read.
- data: The company history back to 2009 now also keeps every heading a company files its sales under, so sales that were only partly counted can be put right later without reading the filings again.
