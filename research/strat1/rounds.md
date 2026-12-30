## Which rounds should follow

The rounds were numbered market by market. We put them in the order of what can still be learned from days nobody here has used, and dropped those that would only repeat. "Fair tests" counts what the table above counts.

| New order | Market | Fair tests | Days still unused | What to do |
|---|---|---|---|---|
| strat2 | Bonds and interest rates (was 8) | {bonds} | Done 2026-12-30. The curve questions have used 1972 to 2026, the month end 1962 to 2002, trend rules 1951 to 1999 | None of four passed; three were too close to call. Ask nothing more on these years. See research/strat2/audit.md. |
| strat3 | Currencies (was 11) | {fx} | Done 2026-12-30, no question asked, so nothing was used up: twenty years for the dollar's average interest and large traders' positions, and carry in calm months | The line with interest in it missed two of its bars. Mend the line under a new entry before asking anything. See research/strat3/audit.md. |
| strat4 | Energy (was 9) | {energy} | Daily prices of the first few contracts over decades, public as far as we know, not stored here | The publisher we know of is the EIA, and the owner has paused it. A data round needs that pause lifted first; else go to strat5. Brief: research/strat3/strat4-brief.md. |
| strat5 | Metals and farm goods (was 10) | {metals} | Gold and silver through funds that hold the metal; positions since 2006 have been used | Metals through the funds. Farm goods only inside one contract, up to about three weeks. |
| strat6 | Foreign markets (was 6) | {foreign} | Monthly returns by region with failed companies in them, public, not stored here | A data round first. If the source refuses, drop it. |
| strat7 | Company facts and stock events together (were 4 and 5) | {facts} and {events} | Few | Only after the filing clock is mended. Then only the questions that were waiting for the right hour. |
| strat8 | Between markets (was 15) | {between} | Whatever strat2 to strat5 have built | At most one small batch, on those new lines. |
| strat9 | Large and small coins together (were 12 and 13) | {coins} and {smallcoins} | None that is fair, because coins that died are missing | Write down now the full list of coins that trade, and every price from that day. In a year it is a fair test. No new history test. |
| strat10 | Large US stocks (was 2) | {large} | Almost none | Only if a list of companies as they stood on past days can be had. Otherwise drop. |
| strat20 | Look back | - | - | Judge the live records that have ended by then. |

Dropped, because they would only repeat:

- Small US stocks (was 3). Today's list leaves out the companies that died, and no better list is stored.
- Funds (was 7). The questions a fund can answer have been asked. What is left belongs to bonds, metals and between markets.
- Options (was 14). No past option prices are stored. The live record is the only honest way on.
- Kalshi and Polymarket on the economy and prices, and on politics and the rest (were 16 and 17). Past days hold no price a buyer could have paid. Live records only.
- Sports and props (was 18), and weather (was 19). Live records run on every part. Weather fills fastest. Read each when its own rules say so.

## The first batch for strat2, as drafted. It was amended, registered and run: research/strat2/audit.md

Bonds of fixed length, 2, 5, 10 and 20 to 30 years, from public daily yields. Monthly decisions, one published setting each. The builder of strat2 must fix the bars, the power and the start dates before looking, and must first check that a bond worked out from yields follows the real bond funds since 2002.

1. Steep curve: own the ten-year bond instead of bills when the gap between them is above its own past average.
2. Roll: own the length that gains most if the curve stays as it is, against an equal mix of all lengths.
3. Short bonds held in a larger amount against one long bond of the same swing. Borrowing at the bill rate is kind to this rule, so also with half a point a year on top.
4. The last four days of each month in long bonds. One test here on a bond fund did not pass, so only the years before that fund count.

Left out: the trend. Two entries have used long Treasuries from 1951 to 1999 for it (2026-12-01-ten-month-fresh-markets and 2026-12-01-walkforward-family).
