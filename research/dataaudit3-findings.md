# dataaudit3: data and formulas per tab, plus a standing accuracy check (2026-12-14)

Owner, verbatim: "we need to make sure all of our data and formulas are upgraded" and "lets continue upgrading our
data and formulas per page and make sure everything displayed is accurate per tab. we have unlimited actions minutes
cause the repo is open". Base: origin/main 13050aa (the build the site served on 2026-12-14 02:28 UTC).

Three stages, three patches (dataaudit3-a, -b, -c). Everything wrong was fixed with a test written first and seen to
fail, except where marked. Nothing here contacted Kalshi, SEC, Kraken or DraftKings from this machine; the deployed
site was read in a headless browser that blocked every outside request and held every outside WebSocket, one load at
a time; no 429 was met.

## Stage A: the six named items

| # | Item | What was wrong (evidence) | Fix | Test |
|---|---|---|---|---|
| 1 | Futures "vs prior close" after settlement | Yahoo read 2026-12-14 01:40 UTC (fixture `src/lib/__fixtures__/dataaudit3/futures-after-settlement.json`): CT=F price 92.23, chartPreviousClose 92.39 → the site showed −0.17%; the daily bars say 12-10 91.29, 12-11 92.23, so the Friday session rose +1.03%. ZC=F: previous close 444.0 vs price 443.75 while Friday's daily bar 427.25 is the expired December contract. | `src/lib/futures-prior.ts`: once a newer trade date has begun (trade date = New York date of time + 6 h) the prior is the stored daily close of the session before the price's own; only when the price's own bar is within 0.5% of the price (so the bars are the same contract). Otherwise Yahoo's prior stays. `market.functions.ts` quoteWide reads 10 daily bars per future (spark, 15-minute cache) only for futures printed on an earlier trade date. `desk.tsx`: a future never derives its prior from the stream's change. | dataaudit3.test.ts 1a-1c on the real fixture (CT=F → +1.03%; ZC=F keeps Yahoo's; ES=F in session keeps Yahoo's) |
| 2 | Curve front past first notice | `curveSymbols` listed a delivery month already in delivery (GC Dec 26 on 12-14). | `pastFirstNotice(def, y, m, now)` in `outside/commodities.ts`: FND ≈ last weekday of the month before delivery, 22:00 UTC; cash-settled GF, HE, DC, HRC never skipped. | 4 tests; the old curve tests that encoded the in-delivery front month were updated (CL from F27, GC from G27, KC Mar 27) |
| 3 | Roll days in commodity beta | The continuous =F series jumps on the roll day (planted in a synthetic series: raw beta off by > 0.1). | `src/lib/futures-roll.ts`: per-contract roll windows; in each window with ≥ 6 moves the single most extreme move is dropped when beyond 3 robust z (1.4826 × MAD). Applied in `commodity-companies.ts` to =F series only. Selecting on the regressor keeps OLS unbiased. | found days = planted days; clean beta within 2.5 SE of 0.5; CL has 13 windows touching 2026 |
| 4 | Treasury yields as % of level | ^TNX 4.18 moving 0.04 showed "+0.97%". | `src/lib/yield-change.ts` `changeText`: "+4.0 bp" for ^IRX ^FVX ^TNX ^TYX on the board, macro tiles, header, YTD cell and "Over this window". | yieldBp and changeText tests |
| 5 | Kalshi fees by series | S&P (KXINX) and Nasdaq-100 (KXNASDAQ100) series carry fee_multiplier 0.5 → 0.035; every formula used 0.07. | The deployed bets lane now reads `GET /series/{s}` (paced through the lane's existing reader, 25 a run, kept 7 days in kv `kalshi-series-fees`) and stores `fee_rate` on each row (`applySeriesFees`); `kalshiSeriesRate` reads fee_type (fee_free → 0) and multiplier; takerFeeOne, feePerShare, kalshiFeeCents, mispriced, favourite-quote and the fields SQL use the row's rate (0.07 when unknown). The paper trade in pm-fair-value and the outside-ledger feeAt are registered records and keep 0.07. | 0.5 at 0.035 → 1¢ (2¢ standard); fee per share 0.0088 vs 0.0175; cents for 1/10/100 contracts [1, 9, 88] |
| 6 | Re-check M16, M21, M22, M24, M32 on the deployed site | M16 three counts of "$1B+ stocks" (2,463 / 2,479 / 2,462) still differ: different moments and filters. M21 BIP +625%, CNQ +244%, ING +177% still on the FINRA short-volume list. M22 Yahoo's own calendar header confirms cell 4 is the EPS estimate and lists MU at 38.32: the reader is right. M24 the ECVT "$9.29 0.0%" card is gone (header −0.54%). M32 Econ and NFL lead sections show no undated paused figure (not read exhaustively). | M16: the Sources label says what it counts ("Daily scan ($1B+ stocks) still listed today", with a tooltip naming the Screener's basis). M21 left open (proposal: label the list "US venues only; cross-listed names' home volume not counted"). M22, M24 closed. M32 partly checked. | label only |

