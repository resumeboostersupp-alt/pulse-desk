# Feeds round 4: data quality audit (2026-12-08)

Owner, 2026-12-08: "continue upgrading our data feeds for the best and most crisp data" and, that night, "can we try
to add more crypto tokens. And stocks". "Crisp" here means correct, precise, timestamped, fresh, consistent and
cross-checked. This file is the measurement taken before any code changed, then what was changed and what was not.

## How it was measured

- The live site's own endpoints, read once each at 2026-12-08 23:34 UTC: `/api/health?detail=1` (answered 503: one
  check failing, see row 1), `/api/sources`, `/api/sources?detail=1`, `/api/feeds`.
- Outside sources the code already reads, one plain request a host: Coinbase Exchange `/products/stats`, Kraken
  `/0/public/Ticker`, CoinPaprika `/v1/tickers`, and the two Nasdaq Trader symbol files (www.nasdaqtrader.com, the
  trading-halts reader's host; not api.nasdaq.com, not refused).
- New hosts, one plain request each to the documented public all-pairs endpoint, then one daily-candles request:
  Bitstamp, OKX (already read by the site), Crypto.com, KuCoin, Gate.io; and Gemini's price feed once. All answered
  200 with JSON to a "PulseDesk/1.0" client. No key, account or terms page was used.
- Not contacted: every refused host (list in `src/lib/ingest/refused-hosts.ts`), sec.gov and Kalshi from this machine,
  Alpaca, Pyth, FRED and Alpha Vantage (keys live on the server only). Their figures below come from the site's own
  health report.

## The state of the feeds at the time

| Figure | Value |
|---|---|
| Kept feeds | 240: 121 warmed by the collector, 88 read when a page asks, 31 named by no reader rule |
| Warmed feeds on time | 121 of 121; none past its own cadence (oldest at 0.89 of it) |
| Share of the last day within cadence | 118 of 121 at 99% or better; 3 Polymarket feeds at 80% (1 late check of 5; too few checks to judge the day) |
| On-view feeds | 88; none failing; 20 last read over 24 hours ago (median 23 hours), none over 7 days |
| Outside requests, 24 hours | 21,026 to 152 hosts; 7 refused, 43 failed (25 of the failures: data-api.ecb.europa.eu) |
| Sources probed | 201: 156 answering, 38 not probed, 3 in trouble, 2 waiting for a key, 2 with a paused reader |
| Yahoo share of requests | 11,678 of 21,026 (56%): one host carries most prices |

## Findings (feed, issue, size, fix)

Fixed in this round unless the last column says otherwise.

| # | Feed | Issue | Size | Fix |
|---|---|---|---|---|
| 1 | api.nasdaq.com (company figures, earnings calendar, analyst and insider, option chains, catalysts) | Refused the server (403) on 2026-12-08, yet still contacted: the connection check probed it every half hour with a browser-like client ("the connection check still finds Nasdaq answering"), and each reader's hold lifted itself after 7 days "for one more try". Its failing step keeps `/api/health` at 503. | 5 readers, 1 probe, 4 pause records | The host is on the refused list and behind a gate in the one place every server request passes (`net-meter.ts`): no reader, probe or retry reaches it. Holds on a gated host are never lifted and show as "paused by us", amber, not an alarm. |
| 2 | Refused hosts in general | The refused list lived in briefs and one file no request path consulted. In the last day the server still made requests to en.wikipedia.org (121), mesonet.agron.iastate.edu (147), marketdata.theocc.com (5), cdn.cboe.com (1), www.cboe.com (1). | 5 hosts, about 275 requests a day | Wikipedia and 18 other listed hosts that no reader should reach are gated. mesonet, cboe and theocc still have live readers and an open owner decision (backend plan D7): listed, NOT gated, see owner decisions. |
| 3 | Company figures (Under $10 notes, Explosive, Screener growth columns) | Stopped with Nasdaq. Already stale before: "4 of 4 companies show a quarter older than their last earnings report" (AIV, CURR, ODC, TOL). | Every stock's business-health cell | SEC filings (data.sec.gov companyfacts, through the one existing reader, on the server only: D1) feed the same stored shape; pages show whichever read holds the newest quarter, labelled "SEC filings". 25 companies a run. |
| 4 | Earnings calendar | Stopped with Nasdaq: no dates on catalyst chips, the 30-day coverage count frozen. | About 17 requests a day gone | Alpha Vantage's whole-market calendar (owner's key, 1 request per 20 hours, three months ahead). |
| 5 | Dividends, splits calendar, IPO dates, analyst forecasts and targets, insider trades (warmed), option chains | Stopped with Nasdaq. | 5 data sets | NOT replaced: see "Still not crisp". Insider filings are still read per company on view from SEC Form 4. |
| 6 | Stored closes (`screen_days`) | Not split-adjusted after the day they are stored. Health: "RYDE: the history is NOT split-adjusted across the 1:150 split: the close went from 0.28 to 38.94". Math audit 3: SITM listed as an extreme fall on its 3-for-1 split. Any reader walking stored closes across a split is wrong by the split's size. | 1 of 12 passed splits on 2026-12-07; every forward record graded from stored closes is exposed | Split found from the stored jump plus the source's own split event; recorded in `price_adjustments`; view `screen_days_adj` gives `close_adj`. Stored rows are never rewritten. Moving each graded record to the view is an owner decision (it changes outcomes). |
| 7 | Stock last price | Three sources (Alpaca IEX, Yahoo, Pyth) with no rule between them and no label saying which is shown. IEX is one exchange of sixteen. | Every stock page | One rule (`price-consensus.ts`): freshest among agreeing prints, fixed order on a tie, an outlier contradicted by two others is left out, never an average; "IEX only" said when it is. Shown under the price with the prints in the hover text. |
| 8 | Coin last price | Same: exchange, Kraken and Pyth unreconciled. Measured gap, Coinbase against Kraken on 61 coins with $250,000 a day on both: median 0.053%, 95th percentile 0.61%, 5 over 0.5%, 2 over 1% (largest ZETA 2.05%). | 61 coins measured | Same rule, 1% band; disagreements kept in `price_checks`. |
| 9 | Coinbase day summary and Kraken ticker rows on the board | Neither answer carries a trade time, so the board stamps the row with the minute it was READ. A stale answer looks fresh. | Every Coinbase-only and Kraken coin row (93 of 111) | NOT changed for existing rows (the stream's own trade time takes over once a tick arrives). The new exchanges' rows use the time the all-pairs answer was read and show nothing once it is 10 minutes old. |
| 10 | Kraken coins' "change" | Since 00:00 UTC (Kraken's day open); Coinbase rows are over 24 hours; stocks are since the previous close. Three bases in one column. | 16 rows | NOT changed here (FX "one basis" is already an open owner decision from math2). New exchange rows use the 24-hour basis, as Coinbase rows do. |
| 11 | Coin universe | 111 coins, Coinbase and Kraken only. | n/a | 71 further coins from OKX, KuCoin, Gate.io and Bitstamp; rules below. |
| 12 | data-api.binance.vision (the "Binance" column of the exchange board) | binance.com is on the refused list; this is Binance's own public market-data host, a different domain, read 23 times a day without a refusal. Whether it counts as the refused source by another route is not for a builder to decide. | 1 reader | NOT changed; owner decision. |
| 13 | US listing master | 13,270 listings stored (2026-12-06 copy), rebuilt daily, but with no history: a delisting or a ticker change simply vanished, and no when-issued or exchange-status flag was kept. Test issues were dropped without a count. | 13,274 today | Daily diff into `listing_events` (listed, delisted, renamed, moved, ticker change with both symbols linked); flags kept beside the list. No extra request. |
| 14 | Macro releases | A revised figure overwrote the first print; no record of what was known when. | Every revised series | ALFRED vintages for 14 headline series into the point-in-time store (migration 0068), revision 0 = first print. |
| 15 | Live streams | Tick-to-screen delay not measured; a slow or stalled source was invisible until it went "down". | 4 sources | Measured in the browser per source (trade time against arrival), shown in the header chip's hover text and, summed over browsers, on the Sources page. |
| 16 | Feed health words | A feed was "ok / late / paused / failing / empty / unknown", with no reason in plain words and no next-try time; "paused" did not tell a source's refusal from a host the site has chosen not to ask. | 240 feeds | Each feed now also carries live / late / refused / paused-by-us, a reason and the next try (`/api/feeds`, Sources page). |
| 17 | Treasury 10-year against FRED DGS10; BTC Coinbase against Kraken perpetual; open interest Deribit against Bitfinex | Already cross-checked by the feed monitors; nothing to look at on 2026-12-08. | 3 checks | None needed. |
| 18 | Daily closes, Alpaca IEX against Yahoo (SPY, QQQ, AAPL, MSFT, NVDA) and Coinbase against Yahoo (BTC, ETH, SOL) | Already cross-checked daily; all 8 within 0.5% (largest 0.16%, SOL; largest stock 0.076%, NVDA). | 8 figures | None needed. The new price check extends this from 8 fixed names once a day to any stock or coin page that is open. |
| 19 | EIA spot prices against futures | No cross-check exists. | 1 pair | NOT built. |
| 20 | 31 kept copies named by no reader rule (`feed:coin-dev:*`, `feed:commod-shock-news`, ...) | Not judged against any cadence: a reader was added without a rule in `feed-classes.ts`. | 31 keys | NOT changed (each needs its owner's cadence). |
| 21 | data-api.ecb.europa.eu | 25 of 31 requests failed in the day. | 81% failing | NOT changed: reported for the next feeds round. |
| 22 | Yahoo | 56% of all outside requests go to one unlicensed host. | 11,678 a day | Not a fault today (0 refusals), but the largest single dependency; the shared quotes job is still an unanswered owner decision. |

## Cross-source disagreement rates

Measured on 2026-12-08, before any change. "Disagree" = further apart than the band the new rule uses (0.5% stocks
at $5 or more, 2% under $5, 1% coins).

| Pair | Markets | Median gap | 95th pct | Outside the band |
|---|---|---|---|---|
| Alpaca IEX vs Yahoo, daily close | 5 stocks | 0.014% | 0.076% (max) | 0 of 5 |
| Coinbase vs Yahoo, daily close | 3 coins | 0.040% | 0.16% (max) | 0 of 3 |
| Coinbase vs Kraken, last trade | 61 coins | 0.053% | 0.61% | 2 of 61 (3.3%) |
| Bitstamp vs CoinPaprika | 15 coins | 0.086% | 0.19% | 0 |
| Crypto.com vs CoinPaprika | 8 coins | 0.059% | 0.18% | 0 |
| OKX vs CoinPaprika | 65 coins | 0.077% | 0.22% | 0 (2 over 0.5%) |
| KuCoin vs CoinPaprika | 65 coins | 0.110% | 0.61% | 0 (7 over 0.5%) |
| Gate.io vs CoinPaprika | 63 coins | 0.099% | 0.58% | 0 (6 over 0.5%) |
| BTC across the five venues | 1 | dollar venues within 0.07% of each other; USDT markets about 0.08% above the dollar ones | | 0 |

After: the sources themselves are unchanged, so these raw rates do not move. What changes is what a visitor is shown:
a print outside the band is now flagged, and left out when two other sources contradict it, instead of being shown
unmarked; every such case is kept in `price_checks`. The rate "after" can only be read from that table once the round
is deployed (Sources page, "Not live now, and why"); it is not claimed here.

## Universe and coins, before and after

| | Before | After |
|---|---|---|
| US listings in the master list | 13,270 (2026-12-06 copy; no history, no flags) | 13,274 on 2026-12-08, with daily changes kept and flags: 359 deficient, 38 delinquent, 2 when-issued; 38 test issues left out |
| By kind (2026-12-08) | | 5,240 stocks, 330 ADRs, 6,152 funds, 488 preferred, 408 warrants, 290 units, 118 rights, 248 notes |
| Change, 2026-12-06 to 12-08 | not recorded | 11 listed, 7 delisted, 2 ticker changes (JBDI to ZYMX, TGL to TSGB) |
| Stocks-tab rows | 1,056 (Pyth Pro's list) | unchanged here: the table, search and market pages for all 13,274 are the queued universe2 UI half |
| Nightly scan | 2,488 at $1B or more, plus the wider scan over every other listed stock and ADR, 400 a run | unchanged |
| Coins | 111 (62 on the board, 33 more Coinbase, 16 Kraken) | 182: + OKX 29, KuCoin 26, Gate.io 15, Bitstamp 1 (Crypto.com 0) |

Coin rules (`src/lib/venue-coins.ts`): not already on the site; a USD or USDT pair with $500,000 or more traded in 24
hours on that exchange; the ticker matched to one CoinPaprika listing within 3% of the exchange's price (the
canonical id; 61 tickers failed this and were left out); no dollar pegs, currencies, gold tokens, wrapped or staked
copies, leveraged tokens or tokenised stocks; one exchange a coin; the exchange named on the row; polled, never
streamed. Of 3,808 USD or USDT pairs on the five venues, 2,656 were under the volume bar. Gemini's all-pairs feed has
no volume, so no floor can be applied from one request: not used. Binance and Bybit are refused: not read.

## Replacement routes for what api.nasdaq.com fed

| Was fed by Nasdaq | Now | From |
|---|---|---|
| Company figures: revenue growth, cash, runway (Under $10 notes on display, Explosive, Screener, daily tabs) | Replaced | SEC companyfacts (data.sec.gov), the existing server-side reader |
| EPS and sales growth for the Breakout watchlist's growth leg | Was never Nasdaq's: it already reads SEC quarters, 6 stocks a run. Its dashes are a pace matter; the new SEC step refreshes the same kept copies 25 a run, listed stocks first | SEC companyfacts |
| Earnings calendar | Replaced | Alpha Vantage EARNINGS_CALENDAR (owner's key) |
| Under $10 registered arms G, E, N (forward test 2026-12-02-cheap-growth-forward) | NOT changed: they read only their own stored Nasdaq figures and now wait | Owner decision 1 |
| Insider trades | Per company on view only (existing SEC Form 4 block); the warmed list is not replaced | Left |
| Analyst forecast changes and targets | Not replaced: no lawful free source without a new key (Finnhub has no key under ENV_ALIASES) | Owner decision 4 |
| Option chains, big and unusual calls | Not replaced. Alpaca's option snapshots (owner's key, already read for the options explorer) carry volume and quotes but not open interest | Left; owner decision 5 |
| Dividends, splits calendar, IPO dates | Not replaced (splits now come from the price history instead of a calendar) | Left |

## Still not crisp, and why

1. Options flow, analyst forecasts and the warmed insider list have no route (above).
2. Graded forward records still read unadjusted stored closes. The adjusted view exists; switching a record changes
   its outcomes, so each switch is the owner's call (swing forward grading first: math audit 3 decision 4).
3. Dividends are not applied to stored closes (a close is a price; a total-return series is not stored).
4. Coinbase day-summary and Kraken ticker rows still carry the read's minute as their time (row 9).
5. Three "change" bases share one column (row 10).
6. The Stocks tab still lists 1,056 names; the full-universe table, search and pages are the universe2 UI half.
7. Volume spikes are still found on the $1B+ list only; the wider scan reads closes, not volume. Adding volume to its
   read costs no extra request but changes a kept record's shape; not done here.
8. The price check runs when a stock or coin page is open; it is not a sweep of the whole board.
9. Server-side Pyth prints are not read for the check (the browser's stream supplies Pyth).
10. ALFRED covers 14 series from 2015 on; other macro series keep the fetched-time rule.
11. The tick-to-screen figures come from visitors' browsers, so they include each visitor's own network and clock.
12. An intraday chart can miss up to 60 seconds after a socket drops (the chart re-reads its bars every 60 seconds);
    there is no immediate backfill on reconnect.
13. Findings 19 to 22.

## Owner decisions

1. Under $10 registered arms: let them read SEC figures (a new register entry, since the capture changes), or leave
   them waiting until Nasdaq is cleared?
2. api.nasdaq.com: keep it gated for good, or clear it (delete its `gate` flag) after reading its terms yourself?
3. mesonet.agron.iastate.edu (147 requests a day), cdn.cboe.com and theocc.com: on the refused list but still read by
   existing readers. Gate them too (the weather desk and option readers lose those reads), or take them off the list?
4. Analyst forecasts: create a free Finnhub key (owner step) or leave the block dark?
5. Options flow: rebuild it on Alpaca's option snapshots without open interest (volume and quotes only), or wait?
6. data-api.binance.vision: is it the refused Binance by another route? If yes it joins the gate and the exchange
   board's Binance column goes.
7. The Wikipedia poll-table reader is now stopped by the gate (Wikimedia refused automated reads). Confirm, or name a
   replacement source for poll tables.
8. Coin volume bar: $500,000 gave 71 coins; $250,000 (the Coinbase and Kraken bar) would give 120; $1,000,000 gives 37.
9. KuCoin and Gate.io are not licensed to serve US customers. Only their public market-data endpoints are read and
   nothing is traded; say if you would rather not show coins from them (41 of the 71).
10. Alpha Vantage's free terms allow "personal, non-commercial use"; whether a public page is that is already an open
    question from the earnings-history reader. The calendar is the same question, now load-bearing.
11. Which graded records move to split-adjusted closes (decision 2 under "Still not crisp").
12. Tick-to-screen reports are written by visitors' browsers (bounded and validated, display only). Keep, or measure
    only in the page without storing?
