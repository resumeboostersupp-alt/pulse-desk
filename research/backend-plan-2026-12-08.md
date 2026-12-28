# The Pulse Desk data platform: product plan, 2026-12-08

The owner asked on 2026-12-08: "We need to upgrade our backend for data handling and data modeling for all tabs, think
of this like a product". This file is that product's spec. It is a design only. No code, test or migration changed in
this round, and no outside request was made. Every figure below comes from reading the code at `4c0dc53`, the queued
briefs, the ready patches (apiaudit, betsconn, sources3) and the run notes in CONTINUE.md. Where a figure is an estimate,
the text says so.

How to read it: section 0 is the one-page version. Sections 1-5 give the detail: what we have, what we want, how it
runs, how data is kept, and what we promise visitors. Section 6 is the order of work. Section 7 lists the decisions only
the owner can make.

---

## 0. In one page

**What the backend is today.** There are 42 tabs. Behind them are 122 server-function files (227 server functions),
250 outside readers, 141 `*.server.ts` modules and one collector. The collector is a single 112-step function. It runs
about 48 times a day, when GitHub Actions nudges `/api/tick`, and has about 195 seconds per run. Most outside data is
kept in one `kv` table, and each source's copy is **overwritten in place**. So for most series the site keeps only the
latest reading, and no history builds up. Only 29 real tables exist. They are prices, estimates, bets and their marks,
trades and ticks, congress, news, DFS and the collector's own runs. The work so far has made each piece polite and
honest: polite-fetch, refusal pauses, stored page answers, feed cadence checks and the db-audit. Each piece was solved
on its own, though, so there are four ways to read a feed, three in-process Yahoo caches and one monolithic schedule.

**What hurts, with evidence.**
- *Blank loads.* Each tab calls many server functions from the browser: Today reaches 19 server-function files,
  Explosive 25, Under $10 22, My holdings 19. Each call asks the database separately, and no tab has one ready-made
  answer. When the site map was last read, 9 of Today's 18 sections still said "Loading…". The owner's Explosive
  screenshot showed an empty body.
- *Page views cause outside requests.* 33 feed files use `loadFeed`, which reads the outside host whenever a page view
  finds the kept copy stale. Only `keyed-sources` uses the store-only mode. 12 server-function files call `fetch`
  directly. The Model and Sources pages start the ~110-host connection check. The desk's live monitor polls Yahoo
  every 15 s per open tab, which is the site's biggest single load: about 21,600 requests a day for 100 symbols on one
  tab (apiaudit).
- *The collector is near its limit.* In 529 runs, 5.7% skipped a step for want of time and 14 failed (db-audit
  2026-12-08). Grading had to be given a reserve and an alternating order so it is not starved. Every new feed adds
  another step to the same 195 s.
- *Partial walks.* The Kalshi list stored "10284 (22 pages, partial)". 230 closed Kalshi bets waited more than a day for
  a grade. 14,466 closed Polymarket bets were still listed. betsconn fixes the cause, but the walk still restarts inside
  one function's budget.
- *No history for most features.* Overwriting kv copies means models4's "point-in-time feature store" has nothing to be
  built from for most macro, crypto, flow and sentiment series. It can only start recording from the day it ships.
- *Neon compute already took the site down once.* On 2026-12-05 the free compute quota ran out and every stored list
  disappeared. The cure was a rule: ticks touch the database only in the first 10 minutes of each half hour. Any new
  design must keep the database asleep the rest of the time, or the owner must choose a plan with more compute.
- *Duplicated logic and ad-hoc caches.* The same Yahoo spark is read by three modules with three caches. Eight URLs are
  read by two modules each. Quota caps are kept per serverless instance, so two warm instances can spend Alpha Vantage's
  25 a day twice (apiaudit).
- *Storage grows with no plan per table.* The database grew 204 MB → 236 MB → 276 MB from 6 to 8 December, roughly
  +26 to +36 MB a day. That comes before betstrades adds whole trade tapes. The keep rule is "keep everything"
  (retention.ts). The owner has said storage is fine, but nothing yet says which tables grow and by how much a year.

**What we build.** Seven layers, each with one owner module, one contract and one target:

1. **Ingestion.** One reader framework. Every outside request goes through one place, which handles pacing per host,
   cadence, cursors, quotas and refusal memory. Each host belongs to exactly one job lane.
2. **Raw store.** Append-only fetch records and typed rows as received, with source and fetch time.
3. **Clean, point-in-time store.** Typed observations stamped with when they became known, de-duplicated, with
   publication lags.
4. **Derived features and daily rollups.** Jobs with dependencies that are safe to re-run and can backfill.
5. **Models.** The existing register stays the source of truth. A results record is added: harness result after costs,
   version and inputs.
6. **Serving.** One ready-made snapshot per tab section, read from the store in one request. A page view never makes an
   outside call. Every figure carries its source, as-of time and freshness, and a saved copy is the fallback.
7. **Observability.** Per feed, per host, per tab and per job: freshness, quality, quotas, step times, database size by
   table, and alerts.

**How it runs on what we have.** The collector is split into about five *lanes*, each its own 300 s Vercel function:
grading and prices, stock scans, feeds, exchanges, and housekeeping. The GitHub watch calls them in the same 10-minute
database window, so each run gets about five times the time at no new cost. A `job_runs` table holds the leases, the
state of each run and the cursors. Long backfills run as scripts on a GitHub Actions runner, which can run up to 6 hours.
A worker off Vercel is an owner decision. Options are in section 3.5.

**Order of work.** Phase 0 ships the three ready patches (apiaudit, betsconn, sources3). Phase 1 adds the lanes and
jobs. Phase 2 adds the tab snapshot contract, after stocks5. Phase 3 is the reader framework and becomes the core of
feeds3. Phase 4 adds the point-in-time store, the base models4 needs. Phase 5 is the exchange data (betsvalue,
betstrades). Phase 6 adds rollups and indexes. Phase 7 is models4 on the new store. Phase 8 is the SLO dashboard. Each
phase is one or two builder-sized pieces. The table is in section 6.

---

## 1. Today: an honest map

### 1.1 How data moves now

```
             GitHub Actions "Watch" (:07 and :37)            Vercel cron (12:15, 21:45 UTC)
                        │ /api/tick (open only :00-:10, :30-:40)        │ /api/collect (secret)
                        ▼                                               ▼
        runCollector: 112 steps, one function, ~195 s ──► Neon: 29 tables + kv (most feeds, overwritten)
                        │ then runBets (exchanges, ≤ rest of 270 s)       ▲            ▲
                        ▼                                                 │            │
     outside hosts (Yahoo, Kalshi, Polymarket, Nasdaq, Coinbase, ~150 more) ◄─────────┤
                        ▲                                                              │
   browser ─ useEffect ─► 227 server fns ─► (a) SQL / kv reads ─────────────────────────┘
      │                                   (b) loadFeed / runSections: outside read when stale  ◄── page view
      │                                   (c) 8 stored page answers: serve, refresh after reply ◄── page view
      │                                   (d) 12 files: direct fetch on every call               ◄── page view
      └─ WebSockets in the browser: Yahoo streamer, Coinbase, Kraken, Pyth (live prices)
   GitHub jobs also save public/snapshots (Under $10, Explosive) and the macro snapshot, and run daily health/db checks.
```

Counts, from reading `4c0dc53`:

| Thing | Count | Where |
|---|---|---|
| Tabs | 42 | `src/lib/nav.ts`, `src/lib/site-map.ts` |
| Server-function files / server functions | 122 / 227 | `src/lib/*.functions.ts` |
| Server-function files answered from a stored page answer | 8 (weather, economy, politics, props, NFL, context, catalysts, plays) | `stored-answer.server.ts`, `page-answers.server.ts` |
| Server-function files calling `fetch` directly | 12 (market: 14 sites; odds 2; board-trends, daily-tabs, intraday, lines, listed-directory, live-monitor, portfolio, ranges, stock-ranges-live, weather 1 each) | |
| Feed files on `loadFeed` (read-through on a stale page view) | 33; store-only mode used by 1 (`keyed-sources`) | `feed-cache.server.ts` |
| Feed files on `runSections` (read-through) | 6 | `feed-store.server.ts` |
| Server functions setting a caching header | 0 (the family gate makes every response `private, no-store` anyway) | `server/middleware/family-gate.ts` |
| Collector steps | 112, run in sequence in one function | `ledger.server.ts` runCollector |
| Tables | 29, plus `kv` | `migrations/`, `ensure` blocks |
| kv families with an expiry rule | 10; families with a keep rule: ~20; feed keys ~150 | `retention.ts` |
| Feeds tracked for cadence | 217 (all "unknown" at first deploy, filling in as they are read) | `feed-cadence.ts` |
| Registered tests | 172 (append-only) | `research/register.json` |
| Backtest scripts / generated result files | 114 / committed TS files in `src/lib` | `scripts/backtest-*.mjs` |

### 1.2 Every tab: what it shows, where it comes from, how fresh, how it fails

Freshness here is the *designed* cadence read from the code. Live ages were not measured, because no outside request was
allowed in this round. The `network` and `feeds` blocks of `/api/health?detail=1` will measure them once apiaudit ships.
"Collector" means one of the ~48 runs a day. "Fan-out" is how many server-function files the tab's components reach (a
lower bound on round trips per open).