## Stage B: per tab

The inventory below lists, per page id (nav.ts), the figures on it, where each comes from, its formula, and whether
it has been audited (A1 = data-audit 12-12, A2 = dataaudit2, A3 = this round, "—" = not yet). Read from the code
(an Explore sweep of every component a page id renders) and from the deployed site's server-function answers.

| Page | Figures | Source | Formula | Audited |
|---|---|---|---|---|
| today | headline rule state, open windows, movers | stored runs (kv, estimates), Yahoo spark | rule outputs as registered; change = price / prior − 1 | A1, A3 (accuracy check) |
| buy | per-market top picks, record, badge | best-bets*.ts, estimates | ranked by edge after fees; record = graded estimates | A2 (W7), A3 fees |
| board | each rule's flags, scoreboard | signals, register | as registered | A1 |
| markets | price, change, YTD, ATR, RSI, ranges, short interest, dividends | Yahoo chart, FINRA, SEC | change vs prior close (futures: A3 item 1); YTD vs last close of prior year (A2 W5); Wilder ATR (A2 W6); RSI Wilder, flat = 50 | A2, A3 |
| equity | live price, day change, dark-pool volume | Yahoo stream + poll, FINRA | as above | A2, A3 |
| crypto | coin prices, day change, funding, open interest, liquidations | Kraken, Coinbase, Yahoo, OKX, funding venues | **day change mixes bases** (Kraken from 00:00 UTC, Coinbase rolling 24 h, Yahoo previous close): documented, not changed (E1, owner choice below); OI now names its exchange (B6) | A3 |
| futures | quotes, curve, COT, realised vol | Yahoo, CFTC | change (A3 item 1), yields in bp (item 4), vol √252, currencies √260 (B4) | A2, A3 |
| commodities | cash prices, curve, tightness, producers' beta | EIA, USDA, Yahoo | tightness as registered (owner default); curve front past FND (item 2); beta without roll days (item 3) | A2, A3 |
| fx | pairs, carry, vol | Yahoo, central banks | vol √260 (B4) | A3 |
| strategic | mines backed, amounts | DoD/DOE awards (stored) | sums of stated amounts | A1 |
| live | movers, halts, after hours, macro release lines, crypto derivatives | Yahoo, Nasdaq halts, FRED/BLS calendar, OKX/Kraken | surprise tone now inverted for unemployment and claims (B3) | A3 |
| windows, setups, plays, picks, swing, exploder, spikes | signal states, chart patterns, scores | stored runs | as registered; RSI flat = 50 in the patterns chip (B5) | A1, A3 |
| screener | filters, RSI, counts | screen-all stored scan | RSI flat = 50 (B5); **"N of M measured" counts rows, not sessions** (E6): documented | A3 |
| cheap, deals, dividends | lists, yields, deal terms | stored scans, SEC (server) | as stated on each card | A1 / new 12-13 |
| options | flow, chains | stored | — | — |
| congress | trades, return since trade | House disclosures, Yahoo | **return since trade uses a price stored once (px_trade): wrong across a split** (E2): documented, not fixed (needs split-adjusted history at trade date) | A3 (finding) |
| events, cryptodev | headlines, developer counts | stored | counts | — |
| kalshi, polymarket, bets, politics, weather, sports | price, bid/ask, spread, spread after fees, day change, fair chance, gaps | exchanges (server lane), PredictIt, forecasts | fees by series (item 5); **day change now mid to mid** (B2); spread = ask − bid; de-vig as registered | A2, A3, accuracy check |
| nfl, props | lines, model chances, record | DraftKings (server), stored | power de-vig (A2) | A2 |
| econ, macro | calendar, surprises, states | FRED, BLS, NY Fed | tone (B3) | A3 |
| desk, holdings | your lists, paid, gain | this browser, Yahoo | paid kept to 6 significant figures under $20 (B1) | A3 |
| portfolio, challenge | model holdings, value | stored runs | as registered | A1 |
| works, report | tests and verdicts | register.json | as registered | A1 |
| sources | data status, feeds, live check, accuracy check | kv, /api/health | — | A3 (new line) |
| record (pick record) | crowd vs ours miss score | estimates | **crowd prices now scaled to 100 in a one-winner field priced above 100** (B7) | A3 |

