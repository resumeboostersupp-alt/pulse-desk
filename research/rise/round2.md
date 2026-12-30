# rise2: the second list of big rises, like stocks to set beside them, and a first look at what happened around them

Run on 2026-12-30 on the copy of the price history that round 1 took from the store (67 parts). The history was not read again. No outside host was asked, no Marketstack request was spent, nothing was written to the store.

## 1. The list of big rises, third version (rise2-a)

Entries: `2026-12-30-rise2-big-rises-list-v2` (replaced, used for nothing) and `2026-12-30-rise2-big-rises-list-v3`. Round 1's list stays as it was; made again through the changed program it comes out the same to the byte.

**Why there are two entries.** Version 2 compared our daily moves with Yahoo's within half a point. Stocks under a dollar are stored to the cent, so about 40 of them were wrongly called "an earlier company". I found this by reading its cuts, before anything was built on them. Version 3 allows for the rounding. Version 2 counted 16,153 main rises of today's companies, 460 of an earlier company, 125 not settled.

### The count

| Rises over SPY, main list | 1 session | 21 | 63 | 252 | 756 | All |
|---|---:|---:|---:|---:|---:|---:|
| **Today's company** | 8,355 | 5,093 | 1,951 | 726 | 161 | **16,286** |
| An earlier company under the ticker | 171 | 88 | 31 | 12 | 1 | 303 |
| Not settled which company | 65 | 43 | 15 | 3 | 0 | 126 |

Smaller and cheaper stocks: 19,866 of today's companies, 2,169 of an earlier one, 560 not settled. Round 1's main list had 16,846; 15,557 rows are the same in both. The rises that touch 2023 and 2024 stay closed and are only counted (4,048 main).

A "rise" here is a rise **over SPY**. In 13 of the 21-session rises on the main list the price itself fell, less than SPY did (Take-Two in March 2020).

### Which company is it?

Of 3,746 listings, 267 were cut at one or more dates.

| Why | Cuts |
|---|---:|
| Prices from before the company's own first trading day | 135 |
| The same, but the date alone does not settle it | 78 |
| A long gap with another company before it | 19 |
| A long gap, not settled | 68 |
| Another company's prices, by comparison with Yahoo's file | 13 |

The first trading day does not catch every case: when an older company took over a younger ticker, its first day is earlier than our history and looks harmless.

**Long gaps that are not a change of company** are left whole and named: 321 are outages of the store itself (10 or more listings missing the same stretch: 19 February to 26 March 2021, 9 April 2021 to 18 October 2022, 22 May to 9 June 2026), 55 are lost data (Yahoo traded through them), 253 could be a halt or lost data.

### Missing sessions

The history covers 3,771 trading days. The middle listing misses 3 of them; 400 listings miss none. 2026 is by far the worst: on 9 June 90% of listings have no price, on 10 June 87%, on 15 June 48%, on 4 June 40%, on 7 and 8 April about 18%. Every year is in `round2-list.json`.

What it does to the main list of today's companies:

| | Rises |
|---|---:|
| A missing session inside the window (so it was not watched on every day) | 335 |
| of those, the rise may have been reached earlier than the day given | 23 |
| Starts or ends on a day when most listings have no price | 3 |
| Moves that look like one session but span 2 to 10, day unknown: **kept off the list**, in a file of their own | 54 |

Windows are counted in trading days, so a missing day no longer makes a "21-session" rise longer than 21.

SPY itself misses five sessions of 2026 (7 and 8 April; 9, 10 and 15 June). They are filled with Yahoo's closes, which equal the store's to the cent on the days around them. No price was made up.

### Wrong prices

- A second source (Yahoo files kept from earlier rounds) covers 8,102 of the main rises. It took out 25 main and 45 smaller ones whose growth differed by more than 5%.
- Five listings have stretches of wrong closes in the middle of a good history (FTAI 148 days, RTX 147, LBTYB 24, ENGN 20, LION 20). Those days are refused.
- 30 listings had one split stored twice. It counts once.

### Checked by reading

**Who checked: an AI model (Claude), not a person.** It read each line of prices, volumes, splits and first trading days, with Yahoo's move beside it where held, and used what it knows of the companies. It looked nothing up.

