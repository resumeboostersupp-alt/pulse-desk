# audit32: at what moment is each stored price really taken?

Register entries, in their own commit before the code: `2026-12-30-audit32-price-clock-rule`, `2026-12-30-audit32-currency-end-price`, `2026-12-30-audit32-coin-close-of-its-day`. No verdict, bar, date, claim or written row changes.

## The answer

- **Currencies: yes, the "close" is from the start of the day.** In the newest 60 days it lies at the day's own open 83 to 95 times in 100, by pair. The next day's open is the true end of the day.
- **No other kind the site stores does this.**
- **Was a call graded with a price from before it was made?** Two groups of running records would have been, and neither had a graded row: the currency page readings (begun on 2026-12-30) and the coin parts of three news tone records. Both are put right.
- **No judged answer turns.** One currency answer (open or close, 2026-12-02) said nothing either way, because the two prices it compared were the same price.

## 1. When a price dated D is taken

Kept charts to 2026-12-01, `scripts/audit32-clock.mjs`, result in `clock.json`. "At the open" means within 5% of the day's range of it; the middle series of each kind is given.

| Kind | Taken at | Site treated it as | At the open | How it is shown |
|---|---|---|---|---|
| Currencies (Yahoo) | Start of London day D | End of day D | 88 of 100 days | **Shown.** Since 2010 the close goes with the Fed's noon rate of the day before (correlation 0.69 to 0.79), hardly with its own day's (0.22 to 0.28). The next bar's open goes with its own day's (0.71 to 0.84) and not with the day before |
| Coins (Yahoo) | 24:00 UTC of D | Same, but some rows file it under the next day | 5 | **Shown.** 25 coins on 25,990 days: 0.06% from Coinbase's own close of that day, 2.3% from its open |
| Futures, metals | Settlement of D | 17:00 New York, or the evening | 5 | **End of day shown.** The exact minute **cannot be shown** from daily bars |
| Foreign indexes | End of the home session | Same | 5 | **End of day shown** (49 indexes, New York's among them). The minute cannot |
| US stocks (the control) | 16:00 New York | Same | 5 | **End of day shown** (3,887 stocks) |
| Funds priced once a day | One price a day | Same | says nothing | **Cannot be shown** from bars |
| `price_points` | The quote's own time | Same | - | Every half hour, kept for good; the second series for the live check |

`closes_daily` holds US stocks and funds only, so the fault never reached it.

**Not yet shown on the live store.** `/api/jobs?clock=closes` compares the stored closes of currencies, coins and futures with the site's own half-hour prices and names the hour each stood nearest. It gives distances only, never a direction.

## 2. Who uses such a price

| Reader | A price from before the call? | Now |
|---|---|---|
| Currency page readings, `src/lib/sig23/record.server.ts` | **Yes**, minutes to 20 hours | Put right |
| Coin and commodity page readings, same file | No | - |
| News tone on coins: `sentiment3-day.server.ts` `closesFor`, `sentiment7/live.server.ts` `closesFor`, `algo12/judges.server.ts` `closes` (the lean) | **Yes**, up to about 21 hours before the news stopped being counted | Put right |
| The same three on futures | Up to about 3 hours (settlement) | Rule kept, said beside the lean's verdict |
| Daily entry and exit levels, `ledger.server.ts:513`, currencies | Measured from the start of the day named; days that count begin after the write | Rule kept |
| Weekly ranges, `ranges.ts:305`, and next-day ranges, `conformal-assets.ts:84`, currencies | Laid around a price 24 to 48 hours old; history and grade do the same, so hits are not helped | Rule kept |
| Breakout record, `breakout-forward.server.ts:157`, and the coin and futures records that read its rows | Coins up to a day old, futures at settlement. Its own words say so | Rule kept |
| Coin development record, `crypto-dev.server.ts:371` | 0 to 6 days old, as registered | Rule kept |
| Swing size forecasts | No price is entered | - |
| Closes bench, `src/lib/buytest/closes.ts` | A currency call seen during a day would have been filled at its start; a commodity call after settlement at that settlement | New clock; the registered check keeps its own |
| Bets on an exchange rate, a metal, crude oil or gas | No: no bet of these gets a chance from a daily close | - |
| Bets on coins or the S&P 500: `bet-verdict.ts:59`, `bet-outside/outside.server.ts:193` | A coin reference can be 3 hours old, a dated outside chance up to 2 days. None is a currency | Not touched |
| Foreign indexes | No record grades one | - |
| US stocks | No | - |

## 3. What was put right

- **Currency readings.** Each row now keeps the end of the day (the next weekday's open) beside the close, from the same answer. Gains run from end to end. The reading itself still uses the close, as the page does. The first row or rows, written before this code, give no gain. The code refuses to work out any figure before 2027-12-31, so nothing had been read.
- **Coins in the news tone records.** "The close at D" is now looked up by the date stored with the close. Where the breakout rows lack that day (Fridays), the daily coin record of 2026-12-29 is used, which has the same source. By the calendar the first grade was due on 2027-01-05 (sentiment7) and 2027-01-13 (sentiment3). Coins on some Fridays before 2026-12-29 are left out as "no close".
- **The closes bench.** Currencies take the end of the day; commodities are stamped at 11:30 New York, before the earliest settlement.

## 4. The guard

The daily charts the site already reads for coins, futures, the 208 breakout stocks and funds, foreign indexes and currency pairs are looked at as they pass; no request is added. "When each daily close was taken" on the Data status page turns red when any market but a currency has a close from the start of its day.

- Exact equality of close and open is a poor test: in the newest 60 bars it held on only 2 to 13 of 100 currency days.
- Tried on 4,085 charts. It flags every one of 408 currency stretches of 60 days, and 2 of 85,594 others (two foreign companies' New York shares, 2016 and 2023). In the newest 60 bars it flags nothing but currencies.
- The bars were set on these same charts. Earlier versions flagged 49 stocks, then a coin and a rate future quoted in coarse steps. It has not been tried on charts it was not set on.

## 5. A refused paper stays first in line

The fault was in all four readers named, and in four more places. Each now sets aside what the SEC refuses with a 403. A 429, which is a limit and not one paper, sets nothing aside. The shared one-day pause is as before.

| Reader | Set aside |
|---|---|
| Small deals | The paper for good; a company's list; a whole day only after a second refusal, since it holds many papers |
| Small deals sample, phrase search | The filing, kept without papers; the phrase until its next turn |
| Insiders | The form for good; a company's list for a week |
| Fails to deliver | The file for three days, like a missing one |
| IPOs | The company until it files a new notice; a day after a second refusal |
| Filing history, company facts | The company for 30 days |

**Cost:** if the SEC refuses this server as a whole, one innocent paper a day is set aside.

## 6. What a visitor sees

On a currency's page, under its key figures, and under the currency table: "A currency's daily close is its price at the start of that day, not the end." It takes the place of other words, so neither page grew by a line.

## Left out on purpose

- **No rerun is proposed.** Asking the open-or-close question of currencies again has no meaning: the end of one day and the open of the next are the same price.
- **Currency ranges still lie around an older price** (rule kept). A record on the right clock would be a new entry with its own judge.
- `cheap-context.server.ts`, `revgrowth-history.server.ts` and `sec-check.server.ts` read the SEC in a fixed order and can have the same queue fault. They were seen, not mended.
- `src/lib/filings/` was not touched.

## Changelog lines

- fix: The record of what our currency pages say now counts gains from the end of a day. Yahoo's daily close of a currency is a price from the start of that day, so the first version would have used a price from before the page was read. Nothing had been worked out from it yet.
- fix: Our tests of news tone now grade coins on the close of the day itself. They could have taken the close from the day before the news. No row had been graded.
- data: The Data status page now checks at what moment each market's daily close was taken, and turns red if a market other than a currency shows a close from the start of its day.
- fix: When the SEC refuses one paper, our readers of small deals, insider trades, new listings and failed deliveries set it aside instead of stopping at it again every day.
- feature: Currency pages say that a currency's daily close is its price at the start of that day.
