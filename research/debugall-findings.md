# debugall: what is broken on the platform (phase 1, read-only, 2026-12-13)

Owner request: "Let's also debug the entire platform". Scope: things that are BROKEN (errors, crashes, failed
requests, dead features, hangs). Wrong numbers and misleading display belong to dataaudit
(research/data-audit-2026-12-12.md; none of its W/M/C items is repeated here), streams and price freshness to
realtime, the asset-cache 404 and the loading shell to tabs1, collection scheduling and freshness alarms to datafound.

## What was read

- The live site at build 0efc4e2 (`/api/version`), Sunday 2026-12-13 11:30 to 12:15 ET, markets closed, in one tab of
  the built-in pane: all 44 pages, each in its default sub-tab and again in "Everything" (`&v=all`) after 8 to 9 s;
  market pages for a stock (AAPL), fund (SPY), coin (BTC-USD), future (CL=F), index (^GSPC via the router); a Kalshi
  event drawer; the search palette with 15 queries. A console.error / window error / unhandled rejection hook and a
  fetch hook were installed in the page for the whole sweep; the pane's own network log was read (492 requests).
- Every route under src/routes/api without the secret (status, time, size).
- `gh run list` / `gh run view --log-failed` for every workflow; the full log of the one CI run that ran on 12-12.
- Static: eslint on src/components and src/routes (niced, 1 run), greps for swallowed errors, effects without cleanup,
  unbounded state growth, TODO/FIXME, timezone-unsafe date parsing.
- One outside check: three POSTs and a bisection (8 small POSTs, 1.5 s apart) to api.usaspending.gov (not on the
  refused list; keyless) to find why the Strategic materials award check fails.

Not done in phase 1 (read-only brief): typecheck, tests, build.

## Headline

The front end is in good health: across 44 pages x 2 views no console error, no window error, no unhandled rejection,
no request answered 4xx/5xx, no "Loading…" left after 9 s, no NaN / undefined / Invalid Date / Infinity /
[object Object] in page text, no error boundary. What is broken sits behind the pages: CI and the scheduled checks,
one outside reader that has failed every run, an address loop, and a few dead sections.

## Broken for everyone

