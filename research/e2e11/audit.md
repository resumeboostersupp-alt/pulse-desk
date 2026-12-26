# e2e11: data end to end, round 11 of 40 (2026-12-26). Focus G1, G4.

Brief: briefs/e2e11-brief.md (same rules as e2e7). Built on refs/remotes/origin/main c7942874 (the deployed build at
21:30Z). Not advice: no orders, no sizing; the site's pick is its own.

## New since e2e10 (owner rule 12-26 evening)

- The first settlement-day Weather rows (wx-sday, bp4) and the first btc15 rows with Kalshi's own quote, both written
  for the first time this afternoon: never traced before.
- The Politicians' trades page: never traced by any audit or e2e round (research/*/audit.md hold no trace of it).
- Not new, skipped: brief item 1 (coin basis) is judged only after about 11:00Z 12-27; nothing read early.

## Live readouts (cron-secret routes and the public page, inside the windows; `date -u` before each call)

| Read | When (UTC) | What it said |
|---|---|---|
| `/api/version` | 21:30:14 | build c7942874 |
| `/api/jobs?mode=bp4-check` | 21:30:14 | sday 12-26: hour 13 18 rows / 3 stations, 14 30/5, 15 30/5, 16 18/3; silent: "a low station" 3 (KNYC); btc 12-26: 44 rows, 4 asked, 4 quoted, 4 up, 4 within 120 s, 32 past results |
| estimates pages after id 710877 (backup route, read only; wx-sday rows and btc15 rows' quote fields; no hit, outcome, pAbove or kxPast result kept) | 21:30:33-21:30:36 | 4 pages; 96 wx-sday range rows + 3 silent; 70 btc15 rows, 4 with a quote |
| Politicians' trades page, its lean answer (server function, in the page) | 21:32-21:35, 22:00-22:01 | 685 stocks scored from 3,853 trades of the last 90 days; newest disclosure Dec 23 |
| screen_days (backup route) for the lean list's disclosure days | 21:33, 22:00-22:01 | below |
| estimates pages after id 757886 (same filter) | 22:30:20 | the 22:08Z write (KMDW 16, KAUS 16, KLAX 14; newest report 30 min old): within 0.00012 of stated inputs; 3 more quoted btc15 rows |

## Item 2: the settlement-day Weather record and the btc15 quote, end to end

### wx-sday (source -> stored row -> display)

Source: the Weather board answer (the crowd step's stored board: centre = ensemble + shift, spread) and the stored
METAR section (kv weather-live:metar, the warm feeds step). Stored: estimates kind wx-sday, one row per range and
station-hour. Display: none (a record, RECORD_ONLY_KINDS).

- Partition: every one of the 16 station-hours' chances adds to 1.0000 (wx-sday and the card's chance alike).
- Re-derived from its stated definition (P(max(observed, R) in range), R ~ Normal(centre, spread), held to [0.01, 0.99])
  twice, with the repo's functions and with an independent erf: **29 of 96 rows identical to 1e-6; the other 67 differ
  by at most 0.00014**. Cause: the row stores centre and spread rounded to 3 decimals while the chance used full
  precision. No chance is wrong; a judge recomputing from the stored inputs (the registered placebo does) sees noise of
  that size. Not fixed (below).
- oursRef equals the board's `ours` on 96 of 96 rows (the card's same-day chance is the same Normal).
- The first write (19:38Z) read a section whose reports ended about 13:53Z. Already known and fixed by audit28 (register
  2026-12-26-audit28-metar-newest-report-age, merging now), not counted here. On the later writes (20:08Z, 21:08Z) the
  newest report was 15 to 75 minutes old and the observation moved 29 rows (e.g. KDCA 15:00 50-51 F from 0.446 to 0.797).
- Against audit28's code (origin/builder/audit28 06aadb90): its change to settlement-day.ts only adds the newest-report
  silence and obsLatestAt; sdayChance, bucketChance and the row's chance fields are unchanged, so every re-derivation
  above holds under it; this branch merges with it without conflict (no shared file).
- My first fix for the same defect (a registered wx-sday-v2 written beside v1) was withdrawn before hand-back when the
  integrator said audit28 amends v1 itself: two fixes for one defect would double the rows and split one record.
  research/register.json carries no e2e11 entry.

### btc15 Kalshi quote (source -> stored row -> display)

