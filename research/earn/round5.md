# earn, round 5: a judge for the two forward records of filing readings

2026-12-30. Two records write down what companies' own filings say, before the prices are known. The first began on
2026-12-14 and is judged on 2027-12-31. The second is the same with the SEC's times read right; it begins on 2026-12-31
and is judged on 2028-01-18. This round gives both a judge. No price or result after a row of either was read.

## 1. The short answer

- Both records now have a judge. It is shut until each record's day, answers once, and keeps the answer.
- **On today's stores it could not answer.** It needs each stock's opening price, and the site keeps those day by day for
  only a few hundred stocks. Section 3 says what has to be read, and by when. It is needed once a year, not daily.
- **Most of the readings will say "too few to tell" on their day, for certain.** A year holds 12 month ends; the monthly
  readings ask for 36 and 60. Only two readings can be judged: a new material weakness, and raised against cut guidance.
- Guidance also needs 300 results releases labelled by hand. That was promised in its entry and has not been done.

## 2. What can be judged

Papers a year of companies in the site's own scan list (worth $1 billion or more), a repeat within 365 days counted once,
from the site's export of 2023 to 2026:

| Reading | A year | Its floor | On its day |
|---|---:|---:|---|
| New going-concern doubt | 15 to 23 | 100 events | too few |
| New material weakness | 440 to 550 | 100 events | can be judged |
| Restatement | 4 to 7 | 100 events | too few |
| Late filing | 8 to 23 | 100 events | too few |
| Auditor resigned | 1 to 8 | 100 events | too few |
| Guidance raised, cut | 668 to 1,012; 252 to 274 | 100 a side | can be judged, once the releases are labelled |
| Similarity to last year's report | 12 months | 36 months | too few |
| Six measures from the figures | 12 months | 60 months | too few |

The 2026 counts are of papers read so far. The four rare warnings are common only among smaller companies, whose closes
the long store does not hold: about 150 going-concern and 130 late-filing events a year. The entries name that store, so
the judge does not go around it.

## 3. What must be kept from now on

1. **Opening prices.** `closes_daily` holds closes only. `marketstack_bars` holds each listing's history with opens, read
   once in December 2026 and never added to. `marketstack_eod` adds days for a few hundred listings. So for most stocks no
   open is stored after December 2026. The remedy is to read each stock's daily bars again and add them to its pack: one
   request of up to 1,000 days a stock, about 2,500 requests a pass. One pass between 2027-12-17 and 2027-12-30 is enough
   for both judges. One more in the middle of 2027 would guard against losing the paid source before then. No code does
   this yet: the present route re-reads only listings that came back empty or failed.
2. **The paid price plan** has to run until that pass is done.
3. **A stock that leaves the market** should have its bars read when it leaves. Later its ticker may be another company's.
4. **The scan list.** Closes are written only for the stocks on it, and the list was built on 2026-11-29. A stock taken off
   it gets no more closes and would look like one that stopped trading.
5. **The 300 releases by hand,** before any price is read.
6. Nothing deletes the rows, the filing features, the closes or the listing changes. Two years of closes were stored at the
   start, so size and momentum can be worked out for the first session.

If too few opens are stored on the day, the judge says so and keeps nothing. It can then answer later, on the same rows
and through the same last close.

## 4. How rows are read

The entries leave some words out. The readings are written down in register entry
`2026-12-30-earn5-filings-forward-judge-rows`, before the code. The main ones:

- Not over on the day: left out and counted. A flag needs 60 sessions, the others 20.
- A stock that is gone: left out, as in the registered scorer, and counted. The reading is also shown with such stocks held
  at their last price, since leaving them out can hide a fall to nothing.
- A changed symbol is followed. A ticker that passed to another company is not.
- A split is read on the closes' own basis.
- Rows a run missed are not added later. The judge lists those sessions.

## 5. The second record's writer, checked

The first session, the two dates and the first record's rows are right. No page or count reads the new kind by a pattern.
Two things to know, both in both records, neither changed here:

- Every row stores `entry`, always the session after the row's. For an event the entry is the row's own session. The judge
  does not use the field.
- At a month's end the writer admits papers accepted until it runs, after 17:00 New York. The rules say known by the last
  close. The entry is the next open, so nothing is seen early.

And one in the history scorer (`scripts/filings-score.mjs`): it does not leave out a repeat of the same warning within 365
days, as the flags' entry asks. The judge does. The history test has not been run, so this can still be put right.

## Changelog lines

- feature: The two running records of what company filings say now have a judge. It answers once, on the day each record names, and nothing is shown before.
- data: Most of those filing readings will not have enough cases by their day, and the list of tests now says so.
