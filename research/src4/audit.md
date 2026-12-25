# src4: free sources, round 4 of 10 — audit (2026-12-25)

Brief: `briefs/src4-brief.md` (outside the repository). Candidates, terms and the round-5 list: `candidates.md`.

## Plain words first

- **The props gate stops losing archived games.** The gate (register 2026-12-02-props-model-gate) freezes each
  player's Kalshi price six hours before close. When Kalshi archives a settled event, its live market list comes back
  empty, and the freezer wrote that event "done" with nobody in it, never to be asked again. The gate's EXAM weeks
  (from 2026-12-01) are read only after b is frozen, and Kalshi archives settled markets after about two to three
  months, so most of the exam could have been lost that way and the gate voided for a reason unrelated to the model.
  Now an empty event is never written done: with the switch on it is read from Kalshi's archive (same host, same
  queue, the same T-6h rule; the archive spells the candle fields `close` where the live route says `close_dollars`,
  so a reader of its own). Registered first as an amendment (src4-a). OFF until the integrator's dry probe.
- **A Sleeper snapshot before kickoff on every Props line** (sleeper-props-v1, src4-a then src4-b). Props trails the
  price on late news. Fantasy managers drop a player within hours of injury or role news, and Sleeper's 24-hour drop
  list is that crowd (src1 reads it every 2 hours). Each game's lines are written once, 1 to 4 hours before kickoff,
  with the list the player is on; graded from the exchange's settlement; the registered test asks whether drop-listed
  lines settle below the price (expected answer, written first: no, the price already has it). From the store only:
  no new request. No chance of its own and nothing on a page.
- **GFS MOS is dead on api.weather.gov** and retired: the probe found 338 product types and none is MOS or blend text,
  and the API's own description has no other guidance route. Per the brief no other host is tried. The job asks
  nothing even if switched on; its kept marker says why; the round-2 forward record in the same job still runs.
- **Found, for round 5 (not a source):** nothing in the code writes kv `props-gate-frozen`, so the gate's exam weeks
  are never read at all. LEARN is complete (1,912 units, weeks 9 to 12, last frozen 2026-12-20).

## Upgrades (before / after), and which gap each moves

| # | Kind | Gap | What | Before | After |
|---|---|---|---|---|---|
| 1 | fix | G2, G4 | props gate, archived events | an event Kalshi had archived was written "done" with 0 players, its units lost for good | never written done; read from the archive by the same rule once switched on (at most 6 events a run, the 100-candle cap unchanged); an event already written done with 0 players is asked there once |
| 2 | data | G2 | Kalshi archive candles | the live candle route only (archived markets "will not appear") | `/historical/markets?event_ticker` and `/historical/markets/{t}/candlesticks`, read through the site's Kalshi queue, each archived unit marked `source: "kalshi archive (/historical)"` |
| 3 | fix | G4 | props gate page count | "events done" counted every bookkeeping row | counts done events only (the new "empty" and "archive" markers are not events done) |
| 4 | model | G1 | sleeper-props-v1 forward record | no record of whether late fantasy drops hold news the price lacks | one row per Props line per game day, 1 to 4 hours before kickoff, graded store-only; a dry read prints the three cells |
| 5 | fix | G4 | GFS MOS on api.weather.gov | reader waiting for a switch-on that could never be right (the host lists no MOS type) | retired: no request, the feed marker says why, the connections row says retired |

## Budgets

| Source | Provider limit | Site cap | Use |
|---|---|---|---|
| Kalshi archive (api.elections.kalshi.com) | "The default cost is 10 tokens per request" (docs); Basic tier as every Kalshi read | the exchange pacer's queue (bets-guard hostTurn), caller "props gate" | the gate's own turn (every 6 hours): at most 6 archive event lists and, inside the unchanged 100-candle cap, the archived candles; 0 until switched on |
| Sleeper (api.sleeper.app) | as src1 | as src1 (`sleeper` quota) | no new request: the record reads src1's kept lists and players file |
| api.weather.gov MOS | none published | `nwsmos` quota now unused | 0 (retired) |

## Files

