# Audit: Macro tests, Model, Record, Tests, Sources, Changelog, and the plumbing (2026-12-05)

Read-only audit. Judged against `HEAD` (9 files under audit had no working-tree diff; in-flight files written by other builders are not reported as bugs). Checks run: `npx tsc --noEmit` (only errors: `src/lib/macro-extra.test.ts`, which is mid-edit), `node --test` on test-ledger, source-watch, connections and health tests (26/26 pass), and three throwaway node scripts that cross-checked the register against the ledger, `CONNECTIONS` against the hosts the code reads, and `macro-results.ts` against `macro.ts`.

## Checked and found sound

- `research/register.json` has 72 entries and `LEDGER` (src/lib/test-ledger.ts) has 72 keys. Neither has an id the other lacks, and there are no duplicates. Every entry reads a verdict from the allowed set, none falls back to "see results file", and every mapped results file exists. Tally: 6 passed, 8 passed in part, 34 did not pass, 3 too few to tell, 6 void, 1 withdrawn, 2 descriptive records, 12 "running".
- Pages work out their counts in code; none is typed in. Nothing hard-codes "72 tests", "6 passed" or "106 sources". The one fixed figure is "157 tests" in the dated 2026-11-30 changelog entry (src/lib/changelog.ts:713), which is history and fine.
- `listProblems(CONNECTIONS)` returns nothing at today's date. There are 106 connections: 12 marked `noProbe` and 16 that need a key.
- `macro-results.ts` matches `macro.ts`: 13 states × 15 targets = 195 rows, with no orphan states or targets.
- Every timestamp column in `migrations/*.sql` is `timestamptz`.

---

## 1. Bugs

### Critical

| # | Where | Failure scenario | Fix |
|---|---|---|---|
| C1 | src/lib/ledger.server.ts:835-895 (`runCollector`) | **No time budget.** 41 steps run one after another, with no deadline and no per-step cap. Only the exchanges' run gets a budget (`TICK_MS` in src/routes/api/tick.ts). On the run after the close, one pass can do all of this: `collectScreen` (2,488 symbols, which is 125 spark requests, 5 at a time, 20 s timeout each, :246-268), `collectSpikes` (up to 160 chart requests, :655-682), `collectPlays` (another 125 requests, :319-336), `gradePlays` (a third full download on grading days, :407), and `gradeCrowd` (up to 60 Kalshi reads made one at a time, each able to wait 8 s in `hostTurn` and then 15 s for the fetch, :521-542). The host kills the function at 300 s (src/lib/function-limits.ts:11). When that happens, the final `insert into collector_runs` (:894) never runs, and the steps placed last never run at all: grade crowd, exams, weather forward, props book, btc, nfl and entries (:885-891). The header of function-limits.ts says "a run can never plan for more time than the host will give it". That is true for bets and false for the collector. | Pass `deadline = started + TICK_MS - betsReserve` into `runCollector`. Have `step()` skip any step once `left() < floor` and write "X skipped: out of time". Give the three full-universe downloads a per-step share. Put the grading steps first, or alternate their order between runs. Record each step's milliseconds in the note. |
| C2 | src/lib/ledger.server.ts:524-536 (`gradeCrowd`) | **Good contracts are voided when the exchange cannot be read.** If `getJson` throws (cooling off after a refusal, "queue is full", a timeout, a 5xx), `market` stays undefined, the code falls into the "no yes or no" branch, and every row more than 14 days past due is settled `hit = null, unsettled: true`. That outcome is permanent. Example: a Kalshi refusal starts a cooling-off period. Every ticker then throws at once, the loop skips its 150 ms pause, and every backlog row older than 14 days is voided in a single run, even though the exchange holds a yes/no result for each. Backlog rows are exactly the ones most likely to be over 14 days, because the step takes only 60 tickers per run in `due_at` order. | `if (failed) continue;` before the void branch. Void only when the exchange answered without a result (`market` present, status settled or finalized, result neither yes nor no). |

### High

