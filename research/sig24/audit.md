# sig24: every strategy in the code, and how it is built

Audit only. No rule, page, verdict or bar is changed here. Licensed prices are quoted as totals only.

- `strategies.json`: every strategy of every market with its code, register entries, verdicts and where it is shown. Written by `scripts/sig24-strategies.mjs`.
- `verdicts.json`: how far each test's answer can be trusted (part b).
- `second/`: the second programs. Each was written from the register's words alone and shares no code with the site.

## Part a: the shown rules

### What was found

1. **No shown BUY, passed test or shown chance has a fault that changes it.** Each history that could be run again gave the published figures. Differences are listed below.
2. **The stored long price history lacks whole sessions.** Of 1,500 stocks, 92% have no 2026-06-09, 91% no 06-10, 63% no 06-15 and 34% no 06-04. SPY lacks five days of April and June and has a row for Christmas Day. The site's own charts hold these days, so the shown BUY is not touched. Our stock studies read this history. Taking the same days out of the stock BUY's test moved it from -0.93% to -0.84% against SPY and changed no verdict. The other studies were not run again. Register: 2026-12-30-sig24-price-history-missing-sessions.
3. **The big-move and squeeze chances were tested on one group and are shown for another.** The tests used every eligible stock, about 2,700 a day for the big move and 2,900 for the squeeze. The page gives a chance only to the 110 to 250 names its own board picked first. Whether the chances hold for picked names is what the forward records answer; the history does not.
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

- **Four stocks on 2026-12-28 (ITT, MTN, CXT, HCI)** read "watch" in the second program and nothing in the record. None is a BUY. Each sits a hair from a line: MTN's RSI is 29.6 against 30, and the MACD of the other three is within 0.05 of its signal line. A close that differed slightly that evening flips the mark. Likely, not proved: the closes read that evening are not kept.
- **Three swing names were recorded and not rebuilt (HMC, PAY, BFLY), two the other way (BRBR, GCT).** The first three come out at $17M to $18M a day against the $20M line, from only 5 to 10 of the 20 volumes needed, so the missing volumes explain them. BRBR and GCT pass every part here; with 5 of 20 volumes held, why the page left them out cannot be settled.
- **Opportunities: 516 recorded, 520 rebuilt, 514 in both.**

## Part b: how far each answer can be trusted

`verdicts.json` holds one call for each of the 448 strategy entries, with the reason and, where buys12 measured it, the size a fair test needs. Written by `scripts/sig24-verdicts.mjs`; the calls were read by hand. They change no verdict in the test ledger.

| Call | Tests |
|---|---|
| Fair test and failed | 81 |
| Not a fair test | 70 |
| Fragile pass | 31 |
| Pass that holds, but is about the size of a move, a range or a company's figures, not a profit | 22 |
| Untested: running, not run yet, or a record without a pass or fail | 244 |

Fifteen entries other rounds registered on the same day are placed too. Four are sig22's tests: following the BUY on currency pages was a fair test and failed; coins, commodities and the five coin rules were not, because only a very large lead would have shown (about 177 points a year on coins, 27 on commodities). The other eleven are corrections, checks and descriptions, not strategies.

**No pass in the register is a proven way to make money.** The passes that hold say how far a price may move, not which way.

"Fair" here means no known fault that decides the answer, and one of these: a good chance of seeing a lead of half a point per 20 sessions, enough settled bets, or a result clearly behind. A smaller lead could still be there.

### For the owner: what a fair test could still teach, best first

