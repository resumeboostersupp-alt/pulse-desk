# src5: free sources, round 5 of 10 — audit (2026-12-25)

Brief: `briefs/src5-brief.md` (outside the repository). Candidates, terms and the round-6 list: `candidates.md`.

## Plain words first

- **What the props gate's 36 "scalar" units are can now be read (G2, G4).** sig12 found 36 practice-week (LEARN) units,
  18 of them priced, stored with Kalshi's result word "scalar". The scoring script scores only yes and no, so they
  count as unsettled, and the freezer kept the word only, so nobody could say whether they are the players who did not
  play (which the gate's entry keeps and must report). A one-off read route asks Kalshi's own settlement fields for
  them (at most 4 requests: live `GET /markets?tickers=` first, the archive for the rest) and keeps them in kv
  `src5-gate-settlements`; a freezer patch copies the same fields from the market list it already reads into every
  later unit that settles neither yes nor no (no new request). Registered first (src5-a, an amendment of
  2026-12-02-props-model-gate that scores nothing). The Props page's "other N" now says how many of them Kalshi settled
  at a part value, with the source and the read's age on hover.
- **The gate can read a whole event's prices in one request, but only after a check (G2).** Kalshi's event
  candlesticks return every market's candles of one event in one answer. The reader takes each rung's quote by the
  gate's own rule inside that rung's own window, so the answer can only equal the per-rung read's; a rung the answer
  lacks (or a range Kalshi cut short) is read per rung as before; archived events are untouched. It is OFF, and the
  registered check (src5-a) says when it may go on: a dry route compares at least 100 rungs the gate already froze over
  2 events with 0 differences. It only matters once b is frozen (sig12's owner question is still open).
- **Nothing else built.** Kalshi `/events/{event}` is not needed (src3's probe found 0 stuck markets); src3's empty
  old-results sample is explained by e2e7 (running, owns those files): the oldest stored result is from 2026-12-01, so
  the 30-to-200-day window is empty until 2026-12-31. No listed question reads a third global temperature, sea ice or
  CO2, so no new host was read this round.

## Upgrades (before / after), and which gap each moves

| # | Kind | Gap | What | Before | After |
|---|---|---|---|---|---|
| 1 | data | G2, G4 | props gate: Kalshi's settlement fields for units that settled neither yes nor no | 36 LEARN units with the word "scalar" only, counted as unsettled; what they are unknown | `mode=src5-gate-settle` reads `settlement_value_dollars`, `settlement_ts`, `expiration_value`, `result` and the route that answered, kept with an as-of time and units ("dollars per YES contract at settlement (0 to 1)"); the counts the registered expected answer is read against (part value, the gap to the frozen crowd price) |
| 2 | data | G2 | freezer patch: the same fields on every later unit | the result word only | outcome `{ result, settlementValue, settlementTs, expirationValue, settlementUnits, settlementSource }` when the result is neither yes nor no; yes and no units unchanged; no new request |
| 3 | fix | G4 | Props page, the gate's "other N" | a bare count | "(Kalshi settled X of the N it was asked about at a part value between 0 and 1, not yes or no; as of ...)", hover: the source route and that it is not scored yet |
| 4 | data | G2 | event candlesticks behind a switch | one candle request per rung read (a handful per player) | one request per live event when kv `src5-event-candles` is on; same rule and window per rung; fall back per rung; dry same-quote check registered first |

## Budgets

| Source | Provider limit | Site cap | Use |
|---|---|---|---|
| Kalshi `/markets?tickers=`, `/historical/markets?tickers=` (api.elections.kalshi.com) | "The default cost is 10 tokens per request" (docs, as src4); every Kalshi read goes through the exchange pacer's queue | `SETTLE_MAX_REQUESTS` = 4 a run, 20 tickers a request, caller "props gate" | once (the integrator's dry and write runs: at most 8 requests in all); the freezer's copy: 0 |
| Kalshi `/series/{s}/events/{e}/candlesticks` | as above; "One response covers at most 5,000 candlestick periods" | probe: at most 3 requests; switched on: 1 per live event, counted inside the gate's unchanged 100-read cap | 0 until the probe passes and the switch goes on |

The lane map is unchanged (the host is declared on the exchange steps). No migration. No schedule change. No new results
file. No connections row: the same host already has its one paced row (`connections.test`: one paced row per host), and
no new host was added.

## Files

New: `src/lib/src5/{gate-settle,event-candles,src5.server,src5.test}.ts`, `scripts/src5-suite.test.mjs`,
`research/src5/{candidates,audit}.md`.
Changed: `src/lib/props-book.functions.ts` (the kept settlement line, read from the store; a failed read leaves the page
as it was), `src/components/props-book.tsx` (the "other N" words, source and age on hover).
src5-a: `research/register.json` and `src/lib/test-ledger.ts` (the two registrations alone).

**Separate patches** (files other rounds change):
- `patches/src5-jobs.patch` (`src/routes/api/jobs.ts`, changed by models6 and src4's patch): the routes below, inserted
  above the src1 block (a place no other open round changes).
- `patches/src5-propsgate.patch` (`src/lib/props-gate.server.ts`, src4's file this round; apply after src4-b and
  src5-b): the settlement copy and the switch-guarded event read, plus `src/lib/src5/freezer.test.ts` and its line in
  `scripts/src5-suite.test.mjs`. Without it the routes still work; the switch then changes nothing.

## Tests

`src/lib/src5/src5.test.ts` (9 tests, through `scripts/src5-suite.test.mjs`): settlement dollar strings and blanks
(never 0); settle kinds (a scalar at 0 or 1 kept apart, never folded into yes or no); batches (36 tickers in 2
requests, the live path has tickers as its only filter, so every match comes in one answer); the summary's counts and
gap to the crowd price; the page line from the kept row; the event path, range and answer parsing (mismatched arrays
trusted not at all); each rung's quote equal to the per-rung read's by the gate's own rule inside its own window (a
candle before the window ignored, a cut-short range and an absent ticker fall back); the registered comparison and pass
rule; the wiring (Kalshi only through the site's queue as "props gate", no fetch of its own, no estimates write, dry
and refused runs keep nothing, the probe compares live rungs only, the page's source and age). With the freezer patch:
`src/lib/src5/freezer.test.ts` (2 tests; they fail without the patch).

## Dry probe and switch-on routes (integrator, after deploy + src5-jobs.patch, inside the window, with the cron secret)

1. `GET /api/jobs?mode=src5-gate-settle&dry=1` should print `{ ok: true, wrote: false, dry: true, requests: 2 to 4,
   lines: [...], summary, rows: [36] }`. `lines`: `kalshi-live:tickers` (rows: the units Kalshi still lists live,
   expected the weeks 11 and 12 ones) and `kalshi-archive:tickers` (the rest; weeks 9 and 10 settled before the
   archive cutoff of 2026-11-11). `summary`: `units` 36, `answered` 34 to 36, `kinds` mostly `"part value"`,
   `values` (settlement values by cent), `withinTenthOfCrowd` against `pricedPartValue`, `expirationValues` (expected
   blank or no yardage). Any line `refused <status>: stop`: nothing is kept; do not run write=1.
2. Only if nothing was refused: `GET /api/jobs?mode=src5-gate-settle&write=1`: the same with `wrote: true`. The Props
   page's gate line then reads "(Kalshi settled X of the 36 it was asked about at a part value ...)".
3. `GET /api/jobs?mode=src5-event-candles-probe&dry=1` should print `{ ok: true, lines: [3 lines, outcome "ok"],
   events: [3 newest week-12 events], compared: { compared >= 100, same = compared, differCount 0, eventOnly 0,
   storedOnly 0, notInAnswer small, events 3 }, verdict: "passes" }`. `notInAnswer` counts rungs the answer did not
   hold (not a difference).
4. Only if the verdict is "passes" and src5-propsgate.patch is deployed: `GET /api/jobs?mode=src5-event-candles-on`
   prints `{ ok: true, on: true }`; the gate's note then reads "props-gate N units frozen, M candles read, K event candle
   reads ..." on a turn that froze an event (exam weeks still closed until b is frozen, so likely none soon).
   `mode=src5-event-candles-off` turns it off.

## Not verified

- No Kalshi answer was seen from this machine: the settlement fields and the event candle shape are the docs' schema.
  Whether the 36 are non-playing players is the registered expected answer, read by route 1.
- Each rung's T-6h in the event probe uses its unit's stored close (the stored ladder keeps no close per rung). If a
  player's rungs closed at different times the probe counts a difference (a false fail, never a false pass); the freezer
  patch uses each rung's own close from the market list.
- Whether the archive's `tickers` filter answers in one page (the live route's docs say so for the live route; the
  archive path asks `limit=200` with 20 tickers).
- Nothing rendered was seen (no browser from this machine).
- The freezer patch was typechecked and tested on src4's branch head (f85392a3) only.

## Deliberately skipped as low value (or not allowed)

- Kalshi's batch market candlesticks: the event route already reads a whole event in one request with the same schema.
- Kalshi `/events/{event}`: src3's probe found 0 stuck markets.
- Scoring the part-value units: that changes the gate's score, so it needs its own amendment after the description.
- Freezing b (the brief says no: owner question open).
- Any new host: no listed question or model reads one that is not wired yet.

## Changelog lines

- data: The props gate now keeps Kalshi's own settlement value for the practice-week quotes that settled neither yes nor no, so the owner can see what those 36 are (expected: players who did not play) before anyone decides how to score them; the Props page says how many settled at a part value, with the source and age on hover.
- data: The props gate can read a whole game's prices from Kalshi in one request instead of one per rung, and stays switched off until a check shows every price it already froze comes out the same.
