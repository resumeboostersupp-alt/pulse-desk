# The register's sequential design (bp7, owner lever 1 "faster proof")

Code: `src/lib/bp7/sequential.ts` (maths, design checks, hash, judge), `src/lib/bp7/sequential-looks.ts` (the
append-only record of looks read), `scripts/m6-register-fdr.mjs` (the whole-register correction takes the
sequential cells). Tests: `src/lib/bp7/bp7.test.ts` (run by `scripts/bp7-suite.test.mjs`). Simulation:
`scripts/bp7-sequential-sim.mjs` (seeded; the tables below are its output).

## What it is for

Today every register entry is judged once, on a fixed date, with a fixed bar (usually t >= 2, both halves above 0,
and the whole-register Benjamini-Hochberg step). A real gain therefore cannot be shown before that date, however
strong the rows are. A sequential design lets a NEW entry be read at several dates fixed at registration and pass at
the first one whose evidence is strong enough, while keeping the chance that a true null ever passes at the stated
level. It never applies to an entry registered before 2026-12-27 (`SEQUENTIAL_FROM`): existing entries keep their
judge dates and bars untouched.

## The register field

A new entry may carry, beside its usual fields, a `sequential` object, fixed at registration:

```json
"sequential": {
  "version": "seq-v1",
  "alpha": 0.025,
  "spending": "obf",
  "plannedRows": 1200,
  "checkpoints": [{ "date": "2027-01-20", "rows": 300 }, { "date": "2027-02-10", "rows": 600 }, { "date": "2027-03-03", "rows": 900 }, { "date": "2027-03-24" }],
  "minRows": 250,
  "statistic": "mean d per unit, clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df",
  "hash": "<designHash of the object above, written at registration>"
}
```

- `alpha`: the one-sided level, the chance a true null EVER passes. 0.025 matches the register's habit: a single
  t >= 2 is a one-sided level of 0.023 on a normal statistic.
- `spending`: `obf` (Lan-DeMets O'Brien-Fleming type, the default: almost nothing is spent early, so the final look is
  barely harder than a fixed test) or `pocock` (equal-ish bars: stops sooner when the gain is large, loses power).
- `checkpoints`: each an earliest read date and, optionally, a graded-row target. A look is read at the first judge
  run on or after its date; if its row target is not met it waits for a later run (the final look never waits).
- `plannedRows`: the information at the final look. A look's information fraction is rows / plannedRows (capped at 1);
  the final look is always 1, so it spends whatever level is left.
- `minRows`: under it a look cannot pass; at the final look it is TOO FEW TO TELL.
- `hash`: `designHash` (FNV-1a 64 of the design's canonical JSON, keys sorted, the hash itself left out).

The entry's own other bars (both halves above 0, the cell's definition, the price never read) stay as written and
are checked at each look (`otherBarsOk`).

## The maths

Let Z_k be the look-k statistic on the z scale and t_k its information fraction. Under the null the score
B(t_k) = Z_k sqrt(t_k) is a Brownian motion: independent normal increments with variance t_k - t_{k-1}. The spending
function alpha(t) gives the cumulative level allowed by information t:

- O'Brien-Fleming type: alpha(t) = 2 - 2 Phi(z_{1 - alpha/2} / sqrt(t));
- Pocock type: alpha(t) = alpha ln(1 + (e - 1) t).

Both give alpha(0) = 0 and alpha(1) = alpha. Look k's boundary c_k solves

    P0( Z_1 < c_1, ..., Z_{k-1} < c_{k-1}, Z_k >= c_k ) = alpha(t_k) - alpha(t_{k-1}),

computed by the Armitage-McPherson-Rowe recursion: the density of the continuing score on a grid (step 0.02 on the
score scale, +/- 9 sqrt(t)) is convolved with the normal increment to the next look, the mass at or over c_k sqrt(t_k)
is matched to the level to spend by bisection, and the crossing region is cut off before the next look. The
boundaries are computed from the fractions actually read (the Lan-DeMets property), so a look that comes with more or
fewer rows than planned keeps the level.

Check against published values (one-sided 0.025, four equal looks): O'Brien-Fleming type 4.333, 2.963, 2.359, 2.014
(the code gives the same to 3 decimals); Pocock type 2.369, 2.368, 2.358, 2.350.

The statistic: the register's cells use a mean of per-unit differences with a t clustered by due UTC day. A t on G
days has about G - 1 degrees of freedom (algo1's finding: t 4 on 5 days is a normal p of 3e-5 but a Student p of
0.008), so the look's z is the normal quantile of the t's Student tail with G - 1 df (`tToZ`), and fewer than 3 days
give no z.

## The verdict at each look

- PASSES at the first look with rows >= minRows, z >= c_k and the entry's other bars met. The entry stops: a later
  look must not be read (the judge refuses one).
- CONTINUE below the boundary at an interim look: counts only are said until the next checkpoint.
- DID NOT PASS at the final look below its boundary (or with another bar unmet); TOO FEW TO TELL under minRows.

## The whole-register correction

Each final sequential verdict yields the stagewise-ordering p (Armitage; Fairbanks and Madsen): for stopping at look
k with statistic z,

    p = sum_{j<k} P0(first crossing at look j) + P0(no crossing before k, Z_k >= z).

