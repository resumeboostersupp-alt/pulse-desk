# audit18: data, formulas and edges (audit track round 7 of 20)

Read 2026-12-24 07:30Z-07:32Z through the site's read-only routes, inside the database window (deployed build
1b51fad3 = audit17-a changelog: audit17 is live; weak4 is not yet merged). No model, registered test, pass bar or
verdict was changed, and no register entry was added or amended (nothing here changes what a record writes or how it
is scored). No hold was lifted from this Mac; jobs-mode was not touched (the lanes are off since 05:34Z, `mode.at`
2026-12-24T05:34:04Z); no outside host was asked. Every test ran with scripts/no-real-fetch.mjs loaded.

What the owner can now trust, in one sentence: health names the EIA pause in its own words, a Kalshi wait inside the
crowd step no longer reads as a failure while a real fault names its cause, the crowd grader's stops are filed under
the grader, a degraded lane says which step and why, every lease takeover is kept with both holders, a run's note says
which step held a shared host longest, and the gaps list's live figures charge the fees the exchange really charges,
on one order a leg at the walked size.

Reads (files in the builder's data folder, not committed): `/api/version`, `/api/health?detail=1`,
`/api/collect?only=lanes-check&windows=12` at 07:30Z; `/api/collect?only=audit1&family=gap`, `/api/health/daily?stored=1`
at 07:32Z.

## Item 1 (coordinator, 08:04Z 12-24): takeovers 1 to 7 in the 07:30Z window with no lane stopped

The integrator switched the lanes on at 07:31:47Z (lane guard live 07:12:25Z) and off at 08:04Z: every lane of the
07:30Z window finished (grade ok 3.4 s, stocks 37.4 s, feeds 48.2 s, bets 55.7 s, house 4.5 s), but host_lease's
takeovers went from 1 to 7 (936 requests, 3 timeouts).

What the stored rows say (`/api/collect?only=lanes-check&windows=3&since=2026-12-24T07:12:25Z&takeovers=1`, 08:30Z,
read-only): the six new takeovers are named in three lane notes, and EVERY ONE was taken from the same holder,
`lane bets watch@1798088890750-552658`:
- bets 07:30Z: 4 (api.weather.gov, api.hyperliquid.xyz, www.deribit.com, bitbo.io);
- feeds 07:30Z: 1 (www.okx.com); grade 07:30Z: 1 (api.exchange.coinbase.com).
1798088890750 ms is 2026-12-24T05:08:10.750Z: that holder is the 05:00Z bets lane, the one the host stopped before the
lane guard existed. Its function was killed holding those six leases, so they were never released; with the lanes off
from 05:34Z to 07:31Z nobody asked those hosts under a lease, and the first lane to need each host at 07:38Z found an
unreleased lease that had run out about 2.5 hours before, and counted a takeover. host_lease's per-host rows agree:
each of the six hosts has takeovers 1, last start 07:38:54Z-07:39:04Z; the seventh is the 05:09Z Yahoo one.

So of the four candidates: the counter counted something that is not a takeover (a stale lease of a stopped run, with
no request under it). Not the lease length (no live lease in the window ran out: every taker's "from" is the 05:08Z
holder), not clocks (until is written and compared by the database's own now()), not leaseFor (it shortens a lease
only to the run's time left, and the abort follows it). No two readers were in flight on any host.

The fix (src/lib/jobs/host-lease.server.ts, lane-verdict.ts, lanes-check.server.ts; tests in audit18.test.ts)
1. A lease that ran out over 30 s before (STALE_LEASE_S; a lease's request is aborted 8 s before its end) is STALE:
   taking it is not counted in host_lease.takeovers, is logged with `stale = true`, and the run's note says "1 stale
   lease let go of a stopped run, not a takeover (<host> from <holder>)". A lease that ran out under 30 s before is
   still a takeover. Test: the 2-hour-old okx lease is taken with takeovers 0 and a stale log row.
2. The replay: a note-named takeover whose holder's "@<ms>" stamp is before the window began is replayed as
   `staleTaken`, not as a takeover (lanes hold leases only inside their own window). Test on the three stored 07:30Z
   notes: before "the back-off rule would still fire ... a lease taken over: api.weather.gov from lane bets watch@...";
   after: no window would back off, `staleTaken` 4, 1, 1, and reEnable ok with since=07:12:25Z and takeovers=7. A
   takeover from a holder of the same window still answers no.
3. Hardening found on the way (none is the cause of the 07:30Z count, each could make a false or real one):
   - a holder taking back its OWN run-out lease is not a takeover (only one reader was ever in flight);
   - a release write that fails is retried (250, 750, 1500 ms) and counted; a release that lands after the lease ran
     out is counted ("N releases landed after the lease ran out"); a release that never lands is named;
   - a lease try whose answer was lost (the statement may have landed) lets this holder's lease go before trying again,
     so it cannot run out unreleased under the next lane (test: a lossy statement, no takeover, the row released).
4. The per-takeover log (migration 0353, upgrade 11), with `stale`. The re-enable check answers no on any NON-stale
   takeover logged at or after `since=` (naming host, taker and holder), besides audit17's `takeovers=` baseline
   (the counter now counts only real takeovers, so `takeovers=<the count at deploy>` is the right baseline: 7 now).

What the re-enable check should print after deploy, lanes still off:
`GET /api/collect?only=lanes-check&windows=6&since=<this patch's deploy time>&takeovers=7` -> the 07:30Z windows carry
`staleTaken` (bets 4, feeds 1, grade 1) and no `takeovers`; the 05:00Z bets window is "replayed" (before since);
`reEnable.ok true`, text ending "no new lease takeover (7 on record)" or the replayed note; `leases.log` `[]` until a
lease is taken after migration 0353. After the lanes go on again: any non-stale takeover answers no.

## Carried over

1. **Health says "paused (owner 2026-12-24)" for both EIA hosts** (weak4 W4). Before (07:30Z, build 1b51fad3): the
   network block's text had no pause words; `network.gated` `{}` (this instance's count only); api.eia.gov lastHour 0
   asked, lastDay 51 asked / 51 refused (pre-pause), www.eia.gov 0 and 53 / 38. A paused host sends nothing, so it
   drops out of the tally and nothing named it. After: `network.paused` always lists both hosts with
   `state: "paused (owner 2026-12-24)"`, the reason, and `stoppedHere` (gate stops in the instance); each host row in
   `network.hosts` carries the same `state`; the block's text adds "api.eia.gov and www.eia.gov: paused (owner
   2026-12-24), not asked by any route until the owner lifts the pause (not a refusal, not a failure)". The source
   watch's gated-pause line said "retired by rule. The host refused this site" for the EIA pause too: it now says the
   pause words (upgrade 9). Done (net-tally.server.ts, source-watch.ts).
2. **"grade crowd" in health** (collector-budget.ts stepOfNote): done. "crowd graded N ..." is the step `grade crowd`
   (its budget and scorecard name); the daily ledger writer's "crowd N; ..." stays `crowd`. The daily check's item for
   the grader becomes `step-grade-crowd`; the 12-23 daily copy (07:32Z read, written 19:42Z 12-23) had both under
   `step-crowd` ("failed in 21 runs, stopped short in 11").
3. **Lanes readout since lanes-on** (07:31:47Z per the coordinator; lanes-since.txt absent): one window, 07:30Z, read at
   08:30Z; see "Reads this round" and item 1. Mode not changed. The 05:00Z bets window's `stopped.timeline` is below.
4. **Per-takeover host_lease log**: done, migration 0353 (additive, one table) and the lanes check's `leases.log`.

### The 05:00Z bets window's stopped.timeline (read 07:30Z)

`/api/collect?only=lanes-check&windows=12`: `reEnable.ok false`, "stopped by the host before it finished ...: bets
2026-12-24T05:00:00Z in bets; give since=<when the lane guard went live> to replay windows from before it" (as audit17
said it would without `since=`). The timeline: 16 steps from 0 s to 32.1 s, all short (page answers 25 s at 5.6 s,
warm exchange feeds 1.5 s at 30.7 s), then `bets` (the exchanges' run, BETS_STEP) started at 32.1 s with no end:
"stopped by the host". So the step that ran past 270 s is the exchanges' run itself: it started 05:08:42Z, stored at
05:09:03Z, checked the gaps at 05:09:15Z, sent its last shared-host request at 05:10:20Z, then nothing on any shared
host for about 170 s. Which of its own parts waited (it joins eleven) is not stored anywhere: its note is written only
at its end. The lane guard (audit17, deployed) now leaves it at 275 s and writes the lane's row; the part that hung is
next round's first item (a per-part breadcrumb for runBets). `leases`: 1 takeover, 3 timeouts, all on
query1.finance.yahoo.com, baseline not given.

## The upgrades (13), by part, before and after

| # | Part | Upgrade | Before | After (evidence) |
|---|------|---------|--------|------------------|
| 1 | Data | The crowd step names each unread Kalshi group's own reason, and a wait inside the step reads as the wait it was (board-reads.ts gatherReads keeps `why`; unreadNote; market.functions.ts buildBoardRead's reads throw their own error; ledger.server.ts collectCrowd passes `unreadWhy`) | the pause was judged only at the step's END, so a cool-off that began and ended inside it, a full queue (no turn in 8 s) or a 429 read "Kalshi could not be read for: ..." = failed (11 in 7 days, audit17; daily `step-crowd` red) | all-wait: "partial: Kalshi was cooling off after a refusal, and Kalshi's queue was full; not read this run: Rates, Jobs" = degraded; any fault: "Kalshi could not be read for: Rates (cooling off after a refusal), Jobs (Upstream 500)" = failed, with the cause and no URL; test: 3 waits + 1 answered, a mixed pair, a null read, the end-of-step pause unchanged |
| 2 | Data | A degraded lane names the step and the clause that degraded it (lane-verdict.ts `stoppedShort`, verdictWords "stopped short: <step> (<why>)") | 04:30Z and 05:00Z feeds windows: "26 steps; none skipped; ...", status degraded, the replay's `now` all lists empty: nothing said why | the 04:30Z shape: "none skipped; stopped short: warm feeds (warm feeds partial: 1 of 4 due jobs read), halts (halts: www.nasdaqtrader.com paused ...)"; a reason with "skipped:" is written "skipped" so jobs-health's skippedFrom and the `withSkips` count are not misled; cut-short, held and failed steps keep their lists |
| 3 | Data | Health's network block names the owner's EIA pause (carried 1) | no "paused (owner 2026-12-24)" anywhere in /api/health?detail=1 at 07:30Z | `network.paused` [api.eia.gov, www.eia.gov], per-host `state`, one sentence in the text; empty when OWNER_PAUSE_ON is false |
| 4 | Grading | The crowd grader is the step "grade crowd" in health and the daily check (carried 2) | stepOfNote("crowd graded 0; stopped: ...") = "crowd", the daily ledger writer's name: the grader's stops and the writer's partial reads were one red `step-crowd` item | "grade crowd"; the writer stays "crowd"; the other "<x> graded N" graders keep their names (test) |
| 5 | Grading | Which step holds a shared host: each step's requests, hold time and wait per host are counted under its name (host-lease.server.ts withLeaseStep, `bySteps`, heldLongest), named in the run's host lock note ("held longest: grade picks on query1.finance.yahoo.com 9.0 s (20 requests, waited 4.1 s)"); the grading collector's lease counts, dropped in tick.ts, now ride on the shadow row and health `jobs.shadow.lastLock` | audit17: the grade lane waited 16.7 s for 55 shared-host requests in one window, and no row said which grader held Yahoo; tick.ts threw the grading run's lease stats away | PGlite test: two steps under one run, the longer holder first with its request count; a run with no named step prints the old note word for word (host-lease.test.ts's anchored match still passes); wired in runCollector, the lanes' runOne and tick.ts |
| 6 | Formulas | The cross-pair live walk costs each leg as ONE order of the walked size (gap-math.ts walkPair: Kalshi's round-up once on the whole order; a stretch is taken while what it adds to both orders' fees leaves it paying) | each stretch of the books (a new price on either side) was charged as its own order, rounded up on its own: a walk across five 1c levels of 20 paid five round-ups a leg | test: Kalshi 0.40-0.44 x 20 against Polymarket 0.50 x 100: fees = ceil(0.07 x sum p(1-p)n) + 0.05 x 0.25 x 100, below the five-round-up sum; the same function serves mispriced.ts pairLocked (one venue, same rule); walkPair's four earlier tests unchanged |
| 7 | Formulas | The live check's one-contract cross figure uses the list's published fee rule (bets.server.ts: legFee on both legs, as crossLegs) | the live `net` charged both rates unrounded: a 2c gap at Kalshi 45c / Polymarket 53c (no listed fee) showed +0.3c live where the list and the exchange leave 0 | net 0 = crossLegs' figure on the same prices (test); the walk and the board's 100-contract figure are untouched |
| 8 | Formulas | check.sizes read live (owner question 2, report only) | not read | 07:30Z: 134 stored cross pairs, 45 gapped, 0 mismatches; `sizes`: listPays 6, boardPays 28, disagree 22 (all 22: the one-contract figure eaten, the 100-contract figure paying, e.g. KXPRESNOMR-28-PHEG -0.22c on 1, +0.69c a contract on 100); fields 34 checked, 0 mismatches, 4 shown paying before audit16/17, 0 now |
| 9 | Edges | The source watch names an owner pause as the pause, not a refusal (source-watch.ts gated branch) | the EIA pause's line: "retired by rule. The host refused this site ... and is on the refused list" | "<source>: paused (owner 2026-12-24). No request is made to api.eia.gov by any route until the owner lifts the pause." |
| 10 | Edges | One test across every reader of a gated host (src/lib/audit18/gated-readers.test.ts): connections gateNote, feed-cadence monitorOf, source-watch pause and stored, health-daily pauseItem, the network block, and the Record/Catalysts held words | no test tied the readers; the source watch said "refused" for the owner's pause (upgrade 9 is what this test caught) | EIA: every reader says "paused (owner 2026-12-24)", never refused/retired/failed, no alarm, never red; Nasdaq: every reader names the host and that it is not asked, none says failed; the two that still say "retired by rule" (source-watch pause, health-daily pauseItem) are listed as PENDING_HELD, waiting on owner question 1 |
| 11 | Edges | Every lease takeover is kept with both holders (migration 0353 host_lease_takeover; tryLeaseFrom writes the row; lanes-check `leases.log` with `lateByS`) | host_lease keeps the latest holder and a count: the 05:09Z Yahoo takeover's first holder could not be read from the database | PGlite test: a run-out lease taken over writes one row (taker, taken_from, how late), a released one writes none; before 0353 the lease is taken as before and the log reads [] |
| 13 | Edges | Item 1: a stopped run's stale leases are not takeovers; self-retakes, lost releases and lost lease answers hardened; the re-enable check fails on any logged non-stale takeover since `since=` | 07:30Z window: 6 "takeovers", all of the 05:00Z bets lane's leases, 2.5 h old; reEnable would back off on bets, feeds and grade | stored notes replayed: `staleTaken` 4/1/1, no back-off; PGlite: stale lease taken with takeovers 0, logged stale; own lease retaken, 0; failed release retried; lost answer released |
| 12 | Edges | The daily check's and the source watch's Nasdaq holds read amber "held", prepared as a separate patch (audit18-nasdaq-held.patch), NOT in -a: owner question 1 | three daily pauses green "retired by rule" (07:32Z daily copy: pause-catalysts-refusal, pause-cheap-growth-refusal, pause-analyst-insider-refusal) | with the patch: "held: api.nasdaq.com refused since 12-08 (owner 2026-12-24: keep holding)", amber; the gated-readers test then asserts held for all; tests updated (health-daily, dataaudit8 H1 now on a GDELT hold for "retired by rule", feeds4) |

Part totals: Data 3 (1-3), Grading 2 (4-5), Formulas 3 (6-8, one a readout), Edges 5 (9-13, one prepared for the
owner's yes).

## Reads this round

- Lanes since lanes-on (07:31:47Z to 08:04Z, one window, 07:30Z; read 08:30Z): no lane failed, none skipped, none
  stopped by the host (the lane guard held); stocks held by the standing Nasdaq refusal; bets cut short in bet news;
  host lock requests bets 44, feeds 105, grade 47, stocks and house 0; waits 8.0 s, 2.0 s, 11.6 s; 6 "takeovers", all
  stale leases of the 05:00Z run (item 1); 3 timeouts on record (unchanged, Yahoo). The 05:00Z bets window: stopped in
  the exchanges' run (timeline below).
- dayByPath (Kalshi, 07:30Z, 24 h, audit17 deployed about two hours before, so mostly pre-deploy): 3,516 requests;
  `/events?cursor&status` lists 585, `/markets?tickers` other 452, `/events?series_ticker&status` 403,
  `/markets/*/orderbook` 383, `/markets?event_ticker&status` 268, `/series/*` 267, `/markets/trades` 260; refused 16
  in the day (last 05:37:20Z). Not a day after deploy: the outside record's batched read and the series-fee reuse are
  judged at the next round's read.
- The 12-23 daily copy (19:42Z, 11.8 h old at the read): red `step-crowd` (both writer and grader), red
  `step-props-gate` ("failed: Kalshi is cooling off", which audit17's rule now reads degraded), red
  `pause-weather-forward-refusals` (the clear route exists; the write is the integrator's), red `watch` (5 alarms,
  among them "US Energy Information Administration has refused requests for 5 days", written before the pause).

## Dry-run routes after deploy (read-only, database window, cron secret)

- `GET /api/health?detail=1`: `network.paused` = `[{host:"api.eia.gov",since:"2026-12-24",state:"paused (owner 2026-12-24)",why:"paused (owner 2026-12-24): the EIA API ...",stoppedHere:N},{host:"www.eia.gov",...}]`;
  `network.text` contains "api.eia.gov and www.eia.gov: paused (owner 2026-12-24), not asked by any route"; any EIA row
  in `network.hosts` carries `state`. `jobs.shadow.lastLock` appears after the next grading run with the lanes on
  (the grading collector runs under the lease only then): "host lock: N shared-host requests ..., held longest: <step>
  on <host> X s (n requests, waited Y s)".
- `GET /api/collect?only=lanes-check&windows=6&since=<this deploy time>&takeovers=7`: `reEnable.ok true` with the lanes
  off (the 07:30Z windows carry `staleTaken` bets 4, feeds 1, grade 1 and no `takeovers`), plus `leases.log`: `[]` until
  a lease is taken after migration 0353; each later one `{at, host, taker, takenFrom, leaseUntil, leaseStarted, lateByS,
  stale}`; any `stale: false` row at or after since answers no. Lane summaries written after deploy carry
  "stopped short: <step> (<why>)" for a degraded step; the replay's `now.stoppedShort` names it for older windows too
  (from their step rows).
- `GET /api/health/daily` at its next write: the grader's item is `step-grade-crowd`; the writer's `step-crowd` turns
  amber "stopped short" when its only fault was a wait inside the step (after weak4 the grader's waits are partial
  too).
- The crowd step's note in the run notes: "crowd N; partial: Kalshi was cooling off after a refusal ...; not read this
  run: ..." on a wait; "Kalshi could not be read for: Jobs (Upstream 500)" on a fault.
- `GET /api/collect?only=audit1&family=gap`: `mismatches []` as before (the stored list and board figures are not
  changed); the live walk's `walk.fees` is now one round-up a Kalshi leg.
- Migration 0353 must be applied (staged additive SQL, integrator); nothing fails without it.

## Owner questions

1. (audit17 question 1, still open) The daily check's three Nasdaq pauses read green "retired by rule". Should they
   read amber "held: api.nasdaq.com refused since 12-08 (owner 2026-12-24: keep holding)", as the Record and
   Catalysts tabs do? Amber means the daily check carries three amber items every day until api.nasdaq.com is
   cleared. The change is ready: `~/.config/pulse-desk/patches/audit18-nasdaq-held.patch` (apply after audit18-a).
2. (audit17 question 2) One figure or two on the gaps list: at 07:30Z 22 of 134 cross pairs disagree, all the same
   way: eaten on a one-contract order, paying on a 100-contract one (6 pay on one contract, 28 on 100). Show the
   100-contract figure everywhere (with its size named), or keep both?
3. (audit15, still open) A fresh register-wide false-discovery entry for the edge page's family.

## Not verified

- Nothing here is deployed. The network block, the crowd note's reasons, `stoppedShort`, the takeover log, the step
  holders and both fee changes are tested on made-up rows, stored wordings and PGlite only.
- buildBoardRead's throwing reads are pinned by a grep test, not run (market.functions.ts imports the site's
  aliases); gatherReads and unreadNote are run.
- The per-step lease counts in the grading collector run only while the lanes are on (tick.ts' lease scope); with the
  lanes off, `lastLock` stays absent.
- The cause of the 05:00Z bets lane's 170 s silence inside the exchanges' run is not known: no stored row names the
  part.
- Whether the source watch's EIA connection alarm (12-23 copy) is gone: the connection check writes "not probed" for a
  gated host, which should clear it at its next pass; read the next daily copy.
- That no other path leaves a lease unreleased: the 07:30Z window had none of its own; only the next lanes-on window
  with `leases.log` will show it.

## Ranked next-round list, by part

Edges
1. A per-part breadcrumb for runBets (kv or the step row: which of its eleven parts is running, since when), so a bets
   step the lane guard leaves at 275 s names the part that hung (the 05:00Z window: 170 s with no shared-host request).
2. Apply audit18-nasdaq-held.patch on the owner's yes (question 1); then the gated-readers test has no pending list.
3. The source watch's flapping check for a host that has just become gated: skip it (its last day of trouble checks
   could raise a flapping alarm for up to a day after an owner pause); needs the connection's host in judgeSources.
Data
1. After lanes-on: `jobs.sinceOn` (undeclared hosts, failures, takeovers) and `leases.log`; any undeclared host left is
   a lane-map gap (jobs/lanes.ts).
2. The 12-23 undeclared list (sec figures: Yahoo 92, Kalshi 74; warm feeds: Kalshi 44) read again since lanes-on.
Grading
1. Read `jobs.shadow.lastLock` after lanes-on: the grader that holds Yahoo longest; give it its own pacing or move it.
2. dayByPath a full day after audit17's deploy (`/markets?tickers` other, `/series/*`); cut the next largest named
   Kalshi shape (`/events?series_ticker&status` 403, `/markets/*/orderbook` 383).
Formulas
1. The one-figure decision (owner question 2) on the 07:30Z counts.
2. The gaps list's "locks in" line (bet-gaps.tsx) multiplies the one-contract net by the shares; with the walk known,
   it should read the walk's profit (a display file; outside this round's files).

## Skipped as low value

- A second crowd-wait reader for the props graders: weak4 and audit17 already read their waits as partial.
- Renaming every "<x> graded N" grader to "grade <x>": only "crowd" collided with another step's name.

## Changelog lines

- fix: The health page now names the owner's EIA pause in its own words for both EIA hosts, so a paused source no longer looks like a missing or refused one.
- fix: When the exchange asks the site to wait in the middle of the crowd step, the step now says it will read those groups next run instead of reporting a failure, and a real failure names its cause for each group.
- fix: The settling of past crowd prices is now its own step in the daily check, so its pauses are no longer mixed up with the daily price writer's.
- data: A collector lane that stopped short now names the step and the reason in its summary.
- data: Every time one collector lane takes over another's hold on a shared source, both are now kept on record, and each run says which step held a shared source longest.
- fix: A hold on a shared source left behind by a run the host stopped is no longer counted as one lane overriding another, so the lanes are not switched off for it; a real override still is.
- fix: The gaps list's live figures now charge the exchange's real fees: one rounded fee per order across the whole depth on offer, and the same rounding as the stored list for a single contract.