### Fixed in stage B (each test written first and seen to fail; `src/lib/dataaudit3-b.test.ts`)

| # | Where | Was | Now |
|---|---|---|---|
| B1 | My holdings, price paid | rounded to 4 decimals: SHIB at $0.00001234 stored as $0 | 6 significant figures under $20, cents above |
| B2 | Kalshi day change (bets.ts) | today's price (a last trade when the quote is wider than 20¢) minus yesterday's mid | today's mid minus yesterday's mid; none when either has no mid |
| B3 | Live releases, surprise colour | a higher unemployment rate or claims count than expected coloured "up" | coloured "down" (worse) |
| B4 | Futures/FX realised volatility | currencies annualised × √252 | × √260, as indicators.ts does |
| B5 | RSI on a flat window | patterns chip 100, Screener blank | 50 (owner default, `src/lib/rsi-flat.ts` RSI_FLAT, one switch); the chart pane was already 50; f1 keeps its registered definition |
| B6 | Live crypto open interest | dollar figure from Kraken beside a week's change from OKX, unlabelled | each figure names its exchange |
| B7 | Pick record, crowd's miss score | crowd prices of a one-winner field used as sold (four ranges at 27¢ = 108) | scaled to 100 when they add to more than 100, as our chances are; ladders and separate questions unchanged. The pick record is not a registered test (no register entry names pick-record.ts), so this is a display fix; the owner can reverse it by deleting the `scale` line |

### Documented, not changed

- E1 crypto day change bases: three venues measure "today" differently. A single base (previous 00:00 UTC close from
  the stored daily bars) is the proposal; it changes what every coin card says, so it is the owner's choice.
- E2 congress return since trade across splits: needs the split factor between trade date and today (Yahoo chart
  `events=splits`); proposal for the next round.
- E5b the futures board includes the unfinished daily bar in its 20-day volatility for futures (currencies already
  drop it). Effect under 1/20 of one day's move; left.
- E6 the Screener's "N of M measured" counts rows (instruments), which is what it says. Closed.

### Owner defaults taken (each a one-line switch)

1. Tightness score stays as registered (no change made).
2. RSI flat-day = 50 on every display: `RSI_FLAT` in `src/lib/rsi-flat.ts`. f1 keeps 100 (registered).
3. bet_ticks / bet_trades hourly rollup: proposed below, NOT run.

### Proposed (not run): roll bet_ticks and bet_trades to one row per market per hour after 30 days

