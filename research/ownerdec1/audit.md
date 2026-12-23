# ownerdec1: two owner decisions (owner 2026-12-23: "Yes on 1 and 2")

Base: origin/main at 42461f45 (models8 changelog). Nothing was written to the store, no lane was switched on, no
request rate was raised, and no scored entry, verdict or pass bar was touched. One read of `/api/health?detail=1` at
06:06Z (inside the window) gave the Yahoo caller counts quoted below.

## 1. Weather: "Our pick" is the exchange price

What the owner can now trust: the Weather page's "Our pick" is no longer a forecast that has been less accurate than
the price live (Brier 0.125 against 0.101, t 4.2, models8); it is the crowd's likeliest range at the exchange price,
and the site's own forecast is still shown beside it, labelled as our forecast.

- Amendment first, in its own commit (c193bf14): `2026-12-23-ownerdec1-weather-pick-price-amendment` amends
  `2026-12-02-our-pick-rule` (its unit includes the shown pick, and its barNote asks for changes as amendments), with a
  ledger row (descriptive record). It says from which date the shown pick changed and how the record stays honest.
- `src/lib/stack.ts`: `SAY.Weather` b 1 -> 0 (dated note; `since` 2026-12-23). The crowd ledger row (ledger.server.ts,
  unchanged) writes `b: sayFor(group).b`, so Weather rows written after deploy carry b = 0 and earlier rows keep b = 1.
  `pick-record.ts` already scores a b = 0 row's shown pick as the crowd's (`deferred`, `shownRight`), and the score
  line says how many rows that was. The own forecast is still written as `ours` on every row, so every test and forward
  record reading it (weather-corrected-pick-hit, weather-forward-nbm, models8 challengers and scorecard, ...) is unchanged.
- New pure helpers in stack.ts: `PRICE_PICK` (the line), `ownCallWord` and `weatherShownPick`.
- Card (desk.tsx, Weather > Ladders, each open day): Crowd pick as before; Our pick = the crowd's range, sub-line
  "the exchange price's, 42%; our forecast: 42° to 43°, 37%" (or "we have no forecast for this day"), never outlined as
  differing; and one plain line under it: "Our pick for weather follows the exchange price: our own forecast has been
  less accurate live (Brier 0.125 vs 0.101), owner decision 2026-12-23". A decided day keeps its old crowd wording and no
  line. The day header ("ours 41.2°F ...") and the table's "Ours" column still show the forecast.
- The "How our pick has done" fold no longer says "Our pick below is still our own forecast"; it says since
  2026-12-23 the pick follows the exchange price and the figures are our forecast's. The Weather score panel says
  "crowd pick against our forecast" and "Our forecast right" (Props, Economy, Politics, NFL keep "our pick").
- Other groups unchanged (b = 1), pinned by stack.test.ts.

Shared file touched: `src/components/desk.tsx` (tabs33 changes it). Four small hunks at lines ~153 (one import),
~5958, ~6045 and ~6359-6367, none in or next to tabs33's hunks (its nearest is the `PickScore group="Weather"` call
at ~6117, left alone).

## 2. Lanes on, safely: one reader per shared host across the lanes

What the owner can now trust: when the integrator switches the lanes on, no shared host (Yahoo first) is asked from
two lanes at once, so the five-times-longer window does not break the one-reader-per-host rule.

Design (`src/lib/jobs/host-lease.server.ts`, migration `0352_ownerdec1_host_lease.sql`):
- Every outside request of an instance already passes the request meter (`net-meter.ts meteredFetch`). It now asks an
  optional gate first (`setHostGate`; no gate or a host it does not lease: exactly as before).
- The gate acts only inside `withHostLeases()` (AsyncLocalStorage), and only for hosts in `SHARED_HOSTS` (46 hosts,
  Yahoo first). A lane run wraps its steps in it; with the lanes on, so do the shadow week's grading-only collector run
  in /api/tick and the tail. Lanes off: nothing is wrapped and nothing changes.
- A turn: (1) the run's own queue per host, one request at a time; (2) the `host_lease` row, taken in ONE statement only
  when it is released or ran out, the host's published gap has passed (`HOST_MIN_GAP_MS`, Coinbase 250 ms: the existing
  pacing, now across lanes), and no other holder has waited longer (`host_lease_wait`, first come first served; a waiter
  unseen for 5 s is skipped); (3) the lease lasts 30 s and the request is aborted 3 s before that, timed from before the
  statement that took it, so a lease can never run out under a request in flight (`takeovers` counts it if it ever did);
  (4) released when the answer's headers arrive or the request fails.
- No turn by the run's deadline, the request's own abort or 45 s: the request is not sent and fails as a TimeoutError
  (polite-fetch never retries a timeout). A lease read that errors is retried at the next poll. So no shared-host request
  leaves a lane without the lease (fail closed).
- A lane does not claim its window when the two tables are missing (`leaseTablesReady`).
- Each lane's collector_runs note and job_runs summary end with "host lock: N shared-host requests one at a time across
  lanes, waited X s in all (longest Y s)", plus "K not sent: no turn in time" when any.
- Health (`/api/health?detail=1` -> `jobs.hostLocks`): per host the counts since the row began (requests, waited ms,
  longest wait, timeouts, takeovers), and amber when lanes are on and the tables are missing or any takeover happened.

