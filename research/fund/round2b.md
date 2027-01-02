# fund2b: the first real quarters, what was wrong, and the mended rules

Rules: `2026-12-30-fund1-what-funds-hold`, changed by two entries made alone and before their code: `2027-01-02-fund2b-changes-read-right` and `2027-01-02-fund2b-number-changing-over`. Quarters read: June and September 2026, no other. No price after a filing was read.

**In short.** The first lists of 1 January 2027 were mostly wrong in their top ten, and they were taken off the page. The rules are mended, and lists rebuilt from the same stored reports now read right, with one open question (Exxon, section 4). These two quarters chose the numbers in the rules, so they cannot prove them. The next quarter can. The page stays closed until somebody has read the new lists from the site itself.

## 1. What was wrong

| Fault | What it did | Cause |
|---|---|---|
| Reports with impossible share counts | Eight of the ten most sold came from two reports; one alone made a sale of 2,400 billion dollars | A report with no clear unit still counted its shares |
| Splits missed | CrowdStrike, Amphenol and Monster stood among the most bought | The rule asked that 30 in 100 holders show the exact ratio; 11 to 13 in 100 do |
| New stock numbers missed | Exxon, ONEOK and Teva stood as sold and bought again | The same 30 in 100; real cases show 13 to 19 |
| Both programs agreed on it | The comparison found nothing | They were written apart but followed one rule text |

## 2. The mended rules

1. **Fit reports.** A first report with no clear unit, or with more than 10 in 100 of its stocks far off the usual price, counts nowhere. 60 of 8,729 were left out in June and 45 of 8,733 in September.
2. **Splits and new numbers.** The first program looks for the commonest exact ratio. The second never looks for one: it uses the middle ratio and the price. Only what both see is used. Else no change is told of the stock.
3. **A number only some use yet.** Three Dimensional funds and an Ethereum trust were changing numbers at the quarter's end. Both programs must see the same pair by shares and by price on the same day.
4. **One manager.** A stock where one manager made half of the net change or more is in neither money list.
5. **The last look** (`src/lib/funds/guard.ts`) reads the finished lists and refuses to store them if one manager makes a row, if a stock looks split and no split was used, if a new position looks like another stock under a new number, if more than 1 in 100 of the value is unclear, or if more than 2 in 100 reports are not fit. It shares no rule with either program. Tests hold it against a made-up CrowdStrike, Exxon and wrong report.
6. **What sort of paper.** The units of SPY, QQQ and of partnerships were "other"; some fund families were "stock". Mended, with a test on 35 names.

Two small things the entries do not spell out: what a split leaves under one share is no trade, and the third look of the guard skips a stock that fewer than 10 managers opened.

## 3. Rebuilt from the stored reports

Run with the job's own code on a copy of the stored reports; nothing was sent to the site. Both programs agreed and the last look passed.

| | June to September 2026 |
|---|---|
| Managers counted; with both quarters | 8,688; 8,459 |
| Changes told | 2,001,678 |
| Splits; new numbers and takeovers for shares | 19; 86 |
| Stocks unclear; their share of the value | 139; 0.2% |
| Time for the whole job on a laptop | 36 to 72 seconds |

**Most bought**

| | Net, billion dollars | Read as |
|---|---|---|
| Microsoft | 43.6 | Plausible: many on both sides, the price rose 37% |
| Intel | 36.7 | Plausible |
| SK Hynix | 34.6 | A new US listing: 599 managers new, none sold. Not a switch from an older holding as far as these reports show |
| Meta | 25.3 | Plausible |
| Amazon | 15.0 | Plausible; the largest single seller sold 10.7 |
| Nvidia | 14.3 | Plausible, but a small net of large sums: one manager sold 21.3 |
| Oracle | 10.0 | Plausible |
| Bending Spoons | 6.0 | A new listing |
| Warner Bros Discovery | 5.8 | Plausible |
| TotalEnergies | 5.4 | Plausible |

