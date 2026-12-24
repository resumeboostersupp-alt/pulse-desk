# models1: inventory of every forecast the site makes (round 1 of 20, 2026-12-24)

Register entry: `2026-12-24-models1-inventory-read` (descriptive, committed e01706f9 before any split was computed).
Data: one read of the whole `estimates` table through the read-only backup route, inside the database window,
2026-12-24T17:30:26Z to 17:31:31Z: **87,606 rows**, ids up to 673,827, kept outside the repository. No other database
read, no outside host, no browser.

Scoring rules (as registered):
- Crowd ledger: first made row per ticker, graded yes or no, 0 < price < 1.
- Brier is (p - y)^2. Log loss holds p to 0.01 to 0.99. The Murphy split uses ten equal-width bands (REL = reliability,
  lower is better; RES = resolution, higher is better).
- Base rate: the group's yes share on the other due days (leave-one-day-out, plus one each side).
- t is the mean paired difference, clustered by due UTC day (CR1).
- Not advice.

## 1. Bet tabs: our own chance against the price and a base rate

| Group (tab) | Rows with ours | Due days | Yes share | Brier ours | Brier price | Brier base rate | Ours minus price (t) | Ours minus base (t) | Log loss ours / price | REL ours / price | RES ours / price |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 42.8% | 0.2173 | **0.2089** | 0.2458 | +0.0085 (2.6) | -0.0284 (-3.8) | 0.624 / 0.601 | 0.0028 / 0.0030 | 0.0299 / **0.0383** |
| Weather | 980 | 25 | 16.5% | 0.1228 | **0.1006** | 0.1380 | +0.0222 (4.3) | -0.0152 (-4.7) | 0.386 / 0.319 | 0.0028 / 0.0008 | 0.0178 / **0.0376** |
| Climate (temperature, Nov 30 to Dec 1 only) | 30 | 2 | 20.0% | 0.1189 | 0.0640 | 0.1619 | too few | too few | | | |
| Economy (first row with ours, extra split) | 15 | 4 | | 0.0529 | 0.0958 | | too few | | | | |
| NBA, NFL games, Fuel, Jobs, Rates, Inflation | 0 | | | no chance of our own (text only, or the price) | | | | | | | |
| Politics | 0 of 184 written | | | no outside source spoke on any written row | | | | | | | |

Reading:
- **Both models beat the base rate clearly.** Both lose to the price, and the loss is resolution, not calibration.
- **Props:** our calibration matches the price's (REL 0.0028 against 0.0030). Our resolution is 78% of the price's.
- **Weather:** our resolution is under half the price's. Calibration adds about 0.002 of the 0.022 gap.

Expected answer, written first, against what came:
- Props gap 0.004 to 0.008: came 0.0085, **just outside**.
- Weather gap 0.02 to 0.03 with resolution about half: **right**.
- Ties: **right**. No Props or Weather tie. Over all 14,291 crowd rows, 2 Economy rows have ours exactly equal to the price.
- No input stamped after its write: **right** (none found).
- Props season record the stalest input: **right**.

### Input age on the crowd rows (minutes from the input's stamp to the row's write; the rows that store stamps)

| Group | Input | n | Median | p90 | Max | Stamped after the write |
|---|---|---|---|---|---|---|
| Props | price | 510 | 0.4 | 3.1 | 4.1 | 0 |
| Props | season record | 510 | 782 | 1,262 | 1,383 | 0 |
| Props | injury report (weak4) | 48 | 90 | 150 | 301 | 0 |
| Weather | price | 122 | 2.8 | 4.8 | 4.8 | 0 |
| Weather | forecast | 122 | 37 | 60 | 61 | 0 |
| Weather | station correction | 122 | 147 | 300 | 300 | 0 |
| Economy, NBA, NFL, Fuel, Jobs, Politics, Climate | price | 4 to 55 | 0.1 to 0.4 | | 4.1 | 0 |

