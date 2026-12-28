# audit29: an independent check of the stricter BUY and of the releases of 2026-12-28

@@ANSWER@@

Registered first, in its own commit: 2026-12-28-audit29-weekly-scorecard-shown-wording (descriptive).

## Findings

| # | Finding | Severity | Proof | Fixed |
|---|---|---|---|---|
@@STRICTROWS@@
| 2 | A finished future could be measured from another contract's settlement. Live cattle on 2026-12-24 changed contract inside the session; the first settlement seen was kept, so the finished day would read +3.29% where it was +1.07% | High: a wrong day change, and r1228g keeps the first one too | 352 of 14,204 saved rows with a known right answer are over 0.3 points out under "first seen"; 0 under "last seen before 17:00". Test failed first | Yes |
| 3 | From 17:00 New York Yahoo's previous close is the session's own settlement, but it was still taken as the one before until 18:00 | Medium: can be stored as the wrong base | Solana future 59.30 all day, 61.40 at 17:52 on 12-24; six crypto futures on each of three days. Test failed first | Yes, for what is stored. The figure shown in that hour is not (see Not verified) |
| 4 | A stock's page showed the older rule's hit rate ("its strong BUYs beat SPY ... of the time") under the stricter rule's BUY | Medium: the figure belongs to another rule, and the line above it says the shown rule trailed SPY | Read in `signal-card.tsx`; test failed first | Yes |
| 5 | The Tests page's table "Has each BUY beaten its base?" had no row for the BUY the pages now show, and called the records of the older rule "Every stock's BUYs" | Medium | Test failed first | Yes: first row, from buys1's stored run. It says no |
| 6 | The weekly scorecard named a side on two days and a t of 2, which chance alone gives 30 weeks in 100 | Medium | Student's t; counts below | Yes, by the registered wording |
| 7 | Under $10's empty BUY list did not say that most of its names can never be one | Low | Counts below; test failed first | Yes |

## 1. The stricter BUY

@@STRICT@@

### Under $10: zero is true, and mostly the rule's floor

- 3,856 rated stocks closed under $10 on 2026-12-24. 873 closed at $5 or more, and 84 of those also traded $20M or more a day. Only those 84 could be a BUY.
- The older rule read 5 of the 84 up: two were weak and three were strong but more than 5% below their 52-week high. So zero is right.
- Above $10, 41 of 1,714 stocks with $20M a day are a BUY (2.4%). At that rate the 84 would give two on a usual day and none about one day in eight, so zero is not a surprise either.
- The page now says the floor once, in place of a longer note, and an empty BUY filter says no stock there meets the rule.

## 2. Words

Read by search over every component, route, server answer, stock tool, notification, download and help text for BUY, LEANS UP, "Buy signal", "Signal card's rule", "older rule" and the rule's own parts.

- Wrong and fixed: findings 4, 5 and 7.
- Checked and true: the notification for a starred stock (a session not checked yet keeps the last word, so the change of rule sent none), the stock tools' words and reasons, the Undervalued list's value check, the report card's note that its rows grade the older rule, the price chart's "older uptrend rule" band, Scans' new and dropped lists, and the downloads' reading and reason columns.
- `mode=buys4-map` still names a surface "The stricter BUY (shadow)". It is an owner's read, not a page, and buys9 is editing that file.

## 3. The weekly scorecard

The registered reading (30 rows, two days, a t of 2) is still computed and returned. The page's word now needs 5 due days and a t past Student's 5% point for that many days.

Read 2026-12-28 05:00 UTC. The registered reading names a side in 6 weeks; the page keeps 3.

| Group | Week | Rows | Days | t | Registered | Shown |
|---|---|---|---|---|---|---|
| Props | 2026-W52 | 1,223 | 4 | 7.33 | the price closer | too few to read |
| Props | 2026-W50 | 1,185 | 4 | 3.72 | the price closer | too few to read |
| Climate | 2026-W49 | 30 | 2 | 3.82 | the price closer | too few to read |
| Weather | 2026-W52 | 287 | 7 | 2.85 | the price closer | same |
| Weather | 2026-W51 | 294 | 7 | 3.41 | the price closer | same |
| Weather | 2026-W49 | 226 | 7 | 3.24 | the price closer | same |

