# sig20: company figures the site works out and no filing states

Two register entries, each alone in its commit: the data guard `2026-12-28-sig20-worked-out-figures-not-known-when-wrong`, entered after the counts below were read (it says so), and `2026-12-28-sig20-quality-value-doubtful-rows-addendum`, entered before any return was read. Neither is a signal. No company is named here.

Counts are from the stored copies of 2026-12-28 12:30Z (3,865 companies with figures), worked out off the site with this round's own code. The filings themselves were not opened, and the SEC was not asked.

## 1. Every worked-out figure, and what can check it

| Figure | How it is worked out | Filed figure that checks it |
|---|---|---|
| Fourth quarter: sales, gross profit, operating income, net income, cash from operations, capital spending | the filed year less the filed nine months | the year against its four quarters; the nine months as they stood when the year was filed |
| Second and third quarter cash flows | the year so far less the year so far one quarter earlier | the same two |
| Gross profit, where none is filed | sales less cost | the year's own gross profit |
| Free cash flow | cash from operations less capital spending | the year's own two figures |
| Twelve-month sales, net income, cash, free cash flow, operating income | the last four quarters added up; the fiscal year when four in a row are not there | the filed year, when the four quarters are that year |
| Profit a share, fourth quarter | the year less nine months, an approximation | its own profit over the average share count |
| Profit a share, twelve months | the four added up | the filed year; twelve months' profit over the average share count |
| Gross, operating and net margin | each over sales | none filed: right when both parts are |
| Debt | long-term debt plus debt due within a year, from the headings filed | earlier balances, total assets, equity |
| Net debt; enterprise value | debt less cash; market value plus net debt | as debt |
| Shares outstanding | cover page, else balance sheet, else the diluted average | the diluted average (guard in place since tabs13) |
| Diluted average | as filed | the same period's profit over its profit a share |
| Dividend a share and cash paid, twelve months | four quarters added up, or the year | one over the other against the share count |
| P/E, price to sales, price to book, free cash flow yield, yields on Undervalued | price or market value over the figures above | none filed: right when the parts are |
| Sales growth; three-year profit growth | filed years only | not worked out by subtraction, so not at risk here |
| F-score, accruals, interest cover, Altman Z | twelve-month and balance figures | not known when a part is not |

## 2. How many are wrong

697 of 3,865 companies have at least one figure set aside or mended in some period, many only in older quarters or in the average share count. 276 lose a newest figure and 156 have one mended (some both):

| Newest figure | Set aside | Mended |
|---|---|---|
| Profit a share, twelve months | 169 (139 of them loss makers) | 150 |
| Operating income, twelve months | 53 | 2 |
| Net income, twelve months | 29 | 3 |
| Free cash flow, twelve months | 22 | 0 |
| Cash from operations, twelve months | 11 | 0 |
| Debt and net debt | 15 | 0 |

By cause, any period: four quarters that miss the filed year (operating income 60 companies, gross profit 46, net income 32, free cash flow 32, cash from operations 17, capital spending 113); profit a share that does not fit profit and share count, mostly splits and listings (169); debt that is only the part due within a year (66); a figure filed in another unit (average share count 135, debt 8, sales 2, others 2); equity above total assets (22); dividends that do not fit the share count (8).

**Read by hand**

- **Behind a stock BUY (41 on the 12-24 close): no wrong twelve-month figure or debt.** One has a single older share count in the wrong unit. Five have no kept SEC copy, so theirs could not be checked: see section 6.
- **Best buys** are names from those 41, and all 30 Undervalued rows shown as BUY are among them.
- **Undervalued:** 53 of 2,295 rows change a twelve-month figure. 8 of them pass the value check's own BUY line but are not shown as BUY, because the signal does not agree. One of the 8 is mended, 7 lose the figure.
- **60 drawn at random** (Python `random.seed(20261228)`, a sample of the sorted symbols): 13 have a figure set aside, nearly all older share counts or capital spending, and all 13 look fair. Two faults in the 60 were missed: a fourth quarter's sales, 4% off its year, and a cash figure for a quarter that equals its year.

**What the stored copies cannot show.** Once every quarter of a year has been restated, the four add up to the year again and no sum gives the fault away. Only the filing days do, and the copies do not hold them. The new check for this (rule 6) starts with the next SEC reads. By shape, 39 companies might have it in their sales; many of those are true one-off quarters, so no rule was made from the shape.

## 3. The guard