```sql
-- migration 0094 (proposal only; additive): hourly rollups, then a keep rule that deletes raw rows older than 30 days
-- only after their hour is in the rollup. Nothing below has been run.
create table if not exists bet_ticks_hourly (
  venue text not null, id text not null, hour timestamptz not null,
  bid_open double precision, bid_close double precision, bid_lo double precision, bid_hi double precision,
  ask_open double precision, ask_close double precision, ask_lo double precision, ask_hi double precision,
  mid_avg double precision, ticks integer not null, pair text not null default '',
  primary key (venue, id, hour)
);
create table if not exists bet_trades_hourly (
  venue text not null, id text not null, hour timestamptz not null,
  trades integer not null, size double precision not null, yes_size double precision not null,
  vwap double precision, lo double precision, hi double precision,
  primary key (venue, id, hour)
);
-- the daily job (house lane), for hours older than 30 days not yet rolled:
insert into bet_ticks_hourly
select venue, id, date_trunc('hour', at) as hour,
  (array_agg(bid order by at))[1], (array_agg(bid order by at desc))[1], min(bid), max(bid),
  (array_agg(ask order by at))[1], (array_agg(ask order by at desc))[1], min(ask), max(ask),
  avg((bid + ask) / 2) filter (where bid is not null and ask is not null), count(*), max(pair)
from bet_ticks where at < now() - interval '30 days'
group by 1, 2, 3
on conflict (venue, id, hour) do nothing;
insert into bet_trades_hourly
select venue, id, date_trunc('hour', at), count(*), sum(size), sum(size) filter (where taker_side = 'yes'),
  sum(yes_price * size) / nullif(sum(size), 0), min(yes_price), max(yes_price)
from bet_trades where at < now() - interval '30 days'
group by 1, 2, 3
on conflict (venue, id, hour) do nothing;
-- then, and only for hours present in the rollup:
-- delete from bet_ticks t using bet_ticks_hourly h where t.venue = h.venue and t.id = h.id and date_trunc('hour', t.at) = h.hour and t.at < now() - interval '30 days';
-- delete from bet_trades t using bet_trades_hourly h where t.venue = h.venue and t.id = h.id and date_trunc('hour', t.at) = h.hour and t.at < now() - interval '30 days';
```

**Do not run this as it stands.** Readers of the raw rows: `forwardStatus` (bets-strategy.server.ts:284-292) reads
EVERY stored tick and trade to work out the registered forward tests' paper fills, and `chance-record.server.ts:100`
needs a tick within 120 seconds of each forecast. Both need raw rows for as long as the tests run (the keep rule today
is 400 days, `KEEP_DAYS`). A rollup is safe only for markets outside the forward tests' tracked set and with no open
forecast, or after those tests conclude. Deleting raw rows is one-way: owner decision.

## Stage C: the standing accuracy check

- `scripts/accuracy.mjs` + `.github/workflows/accuracy-check.yml`: hourly at :45 from 13:45 to 21:45 UTC on weekdays
  and daily at 11:10 UTC. Opens every page id (`?tab=<id>&v=all`) at 1440 px, keeps every answer of the site's own
  server functions and /api endpoints, decodes them (seroval JSON, `decodeAnswer`) and recomputes (`checkAnswer`):
  quote sanity (price > 0, change > −100%, a ±50% non-crypto day warned), yields inside any yield's range, Kalshi
  and Polymarket quotes inside 0..1 with bid ≤ ask, the shown price against the quote's middle, spread = ask − bid,
  spread after fees recomputed with the row's own fee rate, the 52-week place from price/low/high, chances in 0..1,
  de-vigged prices adding to 1, read stamps not in the future, no NaN/Infinity, and one market's price on two
  answers of one page (warn > 3%, fail > 10%). Any "fail" fails the run; GitHub emails the owner.
- The summary is posted to `POST /api/jobs?accuracy=store` (cron secret as bearer only; the Actions secret NAME
  CRON_SECRET) and kept in kv `accuracy-check`; Sources › Data status shows "Last accuracy check".
- First run, from this machine against the deployed build 13050aa, three pages (equity, futures, kalshi), one load at
  a time: 104 answers, 16,511 figures recomputed, 0 wrong (exit 0). The full run belongs in Actions.
- Limits: figures worked out in the browser from an answer are checked through their inputs, not their pixels; a
  wrong outside figure that is internally consistent passes; the cross-answer price check compares answers read
  seconds apart.
