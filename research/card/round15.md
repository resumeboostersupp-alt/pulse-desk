# card15: how soon can we know which cards make money?

31 December 2026. No register entry, no migration. One switch, off. Nobody read how a bet ended or a later price. No exchange was asked for anything.

**Short answer: not soon.** The first count is on 1 July 2027 (hockey), and it will most likely be too early to tell. Weather long shots are the kind of card where proof comes first: 8 January 2028 if they make 6 cents a share, November 2028 if they make 4. One test over all cards cannot answer before 8 January 2028, so it is **not registered**.

## 1. Proof time by kind

"First honest day": the first day, on or after the registered one, when a true gain of that size after costs would pass the kind's own bar 80 times in 100. The later of two ways. "On its day": how often it would pass on the registered day; the lower of the two ways.
**No test is planned after a registered day.** A later day would need a new entry and new cards.

| Kind (its biggest part) | Cards a day | Seen by 31 Dec, 06:40 UTC | Gain the count must show | First honest day at 2c, 4c, 6c | Registered day | On its day: 2c, 4c, 6c |
|---|---|---|---|---|---|---|
| Hockey | 0.75 in season (guess) | 0 | 12.6c | after 2036, after 2036, Jun 2031 | 1 Jul 2027 | 0, 0, 1% |
| Bitcoin and Ether, over 20c | 0.7 (guess) | 0 | 8.3c | after 2036, May 2034, Apr 2030 | 8 Jan 2028 | 2, 9, 24% |
| Weather long shots | 1.4 (count on past days) | 0, off | 3.6c | Jun 2033, Nov 2028, 8 Jan 2028 | 8 Jan 2028 | 8, 44, 82% |
| NBA | 1.2 in season (guess) | 0, off | 6.4c | after 2036, Feb 2034, Feb 2030 | 1 Jul 2028 | 3, 17, 44% |
| Bookmakers' odds | 0.12 (guess: under one a week) | 0, off | 16c | after 2036 for all three | 8 Jul 2028 | 0, 0, 0% |
| Football, closed | 0.7 in season (guess) | none allowed before 20 Feb 2029 | - | after 2036, after 2036, Nov 2035 | none | - |
| Baseball, winning by how much, closed | 0.7 in season (guess) | none allowed yet | - | after 2036, after 2036, Jul 2031 | none | - |
| Bitcoin, 15 minutes: a record, **no card** | 15 buys (expected in its entry) | begins 1 Jan | 2.9c | Oct 2028, 8 Jul 2027, 8 Jul 2027 | 8 Jul 2027 | 18, 87, 99% |

- **One case** is one game, one coin and settling minute, one city's day, or one 15-minute window. Each has at most one card, so cards and cases are the same here. Cards of one day share luck: a little for games and weather, much for the two coins. Those sizes are guesses.
- **Cost:** the gain is after the asking price and the fee. The fee is up to 1.75 cents a share at 50 cents and about 0.7 cents at 11 cents (Kalshi's rule).
- **The guesses decide the days.** At the low and high guess of cards a day, the chance on the registered day at 4 cents is (by the sum alone): hockey 0 to 8%, coins 0 to 23%, weather 22 to 64%, NBA 5 to 31%, bookmakers' odds 0 to 11%, Bitcoin 15 minutes 43 to 94%.
- **Hockey may miss its least count.** About 88 games are expected in its biggest part by 15 June and 100 are needed: 12 in 100 that it gets there.
- **Cards that make nothing after costs** pass in about 0.6 of 100 counts, each part by itself (1.2 in the made-up coin seasons).
- The further bar "the later buyer also gains" is left out of both ways, so the chances are a little too high.
- For Bitcoin 15 minutes a bar of t 2.9 stands in for the register-wide correction. Its entry expects a loss (95% does not pass).

**Two ways.** `research/card15/formula.py` is a sum. `sim.mjs` makes up bets, 1,000 stretches a kind (300 for Bitcoin 15 minutes), with the judge's own sum. On the registered day they differ by at most 5 points in 100, and the first days by at most about two months where both give one. Hockey and baseball at 4 cents: one way says late 2036, the other later; the table takes the later. Both read the same guesses (`assume.json`), so they agree on the sum, not on the guesses.

## 2. One test over all cards: not registered

The first day it can be read is set by the older tests, not by numbers. Coin and weather bets are held until 31 December 2027, NBA bets until 1 July 2028. No card of any kind may be read before 1 July 2027, so nothing can come three months before the first kind.

| Made-up world, after costs | 8 Jan 2028: hockey, coins, weather (about 1,110 cards) | 8 Jul 2028: all five (about 2,700) |
|---|---|---|
| All kinds make nothing | 0.5% | 0.7% |
| All lose the fee and half the gap | 0% | 0% |
| 2c in every kind | 18% | 43% |
| 4c in every kind | 74% | 98% |
| 6c in every kind | 98% | 100% |
| As our entries expect (weather at its past 4.6c, the rest lose 3 to 4c) | 1.3% | 0% |
| Only weather makes 4.6c, the rest nothing | 17% | 14% |
| Only weather makes 8c, the rest lose 2c | 23%, half of these by weather alone | 5% |

The sum gives the same within 2 points for the worlds it covers (nothing, 2, 4 and 6 cents).

- **The doubt, said plainly.** If every kind made 4 cents, three kinds together would reach 80 in 100 on 10 March 2028, eight months before weather alone. That is the world where it helps, and our own entries expect losses in four of the five kinds. If only weather gains, weather's own count does far better (59% at 4.6 cents in card13's sum) than the mixed one (17%).
- **One kind can carry it.** Weather would be 43 of 100 cards on 8 January 2028.
- **If the owner wants it anyway,** it needs an entry first and alone. Suggested: one look, 8 July 2028; t at least 2.5 by day; at least 300 cards on 100 days; both halves above zero; and still above zero with its best kind left out. A second look on 8 January 2028 would need a higher bar on both (t about 2.75). A pass would say "the cards as a whole made money in these months". It would open no amount for any kind, and each kind keeps its own bar.
- Waiting with this choice costs only the cards shown before the entry.