| # | Where | Failure scenario | Fix |
|---|---|---|---|
| H1 | src/lib/source-watch.ts:36-37 (`PAUSE_KEYS`) and :73 | **Permanent stops disappear from the watch after 24 hours.** `options-refusals` and `weather-forward-refusals` are given `rule: "day"`, but their readers never resume on their own. options-activity.server.ts:22 says the host is "NEVER asked again by this file until someone clears the key by hand", and weather-forward.server.ts:11-12 says the same. With rule "day", `active = hours < 24`. So once a day has passed, the pause is not shown at all: no alarm and no watch item. Cboe, OCC, api.weather.gov or Open-Meteo can stay stopped for good with nothing on the Sources tab and no email. | Mark both `manual`. Better still, have every reader write `{rule, until?}` into its own pause value, so the watch reads the rule from the record rather than from a table that can drift. |
| H2 | src/lib/source-watch.ts:111, :95-104; src/lib/connections.server.ts | **A source can be counted as answering while its readers are paused, and a pause that recurs every day never raises an alarm.** Day-rule pauses go to `watch`, never to `alarms`, however often they recur. If the Picks, model-portfolio, exploder-forward or price-target reader is refused by Yahoo every day for a month, there is still no alarm. Meanwhile the `yahoo-chart` probe (a different path and user agent) answers 200, so the count reads "N answering" with Yahoo included. The same happens with `cboe-csv` (cdn.cboe.com) answering while the options reader is stopped on that host for good. Pauses are not linked to connection ids, so the two pictures are never combined. | Add `connection: string[]` to each `PAUSE_KEYS` entry and show a connection as "answering, but reader X paused" (counted separately). Alarm when a day-rule pause has been re-armed on 3 or more of the last 5 days. That needs a small per-key history in `source-history`. |
| H3 | src/lib/ledger.server.ts:841-848, plus ~45 `return \`… failed/refused/stopped/paused\`` sites in the step modules | **Failures are reported as ordinary notes, so nothing alerts.** `ok` turns false only when a step throws. Most steps catch their own errors and return a string: premarket, halts, cheap, exploder, cheap-growth, options, short interest, picks, earnings and props each have 1 to 7 such returns, and the ledger's own steps do it too. Examples: `scan stored 0 of 2488` when Yahoo is down (recentBars swallows every batch, :266), "spikes: the volume lookups failed" (:683), "plays skipped: only N stocks loaded" (:342), "plays grading skipped: prices did not load" (:408), and "entries 0" (recentRanges swallows per symbol, :177). In all these cases /api/health's "steps" check says "Its last run finished every step." | Have steps return `{ note, ok }`, or keep a list of failure patterns in `step()` and set `ok = false` (or a third state, `degraded`) on a match. Count `scan stored 0` and `0 of` as failures. |
| H4 | src/lib/ledger.server.ts:274-279 | **The scan's "done today" check depends on the run finishing.** It looks for `note like '%scan stored%'` in `collector_runs`, and that note is written only by the final insert at :894. If a run is killed after `screen_days` was written (C1), the check never sees it. Every tick until 13:00 UTC then downloads all 2,488 symbols again (one to two minutes each time), which makes the next kill more likely. | Check `select max(day) from screen_days` against the expected session, or write a kv marker inside `collectScreen` straight after the insert. |
| H5 | src/routes/api/collect.ts:38; src/lib/ledger.server.ts:634-640; vercel.json crons; .github/workflows/collect.yml | **Runs can overlap.** `/api/collect` (the Vercel crons at 21:45 and 12:15 UTC, and the GitHub fallback) calls `runCollector` directly. It skips `runIfDue`, writes no `started` marker, and does not check whether a tick-driven run is already in progress. `runIfDue` itself checks and then inserts in two separate statements, so two ticks that arrive together can both run. Overlapping runs double every outside request, including the Kalshi grading reads and the full-universe downloads, and both writers race on `kv` keys (`plays`, `challenge`, `spikes`). | Use one atomic claim: `insert into kv ('collector-claim') … on conflict do update … where kv.at < now() - interval '14 minutes' returning key`, the same pattern as `takeTurn`. Use it in both routes. |

### Medium

