# sig23: if I act on what this page shows, do I end up ahead?

Base 9214ceb23. Three entries, one recorder (off), two planning scripts. No verdict was made and no shown word changes.

## What came out

| Question | Answer |
|---|---|
| Coins: the page's BUY after costs, against holding and against cash | Recorded, no verdict. The trading costs about 7% a year of all the money, so BUY days would have to beat cash by 87 points a year just to pay it |
| Commodities, the same | Recorded, no verdict. If BUY days earned 20 points a year more, an even chance of seeing it takes about 18 years; at 40 points about 3 |
| Currencies, the same | Recorded, no verdict. At 8 points a year, an even chance takes about 11 years |
| The Explosive list against SPY | Cannot be answered by us yet |
| The Under $10 list against SPY | Cannot be answered by us yet |
| An earlier look at the shown stock BUY | No honest one is worth having |

## Item 1: coins, commodities, currencies

Entries: `2026-12-29-sig23-coins-page-reading-record`, `-commodities-`, `-currencies-`. Each says which reading, where it is computed, the first price a reader could have had, the costs, the unit (one day, all names together), the floor, the expected answer and what earlier tests said.

Expected, written first: behind cash after costs on coins, level with cash on commodities and currencies. Nothing on coins or currencies has passed a history test here. On commodities one different idea passed in part (direction after an unusual move). The site's own BUY rule came out level on commodity funds and had too few cases on currency funds. It has never been tested on coins.

- The first price counted is the next daily close after the reading was written, never the close it was read on.
- Costs, round trip: coins 1.0% (2.0% for the smaller ones), commodities 0.1%, major pairs and crosses 0.05%, the dollar against 23 others 0.2%, other pairs 0.5%. The 2.0%, 0.2% and 0.5% are guesses, and the entries say so.
- Commodity gains use one and the same contract's own change, from the running roll-clean record. If that record misses a day, so does this one.
- 21 other futures are recorded without a gain: no price free of contract changes is stored for them.
- Not recorded: 7 small-size copies and 6 thin futures whose pages show a reading but have no stored one. The board's other futures outside the stored 48 (small-size copies of index, rate, currency and coin futures, and a few thin ones) are not recorded either.

Found on the way: the currency page dates a bar by UTC. In summer Yahoo stamps the running day with the date before, so the page can count a day that is not over. The record does not. The page was not changed.

## Item 2: the Explosive and Under $10 lists against SPY

Not registered. Spreads are from kept closes of 3,870 stocks listed today, to 2026-12-01 (`lists-power.json`). The two lists are stand-ins: every stock at $1 to $10, and the ten that swing most.

| List | Wander from SPY over 20 sessions | Chance to see +1% per 20 sessions by the end of 2027 | +2% | Years for an even chance at +1% |
|---|---|---|---|---|
| Under $10 | 3.8% | 14% | 43% | 4.5 |
| Explosive, ten names | 12.4% | 4% | 8% | 49 |

That is against a lone two-standard-error bar. The whole register's bar is harder. Stocks that later stopped trading are missing from these files, so the real lists wander more.

No day is being lost. `under10-setup-day` keeps every name on the Under $10 list with its close each session, and `explosive-top-day` keeps the ten and fifty names with the highest chances. Names that later stop trading stay in those rows. A later entry can use sessions after its own date. A new recorder would only have copied them.

## Item 3: an earlier look at the shown stock BUY

Not registered. Its first look is 2028-01-31. Made-up worlds with the spreads its history entry implies, an edge of 2% per 20 sessions after costs (history showed 0.59% over equally tradable stocks and a loss of 0.26% to SPY):

| Design | Bar at each look | Chance to pass at each look, edge 2% | All looks, 2% | All looks, 1% |
|---|---|---|---|---|
| as registered: 2028-01-31, 2029-01-31, 2030-01-31 | 3.65, 2.47, 2 | 1.6%, 60.1%, 31.2% | 93% | 36% |
| with a look on 2027-07-30 added | 5.29, 3.65, 2.47, 2 | 0.0%, 1.9%, 60.5%, 30.4% | 93% | 34% |
| with a look on 2027-12-31 added | 3.83, 3.69, 2.47, 2 | 0.6%, 1.1%, 60.8%, 30.6% | 93% | 36% |
| with a look on 2027-12-31 and an easier early bar (pocock) | 2.3, 2.27, 2.3 | 31.6%, 41.5%, 15.9% | 89% | 29% |

- **An earlier look in the same design** passes almost nothing: 0% in July 2027, under 1% at the end of 2027.
- **An easier early bar** passes a 2% edge 32% of the time by the end of 2027, still under even, and pays for it later. It would also change a frozen entry.
- **More names a day** does not help. Every name that meets the rule is already kept, and names of one session move together.
- **A shorter span** does not add calendar time, which is what is short, and pays the 0.5% round trip four times as often.
- **An early "it is not working" look** would read the two returns before the date the entry allows, so it was not built.

Cannot be answered by us before 2028, because one year holds about 12 separate 20-session stretches.

## Skipped as low value

- A second recorder for the two lists (they are already kept).
- Recording the futures with no stored reading. They would need a chart read each, and most copy a price already recorded.
- A history test of the BUY rule on coins, which kept charts could answer. It would need its own entry, and would say more, sooner, than the forward record.

## Turning it on

1. Merge sig23-a, then sig23-b, then sig23-c. No migration.
2. After the deploy, in minutes :00-:09 or :30-:39 UTC: `/api/jobs?mode=sig23-dry&dry=1`. Expect `ok: true`, five charts each with a code and a close, 48 futures (27 commodities) with codes. It writes nothing.
3. If clean, `/api/jobs?mode=sig23-on` by 2027-01-03, for first rows on 2027-01-04. `sig23-off` stops it.
4. The next day, `/api/jobs?mode=sig23-check`: one day in each market, 28 coins, up to 27 commodities, up to 46 main pairs, `missed` empty. It gives counts only.
5. `/api/jobs?mode=sig23-describe` refuses until the first days of January 2028.

About 262 more Yahoo daily charts on a weekday and 28 on a weekend day, at most 30 a run, through the existing reader. A refusal pauses every step that shares that reader for a day.

## Not verified

- Nothing has run on the live site: no dry read, no row, no live chart. The date handling was tried on kept real charts of three pairs and two coins (Monday to Friday only for pairs, no repeated day).
- Whether the stocks lane has 20 seconds to spare in enough runs. The pairs need about nine runs a day. If runs are cut short, the row is written from 18:00 UTC with the names read, main pairs first.
- The made-up worlds' links between names come from 14 coins, 10 commodities and 7 pairs.

## Changelog lines

- We now have records, ready to switch on, of what following the BUY on coin, commodity and currency pages would make after costs, next to simply holding and to holding cash. They give no pass or fail: a fair test would take years, and we say so.
- We checked whether the Explosive and Under $10 lists could be tested against SPY by the end of 2027. They could not, unless the edge were far larger than is likely. The lists are kept every session, so a later test can use them.
- We checked whether the stock BUY could get its first answer before January 2028. No earlier look was worth having without lowering the bar.

## What the owner can now do or trust

- Entries: read, before any result, what we expect from following these pages and why.
- Recorder: once it is on, days are no longer lost for coins, commodities and currencies.
- Planning files: see how long an answer takes, instead of waiting for one that cannot come.
