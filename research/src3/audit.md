# src3: free sources, round 3 of 10 — audit (2026-12-25)

Brief: `briefs/src3-brief.md` (outside the repository). Candidates, terms and the round-4 list: `candidates.md`.

## Plain words first

- **A grading path that could never finish is now reachable.** Kalshi moves a market out of its live list once it
  settled before the archive's cutoff, and the grader only asks the live list. Such a market comes back "missing", is
  never settled and never voided at the ceiling (that needs a market the exchange returned), and is asked again every
  run for up to 200 days while every record that names it waits for good. The new check asks Kalshi's own archive
  (`GET /historical/markets`, same host, public) for those markets and settles them by the grader's own rule.
- **Old results are asked again.** audit23 re-asks results one day after they are written. Nothing read a result
  again after that. Each day, a sample of up to 60 Kalshi and 40 Polymarket results written 30 to 200 days ago is asked
  again (Kalshi through the archive first, then the live list) and compared. A difference is listed for the owner and
  never applied.
- **Off until the integrator's dry probe.** At most 5 requests a day, through the exchanges' pacer, after grading in
  bets-grade.yml, never while the collector or the grading job is grading. A refusal stops that exchange at once.
- **Registered first** (src3-a): `2026-12-25-src3-kalshi-archive-settle`, descriptive, with its expected answer.
- Nothing else was added. The other candidates feed no listed question, model or grade (G3 and plain cross-checks rank
  last), or wait on a probe or on the models track (`candidates.md`).

## Fixes to src1 and src2 sources

None needed this round. src1's one failed check (the Chicago Fed table parsed to nothing, probe 2026-12-25T06:01Z) was
fixed by src2 on `builder/src2`, not yet on main; src2's own probes (Chicago Fed re-probe, NWS MOS) have not run. No
probe result arrived after src2's hand-back, so there was nothing new to fix. No src1 or src2 file is changed here.

## Upgrades (before / after), and which gap each moves

| # | Kind | Gap | What | Before | After |
|---|---|---|---|---|---|
| 1 | fix | G2 | Kalshi markets archived before they were graded | asked every run as "missing" for 200 days; never settled, never voided; every record naming them stays ungraded | asked once a day in Kalshi's archive; Kalshi's own yes or no settles them, its own void voids them (the grader's rule and write: a new row, or a ceiling void replaced) |
| 2 | data | G2, G4 | Stored results 30 to 200 days old | never read again after audit23's one-day re-ask | a daily sample asked again on both exchanges; same, flipped, unsettled and not returned counted, examples kept, nothing changed |
| 3 | data | G2 | The archive cutoff | unknown to the site | read and kept with each run, so the check (and a later round) knows which results only the archive holds |

What the owner can trust now that they could not before: a record that names a Kalshi market Kalshi has archived will
still be graded, and a stored result is checked against the exchange again weeks later, not only the day after.

## Budgets

| Source | Provider limit | Site budget | Use |
|---|---|---|---|
| api.elections.kalshi.com `/historical/cutoff`, `/historical/markets`, `/markets` | none published for unauthenticated reads (Basic tier 20/s) | the shared pacer's grading share (exchange-pacer.ts) | at most 4 requests a day: cutoff, the stuck tickers (60), the old sample in the archive (60), its rest in the live list |
| gamma-api.polymarket.com `/markets?closed=any&id=` | per endpoint | the shared pacer's grading share | 1 request a day (40 ids) |

The lane map is unchanged: both hosts are exchange hosts already declared (lanes.ts EXCHANGE_HOSTS), and the check is
a job route (`/api/bets14`, already in function-limits.ts JOB_ROUTES) called from bets-grade.yml, as the grading and hot
jobs are. The grade lane's seconds are untouched.

## Files

New: `src/lib/src3/{archive,archive.server,src3.test}.ts`, `scripts/src3-suite.test.mjs`, `research/src3/{candidates,audit}.md`.
Changed: `src/routes/api/bets14.ts` (three modes), `.github/workflows/bets-grade.yml` (one call, its own commit; a bad
answer is a `::warning::`, never a red run).
src3-a: `research/register.json` and `src/lib/test-ledger.ts` (the registration alone).
No file another builder changes is touched (checked against builder/src2, models4-r3, e2e4, sig9, audit23, sig10 and the
running worktrees); no separate patch is needed. connections.ts (src2 changes it) gets no entry: Kalshi and Polymarket
are listed there already, and a new probe row would add a request to every connection check.

## Tests

`src/lib/src3/src3.test.ts` (10 tests, through `scripts/src3-suite.test.mjs`): the cutoff's three forms; the archive
request (path, 60 cap, encoding); stuck markets settled only by the exchange's own yes, no or void (open, pending and
not returned write nothing, no ceiling void); old results' four outcomes and examples on both exchanges; the kept
totals and the note; on a migrated database with a fake exchange: the dry probe (5 requests, the right tickers only,
nothing written), switched on (writes the stuck results, replaces the ceiling void, never changes the flipped old
result; once a day; off asks nothing), a refusal stopping Kalshi at once and written down for the other readers, the
collector's grading claim; the wiring (route modes, workflow call, register entry).

