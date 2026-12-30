# fund1: what funds hold, the ground

Entry `2026-12-30-fund1-what-funds-hold`, alone in its commit, before one holdings report was read. Everything is built and OFF. **No file of the SEC was seen in this round**: sec.gov may not be asked from here, and the site's readers rest until 2026-12-31. What the files look like is an assumption until the probe has run (section 1).

**In short.** The SEC puts all holdings reports (13F) of a quarter into one file. The site can read it in about 30 pieces, after every other SEC reader. The newest two quarters are kept in full, about 25 MB each; older ones as sums, about 4 MB each. 45 quarters are open. Nobody is called hedge-fund-like until a rule has passed on managers it was not written on.

## 1. The source

One zip file for three months of filing days, since 2013. Until 2023 it is a calendar quarter ("2022q4"); from March 2024 it runs from March, June, September or December ("01sep2026-30nov2026"), so one file holds one quarter's reports. All that is assumed is in `src/lib/funds/tables.ts` (ASSUMPTIONS), and the probe checks each line of it:

| Assumed | If it is wrong |
|---|---|
| Address and names of the files | A name on the SEC's own page goes before ours |
| Parts of a file can be asked for | This way falls; see the table below |
| 70 to 120 MB packed, holdings 350 to 500 MB unpacked, about 3 million lines | More pieces |
| Six tables with known columns, tab between fields, dates like 14-NOV-2026 | Nothing is stored until the parser is mended |
| **The filing date is there, the minute is not** | |

**The minute.** The file has only the day. So a report counts as known from the open of the next market session, whatever its minute. The minute itself would cost one request a manager (about 9,000), which brings it for all of that manager's reports at once. Not needed for the tab; proposed only if a later test needs it. The probe lays one report's day beside the SEC's minute.

**Too big for one call of the site.** Three ways, a quarter each:

| Way | Requests | MB | Time | |
|---|---:|---:|---|---|
| **Pieces of 4 MB through the site, put together in GitHub Actions** | 26 to 31 | 100 to 120 | three half hours, 12 requests each | **Built** |
| The site reads and unpacks the whole file in one call | 2 or 3 | same | 90 seconds for all of it, storing included | Cannot be resumed; too tight |
| Single reports, one text file each | about 10,000 | about 1,500 | 11 days at 900 a day | Not for whole quarters |

Newest two quarters: about 60 requests, 200 MB, one day. All 43 older ones: 700 to 1,000 requests, 2 to 3 GB, about three weeks at two quarters a day.

**What this way costs in freshness.** Managers file up to 45 days after the quarter's end; the SEC's file covers filings to the end of that month and comes some weeks later. So the tab would be about a month behind the filings. Single reports of a few hundred chosen managers in the week they are due (300 to 600 requests) would close that gap. Proposed for a later round, once the kinds are known.

**The probe.** `/api/jobs?fund=probe` says what it would ask. With `&go=1` it asks: at most seven requests, about 3 MB at most from the files, nothing stored but whether each assumption held. The code itself refuses before 2026-12-31 22:00 UTC.

## 2. What is kept

Migration 0395, four new tables, additive.

| Table | One row for | Holds |
|---|---|---|
| `fund_managers` | a manager | SEC number, name, state, kind (empty until the rule passes) |
| `fund_stocks` | a stock number (CUSIP) | name, class, the site's listing it was matched to and for which quarters |
| `fund_reports` | a report | quarter, day filed, role, lines, value, unit and why, share of the ten largest, options, funds, other managers named, double of whom; its positions, packed |
| `fund_stock_quarters` | a stock and quarter with three holders or more | holders, shares, reference price; bought, sold, new, closed (filled in round 2) |

**Room**, weighed on a made-up quarter of a million lines in a real store (4.5 bytes a line packed). Real lists are less regular, so half as much again to twice is allowed for:

| Choice | MB a quarter |
|---|---:|
| One table row a line | about 330 |
| Each report packed small, with sums | 18 to 29 |
| **Sums a stock and a manager only** | **about 4** |