| # | Where | Failure scenario | Fix |
|---|---|---|---|
| M1 | src/lib/source-watch.ts:44-60 (`newestTime`) and :71 | **Pause times can come out in the future.** `newestTime` takes the newest timestamp anywhere in the pause value, and some pause values store a future `until`. Affected: `sec-pause {until: now+24h}` (sec-check.server.ts:62), `options-alpaca-pause {at, until}` (options-activity.server.ts:361), and `short-interest-pause` with a 429 `until` (short-interest.server.ts:137). The result is negative `hours`, so the text reads "stopped itself … under an hour ago" for a full day, and day-rule pauses stay listed for until + 24 h. Short interest is the worse case: a 429 pause expires and the reader resumes, but the key stays (the rule is `manual`), so it alarms from a day after `until` until the 7-day lift deletes the key. | Read `at` when it is present and treat `until` as the end of the pause. Mark a pause inactive once `until` has passed. |
| M2 | src/lib/source-watch.ts:13, :17-24; src/lib/connections.server.ts:65 | **A flapping source never reaches the 24-hour alarm.** `since` resets whenever a source moves to another group. A Kalshi probe that finds the site's queue busy returns "not probed", a group separate from "trouble". So if Kalshi is down for 20 hours, then one check hits a busy queue, then it is down again, `since` restarts and the 24 h alarm never fires. A source that alternates between down and ok within half an hour behaves the same way. | Leave `since` alone on "not probed" and "needs key" results. Alarm on the share of checks in trouble over the last 24 hours, not only on the current spell. |
| M3 | src/lib/ledger.server.ts:203-216, :230-234 | **Weekday holidays repeat the previous session's levels.** The weekend guard checks only Saturday and Sunday. On 2026-12-25 and 2027-01-01, the run after the close writes entry and exit levels for every non-crypto market under slot `2026-12-25|…`, computed from the 12-24 bar. That is the double count the weekend guard exists to stop. | Read each symbol's last bar date (`recentRanges` currently throws away the timestamps) and key the slot to that date, as `collectScreen` already does. |
| M4 | src/components/desk.tsx:4353-4354 | **The Record headline undercounts.** "N estimates graded, M waiting" adds up entry, exit, btc and nfl only. It leaves out `crowd` (probably the largest kind), `game`, and every newer kind in `estimates` (exams, cheap, exploder, picks, props, halts and others). | Count by kind on the server: `select kind, count(*) filter …` grouped by kind. Show the total plus a per-kind breakdown. |
| M5 | src/lib/ledger.server.ts:998-1019, :118; src/lib/record-extra.functions.ts:57 | **The two calibration tables disagree, and "Contracts" overstates the count.** The pooled table reads only the newest 8,000 settled rows (`limit 8000`), while "graded" counts all of them and the per-page table reads 50,000. Past 8,000, the two tables show different numbers with no note. Separately, the crowd collector writes one row per ticker per UTC day (slot = day), so a contract listed for 20 days appears 20 times. The column headed "Contracts" counts contract-days, and n is overstated. | Bucket in SQL (`width_bucket(quoted, …)`) with no row limit. Rename the column "Daily prices", and add a second table that uses only the last row written before close for each ticker. |
| M6 | src/lib/ledger.server.ts:131-140 | **Weather prices can be written during the day being forecast.** The comment says days already under way are not written, but the guard compares the city's local `forecast.day` with the UTC `day`. `forecast.settled` means "crowd ≥ 0.9" (weather.functions.ts:175), not "day started". If the collector misses 00:00-05:00 UTC, the first write of the UTC day comes during the local day, while the crowd can already read the thermometer. | Compare against the city's local date or time. Skip once the local day has begun. |
| M7 | src/lib/connections.ts:46-167; src/lib/source-watch.ts:28-42; src/lib/source-watch.server.ts:16-23 | **Some live sources are not watched at all.** The Guardian (`content.guardianapis.com`, key `GUARDIAN_API_KEY`, read live through outside/keyed-news.ts → bet-media.server.ts) and OCC (`marketdata.theocc.com`, read by options-activity.server.ts:61) are missing from `CONNECTIONS` and `KEYED`. The halts reader's permanent `paused` field in kv `halts-state` (halts.server.ts:8-9) is not in `PAUSE_KEYS`; only the 100-hour store age catches it. `iem`, `nyt`, `gnews`, `alpha-vantage` and `sec-efts` are `noProbe` and have no `STORES` age check, so they are never checked at all. | Add the two connections and the key. Add `halts-state.paused` as a manual pause. Add `STORES` rows for the quota-limited readers, using their own state keys. |
| M8 | src/components/sources.tsx:52, :86-91; src/lib/sources.ts:103-109 | **Wrong copy.** "Of 106 sources that are tested directly: … 12 not tested" contradicts itself: `counts.total` includes the probes never sent (noProbe) and the keys not set. The Sources tab heading counts 45 "sources in use" from the hand-written `SOURCES_USED`, while the watch beside it counts 106 from `CONNECTIONS`: two lists for one concept. `SOURCES_MISSING` lists "nflverse" as not used, yet `CONNECTIONS` reads nflverse `games.csv` (connections.ts:136). | Say "Of 106 sources: 82 probed (N answering, …), 12 not probed, 12 waiting for a key". Generate `SOURCES_USED` from `CONNECTIONS` grouped by area, or at least assert the two lists match in a test. |
| M9 | src/lib/test-ledger.ts:252, :332, :352, :304, :383 | **A change of wording in a results file can turn a pass into a fail without notice.** Verdicts are compared as exact literals against fields typed `string`: `swingWithin.verdict === "VOID"`, `flipRecal.verdict === "VOID"`, `comovementSearch` `"CONFIRMED"`, `stockRanges` `/void/i`, and `fomcSwing.verdict === "PASS"`. If a script writes "Pass" or "VOIDED", the ledger reads "did not pass" (not "see results file"), and test-ledger.test.ts still passes. | Give each results script a literal union type, or add a test that fixes the allowed vocabulary per mapped field and fails on any value outside it. |
| M10 | src/components/model-page.tsx:492; src/lib/test-ledger.ts:82-84 | **"Running" includes tests that have not run.** The headline says "12 are forward records still running", but 6 of the 12 come from `notYetRun()`: tests written down that have not run (live-scorecard-tier, our-pick-rule, mortgage-treasury, options-unusual-forward, weather-forward-nbm, gas-weekly-3day). They are not forward records. | Add a verdict "not yet run" (or a flag `pending: "unrun"`), with its own bucket and wording. |
| M11 | .github/workflows/collect.yml (`/api/sources?quiet=1` twice an hour); src/lib/connections.ts | **The watch itself may provoke bot blocks.** About 82 live probes every 30 minutes, about 3,900 outside requests a day. These include full HTML pages on hosts that block bots: rottentomatoes.com, billboard.com, boxofficemojo.com, kworb.net, gasprices.aaa.com, dratings.com, tennisabstract.com, moneypuck.com, bitbo.io. Only 8 entries set `everyHours`. A challenge set off by the watch would then block the real reader. | Give every HTML or scraped host `everyHours: 6-12`. Keep the 30-minute probe for JSON APIs. |
| M12 | src/lib/fred.ts:37-40; .github/workflows/macro.yml | **Nothing tracks the age of the macro snapshot.** When FRED refuses the host, readings come from `macro-snapshot.ts`. In this checkout `takenAt` is 2026-12-02 (the only bot commit). The weekday job commits only when a reading changed, and neither /api/health nor any tab flags a snapshot several days old. (Not verified against origin: no network.) | Add a health check: `macroSnapshot.takenAt` older than 3 weekdays means stale. Show the age in the Macro tab's red line. |

