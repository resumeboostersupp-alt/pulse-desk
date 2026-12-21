# signals1 inventory: every buy signal and indicator the site shows (2026-12-21)

Read from the code on refs/remotes/origin/main at f424dae9, not run. Statuses come from three places: `src/lib/rating-words.ts`
BOARD_RECORDS, the LEDGER in `src/lib/test-ledger.ts`, and the results files those read. Forward records were read on
2026-12-21 06:01Z through `/api/collect?show=<kind>`, which reads the store only.

**No stock BUY shown anywhere has a passed live record.**
- Every forward record behind a stock BUY is running, and none has a graded session yet.
- No row in the edge ledger reads "real edge after costs". So `recordPasses` is false everywhere, and tier A of Best buys
  (a rule whose test passed) is empty.

## Table

| Signal / indicator | Formula and inputs | Code | Register entry, verdict | Forward record (read 2026-12-21) | Where it shows | Wording shown |
|---|---|---|---|---|---|---|
| Trend chip (50/200 MA) | Up when close > SMA50 > SMA200 on daily closes; down is the reverse. Also the newest golden or death cross in the last 260 bars | signals/asset-signal.ts factsOf, chipsOf | 2026-12-06-indicator-direction-baselines (sma200): NO EDGE. Held-out hit 53.8% vs base 53.8%, n 19,347 stock-dates | none | Signal card chips (stocks, coins, futures, FX) | "tested: no edge" |
| RSI(14) chip | Wilder RSI 14. Under 30 oversold, 50-70 green, 30-50 red, over 70 overbought | asset-signal.ts chipsOf | same entry (rsi): NO EDGE (skill 0.0005, t 0.52) | none | Signal card | "tested: no edge" |
| MACD chip | MACD (12,26,9) line vs its signal line, with the date of the last cross | asset-signal.ts chipsOf | same entry (macd): NO EDGE | none | Signal card | "tested: no edge" |
| Volume chip | Last session's volume ÷ the mean of the 20 before (at least 15). 1.5× or more is heavy, 0.5× or less light | asset-signal.ts factsOf, chipsOf | none | none | Signal card | "Not tested yet as a signal." |
| 52-week range chip | Close vs the max and min close over 365 days. Within 5% of the high is green, within 10% of the low red | asset-signal.ts factsOf, chipsOf | **new: 2026-12-21-signals1-indicator-forward** (running) | **new, read later from screen_days and closes_daily** | Signal card | "Not tested yet as a signal." |
| 3-month strength chip | 91-day return minus SPY's. Above +5 points green, below −5 red | asset-signal.ts returnOver, chipsOf | **new: 2026-12-21-signals1-indicator-forward** (running) | **new, as above** | Signal card | "Not tested yet as a signal." |
| Indicator rule (Buy / Sell / Watch / No signal) | BUY: trend up, MACD above signal, RSI 40-70, beats SPY over 3 months. SELL: the mirror. WATCH: a recent cross, RSI under 30 or over 70, or within 3% of the 52-week high on 1.5× volume. Needs 210 closes and SPY | asset-signal.ts indicatorRule | 2026-12-14-signals1-indicator-rule-forward: running, judged by 2027-06-30 or 60 sessions. No history test | `signals1-day`: **4 sessions written (2026-12-15..18), every one with 0 stocks** (fixed, see audit F2) | Signal card, Signals today, Every stock, list columns | "LEANS UP · not a proven edge"; reading badge "Buy signal · Not tested yet" |
| strongBuy (strong / weak) | Every BUY condition held by a margin (2% over the averages, MACD gap 0.2% of price, RSI 45-65, 5 points over SPY) | asset-signal.ts strongBuy | none of its own (display; a weight in learn5's formula) | none | Verdict badge suffix, list order | "strong" / "weak" |
| Board rules (call buying, high tight flag, trend template, Under $10 A/B, rule sweep, earnings beats) | Each its own rule | signals/registry.ts, records.ts | htf stocks: PASS on history, edge ledger no edge. Cheap A: no edge; cheap B: edge before costs only. Calls: edge before costs only. Sweep and template: not yet testable. Beats: no edge | `breakout-day` (10 sessions), `cheap-a`, `cheap-b` (written, none graded) | Signal card "Also", Today's board, Breakout, Under $10 | Watch + the record |
| Every stock BUY / NOT A BUY | The same rule on each listing's stored pack (400-800 days) | screener-every.ts measurePack | Scan stocks: signals1 forward. Others: 2026-12-20-screener2-wide-indicator-forward, running. A reading on Marketstack or longer history is outside any record | `screener2-wide-day`: none written yet (first after the 2026-12-21 close) | Screener › Every stock | "LEANS UP" + **new: record status per row** |
| Every stock day, 5- and 20-session moves, × usual, 3-month high/low | **Fixed: counted in NYSE sessions** (sessionMoves). Before: by stored bars. z and the flags from metricsAt | screener-every.ts sessionMoves, measurePack | none (display) | none | Every stock columns | figures |
| Every stock volume × usual, dollar volume, liquidity | As the volume chip; dollar volume is the median of up to 20 close × volume | screener-every.ts | none (display rule) | none | Every stock | "thin" |
| 52-week range, insider buying, short DTC, earnings soon | range52 over 364 days; Form 4 code-P buyers in 90 days by trade day; FINRA DTC; calendar | screener-every.ts, screener-every.server.ts | none | none | Every stock chips and presets | figures |
| Opportunities (agreement) | Evidence = BUY + Undervalued BUY + 2 or more insiders − likely laggard | screener-opps.ts evidenceOf | 2026-12-20-screener3-opportunities-forward, running | `screener3-opps-day`: none written yet | Screener › Opportunities | "not yet tested" |
| Best buys order | Tier (passing rule / under a forward test / outside any record), then passing count, tradable, evidence, dollar volume | screener-best.ts rankBest | 2026-12-21-screener4-best-buys-forward, running (first session 2026-12-22). **New challenger: 2026-12-21-signals1-best-buys-formula-challenger** | `screener4-best-day`: none yet | Screener › Best buys; Record tab | "Tested forward, not yet proven" + **new: top three reasons and record status per row** |
| learn5 best-buy formula | Pool rank of the model's 20-session chance + 1 × strong BUY, laggards vetoed, top 10 | learn/learn5.ts, learn5-formula.server.ts | 2026-12-20-learn5-best-buy-formula: passed at 20 sessions (+4.02% vs SPY after costs, t 2.45, hit 54.4%), not at 60 (t 1.15); today's listings only | `learn5-formula-day`: none (waits for the first laggard list, 2027-01-04) | Best buys formula line | **Reworded:** "passed its held-out test at 20 sessions (not at 60, and on today's listings only)" |
| Model rating (wl-1) | GBT chance to beat SPY over 20 sessions, cut into bands. HOLD where the held-out data gives no support | learn/wl-model.ts | 2026-12-14-learn1-wl-model-history: did not pass. It never issued a BUY in held-out (BUY band n 0) | `learn1-wl-day`: **1 session (2026-12-18)** | Signal card | The band word + "leans up, not a proven edge" |
| Likely laggard | Top tenth by the frozen lg-1 sell score, monthly, 120 sessions | learn/laggard.ts | 2026-12-19-learn2-wl-trade-less-history: did not pass (t 2.10, failed Holm). Forward running | `learn2-laggard-list`: none yet | Signal card warning; −1 in Opportunities; veto in learn5 | "(not proven)" |
| Undervalued value score | 5 yields as sector and own-history percentiles, quality gates, top fifth | value/score.ts, value/view.ts | 2026-12-14-value1-value-score-forward, running (no history test) | `value1-month`: 1 cohort (2026-12), 2,347 stocks | Undervalued; Opportunities | "LEANS UP" |
| Breakout radar (36 detectors) | Practitioner bases and breakouts on daily bars | breakout-rules.ts | 2026-12-05-breakout-rules-history: 2 PASS, 29 NO EDGE, 5 TOO FEW | `breakout-day`, 283 a session | Breakout tab | pills per detector |
| Under $10 setup parts and checklist | Six for/against parts; fuel/spark/confirmation gates | under10-setup.ts, cheap-breakout.ts | 2026-12-13-under10-setup-forward running; the gates have no entry | `under10-setup-day`, about 2,150 a session | Under $10 | "untested" |
| Explosive Today's 10 | Frozen explosive4 chance of a 25% move in 10 sessions, either way | explosive-today.ts | explosive4-stocks-history passed (for size, not direction); top-10 forward running | `explosive-top-day`, 49-111 a session | Explosive, top picks | "passed: size, not direction" |
| Swing setups (P, V, G, M, RS) | Five practitioner setups | swing-rules.ts | 2026-12-08-swing-setups-history: did not pass (all five). Forward running | `swing-setups-day`, 24-261 a session | Swing tab | "Watching (untested)" |
| Heavy-volume days | 3× the 20-session mean volume and \|z\| ≥ 2 | volume.ts spikeAt | none (pre-register backtest, 391 names, no costs) | none | Spikes tab | "a description … not a tested pattern" |
| Screens: surge, plunge, 3-month high and low | z ≥ 2.5 or ≤ −2.5; close at the 63-session high or low | screens.ts | none before (pre-register backtest, 60 names: no edge). **New: 2026-12-21-signals1-indicator-forward** | **new, read later from screen_days** | Screener flags | flag words |
| Scans: New BUY, BUY dropped, movers | Day-over-day BUY changes; gaps and big moves | screener-scan.ts | none | kv screener-buy-days (not graded) | Screener › Scans | "Descriptive only" |
| Entry levels | A price below the market with a fill chance | entry.ts | no entry (levels-fill-odds: too few to tell) | none | Desk | "pays / costs / no difference" |
| Analyst forecasts and insiders (Nasdaq snapshots) | Estimate changes; buy and sell counts | analyst-insider.ts | none | snapshots, not graded | Stock page | "Records only, not tested" |
| Context chips (news mood, buzz, short interest, insiders, Senate) | As named | signals/context.ts | none on this card | none | Signal card Context | "Not tested yet as a signal." |
| Futures, FX, coins and world index cards | The same indicator rule, no volume chip | asset-signal.ts | signals1 indicator rule (futures, fx, crypto boards), running | `signals1-assets-day` | Signal card, Signals today | "LEANS UP" |

## Shown with no register entry and no forward record

These are now described only, or covered by 2026-12-21-signals1-indicator-forward:
- Volume chip, the strong/weak margin, Every stock's volume, dollar and liquidity columns, and the presets.
- Scans, context chips, the analyst/insider block, Under $10 gates, heavy-volume kinds and entry levels.

The four screens and the 52-week and 3-month chips now have a forward record, registered and read later.

## Words stronger than the evidence (found; what was done)

| Where | Words | Done |
|---|---|---|
| learn5-words.ts bestBuysFormulaNote | "passed its held-out test" (it passed at 20 sessions, not at 60, on today's listings) | Reworded (signals1 b) |
| screener-every.ts preset | "BUY today" (the BUY has no passing record) | Reworded to the rating word: "LEANS UP today" |
| asset-signal.ts READING_WORDS, signal-card.tsx | "Buy signal" beside "LEANS UP" | Left. It is the rule's reading name, and the same line says "Not tested yet". tabs21's tests pin it; a later tabs round can rename it |
| rating-words.ts modelRatingWords | The band word itself ("BUY") with a small note | Left. In held-out data wl-1 never issued a BUY band, so a BUY band does not appear while the champion is unchanged |
| breakout-status.ts | "Passed on history … but did not beat the average return" | Left: already qualified |
| top-picks.tsx | "most likely to move 25%" | Left: the size of the move passed on history, and the page says size, not direction |
