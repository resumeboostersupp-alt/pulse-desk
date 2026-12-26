# src6: free sources, round 6 of 10 — audit (2026-12-26)

## Plain words first

- **The props gate's exam weeks no longer wait for someone to download the injury report by hand.** Until now each exam
  week's list of players ruled Out or Doubtful came from a file a builder downloaded and committed (models8 did weeks 13
  to 15 at 07:37Z today). Weeks 16, 17 and 18 would each have needed the same hand step, and a week nobody committed by
  the decision date is priced with the share-out off. Now the collector's "nfl injury" step reads the same nflverse
  file itself, once a completed exam week is missing (one read a week), only after the freeze, and keeps each week
  append-only with its read time. The exam reader takes the committed weeks first and the site's weeks after them.
  Gap moved: **G2** (the gate's exam units are built on time, the same way every week) and **G4** (a figure's input
  traced: every exam week's list now names the read that made it).
- **Off until its dry read passes.** The switch (kv src6-exam-injuries) starts off; the dry route reads the file once,
  stores nothing, and compares weeks 13 to 15 with models8's committed lists (registered pass: at most 2 team-weeks
  differ; expected 0).
- **Sleeper as a second injury source: not built**, as the brief says, because sleeper-props-v1 (merged 12-25 18:18Z)
  cannot have a graded week before week 16's last game (Monday 12-28). Listed for round 7, with a design that needs no
  new request.
- **No new host.** github.com is declared ("nfl injury" step, lane bets), the file is the one the NFL desk already reads
  every 6 hours, and every request goes through politeFetch and the shared one-day pause.

## Upgrades (before / after), and which gap each moves

| # | Kind | Gap | What | Before | After |
|---|---|---|---|---|---|
| 1 | data | G2, G4 | the props gate's exam weeks' injury report | weeks 13 to 15 committed by hand from this machine; weeks 16 to 18 would wait for another hand read; a week never committed is priced with the share-out off | the site reads nflverse's file once a completed exam week is missing (after the freeze, switch on), keeps it append-only in kv props-exam-injuries with readAt, Last-Modified and rows per week; the exam reader uses committed weeks first, then the site's (src6-examcheck.patch) and prints which weeks came from the site and how many team-weeks differ where both hold a week |
| 2 | data | G4 | the Props page's gate line | no word on which weeks' injury reports the exam units were built on | "Exam weeks' injury report read for weeks 13 to N: P players listed out or doubtful across T team-weeks (read X ago)", with nflverse as the source, the freeze rule and the append-only rule on hover; shown only once the site has kept a week |

## Budgets

| Source | Requests | Pacer | Pause |
|---|---|---|---|
| nflverse injuries_2026.csv.gz (github.com) | one per completed exam week (weeks 13 to 18: at most six reads in the whole season, the first read taking every completed week at once), never two within 20 hours; while the switch is off, no request and one kv read a collector turn | politeFetch (one at a time per host, 30-second limit, no retry); streamed, the step starts it only with 33 s left in its lane | a 403, 418, 429, 451 or a web page sets the shared github.com pause (kv nfl-injury-reserve pausedAt), which every nflverse reader honours for a day; never another host or client |
| Dry route | one request, nothing stored | same | same |

The lane map is unchanged ("nfl injury" already declares github.com). The step is not a grading step, so the grade lane's
264 s are untouched.

## Files

New: `src/lib/src6/{exam-injuries,exam-injuries.server,src6.test}.ts`, `scripts/src6-suite.test.mjs`,
`research/src6/{candidates,audit}.md`.
Changed: `src/lib/nfl-injury.server.ts` (one call in collectNflInjury after the last-season read),
`src/lib/props-book.functions.ts` and `src/components/props-book.tsx` (the gate line), `src/lib/connections.ts`
(row nflverse-exam-injuries, noProbe: same host as the nflverse release files row), `research/register.json` and
`src/lib/test-ledger.ts` (src6-a).