### Low

| # | Where | Note | Fix |
|---|---|---|---|
| L1 | src/lib/ledger.server.ts:184 | `recentCloses` is exported but never used anywhere. | Delete it. |
| L2 | src/lib/ledger.server.ts:788-792 | A stray doc comment ("The prediction-market list on its own…") sits on top of the `BETS_RUN_MS` comment and describes code that no longer exists. | Delete it. |
| L3 | src/lib/outside/finnhub-earnings.ts, src/lib/outside/metaculus.ts | Nothing imports either file. `metaculus.test.ts` still runs in `npm test` through the `src/lib/outside/*.test.ts` glob. | Wire them in or delete them. |
| L4 | package.json `test` | Of 210 tracked test files, only `src/lib/exploder-forward.study.test.ts` is missing from the script. That looks intentional: it needs the local cache and takes about a minute. | Add a short comment saying so. |
| L5 | package.json `test` | Ten untracked in-flight test files are not yet listed (other builders' work, not a bug yet): src/components/ui/read-at-text, attention, cheap-growth-pace, company-fundamentals, implied-move, insider-filings, nflverse-usage, outside/release-times, outside/treasury-auctions, weather-normals. The two `outside/` ones are covered by the glob. | Add them when they land. |
| L6 | src/lib/ledger.server.ts:426 | `gradePlays`: a list that never reaches 20 held names / 500 stocks stays open forever. It is never voided. | Void it after 60 days. |
| L7 | src/components/desk.tsx:4475 | Collector run list rows are keyed on `run.at`, which has minute precision. Two runs in the same minute produce duplicate keys. | Return and use the row `id`. |
| L8 | src/components/desk.tsx:2215 vs src/lib/health.ts:26 | "Is the data current?" treats the collector as healthy under 2 hours old; /api/health's limit is 50 minutes. | Use one constant. |
| L9 | src/lib/ledger.server.ts:570-573 | When two players tie on top points at a position, only the one sorted first counts as a hit. | Count every player tied with the best score as a hit. |

---

## 2. Data hygiene

**Tables that grow with nothing to bound them, read on every page load.** `Desk` loads `loadRecord` and `loadScreener` when it mounts, on every tab (desk.tsx:219-233).
- `price_points`: one row per market per quote time, about 96 ticks a day × board size. `trackRecord` runs `count(*)`, `count(distinct symbol)`, `min` and `max` over the whole table on every visit (ledger.server.ts:966). Recommendation: keep the data, but compute these figures after each collector run and store them in kv, or add a daily rollup table.
- `collector_runs`: two rows per tick (`started` plus the final row), about 200 a day, never pruned, and no index on `at`. `runIfDue` runs `max(at)` on every tick (:636), and the scan check runs a `LIKE` scan (:277). Fix: `create index collector_runs_at on collector_runs (at)`, and delete `started` rows older than 2 days (they carry nothing).
- `screen_days`: about 2,488 rows per session. `screenBoard` runs a `lead()` window over the whole table on every page load (:941-950). Fix: compute the forward tally after each scan and store it in kv.
- `estimates` kind `crowd`: one row per contract per day. This is the largest source of growth. Keep it, and move the aggregation into SQL (see M5).

**kv keys that only accumulate.** These have per-symbol or per-row suffixes and are pruned only partly or not at all:
- `sec-facts:<SYM>`, `cheap-growth-figs:<SYM>`, `cheap-growth-news:<SYM>` and `analyst-target:<SYM>`: never deleted when a symbol leaves its list.
- `earnings-outlook:<SYM>`: deleted only on grading.
- `exam-settle:<estimate id>`: one key per exam row, kept forever (exam-ledger.server.ts:211).
- `picks-returns:*`.

Add a monthly prune for keys whose `at` is older than 90 days. kv's text primary key cannot serve `LIKE 'sec-facts:%'` unless the database collation is C, so the source watch's `kvLike` age check scans the whole table. Add `create index kv_key_pattern on kv (key text_pattern_ops)`.

**Data deleted that you may want to keep.** `estimates` is described as a record that is "never edited afterwards" (ledger.server.ts:3-7), yet rows are deleted from it in two places:
- `halt` rows are deleted 60 days after first seen (halts.ts:25, halts.server.ts:154).
- `analyst-insider` snapshots are deleted after 400 days (analyst-insider.server.ts:213).

If either should be kept, move it to its own table, so `estimates` stays a table that is only ever added to. The `bets` table is pruned after 2 days (bets.server.ts:162). That is acceptable because `bet_marks` keeps the daily history.

**Indexes for frequent queries.**
- `collector_runs (at)`, as above.
- `estimates (kind, made_at)`: needed by the source watch's `max(made_at) where kind = …` (source-watch.server.ts:30) and by the halts delete. Today's `(kind, graded_at)` index cannot serve either one.

**Time zones.** All columns are `timestamptz`. Two things to note:
- `outside_observations.day date default current_date` (migration 0014) depends on the session TimeZone. It is UTC on Neon, but a different setting would shift the day key.
- `estimates.slot` mixes UTC dates (crowd, entries) with New York local times (halts, `${haltDate}T${haltTime}`) and Kalshi close times. Record the time-zone basis in a comment beside each kind.

---

## 3. Upgrades by tab (S = under half a day, M = 1-2 days, L = more)

**Macro tests**
1. Lead with the verdict and the count of cells that could not be judged: 116 of 195 cells were "too few" and 79 "no edge". Fold the 13 × 15 grid away. (S)
2. At 375 px, show one card per state, listing the markets where it had enough cases, instead of a 16-column table. (M)
3. Filter: "states on now" only. (S)
4. Show each reading's source (live, CSV or snapshot) and its age, with a stale badge. This builds on M12. (S)
5. A small chart per indicator with its state thresholds drawn as lines. (M)

**Model**
1. Separate "not yet run" from "running forward record" (M10). Show each test's results `generatedAt` with a stale badge. (S)
2. A search box over the 72 tests, and keep the bucket buttons in view while scrolling. (S)
3. Move `Connections` (which probes about 82 hosts when the page opens, if the stored check is over 30 minutes old) to the Sources tab, and read only the stored history here. (M)
4. Show, for each source record, a reliability chart rather than prose. (M)
5. Make each test's id a link to its fold, so other tabs can point at it. (S)

**Record**
1. Server-side totals for every estimate kind, with a table per kind showing written, graded, voided and waiting, plus the oldest overdue item (M4). (M)
2. A reliability chart (said against happened, with intervals) for crowd bands and entry/exit levels. (M)
3. Do all the aggregation in SQL with no row limits (M5). Drop the 8,000- and 50,000-row pulls. (S/M)
4. At 375 px, show `CrowdDetail` as one stacked card per page instead of a 10-column table. (M)
5. Collector runs: per-step timings, failing notes highlighted, and a "runs with a problem" filter (needs C1/H3). (S)

**Tests (report)**
1. Rename it "Backtests", or merge it with the Model tab's register list. Give each block its register id and link to it. (S)
2. Make "Is the data current?" read the stored daily health result (section 4), so it matches the alert. (S)
3. Give each block its results file's `generatedAt` and a stale badge, using one shared helper. (S)
4. Fold the `StatsContext` table away by default. (S)

**Sources**
1. One list: generate the "in use" groups from `CONNECTIONS`, with each row showing its live state, its last answer, any reader paused on that host, and its key (M8, H2). (M)
2. Filters: trouble, paused, needs key, not probed, by area. (S)
3. Correct the counts copy (M8). (S)
4. Remove from "not used yet" whatever `CONNECTIONS` already reads, or assert in a test that the two lists do not overlap. (S)

**Changelog**
1. Fold months older than the current one, and add a text search. (S)
2. Give each entry a link to the tab it changed. (S)
3. Add a "data refreshed" line generated from the `generatedAt` changes in the results files, so a rerun shows up without anyone writing it in. (M)

---

## 4. A standing daily health check

**Where it runs.** A new read-only route, `/api/health/daily`, called by a GitHub job at 13:40 UTC. That is after the 12:15 collector cron, the 12:40 macro job and the 13:20 sources job. It writes `kv 'daily-health'` (the latest result) and `kv 'daily-health-log'` (the last 90 days of results). It answers 503 on any red item, so the job fails and GitHub emails the owner. Every check is a fact read from the database, with no outside requests. Its outside work is limited to reading the stored `/api/sources` verdict.

**What it verifies.**
1. **Collector.** All read from `collector_runs` over the last 24 hours:
   - age of the last completed run, against a 50-minute limit;
   - runs started but never finished, which means they were killed. More than 2 is red;
   - p95 run time against `TICK_MS`;
   - every step note that matches `failed|refused|stopped|paused|skipped|out of time|stored 0 of`, listed by step.
2. **Stores, against the NYSE calendar** (with holidays):
   - `screen_days` max(day) equals the last session, with at least 90% of the 2,488 symbols;
   - `price_points` crypto data under 90 minutes old, stocks within one session;
   - entries written for the last session;
   - `kv plays.asOf` equals `lastFullMonth`;
   - `spikes.day` equals the newest scan day;
   - the challenge's last history day equals the newest scan day.
3. **Forward records, one row per `estimates.kind`:**
   - newest `made_at` against the expected cadence (btc15 under 1 hour, crowd under 1 day, entry and exit one session, factor monthly, exams weekly, weather forward daily, the cheap, exploder and picks schedules, nfl in season only);
   - overdue backlog: `graded_at is null and due_at < now() - 3 days`. Red above a set limit per kind;
   - share voided in the last 7 days. A sudden jump means a grader fault, as in C2.
4. **Sources:**
   - the stored `source-watch` verdict;
   - every `PAUSE_KEYS` row, whether day or manual, with its age (fixes H1);
   - `halts-state.paused`;
   - keys that were set yesterday and are not set today.
5. **Results and copy:**
   - each `LEDGER` results file's `generatedAt` and how old it is (the same limits as "Is the data current?");
   - the register and ledger have the same ids;
   - no verdict outside the fixed vocabulary (M9);
   - `macroSnapshot.takenAt` within 3 weekdays.
6. **Tabs (smoke):** call each tab's server loader in turn, with a timeout: `loadRecord`, `loadRecordExtra`, `loadRegister`, `loadSourceWatchView`, the screener, plays, macro, bets and the others. For each, record whether it returned null or an error, and scan its JSON for `NaN`, `Infinity`, `"Invalid Date"` and `undefined` in strings. A tab whose loader fails or returns poisoned values is caught the same day.

**Where the result shows.**
- A status dot in the Desk header (green, amber or red), linked to the Tests tab.
- "Is the data current?" on the Tests tab, rewritten to list the stored result's items, each with its age.
- The red items in the Model tab's data section.
- The GitHub job's printed list, and the email when it fails.
- History in `daily-health-log`, to show when an item first went red.
