# models9 (prediction models round 9 of 40, 2026-12-26): the global temperature question gets a reading of its own

Brief: `briefs/models9-brief.md` (same rules as models6). Focus G1: add information the price may lack. Branch
`builder/models9-r4` (12-27; r3 rebased onto main bcd0aaf1 after src7 and algo3, with the ledger change folded in;
r3 was a new builder finishing the round: the 12-26 work of `builder/models9-r2` rebased onto
main 1dfaa064, plus the timed reads and one new check route). Patches: `models9-r4-a.mbox` (the registration, unchanged
from 12-26) and `models9-r4-b.mbox` (the ledger change is in it; section 2a). The 12-14 round of another
track used `builder/models9` and `models9-a.mbox`. research/models9-audit.md (12-14) is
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

2a. r3 (12-27): `mode=models9-gtemp` is now in this branch's jobs.ts (src6-jobs.patch is not on main, so the 12-26 jobs
   patch is replaced by a hand-placed copy; keep both sides if it meets src6's or algo3's/src7's/e2e12's modes). New
   `src/lib/models9/check.server.ts` + `mode=models9-check`: read only, store only, counts and stored reasons only. It
   prints `weatherByCity` (each write day and city from 12-25: rows, nws, ens, nwsWhy, ensWhy) and `gtemp` (KXGTEMP
   rows by write day: rows, oursGtemp, withVersion, why). Pure folds tested in `check.test.ts` (2 tests: city from the
   title; spoke plus every reason adds to the rows, a missing reason is kept as "(no reason stored)").
   The ledger change was rebuilt on main 1dfaa064, because the 12-26 patch no longer applied (main's Climate line gained
   `oursWhy`). In r3 it was kept apart as `patches/models9-r3-ledger.patch` while src7 was changing that file.
   r4 (12-27 08:15Z, `builder/models9-r4` on main bcd0aaf1, after src7 and algo3 went live): it is its own commit in
   the b series. It applied cleanly on src7's ledger.server.ts.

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

## 6. Timed readouts (items 2 to 4), 12-27 (r3)

`date -u` was run before each call; every call was inside a window. The site was on main as deployed before this
branch (no models9 code is live yet).

| When (UTC) | Route | What it printed |
|---|---|---|
| 12-27 05:30:36 | `mode=models5-check` (0.33 s) | Weather by write day: 12-25 83 rows (nws 52, ens 0); 12-26 84 (nws 42, ens 0); **12-27 42 rows, nws 42, ens 42**, obs 36, trail 42. Silent over 21 days: ens "no nbm figure stored" 66, ens "board read after the write" 60, nws "board read after the write" 60. Props injury: 12-26 424 rows, v1 0, v2 409 (all v2-only, differ 0); 12-27 326 rows, v1 0, v2 315 (all v2-only). props-inj-late2: slot 12-25 73 rows, 20 changed, 0 graded; slot 12-26 69 rows, 9 changed, 0 graded. Season copy 12-27 from the database, week 16, at most 17.6 h old. weak3 recal from 12-24 06Z: rec 547 rows / 16 graded, recyds 573 / 19, rush 281 / 11. |
| 12-27 05:31:44 and 05:31:59 | `mode=models8-exam-check`, twice (0.82 s, 0.51 s) | Both ok and **identical in every field**, hash 26851fb7c7af... both times. **The freezer's first exam turn has run**: phase exam 79 units, 298 candle reads (3.77 per unit); last turn 05:08:46Z ("props-gate 25 units frozen, 100 candles read"). Units 79 (all week 13, rush), built 75, priced 69, waiting 0, left out 4 ("wide quote" 4); off by reason "fewer than 3 games for the team" 5, "name not matched" 1; game term on 0 / off 75; placebo shuffle 51 with partners, 18 without (17 rush QB, 1 rush RB), median pool 2; placebo lag 75 units, 64 lag-priced, 11 lag-crowd. Frozen b 0.0677 (n 1,792, frozen 12-26 07:31:08Z) unchanged; injury weeks 13-15 read at 12-26 07:37:16Z. Scores: none (by design). |
| 12-27 06:00:15 | `mode=bp5-check` (8.4 s; by write hour) | Weather writes: 12-25T00Z 40 rows nws 28 (12 silent, **no reason stored**: that build wrote none); 12-25T15Z 18 rows nws 0 ("board read after the write" 18); 12-25T16Z 24 rows nws 24; **12-26T00Z 42 rows nws 0, ens 0** (both "board read after the write" 42: the last write before models8's fix went live about 09:46Z 12-26); 12-26T16Z 42 rows nws 42, ens 0 ("no nbm figure stored" 42); **12-27T00Z 42 rows nws 42, ens 42**; nbm 0 everywhere (12-27T00Z: "off until the dry read and mode=bp5-nbm-on", bp6's switch). |

