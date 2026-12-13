# The shared per-asset feature table: columns and definitions (datafound stage B, published early)

Status: a TARGET for models5, sentiment3, catalysts4, shortages and u10explode to code against. It is not on main yet.
It ships in `datafound-b.patch`. Names and definitions below are frozen for version `f1`; a changed definition is a new
feature name or a new version, never an edit. No existing model is moved by stage B: each model owner switches with
its own registered change, using the parity table that ships with the patch.

## Table `asset_features_daily` (additive migration; long format)

| Column | Type | Meaning |
|---|---|---|
| `security_id` | text | The site's own id from the security master (stage B). Never changes when the ticker does. For assets that are not securities (coins, futures, currency pairs) it is the page symbol, e.g. `BTC-USD`, `CL=F`, `EURUSD` |
| `symbol` | text | The ticker on `day`, exchange spelling (`BRK.B`). For reading convenience only: join on `security_id` |
| `day` | date | The session the value describes (New York session day for US listings; UTC day for coins) |
| `feature` | text | A name from the list below |
| `value` | double precision, null allowed | null means "not enough history", never zero |
| `basis` | text | `split` (split-adjusted closes), `raw`, or `total` (dividends added back). Every v1 feature is `split` unless it says otherwise |
| `input_store` | text | Which store the closes came from: `closes_daily`, `screen_days`, or `marketstack_eod` (a filled gap) |
| `n` | integer | Sessions actually used |
| `known_at` | timestamptz | The newest known-at of the inputs (for a close: when that session's row was read). A reader doing a history test must take rows with `known_at <= its decision time` |
| `version` | text | `f1` |
| `written_at` | timestamptz | When the row was written |

Primary key `(security_id, day, feature, version)`. One reader: `readFeatures(sql, { ids, features, day | from..to, knownBy })`
in `src/lib/features/read.server.ts`; one pure module of definitions: `src/lib/features/define.ts`.

## Features in v1 (`f1`)

Inputs: daily open, high, low, close, volume, oldest first, on one basis. "Session" means a trading session with a row.
A window that is not full gives null.

| Feature | Definition |
|---|---|
| `ret_1`, `ret_5`, `ret_20`, `ret_63`, `ret_252` | close[t] / close[t−N] − 1 (simple return) |
| `logret_1` | ln(close[t] / close[t−1]) |
| `mom_12_1` | close[t−21] / close[t−252] − 1 (twelve months less the last one) |
| `sma_20`, `sma_50`, `sma_200` | plain mean of the last N closes, today included |
| `px_vs_sma_50`, `px_vs_sma_200` | close[t] / sma_N − 1 |
| `rsi_14_wilder` | Wilder's RSI: first average = plain mean of the first 14 gains and losses, then smoothed (prev × 13 + new) / 14; 100 when the average loss is 0 |
| `rsi_14_simple` | RSI from the plain mean of the last 14 gains and losses (the variant the screen and the market rows use today; kept under its own name) |
| `rsi_2_wilder`, `rsi_2_simple` | the same two definitions over 2 sessions |
| `true_range` | max(high − low, abs(high − close[t−1]), abs(low − close[t−1])) |
| `atr_14_wilder` | Wilder-smoothed true range, 14 |
| `atr_14_simple` | plain mean of the last 14 true ranges |
| `atr_14_pct` | atr_14_wilder / close[t] |
| `rv_20`, `rv_60` | standard deviation (n − 1) of the last N `logret_1`, times sqrt(252) |
| `relvol_20`, `relvol_50` | volume[t] / mean(volume[t−N .. t−1]) (today NOT in the average) |
| `dollar_vol_20` | mean of close × volume over the last 20 sessions, today included |
| `gap_open` | open[t] / close[t−1] − 1 |
| `hi_252_close`, `off_hi_252_close` | highest close of the last 252 sessions, today included; close[t] / that − 1 |
| `hi_252_high`, `off_hi_252_high` | the same on session highs |
| `range_pos_252` | (close[t] − lowest low) / (highest high − lowest low) over 252 sessions |
| `bb_width_20` | (4 × standard deviation (n, population) of the last 20 closes) / sma_20 |
| `bb_width_pctile_126` | share of the last 126 sessions whose `bb_width_20` was below today's |
| `sessions_stored` | how many sessions of closes the security has (a coverage figure, so a reader can say "28 of 2,463 have it") |

Not in v1 (named so nobody waits for them): anything from fundamentals, short interest, options or news; sector and
market-relative features; intraday features. They follow as `f1` additions (new names) once their point-in-time
snapshots exist.

## Coverage and timing to expect

- Universe: the nightly scan's list (about 2,470 US stocks) plus the board's coins, futures and currency pairs.
- Written once per session after the scan's closes are stored; a row for session D is normally known by about 21:40
  UTC on D.
- History depth at first: as deep as `closes_daily` (two years for most names). It deepens as stage C backfills.

## The older feature table

`features_daily` (migration 0068, the models4 cross-asset features: sector and country momentum, coin momentum, funding,
currency carry, hedging pressure, financial stress) stays as it is and keeps its name. Stage B corrects its `known_at`
(today it is the compute time) and does not move its rows.
