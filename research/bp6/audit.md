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

## 2. Checks after the 12-27 00:08Z write

PENDING

## Milestone

PENDING

## Registrations

PENDING

## Owner questions

PENDING

## Not verified

PENDING

## Ranked next round (bp7)

PENDING

## Changelog lines

- fix: The National Blend of Models' station bulletin reader now reads a station's whole block when the range that found it ended inside it, so the once-a-day read finds all seven Weather stations (bp5's dry read missed Boston and Chicago Midway); nbm-centre-v1 can now be switched on for every station.