| # | Where | Steps | Evidence | Likely cause (file:line) | Owner |
|---|---|---|---|---|---|
| A1 | GitHub Actions, every workflow, 2026-12-08 to 2026-12-12 | `gh run list` | Every CI run on 12-12 but the last (18 runs) and every run on 12-09 failed in 2 to 4 s with the annotation "The job was not started because recent account payments have failed or your spending limit needs to be increased". Same for Watch, Sources, Daily health, Database health, Macro snapshot, Under $10 saved copy, Explosive board saved copy on 12-09 to 12-12. The first run after the repo went public (CI 23:18 UTC 12-12) and every scheduled run on 12-13 did start. | Account billing, not code. This is also the cause of dataaudit M1 ("the two once-a-day jobs have written nothing on Dec 10, 11 or 12"). Public repos get standard runners free, so it should not recur while the repo stays public. Last successes: Sources 12-02, Database health 12-06, Under $10 saved copy 12-08, Explosive saved copy 12-08, Macro 12-08, Daily health never. | owner (billing); nothing to fix in code |
| A2 | CI on push (`.github/workflows/ci.yml`) | the one run that started, 49039353875 | `npm test`: 4,115 tests, 1 failing group: (a) `src/lib/pm-edge.server.test.ts:19` "duplicate key value violates unique constraint outside_observations_pkey"; (b) `src/lib/net-meter.test.ts:128` "Promise resolution is still pending but the event loop has already resolved", which also cancels the next test at :137 | (a) The test inserts two rows for bet "A", 24 h and 40 h before the close (`pm-edge.server.test.ts:31-32`). The key is (venue, id, source, day) and `day` is `($3::timestamptz)::date` in the session's time zone: on a US machine the two rows fall on Dec 9 and Dec 8, on the UTC runner both on Dec 9. A time-zone-dependent test, not a product bug. (b) `politeRequest` times a request with `AbortSignal.timeout()` (`src/lib/polite-fetch.ts:197`), whose timer is unref'd; the test's fetch hangs on that signal alone, so nothing keeps Node's event loop alive and the runner abandons the test. In production a real socket keeps the loop alive. | debugall-a (tests only) |
| A3 | CI on push | same run | The job ran 19 m 50 s against `timeout-minutes: 20` (`ci.yml:13`): `npm test` alone took 17 m 13 s (23:21:07 to 23:38:20). The last green run (12-07) took 19 m 14 s. With the tests green, `npm run build` would not fit: CI would be cancelled every run. | `ci.yml:13` | debugall-a |
| A4 | Strategic materials › awards; Report › Health (red since 12-13); Track record › Collector | open Strategic materials; read any collector run | Every collector run in the last day: "awards: USAspending.gov could not be read just now; the figures below are the last ones read" (48 of 49 runs "stopped short", the daily check marks it red). Reproduced: the site's own request body answers **503** three times out of three; the same search with no recipient filter answers 200; bisection: 8 recipient names 200, 12, 16, 22 and 29 names 503. | `src/lib/strategic.ts:209-217` `newAwardBody` sends all 29 recipient names in one `recipient_search_text`; USAspending's search falls over past about 10 terms. Fix: split the names into groups of 8 (12 small requests a day instead of 3). | debugall-a (strategic is not in another builder's list; shortages owns commodities: say so on delivery) |
| A5 | Politics bets › "On both exchanges" (the page's default view) | open /?tab=politics | "No question is paired on both exchanges right now." and "No pair of events shares three names right now." although the Kalshi drawer for "2028 Democratic presidential nominee" says "also on Polymarket" and lists three cross-exchange pairs. The page's lead section is empty for everyone. | `src/lib/odds.functions.ts:216-235`: `kalshiPolitics` reads the first 6 pages x 200 of ALL open Kalshi events (in the API's own order, at most 1,200 events of every category; the Kalshi page counts 4,221 open events) and keeps the Politics ones, so the big political events are usually not in the sample; `polyPolitics` (:264) reads 40. `matchFields` (`src/lib/odds.ts:133`) then has nothing to match. The site already stores every Kalshi and Polymarket event in `bets`; reading the politics fields from the store would pair them. | debugall-b (no outside request needed) |

## Broken for some

| # | Where | Steps | Evidence | Likely cause | Owner |
|---|---|---|---|---|---|
| B1 | Any index's short address, and My desk pins of an index | open https://pulse-desk-kappa-two.vercel.app/s/^GSPC (or /s/%5EVIX) | `307 location: /s/^GSPC` to itself, forever (curl stops at 5 redirects; a browser shows "too many redirects"). /s/AAPL, /s/BTC-USD, /s/CL%3DF, /s/BRK.B are fine. My desk builds its pins as `/s/${encodeURIComponent(sym)}` (`src/components/my-desk.tsx:259`), so a pinned ^GSPC, ^VIX, ^TNX… is a dead link; also `src/components/dividends-tab.tsx:263`, `src/components/under10-wide.tsx:217` (stocks only, so safe today). | The router's own path canonicalisation (`^` is re-encoded and re-decoded) answers before `src/routes/s.$sym.tsx` runs. Fix: build in-app links as `/?tab=markets&s=…&k=…` (they never loop) and add a `vercel.json` redirect for `/s/%5E…`, with a test that no link the site builds starts with `/s/^`. | debugall-b |
| B2 | Short addresses for futures and currencies | /s/CL%3DF, /s/EURUSD%3DX | redirect to `?tab=markets&s=CL%3DF` with no `k`, so the page opens as an equity (`src/components/desk.tsx:812` defaults the kind to "equity"): the futures page shows "Next earnings: –", "Earnings — none stored" and an equity earnings-growth line. Only `-USD` is mapped (`src/routes/s.$sym.tsx:10`). Also `popstate` keeps the old kind when the id is unchanged (`desk.tsx:812` `cur?.id === id ? cur : …`). | `s.$sym.tsx:10`: map `=F` to futures and `=X` to fx (and `^` to index once B1 is fixed) | debugall-b |
| B3 | Search palette | Ctrl K, type "eur/usd", "EURUSD=X", "euro", "fed" | "Nothing matches “eur/usd”" and "Nothing matches “EURUSD=X”" (the Yahoo id the site itself uses in its pages and URLs); "euro" gives Euronext and Stoxx but not the euro; "fed" gives FedEx and Federal Realty, not the Fed-decision bets or the economic calendar. "eurusd" does find "EUR · Euro". | palette index: currency entries keyed only by the three-letter code; no slash/`=X` normalisation; no synonyms for the Fed | debugall-c |
| B4 | Politics, Props and Weather pages, cold | daily health 12-13 05:22 UTC | "politics: 522 answers, … 95th percentile at most 13 s", "props: … 8 s", "weather: … 13 s" (red, over the 5 s limit); economy 5 s (limit 1.5 s). Medians are under 50 ms. | `src/lib/stored-answer.server.ts`: a `priced` answer is never served past its refresh age, so whenever the collector's warm-up misses (DB health: "grading steps were skipped for want of time 223 times in the last week"; "19.8% of the last week's collector runs skipped a step for want of time") the next visitor waits for the inline read. The tail is a scheduling symptom. | datafound (collector time budget); debugall notes only |
| B5 | Daily health, Sources and Database health workflows | `gh run list` 12-13 | All three ran (A1 is over) and exited 1: Daily health "9 red, 59 amber" then `HTTP 503`; Sources "NEEDS A PERSON (6)": Wikipedia refused 4 days, OECD not answering 5 days, three Nasdaq stores 4 to 5 days old; Database health: the two time-budget problems in B4. These jobs fail by design when the verdict is red, so GitHub reports a failure every day until the reds clear. | Reds: Nasdaq held since 12-08 (owner), news pipeline paused itself 46 h ago "until a person clears it" (owner), USAspending (A4, mine), slow pages (B4), Wikipedia/OECD (datafound). | owner / datafound / A4 |

## Degraded

| # | Where | Evidence | Likely cause | Owner |
|---|---|---|---|---|
| C1 | Swallowed errors that read as "nothing found" | `src/lib/market.functions.ts:1532` a failed earnings-calendar day becomes "no earnings that day" (`earningsOn(iso).catch(() => [])`); `:1086-1091` `kalshiMarkets` turns any Kalshi failure into "no markets" on the event board; `:1236-1242` a failed ensemble read becomes no forecast members; `src/lib/odds.functions.ts:313` a Kalshi page-0 failure in politics becomes an empty list with only a "partial" flag. Count across src (tests excluded): 76 `.catch(() => [])`, 214 `.catch(() => null)`, 69 empty `catch {}`. Most server functions do return an `unavailable` text (board-trends, after-hours, squeeze, evidence, challenge, …); the ones above do not. | per site | debugall-c (earnings, kalshiMarkets); the rest listed |
| C2 | Hooks called conditionally (eslint `react-hooks/rules-of-hooks`, error) | `src/components/buying-windows.tsx:664`, `src/components/cheap-context.tsx:81`, `src/components/ui/windowed-table.tsx:14`: `picked ?? usePageView()` / `cond && !usePageView()` | `usePageView` is a bare `useContext` (`src/components/ui/page-views.tsx:51`), so production does not crash; a component that skips the call stops following the view context. Latent; a future `usePageView` with state would crash these. | debugall-c |
| C3 | `/api/tick` (public) | 25.3 s for a nudge inside the tick window that ran nothing ("a run is already going") | by design (`src/routes/api/tick.ts`), noted only | – |
| C4 | `/api/snapshot` | 200 in 7.3 s, 1.04 MB | under the 8 s bar; noted | – |
| C5 | eslint, other | 7 `exhaustive-deps` warnings (`desk.tsx:1062`, `:1144`, `live-top.tsx:181`, `news-stream.tsx:129` x3), 20 unused vars, 121 `only-export-components`; no TODO/FIXME/BUG left in src | – | – |

## Checked and found right

- Every API route without the secret: `/api` 200 0.26 s; `/api/version` 200; `/api/health` 200 (`?detail=1` 1.4 s);
  `/api/feeds` 200 ("145 on time, 1 paused after a refusal"); `/api/sources` 503 by design while alarms stand;
  `/api/snapshot` 200; `/api/mcp` 401 (sign-in), `/api/pyth-token` 403, `/api/collect`, `/api/jobs`,
  `/api/health/daily` 401 without the secret; unknown page 404 with the site shell.
- Effects: every `setInterval`, socket and listener in src has its cleanup, except two module singletons that are
  meant to live as long as the page (`src/lib/stream-client.ts:575`, server-side `weather-normals.server.ts:118`).
  No state array appended from a timer or a stream without a bound (one user-driven `setAlerts` append).
- No date-only string parsed as local midnight and printed with a local date (the W3 class is dataaudit's).
- Palette: tickers, coins, futures by name ("crude oil"), indexes by `^VIX` and "vix" all resolve.
- Kalshi event drawer opens, keyboard and close work.

## For the integrator to run on the deployed server (needs the cron secret)

- `/api/health/daily` and `/api/health/daily?stored=1` after debugall-a lands: the USAspending line should turn green
  on the next collector run.
- `/api/jobs?lane=…` were not exercised.

## Owner decisions

1. GitHub billing (A1): the payment failure blocked every workflow 12-08 to 12-12. Nothing is needed while the repo is
   public; if it goes private again, the card on the account must be fixed or the jobs stop silently again.
2. The three verdict workflows (B5) fail every day while any red stands (Nasdaq held, news pipeline paused): clear
   the holds, or accept daily red runs.

## Proposed stages

- **debugall-a** (broken for everyone + CI): A2 (both tests, time-zone-proof and loop-proof), A3 (CI timeout 45 min),
  A4 (USAspending in groups of 8, with a test that no body carries more than 8 names).
- **debugall-b**: A5 (politics pairs from the stored `bets` table), B1 (index short addresses: in-app links and the
  redirect), B2 (kind from the symbol on short addresses and popstate).
- **debugall-c**: B3 (palette synonyms and `EUR/USD`, `EURUSD=X`), C1 (the four swallowed reads say "could not be
  read" instead of "none"), C2 (hooks called unconditionally).
