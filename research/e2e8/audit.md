# e2e8: data end to end, round 8 of 40 (2026-12-25)

Owner decision 2026-12-25 20:47Z, yes: a gap spell ends only after two missed checks, from its deploy on.
Focus (briefs/focus-1225.md): G4 (data and formulas correct end to end). This round moves G4 only: the gap sightings
record's spell count and length now measure the gaps, not the check's cadence.

How it was checked:
- Live read, read only, inside the 21:00Z window through the cron-secret route (deployed build of main, e2e7 on it):
  `/api/bets14?mode=e2e7-spells&since=2026-12-25T13:31:48Z` at 21:02:28Z.
- Code read hop by hop: the collector -> watchGaps -> betGaps -> checkLive -> recordGaps (gap_log upsert, gap_checks)
  -> keepGapSpells (arb_sightings on key and first sighting) -> gapLog (open rows, closed spells) -> the gaps page and
  its browser alert; the related-question check (logRelated -> arb_sightings, arb_checks); audit23's per-rule reading
  (gap-eras.ts ruleOf, gap-eras.server.ts) and e2e7's spells route (spells.ts, spells.server.ts).
- Hand-made rows in an in-memory Postgres (PGLite, every migration applied); before figures from main's own code
  (research/e2e8/failing-first.log). No outside host was asked from this machine; every test ran with
  scripts/no-real-fetch.mjs. Nothing was re-scored; no verdict, pass bar or scored entry changed (e2e7's expected
  answer "15% to 50% fewer" stays missed).

## Live readout (21:02Z, 2026-12-25), before

`e2e7-spells` since 13:31:48Z: 20 gap checks, median 30 minutes apart, 2 gaps over 50 minutes, 2 thin checks, 0 with
Kalshi books read short. The current cross rule (2026-12-25-audit22-gap-record-at-100): **103 spells, 37 seen once**
(0 open, 31 restarted, 6 ended); ends: 5 open, **35 restarted after one missed check, 28 restarted after a skipped
check** (over 50 minutes with no check between), 35 ended; raw median 59.6 minutes; **joined across one miss: 10
spells**, median 195.2 minutes. 63 of 103 spells (61%) are pieces of a longer spell cut by one missed or one late check.

## Pipeline traced, and where it broke

1. **recordGaps** (bets.server.ts). A sighting continued its key's spell when it came within 50 minutes of the last
   one. At a 30-minute cadence a single check that missed a gap (a thin check: 15:09Z found 4 where its neighbours found
   33 and 29) or a single check that ran late (over 50 minutes after the last) restarted every open spell. Fixed: the
   rule is in checks (below).
2. **keepGapSpells** copies gap_log rows seen in the last two minutes to arb_sightings on (key, first sighting): a spell
   that runs on keeps its first sighting, so the same arb_sightings row is extended. Unchanged.
3. **logRelated** (bets-strategy.server.ts): the same 50-minute rule on the related-question check, which also runs at
   most every 30 minutes. Fixed the same way, on the key's latest spell only.
4. **gapLog** counted a spell as closed when the last check did not see it. Now closed once two checks in a row did not.
5. **The gaps page's alert** kept, per key, the first sighting this browser had seen, and replaced that list with the
   gaps open at each look: a gap one check missed dropped out, and its next sighting alerted again (even in the same
   spell). Fixed: a key is remembered for a day after it was last open, so a gap alerts once per spell.
6. **audit23's per-rule reading and e2e7's route** placed every new spell under audit22's at-100 rule. Now the
   two-missed rule is its own row from its first deployed check.

## Fixes with before and after

| # | Gap | Fix | Before (main) | After |
|---|-----|-----|---------------|-------|
| 1 | G4 | recordGaps: a sighting continues the spell unless two or more gap_checks rows were written more than a minute after its last sighting (e2e8/spell-rule.ts closeCut/closedSql; the second-newest check is the cut) | 21:02Z: 35 of 103 current cross spells restarted after one missed check, 28 after a late check; joined they are 10. Test: a gap seen 61 min ago with one check between restarts (checks 1) | One missed check: the spell runs on (checks 4, first sighting kept, one arb_sightings row). Two missed: a new spell. Five hours with no check row: runs on (main restarted it) |
| 2 | G4 | logRelated: the same rule on arb_checks (source related), on the key's latest spell | One missed related check: two spells | One spell (checks 2); two missed checks: a new spell |
| 3 | G4 | gapLog's closed spells: two checks in a row without the gap | Closed as soon as the last check missed it | A gap missed by the last check only is not counted closed; the "how long gaps last" median reads closed spells only |
| 4 | G4 | The rule's start kept once per source in kv (`gap-spell-rule:gaps`, `gap-spell-rule:related`) at its first check, before that check's sightings; audit23's step=rules and e2e7-spells add the rule from it with no transition window (gap-eras.ts GapRule.transitionMs) | New spells read under audit22's at-100 rule | Spells first seen from the start read as `2026-12-25-e2e8-gap-spell-two-missed`; spells open at the start stay with their rule (spans) |
| 5 | G4 | e2e7-spells rows add `bridgedOutage` (spans a stretch over 90 minutes with no check), and the note says so | Not countable | Hand-made: 1 of 4 spells across a 3-hour stretch with no check |
| 6 | G3/G4 | The gaps page: "a gap is counted as closed once two checks in a row miss it", with "(before <start> UTC, one missed check closed it)" until a week after the start; "Checks" is how many looks found it in this spell | "a gap one check misses is counted as closed and starts again"; "how many looks in a row found it" | As left; before the first deployed check the page reads as on main |
| 7 | G3 | Browser alert: freshGaps/parseSeen (e2e8/alert-seen.ts), a key kept 24 hours after it was last open; the old stored shape still reads | A gap missed by one look alerts again at its next sighting | One alert per spell this browser has not seen |