**The random 200: 199 look right, 1 is wrong.** Orion Group (ORN), 756 sessions from February 2012, "up 5,307%": the store holds a 40-for-1 split on 21 December 2012, and the price as traded moved 7% that day, not 40-fold, so it never happened. Round 1 had 5 wrong in 200.

**All 63 main rises with a day of doubling or more and no second source** were read as well: 58 look right, 5 are wrong. Two are ORN again. Three are ConnectOne (CNOB) from 21 January 2014: one close stands at less than half the price of the days on both sides.

As registered, these stay on the list and are named here. After reading them I counted how many rises cross a split or spin-off whose stored factor the traded price does not bear out: 3 main (ORN twice, and LGND at its November 2022 spin-off) and 5 smaller, all ORN. So the known wrong ones left are 6 of 16,286. The next version should take them out; that rule was not registered here.

### Worked out twice

A second program, written separately in another language, made the cuts, the filled SPY days, the refused days and the rises again from the stored prices (`scripts/rise2-second.py`). All 16,715 main and 22,595 smaller rises are the same, with the same figures; none is only in one of them.


### What we do not know

- The sessions missing for most listings in 2026 are lost in the store. The repair is another round's (sig24). When it lands, this list has to be made again and will get a few more rises in April to June 2026.
- 42 listings have no Yahoo file, and the files start where Yahoo's kept span starts, so about half the main rises have no second source.
- Volume did not pass its check in round 1. It decides which rises are "main".
- Companies that failed or were bought are still missing.
- The full lists stay outside the repository.

## 2. Stocks like the ones that rose (rise2-b)

Entry: `2026-12-30-rise2-matched-controls-and-power`. Code: `src/lib/rise/like.ts`, `scripts/rise2-match.mjs`.

An event before a rise says little on its own. The question is whether the same event was just as common at stocks like it that did not rise. So each main rise now has up to five such stocks: same sector, traded in like amounts, with like daily swings before the start, on the same days, and with no big rise of their own then.

| Sessions | Main rises | With at least three like stocks | Share |
|---|---:|---:|---:|
| 1 | 8,355 | 7,767 | 93% |
| 21 | 5,093 | 4,815 | 95% |
| 63 | 1,951 | 1,836 | 94% |
| 252 | 726 | 650 | 90% |
| 756 | 161 | 118 | 73% |
| **All** | **16,286** | **15,186** | **93%** |

For 2,140 of them the limits had to be widened once to find three.

**How alike are they?** "Apart" is the gap in means over the usual spread; 0.1 or less counts as even.

| Known before the rise | Stocks that rose | Like stocks | Apart | |
|---|---:|---:|---:|---|
| Dollars traded a day (typical) | $17.5M | $17.8M | -0.01 | even |
| Days with a filing, 60 sessions before | 4.8 | 4.7 | 0.01 | even |
| Usual daily move | 4.9% | 4.2% | 0.30 | **not even** |
| Price then (typical) | $19.6 | $24.8 | -0.27 | **not even** |
| Gain over SPY, 21 sessions before | +2.1% | -1.8% | 0.15 | **not even** |
| Gain over SPY, 63 sessions before | +9.7% | -1.0% | 0.23 | **not even** |

So the stocks that rose were a bit wilder, cheaper and had already been rising. A later test on earlier gains or on swings cannot lean on this matching alone. The gain over the year before is left out of the table: one stock with a wrong stored price (RGC, up 18,000 times) carries its mean. It is in the counts file.

**The same code looks forward.** For an event, it picks stocks alike at the close before it that had no such event within 20 sessions either side. The first price one could get is the open of the session after the filing's. We hold no checked opens in this copy, so **no gain after any event was worked out**.

### Do we hold enough events to learn anything?

Measured on 20,000 stock-days drawn by lot, not on events: over 20 sessions a stock ends about 11.7 points away from the mean of its like stocks, either side; the wildest third 17.0 points.

| To see an average edge of | Events needed for one test | Shared over 30 kinds | Shared, wildest third |
|---|---:|---:|---:|
| 1 point | 1,066 | 2,158 | 4,591 |
| 2 points | 267 | 540 | 1,148 |
| 3 points | 119 | 240 | 511 |
| 5 points | 43 | 87 | 184 |

