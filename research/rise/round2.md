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
