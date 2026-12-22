# ratings3 buy-ratings and Screener audit (2026-12-22)

The third audit of "the screener and all of our buy ratings". It starts from the code and the stored rows, not from
signals1's or ratings2's conclusions.

## How this was read

- **Live rows:** `/api/collect?only=audit1&family=screener&n=200`, read 2026-12-22 13:30Z for session 2026-12-21 (rows
  built 12-22 11:32Z), and `&s=` for 20 named stocks at 14:00Z. Each figure is worked out again from the stored closes
  with separate arithmetic (`src/lib/ratings2/screener-audit.ts`).
- **Forward records:** `/api/collect?show=<kind>&limit=60` for 21 kinds, read 13:30Z.
- **Stores of named stocks:** `/api/collect?only=audit1&family=symbols`, 13:30Z and 14:00Z.
- **Reads:** curl with the cron secret, inside the DB window. No browser, no outside host, nothing written.
- **Hit rate:** the share of names that beat SPY after costs, unless a row says otherwise. **Base rate:** the same share
  among every name the same test read.

**The headline: no stock BUY rating has a graded forward session yet (n = 0).** The first records with names were
written for session 2026-12-21. The first grade is Best buys at 5 sessions, after its first session (12-22) plus 5. The
only graded buy-side record is the Explosive board, which measures size, not direction.

## Do the earlier fixes hold on real rows?

| Earlier fix | Holds? | What the rows show |
|---|---|---|
| signals1 F2 / ratings2 R2, R3: no session written from a half-read store | Yes | signals1-day 2026-12-21: 2,397 names. screener2-wide-day 12-21: 3,926. screener3-opps-day 12-21: 343. The four empty sessions (12-15 to 12-18) stay as written |
| ratings2 R1, F1: moves counted in sessions; the largest stocks have them | Yes | 200 drawn rows: 0 apart on every column (table below) |
| ratings2 C1: every empty move says why | Yes | `empty_without_reason` 0 of 13,920 other listings and 0 of 2,427 scan stocks |
| ratings2 C2: no 52-week high on a price that never moved | Yes | 1 of 989 highs shows no 5- or 20-session move (was 3 of 978). A flat month can end at a high, so 1 is not an error |
| ratings2 C4: "under a forward test" only where a record judges | Yes | 12 of 12 sampled members are BUYs at $1M+ a day |
| ratings2 C5: no Undervalued BUY on a card Sell | Yes | `buyThereSellHere` empty, of 169 Undervalued BUYs |
| ratings2 C6: tied model chances share one rank | Code holds; live not seen | learn5-formula-day has no session (it waits for the first likely-laggard list, 2027-01-04) |
| UWMC, HLIT apart after pipeline7 | Fixed | Both match on every column for 12-21 |
| 7 OTC closes apart (DPMLF, MJDLF, MOBQ, ENDGF, MMRGF, MLSS, MPNGY) | Fixed | All 7 match on every column for 12-21 (below) |
| CCC, BY, RCI, TEVA (rows missing a session) | Fixed | All four match on every column for 12-21 |

### Two numbers ratings2 left open

- **heldBack: 4,663 then, 3,791 now.** On the 12-18 rows, 4,470 of 4,663 lacked the close of the session before. On the 12-21
  rows, 12 of 3,791 do. pipeline10 found that Yahoo's batched daily answer drops a session whose close lies on the line
  between its neighbours. A thinly traded listing with no trade closes flat three days running, so its middle day is on the
  line and is dropped. Those sessions are now filled from stored closes. 3,791 is near ratings2's net estimate of 3,752:
  3,633 are OTC, 2 are liquid, and the median has 17 closes.
- **The 7 OTC closes.** On the 12-18 rows the shown close was the quote's last price (DPMLF 30.84). The daily bar in the
  pack, and Yahoo's previous close on the next day's quote, both say 30.50. Two of three reads agree, so the pack was
  right. On the 12-21 rows all 7 match the pack. No second outside source holds these names, so this is Yahoo against
  itself.

## Per rating

