# buys5: does it matter when a company files its report? (accurate BUY ratings, round 5 of 20, 2026-12-28)

Answer: no. Companies that file a report at least 5 days earlier than a year before do not beat SPY, and companies that file at least 5 days later do not trail similar companies clearly enough to be an avoid signal. All six cells did not pass. No shown rating, word or bar changes, no forward record was started, and there is no owner question.

What the owner can now trust: a report that comes early is not a reason to buy, and one that comes late is not by itself a reason to stay away.

Run: GitHub Actions 52206830158 (registered at dd78ca76 before the script existed; counts committed before any return was read). Net of a 0.5% round trip. Corrected over 791 cells. Results unchanged in `buys5-results.json`.

## 1. What was already tested on events

From the register's 607 entries and the test ledger, 2026-12-28.

| Event | Entries | Verdict | Dates used |
|---|---|---|---|
| Strong or weak price reaction to earnings | 3: entry-after-earnings-gap, catalysts4-after-the-news (part C), learn3-event-family EARN | did not pass, three times; EARN -1.13% over 20 sessions, t -2.9 | 2021-12 to 2026-12; 26 quarters; 2019-01 to 2026-11 |
| Beat or miss against forecasts | 2: pead-history; catalysts4-after-the-news (parts A, B) | did not pass (1,982 reports, t -0.2); too few | about 9 months of 2026; 4 to 5 quarters |
| Report not yet out a week after its usual date | 1: learn8-edge-scan LATE | did not survive (-0.41%, t -0.6) | 2012 to 2026 |
| How large earnings moves are (no direction) | 2: catalyst-size-history, catalysts4-event-study | passed; passed in part | 2010 to 2026 |
| Share offerings, activist stakes, listing notices | 2: learn8-edge-scan, ratings5-edge-family | did not survive | 2019 or 2020 to 2026 |
| Splits, spin-offs, dividend starts and raises | 3: learn8-edge-scan, ratings5-edge-family, ratings6-dividend-family | none survived; the dividend starts were void | up to 2012 to 2026 |
| House members' trades | 4 checked here: trades, clusters, fast filers, sales | did not pass | 2022 to 2026 |
| Second insider purchase in 30 days | 1 past cell (learn3-event-family), 1 forward (ratings5-insider-cluster) | past cell had 14 events; forward running, judged at 150 clusters or 2027-12-31 | stored from 2026-08 |
| Sales growth speeding up | 1: buys2-revenue-acceleration | did not pass at 60 and 120, too few at 250 | 2013 to 2026 |
| Company-figure inputs in the stock model (with the filed-profit surprise) | 1: learn7 | did not pass | 2024-02 to 2026-11 |
| Registered, not run | insiders' out-of-routine buys, earnings-announcement premium, dividend starts, changed wording (2), filing warnings such as late notices and going-concern doubt, guidance, six company figures, filing tone, explosion precursors (2) | waiting for data | none |

One entry can cover several events, so the counts overlap.

## 2. The event chosen, and why

**The day a company files its 10-Q or 10-K, against the day it filed the same quarter's report a year before.** It uses only two SEC acceptance times, so nothing is known before it was public. It is stored for 248,128 reports of 10,567 companies from 2012, including those that later stopped filing. No entry covered it; learn8's LATE is the nearest relative and had failed.

Passed over: sales against the company's own history (buys2 read these dates with nearly the same input), insider clusters (history too short), amended reports (no export dates them), and share sales, finished acquisitions and ended agreements from 8-Ks (stored from 2019, still unread, listed in section 6).

## 3. Coverage, and what is missing

- Companies trading $20M a day or more at $5 or more: 588 a session in 2013, 1,575 in 2026. A report that could be compared with a year before: 70 to 73% of them to 2018, 79% in 2019, 90 to 92% after.
- 2,567 early reports and 6,660 late ones. The middle half of all reports moved by 0 to 2 days.
- 3,597 reports of 2020 and 2021 were left out because the SEC gave extra time in the pandemic. Putting them back changes no verdict.
- **Failed companies are missing from the prices.** Among all filers, the company later stopped filing after 33% of late reports, 36% of early ones and 28% of the rest; 50%, 54% and 42% have no price series. So both arms are flattered more than the companies they are compared with.
- **A flaw in the definition, seen in the counts and left as registered:** a company that always reports on a given weekday moves a full week in some years, so some "late" reports are only the calendar (1,107 in 2024 against 542 in 2023). The 10-day cut-off, which avoids this, did not rescue the late side.

## 4. Results

Expected first: does not pass, with late filers trailing by 0.3 to 1 point at 60 sessions and t under 2. Right for the later period; wrong for the earlier one, where late filers did slightly better.

From 2019. Early is after costs; late is before costs, because staying out costs nothing. "Similar" is companies in the same third by dollar volume on the same date.

