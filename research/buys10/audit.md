# buys10: every sales heading kept with the 2009 history

**Answer.** From this deploy each filing day in `filing_history` also keeps the twelve-month sum of every sales heading the company files under, so a part-only sales figure can be put right later without asking the SEC for about 4,300 files again. Nothing that is judged changes.

## What is stored

- A row was `[filed day, period end, shares day, 13 values]`. It may now carry a fifth value: `{ heading: twelve-month sum }`, as known on that filed day. The headings are sig19's list (`REVENUE_EVIDENCE_TAGS`, 16 of them), imported, not copied. `{}` means it was read and no heading has twelve months.
- The first four values are the same to the last digit, and no row is added: a day on which only another heading was filed makes no row. A test compares old and new rows and what `historyFigures` returns, which is all the quality and value test reads.
- Both buys10 addenda of 2026-12-28 stand. The judged cells still use the old sales figure. A corrected reading may only be described.
- The export the judged run reads gives the first four values only. `&sales=1` on the same address adds the fifth.
- Old rows, new rows and a mix are all accepted. A mix counts as old.

## What is asked

- No request is added to a company's read: the headings are in the same file.
- The 255 companies kept without the fifth value are read once more, after every other company that is due, inside the same 40 each half hour. One that comes back with nothing new keeps its rows and is not asked a third time. This is 6.4 half hours on top of about 102.
- A company with nothing to keep is now marked as read. Before, it stayed due and could have been asked again every half hour.
- The size limit on one answer goes from 9 to 12 MB before compression, so the extra headings do not cut the 40 companies short. The limit of 40 is unchanged, and so is the pause after a refusal.

## Size

| | |
|---|---|
| Today, 255 companies, 16,046 rows | 1.6 MB, about 102 bytes a row |
| Full, without the fifth value | about 28 MB |
| Fifth value, made-up company with 2, 3 or 5 headings | 89, 154 or 249 bytes a row before compression |
| Full, with it | about 50 to 95 MB |
| Cap | 150 MB; the load stops there by itself |

The full size is an estimate from made-up companies. `filings=history-dry` prints `bytes`, `bytesWhenFull` and `capBytes`; read it again after the first few hundred new companies.

## After the deploy

`GET /api/jobs?filings=history-dry` in the database window (it asks no outside host and writes nothing):

1. Before 2026-12-29 05:08Z: `readAgainLeft` 255, `companiesWithSales` 0.
2. After the first half hour that reads: `companiesWithSales` up by about 40, `readAgainLeft` still 255.
3. After about 300 companies: `bytesWhenFull` under `capBytes`. It mixes old and new rows, so it reads low at first.
4. At the end: `requestsLeft` 0, then `readAgainLeft` 0.

## Not verified

- No real filing was read with the other headings: SEC reads are paused. The tests use made-up files.
- The size with real companies.

## Changelog lines

- data: The company history back to 2009 now also keeps every heading a company files its sales under, so sales that were only partly counted can be put right later without reading the filings again.
