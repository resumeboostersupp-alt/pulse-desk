# ratings2 buy-ratings and Screener audit (2026-12-21)

The second of three audits of "the screener and all of our buy ratings". It starts from the code and the stored rows, not
from signals1's conclusions.

## How this was read

- **Live rows:** `/api/collect?only=audit1&family=screener` (a read-only check added by this audit), read 2026-12-21
  09:30Z for session 2026-12-18, before pipeline7's repair of the stored prices ran. It works each figure out again from
  the stored closes with separate arithmetic: `src/lib/ratings2/screener-audit.ts`.
- **Forward records:** `/api/collect?show=<kind>&limit=60`, read 08:30Z.
- **Coverage:** `/api/jobs?screener=status`, read 08:05Z, 09:00Z, 09:03Z and 09:30Z.
- **Reads:** curl with the cron secret, inside the DB window. No browser, no outside host, nothing written.
- **Hit rate:** the share of names that beat SPY after costs, unless a row says otherwise. **Base rate:** the same share
  among every name the same test read.

**The headline: no stock BUY rating has a graded forward session yet (n = 0), so no live hit rate can be compared with a
base rate.** One explosive-move record has three graded sessions, too few to judge (section 8).

## Do signals1's fixes hold on real rows?

| signals1's fix | Holds? | What the rows show |
|---|---|---|
| F1: moves counted in trading sessions | Partly; fixed here | It emptied the 5- and 20-session moves of the largest stocks, and most day moves: their own packs held one close (AAPL: 1). The hotfix brought back 2,453 rows (15,138 to 17,591 measured) |
| F1: a missing session gives an empty move with a reason | Partly; fixed here | True for the day move. 322 stock and ADR rows had an empty figure and no reason, and a rated row never showed its reason on the page |
| F2: a session the rule could not read is not written empty | Code holds; live not seen | The four empty sessions (12-15 to 12-18) stay as written. The first real one is due after the 2026-12-21 close. The same fault was still open in three other records (R2, R3) |
| F3: base rate beside the hit rate | Partly; fixed here | The base for BUYs outside the $1B+ scan mixed thin names into a rate for liquid ones (R4) |
| Rating filters and presets | Hold, except the record filter | All 84 sampled members of seven presets fit their definition. "Under a forward test" also took in funds and thin stocks, which no record judges (C4) |

**One error in signals1's audit:** it says none of the ratings in its section 8 is graded. `explosive-board-day` has three
graded sessions.

## Per rating

### 1. Signal card BUY / SELL ($1B+ scan), and Signals today

- **Forward:** n = 0. `signals1-day` holds 4 sessions with 0 names each; none graded.
- **History:** as signals1 gives it (NO EDGE for its three indicators).
- **One reading per stock:** the stored card and the Screener row agree on all 2,360 $1B+ stocks compared.
- **Lookahead:** none found. It reads closes to the session and is written after the close.
- **Survivorship:** a name with no closing price at the horizon is left unlabelled. That is the registered scorer; reported only.

### 2. Every stock BUY (listings outside the scan)

- **Forward:** n = 0 (`screener2-wide-day` has no rows; its first session is 2026-12-21).
- **R2, fixed:** the once-a-session row would have been written for good even if the rule had read nothing.
- **R4, fixed:** the base rate now counts the names the BUY is chosen from, $1M+ a day.
- **Coverage:** 14,640 of 25,998 listings carry a reading.

### 3. Best buys and Opportunities

- **Forward:** n = 0 for both (no rows yet).
- **R3, fixed:** they are written only when at least half of both the $1B+ stocks and the other listings were read.
- **Split handling, fixed:** a $1B+ stock is graded on split-adjusted closes. Before, a 2-for-1 split would have read -49.5%.
- **Ties:** broken by dollar volume, then symbol, so the order is stable.
- **Concentration:** of 209 tradable BUYs, Health Care is 63 (30%, against 15% of the tradable listings read), Consumer
  Discretionary 47, Technology 44; Finance is 7 (3%, against 17%). Described, not changed.
- **One company twice:** BATRA with BATRK, and BH with BH-A, are both BUYs. Two rows are not two independent ideas.
- **Wording, fixed:** the header said every name was still being tested. BUYs outside every record are not.

### 4. learn5 best-buy formula

- **Forward:** n = 0; it waits for the first likely-laggard list (2027-01-04).
- **C6, fixed for the live record (amendment first):** 1,652 of the 2,391 rated stocks (69%) hold the same model chance,
  0.4325. The code ranked equal chances by the order they arrived in, so among tied names the one Best buys put last
  would have been picked first. They now share one rank, then go by symbol, as the entry says.
