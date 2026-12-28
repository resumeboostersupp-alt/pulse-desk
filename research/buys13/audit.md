# buys13: a stock list that can be proven right or wrong in months (accurate BUY ratings, round 13, 2026-12-28)

Answer: yes, such a list exists, but it buys speed by staying close to SPY. A list with SPY's own sector and size weights that leans towards the older BUY's stocks swings 0.57 points per 20 sessions against SPY, where today's BUY swings 2.89. Half a point every 20 sessions could be seen in about **10 months of lists instead of about 21 years**. One forward test was registered and starts with the 2027-01-04 session, in shadow. The expected answer, written first, is that it does **not** pass.

The study read swings, turnover and make-up only. Its script prints no average gain or loss, and a test checks that.

## 1. New since round 12

- What makes the BUY's test slow is now measured, not guessed: company size as much as single stocks.
- One forward test that can give a clear no by the end of 2027 or during 2028. The BUY's own test runs to 2030-01-31.
- Past figures shown against SPY or the average stock now say how sure they are, from the error their own study stored.
- The likely-laggard warning now also says that harder checks later broke its result.

## 2. Why the BUY's test is so slow

Past dates 2012-12-14 to 2026-12-01, 3,891 companies, 699 dates. "Months" is how long a forward test needs to see a true gain, four times in five.

| List | Swing vs SPY, points per 20 sessions | Months for half a point | Months for one point | Market | Sector | Size | Single stocks |
|---|---|---|---|---|---|---|---|
| Today's stock BUY (about 15 names) | 2.89 | 250 | 62 | 6% | 10% | 39% | 41% |
| The older rule's BUYs (about 159) | 2.26 | 152 | 38 | 6% | 24% | 47% | 21% |
| The older rule's BUYs worth under $1 billion | 3.96 | 470 | 117 | 1% | 2% | 63% | 32% |
| Ten BUYs drawn by lot | 3.07 | 281 | 70 | 4% | 14% | 33% | 48% |
| Ten fastest revenue accelerations | 5.42 | 877 | 219 | 4% | 8% | 20% | 65% |

The shares are parts of the swing's square and add to 100% with a small rest. Today's BUY, with a part taken out:

| Taken out | Months for half a point |
|---|---|
| Nothing | 250 |
| Market | 232 |
| Sector | 228 |
| **Company size** | **127** |
| Single stocks (own moves) | 140 |
| Market, sector and size together | 104 |

- Company size shortens it most. Half of the BUY's names are worth $2 to $10 billion, and SPY is mostly giants.
- No single repair is enough. Even with all three tilts gone, 15 names still need almost 9 years for half a point.
- For the ten fastest accelerations it is single stocks: ten names are too few.

Forward records whose study stored only a total (half a point / one point, months): congress buys over 60 sessions 27 / 7; likely laggards as a short 66 / 16; congress lean 81 / 20; swing pullback 214 / 54; relative-strength leader 260 / 65; swing breakout 326 / 81; gap and hold 907 / 227; rebound 2,344 / 586. These come from other periods and horizons and are rough.

No figure could be read for: the value list, the Opportunities list, the swing ranking, the rating challengers, insider clusters, drug decision dates and the winners-and-losers model.

## 3. The steadier list

Fixed before any figure, one version only (steady-v1): the 500 largest companies that file 10-K or 10-Q, at their share of value. Inside each sector and size group, money moves from the other companies to the group's BUYs, by the older five-condition rule, calmer stocks getting more, none more than 1 point over its share.

| | Steady list | Today's BUY |
|---|---|---|
| Swing vs SPY, points per 20 sessions | 0.56 (last five years 0.57) | 2.89 |
| Months for half a point | 9.7 | 250 |
| Months for half a point at the bar for all 791 tries in the register | 27 | |
| BUYs held, middle date | 64 | 15 |
| Money that changes companies per 20 sessions | 44%, about 0.22 points of cost | |

**The catch.** Any list can be made steady by making it nearly SPY. Only about 36% of this list's money differs from SPY's stand-in. For the list to gain half a point, its BUYs would have to beat the companies they replace by about **1.4 points every 20 sessions**, before costs. Past tests found a few tenths. So the test is quick mainly at saying no.

## 4. The forward test

`2026-12-28-buys13-steady-buy-forward`, registered alone before its code.

- Written once per session from 2027-01-04, graded 20 sessions later, after its own trading cost and with its market tilt taken off.
- Looks: 2027-12-31 (10 blocks of 20 sessions), 2028-07-31 (17), 2029-01-31 (last). Between looks only counts are kept.
- Passes only if it clears the look's bar, is ahead in both halves, and beats the plain 500 companies. Beside it, each look says whether half a point is ruled out.
- Companies that stop trading are graded at their last price (buys7's and buys8's rule), and at zero beside it.
- No new schedule, host or grading step: it runs last inside the existing report-card call, and leaves the work to the next call when that one is already 40 seconds long.

## 5. Errors beside shown figures

Added, each from the study's own stored error; no verdict changed:

| Where | Now says |
|---|---|
| Every stock BUY note | 0.26% behind: too small to tell from chance. 0.48% behind: give or take 0.5% |
| Has each BUY beaten its base? | the t beside the test's figure |
| Picks, the record | the gap to the average stock is too small to tell from chance (t 0.3) |
| Swing ranking | trailed the average stock, by too little to rule out chance (t -1.9). It said "did worse" |
| Bollinger breakout rule | did not beat SPY, with its t. It said "did worse" |
| Tested rules on a stock's page, board records, past-year winners, exploder study | t, by the weaker half where there are two |
| Best buys live record | t, once enough sessions are graded to show a figure |
| Each rating beside any stock (ledger) | t of each gap |

The "give or take 0.5%" is new arithmetic on two stored numbers: the BUY's swing (section 2) over the square root of its 139 blocks, times 1.96. The run that made the 0.48% stored no error of its own.

**No error stored, so none shown:** the BUY's "6.8 points in the worst tenth" (an average of picked-out bad dates; an error would mislead); shares of picks that beat, trailed or lost; months won by the past-year winners; the swing chance table; explosive closes and the explosive list's rates; picks by score group; the rule sweep's whole-period gap (its halves have one); jumps and drops after earnings (the error belongs to a different average than the one shown). Live counts and challenge rows are tallies.

## 6. The avoid list

| | What the site shows | More than the evidence? | Changed |
|---|---|---|---|
| Likely laggards (90%) | "led its history test but did not pass it; live record running", "not proven", and a stock on the list is not a BUY | The words are careful, but the hover left out that harder checks (ten were registered) broke the short's result | The hover now says so. "(not proven)" goes away only if the live record passes |
| Files later than its own usual (86%) | Nothing. It is in the ledger only | No claim is made | None |
| Late-filing notices (a different thing: the company tells the SEC it will be late) | A red "Late filing · untested" chip, and a catalyst chip with a down arrow | The first says untested. The second's hover says "not a forecast: no direction call here has passed a test" | None |

Adding a "files later than usual" warning would be a new claim on 86%, not a wording fix. It is left out.

## 7. Expected against came

| | Expected, written first | Came |
|---|---|---|
| Single stocks' part of the BUY's swing | 45 to 65%, mostly moving together | 41%, mostly separately: wrong |
| Size | 5 to 15%; taking it out saves under a third | 39%; saves half: wrong |
| Market, sector | 10 to 20%, 15 to 25% | 6%, 10%: lower |
| Steady list, months for half a point | 12 to 30 | 9.7: better |
| Money that differs from SPY's stand-in | 40 to 60% | 36%: closer to SPY than planned |

## Changelog lines

- model: A new stock list is being tested in the background from 4 January. It keeps SPY's own mix of sectors and company sizes, so a clear yes or no can come in one to two years instead of decades. It is not on any page and changes no BUY.
- data: We measured why proving the stock BUY takes so long: it holds much smaller companies than SPY, and few of them. Company size counts for about as much of the swing as the single stocks do.
- fix: Past results beside the stock BUY, Picks, Swing setups, Bollinger bands and the tested rules now say whether the gap is too small to tell from chance.
- fix: The likely-laggard warning now also says that harder checks later broke its past result.

## 8. After deploy

1. Any page with a stock BUY list: the note says "by 0.26% in its test (too small to tell from chance), and by 0.48%, give or take 0.5%, over every session since December 2012."
2. In the database window, run from Actions: `/api/jobs?mode=buys13-dry` answers `ok: true`, `counts.pool` 500, `counts.buys` 40 to 90, `counts.active` 0.29 to 0.42, `beta` near 1. **Do this before 2027-01-04.** With `ok: false` and "only N companies can be read", the note counts what was missing (value, company number, 10-K or 10-Q, closes).
3. After the 2027-01-04 close (23:03 UTC run of learn1 ratings): the learn5-card line ends "steadier stock list (shadow): 2027-01-04 written (N BUYs among 500 companies); graded 0, waiting 1". Before then it says "starts with the 2027-01-04 session".
4. The same line must not often say "left to the next call": that means the call has grown past 40 seconds.
5. The test ledger shows the two buys13 study entries as descriptive records and the forward entry as running.

## 9. Not verified

- How many companies the live store can read for the list. On past dates the pool was full on 697 of 699. The dry route answers it after deploy.
- How long the nightly step takes on the live database. It reads about 250 closes for each stock that is easy to trade.
- No page was opened in a browser; the wording rests on types and tests.
- Past swings use companies still listed today, which likely makes them a little too calm. The pool stands in for SPY: 0.35 to 0.42 points of the 0.57 is the stand-in itself.

## 10. Skipped as low value

- A second or third version of the steady list: that would be a search over settings.
- A page for the steady list: nothing to decide with until a look.
- An error for each live tally under ten graded rows: they already say too few.
- Per-list charts of the swing split: the table answers it.

## 11. Next rounds

1. When quality and value figures land, put that signal through this same steady frame: about ten months to an answer on half a point for any signal of similar make-up.
2. Store an error in the studies listed in section 5 the next time each is run.
3. Real SPY holdings instead of the stand-in would remove a good part of the steady list's swing, if a free and permitted source exists.

## Owner questions

None.
