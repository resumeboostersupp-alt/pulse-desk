# pipeline4 audit (2026-12-20)

Builder branch `builder/pipeline4`, three stages:

| stage | items | commit subject starts |
|---|---|---|
| a | 1. Guard library at ingest | `pipeline4 a: one guard library at ingest` |
| b | 2. Nightly reconciliation; 3. Freshness and the stuck alarm | `pipeline4 b: nightly reconciliation` |
| c | 6. Display spec; 4. Lineage helper | `pipeline4 c: one display spec` |

Every new test file runs through `scripts/pipeline4-suite.test.mjs`. That file is picked up by the `'scripts/**/*.test.mjs'` part of `npm test`. I used it because package.json was being changed by nfl2 and cicd4 at the time. `src/lib/test-list.test.ts` now accepts files that a `scripts/*-suite.test.mjs` SUITE list names. **Integrator:** you may move the SUITE files into package.json's second `node --experimental-strip-types --test` list, then delete the suite file.

## 1. Guards (src/lib/guards/)

There is one library for every kind of check:
- `figures.ts`: units and ranges for each kind of figure (price, change, percent, share-of, short-share, share-count, yield, volume, chance, day, time). It reuses the door's FieldRule.
- `jumps.ts`: a step against the kept value, where a split between the two explains the step.
- `security.ts`: common share vs preferred, warrant, right, unit or note. It reads the symbol file's code, then the name, then the symbol form.
- `run.ts`: runs a list of guards and returns kept and bad rows with stable reasons.
- `guards.server.ts`: sends failed rows to `ingest_quarantine` with the reason `guard <id>: …`. The counts appear on Data status as "By check".

Each guard, and the real bad row it was built from (the test fails first; the log of the run before the wiring is kept outside the repo):

| guard | wired at | real row caught |
|---|---|---|
| `share-count` | `company-fundamentals.server.ts` (SEC companyfacts) | **FBYD**: SEC filed 10 shares while 2,652,956 shares were sold short. This is what turned the squeeze board's short share into 26 million percent (tabs17). The headline `shares` is nulled and the row is quarantined. |
| `share-step` | same | A filed count that steps more than 4x from the kept value with no split between them. A 1-for-10 reverse split explains a 10x drop, and that drop passes. |
| `special-as-regular` | `dividends.server.ts` buildDividendsView | **RLI** before the tabs17 fix: forward $12.72 on a $3.52 regular year (yield 20.9%) with the special counted as regular. The row is left out of the table and the marks, and quarantined to `dividends-view`. OXLC, AGNC, a first-year payer and a token-to-real raise all pass. |
| `yield` | same | Any yield outside 0 to 200%. |
| security kind | tests only (see call sites below) | **FCNCP** (First Citizens preferred), found by its code, its name and its symbol form. Against the whole symbol file the fallback catches 1,485 of 1,555 non-common listings (95.5%) and wrongly flags 8 of 11,715 common, ADR and fund listings. |
| `shortOverCount` | tests only (see call sites below) | FBYD: the count is under half the shares sold short, so the count belongs to another listing. |

**Guard call sites in other builders' files.** I left these alone. The integrator should wire them after the merges:
- `src/lib/short-interest.server.ts` (screener4): `shortOverCount(short, count)` before the short share is written. Use `stepProblem({kind: "share-count", …})` for the count read beside it.
- `src/lib/universe-wide.server.ts` (screener4): `stepProblem({kind: "price", prev, next, splits})` on each listing's newest close, and `securityKind(symbol, {code, name})` to drop non-common listings.
- The universe-list builders (`scripts/universe-*.mjs`, `scripts/cheap-universe-build.mjs`): `securityKind` should drop non-common listings. **Owner decision needed:** `universe-data.ts` holds 10 non-common listings today, and `cheap-universe-data.ts` holds 12: EAI, EMP, ENJ, GJS, ENO, ELC, LILAP, CDZIP, FRMEP, WAFDP, FCNCP, MNSBP. These feed every scan. Removing them changes registered tests' inputs.
- nfl2's files: none needed.