| # | Idea | What we saw | Why it is not settled | What a fair test needs |
|---|---|---|---|---|
| 1 | Likely laggards: stocks to avoid, or sell short | Sold short they made 4.3% against SPY over 120 days (t 3.5), and 0.8% a month in an earlier test (t 2.1). Nothing over 20 days | 9 separate stretches; it was the best of many tries; the cost of borrowing is assumed | About 12 stretches of 120 days, 6 years in all. The live record is running: leave it alone |
| 2 | Strong industries keep going | +0.45% and +0.39% a month after costs in the two halves (t 3.2 and 2.6) | Thrown out by a check now known to be faulty. But since 2006 only +0.14% a month (t 0.6), and nothing on real sector funds | New data only: other countries' industries, or a live record. The old years are used up |
| 3 | Trend following on futures | Commodity funds +7% a year (t 1.6) | Three small groups. The published rule spreads over about 60 markets | Futures prices free of contract changes, for 20 or more markets. We hold none |
| 4 | A fixed list of 20 strong stocks | +1.25% a month over the average stock (t 2.0) | Failed companies are missing, which helps exactly this rule. 13% chance to see half a point | Lists of stocks as they stood, with the failed ones |
| 5 | Companies that file late | 1.9% behind SPY over 60 days and 3.0% over 120 (t 2.5 each) | 16 separate stretches at 120 days | About 21, 10 years in all |
| 6 | The Best buys formula | Its top ten gained 3.1% over 20 days (t 2.4) | 45 overlapping dates, 12 separate; 3 of 11 attacks broke it | A live record. It is running |
| 7 | Holding currencies that pay more interest | +0.32% a month to 2012 (t 1.6), +0.07% since (t 0.6) | Nine currencies, and interest was worked out from policy rates, not paid | Real overnight interest and 20 or more currencies |
| 8 | Strong coins keep going | +0.32% a week in the later years (t 1.1) | Dead coins are missing; fewer than 12 coins in most early weeks | Prices of coins that were delisted |
| 9 | After an earnings surprise | A 5% jump: 1.1% behind SPY in 20 days (t -2.9). The rule on surprises had two stretches | The long record with failed companies found no lead for the published version | Analysts' estimates as they stood before each report |
| 10 | Stocks where option traders buy protection | One of four cells passed | Two years; gone after the correction | About 6 years. The live record is running |

Not worth another try: averages, new highs, squeezes that break upward, copying Congress, the turn of the month, dividend rises, and sub-groups of the BUY. Each had a fair chance and failed.

### What the pages should tell visitors

The first two change nothing about the figures. They say which group a figure was tested on.

| Page | Says now | What a visitor should be told |
|---|---|---|
| Explosive, chance of a 25% move | "Size test passed on history, live check pending" | "This chance was tested on about 2,900 stocks a day. The stocks here were picked first because they already look unusual, and we do not yet know if the chance holds for picked stocks. The live record, judged by 2027-12-31 at the latest, will say. It is a chance of a big move up or down, not of a rise." |
| Explosive, squeeze watch | "Forecast" with a chance, "passed" | "Tested on every eligible stock, shown for about 250 picked ones. We do not yet know if it holds for them. Against stocks that swing as much, the likeliest squeezes did no better." |
| Swing, the five setups | "Watching, untested: this family showed no edge after costs on history" | Keep that, and add: "The test took every stock with $20 million a day traded and a year of prices. This list takes companies worth $1 billion or more, on a three-month chart. The rules are the same; the group is not." |

### The 25 kinds of strategy for stocks, funds and other markets

How each is built. "At the signal's close" means the test bought at the price that made the signal, which nobody can quite do; "next close" is a price anyone could get.