Stocks move more after an event than on a random day, so the last column is the safer one. Events held on main-list stocks, open years since 2019:

| Smallest edge we could see (last column) | Kinds of event, with the number held |
|---|---|
| 1 point | runs of insider forms 46,976; results 45,301; other news 39,777; stakes over 5% (passive) 27,281; change of chiefs 21,440; agreements 13,013; offering papers 7,752; activist stakes 5,193 |
| 2 points | charter changes 3,085; private share sales 1,647; deals closed 1,556; agreements ended 1,513 |
| 5 points | splits 251; listing notices 225 |
| **Too few for any of these** | small-company deals read 113; financings read 113; insider purchases read 53; halts 19; bankruptcies 5 |

This says what could be seen, not that there is an edge. The companies that failed are missing, which hurts bankruptcies and listing notices most.

## 3. What happened around the rises since 2019 (rise2-c)

Entry: `2026-12-30-rise2-events-at-rises-first-look`. Code: `src/lib/rise/events.ts`, `scripts/rise2-look.mjs`. **This looks back from rises only. It does not say how often a rise follows an event, and nothing here can feed a BUY.** Every event "happened with" the rise. No document was read, so "caused" is not used.

"With news" means results, an agreement, a deal, a change of chiefs, an activist stake or another 8-K news item on the days around the start. The like stocks are looked at on the same calendar days.

| Sessions | Rises compared | With news | Like stocks | Difference (95% range) | No event found | Like stocks |
|---|---:|---:|---:|---|---:|---:|
| 1 | 5,991 | **49%** | 12% | 37 points (32 to 43) | **46%** | 81% |
| 21 | 3,835 | 55% | 33% | 22 (19 to 25) | 33% | 50% |
| 63 | 1,447 | 63% | 33% | 30 (26 to 34) | 28% | 50% |
| 252 | 434 | 69% | 31% | 38 (32 to 43) | 24% | 52% |
| 756 | 9 | too few to say | | | | |

The rest had only routine papers (insider forms, passive stakes, offering papers, charter changes): 5% of one-session rises against 7% of like stocks.

**Read the first row; be careful with the others.** For longer rises the days looked at are picked from the stock's own path (its biggest day, its lowest close). A stock's biggest day tends to be its own news day, and the like stocks are judged on that day, not on their own biggest. That makes the difference look larger than it is.

**What stands out in one-session rises**

| Event on the day or the session before | Rises | Like stocks |
|---|---:|---:|
| Results | 38.2% | 7.0% |
| Other news (8-K 7.01, 8.01) | 17.7% | 4.3% |
| Agreement | 3.5% | 1.1% |
| Change of chiefs | 3.4% | 1.7% |
| Private share sale | 1.3% | 0.2% |
| Offering papers | 1.8% | 1.0% |
| Activist stake | 1.1% | 0.7% |
| Runs of insider forms | 3.9% | 3.9% |

- **Results are the one big thing we can see.** Taking results out, other news explains 6.5% of one-session rises against 2.1% of like stocks, and agreements 2.2% against 0.9%.
- **Runs of insider forms are no more common** at stocks that rose than at stocks like them, in any window.
- **By year** the share with news runs from 35% in 2020, when the whole market swung, to 75% in 2019.
- **Nearly half of the one-session rises have nothing on file.** 501 of those 2,759 fell on days when 20 or more main stocks jumped together (19 March and 9 November 2020 lead). Reading the names and days of 50 drawn by lot, I recognise drug approvals (Biogen, 7 June 2021), days when Chinese stocks jumped together, and foreign companies. Foreign companies report on form 6-K, which our store does not sort by kind, so their news reads as "nothing found".
- On longer rises, 27% to 28% of the gain came on days with news and the session after, which are 10% to 12% of the days.

**What I expected, and what came out:** 60% of one-session rises with news against 12%; it is 49% against 12%. Results 40% against 5%; they are 38% against 7%. A quarter with nothing found; it is 46%. For longer rises 75% against 45%; they are 55% to 69% against 31% to 33%.

