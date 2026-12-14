# dataaudit4: zero incorrect figures on any tab (early hand-back, 2026-12-14 ~04:40Z)

Owner, verbatim: "Also audit our data to make sure everything is upgraded and being displayed correctly. I want 0
incorrect data on any tab". Worktree ~/.config/pulse-desk/wt/dataaudit4, branch dataaudit4 from
origin/builder/integrator 4d74b3e8 (carries dataaudit3's check). Nothing was asked of an outside host from this Mac:
the check runs in GitHub Actions against the deployed site (a pushed `builder/accuracy-*` branch runs the check as that
branch has it, summary not posted).

## Baseline: the dataaudit3 check, every page, deployed build 6ff213be (Actions run 49210399230, 04:11Z Sunday)

47 pages, 1,950 answers, "250,614 figures recomputed, 0 wrong, 6 to look at". Raw: research/dataaudit4/run1/.

What that number really is (read before trusting it):
- About 5,130 of each page's figures are the SAME shared board answer (every page loads it): 114,448 "quote" checks
  are `price > 0 and change > -100%`, 129,456 are "a time stamp is not in the future". Real re-derivation is small:
  222 spreads, 222 fee recomputations, 432 range places, 2,797 bet quotes in 0..1, 3,031 chances in 0..1.
- No figure is checked against a second source; no day change is recomputed from a prior close; nothing on the drawn
  page (text) is read at all, so a NaN, "Infinity%", a 140% chance or a future date drawn in the browser passes.
- The 6 "to look at" (today, buy: Polymarket 7681550/53/56 "shows 0.06 / 0.24 / 0.63 but its middle is
  0.945 / 0.765 / 0.375") are a FALSE alarm: those rows are the No side (price = 1 − Yes bid), the rule ignored
  `side`. Fixed in the check (stage a).

So "0 wrong" so far means "0 wrong among the few things recomputed". This round widens it (below).

## Inventory

Per-page figure inventory (every page id, figure, server function, outside source, formula file:line, whether the
answer carries the inputs to re-derive it): research/dataaudit4/inventory.md. Summary of how figures are made:

| Figure family | Pages | Formula (where) | Re-derivable from the answer |
|---|---|---|---|
| Board day change (Yahoo) | every board, header, KPIs, desk, holdings | price / (chartPreviousClose ?? previousClose) − 1 (market.functions.ts:482) | yes, implied prior = price/(1+change) |
| Futures after settlement | futures, commodities, board | prior from stored daily bars (futures-prior.ts) | no (prior not in answer) |
| Coins | crypto, board, live | Coinbase last/open_24h − 1 (rolling 24 h); Kraken last/00:00 UTC open | implied prior |
| Market page change, YTD, ranges, vol vs 30-day | markets:* | bars in the series answer (ticker-header.ts:169-221) | yes (bars) |
| 1d/1w/1m/1y, 52-week place | futures, fx, commodities extras | tab-extras.ts:50-80 | yes (closes) |
| Realised vol | futures, fx | sd of log returns × √252 (√260 currencies) | yes |
| Yields | futures, macro, header | change in bp (yield-change.ts) | yes |
| Bet price, spread, fees, day change | kalshi, polymarket, bets, politics, weather, sports, today, buy | mid when spread ≤ 20¢; fees per series (bets.ts, bet-format.ts) | price/spread/fee yes; day change no |
| Econ prints | econ | CPI y/y, payroll difference (econ-calendar.ts:168-174) | partly |
| Options | options | premium = vol × price × 100; IV Black-Scholes at 4% | yes |
| Dividends | dividends | ttm/close, CAGR, cut % (dividends.ts) | yes |
| Holdings, challenge | holdings, challenge, desk | last/paid − 1; value/bench − 1 | yes |
| Stored runs | windows, swing, picks, plays, setups, works, report, record, model, portfolio, board | as registered | counts against the database only |

## First mismatch list (from code reading + the baseline run; each to be proven failing-first, then fixed)

| # | Page | Figure | Shown | True | Cause | Fix (stage) |
|---|---|---|---|---|---|---|
| M1 | live › Overnight backdrop | Nikkei, Hang Seng, KOSPI, Euro Stoxx, DAX, FTSE "day change" | a two-session change whenever Yahoo's spark (range=2d) leaves `previousClose` out (it does for ranges over 1d: repo fixtures) | regular price / the previous session's close | after-hours.ts:290 `previousClose ?? chartPreviousClose`; chartPreviousClose on a 2-day series is two sessions back (the same file's readExtended already says so) | prior from the bars: last close before the newest session (a);  to confirm on the deployed answer in the Actions dump |
| M2 | exploder (currencies), explosive direction forward | "N typical daily moves" multiple and the 2-sd event line | vol annualised × √260 since dataaudit3 B4, de-annualised ÷ √252: multiple ~1.6% low | ÷ √260 for currencies (the registered rule is "sd of the 20 daily log returns") | explosive-assets.ts:97, explosive-direction-forward.server.ts:43 | divide by the same factor used to annualise (a). Alters a scored model input: noted for models6, no register entry re-scored |
| M3 | crypto KPI breadth, header, live | "since 00:00 UTC" / "over 24 hours" labels | the same label on coins measured both ways | Coinbase and other venues: rolling 24 h; Kraken: since 00:00 UTC | board-kpis.tsx:41, ticker-header.tsx:112, live-top.tsx:241 | label per basis (a); one base for all coins stays owner decision E1 |
| M4 | today, buy | Polymarket No-side price "vs middle" | check false alarm | — | accuracy-check.ts bet-mid ignored side | check fixed (a) |
| M5 | challenge | holding gain, gap to the test | ±Infinity% / NaN% when paid or bench is 0 or missing | "–" | challenge.tsx:186, :242 unguarded | guard (a) |
| M6 | markets header | change colour | a change that rounds to 0.00% coloured as a rise | neutral | ticker-header.tsx colour from raw change | tone from the rounded figure (a) |
| M7 | bets | Polymarket day change | Gamma's oneDayPriceChange (its own last price basis) beside our mid-based price; Kalshi is mid − mid | same basis as the price shown | bets.ts:372 | label "Polymarket's own day change" or mid − stored mid (b, needs the stored previous mid) |
| M8 | holdings | "S&P same days" | close-to-close from the first close on/after the buy date vs a live gain | same window | desk-figures.ts:237 | label the window (b) |
| M9 | live › sectors | "today" pre-market / holiday | previous session's change, no date | with its session date | live-now.ts:247 | show the session date (b) |
| M10 | commodities vs futures | 1-day change of one contract | daily-bar basis vs settlement basis can differ after the close | one basis | tab-extras.ts:73 vs futures-prior.ts | (b) after the Actions dump shows a real case |
| M11 | holdings-together, windows, squeeze, macro meetings | "today" | UTC date between ~19:00 and 24:00 New York | New York date | UTC `toISOString().slice(0,10)` | (b) |
| M12 | congress | since-trade return across a split; amended filings | (E2, dataaudit3) | — | px_trade unadjusted | (c) |

## What this round adds to the check (stage a, then b)

1. Every answer kept (deduplicated, gzipped) as the run's artifact, so a mismatch can be read from the deployed
   server's own answer without asking any host from this Mac.
2. Re-derivations: board day change against the series' own last two bars (same market, same page); header YTD and
   ranges from the bars; spreads/fees/mids with the side; yields in bp; dividends yield = ttm/close; options premium.
3. The drawn page: every page's text scanned for NaN, undefined, Infinity, "null%", a chance above 100%, a negative
   volume, a date in the future, an empty figure where a number is labelled (counted as `dom` findings).
4. Independent truth on the deployed server (`/api/jobs?accuracy=truth`, cron secret): Yahoo's previous close against
   Marketstack's stored EOD close for the same session; Coinbase against Kraken for the same coin and minute; stored
   Kalshi/Polymarket rows against one read of the exchanges' public API by the server.
5. Standing: a red run opens (or comments on) one GitHub issue "Accuracy check: N figures wrong" and turns Data
   status red; the workflow itself stays green so no email is sent.

Tolerances (per figure type): price vs price at the same read ±0.5% (stocks), ±1% (coins across venues, read
seconds apart), one tick for bets (0.01); EOD close vs EOD close ±0.1% or one cent; change recomputed ±0.0005
(0.05 points); probabilities exactly in 0..1; spreads/fees ±0.0001; dates not after now + 10 minutes.
