# audit29: an independent check of the stricter BUY and of the releases of 2026-12-28

Answer: the stricter BUY list of 2026-12-24 is right. Recounted with separate code from the stored closes, all 41 names match, no name is missing, and every reason given to the other 592 holds. Six faults were found around it: two in futures, one in the weekly scorecard and three in words or tables. All six are fixed; one hour a day stays wrong for crypto futures on a server that holds no settlement. A later check of a shadow list found a seventh: some landlords' revenue is only a part of it. That list is guarded; the pages are not fixed yet (sections 5 and 6).

Registered first, in its own commit: 2026-12-28-audit29-weekly-scorecard-shown-wording (descriptive).

## Findings

| # | Finding | Severity | Proof | Fixed |
|---|---|---|---|---|
| 1 | None: the stricter BUY of 2026-12-24 recounts the same, name by name, both ways | - | 2,199 stocks, section 1 | Nothing to fix |
| 2 | A finished future could be measured from another contract's settlement. Live cattle on 2026-12-24 changed contract inside the session; the first settlement seen was kept, so the finished day would read +3.29% where it was +1.07% | High: a wrong day change; r1228g kept the first one too | 352 of 14,204 saved rows with a known right answer are over 0.3 points out under "first seen"; 0 under "last seen before 17:00". Test failed first | Yes |
| 3 | From 17:00 New York Yahoo's previous close is the session's own settlement, but it was still taken as the one before until 18:00 | Medium: can be stored as the wrong base | Solana future 59.30 all day, 61.40 at 17:52 on 12-24; six crypto futures on each of three days. Test failed first | Yes, wherever a settlement is held (see Not verified) |
| 4 | A stock's page showed the older rule's hit rate ("its strong BUYs beat SPY ... of the time") under the stricter rule's BUY | Medium: the figure belongs to another rule, and the line above it says the shown rule trailed SPY | Read in `signal-card.tsx`; test failed first | Yes |
| 5 | The research view's table "Has each BUY beaten its base?" had no row for the BUY the pages now show, and called the records of the older rule "Every stock's BUYs" | Medium | Test failed first | Yes: first row, from buys1's stored run. It says no |
| 6 | The weekly scorecard named a side on two days and a t of 2, which chance alone gives 30 weeks in 100 | Medium | Student's t; counts below | Yes, by the registered wording |
| 7 | Under $10's empty BUY list did not say that most of its names can never be one | Low | Counts below; test failed first | Yes |
| 8 | The first list of the ten fastest accelerations would have held a landlord whose kept revenue is its fee income, about 1% of its real revenue | High: a list, once written, is never changed | Seven quarters worked out again; two stored sources; test failed first | Yes, for the list, by a registered input rule |
| 9 | The same wrong revenue reaches stock pages and the Undervalued list for other landlords | High | Section 6 | No: counted, and a rule proposed for the next round |

## 1. The stricter BUY

Every stock the older rule reads up (633) and every other rated stock from $5 with $20M a day (1,566) was read again: 2,199 stocks, up to 294 closes each, as each stock's own page serves them. The trend, MACD, RSI, three-month strength, the margins, the 52-week high and SPY's average were worked out by code written for this round. No function of the site was used.

| The site's word or first reason | Site | Recount |
|---|---|---|
| BUY | 41 | 41, the same names |
| Weak uptrend | 421 | 421 |
| Under $5 | 34 | 34 |
| Usual daily trading not known | 26 | 26 (25 of them traded under $100,000 on the day) |
| Under $20M a day | 71 | 71 |
| Another share class of the company is kept | 1 | meets every other condition; the more traded class is on the list |
| Under a year of closes | 1 | listed in February 2026 |
| More than 5% below its high | 38 | 38 |
| Not read up by the older rule | 1,566 | 1,566 |