| Filed | Sessions | Reports | Dates | Stretches | v SPY | t | v similar | t | v similar, 2013-2018 | t |
|---|---|---|---|---|---|---|---|---|---|---|
| 5+ days early | 20 | 1,852 | 647 | 44 | -1.22% | -2.2 | -0.19% | -0.5 | -0.59% | -1.4 |
| 5+ days early | 60 | 1,768 | 622 | 28 | -0.64% | -0.6 | +1.01% | 1.3 | -0.31% | -0.5 |
| 5+ days early | 120 | 1,478 | 567 | 16 | -1.84% | -0.9 | +0.75% | 0.5 | +0.29% | 0.4 |
| 5+ days late | 20 | 4,758 | 875 | 63 | -0.60% | -1.3 | -0.04% | -0.2 | +0.06% | 0.3 |
| 5+ days late | 60 | 4,458 | 843 | 30 | -1.86% | -2.5 | -0.56% | -1.3 | +0.36% | 1.0 |
| 5+ days late | 120 | 3,424 | 740 | 16 | -3.03% | -2.5 | -0.91% | -1.3 | +0.55% | 1.0 |

- **Late filers trail SPY (t -2.5), but so does the average company.** Against similar companies the gap is not clear, and it ran the other way before 2019.
- **Random days did as well.** Moving each event to a random day of the same company and year matched or beat the result in 39 to 88% of 200 tries (bar 5%). The filing day adds nothing to which company it is.
- Every adjusted p is 1.
- Beat SPY after costs: early 41%, 43% and 39% against 42%, 42% and 39% of similar companies; late 42%, 42% and 40% against 43%, 42% and 40%.
- Against SPY without dividends the late side is -1.49% (t -2.0) at 60 sessions and -2.26% (t -1.9) at 120.
- **Entry at the open or the close makes no real difference.** On the reports with a stored open (from December 2021) the gap to similar companies differs by 0.14 points or less in all six cells. The judged entry is the close of the first session that opens after the filing, because the long history holds closes only.
- One side look stands out and is not a result: reports filed 10 or more days early were 4.9 points ahead of similar companies at 60 sessions (t 4.9, 302 reports, 12 stretches). It is one of dozens of side looks, was 0.07 points at 20 sessions and 1.9 (t 0.9) at 120, and was not clear of SPY (t 1.3). The entry forbids trying it again on these dates.

## 5. What each period has now been used for

- 2013-07 to 2018-12 and 2019-01 to 2026-10: filing-day shift at 20, 60 and 120 sessions, with cut-offs 3, 5 and 10. No choice was made on either.
- Everything listed in buys1, buys2 and buys4 stands. No date to 2026-12 is fresh for any price, laggard, market-state, sales-growth or filing-day rule.

## 6. Next rounds, re-ranked

1. **Bets that say BUY and lose** (old buys6): 40,359 graded at -2.3 cents, t -17 (read 12-27). Still the clearest wrong BUY.
2. **Quality and value** (buys2's waiting entry), once `filing_history` is filled. It has begun: the store read at 02:08Z found one export part; how many companies it holds was not counted. The run checks its own trigger.
3. **Filing warnings as an avoid list** (2026-12-14-filings-b1-event-flags, already registered): late notices, restatements, going-concern doubt. The reader is through 2,215 of 5,489 companies, so it can run when the reading is done, with no new entry.
4. **8-K events nobody has read for returns**: unregistered share sales, finished acquisitions, ended agreements, 2019 on. One family, as avoid signals.
5. **Forward test of the ten fastest sales accelerations** (buys2's lead).
6. **Drop:** more history tests of report timing or of price reactions to earnings. Between them they have now failed five times.
7. buys3's findings on horizon, cost and delisted names may move this order.

The pattern after five rounds: the average company trails SPY after costs, and each event tried picks average companies. A tradable BUY needs an input that beats SPY, not one that only beats other stocks.

## 7. Not done, skipped, and slips

- Skipped as low value: a forward record for a rule that failed, a chart, a page change.
- Changed after registration, before any count or return: the runner keeps no SPY opens, so entry at the open is compared with other companies only, not with SPY. SPY without dividends comes from the site's own store. Both are described only.
- Slip: the first counts run (52201697958) failed on that missing SPY file, before reading any figure. It was a data run, not CI.
- Slip: before the load warning, smoke runs and small tests ran on the Mac while it was busy. After it, one light process at a time.

## 8. Checks after deploy

Test ledger: "Whether companies that file a report at least 5 days earlier, or later, than a year before..." reads "did not pass" with six cells. Nothing else on the site changes; no database read or migration is needed.

## Changelog lines

- data: Tested on 2013 to 2026: buying companies that file their report earlier than a year before did not beat SPY after costs, and avoiding those that file late was not clearly better than avoiding similar companies. No rating changes.