Base rates on history are learn8's (2026-12-21-learn8-rating-base-rates, 2024-02 to 2026-06, today's listings only).

| Rating | Forward hit rate (n) | Base rate | History, beside any stock |
|---|---|---|---|
| Signal card BUY ($1B+ scan) | n = 0 graded; 183 BUYs written for 12-21 | not yet | 20 sessions: 41.2% beat SPY, any stock 40.7% (n 39,049, gap t -0.7) |
| Signal card strong BUY | n = 0 | not yet | 41.5% against 40.9% (n 11,653) |
| Signal card SELL | n = 0; 259 written | not yet | 51.1% trailed SPY, any stock 50.8% (n 33,588) |
| Every stock BUY (other listings) | n = 0; 161 BUYs in 3,926 read (58 liquid) | not yet | none of its own |
| Opportunities | n = 0; 343 written | not yet | none |
| Best buys | n = 0; first session 2026-12-22 | not yet | none for its order |
| Best-buy formula | n = 0; no session | not yet | fair ties: +3.13% at 20 sessions (t 2.41, holds), +3.62% at 60 (t 1.28, does not hold); list order +4.19% |
| Model rating (wl-1) | n = 0; 2 sessions (12-18, 12-21) | not yet | strong sells trailed 46.0% against 48.0% for any stock; sells 49.5% against 49.1% |
| Likely laggard | none yet | not yet | 120 sessions: 70.1% trailed, any stock 59.9% (t 3.1) |
| Undervalued | n = 0; 1 cohort (2026-12), graded at 63 sessions | not yet | none |
| Explosive board (size, not direction) | 3 sessions: 10 of 123 listed (8.1%) moved 25% in a day within 5 sessions | 48 of 1,393 (3.4%) of its band sample | registered test separate |

### 1. Signal card BUY / SELL, and Signals today

- **Forward:** n = 0. signals1-day 12-21: 183 buy, 698 watch, 1,257 none, 259 sell. It was written 21:38Z, after the close
  and after pipeline10's re-measure.
- **Error found (W1, fixed):** the card said only "Rule not tested yet". learn8 has since measured the same rule on past
  dates: its BUYs did as well as any stock, within a point. The card, the Screener's note and Signals today now give that
  record, from learn8's stored run.