- **Still open:** with that many ties, much of the live top ten will be decided by the strong mark and then the alphabet.
  The history result (+4.02% at 20 sessions) ran on the order of its own stock list, so it may lean on that order. It is a
  scored entry, so it was not re-run; only a new registered study can answer it.

### 5. Model rating (wl-1)

- **Forward:** n = 0; 1 session stored (2026-12-18). Bands: 2,156 none, 131 sell, 104 strong sell, 0 buy.
- **Disagreement:** 2 of 155 Signal card BUYs (IHS, RNW) are rated sell by the model. Both ratings are shown; neither has passed.
- **Not changed (scored):** its history check compares with 50% instead of the base rate, and no sell-side base rate is stored.

### 6. Likely laggard

- **Forward:** none yet. Scored; not changed.

### 7. Undervalued

- **Forward:** n = 0; 1 cohort (2026-12).
- **Recomputed:** score, tilt, valuation, P/E and signal on the 100 rows of the page: 0 errors. None used a filing dated after the session.
- **C5, fixed (amendment first):** 3 of its 24 BUYs (CVGI, SCHL, DBI) are stocks whose Signal card reads Sell. The verdict
  looked only at $1B+ stocks, and printed "no sell signal" for the others without having looked.
- **Coverage is thin:** 2,201 of 2,327 ranked stocks had unclear quality; 22 passed.
- **Concentration (top 100):** Consumer Discretionary 25, Technology 21, Industrials 17, Health Care 14, Finance 9.
- **Minor, not changed:** the monthly record could use a filing made between the close and the build.

### 8. Board rules, Under $10, breakout, swing and explosive

- **Forward:** rows are written for each. In the rows read, only the explosive board is graded.

| Explosive board, 3 sessions (12-07, 12-09, 12-10) | Listed | Every panel stock |
|---|---|---|
| A one-day explosive move within 5 sessions | 11 of 137 (8.0%) | 46 of 1,370 (3.4%) |
| The bigger run | 1 of 137 | 2 of 1,370 |

  Three overlapping sessions are too few to judge. It measures size, not direction. No row exists for session 12-08.
- **History:** unchanged from signals1's table.

### 9. Screens, 52-week and 3-month chips

- **Forward:** `signals1-indicator-forward` starts 2026-12-22 and is read from the stores later.
- **C2, fixed:** a price that never moved all year counted as a new 52-week high.

## The Screener, column by column

**50 stocks drawn from the $1B+ scan and from the rest, and the 50 largest, all worked out again.**

| Column | 50 drawn: same / apart / correctly empty / not checkable | 50 largest: same / apart / correctly empty / not checkable |
|---|---|---|
| Close | 49 / 0 / 0 / 1 | 49 / 0 / 0 / 1 |
| Day move | 38 / 0 / 12 / 0 | 49 / 0 / 1 / 0 |
| 5-session move | 37 / 0 / 13 / 0 | 49 / 0 / 1 / 0 |
| 20-session move | 37 / 1 / 12 / 0 | 49 / 0 / 1 / 0 |
| × usual move | 38 / 0 / 12 / 0 | 49 / 0 / 1 / 0 |
| 52-week range and high | 44 / 0 / 2 / 4 | 47 / 0 / 3 / 0 |
| 3-month high and low | 40 / 0 / 10 / 0 | 49 / 0 / 1 / 0 |
| BUY reading | 37 / 0 / 13 / 0 | 47 / 0 / 3 / 0 |
| × usual volume | 9 / 0 / 40 / 1 | 0 / 0 / 49 / 1 |

- "Correctly empty": the stored closes cannot give the figure either. "Not checkable": the closes this check reads do not reach it.
- **A wider draw of 200** found two stocks apart, both $1B+: UWMC (20-session move -10.3%; the stored closes give -3.7%) and
  HLIT (5-session 9.8% against 8.5%; 20-session 5.4% against 7.6%). HLIT's stored closes show the move started one session
  too early. pipeline7's repair of the stored moves is meant to correct such rows; to be read again after it runs.
- **Volume:** the scan keeps one session of volume a day, so × usual fills in as sessions are added.

**Presets, 12 members of each checked against the definition.** All fit: LEANS UP today (416 members), under a forward test
(208), cheap and improving (2,037), near its high on volume (44), under $10 (10,337), new 52-week highs (2,624), unusual volume
(607). Earnings in 10 days (28) and insider buying (54) cannot be checked from closes. The "under a forward test" check
covered the BUY reading and $1M+ a day only, not whether a record judges the row; C4 fixes that.

