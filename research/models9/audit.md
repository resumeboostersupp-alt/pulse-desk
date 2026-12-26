# models9 (prediction models round 9 of 40, 2026-12-26): the global temperature question gets a reading of its own

Brief: `briefs/models9-brief.md` (same rules as models6). Focus G1: add information the price may lack. Branch
`builder/models9-r2` (the 12-14 round of another track used `builder/models9`). Patches: `models9-1226-a.mbox` and
`models9-1226-b.mbox`, because a `models9-a.mbox` from 12-14 is already in patches/. research/models9-audit.md (12-14) is
a different round; this round's notes are in this folder. Not advice; no orders, no sizing.

## The answer

The Kalshi yearly global temperature card (series KXGTEMP, "Will 2026 be the hottest year on record?") said "No
finished global temperature for this year is wired in. The percent is only the crowd." The site already kept NASA
GISTEMP's monthly table and Copernicus ERA5's daily global means (both read 12-25, health block). From this change the
card states, from those two kept copies only, the year so far on NASA's own series, the warmest full year kept, and an
estimate of the months NASA has not published yet. A registered, price-free chance per contract (gtemp-ytd-v1) goes to
the ledger only. It speaks only when the contract's own rule names NASA first. **What the owner can now trust that
they could not before:** the global temperature card shows where the year actually stands against the record, from
the settlement series itself, rather than only the crowd's percent.

Which gap: G1 (information beside the price) and G4 (a figure that was missing although its inputs were kept).

## 1. Live readouts

| When (UTC, `date -u` before each) | Route | What it printed |
|---|---|---|
| 12-26 09:35:42 | `/api/health?detail=1`, sources4 readers only | GISTEMP "read" 2026-12-25T14:38:25Z; Climate Pulse "read" 2026-12-25T12:18:00Z. No value was printed or read. |
| 12-26 10:00:12 | `mode=models5-check` | Weather rows by write day: 12-25 83 rows, nws 52, ens 0, obs 36, trail 42; 12-26 42 rows, nws 0, ens 0, obs 36, trail 42. Silent reasons (21 days): nws "board read after the write" 60; ens "board read after the write" 60, "no nbm figure stored" 24. This is the before reading for models8's write-time fix (deployed about 09:46Z 12-26, Vercel status on 63258935). Props injury: 12-26 369 rows, inj-props-v1 0, inj-props-v2 354, all of them v2-only; 12-25 497 rows, v1 422, v2 27. props-inj-late2: 73 rows for slot 2026-12-25, 20 changed, 0 graded. Season copy: 12-26 from the database, week 16, at most 13.8 h old. |
| 12-26 10:30:05 and 10:30:20 | `mode=models8-exam-check`, twice | Both ok. Frozen at 07:31:08Z, b 0.0677, n 1,792. Injury weeks 13-15 read. Box scores weeks 1-16. Units 0, built 0. The freezer's last turn was 04:08:42Z (before the freeze), learn phase only. Hash af4a5642... both times, so it repeats. **The freezer's first exam turn has not run yet**, so the brief's item 4 read is still to come (see section 6). |

Readouts the brief times later (items 2 to 4) are in section 6.

## 2. What was built (models9-1226-b)

1. `src/lib/models9/gtemp-ytd.ts` (pure; frozen constants GTEMP_V1):
   - `gtempYearFigure`: the year's mean from NASA's published months, plus the missing months from ERA5 days known at
     the write plus the mean GISTEMP-minus-ERA5 offset of the previous 24 complete months;
   - the record (the highest full earlier year kept) and the sd;
   - `firstSource`: which source the rule names first;
   - `contractLine`: a record contract or an above/below strike;
   - `gtempFields`: the ledger fields, or silent with a reason;
   - `gtempLine`: the card's words, labelled an estimate, with no chance and no price.
2. `src/lib/market.functions.ts`, KXGTEMP block: reads the two kept copies (`loadGistemp` / `loadEra5` with storeOnly, so
   there is no outside request) and sets `card.ours` to the line and `card.gtemp.byTicker` to the fields. A failure
   leaves the card as the crowd's. `gtempDryRead()` is the check route's reader. `KalshiMarket` now carries
   `rules_primary` / `rules_secondary`, which the reply already held.
3. `src/lib/models9/gtemp.test.ts` (10 tests) and `scripts/models9-suite.test.mjs` (child env drops NODE_TEST_CONTEXT).
4. Two SEPARATE patches, because both files belong to rounds that are merging:
   - `patches/models9-1226-ledger.patch` (src/lib/ledger.server.ts, applies on main as merged with models8). The
     Climate crowd rows spread `card.gtemp.byTicker[ticker]`, as they already spread `card.rain`. **Without it, no
     gtemp row is written.**
   - `patches/models9-1226-jobs.patch` (src/routes/api/jobs.ts) adds `mode=models9-gtemp`, read only and inside the
     window. Apply it AFTER `src6-jobs.patch`: `git apply --check` was OK on main + src6-jobs.patch, and it does not
     apply without it.