- **Error found (S1, not fixed here, pipeline11's):** SITM reads **Sell** on the card and the Screener. Worked out again on
  closes_daily it is **other**. The card's closes join the scan's rows to closes_daily (`closes-daily.ts unionSeries`).
  Two SITM scan rows (11-24, 11-25) are on the wrong share basis (pipeline11 fault 1). That breaks the join's check for a
  change of basis, and then the scan's own as-traded closes win: about 450 before the 3-for-1 split against 130 after. That
  reads as a crash, so the rule says Sell. The signals1-day record for 12-21 holds SITM as a sell. The judged cell is the
  BUY, so its score is not touched. pipeline11's remeasure repairs the two rows. The Screener check now prints the join's
  own count of stocks where the scan overrode the long store (`agree.union`).
- **Lookahead:** none found. It reads closes to the session and is written after the close.
- **Survivorship:** the $1B+ scan list is fixed in the repo (src/lib/universe-data.ts, built 2026-11-29, notes and
  preferreds dropped 12-20). Every forward record starts after it, so it holds no hindsight. A future rebuild that drops a
  name would leave that name's open records unlabelled. Keep the scan's names until their records close.

### 2. Every stock BUY (other listings)

- **Forward:** n = 0. 161 BUYs: 58 liquid, 50 thin, 53 very thin.
- **Splits:** an outside listing's pack is replaced whole by a long read when a short read disagrees by more than 2%
  (`mergePack`), so both label closes are on one basis. Dividends: price returns on both sides, as registered.

### 3. Opportunities and Best buys

- **Forward:** n = 0. Best buys writes its first session after the 12-22 close.
- **The same rating in three places:** Best buys and Opportunities read the Screener's own verdict column
  (`readOppInputs`), so they cannot disagree with the Screener row. The Signal card's stored view and the rows agree on
  all 2,359 scan stocks compared. The stock page works its card out in the browser. The check can now work it out on the
  server, by the page's own steps, for 16 rows, and hold each record and the Best buys top ten against the rows (`agree`).
  It runs after this patch is deployed.
- **Ties:** inside a tier the order goes by agreeing readings, then dollar volume, then symbol. It is stable from one
  read to the next. Because dollar volume breaks the ties, the top ten leans toward the largest names.
- **Concentration (242 tradable BUYs, 12-21):** Health Care 65 (27%, against 15% of the 3,581 tradable listings read),
  Technology 51 (21% against 13%), Consumer Discretionary 50 (21% against 18%). Finance is 7 (3% against 17%). It is the
  same tilt ratings2 saw: the rule follows momentum, and momentum sits in a few sectors. Described, not changed.
- **One company twice:** LILA and LILAK, BATRA and BATRK, BH and BH-A are BUYs together.

### 4. Best-buy formula

- learn8's fair-ties run answers ratings2's open question. With tied chances level it keeps +3.13% at 20 sessions (t
  2.41), against +4.19% in list order, so about a quarter of the first figure leaned on the order. At 60 sessions it does
  not hold. The Best buys note already says this, from the stored run.
- **Live ties:** on 12-21, 1,641 of 2,385 rated stocks share one chance, 0.4325 (69%).

### 5. Model rating

- **Forward:** n = 0. 12-21: 129 raw sells and 98 raw strong sells. Every shown rating is HOLD (`shown` 0 on all 2,385), as
  its failed history test requires.
- **Disagreement:** CZR, IHS and MAIN are card BUYs that the model's raw call puts on the sell side. The page shows the
  model as HOLD, so the two shown ratings do not clash.
- learn8: the model's strong sells trailed SPY less often than any stock did (46.0% against 48.0%). The words say no
  more than that.

### 6. Likely laggard

- No list yet (the first is for 2027-01-04). Nothing changed.

### 7. Undervalued

- **BUYs went from 24 (12-18) to 169 (12-21).** ratings2 found 2,201 of 2,327 with unclear quality. The likely cause is the
  filings reader filling in quality figures. The monthly record (2026-12, 2,347 names) is fixed as written, so its grade is
  untouched. The check now prints the list by tier and verdict (`ratings.under.tiers`) so the change can be read to its
  cause.
- **Error found (W2, fixed):** the line beside the Value badge on a stock page began "Buy: ranked N of M" while the badge
  read LEANS UP. It now begins with the list's own words: "Leans up, not a proven edge".
- **Release times:** each fiscal year is taken when its period END is on or before the read day. A filing made after the
  read day is not checked, and a restated figure replaces the first one. For the live monthly record this is harmless:
  the store holds only what has been filed. A rebuild of a past month would see later filings and restatements. The
  comment says "filed by the read day", which claims more than the code checks. Reported, not changed: this is a
  registered record's input.

### 8. Explosive board, and records read before pipeline10's fill

- **Error in ratings2's audit:** it counted 12-07 as one of the board's three graded sessions. 12-07 is the paused first
  entry's session (board-v1), and the tally leaves it out. This record's graded sessions are 12-09, 12-10 and 12-11:
  10 of 123 listed stocks (8.1%) moved 25% in a day within 5 sessions, against 48 of 1,393 (3.4%) of the band sample.
  The bigger run: 2 of 123 against 3 of 1,393. Three sessions are too few to judge.
- **Fix (D1):** 12-09 and 12-10 were graded (12-17 and 12-18 21:46Z) before the dropped days were filled (2026-12-21
  14:03Z). Their 5-session windows may run one session long. The record's table now says so. 12-11 was graded after the
  fill.

**Which buy ratings' stored rows came from reads before 2026-12-21 14:03Z** (amendment 2026-12-21-pipeline10-dropped-days;
nothing is re-scored):

