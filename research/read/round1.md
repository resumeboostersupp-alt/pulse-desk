# read1: everything we read, the card, and the first sources

2027-01-01. No register entry: nothing here starts, changes or reads a test. No outcome was read. No outside host and no page of the site was asked.

## The list

`list.mjs` reads the code and writes `list.json` (whole lines) and `list.md` (by round, to tick off). 490 addresses on 221 hosts; 459 are asked, 31 are stopped (refused, or paused by the owner). Of the 459: 80 can reach a BUY, 306 more an open test, 55 more only a page, 18 nothing we could find. 276 were never named in an earlier check. Reach is wide: it is what the code can reach, so the 80 and 306 are upper bounds. "Ways" (which of the ten faults are likely) are guessed from the reader's code: an order of work, not a finding.

The paid stock price supplier is written "price-supplier" in the list; the program finds its host by a path and masks it.

Mended on the way: `research/src22/reach.mjs` did not follow `export default name`, so most outside readers had no user. Its own map.json was not written again.

## The card and the second reader

One file a source in `src/lib/read/sources/`: what it measures, unit, smallest step, time and zone, when published, corrected or not, how nothing is written, our reader, a second reader that uses none of our code, the raw answers, the verdict and what stays open. `read.test.ts` runs both readers on every raw answer and compares every field. A card takes some minutes: copy the nearest, add it to `cards.ts`. A round that is finished puts its number in `DONE_ROUNDS`; from then on an address of its group without a card fails. Only a true answer settles a source ("right" or "mended"); a made-up one leaves it at "waits".

The publishers' descriptions are those our notes and the answers themselves hold. No publisher's page was read.

## Planted faults (frame.test.ts, a made-up publisher)

All ten are seen. Named as the right kind: 1 unit, 2 side, 3 day, 5 nothing read as zero, 7 split left out, 8 more pages (only because the answer says so), 10 held twice. Seen without the right name being sure: 4 correction in the same answer, 6 another thing's rows, 9 column moved.

NOT seen, held by tests: a correction that comes in a later answer; more rows waiting when the answer does not say so; a whole answer about something else under the right name; a split the answer does not name; yesterday's answer sent again; both readers wrong the same way.

## The first sources

| Source | True answer at hand | Verdict |
|---|---|---|
| Yahoo daily chart | 3 | right (the shared reader) |
| Treasury average rates | 1 | figure right; reader mended |
| Polymarket trades | 1, 80 trades | right |
| Polymarket questions | 2, cut down | listed price and day's dollars right; bid, ask, fee, end wait |
| Kalshi markets | none | waits |
| Polymarket order book | none | waits |
| Kalshi questions | none | waits |
| Kalshi trades | none | waits |
| Kalshi fees | none | waits |
| Polymarket past prices | 2 | right |
| more: Kalshi order book | none | waits |
| more: Yahoo many at once | 2 | mended |
| more: Coinbase candles | 1, 60 slices | right |

Settled: 6 (4 right, 2 mended). Waiting for a true answer: 7. Rank 8 (Polymarket's largest holders) was left for later: its reader lies in files another builder is changing, and its answers hold people.

## What was wrong

1. **A currency's day, one early in summer** (way 3). Yahoo starts a currency's day at midnight in London; from March to October that is 23:00 UTC of the day before, and `store/collect.server.ts` cut the day out of UTC. An unfinished day would also have been kept as final. The store began on 2026-12-08 in winter time, so no stored row is wrong; the first would have been after 28 March 2027. Would have touched the lines on the dollar, euro, yen and pound under "Fear and big traders' bets" and "What central banks said". No BUY. Mended; the failing case is on the card.
2. **Fund prices called "adjusted" that are not** (way 7). The store's daily closes of 32 US funds are labelled as with payouts taken out. The daily answer has no such row: since 2026-12-08 they are plain closes, after a past that was adjusted, so a payout day shows as a fall. Touched: the store's own figures on sector and country strength and SPY's ups and downs, which no page, BUY or open test was found to read. The label now says so. The numbers stay: adjusted ones would need new requests.
3. **The Treasury's rate was the first row, whatever it was of** (way 6). We ask for bills only, so the figure was right; the reader now looks for the row of bills.

Found and left, because a running record writes with it: `ledger.server.ts` (recentRanges and gradeEntries) dates currencies' bars in the same UTC way, for the five-day entry and exit levels. Right until 28 March 2027; a day early after that. The mend needs a correction entry in the register first. Also left: the strategy record asks for the newest 500 trades of a market and does not follow the next page, so in a very busy hour the older ones are lost (round 2).

## The one sample

Switch "One raw answer of each source that has none kept", off. On, it copies ONE answer of eight sources (the seven that wait, and Kalshi's candles) out of what the site reads anyway: no request, each cut to at most 200 kB, under 2 MB in all, once, nothing a month after. Left out before it is written: results, anything that is over, wallets, names, keys. Table `read_samples`, migration 0426. Read it with `mode=read-samples` and `&source=`. Off, one small look at the switch every ten minutes a server.

## Counts for the owner

Sources with a card 13 (17 addresses): right 4, mended 2, waiting for a true answer 7. Addresses without a card: 473.

## Changelog lines

- fix: Currency prices we keep by the day are now dated by London's day, so they will not slip a day when the clocks change in March.
- fix: The price record of US funds now says plainly that payouts are not taken out of its daily prices.
- data: We listed every outside source the site reads, 490 addresses, and began checking each one with a second, separate reader. Six are checked so far.
- data (only once the switch is on): The site keeps one raw answer of eight betting sources, so that we can check we read them right.