Tests (`src/lib/jobs/host-lease.test.ts`, run by `scripts/ownerdec1-suite.test.mjs`; in-memory Postgres from the real
migration and the real meteredFetch in front of a fake host):
1. Two lanes (6 Yahoo requests each, all fired at once) never have two Yahoo requests in flight (max in flight 1), all 12
   answer, the turns interleave (neither lane sends all six before the other's first), the row counts 12, 0 takeovers,
   and the queue is empty after.
2. A host only one lane reaches (nasdaqtrader) is not queued (3 in flight at once), and Yahoo outside any lane run goes
   out as before (2 at once, no row).
3. Coinbase's 250 ms gap holds across two lanes (4 starts, each >= 240 ms apart).
4. A request still in flight is aborted before its lease (400 ms, margin 100 ms) runs out; the next lane then gets the
   host; never two in flight; 0 takeovers.
5. No turn in time: the request is never sent, fails as TimeoutError, and the timeout is counted on the row and the note.
6. Missing tables: `leaseTablesReady` false, the lane returns before claiming; run-lane, the tail and the tick wrap their
   runs (source checks).
7. Health names missing tables and takeovers while the lanes are on; nothing while they are off.

Measured scale (06:06Z read, last 24 h): Yahoo 118,001 requests; the collector ("tick") 6,547 of them, about 140 a
window. Pages ("api:quotes" 54,006 and page functions) are the bulk and are NOT gated: the lock covers the collector
only, as the rule did before (the single collector was one reader beside the same page traffic).

## For the integrator: switch on and verify

Before: deploy; the migration (0352) must be applied. Every read below is inside a window (:00-:09 or :30-:39), checked
with `date -u` first. `S=$(cat ~/.config/pulse-desk/cron-secret)`; site `https://pulse-desk-kappa-two.vercel.app`.

1. Lock present, lanes still off: `curl -sS -H "Authorization: Bearer $S" "$SITE/api/health?detail=1" | jq '.jobs | {text, mode, hostLocks}'`
   -> `mode.lanes` false, `hostLocks` = `{rows: 0, requests: 0, takeovers: 0, timeouts: 0, hosts: []}` (not null; null
   means 0352 is missing: stop).
2. Optional dry look at the plan: `curl -sS -H "Authorization: Bearer $S" "$SITE/api/jobs?plan=1" | head -c 2000`.
3. Switch, inside a window and before :07/:37 so the Watch's run that half hour uses the lanes:
   `curl -sS -H "Authorization: Bearer $S" "$SITE/api/jobs?mode=lanes-on"` -> `{"ok":true,"mode":{"lanes":true,"grading":"collector",...}}`.
   (grading stays on the single collector for the shadow week; do not send grading-lanes.)
4. After the next Watch run (about :12/:42), in the next window: the same health read ->
   - `jobs.lanes[*].last`: each of the five lanes with a slot of this half hour, `lease` "finished", status not "failed";
   - `jobs.hostLocks.requests` > 0 with `query1.finance.yahoo.com` first, `takeovers` 0, `timeouts` small (each one is a
     request not sent; name them if more than a few per window), and `hosts[].maxWaitMs` well under 45,000;
   - `network.hosts[query1.finance.yahoo.com].callersDay` gains `jobs:lane=grade|stocks|feeds|bets|house`;
   - `jobs.text` with no "Watch:" problem about the lock.
   The Actions log of the Watch prints each lane's first 600 bytes; each lane's notes end with "host lock: N
   shared-host requests one at a time across lanes ...".
5. Skipped steps falling: `jobs.lanes[*].week` -> `withSkips` / `runs` per lane (lane runs whose summary names a step
   skipped for time); compare with the single collector's 190 of 341 runs (55.7%) in the week audit13 read. The daily
   check (`/api/health/daily?stored=1`) counts lane runs too, since each writes a collector_runs row "via lane ...".
   Re-read after a day and after a week.
6. Back off at once if any lane fails twice in a row, `takeovers` > 0, or a host answers 429:
   `curl -sS -H "Authorization: Bearer $S" "$SITE/api/jobs?mode=lanes-off"` (the single collector runs every step again
   at the next nudge).

## Changelog lines

- feature: Weather's "Our pick" now follows the exchange price, because our own forecast has been less accurate live (miss score 0.125 against the price's 0.101); our forecast is still shown beside it, labelled as ours.
- fix: The collector's five lanes can be switched on without breaking the one-reader-per-host rule: a host several lanes use (Yahoo first) is asked by one lane at a time, in turn, at its published pace, so the skipped-for-time steps can run without any host seeing more than one reader.

## Not verified

- No deploy: every after-figure is from tests on in-memory Postgres with a fake host, not the live site. Neon's
  round-trip time per lease (two statements per shared-host request) and the waits under five real lanes are not
  measured; the health block and lane notes measure them from the first lanes-on window.
- Throughput: Yahoo requests from the collector are now strictly one at a time across all lanes (before, polite-fetch let
  two go at once inside the single collector, and some steps fired bursts). At about 140 collector requests a window
  this should fit, but a step that fired many Yahoo requests at once will now take longer; watch `maxWaitMs` and
  lane `withSkips`.
- Page traffic to Yahoo (most of the 118,001 a day) is not gated, as before.
- The Weather card was not looked at in a browser (bet tabs are never opened on a local server; the live site answers
  403 from this Mac). The text is pinned by stack.test.ts.
- desk.tsx was not typechecked locally as a root (it pulls in nearly the whole app; CI typechecks the branch).

## Deliberately skipped (low value this round)

- Gating page requests to Yahoo: not part of the rule as written (the collector is the one reader), and it would put
  the database in front of every page load.
- A per-lane Yahoo budget or a shared quotes job (backend plan phase 3): the lock makes the switch safe now; a shared
  quotes job only pays if the lock's waits prove long.
- Rewording other Weather texts (the page header "Crowd is ahead", the Kalshi tab's weather lead): they already say the
  crowd has been better and stay true.