Of the 13,026 main rises since 2019, 533 have days before our filing list for that company begins and 777 have no like stocks to compare; both are apart. The one-session shares were worked out again by a second program and agree to the last digit shown.

**Not in this look:** headlines, economic figures, dividends, drug approvals, Congress trades. They are not in the copy we worked from. The Fed's decision days we hold start in 2026; they are counted, not compared, because they are the same day for everyone.

The years before 2019: `research/rise/backfill-plan.md`.

## 4. Does Marketstack hold companies that are gone? (rise2-d: no)

The list holds only companies that trade today. A list without the ones that failed or were bought flatters every result.

The site's notes said Marketstack serves none of them. That rested on one name, Lehman Brothers, which left in 2008, so twenty more were asked.

**Result, run on the server on 2026-12-30 (23 requests): 1 of 20 full. The answer is no.** Marketstack is not a source for companies that are gone, and reading all of them is not worth planning. Days and counts: `round2-gone-test.json`.

| | Asked | Answered | Full |
|---|---:|---:|---:|
| Bought | 8 | 1 (Heinz) | 0 |
| Bankrupt | 8 | 2 (SunEdison, old Hertz) | 1 (SunEdison) |
| Taken off for a low price | 4 | 0 | 0 |
| All | 20 | 3 | 1 |

15 were refused (422) and 2 came back empty. Heinz and the old Hertz shares had every trading day, but their last day was five sessions after the one we had written down, and the rule allows one. The rule stays as it was. Counting them would make 3 of 20, still far under the 8 that would call for a second look. The three that answered gave no company name.

**The test:** 20 companies that left between 2012 and 2025. Eight were bought, eight went bankrupt, four were taken off for a low price. Five of the tickers were used again later. Their names, last days and the pass line were registered before anything was asked (`2026-12-30-rise2-gone-companies-price-test`).

**A company counts as full when** its daily prices run to its last day (one session either way), 19 of its last 20 sessions are there, no more than 1% of its days are missing, the name given is the right company, and the last price fits the price paid where that is known.

| Full, of 20 | What it means |
|---|---|
| 16 or more | Worth planning to read all of them |
| 8 to 15 | Only with a check of each name |
| 7 or fewer | Not a source for gone companies |

**Expected:** about 14. That was wrong: a name in the stored directory does not mean its prices are served.

**How it runs:** `/api/jobs?rise=gone-test` asks nothing. It shows the names, what the site already holds on them, and what reading every gone company would cost, as totals. Adding `&go=1` asks about 35 requests. The code stops at 80 over all runs, and at every limit the site already has. It keeps days, counts and names, never a price. It adds nothing to the price history.

**What it cannot say:** 20 well-known names do not show how well small ones are served.

## Changelog lines

- The list of big stock rises since 2011 no longer mixes in an earlier company that used the same ticker, so you can trust that a rise belongs to the company named.
- Big rises that cross a day with no stored price are now marked, so you can tell which ones we did not watch every day.
- You can now see how often news came with a big one-day rise since 2019, next to stocks like it that did not rise: 49% against 12%.
- You can now see how often we found nothing behind a big one-day rise: 46%, stated instead of guessed at.

## For the owner

| Question | Answer |
|---|---|
| Can I trust the list? | Mostly. An AI model read 200 at random: 1 was wrong. 6 known wrong ones remain among 16,286. |
| What came with the big one-day rises? | Company results in 38%. Some other company news in 11% more. Nothing we hold in 46%. |
| Does this tell me what to buy? | No. It looks back from rises. Whether a rise follows an event is the next question. |
| What is the biggest hole? | Companies that failed or were bought are not in the price history. Marketstack does not have them either: 1 of 20 asked came back full. |

**Requests:** none to Marketstack, and no outside site was opened. Web searches gave the last days of the 20 companies in section 4. On our own site: one filings status read, one refused call to a round 1 route that is not live yet, one database size read and 12 page views, all inside the agreed minutes. **Storage:** nothing written.

**Not verified:** a last day taken from a notice can be off (two of the three that answered ran five sessions longer). Round 1's live routes (`?rise=gone`, `?rise=years`) have not been run. Opens, highs and lows are unchecked. The matching was not worked out by a second program.