The database is over 3,000 MB against our own alarm at 2,000. Proposed: **two quarters in full first, about 50 MB; then the five others since 2025 as sums, about 75 MB in all.** The older 38 would add about 150 MB; the tables stop at 150 MB together, so only about half of them fit. They matter for rounds 3 to 8, not for the tab. An older quarter is stored whole at first. Its positions are then taken into a folder outside the repository (`fund=part`) and emptied by hand (`fund=trim`), so about four can wait at a time.

**Rules**, each with its test (`src/lib/funds/clean.ts`):

- **First filed counts.** Corrections and later additions stand beside it with their own day.
- **Unit.** Thousands of dollars before 2023-01-03, dollars after. Who got it wrong is found by laying each report's prices beside everybody else's: a thousand times off is mended and marked; anything else unclear loses its money, not its shares.
- **Told twice.** A child named by its parent with the same shares (80 in 100), or two lists of 20 stocks or more that are alike in 90 of 100: one is left out of every sum. Its own page still shows it.
- **A line far off** (five times the usual price): left out and counted.
- **Closed years.** A quarter is closed if its end or its last filing day falls in 2023 or 2024. So the end of 2022 is closed too, because it was filed in 2023. The table itself refuses such a row.

**The closed quarters on the tab: my proposal is not yet.** Someone who looks at a list of what funds bought in 2023 will build the next rule on it. Show them only after the tests of rounds 5 to 8 are scored, as plain history. Until then the first change the tab can show is from March to June 2025.

## 3. Tickers

In this order (`src/lib/funds/names.ts`): the open identifier (FIGI) some reports carry, equal to the one we store; else the same name and class with exactly one candidate, and where we hold a close of that day it must lie within 10 in 100. Two numbers that claim one ticker by name alone: neither gets it. The rest stays "not matched", counted by value.

200 matches are drawn by lot and read (`fund=names&lot=1`). Over 4 wrong, and only matches with an identifier or a price are used until the rule is mended. **Not done: there is nothing real to read yet.** The SEC's fails-to-deliver files carry number and ticker with dates; when their trial (not before 2027-01-04) has passed they can go before the name.

The stock number itself is owned by others. It stays in the store: no page, no answer, no log, no file here. A test looks for it in every answer.

## 4. Who is what

Eight kinds: hedge-fund-like, index house, bank or broker, adviser to private clients, pension or endowment, insurer, company or family, unclear. From a manager's own filings alone.

