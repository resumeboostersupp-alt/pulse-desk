# Feed freshness and accuracy (audit 2026-12-05)

This note covers every price and market-data feed the site shows. For each one it gives the host, how often the
page asks for it, how long the server keeps a copy, and how the page shows that the figure is old. The shared rules
are in code: `src/lib/feed-freshness.ts` (market hours, freshness states and keep lengths) and
`src/lib/price-quality.ts` (the bad-print filter and the quote check). The daily health check judges the stored
copies (`src/lib/health-daily.ts`, group "Price feeds").

## Shared rules

**Market hours, New York time** (`tradingNow`):
- Stocks and funds trade in the NYSE session, 9:30 to 16:00, or 13:00 on a half day. Holidays come from
  `src/lib/nyse-calendar.ts`.
- Coins trade all the time.
- Currencies trade from Sunday 17:00 to Friday 17:00.
- Futures, world indexes and Treasury yields trade from Sunday 18:00 to Friday 17:00, with a break from 17:00 to
  18:00 each day.

**Freshness states** (`priceAge`). These are judged on the source's own trade time, never on when the site read it.

| State | When | How it shows |
|---|---|---|
| Live | under 2 minutes old | "Live" |
| Recent | the market is open and the price is within that kind's expected gap | "last trade 3:42 PM ET" |
| Closed | the market is shut and the price is from its last trading stretch | "market closed · last trade Dec 4, 4:00 PM ET" |
| Late | the price is older than either of the above allows | red "late: …" |
| Unknown | the source gave no time | "–" |

The expected gap while the market trades:

| Kind | Gap | Why |
|---|---|---|
| Stocks | 20 min | |
| Coins | 10 min | |
| Currencies | 15 min | |
| Futures, indexes, yields | 30 min | exchange delays |

**Keep lengths** (`quoteKeepMs`, `sessionKeepMs`): a quote is kept 1 minute while its market trades and 10 minutes
while it is shut. Anything priced off the stock session follows the session.

**Clocks**: `nyTime()` writes "3:42 PM ET". Use it wherever a clock time is shown.

**Missing values** show as "–" (`DASH`), never 0, 0.00, NaN or undefined. A source time of 0 or one before 2000 is
treated as no time (`sourceTime`).

## Bad prints (`cleanBars`, `parseYahooDaily`, `quoteCheck`)

**Bar rules:**
- A close that is missing, not a number, zero or below is dropped.
- Rows with the same timestamp: the later row in the answer is kept.
- Rows out of time order are put back in order.
- A close at least 5 times, or at most a fifth of, **both** neighbouring closes is dropped, unless the answer reports
  a split between them. A real jump that holds keeps its next close near it, so it stays.
- A high below the close, or a low above it, is set to the close.
- The first and last bars are never judged, because each has only one neighbour.

**Quote check:** a live quote at least 5 times, or at most a fifth of, its previous close is not shown. The reader
falls back to the close.

**Where the filter runs.** It is used everywhere bars are read for display:
- the market page history and price (`loadSeries`);
- Patterns (`scanSetups`);
- the VIX card and the growth card (`market.functions.ts`);
- the board's batched quotes and single quotes (`quoteWide` with `checked`);
- coin pages from Coinbase candles;
- Macro (`macro.server.ts`, served by `macro.functions.ts`);
- the Futures and Currency extras (`tab-extras.server.ts yahooCloses`).

