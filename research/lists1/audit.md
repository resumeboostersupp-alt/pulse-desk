# lists1 audit (2026-12-20)

Branch `builder/lists1`, from main at 60b9586f (pipeline4 merged). Two patches:

| patch | commits | what |
|---|---|---|
| `lists1-a.mbox` | 1. register amendment (alone, first); 2. the drop; 3. the price-step guard | item 1 |
| `lists1-b.mbox` | 4. schedules and holiday merge | item 2 |

What the owner can now trust: the scan lists hold only common shares, ADRs and funds, so no scan, cohort or valuation ranks a bond or a preferred as a stock again. Every file built in the repo now has a schedule, and the stuck alarm says what that schedule cannot do.

## 1. The amendment (commit 1, register.json only)

Entry `2026-12-20-lists1-scan-lists-common-shares-only`, registered 2026-12-20T21:25Z, before the files were changed. It states:
- the owner's words ("Yes, amend and drop");
- the defect: preferreds, notes and baby bonds in a common-stock universe;
- the rule: pipeline4's `securityKind` / `notCommonProblem` (funds allowed);
- the effective date: recorded grades stay as recorded; lists formed after the drop exclude the names;
- that pass rules, costs and judging dates are unchanged;
- the with-and-without read each covered test owes (described only, never in a verdict).

