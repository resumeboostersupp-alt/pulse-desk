# datacheck1 inventory: every table and chart on the site (read from src/components, 2026-12-22)

Counted from every `<table>`, `<svg>` chart, recharts element and each use of a shared table or chart component
(feed-panel `Table` 66 uses, `WindowedTable` 3, `ExtraTable` 2, `CatalystTable` 3, test-figures `Figures`/`RowsTable` 4;
chart-kit `ChartFigure`/`KitLine` 2, `DaySpark` 3, `ProbChart` 2, `SeasonChart` 2, accuracy-charts 3, `PriceChart` 1).
Routes draw none themselves. `ui/data-table.tsx` and `ui/chart-frame.tsx` are used nowhere.

**Totals: about 406 tables and 59 charts, about 465 in all** (±5: some branches are alternate renders of one table).
Rows with one data path are grouped (×N = that many tables or charts in the row).

Shorthand: **SA `page:<n>`** stored page answer (stored-answer.server.ts; priced ones served only inside their refresh
age); **FC `feed:<k>`** feed-cache kv copy, warmed by the collector each half hour; **FS `<prefix>:<sec>`** section store;
**DB** Postgres; **static** committed results files; **mem** one server's memory only.

| # | kind | component · name | data path | source | rhythm | as-of shown |
|---|---|---|---|---|---|---|
| 1 | table | action-board | loadPortfolio | Yahoo 2y daily, mem | per view | "as of" |
| 2 | table×2 | activity-index · Indeed, Dallas Fed WEI | FS activity-index:* | github raw, dallasfed.org | 12 h | SourceLine |
| 3 | table×2 | after-hours · lead, method | after-hours.server, DB screen_days + kv | Yahoo spark (collector) | collector | read / min ago |
| 4 | table×4 | analyst-insider · detail, EPS, insider trades, board | analyst-insider.server kv | Nasdaq (gated since 12-08) / SEC | collector | ago / stored |
| 5 | table | archive-tests | static archive-*-results | static | static | date in text |
| 6 | table | asset-context · On the exchanges now | asset-context kv | exchanges via kv | kv | asOf |
| 7 | chart×2 | attention-card · Wikipedia, news count sparks | kv attention:*, DB news_items | Wikipedia + own news | 6 h / 7 d | readAt |
| 8 | table | bb-squeeze · screener | DB marketstack_eod, screen_days, short_interest_reports | stored | mem 5 min | read / ago |
| 9 | table×3 | bet-accuracy · venues, wrong record | static accuracy-results | static | static | date in text |
| 10 | chart×2 | bet-board · depth, week ProbChart | loadMarketExtras / loadMarketBook | Kalshi / Polymarket on open | mem 5 / 2 min | readAt / asOf |
| 11 | chart | bet-detail · history | loadBetDetail | exchanges on open | mem | storedAt / asOf |
| 12 | table×2 | bet-detail · stored marks, every outcome | loadBetDetail + DB bet_marks | live + stored | on open | storedAt |
| 13 | table + chart | bet-forecast-tests · bands, calibration | static calibration-results | static | static | date in text |
| 14 | table×4 | bet-gaps · gap log | DB gap_checks, bet_marks | stored | collector | as of |
| 15 | table | bet-media-sections · sentiment | DB bet_media | stored | collector | ago |
| 16 | table | bet-picks | SA bet picks, DB bets | stored quotes | 10-15 min | asOf |
| 17 | table×2 + chart | bet-value · card, subject record; path | kv value-board:*, DB bet_marks/bet_snaps | stored | 5 min mem, 6 h kv | stored quote time |
| 18 | table | bet-wrong · past | kv wrong-past:*, DB bet_marks/bet_results | stored | 30 min | ReadAt |
| 19 | table×2 | bets-status · health, marks | DB bet_marks, bet_refs, bet_verdicts | stored | per view | ago |
| 20 | table×3 | bets-strategy · quality, H10, tested | DB arb_checks, bet_ticks, bet_trades | stored | per view | asOf |
| 21 | table×3 | bets · "Is the market wrong?" | loadQuestions, SA bet record, loadLiveQuotes | DB bets + live quotes | 60 s | ReadAt per row |
| 22 | table×2 | board · scoreboard, passed signals | kv breakout:*, cheap:* | stored | collector | as of |
| 23 | table | breakout · watchlist | kv breakout-forward-* | stored | 7 d | read |
| 24 | table×4 + chart | buying-windows | kv board-today, rule-sweep-buy:* | stored | collector | read / as of |
| 25 | table×2 | call-scorecard · calibration, records | chance/range-record, kv shortages:grade | stored | collector | ReadAt |
| 26 | table×3 | models5-scorecard ×2, leaderboard | call-scorecard.server | stored | collector | none shown |
| 27 | table | catalyst-study | DB catalyst_filings, news_items | stored | per view | none shown |
| 28 | table×2 | catalysts-tab · calendar, past explosions | DB sec_filings, insider_trades, closes_daily | SEC (collector) | collector | readAt |
| 29 | table×5 + chart | challenge | DB screen_days + Yahoo mem | stored + Yahoo | per view | asOf |
| 30 | table×3 | CatalystTable (price-chart, bet-detail, swing) | DB news_items, listing_events; kv halts | collector | collector | asOf |
| 31 | table | cheap-context | cheap-context.server | stored | 7 d | read |
| 32 | table | cheap-growth · quarters | kv cheap-growth-figs:* | SEC via kv | collector | readAt |
| 33 | table×2 | cheap-stocks · flags, arms | cheap-forward.server | stored | 20 min | asOf |
| 34 | table | client-errors-line | DB client_errors | own | per view | min ago |
| 35 | chart×2 + table | coin-desk · CVD, depth; depth table | FC coin-tape:*, coin-history:* | OKX / Deribit / CoinGecko | 1 min / 30 min | readAt |
| 36 | table | coin-drivers | FC coin-drivers-*, coin-network:* | alternative.me, Yahoo | 1-12 h | readAt |
| 37 | table×2 + chart | commodities-round2 | FC commod-* + world prices | EIA, CFTC | 6-20 h | readAt |
| 38 | table×5 | commodities · details | FC commod-*, DB marketstack_asof | EIA / CFTC | 6-20 h | ReadAt |
| 39 | chart | commodities · SeasonChart | as row 38 | | | parent readAt |
| 40 | table | commodity-companies | shortages.server FC | EIA | mem 2 min | read |
| 41 | table | company-fundamentals | kv sec-fundamentals:*, DB dividend_profiles | SEC via kv | collector | readAt |
| 42 | table×5 + chart | congress-trades | SA congress-*; chart loadSeries | House clerk; Yahoo on view | 30 min | as of day |
| 43 | table | crypto-board · stock tokens | exchange-board.ts | Coinbase + Binance on view | mem 2 min | ReadAt |
| 44 | table×2 + chart | crypto-dev | FC crypto-dev, kv repo:* | GitHub (Actions job) | job | read |
| 45 | table×2 | crypto-mood · fear & greed, flows | FC crypto-mood-* | alternative.me, bitbo | 1 h | SourceLine |
| 46 | table×2 | data-status · store freshness | DB feed_latency, price_checks | own | per view | ago |
| 47 | table | data-use | sources4 | own | per view | ago |
| 48-51 | table×17 | desk · trend/crowd/entry tests, stats, props tests, plays page, portfolio page | static results + SA page:plays + loadPortfolio | static + stored + Yahoo mem | static / 10 min | asOf on plays and portfolio; none on the static tests |
| 52 | table | desk · weather stations | SA page:weather (priced) | Open-Meteo + Kalshi | 10 min (1 min partial) | readAt |
| 53 | table×3 | weather-pick-tables | static | static | static | none shown |
| 54 | table | desk · politics both venues | SA page:politics (priced) | Kalshi / Polymarket | 10-15 min | readAt |
| 55-56 | table×8 | desk · record tables, crowd detail, price marks, collector runs | DB price_points, bet_marks, collector_runs | stored | collector | checkedAt |
| 57 | table×2 | desk · NFL top pick | SA page:nfl (priced) | nflverse + exchanges | 5 min | readAt |
| 58 | table×2 | desk · macro states | static | static | static | none shown |
| 59 | table | desk · Screener | ledger screenBoard, DB screen_days | stored + board quotes | 60 s | asOf |
| 60 | chart | desk · PriceChart | loadSeries / useIntraday | Yahoo on view; Marketstack fallback | 60 s | read time, live badge |
| 61 | chart×3 | DaySpark (Today, explosive card, kpi row) | loadDaySparks | Yahoo spark on view | mem 60 s | hover title only |
| 62 | chart | ladder-curve (Economy) | SA page:economy (priced) | Kalshi | 15 min | parent ReadAt |
| 63 | table | dfs-salaries | DB dfs_snapshots, FC sports-nhl | NHL API | 2 h | ReadAt |
| 64 | table×3 | dividends-tab | DB dividend_profiles, marketstack_queue | Marketstack (collector) | collector | readAt |
| 65 | table | drivers-panel | kv drivers-view:*, DB closes_daily | stored | collector | asOf |
| 66 | table×2 | earnings-outlook | kv earnings-outlook:* | Nasdaq on stock open (gated) | a day | readAt |
| 67 | table×3 | econ-calendar | FC econ-calendar, fed-path | BEA, Census, NY Fed | 12 h / 30 min | ReadAt |
| 68 | table×3 | entry-earnings / open-close / spread | static | static | static | none shown |
| 69 | table×10 | exploder-study, exploder-exits | static | static | static | none shown |
| 70 | table×3 | exploder-forward | kv exploder-forward-readings:* | stored | collector | none shown |
| 71 | table×3 | explosive-assets · main, futures & FX | tab-extras + exchange board | Yahoo/CFTC/Treasury mem + Coinbase/Binance | 5 min-1 d mem | readAt |
| 72 | table×2 | explosive-board · stocks, tally | kv explosive-news:* | stored | collector | asOf |
| 73 | table | explosive-research | kv explosive-day:* + static | stored | collector | checked |
| 74 | table×4 | explosive-v2 | kv explosive-v2-readings:* | stored | collector | asOf |
| 75 | table×4 | explosive-v3 | static | static | static | none shown |
| 76 | chart×3 + table×4 | fed-money | FC fed-board-h41-h8, nyfed-* , french-factors | Fed Board, NY Fed, French library | per feed | ReadAt |
| 77 | table×12 | free-sweep | FC sweep-* | BLS, NY Fed, Treasury, USDM, CFTC, Kraken, OKX | per feed | ReadAt |
| 78 | table×14 | free-sweep-2 | FC sweep2-*, catalysts5-trials | UMich, Treasury, NOAA, CFTC, Deribit, Llama | 5 min-12 h | ReadAt |
| 79 | table×4 + chart×3 | global-macro | FC oecd-macro, jodi-oil, imf-portwatch | OECD, JODI, IMF | 12 h / 1 d | ReadAt |
| 80 | table×2 | halts | halts.server kv | Nasdaq Trader (collector) | collector | checked |
| 81 | table | hazards · earthquakes | FS hazards:* | USGS | 15-360 min | SourceLine |
| 82 | table×2 | holdings-extra | kv earnings-outlook:*, DB dividend_profiles | stored | kv | ReadAt |
| 83 | table | holdings-glance | loadLines + stock extras | Yahoo mem 12 h + stored | 12 h | asOf |
| 84 | table | implied-move | kv implied-move:* | stored options | 10 min / 1 h | readAt |
| 85 | table×2 | insider-filings · Form 4 | kv sec-form4:* | SEC | collector | read time |
| 86 | table×3 + chart | live-now · lead, internals, strip; SPY/QQQ intraday | live-now kv; useIntraday | kv + Yahoo intraday on view | 5 min | readAt |
| 87 | chart | live-top · spark tiles | DB bet_ticks, kv spikes + useDaySparks | Yahoo spark on view | 60 s | asOf on tile |
| 88 | table×7 | macro-extra · auctions, yields, nowcast, claims, mortgage, TSA, oil | kv macro-extra:* (collector since tabs30) | FRED, Treasury, DOL, EIA | 30 min-6 h | ReadAt + why late |
| 89 | table×4 + chart×2 | macro-markets · futures, carry, CFTC; curve, season | FC macro-tsy-curve, macro-cftc-tff, macro-rate-* | Treasury, CFTC, central banks | 2-12 h | ReadAt |
| 90 | table×2 | ExtraTable (futures-extra, fx-extra) | tab-extras.server | Yahoo / CFTC / Treasury mem | mem | ReadAt |
| 91 | table×2 | market-wide · OFR, BIS | FS | OFR, BIS | 12-24 h | SourceLine |
| 92 | table×2 | marketstack-views | DB marketstack_* | stored | collector | read |
| 93 | table | model-health | call-scorecard + data-status | stored | per view | none shown |
| 94 | table×3 + chart×2 | model-page | model.functions + static | static + DB | per view | as of; charts none |
| 95 | table×2 | test-figures (model page) | test-figures.server | static / stored | per view | none shown |
| 96 | table×6 | model-portfolio | model-portfolio.server + static | stored | per view | asOf |
| 97 | table | model-scorecard | static ledger | static | static | none shown |
| 98 | table×2 | model-sources | FC sec-history, model-owid, model-worldbank | SEC, OWID, World Bank | per feed | column only |
| 99 | chart×5 | model-vs-market | static | static | static | none shown |
| 100 | table×18 + chart×2 | ms-explorer | DB marketstack_*, kv ms-bar:* | stored Marketstack | mem 30 min | read / asOf |
| 101 | table | my-day · watchlist | DB person_watch, closes_daily | stored | per view | checked |
| 102 | table | my-desk · watchlists | DB screen_days | stored | per view | asOf |
| 103 | table | nass-quickstats | FS | USDA NASS | 24-72 h | SourceLine |
| 104 | table | news-stream | FC news-*, DB news_items | news (collector) | 2 min | ReadAt |
| 105 | table×6 | nfl-desk · record, role news | nfl-data.server kv | nflverse | 6 h / 3 h | ReadAt |
| 106 | table×4 + chart | nfl-game, standings, team ×2; team trend | nfl-desk view + static | nflverse kv | 6 h | ReadAt; team none |
| 107 | table×2 | nfl-injury | FC nfl-injury | github | 20 h | ReadAt |
| 108 | table | nfl-props-context | nflverse kv | nflverse | 12 h | ReadAt |
| 109 | table×2 | nflverse-usage | kv | nflverse | 12 h | readAt |
| 110 | table×3 | options-activity | kv options-day | OCC / Cboe (collector) | 1 h | as of |
| 111 | table | options-big | options-big.server kv | Alpaca (collector) | 2 h open | read |
| 112 | table×2 + chart | options-chain · ATM IV, unusual; IV term | kv options-live:*, options-oi:* | Alpaca on view when stale | 15 s open / 5 min shut | ReadAt |
| 113 | table + chart×5 | options-explorer | kv options-explorer:*, options-card:* | stored | 1 h | read |
| 114 | table×4 + chart | options-flow | kv options-flow*, FC deribit-* | Nasdaq / Deribit | 15-30 min | readAt |
| 115 | table | options-lean | stored OCC day | stored | per view | day only |
| 116 | table×2 + chart | options-unusual | kv + FC | stored | 75 min | ReadAt |
| 117 | table×2 | outside-ledger | DB outside_marks | stored | per view | source time |
| 118 | table×3 | picks-history | static | static | static | none shown |
| 119 | table×2 + chart×3 | picks-models | static | static | static | none shown |
| 120 | table×6 | picks · balances, record, month, main, rule sweep | loadPicksBoard + static | stored + static | per view | asOf |
| 121 | table×2 | rule-sweep | rule-forward.server | stored | monthly | as of month-end |
| 122 | table×3 | pm-edge | DB outside_observations ⋈ bet_results | stored | 10 min | readAt |
| 123 | table + chart×2 | politics-groups | FC votehub-polls, politics-history, DB poll_daily | VoteHub, Polymarket | 3-6 h | ReadAt |
| 124 | chart | polymarket-history · ProbChart | FC polymarket-history | Polymarket | 30 min | ago |
| 125 | table | proof-tabs · next releases | register + loadPortfolio | static + Yahoo mem | per view | as of |
| 126 | table×6 | props-book · pairs, figures | props-book-line / props-gate.server | Bovada (collector) | 10 min | none shown |
| 127 | table×2 + chart×2 | props-week | props-context.server | nflverse + book | 12 h | ReadAt |
| 128 | table×3 | rates-extra | FS rates-extra:* | NY Fed, Fiscal Data, TreasuryDirect | 1-12 h | SourceLine |
| 129 | table | rating-report-card | static learn results | static | static | asOf text |
| 130 | table×2 | revenue-lag | revenue-lag.server kv | SEC + Yahoo | kv | readAt |
| 131 | table×2 | screen-history | DB screen_days | stored | per view | day counts only |
| 132 | table | screener-best | screener-every.server | stored | per view | asOf |
| 133 | table | screener-table | parent + stock extras | stored | per view | as of |
| 134 | table | senate-trades | DB senate_trades | eFD (owner hold since 12-15) | collector | none shown |
| 135 | table | sentiment-board | DB news_items, screen_days, FC | stored | 10 min | none shown |
| 136 | table×2 + chart | sentiment-gauges | FC sentiment-* | VIX, CFTC, Deribit, Llama, NY Fed | 90 min-1 d | ReadAt |
| 137 | table | sentiment · today | kv sentiment-news:* | stored | per view | ReadAt |
| 138 | table×3 | short-interest | DB short_interest_reports | FINRA (collector) | collector | ReadAt |
| 139 | table | slo-panel | DB slo_samples | own | per view | none shown |
| 140 | table×2 | spikes, spike follow | DB screen_days | stored | per view | asOf; follow none |
| 141 | table×2 | sports-slate · NHL | FC sports-nhl | NHL API | 30 min | ReadAt |
| 142 | table×5 | squeeze-watch | FC squeeze-* | Nasdaq / FINRA | collector | asOf |
| 143 | table×2 | strategic | kv strategic:* | Yahoo + USAspending (collector) | a day | ReadAt |
| 144 | table×4 + chart | swing-tab | DB screen_days | stored | mem 5 min | as of |
| 145 | table×6 | swing2-panel | DB screen_days | stored | per view | asOf |
| 146 | table | tab-opens-line | DB tab_opens | own | per view | none shown |
| 147 | table | today-readings | loadLines (Yahoo mem) + spikes | Yahoo + stored | 12 h mem | asOf |
| 148 | table | top-picks · record | DB arb_sightings, outside_marks | stored | per view | ago |
| 149 | table×2 | under10-setup, under10-wide | DB closes_daily | stored | per view | read on day |
| 150 | table | undervalued-tab | value.functions, range52 | stored | per view | asOf |
| 151 | table×4 | weather-forward-record | weather-forward.server | NWS stored log | collector | settled-days span only |
| 152 | table×2 | weather-live-sources | FS weather-live:* | NWS CLI/CF6, METAR, NCEI | 10-360 min (page 2 s) | SourceLine |
| 153 | table | weather-normals | kv | NBM, NCEI normals | 1 h / 90 d | read |
| 154 | table | weather-today · ladders | as row 152 | | | ReadAt |
| 155 | table×6 | works | static + loadPortfolio | static + Yahoo mem | per view | as of (first only) |
| 156 | table | passed-table | static | static | static | none shown |
| 157 | table×5 | keyed-sources | FC census-currentdata, nass-crops, cfbd, finra-otc-weekly | keyed APIs | per feed | ReadAt |
| 158 | table×2 | bitcoin-network | FC tftc-etf-flows, mempool-network | tftc, mempool | per feed | ReadAt |
| 159 | table×6 | crypto-derivatives | FC deribit-vol, hyperliquid-funding, okx/kraken/bybit/bitfinex | exchanges | 10-60 min | ReadAt |
| 160 | table×2 | health-signals | FC openfda, cdc-nwss | FDA, CDC | per feed | ReadAt |
| 161 | table×2 | sweep3 · FDIC | FC sweep3-fdic | FDIC | per feed | ReadAt |
| 162 | table×2 | ai-attention | FC hf-trending, epoch-models | Hugging Face, Epoch | per feed | ReadAt |
| 163 | table×8 | sources3-panels | FC atlanta-mpt, bitfinex-oi-days, cdc-nhsn-resp, … | Atlanta Fed, CDC, crates.io, CoinGecko | per feed | ReadAt |
| 164 | chart | patterns-extra · spark | daily-tabs thumbs + static | stored closes | per view | none shown |
| 165 | chart×3 | accuracy-charts | static | static | static | none shown |

Not traced past the first constant: analyst-insider, after-hours, halts, revenue-lag and dividends ("collector").