**Item 2 (both Weather challengers speak after models8's fix): confirmed.** The 12-27 00Z ledger is the first daily write
after the fix with the NBM shift kept: wx-nws-v1 42 of 42 rows and wx-ens-v1 42 of 42. The 12-26 16Z write already had
nws 42 of 42 (ens silent only for "no nbm figure stored", its registered reason). The last silenced write was 12-26 00Z.

**wx-nws-v1's Boston and Miami reasons.** Since the reasons have been stored (12-25 15Z on), wx-nws-v1 has had exactly one
silent reason, "board read after the write", and it fell on every city at once (18 rows at 12-25 15Z, 42 at 12-26
00Z), not on Boston or Miami alone; models8's fix removed it. The only city-shaped silence is 12 rows of the
12-25 00Z write, written by a build that stored no reason. Neither existing route splits rows by city, so whether those
12 rows are Boston's and Miami's (models6's concern) cannot be read from them. This round adds `mode=models9-check`,
which prints every write day per city with its stored reasons (section 2a). After it deploys, one read in a window
answers this; an answer of "(no reason stored)" for those 12 rows is final, because nothing stored can be re-read for a
reason that was never written.

**Props injury (v1 silent since 12-26): by design, not a defect.** From the code (models5/team-week.ts header and the
ledger): inj-props-v1 keeps a report only when its week is at least the season record's throughWeek + 1. The record has
been at week 16 since the first week-16 game, and the stored report is week 16's, so v1 is silent until week 17's report
is stored (Wednesday 12-30 at the earliest). This is the week-flip that inj-props-v2 was registered to remove. One new
finding: **v1 and v2 have never both spoken on one row** (v2-only = v2 on every day; 12-25's 27 v2 rows were written after
v1 went silent). So the "agrees where both speak" half of the models5 check has no rows yet. The first rows where both can
speak are after week 17's report is stored and before the week-17 Thursday game. Carried to the next round.

**Item 3 (props-inj-late2 rows after about 16:10Z 12-27): left for the next round.** It is about 06:10Z, ten hours
early. What can be read now: the 12-25 and 12-26 slots have 73 and 69 rows (20 and 9 changed), 0 graded. 0 graded is
expected, not a stall: Kalshi's NFL props close at kickoff + 48 h (e2e10), so the 12-25 games grade from about 12-27
18Z on.

**Item 4 (models8-exam-check twice in one window after the freezer's first exam turn): done.** Both reads match in
every field, including the hash, so the reader repeats. The exam turn has started (79 week-13 units, 75 built). No score
was printed or read.

## 6a. Gaps moved

- G1: nothing new is registered this round. The gtemp version from 12-26 is only rebased. Both Weather challengers are
  confirmed writing, so their forward records fill in from 12-27.
- G4: the Weather silent-reason trail now has a per-city read (models9-check). The v1/v2 "both speak" count is shown to
  be zero so far, rather than read as agreement.

## 7. Owner questions

None this round (0).

## 8. Not verified

- The real KXGTEMP rule text and settlement source. They are read only by the site (the dry route, after the deploy).
  If NASA is not named first, v1 is silent by its own rule.
- That the kept GISTEMP copy holds 2026 through November and that the kept ERA5 copy reaches into December. The
  builder never read the values. The dry route prints them.
- The gtemp ledger fields on a real row: this needs the ledger patch and the next daily write.
- r3: the two jobs modes are on the branch and pass narrow-tsc. The ledger patch passed narrow-tsc applied on the
  branch, and it was then taken out again (see 2a).
- r3: models9-check's SQL has never run against the real database. Its pure folds are tested; the queries are read
  only, and their filters (kind, group, made_at; subject prefix KXGTEMP) are the same as models5/bp5's.
- r3: which cities the 12 silent rows at 12-25 00Z belong to (needs models9-check live).
- r3: props-inj-late2's 12-27 slot (after about 16:10Z) and any graded late row.

## 9. Skipped as low value

- A strike-baseline rule for non-NASA questions: wait for the rule text.
- A NOAA input: that belongs to the sources track (src7).

## 10. Next round, ranked (r3)

1. After deploy, in a window: `mode=models9-gtemp` (does the rule name NASA first?), then `mode=models9-check`
   (the 12-25 00Z cities' silent rows; gtemp rows once the ledger patch is in).
2. props-inj-late2 slot 2026-12-27 rows after about 16:10Z 12-27, and the 12-25 slot's first grades after about 18Z.
3. The first rows where inj-props-v1 and v2 both speak (after week 17's report, about 12-30): differ count.
4. models8-exam-check after the exam phase finishes week 13: units, built and priced, and the hash repeated twice.

## 10b. Next round, ranked (as written 12-26)

1. Read `mode=models9-gtemp`. If NASA is first, confirm `oursGtemp` rows write daily. If NOAA, src7 adds Climate at a
   Glance, and a v2 with its own expected answer follows.
2. Weather challengers after models8's fix: nws/ens counts per write day. If either is still silent, find the reason
   by city.
3. inj-props-v1 went silent on every 12-26 row (0 of 369) while v2 spoke on 354. Read whether this is v1's
   week-flip design (v2's reason for existing) or a defect.
4. The props gate's first exam turn: models8-exam-check twice in one window, hash repeat.
5. Props late news: props-inj-late2 grades from the 12-25 slot.

## Changelog lines

(Integrator: keep both lines. The ledger change that makes the second one true is in models9-r4-b. The two check routes
are integrator-only and get no line.)

- model: The global temperature card now shows how the year stands on NASA's own series against the record year, from figures the site already keeps, with the months NASA has not published yet estimated from Copernicus daily data and labelled as an estimate.
- model: A price-free chance of our own for the yearly global temperature question is now recorded every day, so it can be judged against the price; it is written only when the question settles on NASA's figures.
