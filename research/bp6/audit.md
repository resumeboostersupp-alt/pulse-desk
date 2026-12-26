# bp6: beat the price, round 6 of 30 (2026-12-26)

Focus G1 (our forecasts trail the price). bp5 built nbm-centre-v1, the Weather chance centred on the National Blend of
Models' own station median, but the integrator's dry read at 12-26 21:03:54Z came back `ok: false` with
`missing: [KBOS, KMDW]`, so the reader stayed off and the challenger has no row. This round finds why, fixes it with a
test that fails on bp5's code, proves the fix on one live read, and reads the checks after the 12-27 00Z write. Not
advice: no orders, no sizing. No price is read into any chance.

## New since bp5 (owner rule 12-26 evening: every round adds something new)

- New data: the integrator's first dry read of bp5's reader (12-26 21:03:54Z, ok:false, missing KBOS and KMDW); bp6's
  own live read of the 12-26 19 UTC bulletin (21:30:15Z), whose request log shows where each probe ended.
- New weakness: the reader cut a block at the end of the range that found its header (no earlier round found it; it also
  explains why sources4's research copy never held KMDW, see Owner questions).
- New rows for the checks: the 12-27 00Z write is the first 00Z write with bp4's btc quote, settlement-day step and
  Climate reasons deployed (bp4-check last read 12-26 20:00Z by bp5, before any 00Z write).
- Nothing else is new for this track: no challenger reached its judge date, so no verdict or milestone can move.

## 1. Why the dry read missed KBOS and KMDW, and the fix (G1: unblocks nbm-centre-v1)

What the owner can now trust: the once-a-day NBM read finds all seven board stations, so nbm-centre-v1 can be switched on
and start its registered record on Boston and Chicago Midway too (without the fix, two of seven stations would never
have spoken, and the switch could not pass the dry read).

### Cause (from the code and the bulletin's layout)

The four suspects in the brief, each checked:

- **Station id spelling**: not it. The live bulletin spells the headers ` KBOS    NBM  NBP GUIDANCE    12/26/2026  1900 UTC`
  and ` KMDW ...` exactly as `NBP_HEADER` expects (bp6's live read found both headers).
- **The order of the file**: not it. The 12-26 19 UTC file (34,680,092 bytes) is in ASCII order of station id; the binary
  search walked to both headers.
- **The seed/offset search and the range cap**: the search was right; the cap was not reached (bp6's seedless read of all
  seven stations used 55 of 80 ranges, 5.3 s).
- **The cause: a block cut at the end of the range that found its header.** When a 6,000-byte probe of the binary search
  (or the 24,000-byte seeded window) contained the station's header, bp5's reader kept `text.slice(header)` up to the end
  of that probe and parsed it. A real NBP block is 3,680 bytes (KBOS, 12-26 19 UTC: header, three date rows, FHR, TXNMN,
  TXNSD, five TXN percentiles, then wind, gust, rain, snow, ice and pressure percentiles). On the live file the probes
  that reached KBOS and KMDW ended **481 bytes** after each header (KBOS: `bytes=13566397-13572397`, header at 13,571,917;
  KMDW: `bytes=19336637-19342637`, header at 19,342,157): the kept text held the header and the date rows but no TXNP5
  row, `parseNbpBlock` returned null and the station was reported missing. The probe positions follow from the file size
  and the search path, so the same cut repeats on similar files; it is not a network fault. KMIA's header sat 2,321 bytes
  before its probe's end (also cut); in bp5's read KMIA was seeded with a 24 KB window, so it was found there.

### Fix (src/lib/bp5/nbm-read.server.ts; reader plumbing only, no figure of the registered rule)

- `wholeBlock(chunk, at, chunkFrom, size)`: the block is taken only when the next station's header follows it in the
  chunk (or the chunk reaches the file's end); otherwise the reader reads `BLOCK_BYTES` (8,000, a little over twice a
  real block) from the header and parses that. The "header seen by an earlier probe" path reads the same 8,000 bytes
  (it read 4,000 before, which a 3,680-byte block only just fits).
- The dry read prints `requests.completed`: the stations whose block needed that second read.
- bp5/params.ts (the frozen rule of nbm-centre-v1) is not touched: centre, spread, cycle age, cap and window are as
  registered.

### Evidence

- Before (bp5's code): integrator dry read 21:03:54Z `ok: false`, `missing: [KBOS, KMDW]`, 5 of 7 parsed. On a fake
  bulletin of real-size blocks bp5's reader missed at least one station on 18 of 25 file layouts (bp6 scratch
  simulation, seedless).
- After (bp6's code): 0 of 25 layouts missed a station. **One live dry read** of this round's reader from this Mac at
  21:30:15Z (inside a window; read-only, stored nothing, no database touched, seedless so all seven went through the
  search): 1 listing (200), 55 ranges (all 206), 5.3 s, file `blend.20261226/19/text/blend_nbptx.t19z`,
  `missing: []`, `completed: [KBOS, KMDW, KMIA]`, every station's p10 <= p50 <= p90 for 12-27 and 12-28 (KBOS high
  12-27: 47/48/50 F; KMDW high 12-27: 44/46/47 F; KMIA high 12-27: 75/79/82 F). No refusal, no challenge.
- Tests: src/lib/bp6/bp6.test.ts (6 tests, via scripts/bp6-suite.test.mjs). The real KBOS block (NOAA open data, US
  government work) is kept as a fixture: it parses whole, and its first 481 bytes, the cut bp5 kept, parse to nothing. With
  bp5's behaviour restored in the reader (cut blocks kept, 4,000-byte reads, no second read) three tests fail: the seeded
  window ending 60 bytes past KBOS's header (missing KBOS), the search over eight layouts (`shift 0: missing KDCA`), and
  the seeded re-read. bp5's 12 tests still pass.

### What the next dry read should print (integrator, inside a window, after this deploys)

`/api/jobs?mode=bp5-nbm-dry&dry=1`: `ok: true`; `host: noaa-nbm-grib2-pds.s3.amazonaws.com`; `stored: "nothing (dry read)"`;
`file: blend.<day>/<cycle>/text/blend_nbptx.t<cycle>z` (13 after 14:30Z; 19 after about 20:30Z; 01 or 07 earlier);
`requests: {listings: 1, ranges: about 25-45, seeded: [KAUS, KLAX, KMIA, KNYC], completed: [0-3 ids, likely KBOS and/or
KMDW]}`; `stations`: 7 entries (KAUS, KBOS, KDCA, KLAX, KMDW, KMIA, KNYC), each with the cycle and high/low
p10 <= p50 <= p90 for today to two days ahead; `missing: []`. A `refused` answer: STOP, do not switch on.
If clean: `/api/jobs?mode=bp5-nbm-on` prints `{ok: true, on: true, key: "bp5-nbm-mode"}`.

## 2. Checks after the 12-27 00Z write (read 00:30:09-00:30:12Z, inside the window, one call each)

New inputs since bp5's 20:00Z reads: the first 00Z write with bp4's code deployed, and the first rows of 12-27.

- **bp4-check.** Settlement day (wx-sday-v1): 12-26 13 local hour 18 rows / 3 stations (the step's first hour, deploy
  mid-hour), 14, 15 and 16 local hours 36 rows / 6 stations each; 126 rows; silent only "a low station" (3: the New York
  low has no settlement-day read). No 12-27 rows yet (written from 13 local). btc15: 12-26 50 rows, 10 asked (rows
  after the deploy), 9 quoted, 9 up questions, 9 within 120 s, 72 settled results carried; 12-27 1 row asked and quoted;
  `btcWhy`: one "request failed: Upstream 429". Climate: 12-27 9 rows, all 9 with `oursWhy` (12-26 and before: 0, written
  before bp4), rain2 on 4.
- **btc15-kx-v2: not registered.** Kalshi refused one list request in eleven (429); none came back without the
  window's market. There is no fix that keeps the rules: the request is already one per write through the site-wide
  Kalshi queue, and a 429 means stop (no retry, no other client). Coverage is 10 of 11 asks (91%), at the top of the
  registered expectation (60% to 90% paired), so the registered test is not starved. audit28-b (now on main) already
  counts these refusals by caller with Kalshi's Retry-After. A v2 would add a test to the register (and to its BH
  family) with no new information. Owner question 1 if the owner reads the brief's condition literally.
- **bp3-check.** props-book-v1: 12-27 311 rows, 300 spoke (80 from a sportsbook line, 220 from a game line), 6 held;
  12-26 29/28. Silent: "no own chance" 11, "no sportsbook line or game line stored" 1. props-count-v1: 12-27 125 rows,
  120 spoke; silent "no own chance" 4, "fewer than 3 games for the team" 1. Book ratio p10/p50/p90 0.84 / 1.14 / 2.00
  (n 84): the p90 sits at 2.00, which looks like the ratio's cap; next round should check how many rows sit on it.
- **bp2-check.** props-role-v1: 12-27 311 rows, 311 stamped, 297 spoke, 247 moved by 0.005 or more, 50 with a share
  out, 5 held, 0 without a report; 12-26 33/33/25. Ratio p10/p50/p90 0.87 / 1.01 / 1.23, look-ahead 0.
- **props-trace (2 days).** 1,232 Props rows (585 first rows) all matched a kickoff, close = kickoff + 48 h on all,
  0 written after kickoff; our chance worked again 360 of 360 the same (872 rows read another season copy, not
  checked); kept board read 00:17:16Z: 312 of 312 rows' chance worked again the same; 338 rows stamped with kickoffAt.
  Nothing wrong.
- **bp5-check** (the row bp5's ranked item 2 asked for). 12-27T00Z write: 42 rows, wx-nws-v1 42, **wx-ens-v1 42 (its
  first whole write; 12-26T00Z had 0 with "board read after the write")**, nbm-centre-v1 0 with "off until the dry read
  and mode=bp5-nbm-on" (expected: the reader is off). Economy 12-27 (first rows with reasons): 31 rows, 11 with an own
  chance; the other 20: "no outside source states a chance for this card's outcomes" 9, "no outside source answered
  for this card" 6, "the source speaks on other outcomes of this card, not this one" 5, label mismatch ("a source
  states a chance, but for no outcome named") 0. So a label-match fix (bp5's next item 4) has nothing to fix: the gap is
  source coverage (KXU3, KXGDP, KXPAYROLLS, KXFEDDECISION, KXAAAGASW: 0 first rows with an own chance).

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (earliest reads 2027-01-12
and 01-20, the main ones 02-15 to 03-15) and none was read early. This round moves no verdict; it unblocks one
challenger (nbm-centre-v1, judged 2027-03-15) that could not have spoken for two of seven stations.

## Registrations

None (no bp6-a). The reader fix changes no figure of nbm-centre-v1's registered rule (bp5/params.ts untouched); it lets
the rule speak where it was registered to. btc15-kx-v2 not registered (section 2).

## Owner questions

1. The brief said to register btc15-kx-v2 if Kalshi refused the btc window list. It refused once in eleven (429).
   bp6 did not register one: no rule-keeping fix exists and coverage is 91%. Register anyway, or leave it?
2. sources4's research reader (`feed:s4-nbm-nbp`, the data path of the running entry 2026-12-08-s4-nbm-percentiles) has
   the same cut-block code. That would explain why its kept copy never held KMDW (bp5 expected KMDW seeded from it; the
   21:03Z dry read saw only KAUS, KLAX, KMIA, KNYC). Fixing it changes a running entry's data path (forward only, no
   re-score). Yes or no?

