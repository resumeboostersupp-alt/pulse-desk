# assets2, part 1: how fresh the stock, crypto and asset tabs are, and what to upgrade

Builder: realtime (assets2 brief). Base: origin/main 13050aad (stage A and the backoff live since f8649734).
Walked: the deployed site, Sunday 2026-12-13 about 9:23 PM ET. US stocks were shut; futures and currencies had reopened at
6 PM ET; coins trade all the time. Headless Chromium at 1440 px, one load at a time, 18 pages. Outside WebSockets were
held (never opened) and every outside request from the browser was blocked, so what the walk shows is each page
**without** its streams: the poll and stored figures a page falls back on. No 429 or challenge came back. Raw records:
~/.config/pulse-desk/research/assets2-walk/ (walk.json, one .txt per page; script
~/.config/pulse-desk/wt-tools-realtime/assets2-walk.mjs). What a page does with a stream comes from the code
(research/realtime-design.md section 2, still true except where stage A changed it).

## 1. Every asset surface: where its price comes from and what it says

"Stream": the browser's sockets (Yahoo, Coinbase, Kraken, Pyth with the key). "Poll": listBoard every 15 s, held 60 s
on the server and copied to kv. "Stored": written by the collector inside its 10-minute half-hour window.

| Surface | Price from | Typical age | Label seen on the walk (sockets held) | Honest? |
|---|---|---|---|---|
| Stocks board (`?tab=equity`, 151 rows on screen) | Stream over poll | 1 s in session | "Closed · last Dec 11, 4:00 PM ET" on every row | Yes |
| Crypto board (382 rows) | Coinbase/Kraken stream; 71 coins on other exchanges (OKX, KuCoin…) polled about every 60 s | 1 s streamed; ~1 min polled | 66 rows "last trade h:mm ET" (Coinbase coins on the poll because sockets were held); **71 rows "Last print · 9:23 PM ET"** | **No** for the 71: `venue-coins.server.ts` stamps them with the time the server read the exchange's 24-hour ticker, not a trade time |
| Futures board (424) | Yahoo stream, 10 to 20 min late at the exchange | 10 to 20 min | 81 "Delayed by the exchange · h:mm ET"; 16 dated an earlier day | Yes |
| Currencies board (298) | Yahoo stream (Pyth for majors with the key) | 1 s majors; minutes thin pairs | "last trade h:mm ET" (191 rows), 20 dated an earlier day | Yes; the earlier-day rows are thin pairs |
| Commodities | Board futures rows + USDA/EIA cash prices | futures as above; cash prices weekly or daily | "Live" ×5, "as of Tuesday…" (USDA weekly) | Yes |
| Strategic materials | Hand-checked list + board quotes | daily | "checked by hand on …" | Yes |
| Live movers | useLivePrices (stream + 15 to 20 s poll) | 1 s / 15 s | "stored N min ago" for the watchlist part, "N s ago" | Yes |
| Today | Board rows, `LiveQuote` | 1 s | "weekend" ×9 (stage A's Now cells), "as of the Fri Dec 11 close" | Yes |
| Under $10 (4,156 rows incl. the wide list) | Stored listing + stage A Now cell under Price | close; Now 1 s on screen | close dates | Yes |
| Screener | Daily scan + `LiveQuote` per row | close; 1 s | "as of the 2026-12-11 close" | Yes |
| Crypto developer activity | Weekly GitHub counts | a week | — (no price) | — |
| Market page: stock, fund, index | Stream header (`ticker-header`), stored chart and figures | 1 s header | "market closed · last trade Dec 11, 4:00 PM ET" | Yes |
| Market page: future, currency | Stream header | 1 s (+ exchange delay for futures) | "last trade h:mm ET", "Live" | Yes |
| Market page: Coinbase coin, Kraken coin | Stream header | 1 s | "Live" / "N hours ago" on stored blocks | Yes |

The header line now reads "Live: connected, US stocks closed (weekend)" or "Live: no trade in the last minute" (stage A).
On the walk it never counted a trade because the sockets were held, as intended.

## 2. Slow

- Every page settled in about 6 s (6.0 to 6.4 s; the walk waits at least 6 s, so the real figure is at or under that).
- The slowest own-site calls were cold server functions: **2.6 s** for the board read on Stocks and Today (a Vercel
  MISS: listBoard memo expired, Yahoo re-read, kv upsert), 1.5 to 1.8 s for the market page's first reads. Nothing on
  these pages is edge-cached: every server function answered `x-vercel-cache: MISS`.
- The board read is the one call every price tab makes; making it a cached GET (stage B) is the biggest speed win.

## 3. Not real time, but could be, from a source the site already uses

1. **The 71 polled-venue coins** (OKX, KuCoin, Gate, MEXC, Bybit…): polled about once a minute with a read-time stamp.
   OKX and KuCoin publish public keyless WebSockets, but they are new hosts for the browser; stage B's short-cached
   GET with the honest label "price read 9:23 PM ET (the exchange gives no trade time)" comes first.
2. **Coins and stocks without a tick** (thin names, rows past the room, a paused feed): today the 15-second board poll
   from the server's 60-second memo, so up to 75 s old. Stage B: a GET quote route with a 15 s shared edge cache.
3. **Kalshi and Polymarket**: out of scope here (betsread owns bets).
4. **Commodity cash prices** (USDA weekly, EIA daily) are published that way; nothing to gain.
5. **Futures** are 10 to 20 min late at Yahoo's source. Pyth Pro (key on the server) carries some futures; already the
   second stream source for mapped symbols. Not proposed further without the plan's list.

## 4. GitHub Actions today (13 workflows) and Vercel crons (2)

| Workflow | Schedule (UTC) | What it refreshes or checks |
|---|---|---|
| collect.yml "Watch" | 7,37 * * * * | Nudges /api/tick, runs five collector lanes (grade, stocks, feeds, bets, house) inside the 10-minute database window, source record, health; runs the single collector if unhealthy |
| marketstack.yml | 23 at 1,4,7,9,12,15,18,20,22 | Marketstack history reader, at most 150 requests a run, 80,000 a month hard stop |
| under-10-snapshot.yml | 15 22, 45 13, 15 17 on weekdays | Commits public/snapshots/under-10.json (redeploys) |
| explosive-snapshot.yml | 40 23, 55 13 on weekdays | Commits public/snapshots/explosive.json (redeploys) |
| macro.yml | 40 12 on weekdays | Commits the Fed data copy the host cannot reach |
| sources.yml | 20 13 daily | Fails when a source refused or went silent for a day |
| health-daily.yml | 40 13 daily | /api/health/daily standing check |
| health-alert.yml | 50 */2 | /api/health, fails on red or amber over 24 h |
| db-health.yml | 50 13 daily | Database audit (size, hit rate, dead rows…) |
| live-check.yml | 20 14 daily + after deploys | Headless load of every page at two widths |
| ci.yml | push, pull request | Typecheck, tests, build |
| backfill-store.yml | by hand | Feature store history |
| revgrowth-history.yml | by hand | Revenue growth history test |
| vercel.json crons | 45 21, 15 12 | /api/collect (the evening and morning collector) |

Still says "a private repo gets 2,000 free minutes a month": collect.yml (stage C of the realtime brief; done in assets2-b).

## 5. What limits a 5-minute Actions refresh: the database, not the minutes

`tickWindowOpen` (src/routes/api/tick.ts) lets the collector touch Neon only in minutes 0 to 9 of each half hour since the
2026-12-05 quota outage. Neon's compute suspends after about 5 idle minutes, so today it is awake about 15 of every 30
minutes from the collector alone (plus open pages, design section 6). A job that **writes** every 5 minutes through the
6.5-hour session keeps it awake for the other half of those hours too: about 3.25 more compute hours each weekday,
about 70 a month. The Neon plan's allowance is not readable from here, so this is an owner decision with that figure,
not something to assume.

So assets2-b's 5-minute market-hours workflow should **not write the database**: it calls an authenticated route that
re-reads the board's quotes from the sources it already uses and refreshes the server's memory and the edge cache
(the stage B GET routes with s-maxage), and says in the page note that GitHub may run it late. Arithmetic: 79 runs a
weekday (9:30 to 16:00 ET), each about 1,300 Yahoo symbols in 65 spark requests of 20 = about 5,100 Yahoo requests a
weekday, the same order as one open tab on the poll today, and it replaces each open tab's own server misses. It writes
0 rows. A heavier, database-writing job (recomputed lists, backfills) runs inside the window only, as today.

## 6. Next most valuable upgrades, for a novice (ranked)

1. **One honest label everywhere**: the 71 polled coins say "price read h:mm ET (no trade time from the exchange)", not
   "Last print". (assets2-a)
2. **Fast lane**: GET quote route with a shared 15 s edge cache, ceilings and its own status block; the board read as a
   cached GET with no kv round-trip on the request path. First paint of every price tab drops from about 2.6 s cold to
   a cache hit. (assets2-a)
3. **The 5-minute market-hours Actions warm-up** (no database), with Data status showing its last run. (assets2-b)
4. **Crypto tab**: a one-line "how prices arrive" note on the board: "N coins live from Coinbase and Kraken, M polled
   once a minute from other exchanges". (assets2-c)
5. **Stocks tab**: a session line above the board ("Pre-market", "Regular session · closes in 2 h 10 min", "After
   hours", "Closed until Monday 9:30 AM ET"), from the exchange calendar already in nyse-calendar.ts. (assets2-c)
6. **Market pages**: the header's age in seconds is there; add the 52-week range position and day range from stored
   data already on the page. (assets2-c; formulas are dataaudit3's, so display only of figures already computed)

## 7. Not verified

- Stream behaviour on the deployed site: the walk held every socket by rule (Kraken refuses this machine).
- Market-hours ages for stocks (Sunday evening walk).
- The Neon plan's compute allowance.