## Dry probe and switch-on routes (integrator, after deploy, inside a window, with the cron secret)

1. `GET /api/bets14?mode=src3-archive&dry=1` should print `{ ok: true, ran: true, note, run }` with:
   - `run.cutoff` an ISO time about two to three months back (Kalshi's `market_settled_ts`);
   - `run.stuck.total` (the tickers asked as "missing" at least twice in 3 days), `run.stuck.said` (yes, no, void, open,
     pending, not returned for the first 60), `run.stuck.sample` (8 tickers with their asks and what the archive said),
     `run.stuck.written` 0 (dry);
   - `run.cross.kalshi` and `run.cross.polymarket`: `asked`, `same`, `flipped`, `unsettled`, `notReturned`, `examples`;
     `kalshiArchive` and `kalshiLive` (where the Kalshi sample was found);
   - `run.requests` at most 5 and `run.refused` empty. The note is one line with every count.
   Any `refused` entry, or `ok: false`: do NOT switch on; the refusal is already written down for every reader.
   `ran: false` with "the collector is grading now" or "a grading call is running": call again a minute later.
2. Only if 1 shows `refused: []`: `GET /api/bets14?mode=src3-on` prints `{ ok: true, on: true }`. bets-grade.yml then
   calls `mode=src3-archive` after grading; the first call of each UTC day runs (the summary line "archive check ..."),
   later calls print "already ran today". `mode=src3-off` prints `{ ok: true, on: false }`.
3. `GET /api/bets14?mode=src3-archive&read=1` prints `{ ok: true, at, kept, on }`: the last run, `runs`, `since`,
   `totals` (settled, voided, flipped, unsettled, checked) and `settledIds`. Asks nothing.

## Not verified

- Nothing from the archive was fetched from this machine: whether stuck markets exist at all, and how many, is what
  the probe says. The fixtures are hand-made in the documented Market shape.
- Whether `/historical/markets?tickers=` returns every archived ticker asked in one page (the docs say the filter takes
  a comma-separated list and `limit` defaults to 100; 60 are asked).
- Whether a "missing" ticker is missing because it is archived or for another reason (a ticker the exchange never
  had): the probe's `not returned` count says how many the archive does not hold either.
- The cutoff value itself (a 2026-12-01 note said 2026-10-02).
- Nothing rendered (no browser from this machine; the check shows no new figure, it settles rows existing records read).
- Tests: the touched tests and every related test (`node scripts/related-tests.mjs`), both normally and under the
  clock-ahead import; narrow-tsc on the changed files: exit 0. See the hand-back report for the batch results.

## Deliberately skipped as low value (or not allowed)

- Polymarket "closed events" (`/events?closed=true`): Polymarket does not archive; the grader's `/markets?closed=any&id=`
  already returns a closed market by id.
- NOAA Climate at a Glance, openfootball, Fed speeches RSS: no listed question, model or grade reads them.
- Sleeper as a Props test, MOS as a Weather voice: wait on the models track and on src2's probe (round 4, ranked first).
- A connections.ts row for the archive: the hosts are listed; a probe would add a request per connection check.

## Changelog lines

- fix: Kalshi markets that Kalshi moved to its archive before the site graded them are now settled from the archive by the grader's own rule, so the records that name them can be graded instead of waiting for good.
- data: Each day a sample of stored results 30 to 200 days old is asked again on both exchanges and any difference is listed for review; nothing is changed by the check.
