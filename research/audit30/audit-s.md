# audit30-s: twelve-month sales that do not match the year a company filed

A data guard, not a signal. Register: `2026-12-28-audit30-year-and-quarters-disagree`, entered before the code and after the count below had been read (the entry says so).

## What was wrong

Read from the stored copies at 2026-12-28 12:30Z with this round's own code. For 3,112 companies with four quarters of their newest fiscal year on file, the four quarters were added up and compared with that year's own filed sales. 62 were 5% or more apart: 51 shown as fact, 11 already set aside for another reason. None of the 51 read LEANS UP.

Two causes, inferred from the stored figures (the filings themselves were not opened):

1. **A mixed fourth quarter.** The reader works it out as the year less nine months. When a company files the nine months again after selling a business, the old year is set against new months.
2. **Quarters that hold a part of sales** while the year holds them all.

## What the guard does

- **Hides** the copy's sales when the newest filed year misses its four quarters by over 5% and the last four quarters still hold one of them. The page says why.
- **Mends** only when the last twelve months are that year: the year as filed is shown. The four quarters stay hidden, because which one is wrong cannot be told.
- **Lets go by itself** once the last four quarters hold none of that year. The old quarters stay out of growth figures.
- Nothing is estimated. Nasdaq's figure is not used beside this reason: on several companies seen it carries the same mixed quarter.

Run on the stored copies with the real code: 61 hidden for this reason (51 newly hidden, 10 that were set aside with Nasdaq's figure as the reason), 1 mended, 2 with only older quarters set aside. Against the 62: one is mended, one stays set aside for cash, and one the first count had skipped is added.

Also possible in a later round: a stored nine-month figure would let the twelve months be worked out as year plus this year's nine months less last year's. The copy does not keep one today.

## Hidden though right

All 51 newly hidden were read by hand from the stored figures. 48 of them showed a twelve-month figure before.

| | Companies |
|---|---|
| Hiding is right: the twelve months are wrong or cannot be worked out | 38 |
| The twelve months look right | 3 |
| Probably right | 1 |
| Cannot be told from the copy | 6 |
| No twelve months were shown before either | 3 |

- The three: in one the wrong quarter is an early one that has already left the twelve months, in one it is the filed year that looks wrong, and in one the gap is about 1% of today's twelve months.
- 53-week years: none. A changed fiscal year end: 1, among the 3 that showed no figure. Newly listed companies are not checked until a year has four quarters on file.

## Who reads the figure, and what each shows now

| Reader | Shows instead |
|---|---|
| Company figures on a stock's page | "Revenue not known:" and the reason; price to sales, margins and the table's sales read not known or a dash |
| Key figures on a stock's page | "not known" for price to sales, sales growth and profit margin |
| Growth card, where it reads the filings | "Revenue not known:" and the reason |
| Undervalued | outside Finance the company is left off, with the reason; in Finance it stays, with no quality score |
| Best stocks and other lists that read the copy | the sales reading is missing, as for a company with none on file |
| Under $10 evidence and the revenue comparison | the company is left out |
| Ten fastest accelerations (test) | unchanged by its register: it reads the figures as filed |
| Quality and value history | not touched: it keeps its own copies by its own registered rules |
| Growth cards and lists read from Nasdaq | not covered; Nasdaq's own fourth quarter can carry the same fault |

**Today's first acceleration list (23:03Z).** Worked out here with the test's own code on the same copies: none of the 62 companies is among its ten names or its 200 comparison companies, so it does not matter to that list whether the guard is live by then. The names can still change with today's close.

## Records that used a wrong figure

Nothing already stored is changed. Records that read the kept copies could hold such a figure since the reader was written on 2026-12-05. The December value list (2,347 names) and the revenue growth estimates (461) are the two with a stored name list; how many of these companies they hold is read after the deploy.

## Changelog lines

- fix: A company's sales for the last twelve months now read "not known", with the reason, when its quarters do not add up to the year it filed. 48 companies showed a total that could not be trusted, and with it a price to sales; a few of those now hidden were probably right.

## Check after the deploy

Database calls inside minutes 0 to 9 of each half hour.

1. `/api/collect?only=audit1&family=sig19&step=held`: `sweep.v` is 2 and, a few passes later, `sweep.done` is true with about 5,440 read. `byWhy.year` is about 61, `second source` falls by about 10, `quartersOnly.twelveMonthsFromTheYear` is 1.
2. `step=records` on the same route: the two counts rise from 105 and 21. The rise is the number of stored rows that used a wrong figure.
3. After the next Undervalued build: `undervalued.heldStillOn` holds Finance companies only.
4. `/api/jobs?mode=buys7-dry`: the same ten names before and after the sweep on the same close.

## Not verified

- The filings of the 51 companies. The causes are read from the shape of the stored quarters.
- Each list's page after the sweep.
- The kept copies outside the Every stock list (about 1,300 share classes and unlisted names): the sweep covers them, this count did not.