## 2. Reconciliation (src/lib/reconcile/, .github/workflows/reconcile.yml)

How it runs:
- Nightly at 06:33 UTC, inside the write window. It calls `GET /api/collect?only=reconcile` with the cron secret and reads the store only (no outside request).
- It keeps the result in kv `reconcile:v1`, and `?only=reconcile&read=1` reads that copy back.
- `scripts/reconcile-issues.mjs` opens one GitHub issue per kind that is newly apart, titled "Reconcile: <kind>". The job's permissions are `contents: read, issues: write`.

What it compares, and the tolerance for each:

| figure | where it is stored | tolerance |
|---|---|---|
| close | day-quotes, screen_days, closes_daily, universe_names, value_rows, the Dividends view | 0.5% |
| day change | the same stores | 0.3 points |
| index day change | the board (`board-quotes:v1:all`) against the overnight backdrop (`after-hours-scan`), read within 2 h of each other | 0.3 points |
| close against a second source | Marketstack end-of-day (the second source) | 1% |

The results show on Data status.

**HSI/DAX finding and fix (issue #5).** Thursday's and Friday's stored closes prove the board right and the backdrop wrong:

| index | board change | backdrop change, before the fix |
|---|---|---|
| ^HSI (22,006.64 over 21,872.67) | +0.61% | +0.23% |
| ^GDAXI | +1.15% | +0.48% |
| ^STOXX50E | +1.15% | +0.40% |

- The backdrop took its base from the last 2-day bar before the session. With pre- and post-market bars included, that bar is not the previous official close.
- The fix: `after-hours.server.ts` now makes one more spark request (`range=1d&interval=1d`) for the day-change ids. `backdropOf` uses its `chartPreviousClose`, which is the base the board uses. The old bar logic stays as the fallback.
- This is in after-hours, not in `sparkMap` as tabs17 had guessed.
- Tests: `reconcile.test.ts`; `after-hours.server.test.ts` was updated for the extra call.

**Not done: the other top disagreements.** They need the first run on the deployed site; this Mac has no database access. **After deploy, the integrator should:**
1. Run this inside minutes :00–:09 or :30–:39: `curl -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/collect?only=reconcile"`
2. Read the kinds that are apart, widest first.

## 3. Freshness and the stuck alarm (src/lib/freshness/)

**Repo-built files.** Each file built in the repo has a cadence, a builder, and a schedule (a workflow or none). Files with a snapshot are read from `saved_snapshots` first.

| file | cadence | rule |
|---|---|---|
| universe | 30 days | built |
| cheap universe | 30 days | built |
| symbol file | 30 days | built |
| every-stock | 30 days | built |
| more-coins | 30 days | built |
| venue-coins | 30 days | built |
| world listings | 90 days | built |
| world holidays | 60 days | judged by the last day covered |
| catalyst-size | 100 days | built |
| NFL season | 7 days | in season only (Sep 1 to Feb 15); snapshot part `nfl-season` |
| macro snapshot | 4 days | schedule `macro.yml`; snapshot part `macro` |

- A file is **stuck** when it is older than two cadences, or older than one cadence with nothing scheduled to rebuild it.
- The check runs on the nightly reconcile call and is kept in kv `repo-files:v1`.

**Stored datasets.** Each of the 117 registry datasets is stuck when its newest row is older than twice its age rule (hours or sessions). Waiting datasets, and datasets with no rule, are never stuck.

**Where it shows:**
- Data status gets a red "Stuck" block at the top, plus a "Files built in the repo" fold.
- `/api/health` gets a `stuck` block (detail only), red when anything is stuck. It stays out of `ok` and the status code, per owner decision A1.

**Stuck on 2026-12-20, from the files' own stamps:**
- **NFL season file**: built 2026-12-01, 19 days old against a weekly cadence, nothing scheduled in main.
- **Mumbai exchange holidays (`world-holidays-data.ts`, NS)**: the list ends 2026-12-31, 11 days away. Market open and closed states for the NSE go wrong from 2027-01-01. Rebuild with `node scripts/build-world-listings.mjs <cache-dir>`.
- **Due soon, nothing scheduled:**
  - The universe (built 11-29) and the cheap universe (12-02) pass 30 days on 12-29 and 01-01.
  - The symbol file (12-06), every-stock, more-coins, venue-coins and world listings (12-07 and 12-08) pass 30 days in early January.

Stored datasets are judged on the deployed site only; I could not read them from here.

**Integrator: once nfl2 is merged**, set `schedule: "nfl-season.yml"` on the `nfl-season` row of `REPO_FILES`. The test does not depend on it.

## 6. Display spec (src/lib/display-spec.ts)

One rule list for any table cell:
- the true minus, not a hyphen;
- no sign on a figure written as zero;
- no NaN, undefined, Infinity, null or [object];
- no raw float (5+ decimals on a figure ≥ 1).

I ran it over the live check of 2026-12-19 (run 50614144556; 132 wide pages; 1,966 tables). It found 36 cells on 11 tabs and no false positives. Sub-cent coin prices and a company named "Infinity …" pass.

**Fixed here:**
- Undervalued's percents (`undervalued-tab.tsx` `pc`): "-0.0%" and "-12.1%" now read "0.0%" and "−12.1%".
- Futures › More / Options › More positioning counts (`free-sweep-2.tsx`): "-17,907" now reads "−17,907".

**Left, with their files** (a hyphen minus; cosmetic):

| tab | file | owner |
|---|---|---|
| Commodities › Shortages | `commodity-companies.tsx` | |
| Econ, crowd's pick | `proof-tabs.tsx` | |
| Holdings, since paid | `holdings-extra.tsx`, `holdings-glance.tsx` | |
| Options chain Δ | `options-explorer.tsx` | |
| Report › Timing | `entry-spread.tsx` | |
| Screener › Breakout | `breakout.tsx` | screener4's area |
| Screener › Short | short-interest view | screener4 |
| Strategic | `strategic.tsx` | |

**Suggested:** the live check (`scripts/live-check.mjs`) could run `tableFindings` over each page's tables as a soft finding.

## 4. Lineage (src/lib/lineage.ts)

- One helper, `lineageNote(id)`, writes each figure's note: what it is, how it is worked out, its source, when it was read, and a pointer to Data status.
- There are 24 figures, each tied to a registry dataset. The registry is not imported, because it is 74 KB of SQL in every page.
- `lineage.test.ts` spot-checks 20 figures against their registry rows (the same provider is named, and no internal words appear).
- `<ReadAt from="…">` adds the note to the as-of hover. It is wired on Crypto's board, News, Politics polls, DFS salaries, the sports slate and news-by-ticker prices. Other panels can adopt it one prop at a time.

## Skipped as low value (one line each)

- 5. Insight pipeline: learn5 owns registered formula ideas. A second research/insights path would duplicate it, so I did not start it.
- Display: the hyphen-minus cells left above are cosmetic, and several sit in other builders' files.
- Lineage on every figure of every tab: only six panels are wired. The rest is per-file adoption.
- A per-table stuck check for kept feeds: `feed-cadence.ts` already goes late at twice the refresh time.

## Changelog lines for the integrator (changelog.ts is nfl2's)

- Bad rows are now turned away at ingest and counted on Data status. A share count of 10 (FBYD) or a special dividend read as regular (RLI) no longer reaches a page.
- Hong Kong, DAX and Euro Stoxx 50 overnight changes now use the same previous close as the board, so the two agree.
- Every night the same close and day change are compared across every store, with Marketstack as a second source. A disagreement shows on Data status and opens one issue.
- Data status and the health check now say when anything is stuck: a store past twice its expected cadence, or a file built in the repo that nothing rebuilds.
- Undervalued's percents and the futures positioning counts use the true minus and never show "−0.0%".