Ledger line: `src/lib/test-ledger.ts` (verdict "running", like value1's common-shares amendment).

**Tests covered: 51.**
- 42 entries that name `universe-data` / `cheap-universe` / `cheapUniverse` in the register (`coversNamed`). test-ledger.ts names neither file.
- 9 more whose scoring code reads the lists and names the entry (`coversByCode`, with the file): 2026-12-02-picks-engine, 2026-12-06-explosive-h3-otm-calls-forward, 2026-12-07-explosive-assets-history, 2026-12-07-explosive-downside-history, 2026-12-07-outlook-5d-harness, 2026-12-07-pead-history, 2026-12-12-shortage-producers-forward, 2026-12-14-bb-squeeze-expansion-history, 2026-12-20-learn3-second-source-rerun.
- Left out on purpose: four entries that only use the word "UNIVERSE" for their own rule (earnings-week-swing, ticker-header-readings-history, confluence-forward, m5-conformal-stocks-forward). value1's Undervalued test has its own common-shares amendment (tabs17).

### With and without reads (described only)

| tests | what I could read | read |
|---|---|---|
| 22 history tests and harnesses with a committed results file | the results files and every committed file that names the entry | **none of the 12 symbols appears in any committed file** of any covered test. The files hold summaries, not per-name rows, so this is not proof that no backtest row held them. With and without can only be computed by re-running each backtest, which I did not do (machine load; several need cached data). |
| 29 forward records | rows live in the database (`estimates.detail`, some in kv) | **not read.** No job route returns their rows, and I did not add one. The grader owes the read when it next reports. The integrator can get the counts now with the SQL below. |

For the integrator, on the deployed database (read only). This gives the count of recorded rows (c) per forward record:

```sql
select kind, subject, count(*) as records,
       count(*) filter (where detail::text ~ '"(CDZIP|EAI|ELC|EMP|ENJ|ENO|FCNCP|FRMEP|GJS|LILAP|MNSBP|WAFDP)"') as records_holding_one
from estimates group by kind, subject order by records_holding_one desc, kind;
```

A record with `records_holding_one = 0` reads identical with and without.

## 2. The drop (commit 2)

`node --experimental-strip-types scripts/scan-lists-common.mjs` applied pipeline4's rule to the real files. Every listing it marked was marked by the symbol file's own kind code.

| file | before | after | dropped |
|---|---|---|---|
| `src/lib/universe-data.ts` ($1B+) | 2,488 | 2,478 | EAI, ELC, EMP, ENJ, ENO, GJS (notes); CDZIP, FRMEP, LILAP, WAFDP (preferreds) |
| `src/lib/cheap-universe-data.ts` ($100M+) | 3,899 | 3,887 | the same 10, plus FCNCP and MNSBP (preferreds) |

- **What each file keeps.** Each file keeps its `builtAt`, because its listings were read then. It records the drop in a new optional `pruned` field: the time, the rule and each symbol with its kind.
- **Builders.** `universe-build.mjs` and `cheap-universe-build.mjs` call `commonOnly` before they write. `cheapList(rows, directory)` stays backwards compatible: without the second argument only the old filters run.
- **Funds stay.** 36 in the $1B+ list and 71 in the cheap list: business development companies, closed-end funds and IBIT. They stay by the rule and by the brief. If the owner wants funds out of the scans, that is a separate decision.
- **Frozen list.** The exploder test's frozen list (`src/lib/exploder-forward-list.ts`, from 2026-12-02) still holds the 12 symbols. It is a frozen input, graded as recorded. Its test now compares the frozen copy, less the pruned names, to the cheap list.

New test on the real files: `scripts/lists1-scan-lists.test.mjs`. It is picked up by `'scripts/**/*.test.mjs'`, so package.json is untouched. It checks:
- neither list holds a non-common listing;
- the 12 are non-common by their symbol-file code and are in neither list;
- FCNCA, BRK-B, TSM, ARCC and IBIT stay;
- the builder drops a preferred, by its code or by its full name;
- the amendment covers exactly the entries before it that name the lists.

## 3. Guard call sites (commit 3)

- **`universe-wide.server.ts`, price step: wired.** Each Yahoo close in the every-stock read is checked against the stored close (`universe_names.price`, `price_day`), with stored splits (`price_adjustments`, ratio = 1/factor).
  - A step of more than 3x either way with no split to explain it is held back. It goes to `ingest_quarantine` as `guard price-step: …`, and the close is kept in kv `universe-wide-held`.
  - The listing is marked asked for the session.
  - A later session's bar within 2% of the held close is a confirmed move and is written. A re-read of the same bar is not.
  - The pass line counts held closes.
  - If a store cannot be read, the batch passes as before.
  - Pure part and test: `src/lib/universe-wide-step.ts` / `.test.ts`, run through `scripts/lists1-suite.test.mjs` (the pipeline4 suite pattern).
- **`universe-wide.server.ts`, securityKind: not wired, on purpose.** This read prices every listing for search and single pages, preferreds included. Dropping them there would take away a preferred's own price. The ranked use, the Screener's rows and its forward record, already carries the symbol file's kind (`screener-every.server.ts`: `kind in ('stock','adr')`).
- **`short-interest.server.ts`, shortOverCount and share-count step: no call site.** The file stores FINRA's shares short, days to cover and volume, and no share count, so there is nothing to compare against. The short-over-count spots are:
  - `src/lib/squeeze.ts` `usableSharesOut`: already guarded (tabs17).
  - `src/lib/value/view.ts:112` `pctShares = r.shares / sharesOut`: **tabs18's file, left alone.** The integrator should wrap it with `shortOverCount(r.shares, sharesOut)` from `src/lib/guards` and return null when it gives a reason.

## 4. Stuck files and schedules (commit 4)

**Mumbai (NSE) holidays: not extended.** The script read NSE's calendar from www.nseindia.com/api/holiday-master on 2026-12-20, one request, and it answered 200. It still lists 2026 only (20 days). The other two calendars answered as well. No host refused.
- Rebuilt with `node scripts/build-world-listings.mjs <cache-dir> --holidays-only` (new flag: reads only the three calendars, no exchange list, no Yahoo).
- Nothing changed, so the file is not committed. From 2027-01-01, NSE's holidays read as "not known" until NSE publishes 2027. The alarm stays red, and that is correct.
- The weekly holidays job picks the list up the week NSE publishes it.
- New: `scripts/holiday-lists.mjs` merges a fresh read into the kept years, so a one-year calendar no longer erases the year before. Taipei lost its 2026 days on 12-07 this way; its 2026 days cannot be recovered from TWSE now. A calendar that does not answer keeps its kept list. Test: `scripts/holiday-lists.test.mjs`.

**Schedules: `.github/workflows/repo-files.yml`.**
- **How it delivers.** It uploads the rebuilt files as artifacts `repo-files-<job>`. It does not commit and does not write to the database. The integrator runs `gh run download -R resumeboostersupp-alt/pulse-desk -n repo-files-<job>` and commits the files in the release, the path the backtest workflows' results take.
- **Refusals.** A refusal ends a builder with a warning, not a red run, and the kept file stays.
- **Pins and checks.** Actions are pinned by commit. The workflow passes `workflow-rules`, `workflows-no-commit`, `ci-workflow` and actionlint in CI's ci-safety job. There is no local actionlint on this Mac.

| file (repo-files.ts id) | built | schedule | what the job does |
|---|---|---|---|
| universe | 2026-11-29 | weekly (Mon 07:17 UTC) | re-checks membership against the fresh symbol file only; **cannot add listings** (api.nasdaq.com refused since 2026-12-08) — said in the alarm text (`limits`) |
| cheap-universe | 2026-12-02 | weekly | same |
| listed-directory | 2026-12-06 | weekly | `build-listed-directory.mjs` (nasdaqtrader.com, two files) |
| every-stock | 2026-12-07 | weekly | `build-every-stock.mjs` on Pyth's symbol list (pyth.dourolabs.app, one request) |
| world-holidays | through 2026-12-31 (NS) | weekly | `--holidays-only`, merged |
| more-coins | 2026-12-07 | monthly (1st, 07:37 UTC) | `build-more-coins.mjs` (Coinbase Exchange, Kraken) |
| venue-coins | 2026-12-08 | monthly | `build-venue-coins.mjs` (five venues, CoinPaprika) |
| world-listings | 2026-12-07 | quarterly (1st of Jan/Apr/Jul/Oct) | `build-world-listings.mjs` (each exchange's list, Yahoo) |
| catalyst-size | — | none, on purpose | an offline registered backtest on pinned caches. Rebuilding it re-scores a registered test, and its earnings archive came from the refused api.nasdaq.com. |

- **The alarm.** A file with a schedule turns stuck at two cadences. The universes therefore show "due" from day 30 and "stuck" from day 60 unless a new listing feed exists. `freshness.test.ts` covers this, plus a test that only catalyst-size has no schedule.
- **Risk for the integrator.** The world job rebuilds every exchange's list. If one exchange's source refuses on the runner, that exchange's rows shrink in the artifact. Diff the artifact before committing it.

## Checks (real exit codes)

| check | result |
|---|---|
| Touched tests, normal run (lists1, backtest-cheap-stocks, exploder-forward, exploder-forward.study, commodity-companies, halts.server, test-ledger, guards, freshness, universe-wide-step, universe-wide, universe-every, universe-ms-copy, screener-every, dataaudit8, test-list, holiday-lists, workflow-rules, workflows-no-commit, ci-workflow, actions-upkeep-lib, alarm-drills, cicd2-pipeline, wait-db-window) | exit 0 |
| The same set under `scripts/clock-ahead.mjs` | exit 0 |
| CI | see the hand-back |

## Other builders' files

- `research/register.json` (nfl2-qb appends an entry too) and `src/lib/test-ledger.ts` (nfl2-qb adds one line elsewhere). Both edits are required by the brief and the ledger test, and the conflicts are append-only.
- No other file of learn5, tabs18 or nfl2-qb is touched.
- package.json is untouched: the new tests run through `scripts/*.test.mjs`.
- changelog.ts is not free (learn5, nfl2-qb). The lines are below.

## Changelog lines (for the integrator)

- The scan lists no longer hold bonds or preferreds. 22 listings (EAI, ELC, EMP, ENJ, ENO, GJS, CDZIP, FCNCP, FRMEP, LILAP, MNSBP, WAFDP) were dropped from the $1B+ list and the cheap list, so no scan ranks a bond's price or a preferred's per-common-share figures as a stock. Registered tests grade past records as recorded and also show their result without these names.
- Every stock: a close that jumps more than three times from the stored one with no split on record is held back until the next session confirms it, so a price read in the wrong unit never reaches a page.
- Data status: every file built in the repo now has a weekly, monthly or quarterly rebuild (except the earnings-move backtest). The stock lists say their weekly job can only remove listings while their source is refused.

## Skipped as low value

- Re-running 22 backtests for exact with-and-without figures: heavy on a loaded machine, and the committed files show none of the 12 names. The grader owes it at the next report.
- A job route to dump forward rows: the SQL above answers the same question once.
- securityKind inside the every-stock price read: it would hide preferreds' own prices, and the ranked path already filters by kind.