| Group | Tab | Shows | Comes from | Fresh (designed) | Fan-out | Failure modes seen or built in |
|---|---|---|---|---|---|---|
| Start | Today | Digest: windows, futures/world, after hours, squeeze, explosive entries, coin drivers, catalysts, exchange movers, watchlist, track record | board (kv, collector ≤20 min), buying-windows, after-hours, squeeze, explosive-board, crypto-drivers, catalysts, congress, bets-board, live-monitor (Yahoo poll), free-sweep-2 feeds, market context answer | 20-30 min; live parts 15 s | 19 | 9 of 18 sections said "Loading…" when the site map was read; live-monitor polls Yahoo every 15 s per open tab |
| Start | Today's board | Every rule's flags, scoreboards | `board.server` kv (collector), after-hours, catalysts, live-monitor | ≤20 min in session | 4 | Shares Today's slow first paint |
| Look up | Market page | One symbol: chart, signals, events, flows, news | market.functions (loadSeries 10 y, no cache; Yahoo, Coinbase direct), news, options, SEC readers | per view | many | Outside read on every open; SEC readers on a refused host (apiaudit OD6) |
| Look up | Stock prices | Every listed name, dark pool, catalysts | listed-directory (Yahoo spark, in-process cache), keyed-sources (FINRA weekly, store only), free-sweep-2 | 15-60 s quotes; weekly FINRA | 3 | Three separate Yahoo caches across modules |
| Look up | Crypto prices | Coins, flows, derivatives, network, developers | browser streams (Coinbase/Kraken/Pyth), exchange-board (outside readers in-process), bitcoin-network/crypto-derivatives feeds, crypto-dev kv, macro-extra | seconds (stream); feeds 1 min-6 h | 7 | Feeds read on a stale page view |
| Look up | Futures prices | Indexes, rates, energy, metals, crops; CFTC positioning | macro-markets kv (collector), tab-extras (80 Yahoo charts, 5-min cache), crop progress (store only) | 5 min-1 week | 6 | Bursts of 5-8 parallel Yahoo charts (apiaudit) |
| Look up | Commodities | Cash prices, supply shock, NASS, global macro | commodities, supply-shock, nass-quickstats (kv), global-macro, macro-markets, tab-extras | 1-72 h | 8 | NASS cattle-on-feed series stuck at Jul 1 (CONTINUE, open) |
| Look up | Currencies | Pairs live, carry, central-bank days | market quotes, macro-markets, tab-extras | seconds-6 h | 5 | |
| Look up | Strategic materials | Government-backed mines, awards, filings | strategic kv (collector), govinfo, news-pipeline, live-monitor | 2 h-1 day | 4 | |
| Look up | Live movers | Movers, halts, after hours | live-monitor, live-now, live-top, halts (desk-rendered) | 15 s poll | desk | Biggest Yahoo load on the site |
| Find stocks | Buying windows | Windows from passed signals | buying-windows kv (collector), catalysts, congress, live-monitor | per collector run | 5 | |
| Find stocks | Screener | Every instrument, filters | screener kv (`screen-board`), backdrop, breakout, exploder-forward | daily scan | 3 | Scan is a heavy step (45 s floor), starved before the 12-08 fix |
| Find stocks | Under $10 | Cheap lists, growth, context | cheap, cheap-growth, cheap-context, options-*, squeeze, drivers… | per collector run | 22 | Saved copy in public/snapshots (3 times on weekdays): the only tabs besides Explosive with a DB-down fallback |
| Find stocks | Explosive | Board, v2/v3, squeeze, drivers, radar, research | explosive-board kv, explosive-v2, exploder-forward, coin-desk, intraday (direct Yahoo) and 20 more | per collector run; parts live | 25 | Blank body while loading (owner screenshot); saved copy exists but only loads after the fetches fail |
| Find stocks | Volume spikes | Heavy-volume days | volume kv (collector `spikes`), catalysts, daily-tabs (direct Yahoo) | daily | 5 | `spikes` was skipped 10 times for time |
| Find stocks | Chart patterns | Patterns, revenue jumps | backdrop kv/SQL | daily | 1 | |
| Find stocks | Top-ranked (monthly) | The strongest tenth | plays stored answer (10 min) ← collectPlays (daily re-read of ~2,488 symbols' monthly closes) | monthly list, daily re-read | desk | `plays` was skipped 24 times; daily re-read is waste (apiaudit OD4) |
| Find stocks | Model picks score | Learned score per stock | picks kv (monthly run sliced across runs), model, options-lean, stock-facts | monthly | 6 | Slices across runs (kv `picks-monthly:`) |
| Flows | Options | Unusual prints, chains, explorer, flow, lean | options-* kv (collector), options-chain (delayed chain per page, kv 2 d) | 15 min-1 day | 11 | Chain read on a page view |
| Flows | Politicians' trades | House filings | congress_filings / congress_trades tables (collector) | hours | 3 | Senate source pending (owner) |
| Flows | News | Stream, by ticker, attention, health, film | news_items table (collector), news-board (keyed news, per-instance caps), ai-attention, health-signals feeds | 10 min-1 day | 7 | Keyed news caps are per instance (apiaudit OD1) |
| Flows | Crypto developers | Commit activity ranking | crypto-dev kv (collector, rotation) + seed file | daily rotation | 1 | npm 429s during the seed (not retried) |
| Bets | Kalshi / Polymarket / Both | Lists, strategy, mispriced, PM edge, history, health | `bets` table (runBets ≤30 min old), bet_marks, bet_results, gap_checks, pm-edge, polymarket-history (outside on view) | 30-60 min lists; live quotes on view | 9 | Partial Kalshi walks, grading backlog, closed-listed rows (betsconn); the gaps panel ran ~25 exchange requests per open (betsconn) |
| Bets | Weather bets | Forecast vs exchange price | weather stored answer (priced: refreshed after reply on view) ← NWS, Open-Meteo, Kalshi; weather-live sections | 10-30 min | 3 | A stale view starts an exchange read after the reply |
| Bets | Politics bets | Election/policy bets | odds stored answer (priced), politics-extra, free sweeps | 10 min | 5 | Same as weather |
| Bets | NFL / props / other sports | Games, lines, model, props, slate, DFS | nfl answer (5 min), props answer (10 min), nfl-desk, dfs, sports-slate tables/kv | 5-10 min; weekly model | 2-7 | Six-hour props-gate turn; Bovada page read before the slot check (apiaudit) |
| Economy | Economic calendar | Releases, Fed, money markets, banks | econ-calendar (BEA/Census, duplicate readers), macro-extra (kv 30 min, 2 × 7.7 MB Cleveland nowcast), odds answer | 30 min-1 day | 4 | Cadence far shorter than the sources' (apiaudit OD5) |
| Economy | Macro tests | Rates and inflation states | macro.functions (9 FRED series every 30 min, no single-flight), generated results | 30 min; monthly scoring | desk | |
| Yours | My holdings | Holdings in this browser + context | browser storage + 19 server-function files incl. FINRA per holding | mixed | 19 | Heavy fan-out for a personal page |
| Yours | Model portfolio / $1K challenge | Model holdings and the $1,000 run | portfolio (direct fetch), model-portfolio kv, challenge kv | daily | 1-4 | |
| Tests | What passed / Tests / Record / Model / Sources / Changelog | Verdicts, register, every call, scorecards, sources, changes | register.json + generated files; estimates table; collector_runs; data-quality; connection check (~110 probes when stale, started by a page view) | per run; monthly | 0-10 | The Sources/Model page view starts probes (rationed 30 min; ok stands 2 h after apiaudit) |

### 1.3 Pain points, with evidence

1. **Blank or slow first paint.** No route loader, so the shell paints and then every component fetches on its own
   (`useEffect` → server function). Fan-out per tab is up to 25 files, each with its own database round trip (Neon over
   HTTP). Only Under $10 and Explosive have a saved copy, and it is read after the live read fails, not before.
   Evidence: site map read on 2026-12-08 ("Loading…" in 9 of Today's 18 sections), the owner's Explosive screenshot,
   and stocks5's brief.
2. **Outside requests caused by page views.** Four paths: loadFeed/runSections read-through (39 files); 8 stored answers
   whose refresh runs after the reply (four of them carry exchange prices, so a view can start a Kalshi read); 12
   direct-fetch server-function files; and the connection check started by the Model and Sources pages. apiaudit
   estimates Yahoo alone at 10,000-30,000 requests a day, mostly the 15 s live-monitor poll.
3. **98-160 direct fetch sites.** apiaudit found ~266 files naming an outside address and ~160 making requests. Before
   its patch, 7 used polite-fetch. Its patch moves 52 readers onto `politeFetch`. Kalshi/Polymarket (betsconn) and
   sources3's new readers are separate. Yahoo, Nasdaq, Coinbase and SEC calls inside `*.server.ts` and
   `market.functions.ts` remain direct.
4. **Four ways to keep a copy.** `loadFeed` (kv `feed:`), `runSections` (kv `<prefix>:<section>`), `storedAnswer` (kv
   `page:`) and `outsideMemo` (in-process, 1-10 min). On top of those, dozens of module-level `Map` caches (305 lib files
   mention a Map/memo/cache) and per-step kv families. Each has its own refusal rule: an hour's in-process hold, a day's
   kv pause per feed, a day's pause per host per prefix, and bets-guard's own queue.
5. **Collector time limits.** One function holds 112 steps. TICK_MS is 270 s: the collector gets 195 s and the
   exchanges' run the rest. There are heavy-step floors and ceilings, idle checks, an alternating grading order and a
   25 s grading reserve. All of it exists to fit one box. In 529 runs, 5.7% were starved and 14 failed (2026-12-08).
   betsconn's per-exchange shares, betstrades' trade walk and feeds3's new feeds would all add to the same box.
6. **Partial walks restart.** The Kalshi list walk is bounded by one function's share, so it stores "22 pages,
   partial" and starts again next run. betsconn adds a cursor. The same pattern applies to scan wide, factor tilts, SEC
   history and picks (each invented its own slice-and-resume in kv).
7. **Duplicated logic.** Three Yahoo 1d/1m spark caches. Eight URLs each read by two modules: EIA gas, BEA release
   dates, the Census calendar, Nasdaq earnings dates, Treasury auctions, SEC company tickers, BLS series, and Coinbase
   candles/Deribit funding. Two BLS paths read the same series.
8. **Tables without keep rules, and overwritten history.** The `kv` families "overwritten in place" (feeds, per-stock
   figures, options cards, sentiment, SEC fundamentals) keep no history, which is the opposite of what the models need.
   `media:` grows with no ceiling. `bet_ticks`, `bet_marks`, `outside_observations` and soon `bet_trades` grow forever
   under the keep rule, with no rollup that would let them be thinned on purpose.
9. **Quotas counted per instance.** The Odds API (~90% of its monthly credits), Alpha Vantage, Guardian, NYT and GNews
   caps are per serverless instance (apiaudit).
10. **Database compute.** The 2026-12-05 outage (compute quota) led to the tick window rule. Any plan that reads more
    often must either keep the database asleep between windows or be an owner spend decision.

---

## 2. Target architecture

One principle runs through every layer. **Outside data enters in exactly one place (ingestion), is kept as it
arrived, is cleaned into point-in-time rows, is turned into features and snapshots by jobs, and is served to pages from
the store only.** The only exception is live prices. They keep streaming into the browser from the exchanges'
public sockets. The owner's rule "live data is never compromised" stands.

### Layer 1. Ingestion: one reader framework

*Plain words:* every source is described once: what host, how often, what it costs, where it stops, what it does after
a refusal. One engine runs all of them politely.

*Contract (`src/lib/ingest/reader.ts`, new; supersedes `loadFeed`, `runSections`, `politeFetch` call sites):*

```ts
type ReaderSpec<Raw, Row> = {
  id: string;                 // "fred:DGS10", "kalshi:markets", "yahoo:spark"
  host: string;               // one host per reader; a reader never switches host or client
  lane: Lane;                 // the one job lane that may call this host (section 3)
  cadence: Cadence;           // "every 6h" | "weekdays 13:30 ET" | "after release calendar says" | "cursor until caught up"
  conditional?: boolean;      // ETag / If-Modified-Since / updated-since / min_ts
  cursor?: CursorSpec;        // where the next read starts (kept in job_runs / reader_state)
  quota?: { key: string; perDay?: number; perMonth?: number; perMinute?: number }; // counted in the DB, all instances
  budgetMs: number; timeoutMs: number;
  read: (get: PoliteGetter, state: ReaderState) => Promise<Raw>;
  parse: (raw: Raw, fetchedAt: number) => Row[];          // typed rows, schema-checked
  checks?: QualityCheck<Row>[];                           // range, jump, duplicate, gap, staleness vs cadence
  publicationLagMs?: number | ((row: Row) => number);     // when a row became knowable (layer 3)
};
```

- **Pacing per host** shared across processes: the host's lane is the only caller (section 3.2), so the in-process
  turn queue in polite-fetch is enough inside the lane. betsconn's exchange pacer becomes the pacer for the two
  exchange hosts.
- **Refusal memory** moves to one table, `host_state(host, paused_until, last_status, retry_after_s, refusals_day,
  requests_hour, …)`. It replaces the per-feed day pause, the per-prefix host pause and the in-process hour hold. A
  refusal pauses that host (or endpoint, where the exchange says so) for the longest of: its Retry-After, a day for
  403/451/challenge, or the existing rules. It is never worked around.
- **Quotas** are counted in the database per key (apiaudit OD1). A reader whose quota is spent makes no request.
- **Refused-hosts list** (`~/.config/pulse-desk/refused-hosts.txt` and the builders' brief list) becomes a checked-in
  `src/lib/ingest/refused-hosts.ts`. A test fails if any reader names one (this would catch mesonet and SEC, apiaudit
  OD6/OD7).
- *Owner module:* ingest. *Target:* 0 outside requests started by a page view (except the browser's live sockets).
  Every request goes through the engine (a test greps for `fetch(` outside `ingest/`). Per host: refusals ≤ 1 a week;
  no keyed quota over 80% (watch) or 100% (never).

### Layer 2. Raw store: as received

*Plain words:* we keep what each source said and when we asked. That lets us re-parse, prove a figure and audit a
refusal.

- `fetch_log` (append-only): `id, reader_id, host, url_template, status, bytes, content_hash, etag, last_modified,
  fetched_at, ms, outcome (ok/not-modified/refused/failed), rows_written`. One row per request. apiaudit's hourly
  tally (`0046_api_tally.sql`) becomes a rollup of this table, or stays as the cheap counter if the per-request row is
  judged too heavy (decision in phase 3; at ~30k requests a day it is ~3 MB a day).
- **Typed rows as received** go straight into the layer-3 tables with `fetched_at` and `source`. Re-parsing comes from
  the payload archive, not the database.
- **Payload archive** (optional, owner decision D3): the compressed raw body for readers marked `archive: true` (fragile
  parsers, small files, the sources the models use). Candidates are Vercel Blob, Cloudflare R2 (has a free tier) or
  none. The database does not hold raw bodies.
- *Owner module:* ingest. *Target:* every stored figure can be traced to a fetch_log row: `(reader_id, fetched_at)`
  is on every layer-3 row.

### Layer 3. Clean, point-in-time store

*Plain words:* every number is kept with **when it was true**, **when we could have known it** and **when we read
it**. A later revision is a new row, never an overwrite. This is what makes backtests honest and what models4 asks for.

Two shapes cover almost everything:

- **Series observations** (macro, rates, crypto derivatives, flows, sentiment, weather obs, FINRA, Census, NASS, EIA,
  Treasury, CFTC):
  `series(series_id pk, source, unit, frequency, description, publication_lag, reader_id)` and
  `observations(series_id, period_start, period_end, value, known_at, fetched_at, revision int, pk(series_id,
  period_start, revision))`. `known_at` is the release time where the source gives it, else `fetched_at`, never
  earlier. A new reading writes a row only when the value differs from the last revision. That keeps growth to real
  changes.
- **Entity facts** (per stock, per coin, per bet question: fundamentals, analyst targets, insider and congress filings,
  options card summaries, short interest, earnings dates): `facts(entity, fact, value jsonb, as_of, known_at,
  fetched_at, pk(entity, fact, as_of, known_at))`. This replaces the kv families now overwritten in place. The latest
  view is a `distinct on` or a small `facts_latest` table kept by the same job.

Existing tables stay. They already are point-in-time stores: `price_points`, `screen_days`, `estimates`, `bets` (list,
current), `bet_marks` (daily), `bet_ticks`, `bet_trades`, `bet_results`, `outside_observations`, `congress_*`,
`news_items`. Layer 3 adds the missing `known_at` where a table lacks it (bet_trades has `at`; congress has
`filing_date` as known_at).

- *Owner module:* store. *Target:* no look-ahead. A test re-plays a day: every feature row for day D has `known_at` ≤
  the decision time. Every feed listed by models4 has history starting the day its reader moves over (D-day stamped in
  the coverage report).

### Layer 4. Derived features and daily rollups

*Plain words:* jobs turn the store into the figures pages and models use: daily bars, per-market trade summaries,
features per stock per day. Each job can be re-run for any past day and gives the same answer.

- **Job spec** (`src/lib/jobs/registry.ts`): `{ id, lane, inputs: [tables/series], outputs: [tables], slot: "day" |
  "session" | "hour" | "month", dependsOn: [job ids], budgetMs, backfill: (from, to) => slots }`. A job writes
  `on conflict (key) do update` for its slot, so a re-run replaces its own output and never doubles it.
- **Rollups** (first set): `daily_bars` from price_points and Yahoo history; `bet_marks` is already daily; trade
  rollups per market per day (betstrades); `observations_daily` where a series ticks faster than daily; `job_runs`
  rolled to `job_stats_daily` for the dashboard.
- **Features** (models4 builds them on this): `features_daily(entity, day, feature, value, known_at, job_version)`, long
  format. A feature is defined once with its inputs and lag. The coverage report reads which features exist for which
  universe and since when.
- **Backfill**: a job's `backfill(from, to)` runs on the GitHub Actions runner (section 3.4) in slots, resumable from
  `job_runs`.
- *Owner module:* jobs. *Target:* each job's last good slot is no older than its cadence plus its budget. A backfill of
  any day reproduces the stored rows byte-for-byte (a test on fixtures).

### Layer 5. Models

*Plain words:* a model is shown only when its registered test passed after costs. Its result names the version and
data that produced it.

- `research/register.json` stays the append-only registry (172 entries). It holds what is tested, the pass rule, when
  it was registered, and kill rules.
- **Results record** (new): `research/results/<register-id>.json` (generated, committed). It has `{ id, harness_version,
  code_hash, inputs: [series/feature ids with as-of ranges], window, costs_model, metrics, verdict, scored_at }`. The
  daily forward grading already in `estimates` stays the live record.
- **One harness** (models4 §2) in `research/harness/`: walk-forward, purging/embargo, costs, baselines, FDR across the
  register.
- **Serving rule**: a tab asks `modelStatus(id)` and gets `passed | failed | pending | not-registered`, and shows Up/Down
  only on `passed` (already the site's rule; it becomes one function instead of scattered TestLinks).
- *Owner module:* research. *Target:* 100% of on-screen model claims map to a passed results record. A results file is
  never edited, only superseded by a new id.

### Layer 6. Serving: one data contract per tab

*Plain words:* opening a tab reads one ready-made answer from our own database. It paints at once, says how old it is
and where it came from, and never waits on another website.

```ts
type Section<T> = {
  tab: TabId; section: string;          // matches site-map section ids
  data: T;
  asOf: string;                         // the time the figures describe (session close, release time, read time)
  builtAt: string;                      // when the snapshot job wrote it
  sources: Array<{ name: string; readAt: string | null; state: "ok" | "late" | "paused" | "failing" }>;
  freshnessBudgetMs: number;            // the tab's promise (section 5)
  stale: boolean;                       // builtAt older than the budget: shown, labelled with its age
  note?: string;                        // a plain sentence when something is missing
};
```

- **Storage:** `snapshots(tab, section, data jsonb, as_of, built_at, budget_ms, sources jsonb, pk(tab, section))`,
  written by snapshot jobs (layer 4). It replaces the eight `page:` answers and the per-tab kv boards (`board`,
  `screen-board`, `explosive-board`, …). Those keys stay readable during the move.
- **Read path:** one server function `loadTab(tab)` returns every section of a tab in one query. The client uses
  `useTab(tab)` for a stored-first paint and refreshes in the background on a timer equal to the budget. Live overlays
  (stream prices) go on top. Fan-out drops from up to 25 round trips to 1 per tab.
- **No outside call on a page view:** `loadFeed`/`runSections` default to store-only. Read-through survives only as a
  development tool. The connection check runs only from its job.
- **Saved-copy fallback:** the GitHub snapshot job (now Under $10 and Explosive) writes `public/snapshots/<tab>.json`
  for every tab whose data is not personal. When the database does not answer, `useTab` shows it with its time.
- **Caching:** the family gate sets `private, no-store` on everything. Within that, `loadTab` answers with
  `Cache-Control: private, max-age=<min(budget/4, 60 s)>, stale-while-revalidate=<budget>` and an ETag of `built_at`,
  so a returning browser revalidates cheaply (the gate's rule allows `private`; the gate must be changed to keep a
  `private, max-age` header instead of replacing it). Shared CDN caching is possible only if the owner makes some data
  public (D6).
- **Live prices**: browser sockets (Yahoo streamer, Coinbase, Kraken, Pyth), unchanged. The server-side 15 s Yahoo
  poll is replaced by one `quotes` job writing `quotes_latest` every minute in the window (apiaudit OD2), so every tab
  reads the same quotes. Off-window and out of hours, the label says "delayed" with its age.
- *Owner module:* serve. *Target:* section 5.

### Layer 7. Observability

*Plain words:* one page says, for every feed, host, job and tab, whether it is on time, and the site warns before a
visitor notices.

- **Per feed**: cadence state (exists: `feed-cadence.ts`), quality checks from the reader spec, cross-source agreement
  (feeds3).
- **Per host**: requests/refusals/failures per hour and day, cache hit rate, quota lines (apiaudit's `network` block),
  plus exchange counters (betsconn's `bets.picture.requests`).
- **Per job**: last good slot, lag, ms (p50/p90), rows written, failures in a row (from `job_runs`). This replaces
  collector-stats' parsing of step notes.
- **Per tab**: each section's `builtAt` against its budget → `ok | late | missing`. A tab is green only if every section
  is.
- **Database**: size by table and by kv family per day (db-audit `growth` + `kvPrefixes`, kept daily in a
  `db_size_daily` table so a year's forecast is a query).
- **Alerts**: the GitHub "Watch" and "Daily health" jobs already fail (and GitHub e-mails the owner) when `/api/health`
  is 503. `/api/health` gains `tabs` and `jobs` blocks. A tab late past twice its budget, or a job failing three slots in
  a row, turns health 503. E-mail via Resend stays off until the owner sets its keys.
- *Owner module:* health. *Target:* any user-visible staleness shows on `/api/health?detail=1` within one window.

---

## 3. Scheduling on what we have (Vercel functions + cron + Neon + GitHub Actions)

### 3.1 The constraints

- **Vercel Hobby with Fluid compute:** at most 300 s per function (`function-limits.ts`). Vercel's own cron on Hobby
  runs at most once a day per entry (two entries exist: 12:15 and 21:45 UTC).
- **GitHub Actions is the real clock:** "Watch" at :07 and :37 (48 a day) nudges `/api/tick`. GitHub's scheduled runs
  can start minutes late; the tick window (:00-:10, :30-:40) tolerates that up to 3 minutes. Free minutes depend on
  whether the repo is public (unlimited) or private (2,000 a month on the free plan). Watch already uses ≥1 billed
  minute a run, so ~1,440 a month if private. **Check before adding more** (D10).
- **Neon compute:** the database should be awake only inside the windows (the 2026-12-05 lesson). Parallel lanes in one
  window use the same awake time, so the extra cost is small. More windows would cost more.

### 3.2 Split the collector into lanes

Keep the schedule. Change what one nudge does: instead of one 112-step function, the Watch job calls **five lane
endpoints at once**, each its own Vercel invocation with its own 300 s:

| Lane | Jobs (today's steps) | Hosts it owns | Why together |
|---|---|---|---|
| `grade` | every `grade *`/`settle *` step, entries/exits, btc, crowd, board, buying windows, picks, model portfolio, challenge, store stats | reads mostly the DB; Yahoo for closes (shared with `stocks` via the quotes table) | Time-critical forward records. Running first and alone means it is never starved |
| `stocks` | scan, scan wide, listings, spikes, plays, explosive*, cheap*, growth, squeeze*, drivers*, breakout, options*, after hours, premarket, halts, factor tilts, catalysts, sentiment*, analyst insider, short interest, quotes | query1/query2.finance.yahoo.com, api.nasdaq.com, data.alpaca.markets, cdn.finra.org | The Yahoo and Nasdaq load in one place, one pacer |
| `feeds` | keyless/keyed feeds, macro markets, market wide, NASS, fed money, French factors, global macro, commodities, strategic, govinfo, news sources, crypto dev, coin flow/drivers, sec history, model sources, congress, page answers → snapshots | ~140 low-volume hosts (FRED, BLS, BEA, EIA, Treasury, OFR, BIS, NASS, Census, GovInfo, GitHub, Coinbase, OKX, Deribit, …) | Many small hosts; each reader is due on its own cadence |
| `bets` | runBets: lists, grading, gaps, strategy, trades (betstrades), weather/politics exchange prices | api.elections.kalshi.com, gamma-api / clob / data-api.polymarket.com | betsconn's pacer and shares; nothing else may call these hosts |
| `house` | db upkeep, price audit, data quality, connection check (now a job, not a page view), snapshot builds, daily rollups, `db_size_daily` | the site's own DB; one probe per host (rationed) | Cheap, runs after the others in the window |

Rules:
- **A host belongs to one lane.** A registry test fails if two lanes' readers name the same host. That keeps the
  in-process polite-fetch and exchange pacer valid across parallel lanes, with no distributed lock per request.
  Readers on a shared host (e.g. Coinbase, used by `feeds` coin flow and `stocks` quotes) move to one lane, or read the
  other lane's stored rows.
- **Inside a lane**, jobs run in priority order. A job declares `budgetMs` and is skipped when the remainder is less
  than its floor (today's planStep logic, per lane). A lane has ~270 s, so the starve rate should fall to ~0 without the
  alternating-order and reserve tricks.
- **The window is kept:** lanes run only inside :00-:10/:30-:40 (same as tickWindowOpen), so the database sleeps
  otherwise.
- **`/api/tick` stays** as the nudge for a browser or a late scheduler. It runs the `grade` lane only. Lanes are named
  in `/api/jobs?lane=<name>` behind CRON_SECRET.

### 3.3 Queueing, locking, retries

- **`job_runs`** (new table): `job, slot, lane, status (claimed/ok/degraded/failed/skipped), claimed_by, lease_until,
  started_at, finished_at, ms, rows, note, attempt, cursor jsonb`, with `pk(job, slot)`. It is claimed with the same
  single-statement pattern as `run-lock.ts` (`insert … on conflict do update … where lease expired returning`). That
  works on Neon's HTTP driver with no transaction held open.
- **Leases** are slot-scoped. Two lanes can never run the same job-slot, and a killed run's lease expires after the
  function limit plus a margin (today's STALE_MINUTES=7).
- **Due-ness**: `job is due ⇔ no ok row for its current slot ∧ dependencies' slots ok ∧ its reader hosts not paused ∧
  quota left`. The dispatcher reads that in one query per lane.
- **Retries**: a failed slot is retried next window with backoff (1, 2, 4 windows, capped at its cadence). A refused
  host pauses every job on that host (host_state), and those jobs show `skipped: <host> paused until …`, not "failed".
- **Cursors**: walks (Kalshi list, Kalshi/Polymarket trades, scan wide, SEC history, picks slices, factor tilts) keep
  their cursor in `job_runs.cursor` for the current slot and resume next window. That replaces the six kv-based resume
  schemes.
- **Idempotency**: every job writes by slot key. A re-run of a slot overwrites its own output and nothing else.

### 3.4 Backfills and long jobs

- **GitHub Actions runner** (job timeout up to 6 h): `scripts/jobs-backfill.mjs <job> <from> <to>` runs a job's
  `backfill` slots against Neon with `DATABASE_URL` held as a repository secret. It uses the same reader engine, the
  same host_state and quotas, and the same refused-hosts list. The runner's IP differs from Vercel's, so a host that
  refuses one may answer the other. **The refusal is still honoured**: host_state is shared, and the runner never reads
  a host that is paused.
- Backfills run outside the tick windows by design (one long session, then the DB sleeps). Each run is logged in
  `job_runs` with `lane = 'backfill'`.
- Research scripts that now download to `data/cache` on the owner's machine stay as they are. Nothing new reads outside
  hosts from the owner's machine (Kalshi refuses it).

### 3.5 Would a worker elsewhere pay? (owner decision D1, no spend implied)

The lanes above should be enough for everything queued (betsconn, betstrades, feeds3, models4). A persistent worker is
only justified for **streaming ingestion**: Kalshi's or Polymarket's WebSocket trade feeds, a server-side quote stream
replacing polling, or minute-level jobs.

| Option | Cost | Gains | Costs / risks |
|---|---|---|---|
| A. Lanes on Vercel Hobby + GitHub Actions (recommended first) | 0 | 5 × 270 s per window; no new account | Half-hour granularity; GitHub cron can start late; Actions minutes if the repo is private |
| B. GitHub Actions for backfills only | 0 within the free minutes | Hours-long jobs, same code | Not a live worker; minutes budget |
| C. Vercel Pro | ~$20/month | 800 s functions, per-minute cron | Spend; still no sockets held open |
| D. Upstash QStash (free tier) or similar queue | 0 on the free tier | Retries and fan-out of lane calls with delays | Another account and secret; Vercel still does the work |
| E. Small always-on VM (Oracle Cloud free tier, or a ~$5/month VPS) | 0-5/month | Holds WebSockets (exchange trades, quotes), minute cadences, no 300 s limit | An account to create (owner); a machine to keep patched; a third IP for exchanges; DB awake more often (Neon compute) |
| F. Neon `pg_cron` | depends on plan | Housekeeping inside the DB | Cannot do outside reads; plan-dependent |

Recommendation: A now, B for backfills in phase 4, and revisit E only if betstrades shows the trade tapes cannot be
kept up by polling inside the bets lane's budget.

---

## 4. Data management

### 4.1 Rules per table (respecting "data is kept")

The owner's standing rule (retention.ts) is **keep**. The plan keeps every raw row unless the owner says otherwise
(D2). What changes is that every growing store gets (a) a rollup, so pages and models never scan raw rows, and (b) a
line in the daily size report.

| Store | What it holds | Keep | Rollup / read path | Growth driver |
|---|---|---|---|---|
| `price_points` | Prices the collector saw (scored board) | keep | `daily_bars` (new); store-stats kv | ~48 runs × board size |
| `screen_days` | Daily scan per symbol | keep | screen-board snapshot | ~2,500-4,000 rows a session |
| `estimates` | Every forward call and its grade | keep (the record) | per-kind tallies in SQL | grows with each forward test |
| `collector_runs` → `job_runs` | Run notes | keep; notes over 90 days could be trimmed to status + ms (D2) | `job_stats_daily` | 48-240 rows a day |
| `bets` | Current exchange lists (~123k open) | current state, upserted | indexed views | churn, not growth |
| `bet_marks` | Daily marks per question | keep | is itself the daily rollup | ~120k a day at current coverage (estimate; measured 2026-12-28: median 12,847 a day over 12-14 to 12-27, at most 15,448, +3.8 MB a day, 78.0 MB in all: research/weak46/audit.md) |
| `bet_ticks` | Intraday ticks for tracked pairs | keep, or age out after rolling to hourly (D2) | hourly rollup (new) | depends on pairs tracked |
| `bet_trades` | Trade tapes (today ~60 strategy pairs; betstrades: the whole exchange) | keep raw, or age out after the daily rollup (D2; betstrades suggests "later") | `bet_trades_daily` (betstrades) | **the largest new driver**: measure the first week |
| `bet_results`, `arb_*`, `gap_*`, `outside_*` | Grades, cross-venue checks, outside sources | keep | existing indexes | small to moderate |
| `congress_*`, `news_items`, `dfs_*` | Filings, headlines, slates | keep | per-tab snapshots | small |
| `observations` (new) | Every series value with revisions | keep | `observations_daily` for fast series | small: changes only |
| `facts` (new) | Per-entity facts with as-of/known-at | keep | `facts_latest` | replaces kv overwrites; ~one row per changed fact |
| `features_daily` (new) | Model features | keep (re-derivable) | none | universe × features × days: size it in models4 |
| `snapshots` (new) | One row per tab section | current only (overwritten) | n/a | bounded (~300 rows) |
| `fetch_log` (new) | One row per outside request | 90 days raw, then the hourly tally only (D2), or tally only | hourly tally (0046) | ~30k rows a day before the polling fix |
| `kv` | Locks, small state, legacy copies | expiry rules as now; legacy families retire as they move to `facts`/`snapshots` | | shrinks over the roadmap |
| `kv media:` | Headline counts per question | the one family with no ceiling: 30-day trim is already an open owner question | | grows with questions opened |

### 4.2 Growth forecast

- **Measured:** 204 MB (2026-12-06), 236 MB (12-07), 276 MB (12-08). The db-audit growth query said +26 MB a day on
  12-08. The three daily checks give about +36 MB a day.
- **Straight line, no new collection:** +0.8 to +1.1 GB a month, so **~10-13 GB a year**.
- **New drivers:** betstrades (whole Kalshi tape and Polymarket Data API trades): unknown until measured. At ~150
  bytes a row with its index, 200,000 trades a day would be ~30 MB a day, which roughly doubles the rate. betstrades'
  brief already asks it to report rows a day and DB growth. The plan adds a hard check: health turns amber when the
  7-day average growth exceeds 2× the 30-day average. Phase 6 adds the yearly forecast to the Database section.
- The owner has said storage is fine (2026-12-08). The forecast is there so the size is a known number, not a reason to
  delete.

### 4.3 Indexes

- **BRIN on time columns of append-only tables** (`price_points.at`, `bet_ticks.at`, `bet_trades.at`,
  `observations.known_at`, `fetch_log.fetched_at`). These are tiny next to the B-trees for range scans by time. Keep the
  existing B-trees that serve point lookups. Add each BRIN in a migration, then drop a B-tree only after
  `pg_stat_user_indexes` shows it unused for 14 days (db-audit's `unusedIndexes`).
- **New tables' keys:** `job_runs(job, slot)` pk and `(lane, status, lease_until)`; `observations(series_id,
  period_start, revision)` pk and `(series_id, known_at desc)`; `facts(entity, fact, known_at desc)`; `snapshots(tab,
  section)` pk; `features_daily(day, feature, entity)` pk with `(entity, feature, day)`.
- Hot queries flagged by db-audit (bets board spill 19 MB a call, cross-exchange pairs 13.2 s on 12-06) move to
  snapshot jobs, so no page runs them.

### 4.4 Partitioning (only where it pays)

Postgres partitioning pays when a table is large enough that vacuum, index size or "drop a month" matter. None of
today's tables needs it at ~0.3 GB total. Plan:
- **`bet_trades`:** if betstrades' measured rate puts it past ~5 GB in a year, create `bet_trades_p` partitioned by
  month from the start of new collection and keep the old table read-only beside it (a view unions both). This is
  additive: no table is rewritten.
- **`fetch_log`, `observations`, `features_daily`:** partition by month only if they pass ~2 GB. Re-check at each
  quarterly size review.
- Everything else: no partitioning.

---

## 5. The product promises and per-tab targets

### 5.1 What the backend promises every visitor

1. **Every figure says where it came from and when.** Source name and as-of time on every section (the `Section`
   contract), and the read time when it differs.
2. **No blank tab.** A tab paints its stored sections within one database read. With no database, it shows the saved
   copy and its time. With nothing at all, it says in a sentence what is missing and when it is next read. Never an
   empty body or an endless "Loading…".
3. **Freshness is stated, not implied.** A section older than its budget shows its age in amber. Live prices say
   "Live" only while their own trade time is under 60 s old (STREAM_LIVE_MS), else "delayed N min".
4. **No claim without a passed test.** Up/Down, "edge" and any pick-like wording only when `modelStatus(id) =
   passed`, after costs (models4, edgeaudit).
5. **Visiting a page never causes an outside request** from our servers (live sockets in the browser excepted).
6. **Polite to every source.** A refusal is honoured and never worked around, and quotas are never exceeded.

### 5.2 Targets per tab

"Paint" is time to the first stored section on a warm server (measured in the browser). "Server" is loadTab's p95.
"Budget" is the age at which a section turns amber.

| Tab group | Paint | Server p95 | Freshness budget (in session / out of session) | Also |
|---|---|---|---|---|
| Today, Today's board | ≤ 1.0 s | ≤ 300 ms | 30 min / until next session's first run; live strip 60 s | all sections from snapshots |
| Market page | ≤ 1.0 s (chart ≤ 2 s) | ≤ 400 ms | quotes 60 s live / delayed label; history daily | 10-year series from `daily_bars`, not Yahoo per view |
| Stock/Crypto/Futures/FX prices, Live movers | ≤ 1.0 s | ≤ 300 ms | stream 60 s; quotes table 1 min in window, 30 min out | Yahoo poll replaced by the quotes job |
| Commodities, Strategic, Economy, Macro | ≤ 1.0 s | ≤ 300 ms | each series ≤ 2× its source's cadence | release-time stamps |
| Find-stocks tabs | ≤ 1.0 s | ≤ 300 ms | 45 min in session / last session close | scan/plays never starved (lane) |
| Options, Congress, News, Crypto dev | ≤ 1.0 s | ≤ 300 ms | options 30 min; congress 6 h; news 15 min; dev 1 day | |
| Kalshi / Polymarket / Both | ≤ 1.0 s | ≤ 400 ms | lists 60 min; prices on question pages 2 min (pacer "live" share, cached) | grading lag ≤ 1 day after settlement |
| Weather, Politics, NFL, Props, Sports | ≤ 1.0 s | ≤ 300 ms | 15 min | priced copies never older than their keep time (existing rule) |
| Holdings, Portfolio, Challenge | ≤ 1.0 s | ≤ 400 ms | daily | personal data stays in the browser |
| Tests, Record, Model, Sources, Changelog | ≤ 1.0 s | ≤ 300 ms | daily; Record per run | Sources reads the job's stored check |
| Site-wide | 0 blank tabs (a nightly check opens all 42 and fails on an empty body); 0 page-view outside requests; job lanes starved ≤ 1% of runs; grading skipped 0 | | | |

---

## 6. Roadmap

Each phase is 1-2 builder-sized pieces under the house rules: max three builders, one test-running builder at a time,
patches against the newest origin/main, additive migrations, own tests + tsc + vite build. Migration numbers: 0046 is
taken by apiaudit's tally. New ones start at **0047**, and each phase claims its numbers when it starts.

| Phase | Name | Builders | Maps the queued briefs | Scope | Files | Migrations | Risk | How we know it worked |
|---|---|---|---|---|---|---|---|---|
| 0 | Ship what is ready | integration only | **apiaudit**, **betsconn**, **sources3** (patches ready, base 4c0dc53) | Integrate in CONTINUE's ship order: sources3 → betsconn → apiaudit (or as the integrator judges). No new design | as patched | 0046_api_tally | Merge conflicts in feed-cache/feed-store/ledger (apiaudit and sources3 both touch readers) | `/api/health?detail=1` shows `network` and `bets.picture.requests` with 24 h of counts; Kalshi walk not "partial" on 3 consecutive days; Polymarket closed-listed → ~0 |
| 0b | Stock tabs paint | 1 (running/queued) | **stocks5**, **edgeaudit** (research, no conflict) | As briefed: skeletons, stored-first paint, summary lines, accuracy | stock tab components | none | stocks5 builds its own stored-first pattern before phase 2 exists | stocks5's before/after paint times; its pattern is read by phase 2 |
| 1 | Lanes and jobs | 1 (+1 reviewer-sized follow-up) | prepares for betstrades and feeds3 | `job_runs`; `src/lib/jobs/registry.ts` wrapping today's 112 steps unchanged as jobs with lane, slot, budget and hosts; `/api/jobs?lane=`; Watch calls five lanes in parallel inside the window; `/api/tick` runs `grade` only; host-ownership test; `host_state` replacing the three refusal memories (dual-read for a week); collector-stats reads `job_runs` | ledger.server.ts (split only), collector-budget.ts, run-lock.ts, new jobs/*, routes/api/jobs.ts, .github/workflows/collect.yml, polite-fetch.ts, feed-cache/feed-store (pause source) | 0047_job_runs, 0048_host_state | **Timing of forward records**: steps move to lanes and run in parallel, so a grade may run at a different minute (D9). Mitigation: no step's code changes, `grade` keeps its inputs, and a one-week shadow compares graded rows run by run | 7 days: 0 starved `grade` runs, ≤1% starved overall; step p90s in health; no host in two lanes (test); DB awake minutes per day unchanged ±10% (Neon console) |
| 2 | Tab snapshot contract | 1-2 | absorbs stocks5's pattern; prerequisite for betsvalue UI | `Section<T>`, `snapshots` table, snapshot jobs per tab (start with Today, Explosive, Under $10, Bets), `loadTab` + `useTab`, saved copies for all non-personal tabs, `private, max-age` + ETag on loadTab (gate keeps them), `loadFeed`/`runSections` default store-only, connection check as a job, `tabs` block in health | new serve/*, desk.tsx data plumbing, family-gate.ts (keep a private max-age), stored-answer.server.ts (folded in), feed-cache/feed-store, snapshot workflow | 0049_snapshots | desk.tsx is a 6,700-line file shared with UI builders: run alone or after stocks5; priced answers must keep "never older than before" | Nightly 42-tab check: 0 empty bodies; paint ≤ 1 s on the five heaviest tabs; network tally shows 0 page-triggered requests for moved feeds |
| 3 | Reader framework (core of feeds3) | 1-2 | **feeds3** (freshness upgrades, quality monitors, our own API) is built on it | `ingest/reader.ts` spec + engine over polite-fetch; move loadFeed/runSections specs onto it (thin adapters first); DB-backed quotas (apiaudit OD1); refused-hosts test; `fetch_log` or tally decision; quality checks per reader; quotes job replacing the 15 s Yahoo poll (if D4 = yes); duplicate-URL readers merged (EIA gas, BEA dates, Census, Nasdaq earnings, Treasury auctions, SEC tickers, BLS) | ingest/*, outside/* (adapters), feed-cache/feed-store (become adapters), live-monitor, listed-directory, market.functions | 0050_fetch_log (if kept), 0051_quotas | Behaviour drift in 250 readers: move in batches with recorded fixtures; Yahoo endpoint swaps touch scored records (D4) | `grep fetch(` outside ingest/ = 0 (test); per-host requests/day before/after from the tally (target: Yahoo −80%); 0 quota watches; feeds3 monitors live on health and Sources |
| 4 | Point-in-time store | 1 | foundation for **models4** §1 | `series`, `observations`, `facts`(+`facts_latest`); readers write observations/facts beside their kv copy (dual-write); publication lags per series; coverage report; backfill runner on GitHub Actions for the series with free history (FRED/ALFRED vintages, Treasury, CFTC, EIA, FINRA files) | store/*, ingest readers (output side), scripts/jobs-backfill.mjs, .github/workflows/backfill.yml | 0052_observations, 0053_facts | Look-ahead mistakes in known_at; storage (small: changes only) | Replay test: no feature row with known_at > decision time; coverage report lists every models4 series with a start date; dual-write diff kv vs facts = 0 for a week |
| 5 | Exchange data | 1-2 (sequential) | **betsvalue** (first, per CONTINUE), then **betstrades** | As briefed, but as jobs in the `bets` lane through betsconn's pacer, with cursors in `job_runs`, trades into `bet_trades` with `bet_trades_daily` rollups, snapshots for the Trades sections | bets*, kalshi*, polymarket*, jobs registry entries | betstrades' additive bet_trades columns (number claimed then) | Exchange refusals: being connected beats more trades; trade volume vs storage | Requests/day per venue ≤ the pacer's trade share; walk lag in health; growth per day measured and within the forecast band |
| 6 | Rollups, indexes, size | 1 | data management | `daily_bars`, bet_ticks hourly, `job_stats_daily`, `db_size_daily` + yearly forecast in the Database section; BRIN indexes; partition decision for bet_trades from measured growth; retention actions only per D2 | store/rollups, db-audit.server.ts, db-health, retention.ts | 0054_rollups, 0055_brin | Index swaps on big tables (scripts/migrate.mjs applies each file in one transaction, so CREATE INDEX CONCURRENTLY is unavailable: BRIN builds are quick, B-tree drops wait for 14 days of zero use) | Pages and models read rollups (no seq scan over raw in pg_stat_statements); forecast shown daily |
| 7 | Models on the store | 1-2 | **models4** (after edgeaudit + phase 4) | As briefed: features_daily from observations/facts, one harness, registered candidates, results records, `modelStatus()` serving rule | research/harness/*, research/results/*, store/features, model pages | 0056_features_daily | Over-fitting and the multiple-testing rules (all in the brief); register append-only | Every on-screen model claim maps to a passed results record; the register's FDR summary is on the Tests page |
| 8 | SLO dashboard and alerts | 1 (small) | rounds off **feeds3** §2 and apiaudit §4 | `tabs` + `jobs` health blocks to 503 rules, the 42-tab nightly paint check as a GitHub job, the Sources page reading every layer's state, Resend alerts when keys exist | health*, routes/api/health.ts, workflows | none | Alert noise: begin amber-only for a week | A seeded staleness (test fixture) shows in health within one window; one week with no unexplained amber |

**Order and parallelism (three builders at most):**
1. Now: phase 0 integration. stocks5 and edgeaudit keep their slots.
2. Next free slot: **phase 1** (lanes). It should land **before** betstrades and feeds3, so their new work is added as
   jobs, not as more steps in the 195 s box. betsvalue can run beside phase 1 if it adds no collector step (it is mostly
   UI on stored data).
3. After stocks5 lands: **phase 2** (snapshots). It owns the desk's data plumbing, so it runs while no other builder
   edits desk.tsx.
4. After apiaudit has shipped and phase 1 is in: **phase 3 = feeds3** (one combined brief: feeds3's list plus the reader
   framework). After betsconn and phase 1: **phase 5** (betsvalue → betstrades).
5. After edgeaudit: **phase 4**, then **phase 7 = models4** on top. models4's §1 "feature store" points at phase 4's
   tables instead of inventing its own.
6. Phases 6 and 8 are small and slot in wherever a builder is free after phases 2-3.

**Brief edits this plan implies (for the coordinator, not done here):** feeds3 gains "built on the reader framework
(phase 3); new feeds as `ReaderSpec`s in the `feeds` lane". betstrades gains "jobs in the `bets` lane with cursors in
`job_runs`". models4 gains "features from `observations`/`facts`; backfills on the Actions runner". stocks5 is
unchanged (phase 2 adopts its pattern).

---

## 7. Owner decisions

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | A worker off Vercel? | A lanes only (free) · B + Actions backfills (free) · C Vercel Pro (~$20/mo) · D queue service free tier · E small always-on VM (free tier or ~$5/mo) | A + B now. Revisit E only if betstrades cannot keep up by polling |
| D2 | Keep rule for high-volume raw rows | Keep all (today's rule) · age out `bet_ticks`/`bet_trades` raw after N days once rolled up · trim `collector_runs`/`job_runs` notes after 90 days · `media:` 30-day trim · `fetch_log` 90 days then tally | Keep all for now. Decide after 30 days of measured growth (phase 6 shows the forecast) |
| D3 | Raw payload archive | none · Vercel Blob · Cloudflare R2 free tier (new account) | None at first. Archive only if a parser breaks on history we needed |
| D4 | Yahoo polling and endpoints (apiaudit OD2-OD4) | shared quotes job instead of the 15 s per-tab poll · spark (20 symbols per request) for exploder/picks grading · plays monthly closes read only after a month turns | Yes to all three. The last two touch registered records' capture path, so they need the owner's explicit yes |
| D5 | Quotas across instances (apiaudit OD1) | DB-backed counters | Yes (The Odds API is near its monthly limit) |
| D6 | Any public (CDN-cacheable) data? | everything gated (today) · a public, non-personal `/api` for data endpoints (feeds3 §3 rate limiting assumes outside callers) | Stay gated unless the owner wants outside callers; feeds3's "rate limiting for outside callers" then applies only to the MCP connector |
| D7 | Refused-host contradictions (apiaudit OD6/OD7) | SEC readers at runtime with SEC_CONTACT UA · mesonet still read by the desk's climate cards | Decide per host. The refused-hosts test in phase 3 will force the answer |
| D8 | Neon compute with five lanes per window | keep the 10-minute windows (same awake time) · more frequent windows (more compute, plan cost) | Keep the windows |
| D9 | Step timing changes under lanes | accept that a forward record's grading can run at a different minute within the same window (inputs and rules unchanged) · or keep `grade` serial in its old order | Accept, with phase 1's one-week shadow comparison as the proof |
| D10 | GitHub Actions minutes | confirm the repo is public (unlimited) or count the private-repo allowance before phase 1 adds lane calls and phase 4 adds backfills | Check the plan page; lanes run as parallel `curl` steps in the same job, so minutes barely change |

---

### Appendix: where the evidence is

- Collector: `src/lib/ledger.server.ts` (runCollector, 112 steps), `collector-budget.ts`, `function-limits.ts`
  (TICK_MS = 270 s, COLLECTOR_BETS_RESERVE_MS = 75 s), `run-lock.ts`, `src/routes/api/tick.ts` (window :00-:10/:30-:40),
  `.github/workflows/collect.yml` (:07/:37), `vercel.json` (two daily crons).
- Copies and caches: `feed-cache.server.ts` (loadFeed, `storeOnly` only in keyed-sources), `feed-store.server.ts`,
  `stored-answer.server.ts` + `page-answers.server.ts` (8 answers), `retention.ts` (keep rule, expiry and keep
  families), `feed-cadence.ts`.
- Measured state: CONTINUE.md 2026-12-08 entries (starved 5.7% of 529 runs, 14 failed; DB 276 MB; +26 MB/day; 217
  feeds unknown; Kalshi partial walks; grading backlog); db-health patch notes (236 MB on 12-07, 19 MB spills);
  db-health.yml first run 12-06 (204 MB).
- Outside requests: `research/api-audit-2026-12-08.md` in apiaudit.patch (host inventory, quotas, owner decisions);
  betsconn.patch `exchange-pacer.ts` (published limits, shares).
- Tab map: generated from desk.tsx's tab switch and the import graph to `*.functions.ts` (tool kept outside the repo);
  `src/lib/site-map.ts` (section headings, "Loading…" readings).