- No ticker was written twice on one day (0 duplicate ticker and day pairs).
- Weather rows before 2026-12-14 have no `oursRaw` or `correctedBy` (an older schema).
- From 12-14, 18 of 378 first rows were written without the station correction. Those 18 have ours equal to the raw blend
  at the fixed 2.5 F spread.

## 2. Every model, its inputs, formula, where frozen, register entry and live record

"Graded" counts rows with a hit. For the day-list kinds (`*-day`, `*-week`, `*-month`), each row is one list and its
grades live inside the row's detail, so "0 graded" there means the list's own grader keeps them. The sig track owns
those records.

### Bet tabs and sports

| Model (tab) | Code | Inputs and age guard | Formula, parameters, where frozen | Register | Rows / graded | Live vs price | Live vs baseline |
|---|---|---|---|---|---|---|---|
| Weather "Our pick" | weather.functions.ts readCity; events.ts bucketChance | Open-Meteo three-model blend (37 min median); 21-day station misses (147 min); stamps stored, none after the write | centre = blend + mean miss; spread = max(1, sd of misses); Normal over each whole-degree range; raw fallback spread 2.5 (events.ts DAY_AHEAD_SPREAD) | 2026-12-14-weather-correction-cli-forward; 2026-12-24-weak3-weather-pick-own-amendment | crowd Weather 2,124 / 994 | Brier 0.1228 vs 0.1006 (t 4.3) | base 0.1380: better (t -4.7) |
| Weather challengers | weak4/weather-obs.ts (wx-obs-v1); weak3 power k = 0.65; **models1 wx-nws-v1 (new)** | METAR at most 90 min old; NWS grid figure (board) | see each entry | weak4-weather-observed-today; weak3-weather-sharpened; models1-weather-nws-blend | forward only, judged 2027-02-15 | not read (forward) | |
| Props "ours" | props.ts propChance + recalibrate; props.functions.ts | season record (13 h median; 23 h max; **no age guard**; stuck at week 12 until 12-20) | blend of (count+1)/(n+2) and Normal(mean, shrunk sd, cv 0.6/0.75/0.6); logit calibration a -0.193, b 0.836 **fitted 2026-11-30 on weeks 9-12** (props-results.ts) | 2026-12-02-props-model-gate | crowd Props 9,856 / 3,716 | 0.2173 vs 0.2089 (t 2.6) | base 0.2458: better (t -3.8) |
| Props challengers | weak4/props-injury.ts; weak3 per-stat recalibration | stored injury report (90 min) | see entries | weak4-props-injury-news; weak3-props-stat-recalibrated | forward only | not read | |
| Props vs sportsbook | props-book-line.server.ts | Bovada line, de-vigged | power de-vig | 2026-12-02-props-sportsbook-line, -devig-method | 20,388 / 20,337 | (book's chance) 0.2415 | base 0.2513 (t -3.4) |
| Props usage and matchup agree | props-agree.server.ts | season usage | frozen agree rule | 2026-12-07-props-usage-matchup-forward | 1,020 / 951 | 0.2408 | base 0.2507 (t -5.1) |
| Props T-6h gate | props-gate.server.ts | the crowd's T-6h quote (a yardstick, the price by design) | | 2026-12-02-props-model-gate | 1,912 / 1,876 | (is the price) 0.2454 | base 0.2492 (t -2.0) |
| NFL games (likelier team) | ledger.server.ts collectNfl | the line's favourite | **the price is the forecast**; a tie counts as a miss | 2026-12-07-sports-exchange-favourites-forward | 81 / 50 | 0.2254 | base 0.2446 (t -1.6) |
| NFL top scorer by position | nfl-model.ts project | season record | top projection per position | none by kind | 243 / 195 | hit 36 to 37% vs random about 20% (models9) | |
| NFL injury benefit | nfl-injury.server.ts | injury report, snaps | frozen rule | 2026-12-08-nfl-injury-benefit-forward | 127 / 0 (102 voided as "not a case", by design) | | |
| Economy "Our pick" | econ-pick.ts ourPick | named outside sources (20 s budget) | the best source's chance; **with no source the shown pick was the price** (fixed for display, upgrade 3) | 2026-12-24-models1-economy-no-copied-pick | crowd Economy 893 rows, 612 with no own chance | 15 first-with-ours rows, 4 days: too few | |
| Economy gas, mortgage | gas-model.ts (GAS_FIT 2026-12-02, fit 2010-2024); mortgage-model.ts | AAA (refused since 12-05), EIA (paused) | | 2026-12-02-gas-weekly-3day, -mortgage-treasury-conditional | gas rows 0 with ours since 12-07 | dark | |
| Gas, rain challengers | weak4/gas-rbob.ts, rain-month.ts; weak7 rain v2 (branch) | stored EIA weekly, RBOB, climate reports | frozen | weak4-gas-rbob, -rain-month (2027-06-30) | forward only | not read | |
| Politics "Our pick" | odds.functions.ts | outside sources | source's chance; Politics cards already say "no view of its own" without one | 2026-12-02-our-pick-rule | 184 / 0 with ours | none | |
| Weather forward voices (NWS, NBM, HRRR) | weather-forward.ts / .server.ts | Open-Meteo NBM, HRRR hourly; NWS grid | Normal(centre, 2.5) over ranges; write 17Z | 2026-12-02-weather-forward-nbm | 616 / 567 | crowd voice 0.2307 | NWS 0.2404 vs base 0.2315; NBM 0.2109 vs 0.1976; **HRRR 0.2793 vs 0.1187** (said 47%, happened 14%) |
| Bitcoin 15 minutes | btc-estimate.ts | 5-min bars | shapes refitted on all windows live (BTC_WHOLE) | 2026-12-23-models8-btc15-recalibrated-held-out | 1,252 / 1,252 | (no price stored) | base 0.2470: 0.2291 (t -3.3) |

### Price direction and size

| Model (tab) | Code | Formula | Register | Rows / graded | Live |
|---|---|---|---|---|---|
| Entry levels | ledger.server.ts collectEntries; entry-results.ts (grids fitted 2026-11-29) | odds of touching a level in 5 sessions | 2026-12-02-levels-fill-odds (retired from pages) | 14,310 / 9,780 | said 50%, happened 61.9%; Brier 0.2146 vs base 0.2390 |
| Exit levels | as above | | | 14,310 / 9,780 | said 50%, happened 39.4%; 0.2162 vs 0.2420 |
| Shown ranges (80 in 100) | range-record.server.ts | conformal ranges | 2026-12-12-m5-shown-ranges-forward | 313 / 55 | held 83.6% of 55 (5 days) |
| Size of the next move ("Where prices are heading") | stage-b.server.ts, vol-panel.ts | HAR-style variance; size only, never direction | 2026-12-13-m5-vol-forward-pages | 57 / 0 | none yet; written only when a page is opened |
| Coin order flow | coin-flow-forward.ts | flow and momentum scores | 2026-12-07-crypto-orderflow-forward (2027-03-07) | 2,060 / 1,810 | the stored figure is the coin's mid price, not a chance: not scored here |
| Explosive direction, Explosive4, squeeze, swing, breakout, Under $10, catalysts, revenue | each its own `*-day` writer | as registered | each its own | lists, grades inside rows | sig track; first 10-session grades from 2026-12-18 |

### Buy ratings and indicators (sig track owns the records; checked here, not edited)

| Reading | Code | Formula and inputs | Record / register | Live |
|---|---|---|---|---|
| Buy signal reading (Signal card, Every stock board) | signals/asset-signal.ts indicatorRule (indicators.ts sma/rsi/macd) | close > SMA50 > SMA200, MACD > signal, RSI in band, 3-month return above SPY | signals1-day, screener2-wide-day; 2026-12-14-signals1-indicator-rule-forward, 2026-12-20-screener2-wide-indicator-forward | lists written; no 20-session grade yet |
| Best buys (tiers, STRONG is ordering only) | screener-best.ts rankBest | tier A/B/C, then passing count, tradable, evidence, dollar volume | screener4-best-day; 2026-12-21-screener4-best-buys-forward | 2 rows; first grade after the 12-30 close (sig6) |
| Opportunities | screener-opps.ts | rule +1, value +1, insiders +1, laggard -1 | screener3-opps-day | 3 rows; sig7 changes the files |
| Undervalued | value/score.ts | value score top fifth + quality | value1-month | 1 row |
| LEANS UP / DOWN | rating-words.ts | shown unless a board's verdict passed; none has | | words only |
| Model portfolio | model-portfolio.ts | 12-1 momentum, 20 names | 2026-12-02-model-stock-portfolio (sig6 late-row amendment) | 1 row (late) |
| Indicators (SMA, EMA, RSI, MACD, Bollinger, ATR, ADX) | indicators.ts (chart and Signal card); duplicates in features/define.ts, screen-all (SQL), breakout-rules.ts, swing-rules.ts, explosive-v3.ts, explosive4.ts, signals.ts | conventions written in indicators.ts's header | 2026-12-06-indicator-direction-baselines (none beat the base rate) | arithmetic re-checked (section 3) |

## 3. Indicator arithmetic re-checked on stored closes

- The nightly scan's stored returns were recomputed from its own stored closes (pipeline11's copy of `screen_days`:
  47,019 rows, 2,478 symbols, 2026-11-23 to 12-18).
  - ret1: 44,522 of 44,541 match to 1e-6. ret5: 34,628 of 34,650. ret20: 51 of 51.
  - The 41 that differ are names whose earlier close was revised after the scan, for example AES on 12-01 (an
    ex-dividend adjustment). The scan stores the close as it stood that night, so this is not an arithmetic fault.
