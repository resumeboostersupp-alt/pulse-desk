# models5 plan: the most accurate predictions we can honestly make (2026-12-12)

Owner, 2026-12-12: "Let's also try to upgrade our predictive modeling for the best and most accurate predictions on
where prices are heading".

Phase 1 of `~/.config/pulse-desk/briefs/models5-brief.md`. Read-only: no typecheck, build, test or backtest was run,
nothing was fetched from a market-data host, and no register entry was added. Base commit 865c1cb (origin/main).

## How far to trust this file

- **Model inventory and stored tables** (sections 1 and 2) were read from the code and the shipped `*-results.ts`
  files by two read-only search passes; I re-read three tables myself against the files (swing ranking chance,
  weather chance, 12-month range) and they matched. The other figures are copied, not re-derived. File and line are
  given so each can be checked.
- **Forward records:** only the figures already written in `CONTINUE.md` by the integrator on 2026-12-12 (Bitcoin
  15-minute model: 690 graded, said 59%, happened 59%, miss score 0.2224 against 0.2427; exchange prices: 4,442
  graded, said 37%, happened 38%). The per-band forward tables on Track record were **not read**: the page is drawn
  in the browser, and the browser pane's two tabs were held by other builders. The database was not queried.
- **By regime, asset class and size:** only where a results file already stores the split (halves, volatility
  thirds, earnings weeks, small filers, worst years). No model stores a trend/chop split. Producing the missing
  splits is the first job of stage A, as registered runs, not something to guess here.
- **Expected gains** in section 3 are my forecasts before any test. They are written down so they can be checked
  against the outcomes.

## 0. The answer in eight lines

1. The site has 29 readings that reach a reader as a chance or a range. **Twelve of them (seven ranges, five chances) are
   measurably wrong about their own uncertainty** on their own history tables (section 2), and seven shown ranges
   have no forward record at all.
2. The largest calibration faults: the swing ranking's chance (top tenth said 58%, saw 30%); the weather chance above
   40% (said 53-96%, saw 39-50%); the revenue-growth chance in its lower-middle (said 31%, saw 20%); the 12-month
   price range (80% range held 76% in the first half and 40-48% in 2007-2008); earnings weeks inside the weekly range
   (80% range held 57%); the swing drawer's "8 in 10" return interval (held 77%, 73% in the first half).
3. Fixing those is a certain accuracy gain and needs no new data. It is stage A.
4. A calibrated version of a model with no skill says the base rate for everyone. For the swing ranking chance, the
   coin rise chance and squeeze-v3's direction that is the honest outcome, and I expect it. The screen then says "no
   tested direction reading" in place of a number that was wrong.
5. Size forecasting (how far) is where skill exists. A better volatility forecast (pooled HAR with range-based and
   earnings inputs) is the one modelling upgrade I expect to pass. Expected gain: 3 to 8% lower forecast loss. Modest.
6. **I expect every new direction model to fail:** the cross-sectional ranker, regime-gated direction, learned
   stacking weights, coin funding direction, futures carry and positioning. Reasons in section 3. I still propose
   running the ranker once, with a fixed budget of four tries, because the owner asked and a clean "no" is worth
   having on screen.
7. The Bitcoin 15-minute model "beats its baseline" against a weak baseline (always saying the overall rate). It has
   no register entry and has never been compared with the exchange's own price at the same moment. That comparison
   is the test that matters and is cheap (forward, on the server).
8. Machine: everything proposed runs in Node with the in-house statistics library (`src/lib/harness.ts`,
   `src/lib/model-eval.ts`). No new dependency.

## 1. Every forecasting model on the site

"Forward" is the `estimates` kind written before the outcome. "History" is the registered verdict. Status words are
the register's.

### 1a. Ranges (how far)

