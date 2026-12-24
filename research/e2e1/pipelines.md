# e2e1: the site's data pipelines, ranked by how many shown numbers depend on them (2026-12-24)

Built from the per-tab freshness map (src/lib/tab-freshness.ts TAB_SOURCES), the lane map (src/lib/jobs/lanes.ts STEP_PLAN)
and the read paths behind each tab. "Tabs" counts the 50 pages of src/lib/nav.ts that draw the pipeline's figures; the
rank weighs tabs by the figures each draws (a price column of hundreds of rows outranks a single gauge). Page-view stores
("page:*", per-symbol tapes) are folded into the pipeline whose host they read. One line each:
source host -> pacer/lease -> store -> formulas -> routes / server functions -> tabs.

| # | Pipeline | Source host(s) | Store | Formulas | Routes / server functions | Tabs |
|---|---|---|---|---|---|---|
| 1 | Prices (stocks, ETFs, futures, FX, big coins) | query1.finance.yahoo.com (spark/chart), api.exchange.coinbase.com, Kraken | price_points (symbol = Yahoo symbol, or id@coinbase), board-quotes kv copy | day change from previous close (sparkMap, futuresPriors), 52-week (desk-figures rangeStats, tab-extras changesFrom), stream base (live-bridge, live-hub) | market.functions.ts quoteWide/scoredBoardQuotes, live-monitor.functions.ts, /api/quotes | today, equity, futures, crypto, fx, live, markets, holdings, desk, portfolio, challenge, cheap (12) |
| 2 | Kalshi list | api.elections.kalshi.com (/events, /markets, series fees) via betsconn pacer | bets (venue kalshi, seen_at), bets-cover kv | quoteOf mid/last, changeDay mid-vs-mid, dollarsDay, kalshiOrderFee and series rate, spreadAfterFees, crossGap | bets.server.ts refreshBets/betGaps, bets-board.server.ts, bet-detail.server.ts | buy, bets, kalshi, weather, politics, nfl, props, sports, today (9) |
| 3 | Polymarket list | gamma-api.polymarket.com, clob.polymarket.com | bets (venue polymarket) | outcomePrices[0], polymarketFeeRate, legFee at the 5% ceiling when unknown | same as 2 | buy, bets, polymarket, politics, sports (5) |
| 4 | Nightly stock scan | query1.finance.yahoo.com (v7 spark, 2y), nasdaqtrader symbol files | screen_days, closes_daily (adj_factor), screen-board / spikes / screen-all kv | sessionMetrics ret1/5/20, z, 63-session flags; history fields (ret63, ytd, off52, RSI, swing) | screen-all.server.ts, screener-every.server.ts, live-now.server.ts | screener, equity, markets, buy, spikes, live (6) |
| 5 | Every-stock listing / directory | www.nasdaqtrader.com, Yahoo spark 6mo (wide scan) | feed:listed-directory, wide-scan kv, day-quotes kv | measureOn, measurePack (metricsAt), relVol, range52Of | symbol-master.server.ts, screener-every.server.ts | screener, cheap, undervalued (3) |
| 6 | Under $10 / explosive lists | Yahoo, SEC, Nasdaq, Alpaca, FINRA | under10-wide-view, explosive4-view, explosive-board, squeeze-watch kv; estimates | squeeze score, explosive4 probability, breakout radar | /api/snapshot, data-status/run.server.ts | cheap, exploder, buy, today (4) |
| 7 | SEC figures and fundamentals | data.sec.gov, www.sec.gov | sec facts tables, cheap-growth kv | growth, accel, valuation scores (value/score.ts) | cheap-context, value view | undervalued, cheap, markets, dividends (4) |
| 8 | Buying windows / today's signals / board | the stores of 1, 4, 7 | buying-windows, signals1-today, board-today, alerts-today kv | registered signal rules | board.server, buying-windows | today, board, windows, works (4) |
| 9 | Options | cdn.cboe.com, marketdata.theocc.com, data.alpaca.markets | options-board, options-big-today kv | IV rank, put/call, big calls | options-big.server.ts | options, screener (2) |
| 10 | Macro and rates | home.treasury.gov, FRED via readers, markets.newyorkfed.org, federalreserve.gov | feed:macro-tsy-curve, macro-readings, rates-extra:* | curve spreads, bp changes (yield-change.ts) | feeds, econ server functions | macro, econ, futures, fx (4) |
| 11 | Fed H.10 and Treasury FX | www.federalreserve.gov, api.fiscaldata.treasury.gov | feed:sweep-h10, feed:sweep-treasury-fx | week change; noon cross-check against price_points | pipeline8/figures | fx (1) |
| 12 | Commodities | ir.eia.gov, USDA, CFTC, World Bank | feed:commod-prices, feed:commod-curve, feed:commod-cftc | curve, positioning | commodity reads | commodities, futures (2) |
| 13 | Crypto extras | Deribit, mempool, Coinbase, OKX, Llama | feed:deribit-vol, feed:mempool-network, coin flow/drivers | coin drivers, flow | crypto board | crypto, cryptodev (2) |
| 14 | News pipeline | press wires, regulators (news sources step) | feed:news-press, feed:news-regulator | story ticks, events | /api/feeds | events, markets (2) |
| 15 | Weather bets inputs | api.weather.gov, open-meteo, NCEI, METAR | weather-live:metar, feed:nws-alerts, page:weather | ensemble centre, spread | weather.functions.ts | weather (1) |
| 16 | Politics inputs | polling.votehub.com, Kalshi/Polymarket history | feed:votehub-polls, poll_daily, feed:politics-history | polling averages | politics server fns | politics (1) |
| 17 | NFL and sports | github.com (nflverse), the-odds-api, NHL API | nfl-desk-core kv, sports favourites | props, injuries, slates | nfl desk | nfl, props, sports (3) |
| 18 | Congress trades | disclosures-clerk.house.gov, raw.githubusercontent.com | congress tables | change since trade | congress-trades | congress, markets (2) |
| 19 | Catalysts | api.nasdaq.com, FDA, BEA, Census, fiscaldata | catalysts5-calendar kv | catalyst size | catalysts | catalysts, markets (2) |
| 20 | Dividends | query1.finance.yahoo.com | dividends-view kv | yield, total return | dividends | dividends (1) |
| 21 | Halts | www.nasdaqtrader.com (paused since 12-24 06:07Z) | halts-state kv | none | live | live (1) |
| 22 | Strategic materials | api.usaspending.gov, Yahoo | strategic:prices kv | price moves | strategic | strategic (1) |
| 23 | Records and grading | the stores above | estimates, gap_log, bet_marks, bet_late | registered graders | /api/collect, record server fns | record, report, works, model (4) |
| 24 | Daily check and health | the stores above | daily-health kv, feed-monitors kv | tab freshness, agreement monitors | /api/health | report (1) |

Round 1 traced pipelines 1, 2, 3 and 4 end to end, plus the parts of 5, 11 and 24 they feed (research/e2e1/audit.md).
Later rounds: 5-9 next (they carry the most remaining shown numbers), then re-trace 1-4 after the other tracks' changes.