**Where it is not wired on purpose.** These readers feed a registered test or a scored collector, or must match a
backtest script byte for byte. Filtering them would move recorded results:
- `scoredBoardQuotes` (the collector's stored prices; it uses `yahooBarsAsBefore`);
- `ranges.ts`, `stock-ranges-live.ts`, `breakout-rules.ts`, `exploder-forward.ts`, `price-target.ts`;
- `picks.server.ts`, `ledger.server.ts`, `model-portfolio.server.ts`, `cheap-forward.server.ts`,
  `cheap-growth.server.ts`, `options-activity.server.ts`, `portfolio.functions.ts`.

Wiring any of these needs a new dated register entry first. `cheap-context.ts` and `revenue-lag.server.ts` are
display-only but belong to other work in progress; they can call `cleanBars` the same way.

## Feeds

"Page asks" is how often the browser re-asks. "Server keeps" is how long the server holds a copy.

### Prices: board, live and Under $10

**1. Price board on Today, Markets, Holdings and Setups**
- Host: query1.finance.yahoo.com (v7 spark, v8 chart); api.exchange.coinbase.com `/products/stats`.
- Page asks: every 15 s on price tabs, paused when the tab is hidden.
- Server keeps: memory plus kv `board-quotes:v1:<kind>`, 60 s.
- Staleness: each row shows "Live · Ns" or "Last print · time". The health check scores the stored read per kind.
- Fixed 2026-12-05:
  - A missing Yahoo time was 0, which showed 1970. It is now no time.
  - A quote failing the check is dropped.

**2. Live ticks**
- Host: wss://ws-feed.exchange.coinbase.com; wss://streamer.finance.yahoo.com.
- Page asks: push, painted every 1 s.
- Staleness: "Live" badge.
- A tick without a trade time is stamped with the browser's clock (`desk.tsx`; see the hand-off edits).

**3. Live monitor, Under $10 live prices, Model portfolio**
- Host: Yahoo spark; data.alpaca.markets (IEX); Coinbase.
- Page asks: every 15 s; coins every 60 s; live hub every 30 s while open, 5 min while shut.
- Server keeps: 20 s per symbol; coin stats 30 s; product list 1 day.
- Staleness: `LiveBadge` "price from X ago". It says when the source gave no time.

**4. Coin board (Crypto)**
- Host: api.exchange.coinbase.com; Binance's public data host.
- Page asks: every 120 s.
- Server keeps: 120 s; a refusal pauses that host for a day.
- Staleness: "Read 3:42 PM ET" and a note when a host is silent.
- Fixed: the clock now shows ET. Only coins Coinbase trades against the dollar link to a page; Binance-only coins
  have no candles.

### Market page and holdings

**5. Market page history and price**
- Host: Yahoo chart 1d/10y with `events=split`; Coinbase daily candles.
- Page asks: client keeps 10 min.
- Server keeps: none.
- Staleness: the card shows the date of the last bar.
- Fixed: `Series` now carries `asOf`, `badPrints` and `timezone`. The page line that uses them is a hand-off edit.

**6. Holdings marks**
- Source: the board, else the daily bar.
- Page asks: every 10 min.
- Staleness: "latest price" or "last daily close".
- Without a board row, the running day's bar is labelled as a close (`holdings.tsx`, other work in progress).

**7. Holdings extra**
- Source: board trade times plus kv.
- Page asks: every 5 min. Server keeps: 3 min.
- Fixed: it now uses `PriceAt` with market hours. It used `ReadAt` on trade times, which went red every weekend.

### Futures, currencies, VIX and yields

**8. Futures and Currency extras**
- Host: Yahoo chart 1d/1y.
- Page asks: every 5 min. Server keeps: 5 min memo (1 min when a read failed).
- Staleness: `SourcesLine` plus `ReadAt`.
- Fixed: closes now go through `cleanBars`.

**9. VIX on Futures**
- Host: cdn.cboe.com `VIX_History.csv`.
- Page asks: every 5 min. Server keeps: 1 h.
- Staleness: "Cboe's daily close of DATE"; hidden past 6 days.

**10. Treasury curve on Futures**
- Host: home.treasury.gov.
- Page asks: every 5 min. Server keeps: 1 h.
- Staleness: curve date plus `ReadAt`; hidden past 10 days.

**11. "VIX sentiment" card on Today**
- Host: Yahoo ^VIX 1d/1y.
- Page asks: once. Server keeps: none.
- Fixed: the card now says "Close of DATE", or "Today's level so far (read TIME ET)". It had no date.

**12. BTC 15-minute pulse**
- Host: Yahoo BTC-USD 5m.
- Page asks: every 15 s. Server keeps: the fit 5 min; the day's read is not cached.
- Staleness: settle time.

**13. World indexes and Treasury yields (new)**
- Host: Yahoo `^` symbols.
- Behaves like the board.
- Staleness: as the board. The page note names the index's own time zone (hand-off edit).

### Options

**14. Options tab chains**
- Host: cdn.cboe.com; data.alpaca.markets (15-min-late feed); marketdata.theocc.com.
- Page asks: once on open.
- Server keeps: each symbol is re-read at most hourly, in market hours only, by the collector.
- Staleness: "read" and "as of" times.
- Fixed: clocks now show ET. Chains can still be over an hour old during the session, but the time is shown.

**15. Implied move on a stock page**
- Host: data.alpaca.markets.
- Page asks: once.
- Server keeps: kv `implied-move:SYM`, **10 min in the session and 1 h outside it**. It was 1 h at all times.
- Staleness: "Option prices as of TIME ET".
- Fixed:
  - When the chain has no quote time, a note says the time shown is the read time.
  - When the chain is over 20 min old in the session, a note says how old.

### Prediction markets and odds

**16. Bets: Kalshi and Polymarket lists**
- Host: api.elections.kalshi.com; gamma-api.polymarket.com.
- Page asks: live check every 60 s.
- Server keeps: none for live quotes; stored prices are as of the collector pass.
- Staleness: "Showing the stored prices from …" and "asked at TIME ET".
- Fixed: the clock now shows ET.

**17. Politics prices**
- Host: Kalshi; Polymarket.
- Page asks: on tab show if the copy is older than the keep length.
- Server keeps: **10 min** (1 min when a read was partial). It was 20 min.
- Staleness: `ReadAt`. The page's own "20 min" is a hand-off edit.

**18. Bet detail outside reads**
- Host: Binance, Polymarket book, Deribit, fed futures, sportsbooks, Smarkets, PredictIt.
- Server keeps: kv `outside:*` 60 min. Per-reader caches are shorter or longer: the-odds-api 6 h; quotes uncached.
- Staleness: "Figure from X", or "source gave no time".

### Crypto derivatives and other kept-copy feeds

**19. Crypto derivatives**
- Host: Deribit, Hyperliquid, OKX, Kraken futures, Bitfinex.
- Page asks: every 5 min.
- Server keeps: kv `feed:*`, 10 to 30 min.
- Staleness: `readAt` plus a note when it serves the last read.
- The health check makes this item amber when a kept-copy feed has had no figures for 7 days or is paused.

### Economy, rates and stored readings

| Feed | Host | Server keeps | Staleness |
|---|---|---|---|
| 20. Macro tab | FRED; Yahoo CL=F | 30 min memo | date plus `snapshotAt` (fixed: Yahoo series through `cleanBars`) |
| 21. Macro and rates extras | Treasury, NY Fed, central banks, FRED | kv 30 min | `SourceLine` / `readAt`, Eastern time |
| 22. Patterns / Setups | Yahoo; Coinbase daily | kv `setups`, keyed on the last closed NYSE session | day (fixed: through `cleanBars`) |
| 23. Funds / portfolio readings | Yahoo 2y | `keepRead`, NY-aware | `asOf` date |
| 24. Premarket gaps | data.alpaca.markets | collector every ~30 min, 8:00 to the open | "read TIME New York time" |

Non-price feeds such as weather, news, NFL and economic releases keep 5 to 30 minutes and show their read times.
They are outside this audit.

## Daily health: "Price feeds" items (`judgeFeeds`)

Each item, and the rule that sets it:

- **`feed-board`**: the newest stored board read.
  - Amber when it is older than 72 h. The board is read when someone opens a price tab, so an old read alone is
    never red.
  - Amber when no read is stored.
- **`feed-board-<kind>`**: the quotes in that read, judged at the moment of the read with `priceAge`.
  - Red when 25% or more of a kind's quotes were late and the kind has at least 4 quotes.
  - Amber when 5% or more were late, when any were late in a kind with fewer than 4 quotes, or when over 25% had no
    trade time.
  - The item names up to three late symbols.
- **`feed-options`**: the options collector's last chain write.
  - Amber after more than 1 weekday.
  - Red after more than 3 weekdays.
- **`feed-stores`**: kept-copy feeds (`feed:*`).
  - Amber when any has had no figures for 7 days.
  - Amber when any is paused after a refusal.

The check makes no outside request. It reads kv only.