- **Do the named reasons hold?** Yes, all 592. 442 of them miss two or more conditions; the page names the first in a fixed order, which is fair but is not the only reason.
- **Traps looked for.** Four closes within 5 cents of $5, six within 5% of $20M, 27 within half a point of the 5% line, 62 at a new high on the day (9 of them BUYs): all on the right side. No BUY has a one-day move over 40% in its year, so no missed split. ADRs: 15 read up by the older rule, none a BUY (10 weak, 5 under $20M).
- **Dollar volume** is the site's stored figure. An earlier pass worked it out from stored volume for the names whose history reached the day; none changed sides of $20M.
- **SPY's own average.** SPY closed 0.43% above its 200-day average. A fall of about 0.4% on the next session ends every stock BUY at once. SPY fell that much on 27% of the last 252 sessions, so an empty list soon would be the rule working. The page then says so.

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

## 5. The first list of the ten fastest accelerations

Asked for before the first list is written. The seven quarters behind each of the ten names in the dry read were worked out again from the kept copies.

- Nine of the ten are real accelerations in filed revenue. Six of the nine agree with a second stored source. For two the copy is the only source. For the ninth the second source is higher from 2025's fourth quarter and would not call it speeding up; the copy holds the tagged revenue the rule names, so it stays.
- **One is a wrong input.** Its copy holds $1.5M to $5.3M a quarter as revenue; the second source gives $385M to $400M. The copy's own operating cash flow is over $148M in every quarter. On the full figures its growth is not speeding up.
- **Cause.** The reader of the filings takes the contract-revenue tag first. For a landlord that is fee income; rent is outside it. It is not a sale gain, a change of tag between quarters, or a subtraction of year-to-date sums.
- **Fixed for the list only**, by a new input rule (2026-12-28-audit29-accel-partial-revenue-left-out): a company is left out, and counted, when operating cash flow is above revenue in all 7 quarters read. A missing cash flow keeps it in. The rule was written after the ten names were seen, removes one of them, and no return was read. No threshold, order or formula of the frozen rule changed.

## 6. How far the wrong input reaches

**The count asked for (over 20% from the older source, by sector) is not known yet.** The site has no read that sets the two stores side by side. This round adds one, owner-only and counts only; it can run after the deploy (check 8).

What can be read today is the Undervalued list of 2026-12-24: 2,295 companies, 2,069 of them with a sales figure. A company is counted when its twelve-month profit, operating profit or free cash flow is above its revenue.

| Sector | On the list | With a sales figure | Above revenue |
|---|---|---|---|
| Real Estate | 121 | 121 | 15 |
| Health Care | 375 | 368 | 6 |
| Technology | 373 | 366 | 4 |
| Industrials | 358 | 351 | 3 |
| Basic Materials, Consumer Staples, Energy, Telecommunications | 231 | 229 | 4 |
| Consumer Discretionary, Utilities, other | 642 | 634 | 0 |
| Finance | 195 | 0 (the list uses no sales figure for banks and insurers) | not readable |

- 32 in all. This is a floor for the fault, not its size: a copy holding half of the revenue does not show up here.
- It is also not a list of errors. One large sale gain can put a year's profit above revenue honestly. The 15 landlords are the clear pattern; the other 17 need the second source.
- Three of the 32 are BUYs by the list's own value check. None is a landlord, and their value is 0.1 to 2.3 times sales, which fits a one-off gain and not a missing part of revenue.
- **Visibly wrong today:** the header's profit margin and the price to sales of those landlords, and their EV/sales on the Undervalued list. 15 landlords worth $1B or more show over 40 times sales there.

**Where the kept revenue is shown or used**

