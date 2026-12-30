# infra: platform infrastructure, free data, and the Marketstack subscription (part 1 plan)

Written 2026-12-14 from the deployed server's own answers (`/api/jobs?marketstack=status`, `?universe=status`,
`/api/health?detail=1`, read 08:15 UTC, build 64fa260), the code on builder/integrator (aba33360) and one `curl -I`
of the deployed CDN. No outside host was asked from this machine. The datause brief is merged into this one.

## The owner's question, answered first

"I also bought a subscription for a ton of tickers. Like 30k tickers. Why is that not implemented yet"

It is implemented and running; what limits it is the plan's request allowance, not the number of tickers.

- The plan is Marketstack Professional ($49.99): **100,000 symbol-requests a month**. A request for 100 symbols uses
  100 of them (measured on the provider's own counter six times on 2026-12-14: 55 symbols took 55). "30k tickers"
  (in fact 179,758 in its directory, 131,899 on US venues) is what Marketstack covers, not what the plan lets us
  fetch each day.
- Today's state on the deployed server: directory read (179,758 tickers, 2,893 exchanges); 12,921 US listings and 60
  foreign listings queued; 15-year history stored for 350; 6,913 of the site's 97,000 stop used this month (the
  provider's own count: 7,152 of 100,000); today 2,328 of a 5,121 daily cap.
- Every listed US stock now gets a fresh end-of-day close every session from a FREE source: the "every stock" step
  (marketstack3, today) reads Yahoo's batched daily feed (20 symbols a request, at most 4,000 requests a day) after
  the nightly scans. It has priced 7,141 listings so far; Marketstack fills only the listings Yahoo answers nothing
  for three times.
- So the subscription goes almost all to the 15-year history: 12,631 tickers to go x 6 requests = about 75,800
  symbol-requests, against about 90,000 left this month. **History finishes about 2027-01-02** at the current
  4,100 a day. That is the fastest the plan allows without overage billing.

## A. Marketstack: allocation, calendar, a higher tier

### A1. Allowance by step (site's month to 2026-12-14; caps are the site's month caps)

| Step | Used this month | Month cap | What it buys |
|---|---|---|---|
| history | 2,005 | 77,584 | 15 years of daily bars for about 682 tickers a day (6 requests each) |
| daily (most traded) | 1,547 | 11,640 | the 469 most traded US names + all 60 foreign listings after every session |
| catch-up rotation | 2,702 | 3,880 | 6,027 listings no free source prices, each about once every 35 sessions |
| misc | 454 | 2,910 | indexes, bonds, commodities, fund holdings (stored, not shown) |
| directory | 185 | 970 | the ticker directory (done) |
| probe | 13 | 16 | what the key can do |

### A2. Best allocation for "every US stock fresh every session + full history"

1. **Daily closes for every listed US stock: free (Yahoo), already built.** Marketstack's daily share stays on the
   469 most traded (the accuracy comparison's sample and a second witness).
2. **History: everything else until it is done** (about 19 days, already the rule: `SHARES.backfill`). After it,
   `SHARES.steady` moves 58% of the plan to daily closes: about 2,500 US names a session from Marketstack.
3. **Gap to measure (stage A):** the universe step's "listed" group is 21,167 listings of which 7,141 are priced;
   today's Yahoo pass missed 1,872 of 3,760 asked. Most misses are likely warrants, units, preferreds and delisted
   tickers in Marketstack's directory (has_eod not false is not "trading"). Every miss after three tries enters the
   Marketstack rotation, where a delisted ticker mostly answers 422 (15 of 20 asked on 2026-12-30) and wastes a request. Plan: count misses by kind on
   the deployed server before changing anything.
4. **Splits and dividends**: already carried on every daily bar (`split_factor`, `dividend`); no separate request.
5. **Accuracy cross-check**: starts automatically (350 of 200 stored; `accuracy` step on); costs 0 Marketstack
   requests (Yahoo + Alpaca). Results go to research/marketstack-accuracy.md.
6. **Owner decision (open since movers-parity):** Alpaca's free plan serves consolidated (SIP) daily bars once 15
   minutes old: the whole US listing in about 60 requests after the close, and multi-year daily history without
   Yahoo. The licence for showing consolidated figures needs the owner's reading of Alpaca's terms.

### A3. Calendar

| Date | Event |
|---|---|
| 2026-12-14 | 350 histories stored; accuracy comparison may start (200 needed) |
| about 2026-12-31 | site's December stop reached (97,000) |
| about 2027-01-02 | 15-year history done for all 12,981 queued listings (pace 682 a day) |
| from then | steady phase: about 2,500 US names a session from Marketstack, rest from Yahoo |

The provider bills by its own month (from the subscription day), not the calendar month. The site already stops at
97% of the provider's own count as well (`dayCapFor` providerLeft), so January 1 cannot cause overage.

### A4. A higher tier (owner decision; no purchase)

| Tier | Price | Allowance | What changes here |
|---|---|---|---|
| Professional (now) | $49.99 | 100,000 | as above |
| Business | $149.99 | 500,000 | history done in about 4 days; every US listing (about 13,000 x 22 = 286,000) from Marketstack every session with room to spare; company statements, ratings and facts endpoints (Business only) |

With Yahoo already giving the daily closes free, Business buys speed of history (days instead of weeks) and the
company-fundamentals endpoints, not fresher prices. Not recommended unless the owner wants Marketstack's fundamentals.

### A5. Real-time and intraday on this plan

The plan lists real-time and intraday; the 2026-12-12 probe found the real-time price endpoint answering a trade
seven months old. The probe does not ask either endpoint now. Stage A adds a two-request live probe on the
deployed server (`/api/jobs?marketstack=probe-live`) so the verdict is re-read there, not from this Mac.

## B. Infrastructure

### B1. Database (Neon)

- 809.5 MB, +157 MB a day since 12-13. Most of the growth is one-off: marketstack_tickers (+33 MB, directory done)
  and marketstack_bars (+20 MB a day, about 65 kB a ticker). **Projection:** history done adds about 820 MB, so the
  database reaches about 1.7 GB by early January, then grows a few MB a day. The plan's storage cap is not visible
  to the site: the owner should read it in the Neon console (owner item).
- Hot full-table reads: bets 10,314 a day (~82k rows each), marketstack_tickers 19,608 a day (~99k rows each),
  bet_results 6,078, bet_marks 3,323. Each is a query without a usable index. Stage B finds the statements from
  `pg_stat_statements` (db-audit already reads it) before adding any index (additive migration 0124+).
- universe_names 51% dead rows: rewritten faster than autovacuum cleans (the universe step updates prices row by
  row). Two indexes on it were never used.
- Wake windows (the 2026-12-05 compute outage): the collector touches the database in minutes 0-9 of each half
  hour. Outside that: marketstack.yml at :11/:41 (about 4 minutes, keeps compute awake to about :20), sentiment-score
  at :48, health-alert at :50 every 2 h, market-refresh every 5 minutes in session (no writes). Moving Marketstack
  into the window saves about 5 minutes of compute per half hour (about 4 hours a day) only if GitHub runs on time,
  which it often does not; the server-side minute rule the tick route uses is the reliable form. Proposal only until
  the owner reads the Neon compute allowance.

### B2. Vercel functions

- 167,678 requests to query1.finance.yahoo.com in 24 hours (8,408 in the last 1-2 hours, at 03:00 New York on a
  Monday), cache hit rate 0. That is the site's single largest dependency and its biggest refusal risk. The tally
  counts by host only, so **who** makes them is not known. Stage B adds caller attribution to the request tally.
- GNews: 279 requests in 24 hours on a 100 a day plan, 179 refused; 14 refused in the last hour. The shared count
  (sentiment4 a0, today) may not be deployed yet; check after the next deploy (`network.quotas` gnews).
- Durations and cold starts are not stored per route; the collector's lanes report p50/p90 per lane in
  `jobs.lanes` (lanes are off: the single collector runs every step).

### B3. Actions jobs (free minutes on a public repo)

Already on Actions: collector nudge, marketstack + universe, bets-grade, smalldeals, sentiment, snapshots, health,
live check, market refresh, macro, db-health. Candidates to move: none heavy remain on the Vercel cron (two
`/api/collect` crons a day are the fallback). The grade lane is full (264 of 264 s): new grading runs as its own job.

### B4. Backups

Neon's point-in-time restore window depends on the plan (owner reads it). Irreplaceable tables: estimates (forward
records), the register outcomes, bet_ticks/bet_marks/bet_results/bet_trades, closes_daily, screen_days, api_tally.
Stage B: an authenticated export route that pages an allow-list of tables as gzip NDJSON, and a weekly Actions
workflow that writes them as an **encrypted** artifact (the repo is public; artifacts on a public repo are readable
by anyone signed in). It runs only when the owner has set a `BACKUP_PASSPHRASE` repository secret; until then it
answers "waits: owner sets BACKUP_PASSPHRASE" and exports nothing.

### B5. Monitoring gaps

1. Request tally by host only (above).
2. Marketstack misses by kind (above).
3. GNews over its plan with no alert beyond the health line.
4. No single System page: stage B adds a "System" section to Data status from `/api/health?detail=1` (database
   size and growth, wake windows, quotas, top hosts, Marketstack pace).

### B6. Checked and already fine

- A made-up `/assets/…` name on the deployed CDN answers `404` with `cache-control: no-store` (Vercel's own
  NOT_FOUND, checked 2026-12-14 08:20 UTC); a real asset answers `public, max-age=31536000, immutable`. The
  one-year cached 404 seen on 12-12 (tabs1-review 7.1) does not recur; nothing to build.

## C. Free data (datause scope), ranked by benefit for effort

| # | What | Benefit | Effort |
|---|---|---|---|
| 1 | Volume spikes on the whole listed universe (now only the $1B list, 2,488): the universe step's Yahoo spark has no volume; Marketstack daily bars do (469 names a session, about 2,500 after history) | spikes for small caps | M |
| 2 | FX daily closes for AMD, AOA, AZN, BAM, CNH, CNHJPY, ERN: a deployed-server check of Yahoo's history for each, then the row says "no daily history at the source" where Yahoo has none | honest rows | S |
| 3 | Marketstack's stored indexes, bonds, ETF holdings (misc lane, 454 requests spent): stored, shown nowhere; each needs its own comparison before a tab shows it | world indexes tab | M |
| 4 | Survivorship: a daily copy of the symbol directory (delistings dated) | survivor-free tests | S |
| 5 | Total-return close basis (dividends already on Marketstack bars) | fair long charts | M |
| 6 | Backlog items: FINRA OTC daily list, House roll-call votes, Philly Fed SPF/ADS, Chicago Fed unemployment, Deribit expired futures, EIA spot vs futures | each a feed | S-M each |

## Part 2 stages (failing-first tests; push builder/infra for CI; patches in ~/.config/pulse-desk/patches/)

- **infra-a (Marketstack / owner's question):** live-endpoints probe (`probe-live`); FX history check route
  (`/api/jobs?infra=fx-check`) and the row wording from its stored verdict.
- **infra-b (infrastructure):** caller attribution on the request tally (migration 0124, `api_tally_callers`);
  encrypted weekly backup export (route + workflow, owner secret gate); System section on Data status.
- **infra-c (free data):** items C1 and C4 if time allows.

## Owner decisions

1. Alpaca consolidated (SIP) daily bars for display: read Alpaca's terms (A2.6).
2. Marketstack Business ($149.99) only if Marketstack's company fundamentals are wanted (A4).
3. Neon: the plan's storage cap and compute allowance (B1), and whether to buy a longer restore window.
4. `BACKUP_PASSPHRASE` repository secret, to switch the weekly encrypted export on (B4).

## Part 2 status (2026-12-14)

| Stage | Built | Test that failed first |
|---|---|---|
| infra-a | `/api/jobs?marketstack=probe-live`: real-time price + newest 15-minute bar, 2 requests on the probe share, facts only, health `marketstack.probeLive` | marketstack.test.ts "live probe" x2 (import failed before the code) |
| infra-a | `/api/jobs?infra=fx-check`: one Yahoo chart request each for the 7 currencies, stops on a refusal, kv `fx-source-check`; Currencies rows say "no daily history at the source" where Yahoo had none | tab-extras.test.ts "fx source check" x2 |
| infra-b | request tally by caller (`api_tally_callers`, migration 0124; middleware AsyncLocalStorage); health `network.hosts[].callersDay` | net-meter.test.ts "callers" x3 |
| infra-b | weekly encrypted backup: `/api/jobs?backup=list|page`, `.github/workflows/backup.yml` (needs owner secret BACKUP_PASSPHRASE) | backup.test.ts x2 (new file) |
| infra-b | System section on Data status (`loadSystemView`) | system-view.test.ts x3 (new file) |
| checked, nothing to build | `/assets` 404 no-store on the CDN (B6); survivorship directory diff already stored daily (listing_events, migration 0074) | – |

Not built yet (next): C1 volume spikes on the wider universe; hot full-table reads (needs pg_stat_statements text first); moving Marketstack into the DB window (owner reads the Neon compute allowance first).