It is uniform under the null, at most alpha exactly when the entry passed, and smaller for an earlier stop with the
same z. `sequentialCells` turns each PASSES / DID NOT PASS into one cell with that p (TOO FEW TO TELL at p = 1), and
`scripts/m6-register-fdr.mjs` adds those cells to the edge family before the Benjamini-Hochberg step, so a
sequential pass must also survive the whole register. An entry still at CONTINUE is not in the family, like any
fixed entry before its judge date. With no sequential entry the generated results file is unchanged (tested).

## The rules the tests hold

1. A look dated before its checkpoint (or after today) is refused; nothing is due before the first checkpoint.
2. Looks are read in order, once each; a look after a pass is refused; an interim look short of its row target is
   not a look.
3. The design's hash must match: a change to the spending, the level, the planned rows, the minimum rows or any
   checkpoint changes the hash and the judge refuses the entry.
4. No register entry registered before 2026-12-27 carries a design; every entry with one passes the checks; every
   recorded look belongs to an entry with a design.
5. The first checkpoint comes after the registration day.

## Simulation of false-pass rates under the null (and power), seeded

Scenario A: the statistic exactly normal, K equally spaced looks, 200,000 runs (100,000 for the power rows; Monte
Carlo standard error of a 0.025 rate 0.00035). "Fixed bar every look" = passing whenever z >= 2 at any look, which is
what reading an entry early with the register's usual bar would do. "One look" = the register's fixed design.

| spending | looks | true gain (final z) | boundaries | sequential | fixed bar every look | one look, z >= 2 | mean information at stop |
|---|---|---|---|---|---|---|---|
| OBF | 2 | 0 | 2.963, 1.969 | 0.0255 | 0.0387 | 0.0234 | 0.999 |
| OBF | 4 | 0 | 4.333, 2.963, 2.359, 2.014 | 0.0250 | 0.0580 | 0.0226 | 0.997 |
| OBF | 6 | 0 | 5.367 ... 2.045 | 0.0248 | 0.0712 | 0.0227 | 0.996 |
| Pocock | 2 | 0 | 2.157, 2.201 | 0.0250 | 0.0387 | 0.0234 | 0.992 |
| Pocock | 4 | 0 | 2.369, 2.368, 2.358, 2.350 | 0.0251 | 0.0580 | 0.0226 | 0.989 |
| Pocock | 6 | 0 | 2.495 ... 2.412 | 0.0247 | 0.0712 | 0.0227 | 0.988 |
| OBF | 4 | 2.8 | as above | 0.792 power | 0.831 | 0.789 | 0.826 |
| Pocock | 4 | 2.8 | as above | 0.722 power | 0.831 | 0.789 | 0.720 |

Scenario B: the register's own statistic. Rows in due-day clusters (day effect sd 0.01, row noise sd 0.05, 30 rows a
day), CR1 t by day, t to z through Student G - 1, 50,000 runs (Monte Carlo standard error 0.0007).

| spending | days, looks at day | true mean d | both halves > 0 also required | sequential | fixed bar every look | one look, t >= 2 |
|---|---|---|---|---|---|---|
| OBF | 40; 10, 20, 30, 40 | 0 | no | 0.0246 | 0.0778 | 0.0253 |
| OBF | 40; 10, 20, 30, 40 | 0 | yes | 0.0261 | 0.0781 | 0.0265 |
| Pocock | 40; 10, 20, 30, 40 | 0 | yes | 0.0257 | 0.0771 | 0.0252 |
| OBF | 20; 5, 10, 15, 20 | 0 | yes | 0.0261 | 0.1036 | 0.0295 |
| OBF | 40; 10, 20, 30, 40 | +0.004 | yes | 0.435 power | 0.553 | 0.449 |

Reading:
- The design holds its level (0.025 within Monte Carlo error) with 2 to 6 looks and both spending rules; reading
  early with the usual t >= 2 bar would pass a true null 4% to 10% of the time, two to four times the stated rate.
- O'Brien-Fleming type costs almost no power against one fixed look (0.792 against 0.789 at the same gain; 0.435
  against 0.449 on the clustered rows) and, when the gain is real, the verdict comes at 83% of the planned information
  on average: an entry whose gain is real is proven about a sixth sooner, and a strong gain at the first or second
  checkpoint. Pocock stops sooner (72%) but loses power; OBF is the default.
- On 20 due days the fixed t >= 2 bar is already over its level (0.0295) because a clustered t on few days has fat
  tails; the Student mapping keeps the sequential design at 0.026.

## What this does not do

- It does not speed up any existing entry: their dates and bars are frozen.
- It cannot read Props rows before the props gate decides (after the Super Bowl, 2027-02-16): the gate's exam covers
  every Props unit from week 13, so a Props entry's first checkpoint cannot come before then (an owner question in the
  audit). Weather, Bitcoin 15-minute windows and Economy rows have no such gate.
- No entry uses it yet. The first registration that does writes its design and hash in the entry, alone in its commit
  with its ledger row, and its ledger row reads `sequentialLedgerRead`.