**Stale inputs:** sector 2026-11-29, short interest settled 2026-11-30, earnings 2026-12-21, newest insider purchase 2026-12-16.
Each row shows its own date. Rows were last built 09:02Z.

### Rows that lost their figures after signals1 (21,343 measured, then 15,138)

- **2,453 came back with the hotfix.** They were $1B+ stocks wrongly emptied.
- **3,752 stay empty, and should.** They are thinly traded listings with missing sessions: no close the session before, and
  none 5 to 7 sessions back. The old figure counted stored closes, so a "5-session move" could span weeks.
- **How that count was made:** 21,343 less 17,591. It is a net figure, because about 300 listings joined in between. On the
  live rows, 5,611 unmeasured listings outside the scan carry the reason "Trades on fewer sessions" and 295 name the missing session.
- **Cross-check:** in the draw of 200, all 60 rows without a 5-session move were empty in the separate recompute too.
- `empties.heldBack` in the check now counts these rows directly; it reports after this patch is live.

## Errors found and fixed

| # | Error | Test |
|---|---|---|
| R1 | The largest stocks showed no 5- or 20-session move, and most no day move | ratings2-hot H1 |
| R2 | The other-listings BUY record could keep an unread session for good | ratings2-hot H2 |
| R3 | Opportunities and Best buys could be written from a half-read session | ratings2 R3 |
| R4 | Base rate mixed thin names into a rate for liquid ones | ratings2 R4 |
| R5 | Three records would grade a $1B+ stock across an unadjusted split | ratings2 |
| W1 | Best buys header said every BUY was being tested | ratings2 W1 |
| C1 | Empty moves without a reason (322 rows), or with one the page did not show | ratings2-c C1 |
| C2 | A price that never moved counted as a new 52-week high | ratings2-c C2 |
| C3 | A $1B+ stock's moves would span a recorded split | ratings2-c C3 |
| C4 | Funds and thin stocks were called "under a forward test" | ratings2-c C4 |
| C5 | Undervalued BUY on a stock the Signal card reads Sell | ratings2-c C5 |
| C6 | The formula's live picks depended on the order of tied names | ratings2-c C6 |

Failing-first output: `research/ratings2/failing-first.log`.

## Amendments (each in its own commit, before its code; no scored entry, verdict or pass bar changed)

- `2026-12-21-ratings2-wide-unread-session`
- `2026-12-21-ratings2-opportunities-unread-session`
- `2026-12-21-ratings2-scan-stock-label-closes`
- `2026-12-21-ratings2-undervalued-sell-other-listings`
- `2026-12-21-ratings2-formula-tied-chances`

## What changed since the previous audit (signals1)

- The largest stocks have their moves back, and every empty figure can say why.
- Five forward-record faults were closed before any of those records had a graded session.
- The record filter, the Best buys header and the Undervalued verdict no longer claim more than was checked.
- The explosive board is graded for three sessions; signals1 said none was.
- The formula's tied model chances are new here, and put a question over its history result.
- A person can run the whole Screener check again with one read-only address.

## Left, and why

- **UWMC and HLIT:** wait for pipeline7's repair, then one more read.
- **First non-empty Signal card record:** due after the 2026-12-21 close. The Opportunities and other-listings records: from
  about 05:00Z on 2026-12-22.
- **The formula's history with tied chances, wl-1's 50% check and the missing sell-side base rates:** scored entries; for a
  new registered study.
- **Four empty `signals1-day` sessions:** stay as written.
- **Survivorship in the graders:** registered scorers leave a delisted name unlabelled.
- **A split Marketstack and Yahoo have not both listed yet:** the move stays wrong until it is recorded.

## Skipped as low value

- Folding two share classes of one company into one row.
- A sector cap on Best buys: it would change a registered order.
- Checking earnings dates and insider purchases against their source again: other builders' nightly checks read them.

## Changelog lines (for the integrator; 9 locales per the changelog rule)

- **fix:** Screener: when a 5-day, 20-day or day move is empty, the row now says why. You can tell missing data from no move.
- **fix:** Screener: a price that has not moved all year no longer counts as a new 52-week high. You can trust that screen's list.
- **fix:** Screener: a large stock's moves are counted on today's shares when it splits. A split no longer looks like a crash.
- **fix:** Screener: "under a forward test" now covers only the ratings a test judges. Funds and stocks trading under $1M a day
  are marked as not judged.
- **fix:** Undervalued: a smaller stock whose Signal card reads Sell is no longer marked a buy (CVGI, SCHL and DBI were). The two
  no longer contradict each other.
- **model:** The best-buy formula's live record treats stocks with the same model chance as level, instead of ordering them by
  chance of arrival. Its picks no longer depend on list order.