Expected before the read: at least a third of the calls lose the word, most to "too few to read", none gained, none turned round. All held.

**What the rule costs, seen only afterwards.** Props is graded on four days in each full week so far, so its weeks may never name a side, even at a t of 7.33. The rule was not changed after seeing that. The page says to read Props by its all-weeks line (17 days, t 2.9, the price closer). A lower minimum for Props would need a new register entry.

## 4. Futures

The 192 rows were set against the middle value of their session, which mixes two contracts.

- **Live cattle and hot-rolled steel (180 rows): the rows were right.** The symbol moved between two contracts, and each price came with its own contract's previous close: cattle 222.50 against 219.50, then 226.83 against 224.33. The fault is after the session, when one contract's price is set against the other's settlement (finding 2).
- **Solana (4 rows): 59.30 is right** for 12-24, so +3.54%. The rows that say 0.00% were read after 17:00 (finding 3).
- **Ether (8 rows): not settled.** Its previous close was 1,520.99 until 03:42 New York and 1,528.50 from then on. A first and a final settlement would look like this. What is missing is CME's final ether settlement for 2026-12-23. The store holds no settlement file, and none was fetched.

Checked with the live check's saved reports of 12-14 to 12-27: the right answer for a finished price is the change shown for the very same print while its session still ran. Over 8,084 prints read more than three times before 17:00, that figure moved on 2.

## Check after the deploy

Database calls inside minutes 0 to 9 of each half hour.

1. `/api/jobs?mode=sig17-scorecard`: `shownCalls` is `{called: 6, changed: 3, toTooFew: 3, toNoClear: 0}` until a new day is graded, and each week has `reads` and `shown`.
2. Track record, Weekly progress: Props 2026-W52 says "too few to read", and the note says to read its all-weeks line.
3. Tests page, "Has each BUY beaten its base?": the first row is "Stock BUYs on every page", No, -0.26%, t -0.7.
4. Any stock that reads LEANS UP: its card has no line starting "On past dates (" that says "its strong BUYs". A fund that reads up still has one.
5. Under $10, All stocks: the note names $5 and $20M; the BUY filter's empty state says no stock there meets the rule.
6. After a weekday's session, from 18:20 New York: `/api/quotes?futurebases=1` (with r1228g) gives LE=F a `prev` read after midday, and SOL=F's `prev` is not that session's own last price. No `at` falls between 17:00 and 18:00 New York.

## Not verified

@@NOTSTRICT@@
- From 17:00 to 18:00 New York the six crypto futures still show their change since the session's own settlement (off by over 0.3 points on 72 saved rows over three days). The fix belongs in `settleFutures`, which is only in r1228g.
- A contract change after the last read before 17:00 would still be measured wrongly. None is in the saved rows.
- The live pages were not opened from this Mac. The runs read them from Actions.

## Next rounds

- After r1228g: use the kept settlement in the 17:00 hour as well.
- If Props weeks should be readable, register a rule for groups graded on four days a week.
- Store the contract month with each futures price, so a change of contract is seen and not inferred.

## Changelog lines

- fix: A finished futures day is measured from the contract it ended on. When a symbol changed contract mid-session, the change could use the other contract's settlement.
- model: Weekly progress names a side only with 5 graded days and a stronger result for that many days. 3 of its 6 one-sided weeks now say "too few to read".
- fix: A stock that reads LEANS UP no longer shows the older rule's past hit rate. The Tests page now lists how the stricter rule did: it trailed SPY.
- fix: The Under $10 list says why most of its names can never read LEANS UP: the rule needs $5 a share and $20M of trading a day.
