# sent4: fear and big traders' bets, market by market

Fourth sentiment round, covering rounds 14 and 15 of the program. Registered first and alone as `2026-12-31-sent4-fear-and-positions-by-market`. No source was asked, nothing is stored, no price after a reading was read, and nothing here feeds a BUY, a lean or a score.

## Wrong on the site today

- Options tab, "Hedge funds in S&P 500 futures": the place was written with "th" after every number, so "2th", "22th" or "91th percentile". Seen in the code, not on the live page. Mended here; this one line is not behind a switch.
- The VIX on the same tab can be the running day's number shown as that day's, until New York closes. Seen in the code, not on the live page. Left as it is, because its gauges have a running test. The new lines leave the running day out.

## In short

- **Most of this was already shown**, in pieces: fear gauges on the Options tab, positions on the Futures, Currencies and Commodities tabs and on each market's page. New: one plain sentence a market in one place (Sentiment tab), with how unusual it is, how old, the price move before it, and how much of such a reading is only that move.
- **Earlier price moves went with 25 to 64 in 100 of the ups and downs of 14 readings** (weeks to the end of 2022). Most in corn (64) and copper (57), least in natural gas (25).
- **No forward test was opened.** A year gives far too few separate cases.
- Built, tested and **off** (switch `fear-lines`).

## What we hold

Dates are from stored reads of 2026-12-30 and 31 and from the code. "Lacking" is what a reader of the tab cannot be told.

| Market | Traders' positions | Fear or cost of a bet | Money in and out of funds | Lacking |
|---|---|---|---|---|
| US stocks | CFTC weekly, S&P 500 futures; three years behind each place | VIX and its relatives, daily, 4 years; put and call counts; surveys (Michigan, New York Fed) | none | fund flows |
| US sectors | none | none | none | everything: no line |
| Government bonds | CFTC weekly, 10-year futures; positions in rates also kept since 2006 | none | none | a fear gauge |
| Dollar, euro, yen, pound | CFTC weekly; currencies also kept since 2006 | none | none | a fear gauge |
| Gold, silver, copper | CFTC weekly, three years | none | none | a fear gauge |
| Oil, natural gas | CFTC weekly, three years; futures curve, its changes only | none | none | a fear gauge |
| Corn, wheat, soybeans | CFTC weekly, three years; futures curve, its changes only | none | none | a fear gauge |
| Bitcoin, Ether | CFTC weekly; also kept since 2006 where it exists | what holders of rising bets pay on Deribit, daily since May 2019; options gauge and money into bitcoin funds, last 30 days only | bitcoin funds, last 30 days | a past long enough for flows and the options gauge |

Clocks: positions are counted on Tuesday and out on Friday. The VIX is a day's close. Coin payments are a whole UTC day. Shown now: positions on the Futures, Currencies and Commodities tabs and market pages; the rest on the Options tab.

Credits, as the source records say: CFTC is US government data; VIX values with attribution to Cboe, through Yahoo Finance; Deribit's public data. The line gives all three. The Michigan survey and the stablecoin figures are not used here: their records ask for consent before reuse.

## The rule

More or less than usual: higher or lower than nine in ten of the reading's own earlier ones. Positions against three years of weeks (at least 104), the VIX against 756 sessions (at least 252), coin payments as 7-day means against a year (at least 180 days). No reading when positions were counted more than 14 days ago, the VIX is over 6 days old or coin payments over 3.

## How much is only the price move

The place of each week's reading against the price moves of the 4, 13 and 26 weeks before, by rank. "Range" is 95 in 100 of draws of 26-week blocks.

| Market | Weeks | Share in 100 | Range | Earlier half, later half | Unusual weeks that came after a move the expected way |
|---|---|---|---|---|---|
| Corn | 628 | 64 | 50 to 74 | 59, 64 | 141 of 180 |
| Copper | 555 | 57 | 43 to 69 | 63, 63 | 139 of 165 |
| Soybeans | 759 | 49 | 33 to 64 | 57, 40 | 167 of 205 |
| Gold | 760 | 49 | 33 to 63 | 56, 41 | 180 of 238 |
| Yen | 752 | 48 | 35 to 64 | 52, 47 | 145 of 186 |
| Bitcoin (payments) | 165 | 46 | 16 to 71 | 59, 7 | 35 of 39 |
| Silver | 760 | 44 | 30 to 58 | 48, 41 | 179 of 216 |
| Wheat | 562 | 44 | 26 to 60 | 52, 16 | 139 of 180 |
| Euro | 752 | 43 | 26 to 64 | 55, 28 | 163 of 202 |
| Pound | 760 | 37 | 19 to 60 | 51, 32 | 159 of 215 |
| Ether (payments) | 165 | 36 | 13 to 61 | 49, 2 | 32 of 36 |
| US stocks (fear) | 805 | 33 | 15 to 53 | 47, 21 | 211 of 253 |
| Oil | 760 | 30 | 14 to 47 | 50, 30 | 169 of 202 |
| Natural gas | 759 | 25 | 10 to 51 | 29, 20 | 169 of 231 |

Not counted: S&P 500 futures, bonds, the dollar index and coin futures, for which no saved positions were at hand. The page says so on those lines.

Read with care: the ranges are wide, and the coins' share almost vanished in the later half (165 weeks only). A share is not a cause, and says nothing about what comes next.

Against what was expected. Fear: 33, under the 35 to 55 expected; 211 of 253 unusual weeks of both sides came after a move the expected way (the entry's guess was on the nervous weeks alone, which the count does not split). Positions: 8 of 11 markets inside or within a point of 30 to 50; corn and copper above, natural gas below. Natural gas least, as expected; **corn most, where the grains were expected to be low**. Coins: Ether inside, Bitcoin a hair above. Unusual weeks: 22 to 33 in 100, as expected.

A second program, written apart, gave the same share and number of weeks for gold, corn, oil and the euro.

## No forward test

| Kind | Separate cases needed | A year gives at most | Years |
|---|---|---|---|
| Fear | 40 | 2.8 | 14 |
| Positions | 73 | 21 | 3.4 |
| Coin payments | 1,377 | 7.7 | 179 |

The entry opens a test only when one year is enough. "At most", because markets were counted as if unrelated. Older tests of like readings: fear gauges passed 1 of 36 cells, about what luck gives; producers' positions and very high coin payments ended void because their placebo failed. The page says this in one sentence.

## Two readers

Fresh AI readers, one after the other, on the page's words with made-up readings. Both: it does not tell me to buy or sell; both named the same six unusual markets and the right ages. After each, the sentences they stumbled on were rewritten. The last wording was not read by a third.

## Not verified

- The page was not opened in a browser, and no live value was read.
- Whether the store holds prices of all eleven funds used for the move before (SPY, IEF, UUP, GLD, SLV, CPER, USO, UNG, CORN, WEAT, SOYB). `fear-lines-dry` names those without. The line then says there is no price.
- A fund whose price jumps over 40% in a day is taken for a share split and gives no move. This was added while building and is not in the entry.

## Room

Nothing is written but the switch. No table, no migration (0421 was not used), no request.

## Changelog lines

- feature: The Sentiment tab can say, market by market, whether traders are more nervous or more hopeful than usual, how old that is and what the price did before.
- model: We counted how much of such a reading is only the price move before it: from about 25 in 100 for natural gas to 64 in 100 for corn. So it is no reason to buy or sell.
- fix: The place of hedge funds' S&P 500 bets on the Options tab now reads "2nd" and "22nd", not "2th" and "22th".
