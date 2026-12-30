# sig24: every strategy in the code, and how it is built

Audit only. No rule, page, verdict or bar is changed here. Licensed prices are quoted as totals only.

- `strategies.json`: every strategy of every market with its code, register entries, verdicts and where it is shown. Written by `scripts/sig24-strategies.mjs`.
- `second/`: the second programs. Each was written from the register's words alone and shares no code with the site.

## Part a: the shown rules

### What was found

1. **No shown BUY, passed test or shown chance has a fault that changes it.** Each history that could be run again gave the published figures. Differences are listed below.
2. **The stored long price history lacks whole sessions.** Of 1,500 stocks, 92% have no 2026-06-09, 91% no 06-10, 63% no 06-15 and 34% no 06-04. SPY lacks five days of April and June and has a row for Christmas Day. The site's own charts hold these days, so the shown BUY is not touched. Our stock studies read this history. Taking the same days out of the stock BUY's test moved it from -0.93% to -0.84% against SPY and changed no verdict. The other studies were not run again. Register: 2026-12-30-sig24-price-history-missing-sessions.
3. **The big-move and squeeze chances were tested on one group and are shown for another.** The tests used every eligible stock, about 2,900 a day. The page gives a chance only to the 110 to 250 names its own board picked first. Whether the chances hold for picked names is what the forward records answer; the history does not.
4. **The swing list is not the swing test.** The test took every listing with $20M a day and 254 days of prices. The page reads companies of $1B and more on a three-month chart (64 days are enough). The five rules themselves are the same.
5. **The records keep too little to work some days out again.** Fund readings are not kept at all. The big-move and squeeze records keep the chance but not its inputs. A later audit cannot check those days.
6. **Commodity, coin and currency days could not be rebuilt**: the prices on this disk end on 2026-12-04 and their records start on 2026-12-16. sig22 rebuilt their histories with a second program and found the same figures; they did not pass in any market.

### Words against code

"Same" means the code does what the entry says, at the edges too. All rules read the close of a finished day, and all average days are trading days unless marked.

| Shown rule | In words | As coded | Prices | Cost and side |
|---|---|---|---|---|
| Stock BUY, older rule (also Opportunities, funds) | 210 closes or more; close above the 50-day average, itself above the 200-day; MACD 12/26 above its 9-day signal line; RSI 14 from 40 to 70, both ends in; 91 calendar days' return above SPY's | Same. The page also refuses a stock that jumped more than 3 times on its newest close, which is a later register rule | Adjusted for splits | Shown as a reading; tested with 0.5% a round trip, long only |
| Stock BUY, today's (strict) | The older rule on a strong reading; $5 or more; middle day of the last 20 trades $20M or more; not a likely laggard; within 5% of the highest close of 252 sessions; SPY above its 200-day average; one share class a company | Same. The highest close is taken over 252 sessions; the watch mark beside it uses 365 calendar days. Swapping them moves the result by less than 0.01 points | Adjusted for splits | 0.5%, long only |
| Coins, commodities, currencies | The older rule without SPY's part where no benchmark fits | Same function as the stock rule | Contract closes and spot | Tested by sig22 with each market's own cost |
| Under $10, breakout | $1 to under $10; $1M a day over 20 days; the day's dollars 3 times that average or more; highest close of 63 sessions; not counted again for 20 | Same. "3 times or more" and "at least the highest" are inclusive | As traded on the page since tests2, adjusted in the test | No cost: it counts jumps of 30% in 20 days, it is not a trade |
| Under $10, strongest run | Top tenth by 20-day return of the same group; not counted again for 20 | Same. The tenth is rounded down; ties go by symbol | As above | As above |
| Explosive chance | Chance of a close 25% away, either way, in 10 days, from 20 inputs. A row is used for learning only after its window plus 5 days have ended | Same. Short interest counts from the 8th session after its date | Adjusted | A chance, no side |
| Squeeze chances | Days to cover ranked within the day, and ten yes/no signs. Chances of +10% in 5, +25% in 10, +50% in 20 and -10% in 5 days | Same, with one step the entry does not say: the 12 months of learning are counted by the longest window for every target, so the short ones start one month later than they could | Adjusted | A chance, both sides |
| Swing, five setups | Pullback, tight-range break, gap, fall behind SPY, leader; in at the next close; out at 2 average ranges down, 3 up, or after 5 to 20 days | Same rules; the group differs (finding 4) | Adjusted | 0.5%, long only |
| Undervalued | Five yields ranked within the sector, or in all when it has fewer than 10 others; a third for the stock's own past; 5 points for the BUY reading; weak balance sheets last | Same | Newest close, latest filed figures | A score, no trade |
| Opportunities, Best buys | Older rule says up; one point each for a cheap score and two insider buyers; tradable first; then dollars a day | Same | As the older rule | An order, no trade |