| Surface | What a part of revenue does there |
|---|---|
| Stock page, header "Profit margin" | Far too high. For the landlord above, about 7,500% |
| Stock page, "Company figures from its filings" | Revenue, price to sales and margins on the part only |
| Undervalued: sales yield, EV/sales, Altman Z | The company looks dear on sales, so its score is too low |
| Growth card on the stock page | Right today, from the older source. It moves to the SEC copy when that holds a newer quarter, so it turns wrong with the next reports |
| Explosive and breakout reads that take sales growth from the copy | Growth of the part, not of the company |
| `sec-history` model readings (revenue up, revenue down) | Same tag order, so the same fault for past dates |
| The ten-fastest list | Gross cases now left out |

**Proposed rule for the next round, not built.** For one period, read the total-revenue tag (`Revenues`) before the contract tags when a filing states both, since contract revenue is a part of the total. Where no total is filed, add lease income for landlords, and net interest plus other income for lenders, from tags checked on real files first. Never mix two tags inside one company's quarters. Bump the reader's version, and let kept copies renew at the ordinary weekly pace, so the SEC is not asked for thousands of files at once. The raw files are not stored, so which tag holds each company's total is not known yet.

## Check after the deploy

Database calls inside minutes 0 to 9 of each half hour.

1. `/api/jobs?mode=sig17-scorecard`: `shownCalls` is `{called: 6, changed: 3, toTooFew: 3, toNoClear: 0}` until a new day is graded, and each week has `reads` and `shown`.
2. Track record, Weekly progress: Props 2026-W52 says "too few to read", and the note says to read its all-weeks line.
3. Sources, Research view, "Has each BUY beaten its base?": the first row is "Stock BUYs on every page", No, -0.26%, t -0.7.
4. Any stock that reads LEANS UP: its card has no line starting "On past dates (" that says "its strong BUYs". A fund that reads up still has one.
5. Under $10, All stocks: the note names $5 and $20M; the BUY filter's empty state says no stock there meets the rule.
6. After a weekday's session, from 18:20 New York: `/api/quotes?futurebases=1` (with r1228g) gives LE=F a `prev` read after midday, and SOL=F's `prev` is not that session's own last price. No `at` falls between 17:00 and 18:00 New York.

7. `/api/jobs?mode=buys7-dry`, before the first list is written: ten names, `partRevenue` of 1 or more, and the landlord gone. Look at the name that moved up.
8. `/api/collect?only=audit1&family=audit29&step=revenue-part`: the exact counts by sector and tag for section 6.

## Not verified

- How many kept copies are over 20% from the older source, and any figure for banks and insurers: check 8 after the deploy.
- Which filing tag holds the total revenue of the companies affected: the raw files are not stored, and the site's SEC reads were paused after a refusal when this was read (2026-12-28 06:00Z).
- The stricter BUY was checked for one session, the only one stored. The likely-laggard condition is not in force before January 2027, so it could not be checked.
- The closes are the site's own stored closes. Whether they equal the exchange's was not checked here.
- Dollar volume and company class were read from the store, not worked out again for all 2,199.
- From 17:00 to 18:00 New York the six crypto futures still show their change since the session's own settlement when the server holds no kept settlement. With one, the change is now right (72 saved rows over three days were off by over 0.3 points).
- A contract change after the last read before 17:00 would still be measured wrongly. None is in the saved rows.
- The live pages were not opened from this Mac. The runs read them from Actions.

## Next rounds

- The revenue tag rule of section 6, with the counts of check 8 first.
- If Props weeks should be readable, register a rule for groups graded on four days a week.
- Store the contract month with each futures price, so a change of contract is seen and not inferred.

## Changelog lines

- fix: A finished futures day is measured from the contract it ended on. When a symbol changed contract mid-session, the change could use the other contract's settlement.
- model: Weekly progress names a side only with 5 graded days and a stronger result for that many days. 3 of its 6 one-sided weeks now say "too few to read".
- fix: A stock that reads LEANS UP no longer shows the older rule's past hit rate. The research view now lists how the stricter rule did: it trailed SPY.
- fix: The Under $10 list says why most of its names can never read LEANS UP: the rule needs $5 a share and $20M of trading a day.