| Kind | Published rule | Ours | Bought at | Cost a round trip | Failed companies in? |
|---|---|---|---|---|---|
| Trend and averages | 12-month trend on about 60 futures (Moskowitz and others 2012) | Averages on single stocks; 12-month trend on 7 currencies, 3 funds, 2 coins | Signal's close | 0.05% to 1% | Yes for one long record, else no |
| Strength against others | Best tenth of the past year, skipping a month (Jegadeesh and Titman 1993) | The same on stocks; industries; coins by the week | Signal's close | 0.1% to 0.5% | Yes for the long records |
| New highs and breakouts | Near the 52-week high (George and Hwang 2004) | The same, and highs of 20, 50 and 63 days on heavy volume, which are chart rules without a paper | Both | 0.5% | Long record yes, chart rules no |
| Tight range, then a break | Bollinger's bands; no academic test | Four versions, see Duplicates | Next close | 0.5% | No |
| Dips in an uptrend | Connors' 2-day RSI under 10 | The same; funds also by distance under the average | Next close | 0.5%; funds before costs | No |
| Fallen stocks bounce | Last month's losers (Jegadeesh 1990) | The same by month; a 5-day version against SPY | Signal's close; 5-day at next close | 0.1%; 0.5% | No |
| Long-run rebound | Losers of 3 to 5 years | Years two and three back, stocks only | Signal's close | 0.1% | No |
| Calm stocks | Lowest swings (Blitz and van Vliet 2007) | The same | Signal's close | 0.1%; long record before costs | Long record yes |
| Size by calmness | Less after wild months (Moreira and Muir 2017) | The same, at most 1.5 times | Next close | 0.1% to 0.2% | Whole market, yes |
| Calendar | Turn of month, holidays, January | The same | Known ahead | None taken | Whole market, yes |
| After extreme days | Bounce after big falls | Rank in ten years of days | Signal's close | None taken | Whole market, yes |
| One market leads another | Industries lead (Hong and others 2007) | Ten pairs into SPY | Signal's close | None taken | Not needed |
| Interest and carry | High against low interest currencies (Lustig and others 2011) | Nine currencies, spot plus policy rates | Month end | 0.1% | Not needed |
| Short sellers and big traders | Days to cover, low short interest | The same; futures traders by the week | Signal's close or next | 0.5%; borrowing not charged | Long record yes |
| Options | Dear calls, cheap protection | The same by month; our own call and put volume lean over 2 years | Next close for our own | 0.5% | Long record yes |
| Company accounts | Piotroski's score, taxes, sales surprise | The same; and sales speeding up from filings | Signal's close | 0.5% times what changes | Long record yes |
| Earnings | Surprise and drift (Bernard and Thomas 1989) | The same; and a 5% jump on the day, which is not the published rule | Close of the first day it was public | 0.5% to 1% | Long record yes |
| Corporate events | Splits, share sales, dividend rises, late notices | The same | Close of the first day it was public | 0.5% to 1% | No |
| Insiders and Congress | Unusual insider buys (Cohen and others 2012) | Two or more insiders in 30 days; Congress from the day after disclosure | First public close; next close | 0.2% to 1% | No |
| News and mood | Many, mostly weekly | Own headline scores and mood gauges | Next close | Varies | No |
| Volume and flows | High-volume days (Gervais and others 2001) | The same on funds; bitcoin fund flows | Next close | 0.1% | Not needed for funds |
| Supply shortages | No standard rule | Our own shortage scores | Next close | 0.4% | Not needed |
| Our own models | None | Winners and losers model, picks engine, ranker | Signal's close | 0.5% to 1% | No |
| The BUY itself | None: our own mix of common indicators | See part a | Signal's close; the next close was also tried and does no better | 0.5% to 1% | No |
| How to buy or sell | Wait for a price, sell at a gain | The same | Next open or close | 0.5% | No |

What each showed. "Separate tries" is the number of stretches that do not overlap in the largest test, in the half that decides.