## Not verified

- The fix has not run on the deployed server. The live proof is bp6's one read from this Mac with this round's reader.
  The deployed route adds the kept seeds, which only means fewer ranges.
- The 13 UTC cycle's layout is assumed to match the 19 UTC one bp6 read. Same product and same row order. Block offsets
  move a little between cycles, which the seeded window and the completion read both cover.
- sources4's missing KMDW is inferred from the same code and the seeds the dry read saw. Its kept rows were not read.
- The props-book ratio's p90 of 2.00 being a cap is inferred from the round number. Not checked in code.
- Nothing is graded. No outcome was read.

## Ranked next round (bp7)

1. Integrator: deploy, run `mode=bp5-nbm-dry&dry=1` in a window (expected print in section 1), then `mode=bp5-nbm-on`.
   After the next 14:30Z warm step, `mode=bp5-check` should show `nbm.stations` 7, and the 12-27T16Z (or next) Weather
   write should show nbm about 42 of 42.
2. Owner question 2: if yes, the same whole-block fix in sources4's NBP reader, forward only, with a test that fails first.
3. Economy source coverage (G1). 15 of the 20 silent 12-27 rows have no source stating a chance (unemployment, GDP,
   payrolls, Fed decision, gas). Rank one public source per series, read once dry, then a registered version.
4. props-book-v1's ratio cap: count the rows at 2.00 and say whether the cap binds. Reading only; a change would be a
   new registered version.
5. wx-ens-v1 now writes whole 00Z writes. Read its 16Z write's silence ("no nbm figure stored" on 12-25/26 16Z) once
   the NBM reader is on, if it depends on that copy.

Deliberately skipped as low value: btc15-kx-v2 (section 2); a label-match fix for Economy (0 label-mismatch rows);
pushing seeded-window headers into the search's probes (saves a few ranges a day, the seeded path already takes one range
a station); a re-run of the 12-26 checks whose inputs had not changed (bp4-check was read only once, after the new write).

## Changelog lines

- fix: The National Blend of Models' station bulletin reader now reads a station's whole block when the range that found it ended inside it, so the once-a-day read finds all seven Weather stations (bp5's dry read missed Boston and Chicago Midway); nbm-centre-v1 can now be switched on for every station.
