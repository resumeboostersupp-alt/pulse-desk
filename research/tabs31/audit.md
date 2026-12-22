# tabs31 audit, 2026-12-22

Owner 12-22: "Continue updating our buy signals and all tabs and everything back end to front end". Base 09463f93 (live:
pipeline12 + tabs30). Measured from the live check after tabs29 (tabs29b-after, build b6bd77b7, 14:28 UTC; tabs29-after
and tabs27-after for comparison; tabs30's own live check was not in research-lc when this round started) and from the
read-only timing routes at 16:00 UTC (`/api/jobs?timing=kalshi|congress|stock&symbol=AAPL|SPY`, inside the database
window; copies in research-lc/tabs31-reads, outside the repo). Server-function ids were mapped to names with
research/tabs12/fnmap.mjs over this worktree. Buy-signal code and surfaces are ratings4's this round and were not touched.

## Part a: the slow pages

What each slow page waited on (live check after tabs29; server ms is the request's time as the browser saw it):

| Load | Settled | What it waited on | Change |
|---|---|---|---|
| live/now phone, wide | 6.6 s | 60 quote requests of 20 stocks (the Live monitor's 1,001 stocks plus tiles), four at a time, in five rounds of 200 one after another: the first at 1.0 s, the last ending at 4.5-4.7 s; the lead's "N up and M down so far" changed with every round, so the page settled at the last | first paint asks the first 200 (tiles and top rows) and then all the rest in one round; the lane keeps eight requests in flight (was four). Same requests, same edge-shared addresses, same hourly ceilings: the burst is faster, not bigger. Expected: quotes done by about 2.5 s, the lead changes twice |
| live/movers wide | 7.1 s | the same quotes (last at 3.5 s), then the page's "Gold-API · 9 s ago" label turning "10 s ago" at 6.6 s (the settle rule counts text length) | the quotes as above; the ticking age is the tile's own live age and is left: it is a measurement of the clock, not of data |
| markets:coin wide | 6.2 s | asset context 2.6 s (Coinbase and Binance stats and seven crypto readers asked inline by the page, 9-12 s caps), coin desk and coin drivers 1.6 s each, intraday 1.2 s; the first request only at 2.4 s | measured, not changed: the asset context's outside readers would need a kept answer per coin built by the collector (a new collector step and hosts in a lane): left, below. `timing=market` now times the stored halves |
| markets:index phone | 5.3 s | "What people are saying" 1.5 s, BTC pulse 1.2 s, the chart's series 1.1 s; settled when the chart redrew from intraday bars at 4.8 s (intraday asked at 4.2 s) | the voice mix (below); the chart is price-chart.tsx (ratings4's this round): written down for the integrator |
| markets wide (SPY) | 5.6 s | "What people are saying" 4.3 s, chart catalysts 2.4 s, weather 2.5 s (a background read of another tab) | the voice mix |
| markets:stock phone | 4.7 s | evidence 1.4 s ("Reading the six families of evidence…" until 3.1 s), politicians' trades 1.3 s, catalysts timeline 1.2 s | measured: timing=stock AAPL at 16:00 has evidence 373 ms cold and 35 ms warm, politicians' trades 1,188 ms cold (213 ms of it the database: the rest is building the shipped trade record on a cold server) |
| markets:future phone | 5.2 s | the chart's series 2.0 s, BTC pulse 1.9 s, "What people are saying" 1.2 s | the voice mix |
| kalshi/markets | 2.5-3.6 s | Kalshi's exchange notice 0.94-0.98 s in every check: each cold server asked Kalshi three times while the visitor waited | the notice is a kept answer (kv `page:kalshi-exchange`, 30 min, served up to 6 h) the collector's page answers step warms; the notice now says when Kalshi's status was read |

"What people are saying" (loadSentiment3, on every Markets page, median 0.9 s, 4.3 s at worst): every view counted every
story of the last 37 days by source (`count(*) ... group by source` over news_items) for a store-wide share that is the
same for every page. Now one server keeps that count ten minutes (per database handle; the daily record, which may be
read as of an earlier close, still counts its own window). The rest of the read is per symbol and indexed (tickers gin,
coins gin, fetched). Futures and currency pages also match titles with `ilike any(24 words)` over 37 days, which no
index serves; measured by the new timing page before any index is added (an index on a growing table is the
integrator's call).

The server-side figures the brief named:

| Read (timing, 16:00 UTC) | Built | What the page reads | Verdict |
|---|---|---|---|
| Kalshi record | 1,050 ms (758 ms one query over 75,450 marks) | the kept `page:bet-record-kalshi` (live check: loadBetRecord median 118 ms) | fine on screen; the build is the collector's |
| Kalshi picks | 559 ms | the kept `page:bet-picks-kalshi`, priced (live check median 192 ms, 1.1 s at worst when the copy was past its ten minutes) | fine on screen |
| Kalshi market board | 1,161 ms (20,000 rows, 342 ms) | read per visit, shared five minutes per server (live check 1.6 s once) | left: the rows are live prices |
| Congress summary, built | 717 ms (no database time: the record in memory) | the kept `page:congress-summary` | fine on screen |
| Congress trades, built | 1,511 ms (248 ms database) | the kept `page:congress-page` (34 ms for both kept answers) | fine on screen |

New read: `GET /api/jobs?timing=market[&symbol=AAPL]` (cron secret, database window only, reads only, outside requests
refused): "what people are saying" for the stock (cold, then again), the S&P 500, bitcoin and crude oil; the coin desk
and coin drivers for bitcoin; and the asset context's stored half.

## What the live check should show after part a

- live/now (both widths) settled well under 6.6 s, its quote requests ending by about 2.5 s instead of 4.5 s; the same
  count of /api/quotes requests (about 60 a load).
- kalshi/markets: loadKalshiExchange near the other kept reads (about 0.1-0.2 s), not 0.95 s; the notice, when shown,
  ends "Kalshi's status as read <time> ET; read again within half an hour."
- Markets pages: loadSentiment3 faster on a warm server (the second page a server answers in ten minutes).
- timing=market (integrator, in the window): every stage `failed: null`; the stage times say which of the Markets
  pages' reads to fix next.

## Not verified (part a)

- Nothing ran on the deployed server. The speed-ups are reasoned from the live check's waterfalls and tested for
  behaviour only (eight in flight, every group asked once; the mix counted once; the notice served from kv).
- Whether Yahoo's spark endpoint answers eight requests at once from one page as well as four: the per-hour count is
  unchanged, and the lane's ceilings and refusal handling are unchanged.

## Left for the integrator (other builders' files)

- price-chart.tsx (ratings4): on markets:index the chart redrew from intraday bars at 4.8 s because useIntraday was first
  asked at 4.2 s; asking it with the daily series, not after, would settle the index page about a second sooner.
- loadBtcPulse (market.functions.ts) reads 60 days of five-minute BTC bars from Yahoo on every cold server (1.2-1.9 s on
  Markets pages); a kept fit would remove it, but it is the BTC 15-minute model's input: a model change, not this round's.

## Changelog lines (for the integrator)

- fix: The Live tab prices its thousand stocks in two quick rounds instead of five slow ones, so its counts of stocks up and down settle about two seconds sooner. (tabs31-a)
- fix: "What people are saying" on the Markets pages no longer recounts the whole news store on every view, so it answers sooner. (tabs31-a)
- fix: Kalshi's exchange notice is kept and refreshed by the site's collector, so the Kalshi markets page no longer waits about a second for it, and the notice says when Kalshi's status was read. (tabs31-a)
- data: A new timing read measures the Markets pages' slowest stored reads, so the next speed fix is chosen from figures. (tabs31-a)

## Part a, added: what the live check after tabs30 found (run 51102829470, research-lc/tabs30-after)

0 of 522 loads over 0.1 of layout shift (4 after tabs29). Settle and phone height went the wrong way on these:

| Load | tabs29b → tabs30 | Why | Change |
|---|---|---|---|
| kalshi/markets phone | 13,655 → 18,051 px | not a missing "Show all": tabs30's picks list does start with three. Each bet line put its price and verdict beside the question, and the verdict badge does not wrap ("LEANS YES · not a proven edge", wider than half a 375 px phone), so a line with a verdict squeezed its question to a word a line: three picks made an 8,432 px list. Which lines carry a verdict changes hour to hour, so the height did | on a phone the price and verdict sit under the question (MarketLine, bet-board.tsx); a computer is unchanged |
| bets/markets phone | 11,967 → 18,865 px | the same: two lists of the both-exchanges board ("What price will Bitcoin hit…", "Which bills will become law…") at 6,888 and 6,680 px, their lines carrying verdicts | the same change |
| polymarket/markets phone | 17,054 → 16,839 px | the same (the 8,363 px list of part b's table) | the same change |
| screener/premarket phone | 6,960 → 17,514 px | the halts table: 25 rows a page, each about 450 px on a phone; at 14:28 UTC the day had few halts, at 16:15 it had 25+ (a data change, not code) | a phone starts with eight halts, "Show all N halts shown here", then the table's own "Show all" (never two at once). halts.tsx |
| weather/ladders phone | 10,810 → 16,186 px | each station drew every open day's ladder; by 16:15 Kalshi had listed the next day, so every station drew two (Chicago Midway's block 11,607 px with its neighbours) | a phone starts each station with its nearest open day and folds the others into one line, "Show the next open day's ladder" (desk.tsx) |
| live/all phone | 4,093 → 9,394 ms (new) | its prices were in by 3.1 s (63 quote requests); the page "settled" at 8.9 s when a tile's "live · 9 s ago" turned "10 s ago", a one-character change in the page's text length | the live check's settle size now ignores "N s ago" digits under a minute (smoke-lib TICK_AGE, the same in the page's probe); a minute label, a count or any other text still counts. Measurement only: like-for-like comparisons with earlier runs should read the quote times too |
| live/now, live/movers, live/tape | 5.3-6.2 s | the same ticking age, after the quote rounds part a shortens | both changes |
| exploder/board wide | 4,452 → 6,702 ms | "Reading crypto order flow…" until 5.7 s: loadCoinExtrasView (coin-desk.functions.ts) took 3,637 ms, asked at 2.3 s | note for the integrator below (explosive-board.tsx is ratings4's) |

For the integrator, exploder/board (not edited: explosive-board.tsx is ratings4's): the crypto readings block waits for
loadCoinExtrasView, which reads BTC and ETH extras through feeds a page view may refresh inline. Two options, in order:
(1) read it with the feeds' store-only path (FeedDeps `storeOnly: true`, as the collector keeps them warm) so a page
view never waits on Deribit or OKX; (2) in explosive-board.tsx, give the crypto readings block a held height and let the
board settle without it (it is display only, below the board). Either removes about 3 s from exploder/board's settle.

Changelog lines (added to part a):
- fix: On a phone, a bet's price and verdict sit under its question, so Kalshi, Polymarket and both-exchanges market lists no longer stretch a question to one word a line. (tabs31-a)
- fix: On a phone, Screener › Premarket starts its trading halts with eight and Weather › Ladders shows each station's nearest open day first. (tabs31-a)
- fix: The live check no longer counts a ticking "seconds ago" label as the page still changing, so Live's load times measure its prices. (tabs31-a)

## Part b: phone heights, empty and failed states

| Page (phone) | Height after tabs29 | What made it tall | Change |
|---|---|---|---|
| record/all, record/calls | 18,219 / 17,916 px | "How our calls are doing" was 13,475 px on a phone: the model records under it (ranges table 2,410 px, chances, bitcoin and weather tables, the leaderboard) | a phone starts the model records as one line, "Show the model records: ranges, chances, the leaderboard of N models"; a computer is unchanged. Expected about 6,000-8,000 px less |
| commodities/shortages | 16,006 px | every commodity reading tightening or worse drawn open (5,246 px) and every mineral and fertiliser card (6,021 px) | a phone starts with four commodities and three minerals, each list with "Show all N"; a link to one row (#commod-… or #shortage-…) opens the lists so the row is drawn |
| congress | 14,378 px | 20 trade cards open (7,098 px) | a phone starts with 8 trades (PHONE_ROWS, was 20), then "Show the other N on this page" |
| fx/all, crypto/all (and every "Everything" price list) | 15,495 / 13,514 px | the price tables run their full length on "Everything" (nav2b kept the page-length list there) | on a phone a price list of more than 25 rows scrolls inside its box on "Everything" too, as it already does on the sub-tabs; a computer is unchanged |

Empty and failed states: the Markets pages' "What outside sources say" said only "The outside sources did not load."; it
now says the server sent no answer for the symbol, that it is asked again when the page is next opened, and that the
price and chart do not depend on it. A source read with no time showed "–"; it now says the source gives no time for the
figure. The Kalshi exchange notice says when Kalshi's status was read (part a).

Deliberately skipped as low value or not mine this round:
- glossary (15,686 px): a reference page with a search box and a jump row; its terms are deep-linked (#term-…) from every
  page's dotted words, so cutting it would break the links for a height nobody scrolls through by design.
- markets:stock (17,946 px): the stock page is one long card of many blocks, and its verdict and chart are ratings4's
  this round; the blocks already start short ("What people are saying" two of each).
- cheap/price (13,872 px): the Under $10 tab is ratings4's this round ("Breakout on heavy volume" 8,583 px): for the
  integrator.
- polymarket/markets (17,054 px): the market lists already start with two to five rows on a phone; the 8,363 px list
  could not be traced to its component without loading the page, which this Mac may not do.

## Every tab (live check after tabs29, build b6bd77b7)

Worst load of each tab. Server ms is the slowest site request that ended before the page settled; settle is the live
check's "data settled". Figure, source and age are traced for the tabs this round changed; the rest were measured, not
traced, this round.

| Tab | Figure traced | Source | Age shown | Server ms | Settle ms | Phone px | Verdict | Fix |
|---|---|---|---|---|---|---|---|---|
| live | lead "N up and M down so far" | Yahoo spark via /api/quotes (edge-shared 15 s) | "Newest price N s ago" | 1,422 (news board) | 7,075 | 9,491 | slow (quote rounds) | two rounds, eight in flight (a) |
| markets | "What people are saying" store mix | news_items, 37 days | the readers' "last read" ages | 4,299 (sentiment3) | 6,229 | 17,946 | slow | mix kept 10 min (a); timing=market (a); chart and BTC pulse for the integrator |
| kalshi | exchange notice | Kalshi exchange API, kept in kv | "status as read <time>" (new) | 1,686 (question marks) | 3,567 | 13,655 | slow notice | kept answer (a) |
| record | "How our calls are doing" headline | stored grades (call-scorecard) | ReadAt, every 30 min | 1,054 (series) | 3,025 | 18,219 | tall | model records folded on a phone (b) |
| commodities | shortage level per commodity | the page's feeds, "Figures as of" line | per feed date | 1,099 (catalysts) | 3,313 | 16,006 | tall | short lists on a phone (b) |
| congress | trades list | congress_trades (kept page answer) | disclosure dates | 585 (series) | 3,178 | 14,378 | tall | 8 rows on a phone (b) |
| fx | price table | Yahoo (stream and poll) | print age per row | 844 (series) | 4,167 | 15,495 | tall | boxed on a phone (b) |
| crypto | price table | Coinbase stream | print age per row | 1,964 (crypto mood) | 3,536 | 13,514 | tall; mood block slow | boxed on a phone (b); mood block is pipeline13's |
| weather | station reports | NWS/NCEI kept | read time | 8,161 (weather live) | 9,500 | 10,810 | slow before tabs30 | tabs30's 2 s budget (live since 09463f93) |
| screener | new buys | stored scans | session date | 1,891 (congress activity) | 4,359 | 36,962 | tall before tabs30 | tabs30's PhoneList (live) |
| polymarket | markets now | stored list | "stored list <time>" | 1,388 | 3,029 | 17,054 | tall | not traced (above) |
| glossary | — | — | — | 791 | 2,592 | 15,686 | long by design | skipped (above) |
| cheap | — | — | — | 1,572 | 4,242 | 13,872 | tall | ratings4's tab this round |
| sources | — | — | — | 1,053 | 3,210 | 13,277 | tall | not this round |
| board | — | — | — | 875 | 4,015 | 12,973 | settle at budget | not this round |
| futures | — | — | — | 923 | 4,005 | 12,448 | shift 0.148 before tabs30 | tabs30's hold (live) |
| today | — | — | — | 967 | 3,969 | 12,234 | ok | — |
| dividends | — | — | — | 933 | 3,708 | 12,316 | ok | — |
| econ | — | — | — | 699 | 2,044 | 12,051 | ok | — |
| report | — | — | — | 1,007 | 2,049 | 12,089 | ok | — |
| strategic | — | — | — | 2,208 (series) | 2,419 | 11,678 | ok | — |
| portfolio | — | — | — | 2,088 (series) | 3,132 | 11,618 | ok | — |
| bets | — | — | — | 1,147 | 3,051 | 11,967 | ok | — |
| nfl | — | — | — | 749 | 2,658 | 11,424 | ok | — |
| works | — | — | — | 1,362 | 2,472 | 10,669 | ok | — |
| buy | — | — | — | 722 | 3,514 | 10,395 | ok | — |
| exploder | — | — | — | 1,807 | 4,452 | 9,804 | settle over budget | not this round |
| deals | — | — | — | 1,017 | 3,212 | 9,802 | ok | — |
| macro | — | — | — | 555 | 2,205 | 9,724 | shift 0.128 before tabs30 | tabs30's hold (live) |
| events | — | — | — | 496 | 2,054 | 9,446 | ok | — |
| picks | — | — | — | 1,108 | 2,797 | 9,139 | ok | — |
| windows | — | — | — | 1,150 | 3,128 | 8,997 | ok | — |
| plays | — | — | — | 1,152 | 2,638 | 8,887 | ok | — |
| politics | — | — | — | 4,085 (/api/health) | 4,276 | 7,976 | settle over budget | not this round |
| equity | — | — | — | 2,067 (board trends) | 4,707 | 7,790 | settle over budget | not this round |
| undervalued | — | — | — | 547 | 2,509 | 7,542 | shift 0.152 before tabs30 | tabs30 (live) |
| sports | — | — | — | 1,140 | 3,123 | 7,136 | ok | — |
| options | — | — | — | 1,029 | 3,443 | 6,589 | ok | — |
| spikes | — | — | — | 662 | 2,557 | 6,414 | ok | — |
| model | — | — | — | 1,393 | 2,227 | 6,235 | ok | ratings4's |
| props | — | — | — | 1,222 | 3,015 | 5,843 | ok | — |
| swing | — | — | — | 780 | 2,575 | 5,546 | ok | ratings4's |
| challenge | — | — | — | 623 | 2,493 | 5,393 | ok | — |
| setups | — | — | — | 675 | 3,209 | 5,054 | ok | — |
| cryptodev | — | — | — | 392 | 2,573 | 4,054 | ok | — |
| changelog | — | — | — | 568 | 2,263 | 3,117 | ok | — |
| holdings | — | — | — | 459 | 1,981 | 1,936 | ok | — |
| catalysts | — | — | — | 1,021 | 3,589 | 1,792 | ok | — |
| desk | — | — | — | 418 | 1,479 | 1,251 | ok | — |

Tabs no round has touched since tabs25 (item 4): 207 component files have no commit since tabs25 (2026-12-21); this
round traced asset-context.tsx (its failed state, above) and none of the others. Listing them is not a trace: left.

## What the live check should show after part b

- record/all and record/calls under about 12,000 px on a phone; commodities/shortages well under 16,006; congress well
  under 14,378; fx/all and crypto/all under 12,000 (the price box scrolls inside the page).
- No change on a computer for any of these.

## Changelog lines (part b)

- fix: On a phone, Track record starts its model records as one line, so the record table under them is reached without scrolling past 13,000 pixels. (tabs31-b)
- fix: On a phone, Potential shortages, Politicians' trades and the price lists on "Everything" start short, with "Show all". (tabs31-b)
- fix: When a Markets page's outside sources fail to load, the card says what failed and that they are asked again on the next visit, and a figure with no time says so. (tabs31-b)