**Most sold**

| | Net, billion dollars | Read as |
|---|---|---|
| Electronic Arts | 48.5 | Taken private for cash: 735 closed, 9 holders left |
| Chart Industries | 10.1 | The same shape: a takeover |
| Nuvalent | 9.2 | The same shape |
| Apogee Therapeutics | 8.8 | The same shape |
| Janus Henderson | 7.0 | The same shape |
| GE Vernova | 6.6 | Plausible: the price fell 19% |
| Taylor Morrison | 6.2 | The same shape as the takeovers |
| Salesforce | 5.5 | Plausible; more managers hold it, a few large ones sold |
| Crinetics | 4.7 | The same shape as the takeovers |
| QXO | 4.6 | TopBuild's holders got QXO shares; counted in on both sides |

"Takeover" is our reading of the shape (nearly everybody gone, price still); no paper was read. In such a row nobody chose to sell, and a reader may take it for a judgement. That is worth a line on the page in a later round.

## 4. Still open

- **Exxon.** It stands third in new positions (546) and third in closed positions (311). Both are about twice what like stocks show. The two groups are different managers, and no third number explains them. Either the change of number went wrong in some reports, or our reader dropped some lines. Four short reports laid beside the SEC's own pages can tell.
- **Pfizer** is unclear by chance: the second program alone took it for the follower of a company that was taken over. No change is told of it. About 50 other pairs are of this kind. It hides, it does not mislead.
- **Spin-offs** count as new positions (Mobility Global, 353). The list now says so.

## 5. Expected answers against what came

| Expected | Came | |
|---|---|---|
| fund1 (1): 7,000 to 9,500 managers, about 3 million lines | 8,881 and 8,857; 3.68 and 3.52 million | Managers right, lines too low |
| fund1 (2): fewer than 1 in 100 in the wrong unit | 3.2 and 3.8 in 100 | Wrong |
| fund1 (3): 2 to 8 in 100 of the value told twice | 1.0% and 0.02%, in 11 and 12 reports | Wrong, too high |
| fund1 (4): 70 to 85 in 100 stocks and 90 in 100 of the value get a ticker | 29 and 64 | Wrong; most of the rest are funds filed under the family's name only |
| First new entry (1): under 1 in 100 reports not fit | 0.7 and 0.5 | Right |
| (2): about 20 splits, 50 to 90 new numbers | 19; 59 | Right |
| (3): unclear under 1 in 100 of the value | 0.2 | Right |
| (4): no false row of the kinds named | Exxon is in both lists, three Dimensional funds were among the closed | **Wrong** |
| Second new entry: the four named, 20 to 40 shares of shell companies, no ordinary company; closed of the largest fund down by 50 | The four and 23 more; 175 to 123. The names of all 23 were not read | Right as far as read |

(2), (3) and (4) were written with these quarters already looked at, so a "right" there says little.

## 6. The 200 names

Read one by one, filed name and class beside ours: **200 right, 0 wrong**. With none wrong in 200 the true error is most likely under 2 in 100 (95% range 0 to 1.9). 102 of them also agreed with a stored close on the day; the other 98 rest on name and class alone, and no outside list was asked. The lot was drawn by the matcher before the change to the sorts of paper. That change can bring new matches, so the lot must be fetched again and the names that were not in this one read before anything is kept.

## 7. The 20 reports

Not done: the route that asks for them (`fund=compare`) is built and tested but not live. Each page is asked once, by the site, in the reader's own turn.

## Changelog lines

- fix: (HELD) The lists of what large managers bought and sold are back. Splits, new stock numbers and reports with impossible figures no longer count as trades.
- fix: (HELD) Reports whose figures cannot be right are left out, and the manager's page says so.
- data: (HELD) No change is told of a stock when our two programs do not agree on a split or a new stock number.
- fix: (HELD) The biggest S&P 500 and Nasdaq-100 funds now stand under funds.