## 3. Where more cases could come from

Ranked by first honest day at 4 cents. All counts are guesses: endings a day times 15 in 100 that give a card (Ether: as Bitcoin). By the sum alone. Nothing was built.

| | Kind | Endings a day in season | First honest day at 4c (with half the cards) | Free source for our own chance | Catch |
|---|---|---|---|---|---|
| 1 | Ether, 15 minutes | 48 | Jul 2027 (Nov 2027) | Bitstamp gives minute prices, but asks for a signed licence for commercial use: terms to be settled first | It moves with Bitcoin, so it is nearly the same test twice. More requests to Kalshi. Expected: a loss |
| 2 | Soccer matches | 36 | Mar 2028 (Feb 2029) | openfootball: public domain, results a day or more late | Three outcomes; we know no line-ups; held until the end of 2027 |
| 3 | Weather: the day's low, and more cities | 12 | Sep 2029 (Jan 2032) | The forecasts already read | No past prices for lows; hangs together with today's weather cards |
| 4 | College basketball, men and women | 40 | Nov 2029 (Mar 2031) | A reader is there; the owner's question on its terms is open | Five months a year; algo25 said no for this season |
| 5 | College football | 12 | Dec 2034 (after 2036) | CollegeFootballData, terms read in an earlier round: allowed | About four months a year |

- **Only short questions can answer in 2027.** The tests that run to the end of 2027 take questions with half a day or more left.
- Tennis likely has more endings than most of these, but no permitted source was found: one site refused us, and the open files were gone. E-sports: the terms of the one free source looked at could not be read.
- None of these is more likely to make money because it is quicker to prove.
- Pages read, one at a time: the openfootball page on GitHub; football-data.co.uk (its disclaimer says nothing on use; an earlier check notes that its robots file shuts out AI crawlers, so builders should not read it again); OpenDota's documentation and key page (both came empty); Bitstamp's API page (all but its last part). No refusal.

## 4. On the page, behind a switch

The brief asked for "we will know on ...". **For no kind of card is that true on its day** at a gain of 4 cents, so the page says when we will check, and how often a real gain of 4 cents would be spotted. One date a kind, always the registered one. The far days of the table are not shown, since no test is planned on them.
Where: the end of "Show me more" on a card, and a fold on the Tests page. No date shown today changes.

Reading test: one fresh AI reader, seven questions. "Hold the same bets", "say these cards" and "when we may know" were unclear, so the words were changed. A second fresh AI reader got six of seven, and half understood why one test over all cards cannot come sooner. Still asked: how big is 4 cents, what is a share, and why check hockey on a day that will most likely be too early. (That day is registered and stays.)

## 5. Routes, in order

1. `/api/jobs?mode=card-days`: the switch and the words. Reads no card.
2. `/api/jobs?mode=card-days-on`; `card-days-off` takes it away.

## 6. Not verified

- Cards a day. No card of any kind had been written. After a week of cards the guesses should be replaced by counts and both programs run again.
- In the stored looks of 31 December the hockey step had no fresh chance of ours and checked no bet. If that goes on, hockey's count is empty in July.
- Nobody has seen the new lines in a browser.

## 7. Changelog lines

- feature: Each practice card can now say on which day we check its results, and how likely that check is to spot a small gain. For most kinds the first check may be too early to tell. (Only once the switch is on.)
- data: We worked out how long proof takes for each kind of practice card. Weather long shots come first, in 2028. Most other kinds need years.