SEPARATE PATCHES (models8's files; apply after models8-b and src6-b):
- `patches/src6-jobs.patch` (src/routes/api/jobs.ts): modes `src6-exam-injuries&dry=1`, `src6-exam-injuries-on|off`,
  `src6-exam-injuries-check`. Passes models8's committed document to the dry and check routes.
- `patches/src6-examcheck.patch` (src/lib/props-exam/check.server.ts + new src/lib/src6/exam-union.test.ts + the
  suite's SUITE line): `examDocOf(sql)` builds the union; models8ExamCheck uses it when no document is passed and
  prints `injuryReport.fromSiteRead` and `committedAndSiteDiffer`. models8's tests pass their own document, so they
  are unchanged.
Both: `git apply --check` OK on models8-r4 (1137ba33) + src6-a + src6-b; main has no change to jobs.ts,
props-exam/, nfl-injury.server.ts, props-book.* or connections.ts since models8's base (c70b02fd), so they apply on
main + models8 the same way.

No migration, no schedule change, no new results file, no new host, no change to models8's lists or to any frozen
figure.

## Tests

- `src/lib/src6/src6.test.ts` 11/0 (the sink, the due rule with the freeze and switch guards, the append-only merge,
  the union, the page line, the step against an in-memory Postgres with a fake github.com: one read, nothing more until a
  week completes, 20 hours apart, a kept week never rewritten and a differing copy counted, no request before the
  freeze / without the freeze row / with the switch off, a 429 and a web page set the shared pause, the dry route stores
  nothing and compares, the check and switch routes, and the collector's "nfl injury" step making the read), normal and
  clock-ahead; via `scripts/src6-suite.test.mjs` (child env drops NODE_TEST_CONTEXT).
- With the patches applied on models8-r4: `src/lib/src6/exam-union.test.ts` 1/0, `src/lib/props-exam/props-exam.test.ts`
  unchanged and passing (23 with src6.test, both modes); `scripts/src6-suite.test.mjs` + `scripts/props-exam-suite.test.mjs` 3/0.
- Related tests (`node scripts/related-tests.mjs`: 484 files, 20 batches of 25, under nice): normal 3,348 pass, 0 fail;
  clock-ahead 3,347 pass, 1 fail: `src/lib/ux1.test.ts` "ten years of daily closes replay in well under a second"
  (5,984 ms at load about 30; passes alone 18/18 clock-ahead: timing only, as src5 saw). After the rebase onto main
  eebafa13 (audit26 merged; no shared file): test-ledger, src6, nfl-injury.server, connections, lanes and the suite 46/0
  both modes.
- `node scripts/narrow-tsc.mjs`: exit 0 on the branch (8 files) and on models8-r4 + src6 + both patches (15 files).
- The personal-information grep: 0 hits (branch diff and both patches).

## Dry probe and switch-on routes (integrator, after deploy of models8-b, src6-a, src6-b and both patches; inside the window, with the cron secret)

1. `GET /api/jobs?mode=src6-exam-injuries&dry=1` should print `{ ok: true, registerId, dry: true, stored: "nothing",
   file: { status: 200, lastModified: <a time near 07:00Z of the day>, rowsByWeek: { "13": ..., "14": ..., "15": ...,
   "16": ... } }, desk: { season: 2026, week: 16 or 17 }, completeWeeks: [13, 14, 15] (16 too once week 16 is over),
   wouldAdd: [{ week: 13, teamWeeks: 25, players: 74 }, { week: 14, 26, 61 }, { week: 15, 27, 68 }, ...],
   notInFileYet: [], committedCompared: { "13": { teamWeeksDiffering: 0 }, ... }, verdict: "passes: 0 team-weeks differ
   from the committed weeks (at most 2 allowed)", switchOn: false }`. A `refused` line: stop; the switch stays off.
   `does not pass`: leave the switch off and hand the weeks to the models track.
2. Only if it passes: `GET /api/jobs?mode=src6-exam-injuries-on` prints `{ ok: true, on: true }`.
   (`mode=src6-exam-injuries-off` turns it off.)
3. `GET /api/jobs?mode=src6-exam-injuries-check` (read only, no request): before the next "nfl injury" turn
   `due: { due: true, weeks: [13, 14, 15] }`, `stored: null`; after it (within an hour) `stored.weeks: [13, 14, 15]`,
   `union: { weeks: [13, 14, 15], fromSite: [], bothDiffer: {} }`, `due: { due: false, why: "no completed exam week is
   missing" }`. The collector note of that turn reads "exam injury report: added weeks 13, 14, 15".
4. After week 16's last game (Monday 12-28 night ET) and the desk's next 6-hourly read: the check shows
   `stored.weeks` with 16 and `union.fromSite: [16]`; `mode=models8-exam-check` then shows
   `injuryReport.examWeeksRead` [13, 14, 15, 16], `fromSiteRead` [16], and 0 units waiting for week 16. Its hash
   changes on that read (units that waited are now built), as expected; it must repeat on the read after.

## Not verified

- No answer from github.com was seen from this machine this round: the file's shape is the columns models8's hand script
  and the NFL desk's loader read (season, game_type, team, week, full_name, report_status); the tests use a hand-made
  file of that shape.
- Whether github.com sends Last-Modified on the release asset's redirect target (stored as null if not).
- The week 18 rule: week 18 counts as complete once the schedule holds an unplayed playoff week (nflverse adds the wild
  card games the night week 18 ends). If the schedule did not, week 18 would wait until the first playoff game is
  final; the hand script stays as the fallback.
- Nothing rendered was seen (no browser from this machine); the Props line was typechecked, not looked at.
- The patches were tested on models8-r4 + src6 only (main is unchanged in those files since models8's base).

## Deliberately skipped as low value (or not allowed)

- Sleeper's injury status as a second Props injury source: the brief's condition (a graded week of sleeper-props-v1)
  cannot be met before 12-29.
- A feed heartbeat (feed:...) for the exam read: it reads once a week and stops after week 18, so a heartbeat would raise
  false "late" alarms; the step's collector note, the check route and the exam reader's `fromSiteRead` are its health.
- NOAA Climate at a Glance, NSIDC, NOAA GML: no listed question reads them (KXGTEMP is ranked for round 7 from the
  series already stored).
- Any new host: none was needed.

## Changelog lines

- data: The props gate's exam weeks now get their injury report from the site's own weekly read of nflverse's file, after the freeze and never rewritten, so weeks 16 to 18 are built on time without anyone downloading a file by hand; the Props page says which weeks were read and when, with the source on hover.