| Kind | Years | Separate tries | How often it trades | Against | Best honest reading | What a page shows because of it | Call |
|---|---|---|---|---|---|---|---|
| Trend and averages | 2001 on | 150 | 9 in 10 names change a month | SPY | -0.46% a month (t -1.3) | A condition in the BUY; no claim | Failed for stocks; not fair for futures |
| Strength against others | 2001 on | 150 | 4 in 10 a month | SPY | -0.21% a month (t -1.2) | A condition in the BUY | Failed; industries not fair |
| New highs and breakouts | 2001 on | 150 | 4 in 10 a month | SPY | -0.50% a month (t -2.7) | Strict BUY's 5% rule; Under $10 breakout chance | Failed; Under $10 fragile |
| Tight range, then a break | 2021-2026 | 51 | Held 10 to 15 days | SPY | -0.83% a trade (t -2.5) | "Watching" on Swing | Failed |
| Dips in an uptrend | 1950-2026 | 339 | A few a year a fund | Other uptrend days | +0.48% before costs (t 1.9) | "Watching" on Swing | Failed, closest of all |
| Fallen stocks bounce | 2004-2026 | 137 | Monthly | Average stock | +1.8% a month (t 1.5) | Nothing | Fragile: missing failures flatter it most |
| Long-run rebound | 2004-2026 | 137 | Slow | Average stock | +2.9% a month (t 2.3) | Nothing | Fragile, same reason |
| Calm stocks | 1963-2025 | 378 | Slow | SPY, same risk | +0.25% a month before costs (t 2.0) | Nothing | Failed, close |
| Size by calmness | 1927-2025 | About 590 months | Monthly | Owning less | No lead (t 0.9, 0.0) | Nothing | Failed |
| Calendar | 1926-2026 | 189 | Known days | Other days | +0.13% a holiday eve (t 2.0) | History page | Fragile |
| After extreme days | 1926-2026 | 35 to 103 | Rare | Usual days | 3 of 30 checks passed | History page | Fragile |
| One market leads another | Up to 1993-2026 | 1,704 | Daily | SPY's usual day | 0.05% (t 0.8) | Nothing | Failed |
| Interest and carry | 1999-2025 | About 156 months | Monthly | Zero | +0.07% a month (t 0.6) | Nothing | Not fair |
| Short sellers and big traders | 2001 on | 150 | 2 in 10 a month | SPY | -0.32% a month (t -1.6) | Squeeze chances | Failed as a BUY; the chance is fragile |
| Options | 2001 on; ours 2 years | 132; 47 | 9 in 10 a month | SPY | -0.47% a month (t -1.3) | A line on Today's board | Failed; our lean fragile |
| Company accounts | 2001 on | 150 | 1 to 4 in 10 a month | SPY | -0.09% a month (t -0.5) | Quality marks on Undervalued | Failed |
| Earnings | 2001 on | 150 | 4 in 10 a month | SPY | +0.03% a month (t 0.1) | Size of the move only | Failed |
| Corporate events | 2007-2026, by event | 20 to 81 | By event | SPY | Late notice: -0.41% (t -0.6) | Dates only | Not fair for most; dividends failed |
| Insiders and Congress | 2022-2026 for Congress | 59 | By filing | SPY | -0.32% in 20 days (t -1.5) | "Copying disclosed buys has not beaten the market" | Failed |
| News and mood | Varies | Few | Daily to weekly | Usual days | 1 of 36 cells | Mood words, no side | Fragile or running |
| Volume and flows | 2006-2026 for funds | Months | 20 days | Usual weight | No lead | Nothing | Failed; bitcoin flows not fair |
| Supply shortages | About 9 years | 465 weeks | Weekly | Usual weeks | Wrong way (t -3.0) | Shortage page, no side | Failed |
| Our own models | To 2026 | 323 | 5 or 20 days | Top less bottom | -0.47% in 5 days (t -1.8) | "Not a proven edge" band, likely laggard | Not fair at 20 days, failed at 5 |
| The BUY itself | 2020-2026 | 61 | 20 days | SPY | -0.26% (t -0.7) | "Leans up, not a proven edge" | Failed |
| How to buy or sell | 2001-2026 | 50 | By trade | Holding | Selling at +20%: -6.1% (t -2.6) | Plain words only | Failed |

### Same idea, built more than once

