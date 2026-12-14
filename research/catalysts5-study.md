# catalysts5: what came before past price explosions, what is coming, and the Catalyst tab (study note, 2026-12-14)

Owner 2026-12-14: "Ok let's continue auditing our buying signals and buying indicators for the best indicators. Let's
continue studying the market and events that have lead to pricing explosions in the past and then identify any future
events. Boil this into the catalyst identifier. Make that a very robust tab on our platform".

Builder: catalysts5, branch builder/catalysts5, from builder/integrator c0dfff7e (catalysts4 a/b/c are on it).
Binding: everything here that is a figure comes from a stored, reproducible run; every test below is registered in
research/register.json BEFORE its scorer is run on real data; no direction or "buy" wording; refused hosts never asked.

## 0. The answer so far, bluntly

1. Measured today (catalysts4, real run, 73,815 earnings reports 2010-2026, survivors only): an earnings report is the
   one catalyst type we can prove is an exploder. A 25%+ two-session move happens around 6.6% of reports of stocks
   under $10 against 0.60% of ordinary two-session windows for stocks the same size (about 11x), 2.3% vs 0.14% for $10+.
   About 40% of the move (median) came in the 5 sessions BEFORE the report. Nothing about direction after the news
   passed (buying after a 10%+ jump: -1.03% vs SPY over 20 sessions after costs, did not pass).
2. Everything else the owner lists (FDA, trials, contracts, M&A, offerings, reverse splits, 13D, insider and congress
   buying, sector sympathy, squeeze set-ups) has NOT been measured against explosions yet, because the dated event
   history lives on the deployed server (SEC filing lists since 2019 for the scan's companies, Form 4 rows, small-deal
   filings, short-interest reports, halts) and the long price history is still landing (Marketstack 15 years: 310 of
   12,981 US listings stored on 2026-12-14, about 680 a day, ETA 2027-01-02). This round builds and registers the study
   so it runs in GitHub Actions against the deployed stores (section 2), never on this Mac.
3. Forward-dated events: the site already reads earnings dates (Alpha Vantage calendar, owner key), FOMC/CPI/jobs/PPI/
   GDP/PCE/Census/Treasury auctions, EIA, WASDE, FDA advisory committees (sector dates), computed index and expiry
   dates. This round adds trial completion dates matched to listed sponsors (ClinicalTrials.gov, the host the warm
   feeds lane already reads) and IPO lock-up expiries derived from stored SEC 424B4 filings (no new request). PDUFA dates,
   investor days, conferences, S&P index changes and token unlocks have no free lawful source we can use (section 4).
4. The tab: a new "Catalysts" page (Find stocks group) with Upcoming (filters, sort, calendar view, CSV, watch list),
   Just happened (72 h), History explorer, Forward record, Data status; and a per-ticker catalyst timeline on market
   pages. Every number on it names its stored run; untested readings carry the untested badge.

## 1. Definitions (fixed here, before any outcome; copied into the register entries)