| # | Model (file) | Target, horizon, level | Inputs | Method | History | Forward record | Where shown |
|---|---|---|---|---|---|---|---|
| R1 | Cross-asset ranges (`src/lib/ranges.ts`) | Price at end of week or month; 50/80/95 | Daily closes of 15 funds, coins, currencies | HAR on squared returns or EWMA 0.94; range = past quantiles of standardised moves per class and year | Passed in part (2026-12-02-range-calibration): 6 of 16 cells shown | **None** | Market page, fund rows |
| R2 | Stock-fund weekly range (`stock-ranges-live.ts`) | Fund value at end of week; 50/80/95 | Daily closes | EWMA + quantiles by calm/middling/wild third | Passed for foreign stock funds only (stock-fund-range-repair) | **None** | Market page |
| R3 | Single-stock weekly range | Same | 54 point-in-time Dow members | EWMA-T | Did not pass (stock-weekly-ranges): over-covers | none shown | "No range shown" |
| R4 | 12-month price range (`price-target.ts`) | Price in 12 months; 50/80 | Monthly closes, 36-month swing | Quantiles of standardised 12-month moves by swing third | Passed (price-target-12m), survivors only | **None** for the site's own range | Stock page |
| R5 | Bitcoin 15-minute range (`btc-estimate.ts`) | Close of the running 15-minute window; 80 | 60 days of 5-minute bars | Empirical shape grid x 5-minute volatility x time-of-week scale | **No register entry** | `btc15` (stores `inRange`) | Crypto tab |
| R6 | Swing 20-session return interval (`swing2-live.ts`) | 20-session return; 80 | Swing2 features | Ridge mean + residual quantiles x ATR | **Did not pass** (interval80: held 77.2%) | **None** | Swing drawer ("8 in 10 outcomes between") |
| R7 | Swing 20-session expected swing (`swing2-live.ts`) | 1-sd move, 20 sessions | 1/5/22-day realised volatility | HAR in logs | Passed (gain t 7.69) | **None** | Swing drawer |
| R8 | ATR stop and target lines (`swing2-lines.ts`) | Close - 2 ATR, close + 3 ATR | 14-day ATR | Fixed multiple; not a forecast | n/a | swing day records | Swing tab |
| R9 | Revenue growth range (`revgrowth.ts` c, dRange) | Next quarter's growth; 80 | SEC quarterly revenue | Ridge + residual quantiles per size x volatility cell | c passed (79.7%); dRange 76.7% | `revgrowth-est` | Growth cards |
| R10 | Earnings-move size (`catalyst-size.ts`) | Absolute move on the report | Last 8 report moves, 20-day volatility | Shrunk blend | Passed (rank correlation 0.323) | kv record, not `estimates` | Catalysts |
| R11 | Coin 1/7/30-day range (`crypto-drivers.ts`) | 10-90% band | Funding, open interest, flows | Quantile regression | 1-day passed (79.0%); 7-day 77.9%, 30-day 76.0% no edge | `coin-drivers-day` | Coins |
| R12 | Bet reference range (`bet-models/families.ts`) | Settlement chance, low/high | Outside sources | Span of the arms | Forward only (bm-flags) | `bet_refs` | Bets (other builders' ground) |

### 1b. Chances (how likely)

| # | Model (file) | Target, horizon | Method | Calibration step today | History | Forward | Where shown |
|---|---|---|---|---|---|---|---|
| C1 | Big-move chance, explosive4 (`explosive4.ts`) | 25% close either way in 10 sessions | Ridge logistic, walk-forward | Isotonic on the prior 12 months | Passed (AUC 0.861) | `explosive4-day` (0 graded on 12-12) | 7 tabs, market page |
| C2 | Squeeze v1 / v2 / rebuilt (`squeeze*.ts`) | +10%/5, +25%/10, +50%/20, -10%/5 sessions | Logistic | None | +25% passed; others in part | `squeeze-*-day` | Squeeze watch |
| C3 | Squeeze v3 direction | Up, given a 25% move | Logistic, 16 parts | None | Did not pass (AUC 0.531) | `squeeze-v3-day` | Recorded only |
| C4 | Swing ranking chance (`swing2.ts`) | 3-ATR target before 2-ATR stop in 20 sessions | 5-engine stacked logistic | Isotonic | Did not pass | `swing2-top20-day`, v2 from 12-14 | Swing tab |
| C5 | Swing horizons (`swing2-live.ts`) | P(+5%), P(-5%) in 20 sessions and others | Logistic | Isotonic per horizon | Mixed; stored tables say "calibrated: false" | inside swing2 record | Swing drawer |
| C6 | Revenue growth chance (`revgrowth.ts` a, b, d) | Next quarter beats a year ago | Ridge logistic | None | Did not pass (ranks well, AUC 0.85; decile miss 10.7 points against a bar of 3) | `revgrowth-est` | Growth cards |
| C7 | Earnings beat (`earnings-beat.ts`) | Beats consensus | Frequency by beats in last 3 | None | Passed | `earnings-beat` (grading stopped: Nasdaq refusal) | Earnings card |
| C8 | Coin rise chance (`crypto-drivers.ts`) | Higher in 1/7/30 days | Logistic | None | No edge (calibration slope 0.41, -0.29, -0.55) | `coin-drivers-day` | Coins ("No tested edge") |
| C9 | Stock drivers outlook (`drivers-live.ts`) | Higher close in h sessions | Logistic | None | Did not pass | `drivers-day` | Base rate shown |
| C10 | Commodity carries-on chance (`explosive-direction.ts`) | Move carries on, 10 sessions | Walk-forward logistic | None | Passed in part; fails the register-wide check | `explosive-direction-day` | Explosive assets |
| C11 | Bitcoin 15-minute chance (`btc-estimate.ts`) | Close above the window's open | Shape grid | Tempering toward 50% | **No register entry** | `btc15`: 690 graded, 59% said, 59% happened | Crypto tab |
| C12 | NFL game model, anchored figure | Home win | OLS margin + normal; anchored: market +/- 5 points | Cap | Market beat the model (0.6089 vs 0.6335) | `game` (the line's chance), kv | NFL desk |
| C13 | Weather corrected chance (`outside/weather-corrected.ts`) | Daily-high bracket | 3-model blend + station offset + normal | Offset only | Correction passed; did not beat the market | `outside_observations`, `weather-fwd` | Weather bets |
| C14 | Bet reference chance | Settlement | Outside sources; coins N(d2) | Variance cut to 85% for coins | Forward only | `bet_refs`, `pick` | Bets (others' ground) |
| C15 | NFL props (`props.ts`) | Player reaches the line | Count + normal | Platt (a -0.193, b 0.836) | Market better head to head | `props-*` | Props |
| C16 | Market direction, models4 (`models4-results.ts`) | SPY up over 5 sessions | Logistic | Platt, report only | Did not pass | none | Tests only |
| C17 | Combined passed-signals model (`picks-models.ts`) | +25% in 10 sessions | Logistic | None | Passed (t 2.21); superseded by C1 | none | History buckets only |

Ranks, not forecasts (no chance or range): picks engine and top picks, sentiment words, evidence block, congress
lean, cheap-stock arms, after-hours, the fund trend rule.

## 2. Error analysis: where each is wrong about itself

### 2a. Ranges: said 80%, held what?

| Model | Held (pooled) | By half | By regime or group stored | Reading |
|---|---|---|---|---|
| R1 shown cells (`range-calibration-results.ts:355`) | 79.3 to 81.3 | 78.1 to 83.6 | by class only | Good. Nothing to gain but a live record |
| R1 not shown: US stock funds week | 82.6 (HAR), 80.4 (EWMA) | | | Too wide; a correction would let the range be shown |
| R1 not shown: crypto week | 84.5 (HAR), 80.7 (EWMA) | | | Too wide with HAR |
| R1 not shown: bond funds month | 77.5 | | | Too narrow |
| R3 single stocks (`stock-ranges-results.ts:577`) | 82.8 | 81.8 / 83.7 | calm 83.2, middling 84.5, wild 84.5; upper miss 7.8% against 10% (t -5.9) | Too wide and lopsided: the upper edge is too far out. Needs separate upper and lower corrections |
| R4 12-month range (`price-target-results.ts:17`) | 78.2 | 76.2 / 79.7 | 2007: 39.8, 2008: 47.8; first half misses below 14.2% against above 9.5% | Too narrow, and fails badly in a crash year: a fixed table cannot follow the market state. Overlapping 12-month windows make this the hardest one to repair |
| R6 swing return interval (`swing2-results.ts:6815`) | 77.2 | 73.3 / 80.1 | last 12 months 79.4 | Too narrow; shown as "8 in 10" today although its test did not pass |
| R9 revenue dRange | 76.7 | 77.7 / 75.8 | small filers 77.0 | Too narrow and drifting |
| R11 coin 7-day / 30-day | 77.9 / 76.0 | 78.4-77.6 / 73.4-77.8 | | Too narrow; the plain baseline held 79.5 / 80.0 |
| Earnings weeks inside the weekly range (`catalyst-range-results.ts:320`) | **57.4** against 83.2 in other weeks | repaired 75.2 / 66.9 | | The largest single coverage fault on the site. The range lines carry a note since insights stage A, but the range itself is not widened |
| R5 Bitcoin 15-minute | forward `inRange` is stored | | | Not read (see top). Stage A reads it on the server |
| R7 expected swing, R10 earnings size | no coverage stored | | | They are point forecasts of size. No "80% of moves were inside x" is stored for either |

**Pattern.** Every range is built the same way: a volatility forecast times a fixed table of past standardised
moves. Where volatility is the whole story (bonds, currencies, commodities, weekly) the level holds. It fails in
three situations: a scheduled event inside the window (earnings), a long window in a changing market (12 months,
30-day coins), and a pooled table applied to a group it does not fit (single stocks, US stock funds). Each has a
known repair: a separate table for event windows, a table that adapts to recent misses, and a per-group table.

### 2b. Chances: said x%, happened what?

| Model | Table | Worst gaps (said -> happened) | Reading |
|---|---|---|---|
| C1 explosive4 stocks (`explosive4-results.ts:108`) | 10 x 11,314 | 23.3 -> 23.0; 11.3 -> 12.6 | Calibrated. Leave it. Coins (slope 0.10) and futures (0.59) are not; they show no number already |
| C2 squeeze v2 +25%/10 | 10 x 25,528 | 7.7 -> 7.8 | Calibrated |
| C2 squeeze v2 +10%/5 (`squeeze-v2-results.ts:98`) | same | 17.7 -> 14.1; 10.0 -> 7.5 | Over-confident at the top (slope 0.745) |
| C3 squeeze v3 direction | 10 x 1,174 | 49 -> 60; 76 -> 69 | Almost flat: no skill. A calibrated version says about 60% for everyone |
| C4 swing ranking chance (`swing2-results.ts:5339`) | 10 x 24,847 | **13 -> 28; 58 -> 30** | Flat. Observed rate is 23 to 32% in every tenth. The number on screen carries no information; the drawer already puts the history rate beside it |
| C5 swing horizons | 10 x 27,884 | hit 3%: 41 -> 58, 80 -> 73; +10%: 5 -> 13 | Too spread at both ends although an isotonic step exists: the fit drifts out of sample |
| C6 revenue growth a (`revgrowth-results.ts:180`) | 10 x 11,723 | **31 -> 20; 41 -> 33; 53 -> 59; 11 -> 14** | Ranks well (AUC 0.85), numbers off in the lower-middle. Small filers: 5 -> 12. The clearest case for a calibration layer |
| C6 revenue growth d | 10 x 10,668 | 88 -> 83; 92 -> 87; 29 -> 35 | Over-confident at the top by 5 points |
| C7 earnings beat | 4 groups | n 20 and 61 in the low groups | Fine where there is data; low groups too thin to read |
| C8 coin rise chance | slopes only | slope 0.41 / -0.29 / -0.55 | No skill; negative slope at 7 and 30 days |
| C10 commodity carries-on | 5 bins | 41 -> 45; 48 -> 45 | Weak slope 0.80 |
| C12 NFL model (`nfl-game-results.ts:277`) | 9 bins | 36 -> 29; 55 -> 51 | Slope fine (1.08); it loses to the market on sharpness, not calibration |
| C13 weather chance (`weather-bias-results.ts:6243`) | 10 bins, 17,454 | 44 -> 40 (n 420); **53 -> 39 (133); 64 -> 39 (46); 74 -> 41 (27); 85 -> 42 (12)** | Good below 40%, badly over-confident above. About 640 forecasts above 40%, and none of those bands happened more than half the time |
| C15 props | 6 bands | already Platt-corrected | Leave |
| C16 SPY direction | 6 bins | 36 -> 79 (n 24); 84 -> 39 (n 26) | No skill; tails inverted on tiny samples |
| C11 Bitcoin 15-minute | forward only | 59 -> 59 overall | Bands not read. See 2c |

**Pattern.** Models that passed for size (C1, C2 +25%) are calibrated. The faults sit in (i) models with real
ranking skill and no calibration step (C6, C13, C2 +10%), where a monotone map fitted on walk-forward folds should
fix the numbers without touching the ranking; and (ii) models with no skill (C3, C4, C8, C16), where calibration
flattens the number to the base rate and the honest display is "no tested reading".

### 2c. The Bitcoin 15-minute model, the one forward record ahead of its baseline

- Its baseline is "always say the overall rate". The estimate is written **during** the window (`secondsLeft` is
  stored), when the price so far against the window's open already says a great deal. Any sensible method beats a
  flat rate there. The figure is true and proves little.
- It has no register entry (`call-scorecard.ts:33`, `registerId: null`), so by the site's own rules its wording
  must stay "untested".
- The comparison that matters is with the Kalshi price for the same window at the same second. The server stores
  both. Nothing compares them.
- No 5- or 15-minute Bitcoin history is cached on this machine; a history replay needs a keyless public candle
  read (Coinbase, already one of the site's hosts) and is one registered run.

### 2d. What the stored results cannot say

No results file splits its errors by trend against chop, and only R3 splits by volatility third. Size (small
against large company) is stored only for revenue growth. Earnings windows are stored only for the weekly range.
Stage A's registered runs must store each of these splits for every model they touch; section 4 fixes the cuts in
advance.

## 3. Ranked upgrade plan

Order is expected accuracy gain over effort. "Tries" is the number of registered variants I ask for; the budget is
written into the register before any outcome and is not extended. All tests: walk-forward with a purge of the label
horizon and an embargo of the same length; Benjamini-Hochberg at q = 0.10 within each family; t above 3 for
anything chosen by search; date-clustered or Newey-West errors; survivors-only universes say so in the verdict.

| Rank | Candidate | What I expect | Data (stored?) | Test it must pass | Tries | Compute |
|---|---|---|---|---|---|---|
| 1 | **(b) Conformal ranges** for R1-R4, R6, R11 and a new per-stock 5- and 20-session range | **Pass** on overall coverage (it is correct by construction when the past resembles the future). The real question is coverage inside groups. I expect: earnings windows pass with their own table; volatility thirds pass; the 12-month range improves and still misses in a crash year, so it gets "passed in part" at best | All stored: 15 funds 1993+, 54 Dow members 1970+, 3,899 stocks 2021-12 to 2026-12 (survivors), 2,337 monthly from 1985, earnings calendar 2008+ | 80% range holds 78 to 82% pooled and in each half; within 4 points in each volatility third, in and out of earnings windows, and by size third; average width no more than 5% wider than today's range where one exists; coverage test for clustering of misses reported | 3 methods fixed in advance (rolling split conformal on standardised residuals with separate upper and lower sides; the same with group tables; adaptive to recent misses), one primary named per range | 6 runs of 2 to 15 minutes, niced |
| 2 | **(a) Calibration layers** for C6, C13, C2 +10%, C5, and a forward layer for every chance kind | **Pass** for C6 and C13 (large samples, real ranking skill, monotone faults). C5: uncertain, its existing isotonic step already drifts; a 3-year rolling window may fix it. C4, C3, C8: calibrated output is flat; registered so that the flat result is on record, and the display changes to "no tested reading" | C13: weather cache stored. C2, C5: stock, short-interest and earnings caches stored (re-run of walk-forward predictions, heavy). **C6: not on this machine** (SEC zips; sec.gov is refused from here), so its layer is fitted on the server from the stored quarters, or by the integrator | Fitted on earlier folds only, scored on later ones: widest decile gap at most 3 points with at least 300 cases per decile, in both halves; Brier no worse than the uncalibrated model; ranking (AUC) unchanged within 0.002 | 2 methods (isotonic, Platt), isotonic primary | Weather: 1 minute. Squeeze v2 and swing horizons: 20 to 40 minutes each, one at a time |
| 3 | **Forward records for the seven ranges and readings with none** (R1, R2, R4, R6, R7, and the coverage of R10) | Not a model; without it no "measured coverage" figure on a card can be a live one | Stored closes on the server | Registered forward entries: said 80%, held x% at 60 graded | 0 | Server writes only |
| 4 | **(c) Volatility forecast upgrade**: pooled-panel HAR with range-based daily variance (high-low, overnight gap), an earnings-in-window term and market volatility, against the current per-stock HAR and ATR | **Pass, modestly**: 3 to 8% lower QLIKE than the current HAR, more in earnings windows. EWMA is the hard baseline over 1 to 5 sessions. **GARCH: expect fail** against HAR (the 12-02 swing-size run already carries a GARCH arm and chose HAR or EWMA in every class), so it is reported as a baseline, not a candidate | Stored: daily open-high-low-close for 3,899 stocks, 15 funds, 62 coins, 24 futures; earnings calendar; VIX | QLIKE and squared-error gain with t at least 2 in both halves against the model on screen; gain holds inside earnings windows and in the top volatility third; then feeds item 1's ranges only if the ranges stay calibrated with it | 3 (pooled HAR; + range-based inputs; + earnings and market terms), nested, primary = the full one | 10 to 20 minutes |
| 5 | **(h) Bitcoin 15-minute model: register it, and test it against the exchange price** | History replay against the flat rate: pass (weak bar). Against the Kalshi price: **expect a tie or a loss**; the exchange sees the same price. Funding and basis inputs at 15 minutes: expect nothing. At 1 to 7 days they failed already (crypto drivers) | Forward on the server (both figures stored). History: 15-minute candles, not cached; one keyless read of a host the site already uses | Forward: Brier against the exchange price at the same time, 500 graded, t at least 2. History: replay Brier against a "price so far" logistic baseline, not the flat rate | 1 forward, 1 history | Light |
| 6 | **(d) Regime: a market-state label used as a group in items 1 and 4, not as a direction gate** | As a group for ranges: small pass (it mostly repeats the volatility third). **As a gate for direction models: expect fail.** The site's record: SPY direction did not pass, 1 of 36 sentiment cells, history lead-lag did not pass, and gating a model with no skill by regime multiplies the tries without adding signal | Stored: VIX family 1990+, stress index 2000+, breadth from the stock panel 2021+, Treasury curve 1990+. Credit spreads: FRED CSV is refused; the keyed route runs on the server only | Label fixed in advance (three states from market volatility and breadth, no fitting to returns). Passes only if item 1's coverage by state is within 4 points and widths differ by state | 1 | Light |
| 7 | **(e) Cross-sectional ranker** (gradient-boosted trees and a ridge model on momentum variants, reversal, volatility, volume, short interest, short-sale volume, earnings timing) for the 5- and 20-session return rank | **Expect fail after costs.** (i) The site's linear ranker did not beat the average stock over 250 months (t -0.12) and the learned picks score did not pass. (ii) 5 years and one market cycle. (iii) Survivors only: a bias that flatters reversal and cheap-stock inputs, so even a pass could not be called an edge. (iv) A 0.5% round trip on weekly turnover needs a decile spread near 1% a week. Likely result: rank IC 0.01 to 0.02 before costs, nothing after. Quality and growth from SEC quarters, options lean (481 days), coverage and catalyst types are not usable on history here | Stored for price, volume, short interest, short-sale volume, earnings dates (2021-12 to 2026-12, 3,899 survivors). Not stored here: SEC fundamentals | Weekly decisions, monthly refits, purge and embargo of the horizon; rank IC t at least 3; top-minus-bottom decile after 0.5% (1% under $5) round trip positive with t at least 3 and in both halves; turnover reported; shuffled-label placebo. Verdict can be at most "passed on survivors" | **4** (2 models x 2 horizons), fixed features, fixed seeds | 30 to 60 minutes, the one heavy run of stage B |
| 8 | **(i) Commodity direction, next version with producers' hedging pressure** (the one direction result that came close, adjusted p 0.1185) | **Expect fail** (carry failed; the positioning signal was void). One try because the model audit already named it and the data is stored | Stored: CFTC positions 2006+, 24 futures 2000+ | Same bar as the original entry, plus the register-wide check | 1 | Light |
| 9 | **(f) Learned stacking weights** against equal weights | **Expect fail.** Learned weights rarely beat equal weights out of sample when the members are weak, and the swing stack already has learned weights and no skill. Not run unless item 7 produces two members that each pass | n/a | n/a | 0 | n/a |
| 10 | **(g) Event-conditional models** (drift after earnings, continuation after a catalyst) | **Expect too few to tell.** The surprise file holds about 550 companies; catalysts4's types have not landed and have no history. Registered as forward records when catalysts4 lands, not built here | Not sufficient | n/a | 0 | n/a |
| 11 | **(j) Bets: outside view against price** | betsmedia3's ground. Not duplicated | | | 0 | |

Total new history tries proposed: **stage A 5 families, stage B 9 tries.** Nothing found by search inside a run is
reported as a result unless it clears t above 3.

## 4. Stages

- **models5-a.patch.** Items 1, 2, 3. One shared library (conformal tables with groups; a calibration layer fitted
  on folds), register entries written and saved before any run, history runs one at a time, forward recorders for
  the unrecorded ranges, a server-side forward calibration read for each chance kind, reliability charts on "How
  our calls are doing", and one line on each card ("when we said 70%, it happened x% of N", history and live kept
  apart). Cuts fixed now for every run: halves by date; volatility thirds by the trailing 60-session figure;
  earnings window = a report inside the range's window; size thirds by 20-day dollar volume; trend against chop =
  the 10-month rule's state for the market fund on the issue date.
- **models5-b.patch.** Items 4, 6, 7, 8 as new versions beside the old ones, and the "Where prices are heading"
  block: chance up over 5 and 20 sessions only if item 7 passes (I expect "no tested direction reading"), the
  conformal range with its measured coverage, the expected size of move, the market state, and the three inputs
  that moved the size reading most.
- **models5-c.patch.** Leaderboard page, demotion wording, the champion and challenger rule; item 5's forward entry.

Files other builders hold and I will avoid or touch by one line: `src/lib/sentiment-core/`, `src/lib/catalyst-id/`,
`src/lib/plain/`, bet components and `src/lib/bet-*` (so the weather layer, C13, is delivered as a fitted map and a
registered result, with the one-line wiring left for the integrator to place after betsmedia3 and bestbets land),
commodities tab files, dividends files. `src/components/desk.tsx`, `research/register.json`, `test-ledger.ts`,
`changelog.ts` and `package.json` are shared: append only, rebase before each delivery.

## 5. What cannot be done from this machine

- Revenue-growth calibration (C6): the quarters are on the server only.
- Any reading of forward grades: the server holds them. Stage A's forward calibration is computed there; the
  integrator must load Track record after deploy and confirm the tables draw.
- Bitcoin against the Kalshi price: forward only, on the server.
- The scripts read `data/cache` beside themselves and my worktree has none. I will point the new scripts at the
  main checkout's cache with an environment variable and read it only; new outputs go to a `models5` folder.

## 6. Owner decisions this plan raises

1. **Remove numbers that carry no information.** When the calibrated swing ranking chance comes out flat, replace
   the per-stock chance with the group's history rate and "no tested direction reading" (my default), or keep the
   raw number with its warning.
2. **Run the ranker knowing it is expected to fail** (my default: yes, four tries, result published either way).
3. **The swing drawer's "8 in 10" return interval failed its test and is on screen.** Replace it with the conformal
   range as soon as that passes (my default), which is a champion change and so yours to approve.
4. **Bitcoin 15-minute wording** stays "untested" until its register entry and the comparison with the exchange
   price exist (my default).
5. A survivor-free stock history remains the limit on every stock result here (open since 12-09: the Tiingo $30
   month). Nothing in this plan removes it.