- Duplicate implementations differ by convention, not by error:
  - The screener's RSI uses simple 14-change averages. Its hover says so: "RSI over 14 sessions, simple averages".
    The Signal card's RSI is Wilder's.
  - The EMAs of explosive-v3.ts and signals.ts are seeded with the first value; indicators.ts seeds with the SMA.
  - ATR: Wilder's in indicators.ts and define.ts, simple elsewhere. indicators.ts seeds with bar 0's high minus low.
  - features/define.ts reads RSI as 100 on a flat window; every other place reads 50. define.ts is used only by
    rsi-flat.ts and its tests.
  - signals.ts calls the mean absolute close-to-close move "atr".
  - Each is used by its own registered test, so a change would make a new version. None is shown under another
    place's name.

## 4. What the scores say

1. **Resolution is the whole story for both bet models.** Calibration is already fine (Props) or a small part (Weather).
2. **Weather:** the price's centre beats ours by 0.44 F mean absolute miss.
   - Our implied centre, from our bucket chances: 1.72 F over 171 station-days. The price's: 1.28 F.
   - The price's centre explains our miss about one for one: the regression slope of (reading - ours) on
     (price - ours) is 1.06.
   - The Weather Service's own figure, already on the board, misses by 1.80 F. A quarter blend with ours gave 1.64 F.
   - This is the basis of the new registered challenger (wx-nws-v1).
   - Widening our spread made Brier worse, so the chances are not over-confident in the Brier sense.
3. **Props:** none of the history variants comes near the price. Point-in-time histories were rebuilt from the stored
   season file for 3,615 graded rows:
   - Recency weighting (half-life 4 or 6 games): no gain.
   - Current team only: about the same as the baseline.
   - Usage (targets x catch rate): worse.
   - Rebuilding the history at the write time, so no stale season record, gains 0.0026 Brier (t -1.6). That stale
     record ran from 12-01 to 12-20 and is fixed since nfl2's database copy.
   - The rest of the gap (about 0.007) is information the price has and the box scores do not: inactives, game
     script, role news.