Source: one Kalshi /markets request per btc write (KXBTC15M, closes from 2 h back to the window end + 60 s). Stored: kx
{ticker, close, bid, ask, last, strike, up, at}, kxPast (count read only), kxV. Display: none yet (the Record page's
Bitcoin line still says "untested against the exchange price").

| Check | Result (7 quoted rows, 19:38Z-22:08Z) |
|---|---|
| made_at against the write's own clock (settle - secondsLeft) | 0 s on 7 of 7 (and on all 73 btc15 rows read): the quote request does not shift made_at |
| kx.at - made_at | 0 s on 7 of 7 (within120 holds) |
| kx.close = the row's window end (slot) | 7 of 7 |
| up question | 7 of 7 |
| bid and ask both stored | 7 of 7 (spread 0.1 to 1 cent; prices in tenths of a cent parse) |
| **Kalshi's strike minus our line (Yahoo's 5-minute open)** | **-1.07, -2.62, -11.39, -17.77, -8.23, +6.90, -5.64 dollars (mean -5.7)** |

The strike finding is new: the exchange's question is "above its strike" (its own index), ours "above Yahoo's
window open". On a 15-minute window a $10-$18 gap is a material share of the move, so the two questions are not the
same question on some windows. bp4's entry expects "exchange result and site outcome disagree on 1-5% of pairs"; the
gap is the mechanism. Nothing changed (a record input); the next round should count |strike - line| against the
window's realised range at 500 pairs (descriptive), before the entry is read.

## Item 3: the Politicians' trades page, traced

Sources: the House Clerk's yearly index and each Periodic Transaction Report (disclosures-clerk.house.gov), the
committee lists, Yahoo's daily spark (2 years) for the trade-day and first-after-disclosure closes, the live quote feed
for "now". Store: congress_filings, congress_trades (px_trade, spy_trade, px_disclosed, px_disclosed_day,
spy_disclosed, priced_at). Formulas: changeSince (now / then - 1), against SPY over the same span, aheadOfSpy (median
gap), stockSums (floors and ceilings of the amount bands), the lean score (congress-lean.ts), lagDays and the 45-day
limit.

