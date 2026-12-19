# fresh1: freshness audit, 2026-12-14

Owner (2026-12-14): "Continue auditing our data and formulas and make sure all data is being displayed accurately and
updating in real time". This file covers, for every tab and figure block: where the figure comes from, how often that
source changes, how often the site reads it, and how old the figure is on screen at a random moment. It also lists
what fresh1 changed.

## How the ages were measured

- The public `/api/health?detail=1` and `/api/feeds` were read at 2026-12-14 18:49 UTC (a Monday, 13:49 New York, US
  market open).
- The Bearer status routes were read at about 19:40 UTC: `/api/health/daily?stored=1` and `/api/jobs?universe=status`.
- A "random moment" age is worked out as follows:
  - Collector-written figure: half the collector cadence, plus the page's own read lag. Before fresh1 that lag was the
    whole time the page had been open. Now it is at most one 30-minute window.
  - Live figure: seconds.
- At the time of measurement:
  - The collector had run 25 minutes earlier.
  - 147 of 150 warmed feeds were ok. The exceptions: hazards:openfema was late (18.8 h old against a 6 h cadence, on
    the Weather tab's hazards card), and two feeds were paused.
  - The newest coin price was 12 minutes old and the newest stored stock close was from the 2026-12-11 session.
  - The Kalshi and Polymarket lists were each 24 minutes old.
  - The scan holds the 2026-12-11 session for 2,463 of 2,488 stocks.
  - The daily check was 4.2 h old (limit 36 h).
  - The every-stock universe had 87,238 listings, of which 24,714 had a stored close.

## Rules the site keeps (unchanged)

- The database is touched only in the first ten minutes of each half hour (tick-window.ts).
- Page re-reads of stored lists are therefore aligned to minute :11 of each half hour (visible-poll.ts
  `WINDOW_READ_MINUTE`). That is one read per tab per window, shared by every block on the tab, and none while the tab
  is hidden.
- The bet refresh stays twice an hour from the collector.
- Live prices come only from the sockets already wired (Yahoo, Coinbase, Kraken, Pyth) and the 15 s cached board
  (`/api/quotes` board, `s-maxage=15`).

## Per tab

Column key: "Change" is how often the source changes; "Read" is how often the site reads it; "Age" is the age at the
measurement; "Random-moment age" is how old the figure is on screen at a random moment, now.

| Tab | Block | Source | Change | Read (site) | Age 12-14 | Random-moment age now |
|---|---|---|---|---|---|---|
| Today, Live, Markets, Holdings, Equity | Price rows and cards | Sockets, else the 15 s board | Ticks | Live; 15 s poll while visible | Seconds | Seconds (market hours) |
| Today | Signals, buying windows, today's board | kv signals1-today, buying-windows, board-today | Once per close | Nightly run | 2026-12-11 session | 0 closes missed (stays fresh over the weekend) |
| Today, Model portfolio | Room to the fund's level | Stored ten-month level and the live price | Ticks | **fresh1:** live (roomToLevel) | Live | Seconds |
| My desk, Explosive | Price board | 15 s board | Ticks | **fresh1:** joined PRICE_TABS (15 s) | Was page-load | 15 s |
| Crypto | Board | Coinbase and Kraken sockets, 2 min board | Ticks | Live; 2 min board | 12 min (coins) | Seconds; board under 2 min |
| Crypto | Options volatility, Bitcoin network | feed:deribit-vol, feed:mempool-network | 30 min | Warmed 30 min | 10 / 23 min | About 15 min; the card re-reads after each run (usePolledFeed) |
| Futures | Curves | feed:macro-fin-curve | 2 h | Warmed 2 h | 78 min | About 60 min |
| FX | H.10 rates | feed:sweep-h10 | Daily | Warmed 12 h | 45 min | Under 12 h |
| Commodities | Prices, curves, CFTC | commod-prices / commod-curve / commod-cftc | 30 min / 2 h / weekly | Warmed 0.5 / 2 / 12 h | 12 / 78 / 587 min | 15 min / 1 h / 6 h |
| Strategic | Material prices | kv strategic:prices | Daily | Daily | Under 1 day | Under 1 day |
| Screener, Under $10, Explosive, Catalysts, Spikes, Swing, Setups, Options, Dividends | Stored lists | kv (TAB_SOURCES) | Once per close | Nightly | 2026-12-11 session | 0 closes missed |
| Dividends | Price and yields | Stored close, then **fresh1:** the live price (liveYields) | Ticks | Live while on screen | Live | Seconds; stored close when a split away |
| Options | Crypto options | feed:deribit-options-summary | 30 min | Warmed 30 min | 18 min | About 15 min |
| Events | AI attention | feed:hf-trending | 1 h | Warmed 1 h | 49 min | About 30 min |
| Macro | Treasury curve, secured rates | feed:macro-tsy-curve, rates-extra:nyfed-secured | Daily | Warmed 6 h / 2 h | 178 / 15 min | About 3 h / 1 h |
| Economy | Release calendar | feed:econ-calendar | A few times a day | Warmed 12 h | 677 min | About 6 h |
| Economy | Fed path | feed:fed-path (Kalshi via the collector) | Continuous | **fresh1:** warmed 30 min (was 2 h) | 15 min | About 15 min (was about 60) |
| Bets, Kalshi, Polymarket, Weather, Politics, NFL, Props, Sports | Market lists and prices | Collector, twice an hour | Continuous | Collector 30 min. **fresh1:** pages re-read at :11 | 24 min | About 15 min, plus at most one window (was up to the time the page had been open) |
| Bets | Cost after fees, best value | Server's spreadsheet on the stored quote | 30 min | **fresh1:** re-read after each collector run (useCollectorTick) | 24 min | About 15 min |
| Polymarket | Price history | feed:polymarket-history | 30 min | Warmed 30 min | 17 min | About 15 min |
| Weather | METAR, NWS alerts | weather-live:metar, feed:nws-alerts | 30 min | Warmed 30 min | 18 min | About 15 min |
| Weather | Hazards: FEMA | hazards:openfema | Daily | Warmed 6 h | **18.8 h (late)** | Shown amber, or red past 18 h. Collector issue, not a page issue |
| Politics | History, polls | feed:politics-history, feed:votehub-polls | 3 h, 6 h | Warmed | 133 / 347 min | 1.5 h / 3 h |
| NFL | Schedule and players | kv nfl-desk-core | 6 h | 6 h | Under 6 h | Under 6 h |
| Report | Daily check | kv daily-health | Daily | Daily | 4.2 h | Under 1 day |
| Report, Today | What changed, How our calls are doing | Stored runs | 30 min | **fresh1:** re-read after each run (was once per load, labelled "every 10 minutes") | n/a | About 15 min |
| Bets | Coverage mood board | Stored | 30 min | **fresh1:** after each run (was a loop re-reading continuously) | n/a | About 15 min |

## What fresh1 changed

1. One "as of" component (`src/components/ui/read-at.tsx` with `src/lib/freshness.ts`). It counts on its own and turns
   amber past one expected cadence and red past three. It is used by:
   - the page headers (Freshness)
   - the desk chips (FreshChip)
   - every feed card (FeedBlock, SourceLine, the free-sweep folds, macro-extra)
   - crypto, options chain, What changed, the scorecard, and the bet cards' facts chip
2. A shared visible poll (`src/lib/visible-poll.ts`). It runs one read per key per browser tab, pauses while the tab is
   hidden, catches up when shown, keeps the last answer when a read fails, and aligns reads to the database window.
3. Live derived figures that use the server's own pure functions:
   - dividend yields (`liveYields`, through `yieldOn` from buildRow)
   - the room to a fund's level (`roomToLevel`)
   - the bets cost after fees, re-read from the latest stored quote after each run
4. Health: a `tabFreshness` block in `/api/health`. It always says "level / text / late"; add `?detail=1` for every
   tab. It is never part of `ok`.
5. Collector cadence: fed-path went from 2 h to 30 min. It is a free source, already read through the collector, so no
   new host and no added paid compute.
6. Live check: `scripts/smoke.mjs` now reads up to six `data-fig` figures per page at the wide width and compares them
   with `/api/figures` (the stored list at the same moment). A difference beyond the rounding of what is drawn is a
   hard failure. A list written in the last 15 minutes is skipped while it settles. Marked so far: Dividends (price,
   trailing and forward yield, only while showing the stored close) and Volume spikes (day move, close).

7. Marketstack intraday line (2026-12-19). The owner asked for "real time data" and "all data from marketstack api".
   On a stock's page, the Marketstack line now shows the bar's own time on the shared as-of line. While the market is
   open it is amber past one bar plus the server's ten-minute keep (25 min for a 15-minute bar) and red past three of
   those. While the market is shut it is never coloured. The line is read again every ten minutes while the page is
   shown, which is the server's own keep for every viewer, so no extra Marketstack calls are made. The poll pauses
   while the page is hidden. Only the freshness and the as-of stamp changed. Preferring Marketstack intraday or latest
   over end of day for every shown price is a source change that belongs to marketstack2, which adds the endpoints
   not yet used.

## Not done yet (honest list)

- **As-of lines still written by hand.** About 90 sites still format their own text: board.server details, several
  per-card "read N ago" lines in Bets and Explosive, and Catalysts. They are correct, but they do not go amber or red.
  The shared component is ready for them.
- **Figures that still use the first price instead of the live one:**
  - StockStats P/E, P/S and P/B (ticker-header.tsx)
  - ImpliedMove (implied-move.tsx)
  - Squeeze VWAP distance (squeeze-watch.tsx)
  - Breakout close / 52-week high (breakout.tsx)
  - Commodity day change and cash basis
  - market-extra "Last close"
  - Picks "now"
  - Swing stop distance
  Each one needs the server's function exported and shared before it can go live. They are listed here rather than
  half-done.
- **Undervalued.** The tab is not on main. value1 builds it, and its price ratios should take the same route once it
  is merged.
- **Bet board memo.** The bet board server keeps a 5-minute memo per instance, so a read at :11 may get the previous
  run's list. It is at most one window late.
- **Page-against-store marks.** Only two tabs carry them so far. Every further list needs `data-fig` on a few figures.