| Idea | Versions | Which is right |
|---|---|---|
| **Cost of the same trade** | The older rule's live record charges 0.2% (0.5% under $5) for the main list, and 0.5% (1% under $5) for the wide list. Undervalued charges 0.4%, Under $10 0.5% (1% under $2), the models up to 1% by dollars traded. The page's own cost line says 2% under $5, 1% to $10, 0.3% above | Each is as registered, so none is a fault. But one rule is judged at two costs. The one by dollars traded (`learn2.ts costRT`) is the most sensible. Nothing measures the true cost |
| Tight range | Swing: narrowest band of 5 days in the lowest fifth of 250 days. Swing two: also a tested ceiling and shrinking ranges. The squeeze page's own test. sig21: lowest of about 125 days | sig21's is nearest to Bollinger's own six months. All four failed, so it does not matter |
| Near the high | 252 trading days in the BUY; 365 calendar days in the watch mark; 12 month-ends in the long test | 252 days, as published. Under 0.01 points apart |
| Average of 200 days or 10 months | Days in the BUY, months in the long tests | Same thing; monthly trades less |
| RSI | Wilder's in the BUY; plain two-day in Swing | Both right for their rule |
| Earnings drift | Published surprise; percent surprise; 5% jump; gap at large companies | The published surprise |
| Squeeze | First version, second, rebuilt, third, combined | The second. The later ones add almost nothing |
| Under $10 breakout | The jump test, the day-after test, the test against equally jumpy stocks | The last: it is the one that asks the right question |
| Fitting a chance | At least nine copies of the same fitting code in `src/lib` | explosive4's and algo1's halve a step that overshoots. My own copy without that never settled on explosive4's rows. squeeze-v2, explosive-v2, coin drivers and the winners and losers model take full steps. squeeze-v2 settles (my second program agrees). The others were not checked. A fit that did not settle would show up as a failed history test, so no pass is in doubt |

### Strategies without a test of their own

Five are used or shown without an entry of their own (`withoutEntry` in `strategies.json`), and four entries have no code left to find: commodity producers the next day, index yield ranges, forward size companions, and the third outside-forecast mix.

### Decisions for the owner

1. **One cost for one trade.** Print every judged stock result at a single cost, by dollars traded, beside its registered one. My advice: yes. It changes no verdict.
2. **Buy lists of stocks as they stood, with failed companies?** Ideas 4 and 1 cannot be settled without them. We hold none that cover the years these ideas need. Whether a free source does was not looked into here.
3. **Leave the running records alone.** Ideas 1, 6 and 10 are being answered now, and starting again would throw those days away. My advice: yes.

## Part c: faults in the stored long price history

### What is wrong, and why

| Fault | How much | Cause |
|---|---|---|
| Sessions missing | 8,597 of 10,087 US listings lack at least one; 135,969 listing-days in all. 24 single sessions, and five longer stretches that begin and end on the same days for many listings | The provider's answer left them out, or sent them without a close. The answer was stored as it came and never compared with the exchange calendar. Newer daily rows are added only after the last stored day, so a hole could never fill |
| The longest shared stretches | 2026-05-26 to 06-08: 1,724 listings. 2021-04-12 to 2022-10-17: 220. 2021-02-22 to 03-25: 207. 2025-05-06 to 05-14: 36. 2025-06-20 to 07-25: 35 | The same. No halt starts and ends on the same day for hundreds of listings. Many of the 2021 ones are closed-end funds |
| Another listing's prices | RTX and FTAI, 148 days each from 2026-02-25. In others (WEX, AMX, BIOX) the export's own checks dropped such days and left gaps | From that date the provider's history answers held rows of other markets under one ticker. The reader kept the last row of a day and read neither exchange nor currency. Neither was stored, so which exchange it was cannot be proved |
| False steps at a change of share basis | Mostly on 2025-05-08 and 2026-01-02 (31 listings each); PANW on 2016-01-04 and 2020-01-02 | The provider's rows change basis on those days; the step is the product of the splits that came later |

Compared with the project's own Yahoo charts (3,779 listings, 4.2 million days). Days more than 2% apart, by shape:

| Shape | Listings | Days |
|---|---|---|
| A later split factor explains it | 78 | 35,314 |
| A steady gap under 35% (spin-offs and special dividends would look like this) | 60 | 9,539 |
| Larger, and no stored split explains it | 33 | 7,597 |
| One to three days | 332 | 6,877 |
| The 2026 stretch | 7 | 404 |

The other 6,308 listings have no second chart on this disk. The count over the whole store comes from the dry run, which compares with the site's own daily closes.

### Who reads it

- **Pages:** the older part of a stock's "Max" chart and the Marketstack explorer (both put right in c1), and the closes copied into the Screener's packs.
- **Live rules and daily jobs:** no shown BUY, chance or laggard list was found using a wrong close. The daily rows since 2026-12-11 were compared: 8,575 closes of 1,908 stocks, none more than 2% off.
- **Scored studies that read the export:** 2026-12-14-catalysts5 precursors and setup-lift; learn1 a1 and a2; learn2 (three); learn3 (three); learn5 (three); tabs20 price screen; learn6 (two); learn7 quality-value; learn8 (three); ratings5 edge-family; ratings6 (two); buys1 (three); buys2 revenue acceleration; buys3 (three); buys4 (two); buys5 filing-day shift; buys11 (three); buys13 (two); possibly sig21's empty-cells batch (not checked).
- **Behind a shown rule or a pass:** buys1's strict BUY, learn2's likely laggard, learn8's fair ties. These are run again (2026-12-30-sig24-missing-sessions-reread and -repairs-reread): as stored, with the 24 sessions, and with the wider repair.

### The three studies run again

No verdict changes (Actions run 52702169918; register 2026-12-30-sig24-reread-result). Scored figures stay as they are.

| Study | Scored | As stored now | 24 sessions back | Wider repair |
|---|---|---|---|---|
| Strict BUY against equally tradable stocks, t (bar: 2) | 2.03 | 1.99 | **1.73** | **1.73** |
| Strict BUY against SPY after costs, t | -0.68 | -0.70 | -0.94 | -0.94 |
| Best-buy order with fair ties, 20 sessions, t | 2.41, holds | 2.42, holds | 2.19, holds | 2.20, holds |
| The same, 60 sessions, t | 1.28, does not | 1.28, does not | 1.65, does not | 1.65, does not |
| Best-buy formula: break rules that broke it, of 11 | 3 | 3 | 6 | 6 |
| Likely laggard: arms that pass | the four SELL arms | the same | the same | the same |

The strict BUY did not pass before and does not now. But its lead over equally tradable stocks is no longer clear of chance.

Every shown sentence that says or implies that lead:

| Where | Now |
|---|---|
| `src/lib/buys1/truth-table.ts`, `strictNote`: the "Stock BUYs on every page" row of the truth table | Prints the scored figure, then says it is not clear of chance and gives the new one |
| `src/lib/buys1/words.ts`, `strictLedger`: the Tests list and Proof | The same |
| `src/lib/changelog.ts`, the dated line "A stricter stock BUY is now recorded in the background" | Kept as history; a new dated line corrects it |

The truth table's row also sets the BUY's hit rate beside that of stocks as easy to trade; the note stands in the same row. The Signal card, Screener, Opportunities, Best buys and Today do not make the claim: they say the rule trailed SPY.

### What the repair touches, and what reads it

- **`history-fills`** writes to a table of its own. The stored history is not changed. Only the study export reads that table, and only after `history-fills-on`. No page, live rule, daily job or running test reads it. A study run after that reads the repaired prices.
- **`history-fills-screener`** changes closes inside the Screener's packs, for listings whose pack took closes from Marketstack, and only for days up to 2026-12-10. The running tests label names from these packs, but every recorded session is on or after 2026-12-15, so no grade can move. A corrected close can change a later day's reading of such a stock. The Screener's older-rule record leaves these listings out. The strict BUY's forward record does not: it reads the 52-week high from these packs (`nearHighs`, `src/lib/buys1/strict.server.ts`), so a corrected close can change who is on a list written afterwards. That record writes its first session in January 2027, so a run before then changes no recorded list. The Opportunities, Best buys and formula records may hold such names too; lists already written stay as written.