Three addenda were registered after this note was first written and BEFORE any outcome on stored data (the only runs
so far are the scorer's synthetic unit tests); the definitions below are as amended:
- 2026-12-14-catalysts5-onset-day-addendum: the onset is the day the +50% (or doubling) is REACHED, from the lowest
  close of the window before (found on a synthetic fixture: the first placement put the onset before a same-day filing).
- 2026-12-14-catalysts5-precursors-control-addendum: when no +-60-session control cell has 30 stock-days (frequent
  types: earnings, FOMC), the +-20 rule is used, and the number of such events is reported.
- 2026-12-14-catalysts5-data-addendum: the Tiingo store is NOT read (site guard + internal-use licence; owner decision).
Note: commit 4b12a449 carried the control addendum's register entry together with scorer work in progress; no outcome
had been computed on stored data at that time.

Prices: split- and dividend-adjusted daily closes (Marketstack adjusted close where a 15-year pack is stored; else
closes_daily close x adj_factor; Tiingo NOT read, data addendum). Volume: Marketstack only
(closes_daily has none). One series per symbol: the longest available source, never spliced across sources.

Explosion onset (three definitions, all reported; E5 is the primary one):
- E1: close(t) / close(t-1) >= 1.50 (a +50% day); base close(t-1).
- E5: onset t = the first session with close(t) / min(close(t-5..t-1)) >= 1.50 (+50% within 5 sessions); base = that min.
- E20: onset t = the first session with close(t) / min(close(t-20..t-1)) >= 2.00 (a double within 20 sessions).
- Peak gain = max over k in 0..19 of close(t+k) / base - 1. Backward window: sessions t-20..t (onset day included).
- Volume flag (descriptive): volume on the onset session >= 5x the mean of the 20 sessions before; reported where
  volume exists, never a filter (most of the 2-year store has no volume).
- One onset per stock per 20 sessions (the first); base >= $0.50; at least 60 earlier sessions in the series.
- Split guard: an onset whose one-session ratio is within 3% of a whole number 2..50 AND whose gain is gone within two
  sessions is a probable unadjusted reverse split: excluded and counted.

Event session: an SEC filing accepted after 16:00 New York counts on the next session; otherwise its own session if it
is a session day. Calendar events use their date.

Matched controls: the same calendar session, the same price band (close(t-1) under $1 / $1-5 / $5-10 / $10+), and
where volume exists the same 20-session dollar-volume tercile of that day; control stock-days have no event of the
type within +-60 sessions (+-20 when no +-60 cell has 30 stock-days: control addendum). The control rate is the share of control stock-days followed by an onset within the window.

## 2. Part 1: the explosion study (registered; runs in GitHub Actions)

### 2a. Forward from events ("what happens after event type X")

For each event type X and window W = 20 sessions after the event session: HIT = an E5 onset in sessions d..d+19.
EXPECTED = sum over events of the matched control rate for that event's (session, band[, tercile]). LIFT = hits /
expected. Clustered by calendar month: z = sum_m (O_m - E_m) / sqrt(sum_m (O_m - E_m)^2). Reported per type: N
events, hits, hit rate (= 1 - false-positive rate), expected, lift with a month-cluster bootstrap 95% interval, median
lead time (sessions from event to onset among hits), median peak gain within 20 sessions of onset, share of hits with
the volume flag (where volume exists), E1 and E20 versions, and the two halves split at the median event date.

PASS (per type, judged once, BH q = 0.10 over the types judged): N >= 200 events, hits >= 10, lift >= 2.0, z >= 2 (one
sided p from the normal), and lift >= 1.5 in BOTH halves. Types with N < 200 or hits < 10: "too few to tell".
A type that passes may be described on the tab as "explosions followed this kind of event x times more often than
matched stocks"; still a size record, never a direction call.

Event types the stores can supply (with the store; "too few" expected where noted):
| Type | Store | Since | Note |
|---|---|---|---|
| Earnings / results (8-K item 2.02) | sec_filings | 2019 | the positive control: should pass, as catalysts4 found |
| Material agreement: contract, partnership, licence (8-K 1.01) | sec_filings | 2019 | the owner's "contracts/partnerships/new markets" |
| Agreement terminated (1.02) | sec_filings | 2019 | |
| Acquisition completed (2.01) / change in control (5.01) | sec_filings | 2019 | M&A; target premiums are not in the item code |
| Bankruptcy (1.03) | sec_filings | 2019 | negative |
| Delisting / listing-rule notice (3.01) | sec_filings | 2019 | |
| Unregistered share sale (3.02) | sec_filings | 2019 | dilution, negative |
| Executive change (5.02) | sec_filings | 2019 | |
| Charter amendment, includes reverse splits (5.03) | sec_filings | 2019 | coarse |
| Reg FD / other events (7.01, 8.01) | sec_filings | 2019 | the catch-all where FDA and trial news lands |
| Offering papers (S-1, S-3, 424B*) | sec_filings | 2019 | negative expected |
| Activist stake (SC 13D) vs passive (SC 13G) | sec_filings | 2019 | |
| Insider filing cluster (3+ Form 4 in 10 sessions) | sec_filings | 2019 | buy vs sell unknown from the list |
| Insider open-market buy (Form 4 code P) | insider_trades | 2026-12 | too few expected |
| Reverse split (price data split factor < 1) | marketstack bars | 15 years where stored | |
| Strategic deal / financing deal (smalldeals classes) | small_deals | 2026-12 backfill | owned by smalldeals: read only |
| Congress purchase disclosed | congress history (shipped 2022-2026) | 2022 | disclosure date, not trade date |
| Sector sympathy (another stock in the same industry had an E5 onset in the 2 sessions before) | prices + sector map | all | |
| FOMC decision day (market-wide) | outside/release-calendar.ts | table | market-wide control |
| Halt (any code) | halts | 2026-12 | too few expected |
| Short squeeze set-up (days to cover >= 5) | short_interest_reports | 2026 | too few expected |
NOT measurable (no dated history in any lawful store): FDA approvals/CRLs/PDUFA outcomes by ticker, trial readouts
by ticker, index additions, uplistings, news or social surges older than 2026-12-07, options activity, FTD (off by owner).

### 2b. Backward from explosions ("what came before")

For every E5 onset: which event types fell in the 20 sessions before it, versus the same share for matched control
stock-days (same session and band, no onset within +-20 sessions). Reported as "x% of explosions had an 8-K 1.01 in
the 20 sessions before, against y% of matched stock-days". DESCRIPTIVE ONLY: not judged, because it is the same data
as 2a seen from the other side. Also listed: the share of explosions with NO stored event at all in the 20 sessions
before (expected to be large: the stores do not see press releases or social posts).

### 2c. Survivorship and other limits (stated on the page)

- Marketstack and closes_daily hold today's listings: companies that failed or were bought are missing, which
  UNDERSTATES explosions that ended in collapse and both halves of any squeeze story. The Tiingo sample (incl. delisted)
  was planned as a separate row; it is not read (data addendum) until the owner decides whether aggregates built from it
  may be shown, so that row is empty.
- sec_filings covers the scan's companies (about 2,500 to 4,000 names) from 2019; event rates before 2019 are not shown.
- 8-K item codes are coarse: 8.01 holds FDA news, trial results and nearly anything else.
- Clustering: one month can hold many explosions (2020-21 meme and SPAC months); the month-clustered z is the guard.

## 3. Part 3: which indicators add lift ON TOP of a catalyst (registered; runs in the same job)

models6 owns the general signal and indicator audit; this measures one narrow question it does not: inside the event
windows of 2a, does a pre-event reading raise the explosion rate beyond the event itself?

Population: every 8-K 2.02 (results) event and, separately, all 2a events pooled. Readings at the session BEFORE the
event (no same-day data):
- DRIFT: ln(close(d-1) / close(d-6)) >= +10% (pre-event run-up; catalysts4 found ~40% of the move before the news).
- VOLBUILD: mean volume d-5..d-1 >= 2x mean volume d-60..d-6 (volume series only).
- BBSQUEEZE: 20-day Bollinger width in the narrowest 20% of its own previous 250 (the Swing list's definition).
- RS: ln return over 63 sessions minus SPY's >= +20%.
- SHORTFUEL: newest short-interest report settled at least 8 sessions before d with days to cover >= 5.
Outcome: HIT2 = |ln(close(d+1)/close(d-1))| >= 25% (catalysts4's measure); and the E5 hit of 2a.
Statistic: Mantel-Haenszel rate ratio (with vs without) across price bands; month-clustered z on with-minus-expected.
PASS per reading (BH q = 0.10 over the 5 readings x 2 populations, HIT2 judged; E5 reported): N with >= 100, MH ratio
>= 1.5, z >= 2, ratio >= 1.2 in both halves. A reading that passes may enter the tab's set-up score as a TESTED
ingredient; until then it is shown with the untested badge and does not move any rank.

Already known from earlier registered tests (cited, not re-run):
- Catalyst SIZE score (2026-12-07-catalyst-size-history): PASSED. Rank correlation with the report move 0.323 vs 0.237
  for 20-day volatility alone (61,005 reports, 68 quarters). This is the one tested set-up ingredient today.
- Explosive4 (2026-12-08-explosive4-stocks-history): PASSED as a big-move (either way) ranker; about two thirds of its
  gain is recent volatility.
- Tight ranges inside explosive4 (2026-12-13-explosive4-contraction-ablation): did not pass (AUC 0.8613 vs 0.8593).
- Squeeze-v2 (2026-12-07-squeeze-v2-history): passed in part, 3 of 4 targets.
- Direction after earnings (2026-12-13-catalysts4-after-the-news): did not pass.

## 4. Part 2: the future-events calendar (sources ranked)

Rank = (lawful and free) x (dated in advance) x (ticker-specific) x (measured move record).
| # | Event | Source | Status | Ticker-specific | Notes |
|---|---|---|---|---|---|
| 1 | Earnings dates | Alpha Vantage earnings calendar (owner key, deployed server) | live | yes | the only type with a measured explosion record |
| 2 | Trial primary completion (phase 2/3, industry) | ClinicalTrials.gov API v2 (warm feeds lane, same reader) | NEW this round | by sponsor-name match | completion is not the readout date; matched names are labelled "name match" |
| 3 | IPO lock-up expiry | sec_filings 424B4 filed day + 180 days (stored, no request) | NEW this round | yes | estimated: the prospectus states the real term |
| 4 | Ex-dividend / splits | Marketstack dividends and splits stores; catalysts store | live where read | yes | small moves; listed for completeness |
| 5 | FDA advisory committees | www.fda.gov calendar JSON | live | sector only | the meeting page names the product, not the company |
| 6 | Index dates (S&P quarterly, Russell reconstitution, Nasdaq-100) | computed | live | no (dates only) | S&P add/drop announcements: spglobal refused (403, 2026-12-07) |
| 7 | Macro: FOMC, CPI, jobs, PPI, GDP, PCE, Census, auctions, claims | Fed table, BEA, Census, fiscaldata | live | market-wide | www.bls.gov refused: hand table |
| 8 | Options expiries, quad witching, holidays | computed | live | no | |
| 9 | Crypto: network upgrades, halving, Deribit/CME expiries | coin-catalysts.ts | live | coin | token unlocks: paid only, not shown |
| - | PDUFA dates, CRLs | none free and lawful | NOT covered | | companies announce them in releases; GlobeNewswire refused |
| - | Investor days, conferences | none free | NOT covered | | |
| - | Government contract award dates | USAspending reports awards after the fact | not forward | | shown under Just happened when matched |
| - | Short-interest publication dates | FINRA schedule (computed) | possible later | no | |

## 5. Part 2: the tab (what ships, in stages)

- Stage A (this patch): register entries (3), the pure study scorer with fixture tests, the authenticated export route
  (/api/jobs?catalysts5=status|export&part=N, CRON_SECRET), scripts/catalysts5-study.mjs, the Actions workflow
  .github/workflows/catalysts5-study.yml (workflow_dispatch; never uploads raw rows: Marketstack's licence forbids
  offering its rows, and Actions artifacts of a public repository are downloadable; only the aggregate results file is
  kept and committed when asked).
- Stage B: the Catalysts tab (Upcoming list + filters + sort + calendar view + CSV + watch list; Just happened 72 h;
  History explorer from the stored results; Forward record; Data status lines with freshness), the per-ticker
  timeline on market pages, trial and lock-up calendar rows, nav/site-map/glossary/changelog.
- Stage C: the forward recorder (estimates kind 'c5-cal', one row per flagged upcoming company event per day, graded
  once after the event; registered before the first row) and its live tally on the tab.

## 6. What the integrator must run (after deploy)

1. Deploy. 2. Dispatch "Catalysts5 explosion study" (catalysts5-study.yml) once; it pages the export route, scores in
   the runner, writes src/lib/catalysts5/study-results.ts; with commit=true it commits that file (redeploys). The
   history explorer then shows the per-type table. 3. Re-run is allowed ONLY as a new register entry (e.g. after
   Marketstack history completes ~2027-01-02: register "catalysts5-explosion-study-v2" on the wider sample first).