On main, 6 of src/lib/e2e8/e2e8.test.ts's 8 tests fail (with the new modules copied in and recordGaps exported, so
main's 50-minute rule runs): research/e2e8/failing-first.log. The 2 that pass test the new pure helpers only.

## What a skipped or thin check counts as (as registered)

- A check is a row of the source's own check table written more than a minute after the spell's last sighting.
- A check that does not run, or runs and writes no row (the live re-check failed or read nothing, the five-minute
  guard, a run cut off between the sightings and the check row), is not a check: not a miss, however long the wait.
  So an outage is bridged; the spells route counts such spells (`bridgedOutage`).
- A thin check, or one whose Kalshi books were read short, is a check: one miss for every key it did not write. One
  alone no longer ends a spell; two in a row do.

## Weaknesses not fixed, and why

- **A gap truly closed for one check and reopened** is one spell now (overstates its length by up to one interval,
  about 30 minutes). Registered and disclosed; it is what the owner chose.
- **Outages are bridged**: with no check rows for hours, a spell spans them. Counted, not acted on (owner: "only after
  two missed checks").
- **The gaps page's week of closed spells mixes the two rules** until a week after the start; the page says so.
- **Item 3, the Futures tab's roll joins from e2e6's kept log** (e2e6 merged): the tab's rows feed two registered
  forward records (2026-12-07-explosive-direction-commodity-forward, 2026-12-14-m6-commodity-direction-roll-clean-forward,
  through loadFuturesExtra), so both input amendments must be registered first. Deferred to the next round to finish
  this one verified: rank 1 below.
- **e2e6's write-counts for 12-28**: not readable before 2026-12-29.

## Registration (e2e8-a, alone, before the code)

- `2026-12-25-e2e8-gap-spell-two-missed` (amendment of 2026-12-06-h10-gap-sightings, as amended by audit23 and e2e7;
  descriptive; forward only). Expected first (aggregates only, disclosed): over the first 24 hours, (a) e2e7's route
  shows the rule as its own cross row with 0 restarted-missed and 0 restarted-skipped (exact), joined = raw; (b) 15 to
  60 cross spells, under a third seen once; (c) median 60 minutes or more, 'lasting' once it has 30 spells; (d) under 5%
  bridge an outage of over 90 minutes; (e) the related source under 5 spells a day either way. Low confidence on (b), (c).

## Read-only checks for the integrator (inside the window, cron secret, after this branch is deployed)

- kv `gap-spell-rule:gaps` appears at the first regular check after the deploy (visible through
  `/api/collect?only=audit23&step=rules`: `rules` ends with an entry id "2026-12-25-e2e8-gap-spell-two-missed", source "gaps", kinds "all", transitionMs 0, at = the first check after the deploy).
- `GET /api/collect?only=audit23&step=rules`: `table.byRule` gains rows `rule: "2026-12-25-e2e8-gap-spell-two-missed"`
  for source gaps (cross, and ladder/field when they log), and `table.current` names it for source gaps. The older rows
  unchanged in count except spells still growing.
- `GET /api/bets14?mode=e2e7-spells&since=<that start>`: one cross row for the new rule with `ends["restarted-missed"]`
  0 and `ends["restarted-skipped"]` 0, `joined.spells` equal to `spells`, `bridgedOutage` 0 or near it; the note's
  head reads "... gaps over 50 min (each ended every open spell before the two-missed rule) ...". After 24 hours compare
  with the expected answer (b) to (d).
- Collector note unchanged ("gaps: N open, Kalshi books R of W, L of M listed pairs read live (G gapped in the store)").

## Tests

- src/lib/e2e8/e2e8.test.ts (8) via scripts/e2e8-suite.test.mjs; e2e7.test.ts's two source checks updated to the new
  rule (SPELL_MINUTES gone from bets.server.ts; the page's close words).
- Related tests (node scripts/related-tests.mjs: 501 files, after the rebase onto refs/remotes/origin/main 89eb30fb),
  in batches of 20 under nice: normal 3,521 pass / 0 fail; clock-ahead 3,520 / 1 (src/lib/ux1.test.ts "ten years of
  daily closes replay in well under a second", 4,036 ms under load; not touched by this round; 18/0 alone ahead). A
  first pair of runs before the rebase was cut by the Mac sleeping overnight (timing failures from the sleep) and was
  re-run in full. After a second rebase onto 571978a6 (models6-b, no shared file): the e2e8, e2e7,
  bets-strategy, audit23 and test-ledger tests and both suites 47/0 normal and 47/0 clock-ahead.
- narrow-tsc: exit 0 (13 files). Secret scan: 0 findings. The personal-information grep: 0 hits.
- No migration, dependency, workflow, schedule, package.json or changelog.ts edit; no file of another running builder.

## Changelog lines

- data: A price gap now counts as closed only after two checks in a row miss it, so one thin or late check no longer splits a lasting gap into pieces: the 103 newest cross-exchange gap spells were 10 gaps once a single missed or late check was bridged.
- data: The gap record's reading by rule shows the new rule as its own row from its first check, so its spells are never mixed with the old rule's.
- fix: The gaps page's browser alert no longer fires twice for a gap that one check missed and the next found again.