### What stops it happening again

- A new history answer is compared with the exchange calendar as it is stored, and what it lacks is written down.
- Rows in another currency are refused. Of two rows for one day, the one from the exchange most rows name is kept. Exchange and currency are now stored.
- The health page has four new amber lines, which name the session or the listing: sessions missing from 1% of histories, sessions missing from the daily rows of the most traded names, histories that came with another market's rows, and closes that disagree with the site's own.

### The repair (off when deployed)

1. **Missing sessions** come from prices the site already holds, and only where that store and the history agree within 0.2% on both sides of the hole. Each row keeps its source.
2. **Another listing's prices** are replaced by the site's own stored close only when the two agree within 0.2% on a day before and a day after, no split lies between, and ours is the rougher path between those days. The old close is kept.
3. **The Screener's packs** are cleaned the same way, by a separate run, for days up to 2026-12-10. Later wrong days are counted only.
4. **False steps are not repaired.** Rescaling by the split product put 7,773 days right and made 3,210 wrong. Charts already start after such a step. The study export still holds them.

Nothing is worked out or interpolated. Each run has a name and can be taken back. The study export reads the repair only once its switch is on.

**Marketstack requests, not made:** at most 1,394 for the holes before 2026 (one a listing; 1,358 with a hole before 2025 and 36 with one in 2025), less what the site's own stores fill. For 2026 about 100 is a guess from a sample; the dry run gives the number. The provider left these days out once and may again, so ask for three listings first (SPY, one closed-end fund, one newer fund).

## Changelog lines

- The Data health page now names any market day missing from the stored price history, and any stock whose stored closes disagree with our own. (kind: data)
- A correction to an earlier note: we said the stricter stock BUY did better than equally tradable stocks on past dates. With missing price days put back, that lead is not clear of chance. It still trailed SPY after costs, and its rating is unchanged. (kind: fix)

## After deploy

- Migration 0369 (new tables, and two empty columns on the daily rows; no stored row changes).
- `history-fills&dry=1`, following `next`, until it is null. Then `history-fills-screener&dry=1` the same way. Both only count.
- If the counts look right: `history-fills&run=sig24-1`, `history-fills-check`, `history-fills-on`; and `history-fills-screener&run=sig24-1`.
- To take it back: `history-fills-off`, `history-fills-undo&run=sig24-1`, `history-fills-screener-undo&run=sig24-1`.

## Not verified

- The big-move and squeeze chances of a finished day (their inputs are not kept).
- Fund readings of any day (not kept). The function is the older rule's own.
- Coin, commodity and currency readings of a finished day.
- The gap swing setup of a finished day.
- The missing sessions' effect on the studies listed in part c that were not run again.
- The number of wrong closes in the whole store and in the Screener's packs: the dry runs give it.
- That the site's own stores hold the ten sessions of 2026-05-26 to 06-08 for all 1,724 listings. In the kept charts 130 of 132 were filled.
- Bets, Weather, Props, NFL and Bitcoin 15-minute chances: listed and judged, but no second program was written here.
- Part b's calls rest on the stored entries and results. Only the shown rules, industry strength and its false-pass check were run again.
- The squeeze's +25% chance on the page now comes from its third version; the second program followed the second version.
- What the papers say comes from the register's own notes and general knowledge. No paper was opened.
- For news, volume and event ideas the number of separate tries is not worked out where the table gives no number.
- Whether the other copies of the fitting code settle on their real rows.

## Skipped as low value

- A planted cost mistake for rules that charge no cost.
- A second program for passes that are ranges or sizes of moves (explosive and squeeze were done).
- A call on tests that are still running: their own judge dates settle them.