- **Not known, with the reason,** when the company's own filings speak against the figure. Nothing is estimated.
- **Mended only from filed figures:** the filed year when the twelve months are that year; the year less the three other quarters when one quarter was filed with the whole year's figure; profit a share from that quarter's own profit when the same sum gives back the filed quarters.
- **Returns by itself:** the filed figures stay in the copy and the rules are worked again at each read.
- **A debt set aside is not "no debt".** Undervalued read a missing debt as none; now the company has no enterprise value and the page says why.

**False alarms, by hand**

| Group read | Right to hide | Wrongly hidden | Cannot tell |
|---|---|---|---|
| Newest debt, all 15 | 12 (one of them probable) | 0 | 3 |
| Quarters against the year | the rest | 1, and the rule was changed before it was registered | 2, and a few very small companies |
| Profit a share | the rest of those read | 0 known | 5 |

In the first draft 97 free cash flows and 199 profits a share were hidden. Reading them showed true figures among them, and the rules were narrowed before they were registered. Known misses: 4 partial debts the stored copies cannot show; the filing-heading check may catch them at the next read.

## 4. audit30's two leftovers

- **Small banks missed.** New general rule: sales below the profit, or below the cash taken in with a profit of over half of them, in three quarters of four. It sets 8 more companies aside, all rightly by hand.
- **True figures hidden.** New general exception: the second source is passed over when only its newest quarter disagrees and its own figure is the one that jumped. It applies to 11 companies; 9 stay hidden because their quarters miss their filed year, and 2 are shown again.
- Still hidden though probably right: about 7. No rule was found that frees them and keeps the wrong ones, so none was made.

## 5. The quality and value history

Its stored values, the way they are worked out and its registered verdict are unchanged. 255 companies (16,046 rows) of about 4,300 were loaded at 14:30Z.

- **177 rows of 51 companies have sales of a doubtful shape:** 105 at or below zero (most have no sales yet, which may be right), 38 under half of both neighbouring periods, 34 that jump and then fall below where they were.
- Of the 244 newest rows that match a kept copy, 3 hold a profit or cash figure the guard sets aside.
- **Added by the addendum:** when the test scores, it is read a second time without those rows and the counts are printed by year. The registered verdict stands. If the two disagree, the page must say the result depends on doubtful rows, and it may not change a BUY. A pass supports a change only if both readings pass.
- The checks are worked out when the rows are read, from what each row already holds, so the store needs no flag. A mixed quarter mostly leaves no trace in these sums: rows that pass can still be wrong.
- The trigger is not lowered. If half coverage is not reached, the test waits.

## 6. A BUY with no kept SEC copy

The stock BUY rule reads price and trading only: averages, momentum, strength against SPY, price and dollars traded a day. It uses no company figure, so it does not need a copy. For the five, the read had not been made when the SEC pause began. A stock's page now says, when the site holds no filed figures, that none have been checked and that the reading rests on price and trading.

## Changelog lines

- fix: Profit, cash flow, debt and profit a share now read "not known", with the reason, when a company's own filings do not support them. About 1 company in 14 showed such a figure, most often profit a share.
- fix: Undervalued no longer treats a company as having no debt when its newest report gives only the part due within a year. Its value against debt now reads "not known".
- fix: A stock's page says when the site holds no filed figures for the company, so a LEANS UP there is not taken as a check of its accounts.

## Check after the deploy

Database calls inside minutes 0 to 9 of each half hour.

1. `/api/collect?only=audit1&family=sig19&step=held`: `sweep.v` is 3 and, about ten passes later, `sweep.done` is true. `byWhy.most` is about 8.
2. `/api/collect?only=audit1&family=sig20`: `withAFigureSetAsideOrMended` is about 700, `newestNotKnown.eps` about 169, `newestNotKnown.debt` about 15, `undervaluedBuysAmongThem` 1 or close to it.
3. After SEC reads resume, the same route: `readSinceThisRound` rises and `restated.sales` starts to count. If `restated.switchOff` is true once a few hundred copies are read, read them by hand, then set `MIXED_ON` in `src/lib/outside/sec-facts.ts` to false, as the entry says.
4. `/api/jobs?mode=buys7-dry`: the same ten names before and after the sweep on the same close.
5. The company figures of one stock with a figure set aside, and of one with no kept copy: the sentences above are there.

## Not verified

- Rule 6 and the heading half of the debt rule have run on made-up filings only. The entry expects 60 to 300 companies.
- The pages were not looked at in a browser.
- The second reading of the quality and value test has run on made-up data only, and has not scored.

## Left out as low value

- Quarterly dividends worked out by subtraction: 8 misses in all, and the twelve months are checked.
- Growth figures from Nasdaq: another source, with the same fault possible in its fourth quarter.
