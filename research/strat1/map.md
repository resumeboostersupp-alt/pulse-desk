# Every market, what people try there, and what we found

Written by scripts/strat1-table.mjs. Verdicts come from the test ledger and the fairness audit, never by hand.

Register up to 2027-01-02-kpm197-grading-room-for-game-bets. 18 markets, 189 strategies, 393 register entries placed.

A study here is one whose record we opened. 42 were read as far as their summary; for the rest we saw little more than the title and authors, and the list at the end says which. We did not read the full papers, and a study is no proof that a strategy pays today.

| Market | Strategies | Fair tests | Not fair | Fragile passes | Live records | Never run |
|---|---|---|---|---|---|---|
| [Large US stocks: prices and factors](#large) | 20 | 30 | 21 | 5 | 25 | 5 |
| [Small US stocks](#small) | 8 | 25 | 19 | 5 | 18 | 4 |
| [Company facts](#facts) | 12 | 9 | 5 | 0 | 10 | 7 |
| [Stock events](#events) | 12 | 13 | 5 | 0 | 21 | 4 |
| [Foreign markets](#foreign) | 7 | 2 | 2 | 0 | 0 | 0 |
| [Funds](#funds) | 13 | 13 | 10 | 7 | 8 | 0 |
| [Bonds and interest rates](#bonds) | 12 | 4 | 4 | 3 | 1 | 0 |
| [Energy](#energy) | 11 | 4 | 6 | 4 | 10 | 1 |
| [Metals and farm goods](#metals) | 11 | 4 | 6 | 4 | 10 | 1 |
| [Currencies](#fx) | 11 | 3 | 4 | 3 | 4 | 0 |
| [Large coins](#coins) | 12 | 1 | 10 | 6 | 10 | 0 |
| [Small coins and stablecoins](#smallcoins) | 7 | 0 | 2 | 0 | 0 | 0 |
| [Options and how much things move](#options) | 11 | 4 | 1 | 1 | 7 | 5 |
| [Between markets](#between) | 8 | 5 | 1 | 0 | 0 | 0 |
| [Kalshi and Polymarket: economy and market prices](#kalshi) | 11 | 19 | 9 | 1 | 50 | 9 |
| [Kalshi and Polymarket: politics and everything else](#politics) | 7 | 17 | 8 | 1 | 36 | 4 |
| [Sports and player props](#sports) | 8 | 26 | 10 | 2 | 71 | 5 |
| [Weather](#weather) | 8 | 14 | 6 | 5 | 59 | 10 |

One test often covers several markets, so the columns do not add up to the whole.

## Which rounds should follow

The rounds were numbered market by market. We put them in the order of what can still be learned from days nobody here has used, and dropped those that would only repeat. "Fair tests" counts what the table above counts.

| New order | Market | Fair tests | Days still unused | What to do |
|---|---|---|---|---|
| strat2 | Bonds and interest rates (was 8) | 4 | Done 2026-12-30. The curve questions have used 1972 to 2026, the month end 1962 to 2002, trend rules 1951 to 1999 | None of four passed; three were too close to call. Ask nothing more on these years. See research/strat2/audit.md. |
| strat3 | Currencies (was 11) | 3 | Done 2026-12-30, no question asked, so nothing was used up: twenty years for the dollar's average interest and large traders' positions, and carry in calm months | The line with interest in it missed two of its bars. Mend the line under a new entry before asking anything. See research/strat3/audit.md. |
| strat4 | Energy (was 9) | 4 | Daily prices of the first few contracts over decades, public as far as we know, not stored here | The publisher we know of is the EIA, and the owner has paused it. A data round needs that pause lifted first; else go to strat5. Brief: research/strat3/strat4-brief.md. |
| strat5 | Metals and farm goods (was 10) | 4 | Gold and silver through funds that hold the metal; positions since 2006 have been used | Metals through the funds. Farm goods only inside one contract, up to about three weeks. |
| strat6 | Foreign markets (was 6) | 2 | Monthly returns by region with failed companies in them, public, not stored here | A data round first. If the source refuses, drop it. |
| strat7 | Company facts and stock events together (were 4 and 5) | 9 and 13 | Few | Only after the filing clock is mended. Then only the questions that were waiting for the right hour. |
| strat8 | Between markets (was 15) | 5 | Whatever strat2 to strat5 have built | At most one small batch, on those new lines. |
| strat9 | Large and small coins together (were 12 and 13) | 1 and 0 | None that is fair, because coins that died are missing | Write down now the full list of coins that trade, and every price from that day. In a year it is a fair test. No new history test. |
| strat10 | Large US stocks (was 2) | 30 | Almost none | Only if a list of companies as they stood on past days can be had. Otherwise drop. |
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

<a id="large"></a>

## Large US stocks: prices and factors

- How it is priced. One price at a time in an open auction, a day session of 6.5 hours, and thinner trading before and after it.
- Who trades it. Index and pension funds, active managers, banks that make prices for a living, and people through a broker.
- When. Weekdays, 9:30 to 16:00 New York time. Most trading falls near the open and the close.
- What it costs. The bench takes 0.5% for a round trip, and more where the price or the trading is low.
- What a visitor can hold. The share itself, or a fund that holds many.
- Data we hold. Daily prices for today's main-list companies from 2012, a monthly record of US stock sorts that includes failed companies, one country's yearly history over a century.
- Data we lack. Daily prices of companies that failed or were bought. Trading volume that passed a check.
- Unused days. Few. sig25 found none left for most old questions; of the price rules it asked again, none passed.
- What comes next. Only a list of stocks as they stood on each past day would open a new test. Until then the live records are the way on.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own what is above its own past average | [Zhu and Zhou, 2009](https://econpapers.repec.org/RePEc:eee:jfinec:v:92:y:2009:i:3:p:519-544) | Fair test, did not pass | 2026-12-02-rule-sweep<br>2026-12-01-short-horizon-signals<br>2026-12-06-indicator-direction-baselines<br>2026-12-30-sig25-faulty-ones-again |  |
| Own the winners of the past year | [Jegadeesh and Titman, 1993](https://doi.org/10.1111/j.1540-6261.1993.tb04702.x) | Fair test, did not pass | 2026-12-02-rule-sweep<br>2026-12-01-short-horizon-signals<br>2026-12-02-model-stock-portfolio<br>2026-12-08-sw2-families-history<br>2026-12-30-sig25-faulty-ones-again<br>2026-12-08-survivor-free-rules-history |  |
| Buy near the 52-week high | [George and Hwang, 2004](https://doi.org/10.1111/j.1540-6261.2004.00695.x) | Fair test, did not pass | 2026-12-01-short-horizon-signals<br>2026-12-02-rule-sweep<br>2026-12-07-ticker-header-readings-history |  |
| Buy a breakout from a range | [Brock and others, 1992](https://doi.org/10.1111/j.1540-6261.1992.tb04681.x) | Fair test, did not pass | 2026-12-05-breakout-rules-history<br>2026-12-05-breakout-rules-forward<br>2026-12-08-swing-setups-history<br>2026-12-08-swing-setups-forward |  |
| Buy a quiet stretch that breaks upward | - | Fair test, did not pass | 2026-12-14-bb-squeeze-direction-history<br>2026-12-19-catboll-squeeze-volume-break-history | No study found that tests exactly this; it is practised from chart books |
| Buy a dip inside an uptrend | [Han and others, 2016](https://doi.org/10.1016/j.jfineco.2016.01.029) | Fair test, did not pass | 2026-12-08-swing-setups-history<br>2026-12-08-swing-setups-forward<br>2026-12-08-sw2-families-history |  |
| Buy last week's or last month's losers | [Jegadeesh, 1990](https://doi.org/10.1111/j.1540-6261.1990.tb05110.x) | Fair test, did not pass | 2026-12-02-rule-sweep<br>2026-12-08-swing-setups-history<br>2026-12-08-swing-setups-forward<br>2026-12-08-sig-14-weekly-industry-adj-reversal<br>2026-12-08-sw2-families-history<br>2026-12-30-sig25-faulty-ones-again |  |
| Buy the losers of the past three to five years | [De Bondt and Thaler, 1985](https://doi.org/10.1111/j.1540-6261.1985.tb05004.x) | Passed on past data only, and fragile | 2026-12-02-rule-sweep<br>2026-12-08-survivor-free-rules-history |  |
| Own the calmest stocks | [Frazzini and Pedersen, 2010](https://doi.org/10.3386/w16601) | Fair test, did not pass | 2026-12-01-lowvar-alpha<br>2026-12-02-rule-sweep |  |
| Avoid the month's biggest one-day jumpers | [Bali and others, 2009](https://doi.org/10.3386/w14804) | Fair test, did not pass | 2026-12-06-explosive-h6-max-effect<br>2026-12-30-sig25-faulty-ones-again |  |
| Own less when the market swings more | [Moreira and Muir, 2016](https://doi.org/10.3386/w22208) | Fair test, did not pass | 2026-12-30-sig25-faulty-ones-again |  |
| Buy at the turn of the month | [McConnell and Xu, 2008](https://doi.org/10.2469/faj.v64.n2.11) | Fair test, did not pass | 2026-12-01-short-horizon-signals |  |
| Buy at the close and sell at the open | [Lou and others, 2019](https://doi.org/10.1016/j.jfineco.2019.03.011) | Fair test, did not pass | 2026-12-02-entry-open-or-close |  |
| Trade pairs that have drifted apart | [Gatev and others, 2006](https://doi.org/10.1093/rfs/hhj020) | Not tested | - | Daily prices of today's companies are stored; pairs that ended in a failure are not |
| Follow heavy volume | [Gervais and others, 2001](https://doi.org/10.1111/0022-1082.00349) | Fair test, did not pass | 2026-12-06-indicator-direction-baselines<br>2026-12-07-ticker-header-readings-history | Stored volume did not pass its check |
| Sell what is heavily shorted | [Hong and others, 2015](https://doi.org/10.3386/w21166) | Fair test, did not pass | 2026-12-06-explosive-h1-days-to-cover<br>2026-11-30-published-signals<br>2026-12-08-sig-12-finra-short-volume<br>2026-12-24-sig4-si-change-forward |  |
| Buy what joins an index | [Shleifer, 1986](https://doi.org/10.1111/j.1540-6261.1986.tb04518.x) | Not tested | - | Dates on which each change was announced are not stored |
| Trade with the day's first half hour | [Gao and others, 2014](https://doi.org/10.2139/ssrn.2440866) | Not tested | - | Prices inside the day are stored for a few weeks only |
| Let a model weigh many inputs | [Gu and others, 2018](https://doi.org/10.3386/w25398) | Fair test, did not pass | 2026-12-13-m5-ranker-history<br>2026-12-14-learn1-wl-model-history<br>2026-12-14-learn1-wl-model-forward<br>2026-12-19-learn2-wl-trade-less-history<br>2026-12-21-learn6-signal-inputs-challenger<br>2026-12-07-picks-boosted-trees-holdout |  |
| The site's own BUY rule | - | Fair test, did not pass | 2026-12-27-buys1-strict-buy-history<br>2026-12-27-buys1-strict-buy-forward<br>2026-12-27-buys1-signal-buy-why<br>2026-12-27-buys3-long-hold-liquid | The site's own rule |

Other tests placed in this market (54):

- 2026-12-21-signals1-indicator-forward: live record running (follow the trend (own it while it is above its own past); breakout or new high; volume and money flows)
- 2026-12-09-tiingo-rule-sweep-sample: written down, never run (own the strongest of the group; buy what just fell; buy the weakest of the past years; own the calmest (or the wildest) of the group)
- 2026-12-08-sw2-flagship-history: tested, but not a fair test, or too weak to tell (quiet stretch, then a break upward)
- 2026-12-30-rise5-crash-rebounds: tested, but not a fair test, or too weak to tell (buy what just fell; own the calmest (or the wildest) of the group)
- 2026-12-30-rise7-after-rises-with-no-cause: fair test, did not pass (buy what just fell)
- 2026-12-06-explosive-h5-gap-rvol-daily: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-06-explosive-h5-gap-rvol-5min-forward: live record running (after an extreme move, a gap or an after-hours move)
- 2026-12-07-after-hours-to-open-history: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-07-after-hours-forward: live record running (after an extreme move, a gap or an after-hours move)
- 2026-12-30-cause2-what-was-left: fair test, did not pass (after an extreme move, a gap or an after-hours move)
- 2026-12-08-sig-16-implied-borrow: written down, never run (heavy short selling or crowded positions)
- 2026-12-14-m8-squeeze-rebuilt-vol-matched: fair test, did not pass (heavy short selling or crowded positions)
- 2026-12-02-picks-engine: fair test, did not pass (a model of many inputs)
- 2026-12-07-drivers-ensemble-history: fair test, did not pass (a model of many inputs)
- 2026-12-07-drivers-ensemble-forward: live record running (a model of many inputs)
- 2026-12-07-buying-windows-forward: live record running (a model of many inputs)
- 2026-12-07-drivers-readings-history: fair test, did not pass (a model of many inputs)
- 2026-12-07-drivers-readings-forward: live record running (a model of many inputs)
- 2026-12-07-picks-engine-harness: fair test, did not pass (a model of many inputs)
- 2026-12-07-outlook-5d-harness: fair test, did not pass (a model of many inputs)
- 2026-12-07-buying-windows-tiers-forward: live record running (a model of many inputs)
- 2026-12-07-drivers-weighted-history: fair test, did not pass (a model of many inputs)
- 2026-12-08-sig-09-pre2001-osap-composite: fair test, did not pass (a model of many inputs)
- 2026-12-08-sw2-checklist-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-08-sw2-ensemble-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-08-sw2-ensemble-forward: live record running (a model of many inputs)
- 2026-12-08-picks-stocks-monthly-forward: live record running (a model of many inputs)
- 2026-12-12-sw2-ensemble-forward-v2: live record running (a model of many inputs)
- 2026-12-12-confluence-forward: live record running (a model of many inputs)
- 2026-12-14-m9-sw2-ensemble-vol-companion: live record running (a model of many inputs)
- 2026-12-19-learn1-wl-challenger-a1-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-19-learn1-wl-challenger-a2-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-19-learn2-a2-rerun-fixed-export: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-20-learn2-laggard-forward: live record running (a model of many inputs)
- 2026-12-20-learn3-second-source-rerun: fair test, did not pass (a model of many inputs)
- 2026-12-20-learn3-laggard-where: fair test, did not pass (a model of many inputs)
- 2026-12-20-learn3-combined-score: fair test, did not pass (a model of many inputs)
- 2026-12-20-learn5-wl-refit-repaired-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-21-learn7-quality-value-challenger: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-22-ratings5-edge-family: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-22-ratings6-lag-short-forward: live record running (a model of many inputs)
- 2026-12-14-signals1-indicator-rule-forward: live record running (the site's own stock buy rule)
- 2026-12-20-screener3-opportunities-forward: live record running (the site's own stock buy rule)
- 2026-12-21-screener4-best-buys-forward: live record running (the site's own stock buy rule)
- 2026-12-20-learn5-best-buy-formula: passed on past data only, and fragile (the site's own stock buy rule)
- 2026-12-21-signals1-best-buys-formula-challenger: written down, never run (the site's own stock buy rule)
- 2026-12-21-learn8-formula-fair-ties: passed on past data only, and fragile (the site's own stock buy rule)
- 2026-12-22-ratings4-buy-challengers-forward: live record running (the site's own stock buy rule)
- 2026-12-27-buys4-laggard-veto-history: fair test, did not pass (the site's own stock buy rule)
- 2026-12-27-buys4-no-call-history: tested, but not a fair test, or too weak to tell (the site's own stock buy rule)
- 2026-12-28-buys8-strict-buy-stopped-forward: live record running (the site's own stock buy rule)
- 2026-12-28-buys13-steady-buy-forward: live record running (the site's own stock buy rule)
- 2026-12-02-entry-all-at-once-or-spread: passed on past data only, and fragile (when and how to get in or out)
- 2026-12-02-exploder-exit-rules: tested, but not a fair test, or too weak to tell (when and how to get in or out)

<a id="small"></a>

## Small US stocks

- How it is priced. The same auction, with wider gaps between buyers and sellers and far less resting at each price.
- Who trades it. People, small funds and price makers. Large funds are often too big to take part.
- When. Weekdays, 9:30 to 16:00 New York time. News out of hours moves the open.
- What it costs. The bench takes at least 1% for a share under $5 or one where less than $5 million a day trades, and at least 2% for the thinnest.
- What a visitor can hold. The share, or a small-company fund.
- Data we hold. The same daily prices for today's companies, and a wide list of cheap stocks since December 2026.
- Data we lack. Companies that failed, which are most common here. Volume that passed a check. Real gaps between buyers and sellers.
- Unused days. None that a fair test could use: a list of today's small companies leaves out the ones that died.
- What comes next. Live records only, until a list of companies as they stood is stored.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own small companies | [Banz, 1981](https://doi.org/10.1016/0304-405x(81)90018-0) | Not tested | - | Asked only inside a mix of many sorts; a fair test of its own needs companies that failed |
| Own the winners of the past year, small companies | [Hong and others, 1998](https://doi.org/10.3386/w6553) | Fair test, did not pass | 2026-12-01-short-horizon-signals<br>2026-12-08-swing-setups-history<br>2026-12-08-swing-setups-forward<br>2026-12-08-sw2-families-history<br>2026-12-30-sig25-faulty-ones-again |  |
| Buy small companies in January | [Keim, 1983](https://doi.org/10.1016/0304-405x(83)90025-9) | Passed on past data only, and fragile | 2026-12-07-history-seasonality |  |
| Buy cheap shares that jump | [Bali and others, 2009](https://doi.org/10.3386/w14804) | Fair test, did not pass | 2026-12-06-explosive-h6-max-effect<br>2026-12-30-sig25-faulty-ones-again<br>2026-12-06-explosive-h5-gap-rvol-daily<br>2026-12-06-explosive-h5-gap-rvol-5min-forward |  |
| Follow a gap up on heavy trading | [Gervais and others, 2001](https://doi.org/10.1111/0022-1082.00349) | Fair test, did not pass | 2026-12-06-explosive-h5-gap-rvol-daily<br>2026-12-06-explosive-h5-gap-rvol-5min-forward<br>2026-12-08-swing-setups-history<br>2026-12-08-swing-setups-forward |  |
| Buy a short squeeze | [Hong and others, 2015](https://doi.org/10.3386/w21166) | Fair test, did not pass | 2026-12-14-m8-squeeze-rebuilt-vol-matched |  |
| Own what trades least | [Amihud, 2002](https://doi.org/10.1016/s1386-4181(01)00024-6) | Not tested | - | Volume that passed a check is not stored |
| Buy last month's losers, small companies | [Jegadeesh, 1990](https://doi.org/10.1111/j.1540-6261.1990.tb05110.x) | Fair test, did not pass | 2026-12-08-swing-setups-history<br>2026-12-08-swing-setups-forward<br>2026-12-08-sw2-families-history<br>2026-12-30-sig25-faulty-ones-again |  |

Other tests placed in this market (61):

- 2026-12-09-tiingo-rule-sweep-sample: written down, never run (own the strongest of the group; buy what just fell; buy the weakest of the past years; own the calmest (or the wildest) of the group)
- 2026-12-14-m7-cheap-arms-vol-matched: passed on past data only, and fragile (own the strongest of the group; breakout or new high)
- 2026-12-14-m7-cheap-arms-survivor-free: written down, never run (own the strongest of the group; breakout or new high)
- 2026-12-05-breakout-rules-history: passed on past data only, and fragile (breakout or new high)
- 2026-12-05-breakout-rules-forward: live record running (breakout or new high)
- 2026-12-07-ticker-header-readings-history: fair test, did not pass (breakout or new high; buy what just fell; volume and money flows)
- 2026-12-08-sw2-flagship-history: tested, but not a fair test, or too weak to tell (quiet stretch, then a break upward)
- 2026-12-14-bb-squeeze-direction-history: fair test, did not pass (quiet stretch, then a break upward)
- 2026-12-19-catboll-squeeze-volume-break-history: tested, but not a fair test, or too weak to tell (quiet stretch, then a break upward)
- 2026-12-30-rise5-crash-rebounds: tested, but not a fair test, or too weak to tell (buy what just fell; own the calmest (or the wildest) of the group)
- 2026-12-30-rise7-after-rises-with-no-cause: fair test, did not pass (buy what just fell)
- 2026-12-01-lowvar-alpha: fair test, did not pass (own the calmest (or the wildest) of the group)
- 2026-12-07-after-hours-to-open-history: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-07-after-hours-forward: live record running (after an extreme move, a gap or an after-hours move)
- 2026-12-30-cause2-what-was-left: fair test, did not pass (after an extreme move, a gap or an after-hours move)
- 2026-11-30-published-signals: fair test, did not pass (heavy short selling or crowded positions; a model of many inputs)
- 2026-12-06-explosive-h1-days-to-cover: tested, but not a fair test, or too weak to tell (heavy short selling or crowded positions)
- 2026-12-08-sig-12-finra-short-volume: fair test, did not pass (heavy short selling or crowded positions)
- 2026-12-08-sig-16-implied-borrow: written down, never run (heavy short selling or crowded positions)
- 2026-12-07-drivers-ensemble-history: fair test, did not pass (a model of many inputs)
- 2026-12-07-drivers-ensemble-forward: live record running (a model of many inputs)
- 2026-12-07-drivers-readings-history: fair test, did not pass (a model of many inputs)
- 2026-12-07-drivers-readings-forward: live record running (a model of many inputs)
- 2026-12-07-outlook-5d-harness: fair test, did not pass (a model of many inputs)
- 2026-12-07-drivers-weighted-history: fair test, did not pass (a model of many inputs)
- 2026-12-08-sig-09-pre2001-osap-composite: fair test, did not pass (a model of many inputs)
- 2026-12-08-sw2-checklist-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-08-sw2-ensemble-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-08-sw2-ensemble-forward: live record running (a model of many inputs)
- 2026-12-12-sw2-ensemble-forward-v2: live record running (a model of many inputs)
- 2026-12-13-m5-ranker-history: fair test, did not pass (a model of many inputs)
- 2026-12-13-under10-setup-forward: live record running (a model of many inputs)
- 2026-12-14-m9-sw2-ensemble-vol-companion: live record running (a model of many inputs)
- 2026-12-14-learn1-wl-model-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-14-learn1-wl-model-forward: live record running (a model of many inputs)
- 2026-12-19-learn1-wl-challenger-a1-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-19-learn1-wl-challenger-a2-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-19-learn2-a2-rerun-fixed-export: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-19-learn2-wl-trade-less-history: fair test, did not pass (a model of many inputs)
- 2026-12-20-learn2-laggard-forward: live record running (a model of many inputs)
- 2026-12-20-learn3-second-source-rerun: fair test, did not pass (a model of many inputs)
- 2026-12-20-learn3-laggard-where: fair test, did not pass (a model of many inputs)
- 2026-12-20-learn3-combined-score: fair test, did not pass (a model of many inputs)
- 2026-12-20-learn5-wl-refit-repaired-history: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-21-learn6-signal-inputs-challenger: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-21-learn7-quality-value-challenger: tested, but not a fair test, or too weak to tell (a model of many inputs)
- 2026-12-20-screener2-wide-indicator-forward: live record running (the site's own stock buy rule)
- 2026-12-20-screener3-opportunities-forward: live record running (the site's own stock buy rule)
- 2026-12-21-screener4-best-buys-forward: live record running (the site's own stock buy rule)
- 2026-12-20-learn5-best-buy-formula: passed on past data only, and fragile (the site's own stock buy rule)
- 2026-12-21-signals1-best-buys-formula-challenger: written down, never run (the site's own stock buy rule)
- 2026-12-21-learn8-formula-fair-ties: passed on past data only, and fragile (the site's own stock buy rule)
- 2026-12-22-ratings4-buy-challengers-forward: live record running (the site's own stock buy rule)
- 2026-12-27-buys1-signal-buy-why: fair test, did not pass (the site's own stock buy rule)
- 2026-12-27-buys1-strict-buy-history: fair test, did not pass (the site's own stock buy rule)
- 2026-12-27-buys1-strict-buy-forward: live record running (the site's own stock buy rule)
- 2026-12-27-buys4-laggard-veto-history: fair test, did not pass (the site's own stock buy rule)
- 2026-12-27-buys4-no-call-history: tested, but not a fair test, or too weak to tell (the site's own stock buy rule)
- 2026-12-27-buys3-long-hold-liquid: fair test, did not pass (the site's own stock buy rule)
- 2026-12-28-buys8-strict-buy-stopped-forward: live record running (the site's own stock buy rule)
- 2026-12-02-exploder-exit-rules: tested, but not a fair test, or too weak to tell (when and how to get in or out)

<a id="facts"></a>

## Company facts

- How it is priced. Through the share price. The facts come out four times a year with a report to the regulator, and in a results release before it.
- Who trades it. Funds that rank thousands of companies by their accounts, analysts, and people who read reports.
- When. Reports cluster in four seasons. Many come out before the open or after the close.
- What it costs. Those of the shares. Lists that change once or twice a year pay them seldom.
- What a visitor can hold. The shares, or a value or quality fund.
- Data we hold. Figures from US reports with the day each became public, from about 2010, and a monthly record of published sorts with failed companies.
- Data we lack. The hour of each report is wrong by several hours until the filing clock is mended. Prices of failed companies.
- Unused days. Reports from before 2019 are stored for some questions; most of the years have been used for growth and for results days.
- What comes next. After the filing clock is mended. The live lists already run.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own cheap companies on book value | [Fama and French, 1993](https://econpapers.repec.org/RePEc:eee:jfinec:v:33:y:1993:i:1:p:3-56) | Not tested | - | Asked only inside a mix of sorts that held before 2001 (2026-12-08-sig-09-pre2001-osap-composite), which failed |
| Own profitable companies | [Novy-Marx, 2013](https://doi.org/10.1016/j.jfineco.2013.01.003) | Written down, never run | 2026-12-14-filings-c1-fundamental-sorts<br>2026-12-27-buys2-quality-value-buy |  |
| Own cheap and improving companies | [Piotroski, 2000](https://doi.org/10.2307/2672906) | Fair test, did not pass | 2026-11-30-published-signals<br>2026-12-14-filings-c1-fundamental-sorts<br>2026-12-27-buys2-quality-value-buy |  |
| Avoid companies whose profit is not cash | [Sloan, 1996](https://doi.org/10.2308/tar-9608042309) | Written down, never run | 2026-12-14-filings-c1-fundamental-sorts |  |
| Avoid companies that grow their assets fast | [Cooper and others, 2008](https://doi.org/10.1111/j.1540-6261.2008.01370.x) | Written down, never run | 2026-12-14-filings-c1-fundamental-sorts |  |
| Avoid companies that sell shares, own those that buy back | [Pontiff and Woodgate, 2008](https://doi.org/10.1111/j.1540-6261.2008.01335.x) | Live record running | 2026-12-14-filings-c1-fundamental-sorts<br>2026-12-07-sec-fundamentals-history |  |
| Buy after results better than expected | [Bernard and Thomas, 1989](https://doi.org/10.2307/2491062) | Fair test, did not pass | 2026-11-30-published-signals<br>2026-12-07-pead-history<br>2026-12-20-learn3-event-family<br>2026-12-30-rise3-after-results<br>2026-12-13-catalysts4-after-the-news |  |
| Buy growing sales that speed up | [Jegadeesh and Livnat, 2006](https://doi.org/10.1016/j.jacceco.2005.10.003) | Fair test, did not pass | 2026-11-30-published-signals<br>2026-12-27-buys2-revenue-acceleration-buy<br>2026-12-28-buys7-ten-fastest-forward-60<br>2026-12-28-buys7-ten-fastest-forward-120 |  |
| Hold through the results day | [Lamont and Frazzini, 2007](https://doi.org/10.3386/w13090) | Written down, never run | 2026-12-08-sig-10-earnings-announcement-premium | Results days known beforehand are not stored for past years |
| Own companies whose report barely changed | [Cohen and others, 2018](https://doi.org/10.3386/w25084) | Written down, never run | 2026-12-14-filings-a1-lazy-prices-daily<br>2026-12-14-filings-a2-lazy-prices-long | The full text of past reports is not stored |
| Watch for late filers | [Dee and others, 2010](https://doi.org/10.1016/j.racreg.2010.07.007) | Tested, but not a fair test, or too weak to tell | 2026-12-28-buys5-filing-day-shift<br>2026-12-21-learn8-edge-scan |  |
| Own companies that raised their guidance | - | Written down, never run | 2026-12-14-filings-b2-guidance | No free feed of past guidance is stored |

Other tests placed in this market (14):

- 2026-12-12-dividend-portfolios-forward: live record running (own what pays more to hold)
- 2026-12-14-filings-d1-forward: live record running (company accounts: cheap or good quality; earnings, sales growth and report dates)
- 2026-12-14-filings-f1-tone: written down, never run (company accounts: cheap or good quality)
- 2026-12-14-value1-value-score-forward: live record running (company accounts: cheap or good quality)
- 2026-12-30-earn-filings-readings-forward-right-clock: live record running (company accounts: cheap or good quality; earnings, sales growth and report dates)
- 2026-12-31-earn7-do-turns-pay: fair test, did not pass (company accounts: cheap or good quality)
- 2026-12-02-entry-after-earnings-gap: tested, but not a fair test, or too weak to tell (earnings, sales growth and report dates)
- 2026-12-13-datafound-j1-filing-reaction: live record running (earnings, sales growth and report dates)
- 2026-12-30-rise5-sector-waves: fair test, did not pass (earnings, sales growth and report dates)
- 2026-12-30-earn3-company-news-right-clock: fair test, did not pass (earnings, sales growth and report dates)
- 2026-12-30-earn3-sector-waves-right-clock: fair test, did not pass (earnings, sales growth and report dates)
- 2026-12-30-cause2-what-was-left: fair test, did not pass (earnings, sales growth and report dates)
- 2026-12-02-cheap-growth-forward: live record running (earnings, sales growth and report dates)
- 2026-12-07-cheap-accel-forward: live record running (earnings, sales growth and report dates)

<a id="events"></a>

## Stock events

- How it is priced. A jump at the open after the news, then ordinary trading.
- Who trades it. Event funds, price makers and people who follow the news.
- When. Any day. Most company news comes before the open or after the close.
- What it costs. Those of the shares, and wider in the first minutes after news.
- What a visitor can hold. The share. Being paid for the risk that a takeover fails needs the buyer's share sold short as well.
- Data we hold. Splits, dividends, share sales, insider buying and deals from regulator notices since about 2019; House members' trades since 2022.
- Data we lack. Announcement hours that are right. Takeovers with their terms. Prices of companies that were bought.
- Unused days. None for the seven kinds of news rise4 read. Congress trades: every stored day is used.
- What comes next. Live records for insiders and Congress. The rest waits for the filing clock.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Buy after a stock split | [Ikenberry and others, 1996](https://doi.org/10.2307/2331396) | Fair test, did not pass | 2026-12-21-learn8-edge-scan<br>2026-12-30-rise4-after-company-news |  |
| Buy a spin-off | [Cusatis and others, 1993](https://doi.org/10.1016/0304-405x(93)90009-z) | Tested, but not a fair test, or too weak to tell | 2026-12-22-ratings5-edge-family |  |
| Buy after a first dividend | [Michaely and others, 1994](https://doi.org/10.3386/w4778) | Fair test, did not pass | 2026-12-08-sig-24-dividend-initiations<br>2026-12-22-ratings6-dividend-family<br>2026-12-30-rise4-after-company-news |  |
| Buy when the company buys back its shares | [Ikenberry and others, 1994](https://doi.org/10.3386/w4965) | Fair test, did not pass | 2026-12-30-rise4-after-company-news | Announced buybacks are stored in part |
| Avoid companies that have just sold shares | [Loughran and Ritter, 1995](https://econpapers.repec.org/RePEc:bla:jfinan:v:50:y:1995:i:1:p:23-51) | Fair test, did not pass | 2026-12-21-learn8-edge-scan<br>2026-12-30-rise4-after-company-news |  |
| Own the target of an agreed takeover | [Mitchell and Pulvino, 2001](https://doi.org/10.2139/ssrn.268144) | Not tested | - | The terms of each deal, and prices of companies that were bought, are not stored |
| Buy what insiders buy | [Cohen and others, 2010](https://doi.org/10.3386/w16454) | Fair test, did not pass | 2026-12-08-sig-11-opportunistic-insider-buys<br>2026-12-22-ratings5-insider-cluster-forward<br>2026-12-30-rise4-after-company-news |  |
| Buy what members of Congress buy | [Ziobrowski and others, 2011](https://doi.org/10.2202/1469-3569.1308) | Fair test, did not pass | 2026-12-07-congress-trades-history<br>2026-12-07-congress-trades-forward<br>2026-12-07-congress-clusters-history<br>2026-12-12-congress-lean-history<br>2026-12-12-congress-lean-forward<br>2026-12-07-congress-self-directed-history<br>2026-12-07-congress-fast-filers-history |  |
| Follow good news and avoid bad | [Tetlock, 2007](https://doi.org/10.1111/j.1540-6261.2007.01232.x) | Live record running | 2026-12-07-headline-tone-v2-forward<br>2026-12-14-media5-lean-next-move<br>2026-12-14-sentiment4-event-study<br>2026-12-07-news-press-events-forward |  |
| Buy what suddenly draws attention | [Barber and Odean, 2007](https://doi.org/10.1093/rfs/hhm079) | Live record running | 2026-12-07-attention-accel-forward |  |
| Follow customers and suppliers | [Cohen and Frazzini, 2016](https://doi.org/10.2139/ssrn.2758776) | Fair test, did not pass | 2026-12-01-short-horizon-signals |  |
| Buy ahead of a drug decision | - | Live record running | 2026-12-20-media7-pdufa-runup-forward | Eight or fewer dated decisions a month |

Other tests placed in this market (22):

- 2026-12-14-commodity-producer-next-day: written down, never run (one market moves first, another follows)
- 2026-12-30-rise5-sector-waves: fair test, did not pass (one market moves first, another follows)
- 2026-12-30-earn3-sector-waves-right-clock: fair test, did not pass (one market moves first, another follows)
- 2026-12-14-filings-b1-event-flags: written down, never run (splits, share sales, spin-offs, dividends and deals)
- 2026-12-14-filings-d1-forward: live record running (splits, share sales, spin-offs, dividends and deals)
- 2026-12-20-learn3-event-family: fair test, did not pass (splits, share sales, spin-offs, dividends and deals; insiders and members of congress)
- 2026-12-30-earn3-company-news-right-clock: fair test, did not pass (splits, share sales, spin-offs, dividends and deals; insiders and members of congress)
- 2026-12-30-earn-filings-readings-forward-right-clock: live record running (splits, share sales, spin-offs, dividends and deals)
- 2026-12-30-cause6-drug-and-device-news: fair test, did not pass (splits, share sales, spin-offs, dividends and deals)
- 2026-12-30-cause2-what-was-left: fair test, did not pass (splits, share sales, spin-offs, dividends and deals)
- 2026-12-14-smalldeals-forward: live record running (splits, share sales, spin-offs, dividends and deals)
- 2026-12-07-congress-sells-history: fair test, did not pass (insiders and members of congress)
- 2026-12-07-congress-member-persistence-history: tested, but not a fair test, or too weak to tell (insiders and members of congress)
- 2026-12-12-sentiment3-media-score-forward: live record running (news, mood and attention)
- 2026-12-12-sentiment3-expert-blend-forward: live record running (news, mood and attention)
- 2026-12-13-sentiment3-disagreement-forward: live record running (news, mood and attention)
- 2026-12-13-sentiment3-analyst-trend-forward: live record running (news, mood and attention)
- 2026-12-13-sentiment3-priced-in-forward: live record running (news, mood and attention)
- 2026-12-14-sentiment4-asset-ic: live record running (news, mood and attention)
- 2026-12-14-media6-entity-features-forward: live record running (news, mood and attention)
- 2026-12-22-sentiment7-live-record: live record running (news, mood and attention)
- 2026-12-12-shortage-producers-forward: live record running (supply, demand and use)

<a id="foreign"></a>

## Foreign markets

- How it is priced. Each on its own exchange in its own currency and hours; in New York as country funds and depositary receipts.
- Who trades it. Local savers and funds, and world funds that move between countries.
- When. Local hours. The New York fund trades while its market is asleep, so its price guesses.
- What it costs. The bench takes 0.5% for a round trip in the New York fund. Buying at home costs more and may carry a tax.
- What a visitor can hold. A country fund or a receipt in New York.
- Data we hold. Country funds from about 1996 to 2006 on, 23 country indexes at month ends, and yearly returns of 15 countries for 1872 to 1974.
- Data we lack. Single foreign companies, with failures. Taxes held back on dividends. Foreign industries.
- Unused days. Few: the country indexes and the country funds have been used for trend, value and strength.
- What comes next. A source of monthly factor returns by region that is free to use would give a fair test at once. Without it, drop the round.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own the strongest countries | [Asness and others, 1997](https://doi.org/10.3905/jpm.1997.409606) | Fair test, did not pass | 2026-12-08-sig-25-country-etf-value-momentum |  |
| Own the cheapest countries | [Asness and others, 1997](https://doi.org/10.3905/jpm.1997.409606) | Fair test, did not pass | 2026-12-08-sig-25-country-etf-value-momentum |  |
| Follow the trend in each country | [Zhu and Zhou, 2009](https://econpapers.repec.org/RePEc:eee:jfinec:v:92:y:2009:i:3:p:519-544) | Tested, but not a fair test, or too weak to tell | 2026-12-01-century-trend-yearly<br>2026-12-01-ten-month-fresh-markets |  |
| Factors in other regions | [Fama and French, 2010](https://doi.org/10.2139/ssrn.1720139) | Not tested | - | Monthly returns by region are published free by a university; not stored here |
| Buy the country fund when its home market is asleep | [Boudoukh and others, 2002](https://doi.org/10.2469/faj.v58.n4.2454) | Not tested | - | The fund's own value at the home close is not stored |
| Own countries whose currency pays more | [Lustig and others, 2008](https://doi.org/10.3386/w14082) | Not tested | - | Policy rates by month are stored for many countries; never joined to country funds |
| Buy abroad for a smaller home bias | [French and Poterba, 1991](https://doi.org/10.3386/w3609) | Not tested | 2026-12-02-portfolio-comovement | Asks how much risk is shared, not whether it pays more |

<a id="funds"></a>

## Funds

- How it is priced. Like a share all day, held near the worth of what it owns by dealers who may swap one for the other.
- Who trades it. Savers, advisers, and traders who want a whole market in one order.
- When. Weekdays, 9:30 to 16:00 New York time.
- What it costs. The bench takes 0.5% for a round trip; a yearly fee is inside the price.
- What a visitor can hold. The fund.
- Data we hold. Daily prices with dividends for the site's nine broad funds and for sector, country, bond, commodity and currency funds, most from 2006.
- Data we lack. What each fund was worth against its price. Money going in and out of each fund. Funds that closed.
- Unused days. None for trend, dips and exits. About twenty years of a market that fell hard twice is few cases.
- What comes next. Nothing to repeat. Drop as a round of its own; its open parts move to the bond, metals and between-markets rounds.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own the fund while it is above its ten-month average | [Zhu and Zhou, 2009](https://econpapers.repec.org/RePEc:eee:jfinec:v:92:y:2009:i:3:p:519-544) | Fair test, did not pass | 2026-12-01-derisking-matched-risk<br>2026-12-01-walkforward-family<br>2026-12-01-ten-month-fresh-markets<br>2026-12-01-trend-age |  |
| Own the strongest sectors | [Moskowitz and Grinblatt, 1999](https://doi.org/10.1111/0022-1082.00146) | Tested, but not a fair test, or too weak to tell | 2026-12-08-sig-02-industry-momentum |  |
| Own what rose most, and only if it beats cash | [Antonacci, 2012](https://doi.org/10.2139/ssrn.2042750) | Fair test, did not pass | 2026-12-01-walkforward-family |  |
| Buy the dip in an uptrend | [Han and others, 2016](https://doi.org/10.1016/j.jfineco.2016.01.029) | Fair test, did not pass | 2026-11-30-pullback-corrected<br>2026-11-30-pullback-repeat |  |
| Hold less when it swings more | [Moreira and Muir, 2016](https://doi.org/10.3386/w22208) | Fair test, did not pass | 2026-12-08-sig-15-vol-managed-exposure<br>2026-12-01-volshare-episodes |  |
| Spread risk evenly over kinds of assets | [Asness and others, 2012](https://doi.org/10.2469/faj.v68.n1.1) | Not tested | 2026-12-02-portfolio-comovement | Asks how much risk is shared, not whether it pays more |
| Buy at month end or before a holiday | [McConnell and Xu, 2008](https://doi.org/10.2469/faj.v64.n2.11) | Fair test, did not pass | 2026-12-01-turn-of-month<br>2026-12-07-history-seasonality |  |
| Own stocks from November to April | [Bouman and Jacobsen, 2002](https://doi.org/10.1257/000282802762024683) | Passed on past data only, and fragile | 2026-12-07-history-seasonality |  |
| Buy after a great fall | [Nagel, 2011](https://doi.org/10.3386/w17653) | Passed on past data only, and fragile | 2026-12-07-history-extremes<br>2026-12-07-history-signals-forward |  |
| Buy a fund below what it owns | [Petajisto, 2017](https://doi.org/10.2469/faj.v73.n1.7) | Not tested | - | Daily worth of each fund against its price is not stored |
| Spread the buying over months | [Constantinides, 1979](https://doi.org/10.2307/2330513) | Passed on past data only, and fragile | 2026-12-02-entry-all-at-once-or-spread |  |
| Follow the money going into funds | [Frazzini and Lamont, 2005](https://doi.org/10.3386/w11526) | Not tested | - | Money going in and out of funds is not stored |
| Trade the gap between leveraged funds and their index | [Tuzun, 2013](https://econpapers.repec.org/RePEc:fip:fedgfe:2013-48) | Not tested | - | Leveraged funds are not in the store |

Other tests placed in this market (23):

- 2026-12-01-century-trend-yearly: tested, but not a fair test, or too weak to tell (follow the trend (own it while it is above its own past))
- 2026-12-08-sig-25-country-etf-value-momentum: fair test, did not pass (own the strongest of the group; buy the weakest of the past years)
- 2026-12-05-breakout-rules-history: passed on past data only, and fragile (breakout or new high)
- 2026-12-05-breakout-rules-forward: live record running (breakout or new high)
- 2026-12-29-sig21-empty-cells-batch: fair test, did not pass (quiet stretch, then a break upward; buy what just fell; own the calmest (or the wildest) of the group; volume and money flows; the site's own stock buy rule)
- 2026-11-30-fund-entry-exit: tested, but not a fair test, or too weak to tell (buy a dip inside an uptrend; when and how to get in or out)
- 2026-12-21-learn8-edge-scan: tested, but not a fair test, or too weak to tell (certain days or months)
- 2026-12-07-explosive-direction-vote-history: fair test, did not pass (after an extreme move, a gap or an after-hours move)
- 2026-12-07-explosive-direction-logit-history: passed on past data only, and fragile (after an extreme move, a gap or an after-hours move)
- 2026-12-07-explosive-direction-trend-agree-history: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-07-history-lead-lag: fair test, did not pass (one market moves first, another follows)
- 2026-12-07-sentiment-gauges-history: passed on past data only, and fragile (news, mood and attention)
- 2026-12-12-sentiment3-media-score-forward: live record running (news, mood and attention)
- 2026-12-14-sentiment4-asset-ic: live record running (news, mood and attention)
- 2026-12-14-media5-lean-next-move: live record running (news, mood and attention)
- 2026-12-22-sentiment7-live-record: live record running (news, mood and attention)
- 2026-12-07-buying-windows-forward: live record running (a model of many inputs)
- 2026-12-07-buying-windows-tiers-forward: live record running (a model of many inputs)
- 2026-12-08-m4-direction-once-history: fair test, did not pass (a model of many inputs)
- 2026-12-01-cut-winners: fair test, did not pass (when and how to get in or out)
- 2026-12-01-deep-break-exit: tested, but not a fair test, or too weak to tell (when and how to get in or out)
- 2026-12-02-levels-wait-or-now: passed on past data only, and fragile (when and how to get in or out)
- 2026-12-02-entry-open-or-close: fair test, did not pass (when and how to get in or out)

<a id="bonds"></a>

## Bonds and interest rates

- How it is priced. By yield. Treasuries trade between dealers; people see them as funds and as futures.
- Who trades it. Central banks, banks, insurers, pension funds, governments, and traders of futures.
- When. Nearly round the clock on weekdays, most in New York hours. The large moves come with jobs, prices and Fed days.
- What it costs. Very low for Treasuries themselves; the bench takes 0.5% for a bond fund.
- What a visitor can hold. A bond fund, or a Treasury bought from the government.
- Data we hold. Daily Treasury yields by length from 1962, and what a bond of 2, 5, 10 and 20 to 30 years earned, worked out from them and checked against real funds. Bond funds from 2002 to 2006 on, joined futures for ten years, policy rates of many countries by month.
- Data we lack. Prices of single bonds. Futures by contract. How sure each company bond's rating was on past days.
- Unused days. Little. The curve questions of strat2 have used 1972 to 2026, trend rules 1951 to 1999. Forward rates and the measure of company credit have not been asked.
- What comes next. Nothing more on these years. A new question needs data not yet stored: auctions, inflation bonds, forward rates or company credit.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own longer bonds when the curve is steep | [Campbell and Shiller, 1989](https://doi.org/10.3386/w3153) | Tested, but not a fair test, or too weak to tell | 2026-12-30-strat2-bond-batch | Ten-year bond, 1972 to 2026: ahead of cash, not clearly ahead of always holding it |
| Own longer bonds when forward rates are high | [Cochrane and Piazzesi, 2002](https://doi.org/10.3386/w9178) | Not tested | - | Yields by length are public and stored in part |
| Roll down the curve | [Ilmanen, 1996](https://doi.org/10.3905/jfi.1996.408172) | Tested, but not a fair test, or too weak to tell | 2026-12-30-strat2-bond-batch | Four lengths, 1976 to 2026: no better than always holding the length it chose |
| Follow the trend in bonds | [Moskowitz and others, 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250) | Tested, but not a fair test, or too weak to tell | 2026-12-01-ten-month-fresh-markets |  |
| Own short bonds with borrowed money instead of long ones | [Frazzini and Pedersen, 2010](https://doi.org/10.3386/w16601) | Tested, but not a fair test, or too weak to tell | 2026-12-30-strat2-bond-batch | Two-year against ten-year, 1977 to 2026, half a point a year paid on what is borrowed |
| Own company bonds for the extra yield | [Elton and others, 2001](https://doi.org/10.1111/0022-1082.00324) | Not tested | - | Company bond funds are stored; failures of single bonds are not |
| Own the safest company bonds or the riskiest by mood | [Gilchrist and Zakrajšek, 2011](https://doi.org/10.3386/w17021) | Not tested | - | Company bond funds are stored; the measure of mood is public and not stored |
| Own long bonds over the last days of the month | - | Fair test, did not pass | 2026-12-30-strat2-bond-batch | 1962 to June 2002. The study (Hartley and Schwarz 2019) was not opened here. The same days on a long bond fund from 2007 did not pass either (2026-12-21-learn8-edge-scan) |
| Buy bonds before a Fed day | [Moench and Lucca, 2012](https://doi.org/10.2139/ssrn.2024459) | Not tested | 2026-12-02-fomc-week-swing | Only the size of moves was asked |
| Buy inflation bonds when fear of inflation is low | [Fleckenstein and others, 2010](https://doi.org/10.3386/w16358) | Not tested | - | Inflation bond yields are public; not stored as returns |
| Own the strongest bond fund | [Asness and others, 2009](https://doi.org/10.2139/ssrn.1363476) | Fair test, did not pass | 2026-12-29-sig21-empty-cells-batch |  |
| Trade around Treasury auctions | [Lou and others, 2013](https://doi.org/10.1093/rfs/hht034) | Not tested | - | Auction dates and results are public; not stored |

Other tests placed in this market (8):

- 2026-12-05-breakout-rules-history: passed on past data only, and fragile (breakout or new high)
- 2026-12-05-breakout-rules-forward: live record running (breakout or new high)
- 2026-11-30-fund-entry-exit: tested, but not a fair test, or too weak to tell (buy a dip inside an uptrend; when and how to get in or out)
- 2026-12-21-learn8-edge-scan: tested, but not a fair test, or too weak to tell (certain days or months)
- 2026-12-07-explosive-direction-vote-history: fair test, did not pass (after an extreme move, a gap or an after-hours move)
- 2026-12-07-explosive-direction-logit-history: passed on past data only, and fragile (after an extreme move, a gap or an after-hours move)
- 2026-12-07-explosive-direction-trend-agree-history: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-02-levels-wait-or-now: passed on past data only, and fragile (when and how to get in or out)

<a id="energy"></a>

## Energy

- How it is priced. As futures for delivery in a named month, so there is a price for each month. The nearest is what the news quotes.
- Who trades it. Producers and refiners who fix a price ahead, traders, funds, and index followers who move from month to month.
- When. Nearly 23 hours a day on weekdays. Stock figures come out on Wednesdays and Thursdays.
- What it costs. The bench takes 0.1% for one contract and the same again for each change of contract. A fund also pays the step between months.
- What a visitor can hold. A fund that holds futures, or shares of producers. The barrel itself is not held.
- Data we hold. Joined charts of oil, Brent, heating oil, gasoline and natural gas from about 2000; weekly positions of producers and funds since 2006; weekly stock figures.
- Data we lack. Prices by contract. A joined chart jumps where one month hands over to the next, so most holds longer than about three weeks cannot be priced.
- Unused days. Many, but not on the joined charts: as far as we know there is a public daily record of the first few contracts of oil, gas and fuels over decades. We have not opened it, and it is not stored.
- What comes next. First of the commodity rounds: store that public record, then ask the curve and trend questions once.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own the months where later delivery is cheaper | [Gorton and Rouwenhorst, 2004](https://doi.org/10.3386/w10595) | Written down, never run | 2026-12-08-sig-18-commodity-basis | Prices of the second month are not stored |
| Follow the trend for a year | [Moskowitz and others, 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250) | Tested, but not a fair test, or too weak to tell | 2026-12-20-learn3-asset-trend<br>2026-12-01-ten-month-fresh-markets |  |
| Own the strongest commodities | [Miffre and Rallis, 2005](https://doi.org/10.2139/ssrn.702281) | Fair test, did not pass | 2026-12-29-sig21-empty-cells-batch | Tried on funds only |
| Follow what producers sell ahead | [Roon and others, 2000](https://doi.org/10.1111/0022-1082.00253) | Fair test, did not pass | 2026-12-08-sig-19-cot-hedging-pressure |  |
| Buy when stocks are low | [Gorton and others, 2012](https://doi.org/10.1093/rof/rfs019) | Fair test, did not pass | 2026-12-12-shortage-tightness-history<br>2026-12-12-shortage-tightness-forward |  |
| Buy in the season when demand comes | [Keloharju and others, 2014](https://econpapers.repec.org/RePEc:nbr:nberwo:20815) | Not tested | - | The seasons are in the joined charts only, with their jumps |
| Trade the price between crude and its products | - | Not tested | - | Prices by contract are not stored. No study opened |
| Trade ahead of the index funds' monthly move | - | Not tested | - | Prices of the first two months are not stored. No study opened |
| Trade the weekly stock figure | - | Live record running | 2026-12-07-commodity-shock-headlines-forward | What was expected each week is not stored. No study opened |
| Buy oil shares when oil rises | [Driesprong and others, 2008](https://econpapers.repec.org/RePEc:eee:jfinec:v:89:y:2008:i:2:p:307-327) | Not tested | - | A live record follows the producers of short commodities (2026-12-12-shortage-producers-forward); the oil question itself was not asked |
| Buy after an unusual move | [Moskowitz and others, 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250) | Fair test, did not pass | 2026-12-07-explosive-direction-vote-history<br>2026-12-07-explosive-direction-logit-history<br>2026-12-07-explosive-direction-commodity-forward<br>2026-12-13-m5-commodity-hp-history |  |

Other tests placed in this market (13):

- 2026-12-05-breakout-rules-history: passed on past data only, and fragile (breakout or new high)
- 2026-12-05-breakout-rules-forward: live record running (breakout or new high)
- 2026-11-30-fund-entry-exit: tested, but not a fair test, or too weak to tell (buy a dip inside an uptrend; when and how to get in or out)
- 2026-12-07-explosive-direction-trend-agree-history: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-14-m6-commodity-direction-roll-clean-forward: live record running (after an extreme move, a gap or an after-hours move)
- 2026-12-12-sentiment3-media-score-forward: live record running (news, mood and attention)
- 2026-12-14-media5-lean-next-move: live record running (news, mood and attention)
- 2026-12-22-sentiment7-live-record: live record running (news, mood and attention)
- 2026-12-07-sources-owid-commodities: tested, but not a fair test, or too weak to tell (supply, demand and use)
- 2026-12-07-buying-windows-forward: live record running (a model of many inputs)
- 2026-12-07-buying-windows-tiers-forward: live record running (a model of many inputs)
- 2026-12-30-sig22-pages-buy-commodities-history: tested, but not a fair test, or too weak to tell (the site's own stock buy rule)
- 2026-12-02-levels-wait-or-now: passed on past data only, and fragile (when and how to get in or out)

<a id="metals"></a>

## Metals and farm goods

- How it is priced. As futures by month of delivery. Gold and silver also trade as metal between dealers.
- Who trades it. Mines, jewellers, farmers, mills, central banks for gold, funds, and people through funds that hold the metal.
- When. Metals nearly 23 hours a day on weekdays. Grain, coffee and cattle keep shorter hours; crop reports come monthly.
- What it costs. The bench takes 0.1% for a contract and the same for each change. Metal funds cost what a share costs.
- What a visitor can hold. Gold, silver and platinum funds hold the metal. Farm funds hold futures and pay the step between months.
- Data we hold. Joined charts of 19 metals, grains, softs and livestock from about 2000; weekly positions since 2006; funds that hold gold, silver and platinum.
- Data we lack. Prices by contract for farm goods. What each crop report was expected to say.
- Unused days. Gold and silver by day for decades are public and have been used only through funds.
- What comes next. Metals can be tested through funds that hold them. Farm goods wait for prices by contract.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own gold as a shelter in a crash | [Baur and Lucey, 2010](https://econpapers.repec.org/RePEc:bla:finrev:v:45:y:2010:i:2:p:217-229) | Not tested | - | Trend and calendar rules on gold funds only |
| Own gold when real interest is low | [Erb and Harvey, 2013](https://econpapers.repec.org/RePEc:nbr:nberwo:18706) | Not tested | - | Inflation bond yields are public; not joined to gold here |
| Trade gold against silver | - | Not tested | - | Both are stored; never asked. No study opened |
| Follow the trend for a year | [Moskowitz and others, 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250) | Tested, but not a fair test, or too weak to tell | 2026-12-20-learn3-asset-trend<br>2026-12-01-ten-month-fresh-markets |  |
| Follow what producers sell ahead | [Roon and others, 2000](https://doi.org/10.1111/0022-1082.00253) | Fair test, did not pass | 2026-12-08-sig-19-cot-hedging-pressure |  |
| Buy what is short in store | [Gorton and others, 2012](https://doi.org/10.1093/rof/rfs019) | Fair test, did not pass | 2026-12-12-shortage-tightness-history<br>2026-12-12-shortage-tightness-forward |  |
| Own the months where later delivery is cheaper | [Gorton and Rouwenhorst, 2004](https://doi.org/10.3386/w10595) | Written down, never run | 2026-12-08-sig-18-commodity-basis | Prices of the second month are not stored |
| Buy grain before harvest, sell after | [Keloharju and others, 2014](https://econpapers.repec.org/RePEc:nbr:nberwo:20815) | Not tested | - | Prices by contract are not stored |
| Trade the crop report | - | Not tested | - | What was expected before each report is not stored. No study opened |
| Buy what has fallen most over years | [Asness and others, 2009](https://doi.org/10.2139/ssrn.1363476) | Not tested | - | Tried on funds only |
| Buy after an unusual move | [Moskowitz and others, 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250) | Fair test, did not pass | 2026-12-07-explosive-direction-vote-history<br>2026-12-07-explosive-direction-logit-history<br>2026-12-07-explosive-direction-commodity-forward<br>2026-12-13-m5-commodity-hp-history |  |

Other tests placed in this market (15):

- 2026-12-29-sig21-empty-cells-batch: fair test, did not pass (own the strongest of the group; quiet stretch, then a break upward; buy what just fell; own less when it swings more; the site's own stock buy rule)
- 2026-12-05-breakout-rules-history: passed on past data only, and fragile (breakout or new high)
- 2026-12-05-breakout-rules-forward: live record running (breakout or new high)
- 2026-11-30-fund-entry-exit: tested, but not a fair test, or too weak to tell (buy a dip inside an uptrend; when and how to get in or out)
- 2026-12-07-explosive-direction-trend-agree-history: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-14-m6-commodity-direction-roll-clean-forward: live record running (after an extreme move, a gap or an after-hours move)
- 2026-12-07-commodity-shock-headlines-forward: live record running (news, mood and attention)
- 2026-12-12-sentiment3-media-score-forward: live record running (news, mood and attention)
- 2026-12-14-media5-lean-next-move: live record running (news, mood and attention)
- 2026-12-22-sentiment7-live-record: live record running (news, mood and attention)
- 2026-12-07-sources-owid-commodities: tested, but not a fair test, or too weak to tell (supply, demand and use)
- 2026-12-07-buying-windows-forward: live record running (a model of many inputs)
- 2026-12-07-buying-windows-tiers-forward: live record running (a model of many inputs)
- 2026-12-30-sig22-pages-buy-commodities-history: tested, but not a fair test, or too weak to tell (the site's own stock buy rule)
- 2026-12-02-levels-wait-or-now: passed on past data only, and fragile (when and how to get in or out)

<a id="fx"></a>

## Currencies

- How it is priced. One against another, between banks, at a price that hardly differs between dealers.
- Who trades it. Banks, companies that pay abroad, funds, central banks, and people through brokers.
- When. From Sunday evening to Friday evening New York time, busiest when London and New York are both open.
- What it costs. The bench takes 0.05% for a round trip. Holding overnight pays or costs the difference between the two interest rates.
- What a visitor can hold. A currency fund, or a pair at a broker, most often with borrowed money.
- Data we hold. Daily closes of seven dollar pairs since 2006, from which sixteen more are worked out (since about 2010 most of these closes are really the price at the start of their day); policy rates by month; weekly futures positions of large traders.
- Data we lack. What a broker really pays or takes overnight. Currencies of poorer countries, where the interest gap is largest.
- Unused days. The sixteen worked-out pairs and the positions have been used once or not at all, but all rest on the same seven pairs and twenty years.
- What comes next. First a price record whose clock is known and an interest line that follows a real fund by year. strat3 tried to build that line on 2026-12-30: two of its bars were missed, so it asked no strategy (research/strat3/audit.md).

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own the currencies that pay more | [Lustig and others, 2008](https://doi.org/10.3386/w14082) | Tested, but not a fair test, or too weak to tell | 2026-12-08-sig-17-fx-carry |  |
| Own the strongest currencies | [Menkhoff and others, 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:106:y:2012:i:3:p:660-684) | Fair test, did not pass | 2026-12-29-sig21-empty-cells-batch | Tried on funds only |
| Follow the trend for a year | [Moskowitz and others, 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250) | Tested, but not a fair test, or too weak to tell | 2026-12-20-learn3-asset-trend |  |
| Buy currencies that are cheap by prices in the shops | [Menkhoff and others, 2017](https://econpapers.repec.org/RePEc:oup:rfinst:v:30:y:2017:i:2:p:416-441.) | Tested, but not a fair test, or too weak to tell | 2026-12-07-sources-worldbank-fx |  |
| Own carry only when markets are calm | [Brunnermeier and others, 2008](https://econpapers.repec.org/RePEc:nbr:nberwo:14473) | Not tested | - | Never asked. The line with interest in it missed its bars in strat3, so the question waits |
| Follow large traders' positions | [Klitgaard and Weir, 2004](https://econpapers.repec.org/RePEc:fip:fednep:y:2004:i:may:p:17-28:n:v.10no.1) | Not tested | - | Never asked. Positions since 2006 can be read, with the late weeks of three shutdowns now dated; the line with interest missed its bars in strat3 |
| Buy the dollar when its average interest is higher | [Lustig and others, 2014](https://econpapers.repec.org/RePEc:eee:jfinec:v:111:y:2014:i:3:p:527-553) | Not tested | - | Never asked. The line with interest in it missed its bars in strat3, so the question waits |
| Trade the hours when London and New York meet | [Breedon and Ranaldo, 2013](https://econpapers.repec.org/RePEc:mcb:jmoncb:v:45:y:2013:i:5:p:953-965) | Not tested | - | Prices inside the day are not stored |
| Trade the end-of-month fix | [Melvin and Prins, 2015](https://econpapers.repec.org/RePEc:eee:finmar:v:22:y:2015:i:c:p:50-72) | Not tested | - | Prices around the fix are not stored |
| Follow chart rules | [Menkhoff and Taylor, 2007](https://econpapers.repec.org/RePEc:aea:jeclit:v:45:y:2007:i:4:p:936-972) | Fair test, did not pass | 2026-12-07-explosive-direction-vote-history<br>2026-12-07-explosive-direction-logit-history |  |
| Follow news and growth gaps | [Molodtsova and Papell, 2009](https://econpapers.repec.org/RePEc:eee:inecon:v:77:y:2009:i:2:p:167-180) | Live record running | 2026-12-14-media5-lean-next-move<br>2026-12-22-sentiment7-live-record |  |

Other tests placed in this market (6):

- 2026-12-05-breakout-rules-history: passed on past data only, and fragile (breakout or new high)
- 2026-12-05-breakout-rules-forward: live record running (breakout or new high)
- 2026-12-07-explosive-direction-trend-agree-history: tested, but not a fair test, or too weak to tell (after an extreme move, a gap or an after-hours move)
- 2026-12-12-sentiment3-media-score-forward: live record running (news, mood and attention)
- 2026-12-30-sig22-pages-buy-currencies-history: fair test, did not pass (the site's own stock buy rule)
- 2026-12-02-levels-wait-or-now: passed on past data only, and fragile (when and how to get in or out)

<a id="coins"></a>

## Large coins

- How it is priced. Round the clock on many venues at once, with futures that never end and pay a fee between buyers and sellers every few hours.
- Who trades it. People, funds, price makers and, since 2024, buyers of US coin funds.
- When. All days, all hours. The daily close used here is midnight UTC.
- What it costs. The bench takes 1% for a round trip on a large coin.
- What a visitor can hold. The coin at an exchange or in a wallet, or a US fund for bitcoin and ether.
- Data we hold. 28 large coins by day since 2016 or since they began; two coins' funding since 2019; coin futures positions by week.
- Data we lack. Coins that died. Funding for more than two coins. What each venue really took.
- Unused days. Few. Coins move together, so ten years are few cases, and most of them have been used.
- What comes next. A list of coins as they stood on past days comes first. Until then a rule can be turned down on history and never shown to work.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Follow the trend | [Liu and Tsyvinski, 2018](https://econpapers.repec.org/RePEc:nbr:nberwo:24877) | Tested, but not a fair test, or too weak to tell | 2026-12-20-learn3-asset-trend |  |
| Own the strongest coins | [Liu and others, 2019](https://econpapers.repec.org/RePEc:nbr:nberwo:25882) | Tested, but not a fair test, or too weak to tell | 2026-12-08-sig-03-coin-xs-momentum |  |
| Own the coins that pay for being held | [Schmeling and others, 2023](https://www.bis.org/publ/work1087.htm) | Tested, but not a fair test, or too weak to tell | 2026-12-08-sig-04-crypto-carry-crash | Two coins' funding only |
| Buy the coin and sell its future | [Schmeling and others, 2023](https://www.bis.org/publ/work1087.htm) | Not tested | - | Prices of the coin and its future at the same minute are not stored |
| Follow how much a coin is used | [Liu and Tsyvinski, 2018](https://econpapers.repec.org/RePEc:nbr:nberwo:24877) | Passed on past data only, and fragile | 2026-12-19-sources2-onchain-history<br>2026-12-07-crypto-dev-history<br>2026-12-07-crypto-dev-forward |  |
| Follow attention | [Liu and Tsyvinski, 2018](https://econpapers.repec.org/RePEc:nbr:nberwo:24877) | Passed on past data only, and fragile | 2026-12-14-media5-lean-next-move<br>2026-12-07-sentiment-gauges-history<br>2026-12-22-sentiment7-live-record |  |
| Follow money into the coin funds | - | Tested, but not a fair test, or too weak to tell | 2026-12-22-sentiment5-btc-fund-flows-history | No study opened |
| Buy after forced selling | - | Tested, but not a fair test, or too weak to tell | 2026-12-06-explosive-h8-crypto-flush-history<br>2026-12-06-explosive-h8-crypto-flush-forward | No study opened |
| Trade the weekend | [Caporale and Plastun, 2017](https://econpapers.repec.org/RePEc:ces:ceswps:_6716) | Tested, but not a fair test, or too weak to tell | 2026-12-07-history-crypto-weekend |  |
| Own less when it swings more | [Moreira and Muir, 2016](https://doi.org/10.3386/w22208) | Tested, but not a fair test, or too weak to tell | 2026-12-30-sig22-coin-cells-batch |  |
| Buy a price gap between venues | [Makarov and Schoar, 2020](https://econpapers.repec.org/RePEc:eee:jfinec:v:135:y:2020:i:2:p:293-319) | Not tested | - | Prices of several venues at the same second are not stored |
| Buy after an unusual move | [Liu and Tsyvinski, 2018](https://econpapers.repec.org/RePEc:nbr:nberwo:24877) | Fair test, did not pass | 2026-12-07-explosive-direction-vote-history<br>2026-12-07-explosive-direction-logit-history<br>2026-12-07-explosive-direction-trend-agree-history |  |

Other tests placed in this market (10):

- 2026-12-05-breakout-rules-history: passed on past data only, and fragile (breakout or new high)
- 2026-12-05-breakout-rules-forward: live record running (breakout or new high)
- 2026-12-12-sentiment3-media-score-forward: live record running (news, mood and attention)
- 2026-12-07-crypto-orderflow-forward: live record running (volume and money flows)
- 2026-12-07-crypto-drivers-history: passed on past data only, and fragile (a model of many inputs)
- 2026-12-07-crypto-drivers-forward: live record running (a model of many inputs)
- 2026-12-07-buying-windows-forward: live record running (a model of many inputs)
- 2026-12-07-buying-windows-tiers-forward: live record running (a model of many inputs)
- 2026-12-30-sig22-pages-buy-coins-history: tested, but not a fair test, or too weak to tell (the site's own stock buy rule)
- 2026-12-02-levels-wait-or-now: passed on past data only, and fragile (when and how to get in or out)

<a id="smallcoins"></a>

## Small coins and stablecoins

- How it is priced. On fewer venues and in pools run by code, where a large order moves the price itself.
- Who trades it. People, early holders and automated traders. Many coins have a few very large holders.
- When. All days, all hours.
- What it costs. The bench takes 2% for a round trip. A small pool can cost far more.
- What a visitor can hold. The coin itself, often only at one exchange or in a wallet.
- Data we hold. 62 coins of one US venue by day, some from their first day there, large ones among them. All are coins still listed.
- Data we lack. Every coin that was taken off. Pool prices. Unlock dates. Real cost by size.
- Unused days. Many days, none of them fair: most small coins die, and the store holds only those that lived.
- What comes next. Live records only. A frozen list of every coin on the venue, written down now, becomes a fair test in a year.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Own the smallest coins | [Liu and others, 2019](https://econpapers.repec.org/RePEc:nbr:nberwo:25882) | Not tested | - | What each coin was worth in all on past days is not stored |
| Buy a new listing | - | Not tested | - | The first days on the venue are stored for coins still listed only. No study opened |
| Sell before locked coins are set free | - | Not tested | - | Dates on which locked coins are set free are not stored. No study opened |
| Follow a crowd that pushes one coin | [Xu and Livshits, 2018](https://arxiv.org/abs/1811.10109) | Not tested | - | Messages and minute prices are not stored; the site takes no part in this |
| Buy a stablecoin below one dollar | [Lyons and Viswanath-Natraj, 2020](https://econpapers.repec.org/RePEc:nbr:nberwo:27136) | Not tested | - | Stablecoin prices are not stored by the minute; the gain is cents and the loss is all of it |
| Earn interest by lending a stablecoin | [Gudgeon and others, 2020](https://arxiv.org/abs/2006.13922) | Not tested | - | Lending rates are not stored; the risk is the lender failing |
| Buy last week's losers | [Liu and others, 2019](https://econpapers.repec.org/RePEc:nbr:nberwo:25882) | Tested, but not a fair test, or too weak to tell | 2026-12-30-sig22-coin-cells-batch |  |

Other tests placed in this market (1):

- 2026-12-08-sig-03-coin-xs-momentum: tested, but not a fair test, or too weak to tell (own the strongest of the group)

<a id="options"></a>

## Options and how much things move

- How it is priced. By how far the price may move before a date. Many strikes and dates for each stock, each with its own buyer's and seller's price.
- Who trades it. People, price makers who guard themselves in the share, and funds that sell or buy protection.
- When. Weekdays, 9:30 to 16:00 New York time. Many trades are in options that end the same week.
- What it costs. The gap between buyer and seller is often several points of the option's price; no bench here prices options yet.
- What a visitor can hold. The option. A sold option can lose many times what it brought in.
- Data we hold. Implied moves and chosen option readings of a few hundred stocks since December 2026; a century of daily market moves; fear indexes.
- Data we lack. Past option prices with buyer's and seller's side. Without them no option strategy can be tested on history.
- Unused days. Forward days only: each new session is unused.
- What comes next. The live record is the only honest way on. A round here would only repeat; add readings to the record instead.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Sell options because they cost more than the moves that follow | [Carr and Wu, 2009](https://econpapers.repec.org/RePEc:oup:rfinst:v:22:y:2009:i:3:p:1311-1341) | Not tested | 2026-12-02-options-implied-swing | Past option prices are not stored |
| Sell covered calls | - | Not tested | - | Past option prices are not stored; a public index of the idea is not in the store. No study opened |
| Buy a straddle before results | [Gao and others, 2018](https://econpapers.repec.org/RePEc:cup:jfinqa:v:53:y:2018:i:06:p:2587-2617_00) | Written down, never run | 2026-12-08-sig-07-earnings-realized-vs-implied<br>2026-12-08-catalyst-size-vs-implied-forward | Past option prices are not stored |
| Follow unusual calls | [Pan and Poteshman, 2006](https://econpapers.repec.org/RePEc:oup:rfinst:v:19:y:2006:i:3:p:871-908) | Live record running | 2026-12-02-options-unusual-forward<br>2026-12-07-options-unusual-strikes-forward<br>2026-12-07-big-calls-forward<br>2026-12-07-unusual-clusters-forward |  |
| Follow the slope of the option prices | [Xing and others, 2010](https://econpapers.repec.org/RePEc:cup:jfinqa:v:45:y:2010:i:03:p:641-662_00) | Fair test, did not pass | 2026-12-07-options-skew-forward<br>2026-12-08-sig-06-iv-spread<br>2026-12-01-short-horizon-signals |  |
| Buy when implied moves are at a low | - | Live record running | 2026-12-07-options-ivrank-forward | Practised by brokers' screens; no study opened |
| Follow what dealers must buy or sell | [Baltussen and others, 2021](https://econpapers.repec.org/RePEc:eee:jfinec:v:142:y:2021:i:1:p:377-403) | Live record running | 2026-12-07-options-gex-range-forward<br>2026-12-06-explosive-h4-dealer-delta-forward |  |
| Buy protection against a crash | - | Not tested | - | Past option prices are not stored. No study opened |
| Trade the fear index's own curve | - | Not tested | - | Futures on the fear index are not stored. No study opened |
| Lean calls or puts | [Pan and Poteshman, 2006](https://econpapers.repec.org/RePEc:oup:rfinst:v:19:y:2006:i:3:p:871-908) | Passed on past data only, and fragile | 2026-12-05-options-lean-history |  |
| Guess how much a thing moves | [Corsi, 2009](https://econpapers.repec.org/RePEc:oup:jfinec:v:7:y:2009:i:2:p:174-196) | Held up, about how much it moves and not about profit | 2026-12-02-swing-size-forecast<br>2026-12-13-m5-vol-panel-history<br>2026-12-08-m4-vol-forecast-history | Asks how much, not which way |

Other tests placed in this market (1):

- 2026-12-06-sentiment-agreement-forward: live record running (what options traders are doing)

<a id="between"></a>

## Between markets

- How it is priced. Each in its own market; the idea is that one hears the news first.
- Who trades it. Funds that hold everything, and traders who watch one screen for another.
- When. Where hours differ, one market moves while the other sleeps.
- What it costs. Those of the thing bought.
- What a visitor can hold. Funds for each kind of asset.
- Data we hold. Daily prices of all kinds of assets on one calendar since about 2006, and the century's yearly returns.
- Data we lack. Prices of different markets at the same minute in past years.
- Unused days. Few for the pairs asked. Weekly and monthly tilts over several kinds of assets were asked on funds only.
- What comes next. One small batch at most, after the bond and currency rounds have built their return lines.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Watch copper, oil, credit and the curve for stocks | [Driesprong and others, 2008](https://econpapers.repec.org/RePEc:eee:jfinec:v:89:y:2008:i:2:p:307-327) | Fair test, did not pass | 2026-12-07-history-lead-lag |  |
| Own the strongest of all kinds of assets | [Asness and others, 2009](https://doi.org/10.2139/ssrn.1363476) | Fair test, did not pass | 2026-12-08-sig-02-industry-momentum<br>2026-12-29-sig21-empty-cells-batch |  |
| Value and strength everywhere | [Asness and others, 2009](https://doi.org/10.2139/ssrn.1363476) | Fair test, did not pass | 2026-12-08-sig-25-country-etf-value-momentum<br>2026-12-29-sig21-empty-cells-batch |  |
| Carry everywhere | [Koijen and others, 2013](https://econpapers.repec.org/RePEc:nbr:nberwo:19325) | Not tested | - | Bond yields and policy rates are stored; second-month futures are not |
| Hold less stock when the curve turns over | [Estrella and Mishkin, 1996](https://econpapers.repec.org/RePEc:fip:fednci:y:1996:i:jun:n:v.2no.7) | Fair test, did not pass | 2026-12-07-history-lead-lag |  |
| Stocks after a currency move | [Driesprong and others, 2008](https://econpapers.repec.org/RePEc:eee:jfinec:v:89:y:2008:i:2:p:307-327) | Fair test, did not pass | 2026-12-07-history-lead-lag |  |
| Own bonds when stocks fall | [Campbell and others, 2009](https://econpapers.repec.org/RePEc:nbr:nberwo:14701) | Held up, about how much it moves and not about profit | 2026-12-02-portfolio-comovement<br>2026-12-02-xasset-comovement-discover-confirm | Asks how they move together, not whether it pays |
| Hedge with gold | [Baur and Lucey, 2010](https://econpapers.repec.org/RePEc:bla:finrev:v:45:y:2010:i:2:p:217-229) | Held up, about how much it moves and not about profit | 2026-12-02-xasset-comovement-discover-confirm | Asks how they move together, not whether it pays |

<a id="kalshi"></a>

## Kalshi and Polymarket: economy and market prices

- How it is priced. A share that pays one dollar if the answer is yes. The price is near the chance.
- Who trades it. People, and a few firms that quote both sides.
- When. All days. Economic questions settle on a release; coin questions as often as every 15 minutes.
- What it costs. Kalshi's taker fee is largest at 50 cents and small near 1 or 99; the bench takes it, and the gap between the two sides.
- What a visitor can hold. The Yes or the No, to the end or sold before.
- Data we hold. Settled questions with a daily price since 2021 on one venue, and minute prices the site has written down since December 2026.
- Data we lack. The price a buyer would have paid, for past days. Forecasts as they stood on past days, for most releases.
- Unused days. Past days: none that a buyer's price can be put to. New days come every day.
- What comes next. The live record is the only honest way on. Spend the round on making each record long enough to end.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Buy favourites, avoid long shots | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-02-kalshi-longshot-fills<br>2026-12-08-favourite-longshot-bands-forward<br>2026-12-01-polymarket-cheap-yes<br>2026-12-01-cheap-yes-forward<br>2026-11-30-likelier-side |  |
| Correct the price for its known tilt | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-01-better-than-price<br>2026-12-01-polymarket-shrink<br>2026-12-23-models8-bet-pick-pooled-held-out<br>2026-12-23-models8-bet-pick-recalibrated-held-out |  |
| Read the Fed from its futures | [Piazzesi and Swanson, 2004](https://econpapers.repec.org/RePEc:nbr:nberwo:10547) | Live record running | 2026-12-08-sig-20-fed-futures-vs-kalshi<br>2026-12-08-bm-flags-fed-forward | Past prices of the futures by contract are not stored |
| Read inflation from a nowcast | [Knotek and Zaman, 2014](https://econpapers.repec.org/RePEc:fip:fedcwp:1403) | Live record running | 2026-12-08-sig-22-cpi-nowcast-vs-kalshi<br>2026-12-08-bm-flags-econ-forward |  |
| Read coin prices from options | [Breeden and Litzenberger, 1978](https://econpapers.repec.org/RePEc:ucp:jnlbus:v:51:y:1978:i:4:p:621-51) | Live record running | 2026-12-08-sig-23-crypto-threshold-options-implied<br>2026-12-08-bm-flags-crypto-forward |  |
| Buy both sides where they cost under a dollar | [Saguillo and others, 2025](https://arxiv.org/abs/2508.03474) | Fair test, did not pass | 2026-12-19-bets6-ladder-forward<br>2026-12-02-archive-same-question<br>2026-12-12-bestbets-lockin-forward |  |
| Buy on one venue what is dearer on the other | [Saguillo and others, 2025](https://arxiv.org/abs/2508.03474) | Fair test, did not pass | 2026-12-06-cross-venue-lead-lag<br>2026-12-02-archive-same-question |  |
| Quote both sides and earn the gap | [Bürgi and others, 2025](https://www.karlwhelan.com/Papers/Kalshi.pdf) | Passed on past data only, and fragile | 2026-12-06-paper-market-making<br>2026-12-06-h9-maker-taker-split |  |
| Follow large trades | [Bürgi and others, 2025](https://www.karlwhelan.com/Papers/Kalshi.pdf) | Live record running | 2026-12-06-large-trade-imbalance |  |
| Follow the bet's own drift | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-01-bet-trend-attention<br>2026-12-08-late-favourite-drift-forward<br>2026-12-20-bets7-time-decay-backtest<br>2026-12-20-bets8-time-decay-forward |  |
| Our own chance on coins against the price | [Breeden and Litzenberger, 1978](https://econpapers.repec.org/RePEc:ucp:jnlbus:v:51:y:1978:i:4:p:621-51) | Tested, but not a fair test, or too weak to tell | 2026-12-12-m5-btc15-forward<br>2026-12-13-m5-btc15-vs-exchange-forward<br>2026-12-23-models8-btc15-recalibrated-held-out<br>2026-12-26-bp4-btc15-exchange-quote-forward |  |

Other tests placed in this market (58):

- 2026-12-08-bet-media-forward: live record running (news, mood and attention)
- 2026-12-09-bet-media-forward-v2: live record running (news, mood and attention)
- 2026-12-13-bet-media-forward-v3: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v4: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v5: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v6: live record running (news, mood and attention)
- 2026-12-14-sentiment4-bet-leadlag: live record running (news, mood and attention)
- 2026-12-14-sentiment4-bet-gap: live record running (news, mood and attention)
- 2026-12-14-sentiment4-mood-calibration: live record running (news, mood and attention)
- 2026-12-23-bets14-stance-first-seen-history: fair test, did not pass (news, mood and attention)
- 2026-12-23-bets14-stance-first-seen-forward: live record running (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-history: tested, but not a fair test, or too weak to tell (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-forward: live record running (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-history: written down, never run (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-forward: live record running (news, mood and attention)
- 2026-12-02-archive-discover-confirm: fair test, did not pass (favourites or long shots by price)
- 2026-12-14-bets5-verdict-forward: live record running (favourites or long shots by price; two prices for the same thing; an outside source against the price)
- 2026-12-20-bets7-history-v2-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-20-bets8-history-v2-forward: live record running (favourites or long shots by price)
- 2026-12-20-bets8-history-v3-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-28-algo15-which-contracts-mispriced-history: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-02-polymarket-onchain-atlas: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-01-accuracy-audit: fair test, did not pass (correct the price itself)
- 2026-12-02-live-scorecard-tier-test: fair test, did not pass (correct the price itself)
- 2026-12-08-sig-08-longshot-by-category-horizon: written down, never run (correct the price itself)
- 2026-12-22-outside1-ladder-history: fair test, did not pass (correct the price itself)
- 2026-12-22-outside1-ladder-forward: live record running (correct the price itself)
- 2026-12-22-outside2-class-history: fair test, did not pass (correct the price itself)
- 2026-12-22-outside3-edge-check: fair test, did not pass (correct the price itself)
- 2026-12-01-field-coherence: fair test, did not pass (correct the price itself)
- 2026-12-12-bestbets-saving-forward: live record running (two prices for the same thing)
- 2026-12-12-bestbets-divergence-forward: live record running (two prices for the same thing)
- 2026-12-02-outside-forward: live record running (an outside source against the price)
- 2026-12-02-mortgage-treasury-conditional: written down, never run (an outside source against the price)
- 2026-12-07-pm-source-vs-mid-forward: live record running (an outside source against the price)
- 2026-12-08-picks-bets-forward: live record running (an outside source against the price)
- 2026-12-08-s4-eia-retail-gasoline: written down, never run (an outside source against the price)
- 2026-12-12-bet-outside-view-forward: live record running (an outside source against the price)
- 2026-12-12-bet-outside-view-history: live record running (an outside source against the price)
- 2026-12-12-bestbets-outside-forward: live record running (an outside source against the price)
- 2026-12-22-outside3-combination: tested, but not a fair test, or too weak to tell (an outside source against the price)
- 2026-12-22-outside3-disagreement: live record running (an outside source against the price)
- 2026-12-25-src2-cflmi-unemployment-chance-forward: live record running (an outside source against the price)
- 2026-12-30-kpm156-outside-view-v2-forward: live record running (an outside source against the price)
- 2026-12-31-kpm157-shown-buys-forward: live record running (an outside source against the price)
- 2027-01-01-kpm196-outside-view-v3-forward: live record running (an outside source against the price)
- 2026-12-02-gas-weekly-3day: written down, never run (our own forecast against the price)
- 2026-12-07-pm-price-ladder-history: fair test, did not pass (our own forecast against the price)
- 2026-12-12-bestbets-model-forward: live record running (our own forecast against the price)
- 2026-12-23-models8-challengers-forward: live record running (our own forecast against the price)
- 2026-12-24-weak4-gas-rbob-forward: live record running (our own forecast against the price)
- 2026-12-30-kpm158-coins-own-chance-history: held up, about how much it moves and not about profit (our own forecast against the price)
- 2026-12-30-kpm158-coins-own-chance-forward: live record running (our own forecast against the price)
- 2026-12-31-card1-coin-cards-forward: live record running (our own forecast against the price)
- 2026-12-31-card7-nba-cards-forward: live record running (our own forecast against the price)
- 2026-12-31-card5-btc15-after-fees-forward: live record running (our own forecast against the price)
- 2027-01-01-kpm193-own-chance-share-real: live record running (our own forecast against the price)
- 2026-12-08-kalshi-dear-maker-tapes-forward: written down, never run (resting orders on both sides)

<a id="politics"></a>

## Kalshi and Polymarket: politics and everything else

- How it is priced. The same one-dollar shares, often with many answers to one question.
- Who trades it. People with a view, a few large holders, and firms that quote.
- When. Months ahead, with most trading in the last days.
- What it costs. The same fee and gap; money is tied up for months.
- What a visitor can hold. The Yes or the No.
- Data we hold. Settled questions by day on two venues; polls and ratings for a few races.
- Data we lack. The price a buyer would have paid on past days. Elections are few: one large set every two years.
- Unused days. None that is fair. The next large set of elections is the next test.
- What comes next. Fold into the round before it. A round of its own would only repeat.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Bet with the polls' average | [Berg and others, 2008](https://econpapers.repec.org/RePEc:eee:intfor:v:24:y:2008:i:2:p:285-300) | Live record running | 2026-12-02-outside-forward | Few elections |
| Buy favourites, avoid long shots | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-01-polymarket-cheap-yes<br>2026-12-01-cheap-yes-forward<br>2026-12-02-archive-discover-confirm |  |
| Sell every answer when they add to more than a dollar | [Saguillo and others, 2025](https://arxiv.org/abs/2508.03474) | Fair test, did not pass | 2026-12-01-field-coherence |  |
| Start from how often such things happen | - | Fair test, did not pass | 2026-12-22-outside1-ladder-history<br>2026-12-22-outside1-ladder-forward<br>2026-12-22-outside2-class-history<br>2026-12-22-outside3-edge-check | No study opened |
| Follow the story | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-23-bets14-stance-first-seen-history<br>2026-12-23-bets14-stance-first-seen-forward<br>2026-12-08-bet-media-forward<br>2026-12-09-bet-media-forward-v2<br>2026-12-13-bet-media-forward-v3<br>2026-12-14-bet-media-forward-v4<br>2026-12-14-bet-media-forward-v5<br>2026-12-14-bet-media-forward-v6<br>2026-12-14-sentiment4-bet-gap |  |
| Bet that nothing happens | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-01-polymarket-cheap-yes<br>2026-12-01-cheap-yes-forward |  |
| Quote both sides | [Bürgi and others, 2025](https://www.karlwhelan.com/Papers/Kalshi.pdf) | Live record running | 2026-12-06-paper-market-making |  |

Other tests placed in this market (47):

- 2026-12-01-bet-trend-attention: fair test, did not pass (news, mood and attention; the bet's own price trend and time left)
- 2026-12-14-sentiment4-bet-leadlag: live record running (news, mood and attention)
- 2026-12-14-sentiment4-mood-calibration: live record running (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-history: tested, but not a fair test, or too weak to tell (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-forward: live record running (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-history: written down, never run (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-forward: live record running (news, mood and attention)
- 2026-12-06-large-trade-imbalance: live record running (volume and money flows)
- 2026-11-30-likelier-side: fair test, did not pass (favourites or long shots by price)
- 2026-12-02-kalshi-longshot-fills: fair test, did not pass (favourites or long shots by price; resting orders on both sides)
- 2026-12-08-favourite-longshot-bands-forward: live record running (favourites or long shots by price)
- 2026-12-14-bets5-verdict-forward: live record running (favourites or long shots by price; two prices for the same thing; an outside source against the price)
- 2026-12-20-bets7-history-v2-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-20-bets7-time-decay-backtest: fair test, did not pass (favourites or long shots by price; the bet's own price trend and time left)
- 2026-12-20-bets8-history-v2-forward: live record running (favourites or long shots by price)
- 2026-12-20-bets8-history-v3-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-28-algo15-which-contracts-mispriced-history: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-02-polymarket-onchain-atlas: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-01-better-than-price: fair test, did not pass (correct the price itself)
- 2026-12-01-accuracy-audit: fair test, did not pass (correct the price itself)
- 2026-12-02-live-scorecard-tier-test: fair test, did not pass (correct the price itself)
- 2026-12-08-sig-08-longshot-by-category-horizon: written down, never run (correct the price itself)
- 2026-12-01-polymarket-shrink: fair test, did not pass (correct the price itself)
- 2026-12-08-late-favourite-drift-forward: live record running (the bet's own price trend and time left)
- 2026-12-20-bets8-time-decay-forward: live record running (the bet's own price trend and time left)
- 2026-12-02-archive-same-question: fair test, did not pass (two prices for the same thing)
- 2026-12-06-cross-venue-lead-lag: live record running (two prices for the same thing)
- 2026-12-12-bestbets-lockin-forward: live record running (two prices for the same thing)
- 2026-12-12-bestbets-saving-forward: live record running (two prices for the same thing)
- 2026-12-12-bestbets-divergence-forward: live record running (two prices for the same thing)
- 2026-12-19-bets6-ladder-forward: live record running (two prices for the same thing)
- 2026-12-07-pm-source-vs-mid-forward: live record running (an outside source against the price)
- 2026-12-08-picks-bets-forward: live record running (an outside source against the price)
- 2026-12-12-bet-outside-view-forward: live record running (an outside source against the price)
- 2026-12-12-bet-outside-view-history: live record running (an outside source against the price)
- 2026-12-12-bestbets-outside-forward: live record running (an outside source against the price)
- 2026-12-22-outside3-combination: tested, but not a fair test, or too weak to tell (an outside source against the price)
- 2026-12-22-outside3-disagreement: live record running (an outside source against the price)
- 2026-12-30-kpm156-outside-view-v2-forward: live record running (an outside source against the price)
- 2026-12-31-kpm157-shown-buys-forward: live record running (an outside source against the price)
- 2027-01-01-kpm196-outside-view-v3-forward: live record running (an outside source against the price)
- 2026-12-08-s4-global-temperature: written down, never run (our own forecast against the price)
- 2026-12-23-models8-bet-pick-pooled-held-out: tested, but not a fair test, or too weak to tell (our own forecast against the price)
- 2026-12-23-models8-bet-pick-recalibrated-held-out: tested, but not a fair test, or too weak to tell (our own forecast against the price)
- 2026-12-23-models8-challengers-forward: live record running (our own forecast against the price)
- 2026-12-06-h9-maker-taker-split: passed on past data only, and fragile (resting orders on both sides)
- 2026-12-08-kalshi-dear-maker-tapes-forward: written down, never run (resting orders on both sides)

<a id="sports"></a>

## Sports and player props

- How it is priced. By bookmakers with a margin inside, and by exchanges as one-dollar shares.
- Who trades it. Mostly people; a few professionals who move the line before the start.
- When. Lines open days ahead and are sharpest at the start.
- What it costs. A bookmaker's margin, or the exchange's fee and gap.
- What a visitor can hold. A ticket or a one-dollar share until the game ends.
- Data we hold. NFL games and lines since 1999; player lines and prices since the autumn of 2026; settled exchange questions.
- Data we lack. The first price of the day on past games. Player lines of earlier seasons.
- Unused days. New games only. The seasons on file have been used by the NFL model.
- What comes next. Live records run on every part. Wait for a season's worth.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Beat the closing price with a model of the game | [Lopez and others, 2017](https://arxiv.org/abs/1701.05976) | Fair test, did not pass | 2026-12-05-nfl-game-model-history<br>2026-12-05-nfl-game-model-forward<br>2026-12-06-nfl-game-anchored-forward<br>2026-12-29-algo18-own-college-rating-history |  |
| Buy favourites, avoid long shots | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-02-kalshi-longshot-fills<br>2026-12-08-favourite-longshot-bands-forward<br>2026-12-02-archive-discover-confirm |  |
| Buy where one bookmaker is out of line with the rest | [Kaunitz and others, 2017](https://arxiv.org/abs/1710.02824) | Live record running | 2026-12-08-sig-05-sportsbook-consensus-vs-exchange<br>2026-12-08-s4-cfb-reference<br>2026-12-08-bm-flags-sports-forward |  |
| Follow the line as it moves | - | Live record running | 2026-12-21-accuracy2-nfl-closing-line-value<br>2026-12-21-bets11-nfl-exchange-closing-line<br>2026-12-27-algo3-clv-leads-props-forward | No study opened |
| Buy the home underdog | [Golec and Tamarkin, 1991](https://econpapers.repec.org/RePEc:eee:jfinec:v:30:y:1991:i:2:p:311-323) | Not tested | - | Home field is an input there, not a rule of its own |
| Bet late, after the injury report | - | Live record running | 2026-12-27-bp9-props-late-news-worth-forward<br>2026-12-24-weak4-props-injury-news-forward<br>2026-12-25-models3-props-injury-late-forward<br>2026-12-25-models5-props-injury-team-week-forward<br>2026-12-25-src4-sleeper-props-pre-kickoff-forward | No study opened |
| Player props against the crowd's price | - | Held up, about how much it moves and not about profit | 2026-12-28-bp13-props-after-fees-forward<br>2026-12-28-bp13-own-chance-after-fees-history<br>2026-12-26-bp2-props-role-forward<br>2026-12-27-bp8-props-role-questionable-forward<br>2026-12-28-models11-props-role-change-history<br>2026-12-28-algo6-props-shape-history<br>2026-12-28-algo6-props-shape-forward | No study opened |
| Take the margin out properly | - | Held up, about how much it moves and not about profit | 2026-12-02-devig-method<br>2026-12-12-devig-two-way-history | Asks which way is most accurate, not whether it pays. No study opened |

Other tests placed in this market (87):

- 2026-12-01-bet-trend-attention: fair test, did not pass (news, mood and attention; the bet's own price trend and time left)
- 2026-12-08-bet-media-forward: live record running (news, mood and attention)
- 2026-12-09-bet-media-forward-v2: live record running (news, mood and attention)
- 2026-12-13-bet-media-forward-v3: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v4: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v5: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v6: live record running (news, mood and attention)
- 2026-12-14-sentiment4-bet-leadlag: live record running (news, mood and attention)
- 2026-12-14-sentiment4-bet-gap: live record running (news, mood and attention)
- 2026-12-14-sentiment4-mood-calibration: live record running (news, mood and attention)
- 2026-12-23-bets14-stance-first-seen-history: fair test, did not pass (news, mood and attention)
- 2026-12-23-bets14-stance-first-seen-forward: live record running (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-history: tested, but not a fair test, or too weak to tell (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-forward: live record running (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-history: written down, never run (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-forward: live record running (news, mood and attention)
- 2026-12-06-large-trade-imbalance: live record running (volume and money flows)
- 2026-11-30-likelier-side: fair test, did not pass (favourites or long shots by price)
- 2026-12-01-polymarket-cheap-yes: fair test, did not pass (favourites or long shots by price)
- 2026-12-01-cheap-yes-forward: fair test, did not pass (favourites or long shots by price)
- 2026-12-02-polymarket-onchain-atlas: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-14-bets5-verdict-forward: live record running (favourites or long shots by price; two prices for the same thing; an outside source against the price)
- 2026-12-20-bets7-history-v2-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-20-bets7-time-decay-backtest: fair test, did not pass (favourites or long shots by price; the bet's own price trend and time left)
- 2026-12-20-bets8-history-v2-forward: live record running (favourites or long shots by price)
- 2026-12-20-bets8-history-v3-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-28-algo15-which-contracts-mispriced-history: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-01-better-than-price: fair test, did not pass (correct the price itself)
- 2026-12-01-polymarket-shrink: fair test, did not pass (correct the price itself)
- 2026-12-01-field-coherence: fair test, did not pass (correct the price itself)
- 2026-12-01-accuracy-audit: fair test, did not pass (correct the price itself)
- 2026-12-02-live-scorecard-tier-test: fair test, did not pass (correct the price itself)
- 2026-12-08-sig-08-longshot-by-category-horizon: written down, never run (correct the price itself)
- 2026-12-22-outside1-ladder-history: fair test, did not pass (correct the price itself)
- 2026-12-22-outside1-ladder-forward: live record running (correct the price itself)
- 2026-12-22-outside2-class-history: fair test, did not pass (correct the price itself)
- 2026-12-22-outside3-edge-check: fair test, did not pass (correct the price itself)
- 2026-12-08-late-favourite-drift-forward: live record running (the bet's own price trend and time left)
- 2026-12-20-bets8-time-decay-forward: live record running (the bet's own price trend and time left)
- 2026-12-02-archive-same-question: fair test, did not pass (two prices for the same thing)
- 2026-12-06-cross-venue-lead-lag: live record running (two prices for the same thing)
- 2026-12-12-bestbets-lockin-forward: live record running (two prices for the same thing)
- 2026-12-12-bestbets-saving-forward: live record running (two prices for the same thing)
- 2026-12-12-bestbets-divergence-forward: live record running (two prices for the same thing)
- 2026-12-19-bets6-ladder-forward: live record running (two prices for the same thing)
- 2026-12-02-outside-forward: live record running (an outside source against the price)
- 2026-12-07-pm-source-vs-mid-forward: live record running (an outside source against the price)
- 2026-12-08-picks-bets-forward: live record running (an outside source against the price)
- 2026-12-12-bet-outside-view-forward: live record running (an outside source against the price)
- 2026-12-12-bet-outside-view-history: live record running (an outside source against the price)
- 2026-12-12-bestbets-outside-forward: live record running (an outside source against the price)
- 2026-12-22-outside3-combination: tested, but not a fair test, or too weak to tell (an outside source against the price)
- 2026-12-22-outside3-disagreement: live record running (an outside source against the price)
- 2026-12-30-kpm156-outside-view-v2-forward: live record running (an outside source against the price)
- 2026-12-31-kpm157-shown-buys-forward: live record running (an outside source against the price)
- 2026-12-31-kpm166-game-lines-forward: live record running (an outside source against the price)
- 2026-12-31-card2-line-cards-forward: live record running (an outside source against the price)
- 2027-01-01-kpm196-outside-view-v3-forward: live record running (an outside source against the price)
- 2026-12-02-props-sportsbook-line: live record running (an outside source against the price)
- 2026-12-12-bestbets-model-forward: live record running (our own forecast against the price)
- 2026-12-30-algo29-score-chance-history: held up, about how much it moves and not about profit (our own forecast against the price)
- 2026-12-30-algo29-score-buys-nhl-forward: live record running (our own forecast against the price)
- 2026-12-30-algo29-score-buys-nfl-forward: live record running (our own forecast against the price)
- 2026-12-30-algo29-before-start-history: held up, about how much it moves and not about profit (our own forecast against the price)
- 2026-12-30-algo29-before-start-nhl-forward: live record running (our own forecast against the price)
- 2026-12-30-algo29-before-start-nfl-forward: live record running (our own forecast against the price)
- 2026-12-31-kpm159-practice-cards-forward: live record running (our own forecast against the price)
- 2026-12-31-card7-nba-before-start-history: held up, about how much it moves and not about profit (our own forecast against the price)
- 2026-12-31-card7-nba-before-start-forward: live record running (our own forecast against the price)
- 2026-12-31-card8-nfl-before-start-forward: live record running (our own forecast against the price)
- 2026-12-31-card10-mlb-before-start-history: held up, about how much it moves and not about profit (our own forecast against the price)
- 2026-12-31-card10-mlb-before-start-forward: live record running (our own forecast against the price)
- 2027-01-01-kpm193-own-chance-share-real: live record running (our own forecast against the price)
- 2026-12-02-props-model-gate: live record running (our own forecast against the price)
- 2026-12-07-props-usage-matchup-forward: live record running (our own forecast against the price)
- 2026-12-24-weak3-props-stat-recalibrated-forward: live record running (our own forecast against the price)
- 2026-12-26-bp3-props-book-forward: live record running (our own forecast against the price)
- 2026-12-26-bp3-props-count-forward: live record running (our own forecast against the price)
- 2026-12-26-bp3-props-book-v2-forward: live record running (our own forecast against the price)
- 2026-12-27-algo2-learning-rule-forward: live record running (our own forecast against the price)
- 2026-12-27-algo4-clv-v2-props-last-price-forward: live record running (our own forecast against the price)
- 2026-12-28-models11-previous-season-2024-read: tested, but not a fair test, or too weak to tell (our own forecast against the price)
- 2026-12-28-algo5-input-census-history: held up, about how much it moves and not about profit (our own forecast against the price)
- 2026-12-28-algo7-props-line-refresh-history: passed on past data only, and fragile (our own forecast against the price)
- 2026-12-06-h9-maker-taker-split: passed on past data only, and fragile (resting orders on both sides)
- 2026-12-06-paper-market-making: live record running (resting orders on both sides)
- 2026-12-08-kalshi-dear-maker-tapes-forward: written down, never run (resting orders on both sides)

<a id="weather"></a>

## Weather

- How it is priced. A set of temperature or rain ranges for a day and a station, one dollar for the right one.
- Who trades it. People who read forecasts, and a few automated traders.
- When. Opens the day before, settles on the official report the next morning.
- What it costs. The exchange's fee and gap; near the end most ranges are at a few cents.
- What a visitor can hold. One range, or several.
- Data we hold. Forecasts as they were given and the official readings for the traded stations; prices written down since December 2026.
- Data we lack. Prices a buyer would have paid on past days.
- Unused days. Every new day at every station: the fastest count of all the bet markets.
- What comes next. The live record is the only honest way on, and it fills fastest here. Look at it when its own rules say so, not before.

| Strategy | Study | What we found | Tests here | Note |
|---|---|---|---|---|
| Trade the forecast against the price | - | Tested, but not a fair test, or too weak to tell | 2026-12-08-sig-01-weather-prob-vs-price<br>2026-12-28-bp13-weather-after-fees-forward<br>2026-12-28-bp13-own-chance-after-fees-history | No study opened |
| Correct the forecast for its station | - | Passed on past data only, and fragile | 2026-12-02-weather-bias-correction<br>2026-12-14-weather-correction-cli-forward<br>2026-12-24-models2-weather-voices-station-shift-forward | No study opened |
| Use many forecasts together | - | Live record running | 2026-12-25-models3-weather-voices-ensemble-forward<br>2026-12-26-bp5-weather-nbm-centre-forward<br>2026-12-28-algo5-weather-which-model-forward | No study opened |
| Trade the readings of the day itself | - | Live record running | 2026-12-08-sig-13-weather-intraday-observed<br>2026-12-26-bp4-weather-settlement-day-forward<br>2026-12-24-weak4-weather-observed-today-forward | No study opened |
| Trade the change of the new model run | - | Held up, about how much it moves and not about profit | 2026-12-28-algo7-weather-run-age-history<br>2026-12-28-algo8-weather-morning-write-history<br>2026-12-28-algo9-weather-morning-forward<br>2026-12-28-algo9-weather-morning-after-fees-forward | No study opened |
| Buy the favourite range, avoid the edges | [Snowberg and Wolfers, 2010](https://econpapers.repec.org/RePEc:nbr:nberwo:15923) | Fair test, did not pass | 2026-12-24-weak3-weather-sharpened-forward<br>2026-12-02-archive-discover-confirm<br>2026-12-08-favourite-longshot-bands-forward |  |
| Trade a month's rain from the rain so far | - | Live record running | 2026-12-24-weak4-rain-month-forward<br>2026-12-24-weak7-rain-month-normals-forward | No study opened |
| Weather futures of the exchange in Chicago | [Campbell and Diebold, 2003](https://econpapers.repec.org/RePEc:nbr:nberwo:10141) | Not tested | - | Not stored, and hard for a visitor to hold |

Other tests placed in this market (73):

- 2026-12-08-bet-media-forward: live record running (news, mood and attention)
- 2026-12-09-bet-media-forward-v2: live record running (news, mood and attention)
- 2026-12-13-bet-media-forward-v3: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v4: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v5: live record running (news, mood and attention)
- 2026-12-14-bet-media-forward-v6: live record running (news, mood and attention)
- 2026-12-14-sentiment4-bet-leadlag: live record running (news, mood and attention)
- 2026-12-14-sentiment4-bet-gap: live record running (news, mood and attention)
- 2026-12-14-sentiment4-mood-calibration: live record running (news, mood and attention)
- 2026-12-23-bets14-stance-first-seen-history: fair test, did not pass (news, mood and attention)
- 2026-12-23-bets14-stance-first-seen-forward: live record running (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-history: tested, but not a fair test, or too weak to tell (news, mood and attention)
- 2026-12-23-weak1-stance-fast-entry-forward: live record running (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-history: written down, never run (news, mood and attention)
- 2026-12-23-weak2-stance-maker-entry-forward: live record running (news, mood and attention)
- 2026-12-06-large-trade-imbalance: live record running (volume and money flows)
- 2026-12-01-cheap-yes-forward: fair test, did not pass (favourites or long shots by price)
- 2026-12-02-kalshi-longshot-fills: fair test, did not pass (favourites or long shots by price; resting orders on both sides)
- 2026-12-14-bets5-verdict-forward: live record running (favourites or long shots by price; an outside source against the price)
- 2026-12-20-bets7-history-v2-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-20-bets7-time-decay-backtest: fair test, did not pass (favourites or long shots by price; the bet's own price trend and time left)
- 2026-12-20-bets8-history-v2-forward: live record running (favourites or long shots by price)
- 2026-12-20-bets8-history-v3-backtest: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-28-algo15-which-contracts-mispriced-history: tested, but not a fair test, or too weak to tell (favourites or long shots by price)
- 2026-12-02-live-scorecard-tier-test: fair test, did not pass (correct the price itself)
- 2026-12-08-sig-08-longshot-by-category-horizon: written down, never run (correct the price itself)
- 2026-12-22-outside1-ladder-history: fair test, did not pass (correct the price itself)
- 2026-12-22-outside1-ladder-forward: live record running (correct the price itself)
- 2026-12-22-outside2-class-history: fair test, did not pass (correct the price itself)
- 2026-12-22-outside3-edge-check: fair test, did not pass (correct the price itself)
- 2026-12-08-late-favourite-drift-forward: live record running (the bet's own price trend and time left)
- 2026-12-20-bets8-time-decay-forward: live record running (the bet's own price trend and time left)
- 2026-12-19-bets6-ladder-forward: live record running (two prices for the same thing)
- 2026-12-02-outside-forward: live record running (an outside source against the price)
- 2026-12-07-pm-source-vs-mid-forward: live record running (an outside source against the price)
- 2026-12-08-picks-bets-forward: live record running (an outside source against the price)
- 2026-12-12-bet-outside-view-forward: live record running (an outside source against the price)
- 2026-12-12-bet-outside-view-history: live record running (an outside source against the price)
- 2026-12-12-bestbets-outside-forward: live record running (an outside source against the price)
- 2026-12-22-outside3-combination: tested, but not a fair test, or too weak to tell (an outside source against the price)
- 2026-12-22-outside3-disagreement: live record running (an outside source against the price)
- 2026-12-30-kpm156-outside-view-v2-forward: live record running (an outside source against the price)
- 2027-01-01-kpm196-outside-view-v3-forward: live record running (an outside source against the price)
- 2026-12-02-weather-corrected-pick-hit: fair test, did not pass (our own forecast against the price)
- 2026-12-02-weather-forward-nbm: written down, never run (our own forecast against the price)
- 2026-12-08-bm-flags-weather-forward: live record running (our own forecast against the price)
- 2026-12-08-s4-weather-observed-in-reference: written down, never run (our own forecast against the price)
- 2026-12-08-s4-nbm-percentiles: written down, never run (our own forecast against the price)
- 2026-12-08-s4-extra-forecasts: written down, never run (our own forecast against the price)
- 2026-12-09-unlock-tomorrow-forecast: written down, never run (our own forecast against the price)
- 2026-12-12-bestbets-model-forward: live record running (our own forecast against the price)
- 2026-12-24-models1-weather-nws-blend-forward: live record running (our own forecast against the price)
- 2026-12-27-algo2-learning-rule-forward: live record running (our own forecast against the price)
- 2026-12-27-src7-weather-more-stations-nbm-forward: live record running (our own forecast against the price)
- 2026-12-27-algo3-clv-leads-weather-forward: live record running (our own forecast against the price)
- 2026-12-26-models9-gtemp-ytd-forward: live record running (our own forecast against the price)
- 2026-12-27-models10-gtemp-rule-line-forward: live record running (our own forecast against the price)
- 2026-12-28-algo5-input-census-history: held up, about how much it moves and not about profit (our own forecast against the price)
- 2026-12-28-algo5-weather-width-forward: live record running (our own forecast against the price)
- 2026-12-28-algo6-weather-joint-history: passed on past data only, and fragile (our own forecast against the price)
- 2026-12-28-algo6-weather-ranges-history: passed on past data only, and fragile (our own forecast against the price)
- 2026-12-28-algo6-weather-joint-forward: live record running (our own forecast against the price)
- 2026-12-31-card13-weather-high-history: passed on past data only, and fragile (our own forecast against the price)
- 2026-12-31-card13-weather-high-forward: live record running (our own forecast against the price)
- 2026-12-31-card13-weather-cards-forward: live record running (our own forecast against the price)
- 2026-12-31-wx1-weather-high-source-forward: live record running (our own forecast against the price)
- 2026-12-31-wx2-weather-afternoon-price-forward: live record running (our own forecast against the price)
- 2026-12-31-wx2-weather-observed-own-forward: live record running (our own forecast against the price)
- 2026-12-31-kpm181-weather-morning-joint-history: fair test, did not pass (our own forecast against the price)
- 2027-01-01-kpm193-own-chance-share-real: live record running (our own forecast against the price)
- 2026-12-06-h9-maker-taker-split: passed on past data only, and fragile (resting orders on both sides)
- 2026-12-06-paper-market-making: live record running (resting orders on both sides)
- 2026-12-08-kalshi-dear-maker-tapes-forward: written down, never run (resting orders on both sides)

## Studies

- Amihud (2002). Illiquidity and stock returns: cross-section and time-series effects. Journal of Financial Markets. https://doi.org/10.1016/s1386-4181(01)00024-6 (title and authors only)
- Antonacci (2012). Risk Premia Harvesting Through Dual Momentum. https://doi.org/10.2139/ssrn.2042750 (title and authors only)
- Asness and others (2009). Value and Momentum Everywhere. https://doi.org/10.2139/ssrn.1363476 (title and authors only)
- Asness and others (1997). Parallels Between the Cross-Sectional Predictability of Stock and Country Returns. The Journal of Portfolio Management. https://doi.org/10.3905/jpm.1997.409606 (title and authors only)
- Asness and others (2012). Leverage Aversion and Risk Parity. Financial Analysts Journal. https://doi.org/10.2469/faj.v68.n1.1 (title and authors only)
- Bali and others (2009). Maxing Out: Stocks as Lotteries and the Cross-Section of Expected Returns. https://doi.org/10.3386/w14804 (title and authors only)
- Baltussen and others (2021). Hedging demand and market intraday momentum. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:142:y:2021:i:1:p:377-403 (summary read)
- Banz (1981). The relationship between return and market value of common stocks. Journal of Financial Economics. https://doi.org/10.1016/0304-405x(81)90018-0 (title and authors only)
- Barber and Odean (2007). All That Glitters: The Effect of Attention and News on the Buying Behavior of Individual and Institutional Investors. Review of Financial Studies. https://doi.org/10.1093/rfs/hhm079 (title and authors only)
- Baur and Lucey (2010). Is Gold a Hedge or a Safe Haven? An Analysis of Stocks, Bonds and Gold. The Financial Review. https://econpapers.repec.org/RePEc:bla:finrev:v:45:y:2010:i:2:p:217-229 (summary read)
- Berg and others (2008). Prediction market accuracy in the long run. International Journal of Forecasting. https://econpapers.repec.org/RePEc:eee:intfor:v:24:y:2008:i:2:p:285-300 (summary read)
- Bernard and Thomas (1989). Post-Earnings-Announcement Drift: Delayed Price Response or Risk Premium?. Journal of Accounting Research. https://doi.org/10.2307/2491062 (title and authors only)
- Boudoukh and others (2002). Stale Prices and Strategies for Trading Mutual Funds. Financial Analysts Journal. https://doi.org/10.2469/faj.v58.n4.2454 (title and authors only)
- Bouman and Jacobsen (2002). The Halloween Indicator, “Sell in May and Go Away”: Another Puzzle. American Economic Review. https://doi.org/10.1257/000282802762024683 (title and authors only)
- Breeden and Litzenberger (1978). Prices of State-contingent Claims Implicit in Option Prices. The Journal of Business. https://econpapers.repec.org/RePEc:ucp:jnlbus:v:51:y:1978:i:4:p:621-51 (title and authors only)
- Breedon and Ranaldo (2013). Intraday Patterns in FX Returns and Order Flow. Journal of Money, Credit and Banking. https://econpapers.repec.org/RePEc:mcb:jmoncb:v:45:y:2013:i:5:p:953-965 (title and authors only)
- Brock and others (1992). Simple Technical Trading Rules and the Stochastic Properties of Stock Returns. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.1992.tb04681.x (title and authors only)
- Brunnermeier and others (2008). Carry Trades and Currency Crashes. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:14473 (summary read)
- Bürgi and others (2025). Makers and Takers: The Economics of the Kalshi Prediction Market. https://www.karlwhelan.com/Papers/Kalshi.pdf (pages read by an earlier round (research/buytest/round1.md))
- Campbell and Diebold (2003). Weather Forecasting for Weather Derivatives. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:10141 (summary read)
- Campbell and Shiller (1989). Yield Spreads and Interest Rate Movements: A Bird's Eye View. https://doi.org/10.3386/w3153 (title and authors only)
- Campbell and others (2009). Inflation Bets or Deflation Hedges? The Changing Risks of Nominal Bonds. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:14701 (summary read)
- Caporale and Plastun (2017). The Day of the Week Effect in the Crypto Currency Market. CESifo. https://econpapers.repec.org/RePEc:ces:ceswps:_6716 (summary read)
- Carr and Wu (2009). Variance Risk Premiums. The Review of Financial Studies. https://econpapers.repec.org/RePEc:oup:rfinst:v:22:y:2009:i:3:p:1311-1341 (summary read)
- Cochrane and Piazzesi (2002). Bond Risk Premia. https://doi.org/10.3386/w9178 (title and authors only)
- Cohen and Frazzini (2016). Economic Links and Predictable Returns. https://doi.org/10.2139/ssrn.2758776 (title and authors only)
- Cohen and others (2010). Decoding Inside Information. https://doi.org/10.3386/w16454 (title and authors only)
- Cohen and others (2018). Lazy Prices. https://doi.org/10.3386/w25084 (title and authors only)
- Constantinides (1979). A Note on the Suboptimality of Dollar-Cost Averaging as an Investment Policy. The Journal of Financial and Quantitative Analysis. https://doi.org/10.2307/2330513 (title and authors only)
- Cooper and others (2008). Asset Growth and the Cross‐Section of Stock Returns. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.2008.01370.x (title and authors only)
- Corsi (2009). A Simple Approximate Long-Memory Model of Realized Volatility. Journal of Financial Econometrics. https://econpapers.repec.org/RePEc:oup:jfinec:v:7:y:2009:i:2:p:174-196 (summary read)
- Cusatis and others (1993). Restructuring through spinoffs. Journal of Financial Economics. https://doi.org/10.1016/0304-405x(93)90009-z (title and authors only)
- De Bondt and Thaler (1985). Does the Stock Market Overreact?. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.1985.tb05004.x (title and authors only)
- Dee and others (2010). No news is bad news: Market reaction to reasons given for late filing of Form 10-K. Research in Accounting Regulation. https://doi.org/10.1016/j.racreg.2010.07.007 (title and authors only)
- Driesprong and others (2008). Striking oil: Another puzzle?. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:89:y:2008:i:2:p:307-327 (summary read)
- Elton and others (2001). Explaining the Rate Spread on Corporate Bonds. The Journal of Finance. https://doi.org/10.1111/0022-1082.00324 (title and authors only)
- Erb and Harvey (2013). The Golden Dilemma. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:18706 (summary read)
- Estrella and Mishkin (1996). The yield curve as a predictor of U.S. recessions. Current Issues in Economics and Finance. https://econpapers.repec.org/RePEc:fip:fednci:y:1996:i:jun:n:v.2no.7 (summary read)
- Fama and French (2010). Size, Value, and Momentum in International Stock Returns. https://doi.org/10.2139/ssrn.1720139 (title and authors only)
- Fama and French (1993). Common risk factors in the returns on stocks and bonds. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:33:y:1993:i:1:p:3-56 (title and authors only)
- Fleckenstein and others (2010). Why Does the Treasury Issue Tips? The Tips-Treasury Bond Puzzle. https://doi.org/10.3386/w16358 (title and authors only)
- Frazzini and Lamont (2005). Dumb Money: Mutual Fund Flows and the Cross-Section of Stock Returns. https://doi.org/10.3386/w11526 (title and authors only)
- Frazzini and Pedersen (2010). Betting Against Beta. https://doi.org/10.3386/w16601 (title and authors only)
- French and Poterba (1991). Investor Diversification and International Equity Markets. https://doi.org/10.3386/w3609 (title and authors only)
- Gao and others (2018). Anticipating Uncertainty: Straddles around Earnings Announcements. Journal of Financial and Quantitative Analysis. https://econpapers.repec.org/RePEc:cup:jfinqa:v:53:y:2018:i:06:p:2587-2617_00 (summary read)
- Gao and others (2014). Market Intraday Momentum. https://doi.org/10.2139/ssrn.2440866 (title and authors only)
- Gatev and others (2006). Pairs Trading: Performance of a Relative-Value Arbitrage Rule. Review of Financial Studies. https://doi.org/10.1093/rfs/hhj020 (title and authors only)
- George and Hwang (2004). The 52‐Week High and Momentum Investing. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.2004.00695.x (title and authors only)
- Gervais and others (2001). The High‐Volume Return Premium. The Journal of Finance. https://doi.org/10.1111/0022-1082.00349 (title and authors only)
- Gilchrist and Zakrajšek (2011). Credit Spreads and Business Cycle Fluctuations. https://doi.org/10.3386/w17021 (title and authors only)
- Golec and Tamarkin (1991). The degree of inefficiency in the football betting market: Statistical tests. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:30:y:1991:i:2:p:311-323 (title and authors only)
- Gorton and Rouwenhorst (2004). Facts and Fantasies about Commodity Futures. https://doi.org/10.3386/w10595 (title and authors only)
- Gorton and others (2012). The Fundamentals of Commodity Futures Returns. European Finance Review. https://doi.org/10.1093/rof/rfs019 (summary read)
- Gu and others (2018). Empirical Asset Pricing via Machine Learning. https://doi.org/10.3386/w25398 (title and authors only)
- Gudgeon and others (2020). DeFi Protocols for Loanable Funds: Interest Rates, Liquidity and Market Efficiency. https://arxiv.org/abs/2006.13922 (summary read)
- Han and others (2016). A trend factor: Any economic gains from using information over investment horizons?. Journal of Financial Economics. https://doi.org/10.1016/j.jfineco.2016.01.029 (title and authors only)
- Hong and others (2015). Days to Cover and Stock Returns. https://doi.org/10.3386/w21166 (title and authors only)
- Hong and others (1998). Bad News Travels Slowly: Size, Analyst Coverage and the Profitability of Momentum Strategies. https://doi.org/10.3386/w6553 (title and authors only)
- Ikenberry and others (1994). Market Underreaction to Open Market Share Repurchases. https://doi.org/10.3386/w4965 (title and authors only)
- Ikenberry and others (1996). What Do Stock Splits Really Signal?. The Journal of Financial and Quantitative Analysis. https://doi.org/10.2307/2331396 (title and authors only)
- Ilmanen (1996). Does Duration Extensions Enhance Long-Term Expected Returns?. The Journal of Fixed Income. https://doi.org/10.3905/jfi.1996.408172 (title and authors only)
- Jegadeesh (1990). Evidence of Predictable Behavior of Security Returns. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.1990.tb05110.x (title and authors only)
- Jegadeesh and Livnat (2006). Revenue surprises and stock returns. Journal of Accounting and Economics. https://doi.org/10.1016/j.jacceco.2005.10.003 (title and authors only)
- Jegadeesh and Titman (1993). Returns to Buying Winners and Selling Losers: Implications for Stock Market Efficiency. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.1993.tb04702.x (title and authors only)
- Kaunitz and others (2017). Beating the bookies with their own numbers - and how the online sports betting market is rigged. https://arxiv.org/abs/1710.02824 (summary read)
- Keim (1983). Size-related anomalies and stock return seasonality. Journal of Financial Economics. https://doi.org/10.1016/0304-405x(83)90025-9 (title and authors only)
- Keloharju and others (2014). Common Factors in Return Seasonalities. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:20815 (summary read)
- Klitgaard and Weir (2004). Exchange rate changes and net positions of speculators in the futures market. Economic Policy Review. https://econpapers.repec.org/RePEc:fip:fednep:y:2004:i:may:p:17-28:n:v.10no.1 (summary read)
- Knotek and Zaman (2014). Nowcasting U.S. Headline and Core Inflation. Federal Reserve Bank of Cleveland. https://econpapers.repec.org/RePEc:fip:fedcwp:1403 (summary read)
- Koijen and others (2013). Carry. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:19325 (summary read)
- Lamont and Frazzini (2007). The Earnings Announcement Premium and Trading Volume. https://doi.org/10.3386/w13090 (title and authors only)
- Liu and Tsyvinski (2018). Risks and Returns of Cryptocurrency. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:24877 (summary read)
- Liu and others (2019). Common Risk Factors in Cryptocurrency. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:25882 (summary read)
- Lopez and others (2017). How often does the best team win? A unified approach to understanding randomness in North American sport. https://arxiv.org/abs/1701.05976 (summary read)
- Lou and others (2013). Anticipated and Repeated Shocks in Liquid Markets. Review of Financial Studies. https://doi.org/10.1093/rfs/hht034 (title and authors only)
- Lou and others (2019). A tug of war: Overnight versus intraday expected returns. Journal of Financial Economics. https://doi.org/10.1016/j.jfineco.2019.03.011 (title and authors only)
- Loughran and Ritter (1995). The New Issues Puzzle. Journal of Finance. https://econpapers.repec.org/RePEc:bla:jfinan:v:50:y:1995:i:1:p:23-51 (summary read)
- Lustig and others (2014). Countercyclical currency risk premia. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:111:y:2014:i:3:p:527-553 (summary read)
- Lustig and others (2008). Common Risk Factors in Currency Markets. https://doi.org/10.3386/w14082 (title and authors only)
- Lyons and Viswanath-Natraj (2020). What Keeps Stablecoins Stable?. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:27136 (summary read)
- Makarov and Schoar (2020). Trading and arbitrage in cryptocurrency markets. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:135:y:2020:i:2:p:293-319 (summary read)
- McConnell and Xu (2008). Equity Returns at the Turn of the Month. Financial Analysts Journal. https://doi.org/10.2469/faj.v64.n2.11 (title and authors only)
- Melvin and Prins (2015). Equity hedging and exchange rates at the London 4p.m. fix. Journal of Financial Markets. https://econpapers.repec.org/RePEc:eee:finmar:v:22:y:2015:i:c:p:50-72 (summary read)
- Menkhoff and Taylor (2007). The Obstinate Passion of Foreign Exchange Professionals: Technical Analysis. Journal of Economic Literature. https://econpapers.repec.org/RePEc:aea:jeclit:v:45:y:2007:i:4:p:936-972 (summary read)
- Menkhoff and others (2017). Currency Value. The Review of Financial Studies. https://econpapers.repec.org/RePEc:oup:rfinst:v:30:y:2017:i:2:p:416-441. (summary read)
- Menkhoff and others (2012). Currency momentum strategies. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:106:y:2012:i:3:p:660-684 (summary read)
- Michaely and others (1994). Price Reactions to Dividend Initiations and Omissions: Overreaction or  Drift?. https://doi.org/10.3386/w4778 (title and authors only)
- Miffre and Rallis (2005). Momentum Strategies in Commodity Futures Markets. https://doi.org/10.2139/ssrn.702281 (title and authors only)
- Mitchell and Pulvino (2001). Characteristics of Risk and Return in Risk Arbitrage. https://doi.org/10.2139/ssrn.268144 (title and authors only)
- Moench and Lucca (2012). The Pre-FOMC Announcement Drift. https://doi.org/10.2139/ssrn.2024459 (title and authors only)
- Molodtsova and Papell (2009). Out-of-sample exchange rate predictability with Taylor rule fundamentals. Journal of International Economics. https://econpapers.repec.org/RePEc:eee:inecon:v:77:y:2009:i:2:p:167-180 (summary read)
- Moreira and Muir (2016). Volatility Managed Portfolios. https://doi.org/10.3386/w22208 (title and authors only)
- Moskowitz and Grinblatt (1999). Do Industries Explain Momentum?. The Journal of Finance. https://doi.org/10.1111/0022-1082.00146 (title and authors only)
- Moskowitz and others (2012). Time series momentum. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250 (summary read)
- Nagel (2011). Evaporating Liquidity. https://doi.org/10.3386/w17653 (title and authors only)
- Novy-Marx (2013). The other side of value: The gross profitability premium. Journal of Financial Economics. https://doi.org/10.1016/j.jfineco.2013.01.003 (title and authors only)
- Pan and Poteshman (2006). The Information in Option Volume for Future Stock Prices. The Review of Financial Studies. https://econpapers.repec.org/RePEc:oup:rfinst:v:19:y:2006:i:3:p:871-908 (summary read)
- Petajisto (2017). Inefficiencies in the Pricing of Exchange-Traded Funds. Financial Analysts Journal. https://doi.org/10.2469/faj.v73.n1.7 (title and authors only)
- Piazzesi and Swanson (2004). Futures Prices as Risk-adjusted Forecasts of Monetary Policy. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:10547 (summary read)
- Piotroski (2000). Value Investing: The Use of Historical Financial Statement Information to Separate Winners from Losers. Journal of Accounting Research. https://doi.org/10.2307/2672906 (title and authors only)
- Pontiff and Woodgate (2008). Share Issuance and Cross‐sectional Returns. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.2008.01335.x (title and authors only)
- Roon and others (2000). Hedging Pressure Effects in Futures Markets. The Journal of Finance. https://doi.org/10.1111/0022-1082.00253 (summary read)
- Saguillo and others (2025). Unravelling the Probabilistic Forest: Arbitrage in Prediction Markets. https://arxiv.org/abs/2508.03474 (summary read)
- Schmeling and others (2023). Crypto Carry. BIS Working Papers. https://www.bis.org/publ/work1087.htm (opened by an earlier round (research/signal-catalog-2026-12-08.md))
- Shleifer (1986). Do Demand Curves for Stocks Slope Down?. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.1986.tb04518.x (title and authors only)
- Sloan (1996). Do Stock Prices Fully Reflect Information in Accruals and Cash Flows About Future Earnings?. The Accounting Review. https://doi.org/10.2308/tar-9608042309 (title and authors only)
- Snowberg and Wolfers (2010). Explaining the Favorite-Longshot Bias: Is it Risk-Love or Misperceptions?. National Bureau of Economic Research, Inc. https://econpapers.repec.org/RePEc:nbr:nberwo:15923 (summary read)
- Tetlock (2007). Giving Content to Investor Sentiment: The Role of Media in the Stock Market. The Journal of Finance. https://doi.org/10.1111/j.1540-6261.2007.01232.x (title and authors only)
- Tuzun (2013). Are leveraged and inverse ETFs the new portfolio insurers?. Board of Governors of the Federal Reserve System (U.S.). https://econpapers.repec.org/RePEc:fip:fedgfe:2013-48 (summary read)
- Xing and others (2010). What Does the Individual Option Volatility Smirk Tell Us About Future Equity Returns?. Journal of Financial and Quantitative Analysis. https://econpapers.repec.org/RePEc:cup:jfinqa:v:45:y:2010:i:03:p:641-662_00 (summary read)
- Xu and Livshits (2018). The Anatomy of a Cryptocurrency Pump-and-Dump Scheme. https://arxiv.org/abs/1811.10109 (summary read)
- Zhu and Zhou (2009). Technical analysis: An asset allocation perspective on the use of moving averages. Journal of Financial Economics. https://econpapers.repec.org/RePEc:eee:jfinec:v:92:y:2009:i:3:p:519-544 (summary read)
- Ziobrowski and others (2011). Abnormal Returns From the Common Stock Investments of Members of the U.S. House of Representatives. Business and Politics. https://doi.org/10.2202/1469-3569.1308 (title and authors only)
