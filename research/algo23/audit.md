# algo23: the cheap "yes" result beside every lean it bears on, and seven judges (2026-12-30)

Not advice. No rule, record, bar, date or verdict changes. No result of an open test was used.

## What is new since round 22

1. The cheap "yes" test was read: not usable on either exchange. The pages that lean to a cheap Yes now say so.
2. Seven tests of round 23 had no judge. That is part b.
3. Skipped as unchanged: the six judges of round 22, the Weather card, and 2026-12-14-m7-cheap-arms-survivor-free (its price store is still short of the 1,200 names it needs).

## Part a: the cheap "yes" line

The line: "Cheap Yes bets lost money in our test: 300 on Kalshi, asked about 12¢, came true 6% of the time." Polymarket: about 12¢ and 7%.
Its limits stand beside it: a few days in early December, bets on one question counted separately, no fee taken off, and buying No was not tested there.

It shows only for a Yes at 2 to 20 in 100. It is not a call to buy No: that is another claim, and nobody has tested it here.

No expected answer was written down before this count. That step was missed for part a.

### Every place, listed first

"Now" was read off the public pages on 2026-12-30 at 08:30 to 08:33 UTC. A dash means the place was not counted.

| Place | What it can show for a cheap Yes | Now | Line |
|---|---|---|---|
| Best bets, all rows and a row's drawer | "Our lean: Yes" | **10 of 37 single bets**, 5 on Kalshi and 5 on Polymarket, all "Outside view differs" | Yes |
| Bets against an outside source (picks) | "Our lean: Yes" | 0 of 7 leans, 0 flags | Yes |
| Every question, the first 46 shown | BUY YES | 0 BUYs | Yes |
| Events and question cards | BUY YES | 0 site picks on 5,269 events | Yes |
| Outside view of a bet | "leans higher" | 8 of 60 lean higher; their prices are not shown there | Yes |
| Mismatches | a flagged side | 0 flagged | Yes |
| Today's card | rows of Best bets | – | Yes |
| Is the market wrong, "another market disagrees" | a side and its price | – | Yes |
| Outside sources' open gaps | a side and its price | – | Yes |
| Strategy, tested edges | a side after fees | – | Yes |
| Strategy, "Avoid long shots" | the older finding | 1 text | Now leads with this result |
| Bet forecast tests | "Kept running because..." | 1 text | Replaced: read once and closed |

### Left without a line, and why

- Sets that lock in money, and price gaps between the exchanges: they pay whichever way it ends, so they are not a lean to Yes.
- The favourites list: it starts at 60 in 100.
- Price bands where our record beat the price: Yes and No sides are pooled there, so no row is a cheap Yes.
- Weather, props and politics: they show a chance beside the price and name no side to buy.
- The one-word outside view in the list of events: the opened card carries the line.
- A Yes asked above 20 with a middle price under 20: the test bought at the ask, so the ask decides.

Where a cheap Yes is half of a two-sided trade, the line adds that the test covered Yes alone.

## Part b: a judge for each of round 23's seven tests

The code is `src/lib/algo23/`, on the same looks route as round 22. **All seven are off.** While off they count sessions, rows and names, and read no result. Tests prove that on made-up records: a pass, a fail and too few for each.

The reading was registered first, alone in its commit: `2026-12-30-algo23-round23-rows`. It changes no bar.

| Test | Looks | Opens at | Rough date | Expected (written first) |
|---|---|---|---|---|
| explosive4-implied-forward | 1 | 40 sessions, 300 rows, 60 plays | 2027-02-10 | No edge |
| drivers-ensemble-forward | 1 | 60 sessions, 3,000 stock-sessions | 2027-03-11 | No edge |
| drivers-readings-forward | 22, one a reading | 60 sessions at both horizons | 2027-03-11 or later | None passes |
| explosive4-forward | 3: stocks, coins, futures | 60 sessions; 3,000 rows (stocks) or 1,000 | 2027-03-14 | No edge in all three |
| under10-setup-forward | 3: 20 sessions, 60 sessions, avoid flag | 60 sessions each | 2027-03-19; the 60-session part later | No edge twice; the avoid flag passes |
| explosive-top10-forward | 1, two answers | 60 sessions | 2027-03-24 | No edge over volatility, twice |
| explosive-fuel-spark-forward | 1 | 60 sessions | 2027-06-23 | Too few to tell |