| Record | Rows from before the fill | Graded from them |
|---|---|---|
| signals1-day | 12-15 to 12-18, all empty | none |
| learn1-wl-day | 12-18 (written 12-20 04:04Z) | none yet |
| value1-month | 2026-12 cohort | none yet (63 sessions) |
| explosive-board-day (v2) | 12-09 to 12-18, 8 sessions | 12-09, 12-10 (shown on the page) |
| breakout-day, under10-setup-day, swing-setups-day, swing2-top20-day, squeeze-v3-day, explosive4-day, explosive-top-day | sessions to 12-18 | none graded in the rows read |
| cheap-a, cheap-b, buying-window | sessions to 12-18 | none graded in the rows read |
| screener2-wide-day, screener3-opps-day, screener4-best-day | none (first session 12-21 or 12-22) | none |
| learn5 and learn8 history | none: Marketstack and the v8 chart, which keeps every day | — |

**pipeline11's share-basis stocks:** of the 13 stocks with a one-session move over 45% that it names, CRCT and MBX are card
BUYs on 12-21, and CRCT is in Opportunities with an Undervalued reading. EMBJ (4-for-1) is a BUY too. COGT and SITM read
Sell, and SITM's Sell is wrong (S1). The rest read watch or none. All 13, and MIN, SITM, CBSH and EMBJ, are in learn1-wl-day; SENEB is not. CRCT, MBX,
EMBJ and COGT match the recompute from closes_daily on every column, so their readings stand.

## The Screener, column by column

**200 rows drawn by hash (80 from the $1B+ scan, 120 from the rest), session 2026-12-21, plus 20 named.**

| Column | 200 drawn: same / apart / correctly empty / not checkable | 20 named: same / apart |
|---|---|---|
| Close | 200 / 0 / 0 / 0 | 20 / 0 |
| Day move | 200 / 0 / 0 / 0 | 20 / 0 |
| 5-session move | 153 / 0 / 47 / 0 | 20 / 0 |
| 20-session move | 157 / 0 / 43 / 0 | 20 / 0 |
| × usual move | 172 / 0 / 28 / 0 | 20 / 0 |
| 52-week range and high | 179 / 0 / 21 / 0 | 20 / 0 |
| 3-month high and low | 172 / 0 / 28 / 0 | 20 / 0 |
| BUY reading | 143 / 0 / 57 / 0 | 19 / 1 (SITM) |
| × usual volume | 24 / 0 / 176 / 0 | 20 / 0 |

"Correctly empty": the stored closes cannot give the figure either, and the row says why (0 without a reason).

**Presets, 12 members of each checked against the definition:** LEANS UP today (470 members) 12/12; under a forward test
(240) 12/12; cheap and improving (2,673) 12/12; near its high on volume (49) 12/12; under $10 (10,086) 12/12; new 52-week
highs (989) 12/12; unusual volume (280) 11/12, 1 not checkable. Earnings in 10 days (17) and insider buying (56) cannot be
checked from closes.