`scripts/fund1-labels.mjs` draws the lot, prints the sheet (name, state, number of stocks, ten largest, options, funds, turnover, size; never the rule's answer), seals the labels and judges. 300 to learn from, 300 kept aside, 60 read twice.

**Bar for a kind:** at least 10 sorted into it, 85 in 100 right (90 for hedge-fund-like), the lower end of the 90% range at 70, half of its managers found. A kind that misses is shown as "unclear".

`src/lib/funds/kinds.ts` holds **version 0, a draft, untested**. The judge refuses it, and `shownKind()` answers "unclear" for everybody.

**Who is missing from all this:** managers with under $100 million of such holdings; positions reported by a parent (the notices are counted); positions held back as confidential; bonds, foreign listings and shorts.

## 5. The reader

`src/lib/funds/store.server.ts`, `fund-holdings.yml`, `scripts/fund-holdings.mjs`. Two switches, both OFF: the newest two quarters, and older ones.

- **Last in line.** From minute 8 of a half hour; only when the same day's papers are done; and after cause3's papers for as long as they have work and requests left that day. Same lease, pace and shared pause.
- At most 12 requests a half hour and 120 a day, counted before they leave.
- 403 or 429: every SEC reader rests for a day.
- A run that dies stores no half quarter as finished; the next one takes it up. A file that changed in between throws the plan away. Three answers in the wrong shape stop it until the parser is mended.
- **One helper was touched.** `secRequest` takes one more, optional, argument: which part of a file. Without it the request is as before; a test holds that. The tests of the same-day reader, the forward records of filings and cause3's paper reader pass unchanged.

## 6. The lists

`src/lib/funds/moves.ts` makes the changes between two quarter ends, the six lists, a manager's page and a stock's page. `scripts/fund1-second.py` was written apart, from the entry, and starts from the raw tables. On four made-up markets of about 120 managers both gave the same changes, the same counts for every stock and the same six lists; each of seven rules changed by hand was caught. They also found what was put in: a 4 for 1 split, a 1 for 10, a stock under a new number, a child, a silent twin, a report in the wrong unit. This says the programs do what the entry says. It says nothing about real funds.

## 7. The tab, in words

**Name:** "Funds" in the menu, not "Hedge funds", until the rule for kinds has passed.

**At the top, always:** "What large US managers held at the end of September 2026, as they told the SEC up to 45 days later. No short positions, no price paid, no day of purchase. They may have sold since."

| Part | What it shows |
|---|---|
| Choice | Quarter; kind of manager (all, and each kind that passed); stocks or exchange-traded funds; search for a manager or a stock |
| Six lists | Most bought, most sold, new, closed, most widely held, biggest bets. 20 rows, more on demand |
| A row | Stock, managers who bought and who sold, money at the quarter-end price ("not what was paid"), holders now and before |
| A manager | Its list, largest first, with share of the whole, bought, sold, new, closed; how much of its list turned over; other quarters; corrections with their day; "also reported by ..." for a double |
| A stock | Who holds it, most shares first, what each did; one line on the stock's own page leads here |
| Below | How many reports, how many left out and why, what share of value has no ticker |

**Beside every number:** "as of 30 Sep 2026", and "filed 14 Nov" on a manager's page, "filed 1 Oct to 30 Nov" on a list. Without the quarter before: "first report", never "new". Small changes near the reporting line: "too small to tell".

**Not on it:** an arrow, a score, "follow", a gain, the word BUY. No BUY rating elsewhere uses any of this until a test has passed.

On a phone: the choice folds into one line, the lists are one at a time, a row is stock, buyers, sellers.

## 8. Routes, in order

1. Merge and deploy (migration 0395, four empty tables).
2. `GET /api/jobs?fund=status` : off; `openQuarters` 45, newest 2026-09-30.
3. From 2026-12-31 22:00 UTC, at minute :08 or :38: `GET /api/jobs?fund=probe`, then in the same or a later half hour `GET /api/jobs?fund=probe&go=1`. If `mayAskNow` names a reader before it, wait for the next half hour.
4. Read `checks`. All `ok`: go on. One not: do not switch on; the parser is mended first (fund2, step 1).
5. Owner's yes, then `GET /api/jobs?mode=fund-holdings-on`, and start `fund-holdings.yml` by hand (or wait for 15:57 or 21:57 UTC).
6. `GET /api/jobs?fund=status`: `stored` has 2026-09-30 with `usable: true`.
7. `GET /api/jobs?fund=names&quarter=2026-09-30&lot=1`: the counts and the 200 to read. `&go=1` only after they were read.
8. Older quarters: `mode=fund-holdings-back-on`, a decision of its own. After every few quarters: `fund=part&quarter=...` until `next` is empty, then `fund=trim&go=1`.

## Changelog lines

- data: A reader for what large US fund managers report to the SEC each quarter is built and off. It will read only after all other company filings of the day are done.
- model: What counts as a fund's buy, sale, new or closed position is fixed before one report was read. No fund is called hedge-fund-like until the rule that says so has been tested.
- data: Data status has a line for it. No page shows any of this yet.

## For the owner

| Question | Answer |
|---|---|
| Can I see what funds buy? | Not yet. The ground is laid; the tab comes with the next round, once the first quarter is read. |
| How many funds? | All that must report, not a chosen list. I expect 7,000 to 9,500 a quarter; not counted yet. |
| How fresh? | Always old: holdings at a quarter's end, told up to 45 days later, and the SEC's file comes weeks after that. |
| Does it say what to buy? | No. Whether such buying was followed by gains is asked in rounds 5 to 8. I expect little from the filing day on. |
| What does it cost? | No money. About 50 MB for the newest two quarters, about 75 MB with all of 2025 and 2026, in a database that is over its own mark already. |

## Requests and storage

To the SEC: none. To our own site: none. No table filled.

## Not verified

- Everything about the SEC's files: address, size, columns, that parts can be asked for.
- Megabytes and hours: from made-up reports and from memory of the files' size.
- The rules for units, doubles, splits and new numbers have met only made-up cases.
- Tickers: no match was read. Kinds: no manager was read.
- That GitHub's machine gets its turns: cause3's reader goes first while it has work.