The dates are round 21's estimates from the pace of 2026-12-29, not new counts. The last day for all seven is 2027-12-31. Whatever is graded by then is read, and thin ones say too few.

### Words the entries leave out, and the reading registered

- **All:** which sessions make up "60 sessions". The oldest first. One still waiting for its grade holds back later ones.
- **explosive4:** when a session is "counted", and which base rate. Any session with a graded row counts. The rate is the one stored with that month's frozen fit. If that rate is not stored, the reading stops and says so.
- **Implied chance:** whether stocks and coins of one date are one session. They are.
- **Drivers readings:** whether 60 sessions are needed at one horizon or both. Both.
- **Under $10:** whether the three answers wait for each other. They do not.
- **Late records:** three entries say a session is written before the next open, so theirs are left out when late. The others say nothing, so theirs stay in and are counted.
- **The family of eight cells** (Under $10, top lists, report and two more): no entry says what to do while some are unread. A cell passes now only if it would hold with the other seven at their worst. If it meets its bars but not that, it says "OPEN: bars met, waiting for the family".

### What to keep in mind when reading them

- explosive4 is measured against the base rate of all eligible stocks, but it records a list picked for being volatile. Beating that rate is easy. The bar that matters there is whether its chances are the right size.
- The rate of names outside the top tenth with a report cannot be given. Only their count was stored.
- Why a session has no record was never stored. The judges list the missing dates without a reason.

## Wrong prices and late lists (item 3)

**The live counts are not in.** The builder had no database access. `research/algo23/counts.sql` holds two read-only statements for the integrator to run in a window. The judges also print the first one beside each verdict.

From the code:

| Fault | Does it reach these tests? | The entry's rule |
|---|---|---|
| Wrong closes named in research/sig24 | Not found in what these records read, apart from days filled from that source after a check | None: count and leave |
| A split between the session and its grade | **Yes, both drivers tests.** They compare the close kept that day with later closes on the new share count, so a split looks like a real move | None: count and leave |
| The same split, other five tests | No: they grade on one share count throughout | – |
| Missing sessions of June 2026 | Not in any graded window: all records start in December. They do sit inside the 200-day average of Under $10's trend part | None: count and leave |
| A record written late | explosive4 has no write deadline in its code. Both drivers tests refuse after 13:30 UTC | Left out for explosive4, the implied chance and the readings; kept and counted for the rest |

No row was removed or changed.

## What to switch on, and when

For each: `mode=looks&dry=1&id=<entry>` (counts only, works while off), then `mode=algo21-on&id=<entry>`, then `mode=looks&id=<entry>`, saved, then `scripts/algo7-look.mjs`.
**Switching on is the decision to read:** from then on the nightly job reads each part by itself once it is due.

1. After the deploy: none. Run the dry read for all seven. Each should be off, with none "could not be read".
2. Run `counts.sql`, before the first switch.
3. explosive4-implied-forward: when its dry read says open, about 2027-02-10. The rest in the order of the table.

The nightly block now lists 32 more looks, since each can open early. They are counts only.

## Owner decisions

None needed now. One may come: if a cell of the family of eight says OPEN, it waits for the others, the last of them possibly until 2027-12-31.

## Not verified

- **No count came from the database.** The builder had no database access in this round. The counts are of what the public pages showed. Stored calls that no page showed at that minute are not counted.
- The new line was not looked at in a browser. Tests check that each place draws it.
- **No judge has run on the live database.** Its speed there, and the real shape of old records, are unseen. The shapes were taken from the code that writes them.
- No count of the item 3 faults exists yet.
- The full test suite was left to GitHub. Locally: 1,526 tests around this change, on today's clock and 120 days ahead.

## Changelog lines

- fix: Bets that lean to a cheap Yes (2 to 20 cents) now say what our test found: 300 such bets on each exchange were asked about 12 cents and came true 6 or 7 times in 100. The test's limits stand beside it. No call changed.
- model: Seven older tests now have a judge, each switched off: big-move chances (two tests), the drivers model and its readings, the Under $10 count, the top-ten lists, and reports as a trigger. None has been read. The first is due around 10 February 2027.
- data: How those judges pick their sessions was written into the Tests list before any count was made. No pass mark changed.