**Stale inputs (fresh1's rule: amber past 1.5 cadences, red past 3.5):** rows built 12-22 11:32Z for the 12-21 close, so
fresh. Earnings 12-22; short interest settled 11-30 (published twice a month); Undervalued 12-21; card view 12-22 00:33Z.
Sector is from the stock lists of 11-29, which change rarely. The newest insider purchase is 12-16, the same as on
12-21's read. Whether the Form 4 reader is behind was not read; each row shows its own date.

## Errors found and fixed

| # | Error | Fixed | Test |
|---|---|---|---|
| W1 | The Signal card, the Screener's note and Signals today said "not tested yet" while learn8 had measured the rule's BUYs and SELLs within a point of any stock | The card shows the past record beside any stock's; the two notes say it in short | ratings3 W1 |
| W2 | The Value block's line said "Buy:" beside a LEANS UP badge | It starts with the list's own words | value/view.test.ts |
| D1 | The Explosive board's graded table did not say that two of its three sessions were graded before the dropped days were filled | One sentence under the table, from each outcome's stored grading time | ratings3 D1 (real rows) |
| A3 | No check read one stock's rating in its three places together: the row, the record written from it, and the stock page | `agree` in the Screener check | ratings3 A3 |
| E1 | ratings2's audit counted the paused entry's 12-07 session as the board's | Corrected above | — |

Found, not fixed here: **S1** (SITM's Sell, pipeline11's rows); the Undervalued comment that claims more than its filter
(a registered input).

Failing-first output: `research/ratings3/failing-first.log`.

## Amendments

None. No fix changes a registered test's inputs, rule, pass bar or verdict: W1, W2 and D1 are words, and A3 is a
read-only check.

## What changed since the previous audit (ratings2)

- Every forward record now has a session with names (12-21), and Best buys has its first tonight.
- The stored rows match the recompute on every column of 220 rows. ratings2 found UWMC, HLIT and 7 OTC names apart.
- The 4,470 rows held back for a missing session before were Yahoo's dropped flat days, and pipeline10's fill brought
  them back (12 left).
- learn8 answered two of ratings2's open questions: the formula keeps about three quarters of its gain with fair ties, and
  each rating now has a base rate from the same dates. The pages now say what that found for the Signal card.
- One new rating error was found: SITM's Sell, from a share-basis fault.
- Undervalued's BUY count rose sevenfold between reads. It is described here and not yet explained.

## Dry-run and read routes for the integrator (all read-only, in the window)

1. `/api/collect?only=audit1&family=screener&n=200`, after this patch is live:
   - `agree.records`: each of signals1-day, screener2-wide-day and screener3-opps-day with `differ` empty.
   - `agree.page`: `sameBuy` equal to `checked` (16).
   - `agree.bestTop`: after the 12-22 session is written, `buyOnScreener` 10 of 10.
   - `agree.union`: the join's `disagreeStocks`. SITM is expected until pipeline11's remeasure is applied.
   - `ratings.under.tiers`: the Undervalued tiers behind the 169 BUYs.
2. `/api/collect?only=audit1&family=screener&s=SITM` after pipeline11's remeasure apply: `off` should be empty (reading
   "other" both ways).
3. The Explosive board page, after its next grading run refreshes the tally: the line "Sessions 2026-12-09, 2026-12-10 were
   graded before 2026-12-21 14:03 UTC ..." under the table.

## Not verified

- The `agree` check and the new lines have not been seen live: the patch is not deployed, and no page was opened from here.
- The cause of the Undervalued BUY count (24 to 169). The tier read above answers it.
- Whether the insider-purchase reader is behind.
- How many stocks besides SITM read their card from overridden scan closes (the `agree.union` read).

## Left, and why

- **S1 and the join's rule:** pipeline11's remeasure repairs SITM's two rows. The rule that lets the scan's as-traded
  closes win whenever no clean change of basis is found is a wider question. It feeds the Signal card and the Swing
  ranking, both registered, so it needs an amendment and the union count first. It is for the next round, with
  pipeline11's result.
- **No graded stock session:** Best buys at 5 sessions about 12-30. The Signal card, Every stock and Opportunities at 20
  sessions from about 2027-01-21.
- **Ties in the formula's live record:** scored entries; learn8 has described them.
- **Undervalued release times:** a registered input. A rebuild of a past month would need the filed date checked.

## Skipped as low value

- Folding two share classes of one company into one row (as ratings2).
- A sector cap on Best buys: it would change a registered order.
- A second, largest-50 draw: the hash draw already holds 80 scan stocks and all were the same.

## Changelog lines (for the integrator; English only)

- **fix:** Signal card: a stock's BUY or SELL now shows how the same rule did on past dates beside any stock (41.2%
  against 40.7% for its BUYs). You can see it is not an edge yet, instead of only "not tested".
- **fix:** Screener and Signals today: the note on the BUY reading gives that past record too, in place of "not tested
  yet".
- **fix:** Stock page, Value: the line beside the badge now reads "Leans up, not a proven edge", as the badge does, not
  "Buy".
- **data:** Explosive board: the record names the two sessions graded before the site filled the days Yahoo's price
  history leaves out. You know which results might count one day too many.