Missing days: no rule fills a gap. A rule that lacks a day it needs gives no reading. Ties are settled by symbol.

### Second programs against the published figures

| Rule | Same rows, second program | Published | Planted mistakes |
|---|---|---|---|
| Stock BUY history, kept charts | 570,053 readings, all the same. Older rule -1.09% against SPY (t -3.5), strict -0.93% (t -2.6) | The site's own code on the same charts: the same to six decimals. The published study used another price store | A day ahead, one day short, no cost, flipped sign: all caught |
| Stock BUY on 2026-12-28 | Older rule 520 of 520, sells 71 of 71, strict 47 of 47 | The day's record | One day short, flipped sign: caught |
| Swing history | 81,592, 8,325, 3,753, 8,011 and 8,829 trades, all five exact; t within 0.03 | Exact | All four caught |
| Swing on 2026-12-28 | 51 of 54 rebuilt; the gap setup was not (it needs opens) | The day's record | One day short, a day ahead, flipped sign: caught |
| Under $10 history | Counts, jumps and averages exact for both arms and both halves; z within 0.6 (it is drawn at random) | Exact | A day ahead, one day short, flipped sign: caught (the rule has no cost) |
| Under $10 on 2026-12-15 and 12-16 | Breakouts 5 of 5; every strongest-run name with prices has the recorded return to 4 digits | The day's record | Not planted on the day |
| Squeeze history | 322,646 rows. Gain over the first version, months counted as the site does: 0.000566, 0.000303, 0.000104, 0.000805 (counted by each window: 0.00054, 0.000298, 0.000104, 0.000799) | 322,641 rows. 0.000561, 0.000306, 0.000103, 0.000809. Same three passes and the same one that did not | A day ahead and flipped sign: caught clearly. One day short moves the figures by 0.000004 at most, less than the gap to the published ones: NOT caught by the totals |
| Explosive history | 305,279 rows; 113,145 judged, 5,706 big moves; error 0.041885; AUC 0.8613; top tenth 23.1% | 305,274; the same 113,145 and 5,706; 0.041891; 0.8613; 23.0% | A day ahead (AUC 0.873), half the days for the swing size (0.859), swings turned round (0.836): all caught |
| Undervalued on 2026-12-28 | 2,221 stocks: no score more than 0.15 apart; top fifth 444 of 445 | The page's own rows | Cheap and dear swapped: caught |
| Opportunities, Best buys, same day | 514 of 516; the first ten the same in both lists, in order | The day's record | Agreement counted against: caught |

Two faults were in the second programs, not in the site: the first Explosive run had a solver that never settled (AUC 0.49; recent swings alone gave 0.82 on the same rows, which showed the rows were right), and an early swing run counted missing volumes as zero.

### Differences left open

- **Four stocks on 2026-12-28 (ITT, MTN, CXT, HCI)** read "watch" in one program and nothing in the other. None is a BUY. Not explained.
- **Three swing names were recorded and not rebuilt (HMC, PAY, BFLY), two the other way (BRBR, GCT).** Their newest volumes are not kept, so the $20M line is the likely cause. Not confirmed.
- **Opportunities: 516 recorded, 520 rebuilt, 514 in both.**

## Changelog lines

- None for part a: no page changed.

## After deploy

- Nothing to switch on. The register gains one correction entry.

## Not verified

- The big-move and squeeze chances of a finished day (their inputs are not kept).
- Fund readings of any day (not kept). The function is the older rule's own.
- Coin, commodity and currency readings of a finished day.
- The gap swing setup of a finished day.
- The missing sessions' effect on any study but the stock BUY's.
- Bets, Weather, Props, NFL and Bitcoin 15-minute chances: listed and judged, but no second program was written here.

## Skipped as low value

- A planted cost mistake for rules that charge no cost.
- The cause of the four watch marks.
