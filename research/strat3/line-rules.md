# What holding a currency earned, interest included: the rules

Written 2026-12-30, before any line was worked out. Program one: `src/lib/strat3/line.ts`. Program two:
`research/strat3/second/line.py`, by another writer from this page alone. Nothing after 2026-12-01 is read.

## What is read (all stored by earlier rounds, outside the repository, in the cache folder)

- **Prices.** `history-world-github-exchange-rates-daily.csv`: the Federal Reserve's H.10 noon rates in New York. Columns `Date,Country,Exchange rate`;
  every rate is units for one US dollar, for every country; empty: none. Euro (EUR), Japan (JPY), United Kingdom (GBP), Switzerland (CHF), Canada (CAD),
  Australia (AUD), New Zealand (NZD); Sweden (SEK) for the check only. Price P of a currency = 1 / rate, dollars for one unit.
- **Interest.** `models4/bis-cbpol-M.csv`: central banks' policy rates at each month's end, from the BIS (columns `FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE`, percent a year).
  US, XM (EUR), JP, GB, CH, CA, AU, NZ, SE. A month with no figure (Japan 1999-03 to 2006-02 with breaks, and 2013-05 to 2016-08, when it set no rate; Australia and New Zealand 2026-11) takes the last one before it.
  The euro's figure is the main lending rate to August 2024 and the deposit rate after; the market's rate was up to half a point lower in 2009 to 2022. Known, left.
- **Dollar bills**, the cash of strat2 (research/strat2/line-rules.md, "Cash"): `history-us-yahoo-IRX-from1927.json`, by the same formula, on the days below.

A **published day** is a day from 1999-01-04 on which all eight currencies have a rate. The last is 2026-11-20.

## One day of one currency

From published day s to the next, t; d = calendar days between. r_c(t) = the currency's policy rate at the end of the calendar month **before** t's month; r_us the same for the US.
**G_c(t) = P(t)/P(s) x (1 + r_c d/36500) / (1 + r_us d/36500) - 1**, the gain over dollars kept at the US policy rate. It exists from the first published day of February 1999.

## The check, bars fixed now

**The basket** has the published weights of the dollar index: EUR 0.576, JPY 0.136, GBP 0.119, CAD 0.091, SEK 0.042, CHF 0.036. For a day:
spot = product of (P(t)/P(s))^(-weight); held = product of (1 + G_c(t))^(-weight); line = held x growth of the dollar bills.

**The fund.** UUP (`xasset-yahoo-UUP.json`, adjusted closes, interest paid out added back, days by New York date): it buys dollar index futures and keeps its cash in bills. Its price is taken at 16:00, the rates at noon.
Fee added back: 0.75 points a year, as the builder knows it; costs of trading are not known and are left out.

Months run from the last day of the month before that both have, to the last of the month that both have. Whole months 2007-04 to 2026-10.

1. Fund against line by month: correlation at least 0.95, at least 0.93 in each half (to 2016-12, after). Slope of the fund on the line between 0.85 and 1.15, whole and each half.
2. Mean of (fund - line) x 12 + 0.75 within 0.75 points of zero.
3. **The interest itself.** Points 1 and 2 would nearly hold without any interest, because prices move far more. So by calendar year 2008 to 2025, in natural logs, from the year-end day both have to the next:
   F = fund + 0.0075 - spot - bills; I = held - spot. F is what the fund earned beside price and cash, I what the policy rates say.
   Correlation of F with I at least 0.80; slope of F on I between 0.70 and 1.30; root mean square of F - I at most half that of F.

**The prices.** 4. The dollar index itself (`xasset-yahoo-DX-Y_NYB.json`, closes, New York date) against spot, by month 1999-02 to 2026-10: correlation at least 0.97, mean gap within 0.25 points a year.
5. Yahoo's closes of the seven pairs (`entry-oc-yahoo-EURUSD=X.json`, GBPUSD, AUDUSD, NZDUSD as dollars for one unit; `JPY=X`, `USDCAD=X`, `USDCHF=X` as units for one dollar; London date) against P, by month 2007-01 to 2026-10: each correlation at least 0.97, each gap within 0.25 points a year.

**The rates before the fund.** 6. Jorda, Schularick and Taylor's yearly file (`history-world-jst-JSTdatasetR6.xlsx`, first sheet, `iso`, `year`, `stir`): EUR (DEU), JPY (JPN), GBP (GBR), CHF (CHE), CAD (CAN), AUD (AUS).
The year's mean of twelve month-end policy rates less the US one, against `stir` less the US `stir`: the mean difference over 1999 to 2006 within 0.75 points for each. New Zealand is not in that file. **If point 6 fails, no question uses months before 2007.**

**If any of 1 to 5 fails, the round stops there and says why.** The two programs: every gain on every day and every figure of the check the same to one part in a million.

## What the line cannot do

- UUP proves the basket, mostly the euro. No stored fund holds the Australian or New Zealand dollar with its interest, so those two rest on the same formula and on point 5 alone.
- A policy rate is not what a broker pays. A strategy's cost page must say what is taken off.
