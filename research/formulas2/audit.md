# formulas2 audit: the formulas and the data under them, second pass (2026-12-22)

Owner, 2026-12-22, verbatim: "Let's continue auditing our formulas and data for weaknesses and upgrade them". Branch
builder/formulas2 from main 5163138f. Read first: research/formulas1/audit.md and inventory.md, dataaudit11-formulas.md,
pipeline7 and pipeline10-13, ratings3-4, tabs30-31.

Reads (2026-12-22, inside the database window, read-only routes, copies outside the repo):
`?only=pipeline7&step=foreign-days` and `?only=audit1&family=symbols&s=SITM,GLTR,MECPF` at 18:00Z; pipeline12's
`step=bar-spikes` answer of 10:30Z and pipeline13's `step=price-checks` answer of 11:32Z (kept by those rounds). Nothing
was written to live data.

Register: amendment `2026-12-22-formulas2-one-session-spike-not-a-price`, committed alone with its test-ledger line
(e8def126), before the code. No entry was re-scored; no verdict, bar or registered scorer was changed.

## Part a

### W1. One-session spikes set highs, lows, ranges and usual moves (the main weakness found)

| | |
|---|---|
| Where | screener-every.ts packBars / measurePack (the Screener's row for a stock outside the nightly scan, the market page's Signal card through asset-signal.server.ts, the Screener audit), pipeline7/history-sql.ts HISTORY_WITH (Screen everything's year high, distance from it, RSI, 3-month and year changes; the Live tab's 52-week highs and lows and above-50-day counts), price-quality.ts cleanBars (every market page's daily chart, realised volatility and drawdown, the macro, commodity and intraday readers) |
| Data | pipeline12's census, 10:30Z: 1,741 closes over 3x above or below both neighbours in 24,543 Screener packs (633 stocks): 1,688 with no second store for the day, 9 that another store shows too, 44 newest bars; 657 under a cent |
| Was | Three different spike rules. The Screener's bars dropped only a stretch opening with a 5x step that comes back within 25% (badRunDays); the market pages dropped a 5x bar; Screen everything and the breadth dropped nothing |
| Reach, from the stored census | Of the 500 largest spikes (12x to 68,440x), 320 were caught by the 5x stretch filter and 180 were not. 78 of those 180, in 55 stocks, fall in the last year: each sits 12x or more beyond both neighbouring closes (44 up, 34 down), so it sets its stock's 52-week high or low unless the stock closed that far away elsewhere in the year (the route below counts it exactly): the range position then reads near 0 or 1 and "at a 52-week high" cannot fire (FUNR's 20,000 between 2 and 0.01 on 2026-08-26; GESI's 0.25 between 0.0002 and 0.0004 on 2026-11-18). The other 1,241 spikes (3x to 12x) are all under the 5x bar or most of them: none was filtered. The count per figure, with the error, is the dry-run route below (not read before deploy) |
| Hand-worked error | A walk near 10 with one 4x close 100 sessions back: the newest close read at 2.1% of its 52-week range, is 80.6% (failing-first F1). The same spike 30 sessions back in the long store: Screen everything read 74.7% below the 1-year high for a stock at its high, and the breadth counted no new high (F2). A 4x one-day print on a market page's chart was kept (F3) |
| Fix | One rule, src/lib/formulas2/spikes.ts: an interior close more than 3x above both neighbours, or below both, the session it is undone (pipeline12 spikesOf, the census's own definition), is left out of every figure unless another store holds that close (pipeline12 spikeVerdict "another store shows it too"). The price-checks census now keeps those confirmed days in kv `pipeline13-price-checks` (`spikesConfirmed`), and every reader takes them from there: packBars/measurePack (and so the Signal card and the Screener audit), HISTORY_WITH in SQL (SPIKE_OK_WITH + SPIKE_FREE_SQL), and price-quality's bad-print ratio is now the same 3 (it has no second store; a reported split beside the bar still keeps it). The newest close stays ratings4's newest-jump rule. A day move whose previous session is a left-out spike is empty and says so ("is a one-session spike ... so it is left out"), not "No close stored". Stored closes are not changed |
| Tests | src/lib/formulas2/formulas2.test.ts (8 tests; run through scripts/formulas2-suite.test.mjs): the rule's edges (2.9x stays, a step stays, a confirmed day stays, the newest bar stays), measurePack's range, 63-day flags and usual move against the clean series, the day move's reason, HISTORY_WITH with and without a confirmed spike, the census keeping a Marketstack-confirmed spike and not an unconfirmed one, the reach route on a planted pack and long store, price-quality's 4x print. Failing first: research/formulas2/failing-first.log (F1-F3, on 5163138f) |
| Amendment | `2026-12-22-formulas2-one-session-spike-not-a-price`: the Screener's and the Signal card's bars feed the formation of six forward records (signals1 indicator rule x2, screener2 wide, screener3 opportunities, screener4 best buys, ratings4 challengers). Only rows written after the deploy are measured on the new bars; nothing is re-graded |

Known limits, said plainly:
- Until the integrator applies the census (`step=price-checks&apply=1`), `spikesConfirmed` is empty and the 9 confirmed spikes are left out too.
- The census confirms spikes it finds in the packs. A spike that only the long store holds (closes_daily) has no confirmation list of its own; the reach route counts how many there are (`longStore`).
- A 3-month change counts the 64th newest stored close, so a left-out spike's row shifts it one session older, exactly as a missing session already does (pinned in the test).
- Two consecutive spiked bars are not a one-session spike; the 5x stretch filter still takes them when they come back.

### L3 (formulas1): split basis of Screen everything, the breadth and the swing drawer

Already fixed on main by pipeline7 b (1fc88a96, 2026-12-21, with its 2-for-1 failing-first test in pipeline7.server.test.ts):
both readers take the long store on today's shares, or the scan rows through the recorded splits. Checked here on SITM's
stored rows (read 18:00Z): the scan holds 424.311 on 12-04 and 130.09 on 12-07 (3-for-1 on 12-07, in both split lists and
in price_adjustments as 0.3333), the long store 141.437 and 130.09. Pinned: Screen everything's RSI reads 57.61 on
today's shares by both paths; the raw scan closes would read 17.83 (hand-worked, simple averages over 14 changes). The
other raw screen_days walkers left are graders and stored-row views (swing graders, catalyst size and window, options
explorer outcomes, the stored-scan drawer): the graders are registered scorers (not changed), and the drawer shows each
day's own stored close as stored, which is not a computed move.

### L4 (formulas1): Asia-Pacific bars dated a day early

Already fixed on main by pipeline7 b (universe-wide.ts barDay: each suffix's own clock). Proved from stored rows
(`step=foreign-days`, 18:00Z): of the rows read on 2026-12-21, Shenzhen 3,165, Shanghai 2,785, Bangkok 31, Jakarta 25,
Mumbai 18 and Singapore 1, none is dated ahead of its exchange's session and none on a weekend (the old stamp - 5 h rule
would have put Monday 12-21's Asian sessions on Sunday 12-20). One Shenzhen row read on 12-18 is dated on a weekend: an
older row, not a bar of the new rule. Mumbai's 15 "one behind" are the session before, read before Mumbai's close in.
Marketstack holds none of these listings' days (`compared` 0), so a second-store check of the dates is not possible.

## Part b

Registered first, each alone with its test-ledger line: amendment `2026-12-22-formulas2-uncertain-copy-and-sub-cent-rows`
(8d5c6b7d) and the descriptive read `2026-12-22-formulas2-crowd-gap-clustered` (99e78f81).

### W2. Two price copies that disagree, shown without a word outside the directory

| | |
|---|---|
| Where | screener-every.server.ts rowOf (Every stock, and the lists built from its rows: Movers, Opportunities, Best buys), market.functions.ts loadSeries and desk.tsx (the stock page's price line) |
| Reached | GLTR (every-stock row 151.70 against the pack's 15.17 on 12-18, 10x) and MECPF (0.005 against 0.11, 22x), both "uncertain" in pipeline13's census of 11:32Z. pipeline13 put the sentence on the directory and the listing page; skipForRatings was written for the other readers and never wired (grep: no caller) |
| Error | Every stock showed GLTR's day, 5- and 20-session moves, 52-week range and rating from one of the two copies; the stock page showed the chart's price with no doubt said |
| Fix | rowOf: a stock with an uncertain copy keeps its close and shows pipeline13's sentence, with no move, range, 63-day flag, rating or rank. The stock page shows the same sentence beside the price. Read from the same kept census |
| Test | formulas2.test.ts "Every stock rows (rowOf)": GLTR's case shows a move before, none after, and the sentence |

### W3. Percentage moves on a $0.0001 step

| | |
|---|---|
| Where | the directory and the listing page's day change (pipeline13 guardDayChange), Every stock's day, 5- and 20-session moves (rowOf) |
| Reached | 657 of pipeline12's spikes are under a cent; any stock under a cent. 0.0001 to 0.0002 is +100% and passed every guard (2x is under the 3x jump bar); MECPF's -28.6% (0.007 to 0.005) is two steps |
| Fix | src/lib/formulas2/ticks.ts: a move whose either end is under $0.01 is not shown; the reason gives one step's share of the price (FINRA's $0.0001 minimum increment under $1). The close and the rating stay |
| Test | formulas2.test.ts "the sub-cent floor"; failing first F5 (0.0001 -> 0.0002 read +100%; MECPF read -28.6%) |

### Cross-runtime pairs (brief item 4)

| Pair | Where | Agree? | Test |
|---|---|---|---|
| Spike rule, TypeScript and SQL | spikes.ts spikeDaysOut / SPIKE_FREE_SQL (Screen everything, breadth) | yes, on SITM's closes with IHPCF's dip, an exact-3x close, a 3.01x one and a two-day run | pairs P1 |
| Screener bars and market-page bad prints | packBars / price-quality cleanBars | were 3x-with-stretch against 5x inclusive; now the same days (cleanBars made strict, 3x) | pairs P2 |
| 52-week range, pack and long store | range52Of / scanRowsOf (SQL) | disagreed once the pack side left spikes out; the SQL side now takes the same rule; agree to 1e-9 | pairs P3 |
| Newest-close jump | ratings4 newestJump / pipeline13 guardDayChange | yes: both act over 3x and not at exactly 3x, either way | pairs P4 |
| 52-week reading on the chip, header and Screener | asset-signal, ticker-header, screen-all | differ by design (dataaudit11: three readings of the same words) | owner item, unchanged |
| RSI | screen-all rsiFrom and signals.ts rsiAt (simple), indicators.ts rsi (Wilder) | differ by design, each labelled | choice, unchanged |
| Day move | screener-every sessionMoves (sessions) / screens.ts metricsAt (stored bars) | differ only over a missing session; metricsAt is read by registered tests | choice, unchanged |

### formulas1 L1, L2, L7

- L1 (nfl-game-model CR0): owner item, unchanged.
- L2 (combine.ts iid error): the clustered figure is registered as a NEW descriptive read beside the scored one, with its
  scorer (clustered-gap.ts, hand-worked in pairs.test.ts). Not read: its cases come from api.elections.kalshi.com, which
  refuses this Mac; it can run only where the scored study ran (GitHub Actions), by the integrator's choice. The scored
  verdicts stand.
- L7: fixed the display ones: props-book-line decimalOf took "+50" as 1.5 (a 67% chance; failing first F4), now no
  price; nfl-role-news's comment says CR1. Left as registered or nil-effect: the four Newey-West Bartlett weights,
  catalysts5 liftInterval index, calibration bucket ties, signals.ts MACD seed (display, the Reads tab; dataaudit11 rated it low; not measured here),
  exploder-forward's holiday list (registered).

### Owner items (listed, not changed)

- Annualisation (dataaudit11): portfolio.ts yearly swing uses the population sd (n) where the rest use the sample sd
  (n-1): 0.2% on 252 days. Cboe's expected move scales by sessions/252 where the VIX convention is calendar days/365
  (within 1-2%). Every realised volatility scales by sqrt(252), not by the sessions actually held; FX by sqrt(260),
  coins by sqrt(365). Dividend growth and profit growth compound (CAGR); lock-in returns compound to a year (labelled).
- The three 52-week readings (closes over 365 days, intraday over 252 bars, closes over 252 bars).
- L1: CR0 vs CR1 for the NFL forward entries before their judge dates.

### Currency, units and time (checked, not changed)

- A foreign listing's close is shown "(local currency)" (universe-wide.ts). Dividend yields read the payment and the
  price from the same Yahoo answer, so the same currency, except listings quoted in pence and paid in pounds: pipeline7
  found six foreign payers whose amounts look like other-currency or net figures. Left: no stored third source says
  which unit each payment is in.
- ADR ratios: a market value from an SEC cover-page share count (ordinary shares) times the ADR's price is off by the
  ADR ratio. No stored source holds ADR ratios; classSafeShares' 4x tolerance catches only large ones. Left: an owner
  decision on a source.
- "As of": market.functions' asOf is the newest bar's own time, not the read time; the directory's age is counted in
  NYSE sessions (formulas1 F2). Day boundaries: Asia-Pacific bars on their own exchange's day (L4, proved above); US
  stocks on the New York day (formulas1 F3, pipeline7). Not swept file by file this round.

## Dry-run routes (read only)

1. `?only=pipeline7&step=spike-reach` (up to 200 s): `packsWithSpike`, `spikeDaysLeftOut`, `figuresReached` per field
   (range52, high52, high63, low63, z, ret1, ret5, ret20, relVol, verdict, reading), `error` (median and max change per
   numeric field), the 60 largest `rows` (symbol, field, before, after, spike days) and `longStore` {spikes, stocks,
   sets_high, sets_low}. Expect `stoppedEarly: false`, `packsWithSpike` near 600, `spikeDaysLeftOut` near 1,690 (all
   but the confirmed ones, all of them before the census is applied), `figuresReached.range52` in the hundreds with
   FUNR and GESI among the largest rows.
2. `?only=pipeline7&step=price-checks` (dry run): as before, plus `spikes: { found ≈ 1,697, confirmed ≈ 9 }` and
   `spikesConfirmed` by symbol. With `&apply=1` (window only) the confirmations are kept for every reader.

## Changelog lines (for the integrator; English)

- fix: A one-day price spike that no second source confirms (a close more than 3 times above or below the days either side, undone the next day) no longer sets a stock's 52-week high or low, its range, its usual move or its rating on the Screener, the Signal card, Screen everything and the Live tab's highs and lows. (fix)
- fix: Market pages' daily charts and volatility leave out a one-day spike of 3 times or more, the same rule as the Screener, instead of only 5 times or more. (fix)
- data: The price check now keeps which one-day spikes another store also holds, so a confirmed spike stays in the figures. (data)
- fix: Every stock and the stock page say when two stored copies of a stock's price disagree with nothing to settle them (GLTR 151.70 against 15.17), and show no move or rating from either. (fix)
- fix: A stock under a cent no longer shows a percentage move, since one price step there is more than 1% of the price (0.0001 to 0.0002 read +100%). (fix)
- fix: A bookmaker's price between -100 and +100 is no longer read as odds on the props board. (fix)
- model: The crowd-combination studies get a second, descriptive error clustered by event beside their registered verdict, which stands. (model)

## Not verified

- Nothing has run on the deployed server: the reach counts, the census's confirmed spikes, the GLTR/MECPF lines on
  Every stock and the stock page, and the sub-cent floor on live rows are verified by tests only.
- The stock page's sentence (desk.tsx) was not seen in a browser (no browser on this Mac).
- The L2 clustered read has not been run (refused host from this Mac).
- The machine was loaded: ux1.test.ts's 3-second replay budget failed once under the clock-ahead run (3,041 ms) and
  passed alone; not touched by this round.

## Left, and why

- ratings5 and bets12 rows of the inventory: not on main when written.
- Pence/pound dividends and ADR ratios: no stored source to settle them (above).
- A census of spikes that only the long store holds: the reach route counts them; a confirmation list of their own
  would need a second store for the scan stocks' long history (Marketstack's moves pass may give it).

## Deliberately skipped (low value)

- A shared statistics module for the agreeing copies (formulas1's reason stands).
- Re-deriving registered scorers (challengers, the NFL CR0, Newey-West copies): registered, and their verdicts cannot move.
- A per-page "as of" sweep: formulas1 and pipeline7 fixed the stamps found; no new one was seen.