New: `src/lib/src4/{params,gate-archive,gate-archive.server,sleeper-props,sleeper-props.server,src4.test}.ts`,
`scripts/src4-suite.test.mjs`, `research/src4/{candidates,audit}.md`.
Changed: `src/lib/props-gate.server.ts` (the archive branch, the "events done" count), `src/lib/src1.server.ts` (the
record's call at the end of the warm job), `src/lib/src2.server.ts` + `src/lib/src2/catalog.ts` +
`src/lib/src2/src2.test.ts` (MOS retired), `src/lib/connections.ts` (archive row, MOS row retired).
src4-a: `research/register.json` and `src/lib/test-ledger.ts` (the two registrations alone).

**Separate patch** (`src/routes/api/jobs.ts` is changed on builder/models5-r3): `patches/src4-jobs.patch` adds
`mode=src4-gate-probe&dry=1`, `mode=src4-gate-on|src4-gate-off` and `mode=src4-check&dry=1`. Checked to apply on main
and on main plus models5-r3's own jobs.ts change (sig11 and src3 do not change jobs.ts against main). Without it the
gate's archive reads stay off (no switch-on route), and the record still writes and grades.

The lane map is unchanged: both hosts are already declared (Kalshi on the exchange steps, Sleeper on the feeds lane).
No migration. No schedule change. No new results file.

## Tests

`src/lib/src4/src4.test.ts` (11 tests, through `scripts/src4-suite.test.mjs`): the archive candle shape (from the
docs' schema) reads to the same quote as the live shape and blanks are none; the live reader finds nothing on archive
candles (why it needs its own); the two archive paths; the empty-event decision (switch, cap, once); the freezer's
wiring (no "done" on an empty answer, archive candles for archived markets, the source mark, the switch, the page
count, the one Kalshi queue); names (D.J./DJ, suffixes, a shared name needs the team); the plan's window, freshness
rules, both lists, skip counts and that the write never reads a price; the write and grade against a fake store; the
test's read (price = last crowd row at or before the write; voids and unpriced rows counted); the seeded interval and
the verdict rule; the wiring into src1's job; the connections rows. `src/lib/src2/src2.test.ts` +1 (MOS retired: no
request even when switched on; the old reader path still tested with the job passed in).

All related tests (`node scripts/related-tests.mjs`, 443 files) normally and under the clock-ahead import, in batches
of 25: see the hand-back report for the counts. `node scripts/narrow-tsc.mjs`: exit 0.

## Dry probe and switch-on routes (integrator, after deploy + src4-jobs.patch, inside the window, with the cron secret)

1. `GET /api/jobs?mode=src4-gate-probe&dry=1` should print `{ ok: true, lines: [3 lines] }`:
   `kalshi-archive:cutoff` (sample: the cutoff object, e.g. `market_settled_ts`), `kalshi-archive:event-markets`
   (sample: the event asked, why it was chosen, its first three archived markets with ticker, sub-title, result,
   close time), `kalshi-archive:candles` (sample: ticker, T-6h, `archiveQuote {bid, ask}`, and when that ticker was
   frozen live before, `liveQuoteFrozen` and `same: true`). If the oldest LEARN event is not archived yet, line 2 says
   "answered, but empty" and `ok` is false: that is not a refusal; the gate can be switched on anyway (it asks the
   archive only for events the live list answers empty). Any `refused <status>: stop`: do NOT switch on.
2. Only if no line is refused: `GET /api/jobs?mode=src4-gate-on` prints `{ ok: true, on: true }`. The gate's note in
   the collector then reads "props-gate N units frozen, M candles read, K archived events asked of the archive (U
   units)" on a turn that found one (exam weeks still closed until b is frozen).
3. Any time: `GET /api/jobs?mode=src4-check&dry=1` prints the gate's events by slot (`done`, `empty`, `archive`, each
   with how many have 0 players), units by phase and source (`live` / archive), whether b is frozen and the switch,
   and the Sleeper record's counts, cells (`drop`, `add`, `rest`: n, games, days, mean y - price, mean y - ours,
   interval), what was left out, and `verdict: "running"`.

The sleeper-props-v1 record writes from the first deploy on (no request, no switch; only after src4-a is on main):
src1's warm line ends with "sleeper props: wrote n of m (k on a list)" or why not (e.g. "no game 1 to 4 hours before
kickoff"). The next NFL slate: Saturday 2026-12-26 and Sunday 2026-12-27.

## Not verified

- No archive answer was seen from this machine: the archive candle shape is the docs' schema (yes_bid/yes_ask OHLC as
  dollar strings), and the expected "same quote as the live route" is checked by the dry probe, not here.
- Whether Kalshi's archive is whole-event (an event either fully live or fully archived): the docs say the positions
  handoff is "whole-event"; for markets it is assumed. A half-archived event would read live and miss its archived
  rungs (as before this round).
- How many events the gate already wrote "done" with 0 players: the check route counts them (it was not run here;
  the export read at 15:30Z holds units only).
- The Props board's team spelling against Sleeper's (both look like "BAL"); a mismatch only matters for a shared name.
- Nothing rendered was seen (no browser from this machine; no page changed).

## Deliberately skipped as low value (or not allowed)

- MOS from any other host (IEM is refused; NOMADS answered src1 empty; the brief forbids switching host).
- Kalshi archive candlesticks for any record other than the gate: every other forward record pairs with the crowd
  rows the site stored at the time, so none needs the price after archiving.
- Kalshi `/events/{event}`: conditional on src3's probe, not run yet.
- A Sleeper-informed Props chance: not before the descriptive record says the lists hold anything the price lacks.

## Changelog lines

- fix: The props gate no longer throws away games Kalshi has archived: once switched on it reads their prices six hours before close from Kalshi's archive by the same rule, so the gate's exam weeks can still be counted when they are read.
- model: A new forward record lays Sleeper's 24-hour add and drop lists on every Props line 1 to 4 hours before kickoff and grades it from the exchange's settlement, to show whether late fantasy drops hold news the price had not taken in before any model may use them.
- fix: The National Weather Service model-guidance reader is retired, because the weather service's API carries no such product; the station temperature questions keep the blend and the forecast they already show.