| Figure | Re-derived | Finding |
|---|---|---|
| "Since the first of these disclosures: X%" (6 stocks on screen) | now / pxFirst - 1 from the page's own fields: AMD +16.41, ANT +5.76, DELL +14.57, META +2.22, CAT -23.81, TJX +0.86, all equal to the shown figure | correct |
| "N points better/worse than the S&P 500" | the SPY price each implies is 739.97-740.6 on all six: one SPY "now" | correct |
| pxFirst against the site's own scan closes (screen_days) on the same day | AMD, DELL, PANW, CEG, PFE, PWR, JPM: identical; **SPGI 476.71 stored for Dec 8 against the scan's 478.61** | **a price taken during its own session** |
| "Of these 5 with a price both then and now, 4 are ahead" | 4 of 5 positive gaps (CAT the one behind); median 6.6 | correct |
| Amount ranges "$X–$Y bought / sold" | band floors and ceilings summed | **an open ceiling on either side marked both sides open** (latent: no stock in today's 85 listed carries one) |
| "3 buyers, 0 sellers ... $3K–$45K sold" (DELL, META, CAT; TJX the other way) | members count once on the side of their net dollars | **reads as a contradiction**; the hover says why, the sentence did not |
| Days past the 45-day limit | lag - 45 when lag > 45 | correct as stated (the 30-days-from-notice clock disclosed as not checked) |
| CAT -23.8% since Oct 13 | the stock's own page: 52-week high 1,064.90 (Jun 30), low 510.45 (Nov 20) | a real fall, not a split |
| WBD | pxFirst missing: shown "the close after it is not stored yet" | not in the scan store either; left (next round) |

Cause of the SPGI price: Yahoo's daily spark carries the running session as its last bar
(cheap-forward.server.ts sparkSeries keeps it), and priceTrades took the first bar on or after the day after the
filing. A filing read on Dec 8 during the session stored the live price as "the first close after the disclosure",
and coalesce() kept it forever. The forward record (fwd) is not affected: it asks for a day before today.

## Upgrades (numbered, with before / after)

1. **G4: disclosure-day prices are closes, not running prices** (congress-trades.server.ts). Before: a row priced
   during its entry day's session kept that moment's price (SPGI Dec 8: 476.71, the close 478.61, 0.4% off every
   "since made public" figure on that row and the lean line of any stock whose first disclosure it was). After: only
   sessions before today in New York are read as closes (finishedSessions), and rows already stamped on or before
   their own day are cleared and read again on the next run (SAME_DAY_PRICE_SQL; the step's note says how many).
   Display fields only; no record reads px_disclosed. Tests: finishedSessions, the SQL on four rows, and a guard that
   the update's clause is the tested one.
2. **G4: an open amount range marks only its own side** (congress-signals.ts stockSums buyOpen / sellOpen; the page's
   three range cells). Before: one "Over $1,000,000" sale put a "+" after the bought range too. After: each side
   carries its own. Latent today (0 of 85 listed stocks); test fails on the old code.
3. **G4: the lean sentence says whose dollars sit on the side with no members** (congress-lean.ts leanWords). Before:
   "3 buyers, 0 sellers in 90 days ..., $3K–$45K sold". After: "... $3K–$45K sold by members who bought more". Words
   only; the score is unchanged.
4. **G4: the settlement-day record re-derived on its first live rows** (no code): partition exact, chances within
   0.00014 of their stated inputs, the card's chance identical to the board's on 96 of 96.
5. **G1: the btc15 quote traced** (no code): made_at unshifted (0 s), the window and the up question right on 4 of 4,
   and the strike gap found (-1 to -18 dollars).

Fewer than ten, honestly: the rest of the page re-derived clean, and the wx-sday defect this round found was fixed by
audit28 first.

## Weaknesses found (fixed or why not)

- Running-session prices stored as closes on Politicians' trades: fixed (1).
- Shared open ceiling: fixed (2). Lean sentence contradiction: fixed (3).
- wx-sday rows store centre and spread to 3 decimals: re-derivation noise up to 0.00014. Not fixed: bp4's file is being
  changed by audit28 on the next line; a one-token change (round to 6) for the next round after audit28 lands.
- Kalshi's strike is not our line (up to $18 apart on 7 windows): a record input; descriptive count at 500 pairs first.
- WBD's first disclosure has no stored close (and no scan row): not traced further.
- "Since made public" for an option trade is the underlying stock's move: the sentence names the ticker, not the option
  (low value; the trade sentence above it says "call options").

## Registrations

None. (A wx-sday-v2 entry was drafted and withdrawn before delivery: audit28 amends v1 for the same defect.)

## Check routes for the integrator (after the deploy)

- The collector's Politicians' trades note: "re-reading N prices taken before their day's close" once on the first run
  after deploy (N small, perhaps 0 to 50), then never again for the same rows; the next day's run prices them.
- The page, inside a window: SPGI's Dec 8 first-disclosure price reads 478.61 (the scan's close) from the day after the
  re-read; DELL, META and CAT's lean sentences end their sold range with "by members who bought more".
- `mode=bp4-check` after audit28 deploys: "METAR reports too old" in sdaySilent only when the warm step's source lags.

## Owner questions

None new.

## Not verified

- How many congress rows were priced inside a session (no read route holds px_disclosed_at); the note will say.
- The page after deploy.
- Kalshi's strike source (CF Benchmarks' index) is assumed from the gap's size, not read.

## Ranked next round

1. Brief item 1 (coin basis, both routes twice after 11:00Z 12-27).
2. wx-sday's stored centre and spread to 6 decimals, after audit28 lands (one line, bp4's file).
3. btc15: |strike - line| against the window's range, descriptive, before bp4's entry is read at 500 pairs.
4. WBD (and any delisted ticker) on Politicians' trades: why no close is stored, and what the page should say.
5. Senate trades (senate-trades.server.ts): the same price path, traced.

## Skipped as low value

- The option-trade "since made public" wording (the sentence above already names the option).

## Changelog lines

- fix: Politicians' trades now take the first close after a disclosure only from a finished trading day; a few prices had been read while that day's market was still open (one was 0.4% off) and are read again.
- fix: On Politicians' trades, a sale with no upper amount ("Over $1,000,000") no longer marks the bought range as open-ended too.
- fix: The "what recent trades point to" sentence now says when dollars sold came from members who bought more overall (and the other way), instead of reading "0 sellers" beside an amount sold.