No migration, no schedule, no new host, no request rate raised, no results file. The card's existing three Kalshi reads
go through the paced queue. The dry route adds one GET /series/KXGTEMP through the same queue, only when it is called.

## 3. Registration (models9-1226-a)

`2026-12-26-models9-gtemp-ytd-forward` (family models9-2026-12-26) and its test-ledger row ("running"). It was
committed before any code, stored temperature, price, rule text or outcome was read by this builder.

- Expected answer, written first:
  - the rule names NASA first: about 0.6;
  - our chance on the 2026 record contract: under 0.20;
  - verdict: TOO FEW TO TELL.
- Judged once on 2029-03-31 under whole-register BH (q = 0.05).
- It is a new version. Nothing else is changed or re-scored.

## 4. Upgrades, before and after

| # | Upgrade | Before | After | Evidence |
|---|---|---|---|---|
| 1 | Global temperature card line (G4) | "No finished global temperature for this year is wired in" (main, 1 occurrence) | the year so far, the record and an estimate, from the kept copies | gtemp.test "card no longer says..." fails on main's market.functions.ts and passes on the branch; the line test pins the words |
| 2 | Our own chance on KXGTEMP (G1) | none (the card had no chance of its own) | gtemp-ytd-v1 per contract, ledger only, silent with a reason | 9 unit tests: offset, sd arithmetic, no look-ahead past the write, NOAA-first silent, strikes, clip |
| 3 | Settlement rule readable without this Mac touching Kalshi | the rule was not read anywhere | `mode=models9-gtemp` prints rule text, series sources, first source and v1's reading | jobs patch; reader in gtempDryRead |

## 5. Check routes (integrator, after the deploy, inside a window, cron secret)

1. `GET /api/jobs?mode=models9-gtemp` (needs src6-jobs.patch first, then models9-1226-jobs.patch). It should print:
   - `ok: true`, `eventId` (e.g. KXGTEMP-26), `settlementSources`;
   - per contract: `firstSource`, `line`, `rules` and `v1`;
   - `cardLine`, starting "NASA GISTEMP: January to November 2026 averaged ...";
   - `figure.known` 11 and `figure.offsetN` 24.

   If `firstSource` is "NOAA", v1 stays silent ("the rule names NOAA first; only NASA GISTEMP is kept"). In that case,
   list NOAA Climate at a Glance (www.ncei.noaa.gov, already declared) for src7. Do not add it here.
2. After the next daily crowd write with the ledger patch, the Climate rows for KXGTEMP carry `oursGtemp` (or
   `oursGtemp: null` with `gtempWhy`) and `gtempVersion` "gtemp-ytd-v1".
3. The card on the deployed board's Climate group shows the new line. Read it with get_page_text from the integrator's
   machine only.

## 6. Timed readouts (items 2 to 4)

(Filled in below as each window passes.)

## 7. Owner questions

None this round (0).

## 8. Not verified

- The real KXGTEMP rule text and settlement source. They are read only by the site (the dry route, after the deploy).
  If NASA is not named first, v1 is silent by its own rule.
- That the kept GISTEMP copy holds 2026 through November and that the kept ERA5 copy reaches into December. The
  builder never read the values. The dry route prints them.
- The gtemp ledger fields on a real row: this needs the ledger patch and the next daily write.
- The jobs patch was typechecked by reading only (src6's modules are not on main). The ledger patch passed narrow-tsc
  applied on the branch.

## 9. Skipped as low value

- A strike-baseline rule for non-NASA questions: wait for the rule text.
- A NOAA input: that belongs to the sources track (src7).

## 10. Next round, ranked

1. Read `mode=models9-gtemp`. If NASA is first, confirm `oursGtemp` rows write daily. If NOAA, src7 adds Climate at a
   Glance, and a v2 with its own expected answer follows.
2. Weather challengers after models8's fix: nws/ens counts per write day. If either is still silent, find the reason
   by city.
3. inj-props-v1 went silent on every 12-26 row (0 of 369) while v2 spoke on 354. Read whether this is v1's
   week-flip design (v2's reason for existing) or a defect.
4. The props gate's first exam turn: models8-exam-check twice in one window, hash repeat.
5. Props late news: props-inj-late2 grades from the 12-25 slot.

## Changelog lines

- model: The global temperature card now shows how the year stands on NASA's own series against the record year, from figures the site already keeps, with the months NASA has not published yet estimated from Copernicus daily data and labelled as an estimate.
- model: A price-free chance of our own for the yearly global temperature question is now recorded every day, so it can be judged against the price; it is written only when the question settles on NASA's figures.
