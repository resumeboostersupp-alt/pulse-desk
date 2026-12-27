# algo3: the learning engine, round 3 of 175 (2026-12-27)

Focus: G1 (beat the price) and G4 (figures correct end to end), through Wave A's T1.6 skeptic and trader items TR1
(closing line value) and TR2 (edge labels). Round shape (owner, fixed): weakness scan first, upgrades only on the
top-ranked weaknesses, re-ranked list handed on. Builds on the engine's stored night 2026-12-27, algo2's nightly step and
the learning rule's first stored update: no restart. Not advice: no orders, no sizing. The engine still only proposes;
nothing here changes a shown chance, and CLV never will.

Registered first (algo3-a, alone in its commit with four test-ledger rows, 02:22Z, before any of this round's code ran
on a row): `2026-12-27-algo3-clv-leads-weather-forward`, `2026-12-27-algo3-clv-leads-props-forward` (both with bp7
sequential designs, the first sequential entries on main), `2026-12-27-algo3-skeptic-gate-read`,
`2026-12-27-algo3-edge-labels-read`.

## What is new since algo2 (algo2 handed back 12-27 ~01:10Z)

| Item | New? | Evidence |
|---|---|---|
| algo2 deployed; part-value voids live | yes: `partValueVoids` 166, `pastDue72h` empty (the 164 Props + 2 NFL rows stuck since 12-08 are closed as void) | `mode=algo2-check` 02:30:27Z and 03:00:19Z |
| The nightly step fired on the deployed site | yes: heartbeat 02:38:11Z, "night 2026-12-27: scan already stored; rule Props updated, 0 blends; Weather updated, 0 blends" | `algo2-check` 03:00:19Z |
| The learning rule's first stored update | yes: Props and Weather, start weights (0.6, 0.1, 0.1, 0.1, 0.1), rows used 0, base 0.4283 / 0.1646, recal fits stored; blends 0 (they start with rows made from 12-28) | same |
| Why the rain store stalled | yes, new: the store's refusal record names `api.weather.gov`; the newest LAX product is 12-22 08:43Z, month-to-date stuck at 12-21 | same, `rainStore.refusedHosts` |
| New graded Props rows | **no**: no Props game graded since bp1 (12-27's week-17 games grade from tonight) | export 01:02Z; scored counts unchanged |
| Checks no round ran before | yes: closing line value on every contract, the skeptic's four checks, edge labels | this round |
| Unchanged since algo1/algo2 (not re-run as an upgrade) | the gap table, calibration curves, the candidate search (same 42 tries, same 14 proposals) | inputs unchanged (no new graded rows) |

## What was read

| Read | When (UTC, clock read immediately before each call) | Notes |
|---|---|---|
| `mode=algo1-check` | 02:30:24 | 1 night (12-27), 42 tries, 14 proposals (10 new, 4 covered), 1 clears, 6 flags, track record empty |
| `mode=algo2-check` | 02:30:27 and 03:00:19 | trigger, rule, stuck, rain store (above) |
| algo2's export of the whole `estimates` table (01:00-01:02Z, 101,339 rows; 16,125 crowd rows) | offline | reused (kept in the scratchpad, outside the repo): no new graded rows since, so a fresh export would add nothing |

No outside host, no refused host, no browser, no Kalshi read from this machine, nothing written to the store, no
switch flipped, no workflow started. No forward challenger's value was compared with any outcome; challenger CLV is a
price-only figure. The CLV agreement with outcomes was computed on history rows only (made before 2026-12-28), and only
after the entries were committed.

## 1. The weakness scan (stored night 12-27, the 02:30 and 03:00 readouts, the 01:02Z export, and this round's new checks)

| Rank | Weakness | Evidence | G |
|---|---|---|---|
| 1 | **No leading indicator: every proof waits for judge dates** (TR1) | the earliest forward judge date is 2027-01-12; the store keeps a daily price per contract but nothing reads the close; 3,948 contracts have a close (Props 2,359, Weather 1,156, Economy 94, Climate 32, the rest NFL/NBA game lines and others), 3,456 of them with our chance stored | G1 |
| 2 | **The engine's own ideas are one correction seen through 14 cuts, on 5-6 held-out days** (T1.6) | all 14 proposals are Props cuts on held-out days 12-16..12-22; one clears BH at t 20.6 on 6 days; nothing checked overlap, day dependence or luck | G1 |
| 3 | **No honest edge statement per cell** (TR2) | the owner cannot tell where our chance has a real edge; every cell's gap is computed but none is labelled | G1, G4 |
| 4 | **A naive CLV would mislead on Props** (found by this round) | history (made before 12-28): the sign of our CLV agreed with our Brier gap on 12 of 39 Props stat-days (0.308, t -2.74 on 13 due days): the price moving toward ours came before WORSE outcomes; Weather 0.531 on 175 station-days (t 0.74), a coin | G1 |
| 5 | **CLV is blind on half of Props** | 2,310 Props contracts have one write before kickoff (no close); 2,284 have one; NBA 149 and NFL 20 contracts have none | G1 |
| 6 | **Rain store refused by api.weather.gov** | `refusedHosts` ["api.weather.gov"]; newest LAX product 12-22; rain-month v1 cannot speak, v2 counts 12-22..12-26 in neither part (algo2 rank 4; cause now known) | G4 |
| 7 | **Props role blindness** (unchanged since algo1) | price 0.12+ above ours: 443 rows, ours 0.2998 vs price 0.2346 (gap +0.0652, t 4.06), 94% of the Props loss | G1 |
| 8 | **Weather centre** (unchanged) | lead 36-48 h +0.0224 (t 4.71); price above ours by 0.12+: 157 rows +0.0899 | G1 |
| 9 | **Weather station cells are too thin to label** | every station 145-158 graded first rows on 25-27 due days: under the 300-row bar | G1 |
| 10 | **wx-ens-v1 at 16Z** (unchanged since algo2) | 0 of 42 "no nbm figure stored" until bp5's switch | G1 |

Resolved since algo2 and checked live: grading stuck (166 part-value voids, `pastDue72h` empty); the nightly trigger
(heartbeat 02:38Z).

## Live readouts (02:30-03:00Z)

- `algo1-check` 02:30:24Z: switch on; 1 night (2026-12-27), 42 tries; 14 proposals (10 'proposed', 4 covered); 1 clears
  the whole-register bar; 6 flags; track record empty.
- `algo2-check` 03:00:19Z: heartbeat 2026-12-27T02:38:11Z; rule latest Props and Weather on 2026-12-27, weights
  (0.6, 0.1, 0.1, 0.1, 0.1), rows used 0, updates 1 each; Props base 0.4283, recal (0.102, 0.807); Weather base
  0.1646, recal (-0.273, 0.784); blends none; `pastDue72h` []; `partValueVoids` 166; rain store newest LAX month-to-date
  2026-12-21, products to 2026-12-22T08:43Z, refused hosts ["api.weather.gov"].
- Brief item 3 (the first automatic night 12-28 ~00:40Z): **not reachable this round** (the round ran 02:12-03:40Z on
  12-27). What was confirmed instead: the step fires on the deployed site (the 12-27 house-lane run at 02:38Z, after the
  hand-made scan), the rule's first shadow update is stored (blend counts 0, as registered: blends start 12-28), and the
  164 + 2 part-value voids have left `pastDue72h`.

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (earliest 2027-01-12), none
was read early, and no cell has a proven edge over the price (upgrade 4).

## Upgrades (each names its weakness; before / after on that cell)

### 1. Closing line value on every contract (weakness 1; TR1; G1)

What the owner can now trust: for every contract the store can see a close for, the engine now says whether the market
moved toward our chance or away from it before the event, for our chance and for each registered challenger, without
waiting for an outcome; and it says plainly that on history this did not yet predict our results.

- `src/lib/algo3/clv.ts` (pure), the registered close rule word for word: start = kickoff (detail.kickoffAt of any row
  of the game; else 14:00Z of the game date), local standard midnight at the station (Weather, Climate daily highs and
  lows), else due_at; close = the last crowd row made strictly before the start; open = the first row; CLV = (close -
  open) x sign(f - open). One store (crowd rows); props-news, props-inj-late2 and wx-sday prices are not used.
- Before: no close, no CLV anywhere. After (01:02Z export, the real dry code on an in-memory copy, 1.5 s, 40 KB):
  3,948 contracts with a close, 3,456 with our chance (Props 2,284, Weather 1,142, Climate 16, Economy 14); start rules:
  kickoff 428, kickoff fallback 2,163, station midnight 1,172, due 185; no close: Props 2,310, NBA 149, Economy 21,
  NFL 20, Climate 19, Weather 5, Fuel 5, Inflation 3, Jobs 1. Close median 14 h before kickoff (Props; the fallback
  is early by design), 5 h before station midnight (Weather); median absolute move 0.015 (Props), 0.025 (Weather).
- Mean CLV of ours (95% interval clustered by due day): Props +0.0033 (+0.0013 to +0.0053, 2,284 rows, 18 days;
  receiving yards +0.0038, receptions +0.0037, rushing yards +0.0016 with 0 inside); Weather +0.0032 (-0.0018 to +0.0081,
  1,142 rows, 28 days; LAX +0.0105 with 0 outside, MIA +0.0105, AUS +0.0061, CHI +0.0060, NYC low -0.0008, BOS -0.0034,
  DCA -0.0072). Challengers (price only, descriptive, no verdict): oursInj +0.0075 (107 rows, 4 days), oursInj2 +0.0034
  (70), oursRaw -0.0035 (545), oursNws +0.0094 (66), oursRole -0.0034 (22), oursBook / oursBook2 -0.0037 (19).
- The registered statistic on HISTORY (rows made before 12-28, ideas only): Weather agreement 0.531 on 175 station-days
  (t 0.74, halves 0.541 / 0.522); Props 0.308 on 39 stat-days (t -2.74, halves 0.167 / 0.429). Both contradict the
  expected answers written first (Weather PASSES at 0.62-0.78; Props 0.55-0.70); the forward looks decide, and the
  entries stay as written.
- Stored nightly in the night's own row (`summary->'algo3'->'clv'`): the table, the history replay, forward counts
  only. The forward agreement refuses before each entry's first checkpoint (tested).

### 2. TR1 registered: does CLV lead our Brier gap? (weakness 1; G1)

- Two forward entries (algo3-a), the first sequential designs on main (bp7 seq-v1, O'Brien-Fleming type, one-sided
  0.025, hashes fixed): Weather by station-day (looks 2027-01-20 with 120 units, 2027-02-10 with 240, final 2027-03-03;
  planned 360, minimum 100), Props by stat-day (looks 2027-01-27 with 25, final 2027-02-24; planned 50, minimum 20;
  outside the props gate, so interim looks are allowed by the owner's 12-27 answer). Other bars: agreement at least
  0.55 and above 0.5 in both halves; the whole-register BH with the stagewise p.
- If it passes: CLV may order what the engine examines first (attention), never a verdict and never a chance.

### 3. The skeptic gate on every proposal (weakness 2; T1.6; G1)

What the owner can now trust: an idea the engine proposes has been checked for look-ahead, for being an old idea in a
new cut, for resting on one or two days, and for luck, before any round may register it.

- `src/lib/algo3/skeptic.ts` (pure), the four registered checks; stored on each proposal (`algo_proposals.skeptic`,
  `skeptic_night`, migration 0357, additive) and in the night's block.
- Before: 14 proposals 'proposed', 1 clearing the whole-register bar (`shrink|Props|lead|72-120`, t 20.6 on 6 days).
  After (01:02Z export, the real code): **0 of 14 clear the skeptic**. Failed: overlap 14 (4 covered by registered
  entries; 7 repeat a member of the registered learning rule: temper 0.973 / 0.942 / 0.913, recal 0.965 / 0.948 /
  0.948 / 0.891; 3 repeat an earlier proposal at 0.937-0.969), luck 10 (sign-flip p 0.0625 to 0.28; the floor is
  1/64 = 0.016 on 6 days and 1/32 on 5), few-day dependence 4 (dropping a training day turns the gain to 0 or below on
  shift and recal 12-16, shrink 16-20 and recal 0-4), look-ahead 0 (no stamp of ours's inputs after a write).
  `shrink|Props|lead|72-120` passes look-ahead, few days (smallest drop-one gain +0.0043) and luck (p 0.0156, every
  held-out day positive) and is held only for overlap: its held-out gains correlate 0.973 with the learning rule's
  temper member, which the rule already tests forward to 2027-02-20.
- Expected answer (written first): at most 2 clear, most likely 0 or 1, overlap the commonest failure. Read: 0, overlap
  14 of 14.
- The engine registers nothing and changes no status.

### 4. Edge labels from judged evidence only (weakness 3; TR2; G1, G4)

What the owner can now trust: a plain three-word label per cell says where our chance has a proven edge over the price
(none today), where it has enough data and no edge, and where there is too little to say; untested challengers are never
labelled as edges.

- `src/lib/algo3/edge.ts` (pure), the registered thresholds (300 rows, 10 due days, the interval below 0, both halves);
  challengers only by their recorded register verdict (`JUDGED`, empty until the first judge date).
- Before: no labels. After (01:02Z export): **0 proven-edge, 5 no-edge, 25 too-little-data**. No-edge: Props all
  (trails the price: gap +0.0085, 95% +0.002 to +0.015), Props receptions (trails: +0.0176, +0.0032 to +0.032), Props
  receiving yards (no clear difference), Props rushing yards (no clear difference), Weather all (trails: +0.0232, +0.0137
  to +0.0326). Too little: Climate (30 rows, 2 days), every Weather station (145-158 rows), the 16 registered
  challengers and the learning rule ("running until" each judge date). Silent where no edge: `shown` is empty.
- Expected answer (written first): 0 proven-edge, Props and Weather no-edge, most stations no-edge. Read: 0 proven, but
  every station is too-little-data (under 300 rows each), not no-edge.

### 5. The self-model's new notes (weaknesses 2, 4, 5; owner "self-aware" engine)

- `src/lib/algo3/self.ts`: the nightly block now says (a) its own record ("0 of 14 of its own proposals clear the
  skeptic ... 7 repeat a member of the registered learning rule"), (b) how sure the CLV history is (Weather "not
  distinguishable from a coin", Props "a move toward ours came before WORSE outcomes ... must not be read as a good
  sign"), (c) where CLV is blind (Props 2,310 contracts with no close; NBA 149 and NFL 20, where no contract with our chance has a close; Economy 21), (d) attention: "stop treating
  calibration cuts as new ideas ... the next ideas need inputs ours does not use (role news, the station's own centre)"
  and "no cell has a proven edge over the price".

### 6. The nightly step carries the block (weaknesses 1-3; engine core)

- `src/lib/algo2/nightly.server.ts`: after the scan and the rule, `algo3Store` writes the block once a night into the
  night's row and the verdicts onto the proposals; a night whose scan and rule are stored but whose block is not re-runs
  only the block (the rule is not run twice; tested). If migration 0357 has not run, the block is still stored and the
  note says the verdicts on proposals wait for it.
- Routes: `mode=algo3-dry` (the block computed, nothing written), `mode=algo3-check` (counts only), both window-guarded.

### 7. The BH count follows the register (engine core)

- `REGISTER_COUNT_AT_BUILD` 576 -> 584 (this round's four plus sig17's, bp8's and src7's two entries on main) (`algo3Params.registerCount`); a test keeps it at or under the register's size.

## Registrations (algo3-a; expected answers written first)

- `2026-12-27-algo3-clv-leads-weather-forward`: **PASSES**, at the second checkpoint more likely than the first;
  agreement 0.62-0.78 on 150-300 station-days; ties under 10%; mean CLV of ours below 0 at most stations. (History
  replay after registration: 0.531, and mean CLV above 0 at four of seven stations: the expected answer looks wrong.)
- `2026-12-27-algo3-clv-leads-props-forward`: **CONTINUE** at 2027-01-27, then **DID NOT PASS or TOO FEW TO TELL** at
  2027-02-24; 20-45 stat-days, agreement 0.55-0.70, ties common. (History: 0.308 on 39, no ties.)
- `2026-12-27-algo3-skeptic-gate-read` (descriptive): at most 2 of 14 clear, most likely 0 or 1; overlap commonest;
  luck floor 1/64 and 1/32. (Read: 0 of 14.)
- `2026-12-27-algo3-edge-labels-read` (descriptive): 0 proven-edge; Props and Weather no-edge; at most one thin cell
  proven (low confidence). (Read: 0 proven, 5 no-edge, 25 too little.)
- Not registered: `shrink|Props|lead|72-120`. Held by the skeptic (overlap with the learning rule's temper member), and
  algo1's rule (three newly graded Props due days) is still not met.

## Checks (once deployed and migration 0357 has run)

- `mode=algo3-dry` (window): `ok: true, dry: true, wrote: false`; `clv.contracts` about 4,000 (3,948 on the 01:02Z
  export, more as rows arrive); `clv.history` Weather agree about 0.53 on about 175 units, Props about 0.31 on about 39
  (history rows only, so these move only if late grades land on pre-12-28 rows); `clv.forward` per group counts only
  (empty until rows made from 12-28 have a close: Weather from about 12-28 16Z, Props from the first slate listed after
  12-28); `skeptic.clears` 0 of 14, `failedBy` overlap 14; `edge.summary.counts` 0 / 5 / 25 (moves as grades land);
  `self` 8-10 notes as above. About 1.5 s and 40 KB.
- `mode=algo3-check` (window): `nightsWithBlock` [] until the first night after deploy, then one row a night
  (`contracts`, `clears` 0, `proposals` 14, `proven` 0); `proposalsBySkeptic` [{verdict null, n 14}] before the first
  night, then [{"held by the skeptic", 14}] (or "the skeptic column waits for migration 0357" if it has not run);
  `forwardCrowdRows` counts since 2026-12-28.
- `mode=algo2-nightly` / the house lane after deploy: the note ends with "algo3: <n> contracts with a close, skeptic 0
  of 14 clear, edge 0 proven / 5 no-edge / 25 too little, 14 verdicts on proposals". On the night after deploy (12-27 if
  deployed before 12-28 00:00Z: its scan and rule are stored, so only the block runs and the note says "rule already
  updated tonight").
- `mode=algo2-check`: unchanged (the 12-28 night: two weight rows a group, blends from 12-28).
- Tests: `src/lib/algo3/algo3.test.ts` (14 tests via `scripts/algo3-suite.test.mjs`). Sixteen break-it mutations each
  fail it: a row at the start counted as the close; CLV sign flipped; forward rows in the history replay; the forward
  agreement read before its checkpoint; ties kept; a sibling row's kickoff ignored; overlap never found; held-out days
  not dropped; the observed sign pattern not counted; look-ahead allowing a day; a registered cover ignored; proven-edge
  without both halves; 299 rows enough; an unjudged challenger proven; the CLV read selecting a grade; the block never
  run on a night already scanned. Related tests and the narrow typecheck: see the patch report.

## Integrator steps after deploy

1. Run migration `0357_algo3_skeptic.sql` (additive: two columns on `algo_proposals`).
2. Inside a window: `mode=algo3-dry` (expect the figures above) and `mode=algo3-check`.
3. Nothing else: the house lane stores the block on the next night (or tonight's, if its block is missing).

## Owner questions

1. The rain challengers' store is refused by api.weather.gov (`refusedHosts`), so rain-month v1 cannot speak and v2
   leaves 12-22 to 12-26 out. Should a data round (src or e2e) read the refusal record and, under the source rules,
   decide between waiting it out and NOAA's other public climate product path? (No action taken; never switch host or
   client without that decision.)
2. CLV on Props points the wrong way on history (a move toward our chance came before worse outcomes, 12 of 39
   stat-days). Should a later round (Wave B, TR3 market reading) register a test of the opposite reading (a pre-kickoff
   move toward ours as a warning sign), or wait for the registered looks first? Recommended: wait for 2027-01-27.
3. Half of Props contracts are written once before kickoff, so CLV cannot see them. The props-news and props-inj-late2
   rows hold later prices for some contracts. Allow a NEW registered CLV version that also reads those later rows as the
   close (the current entries stay crowd-only)?

## Not verified

- Nothing of this round ran on the deployed server: the block, the verdicts on proposals and the routes are verified on
  an in-memory Postgres (the real code on a copy of the 01:02Z export: 16,125 crowd rows, 1.5 s).
- The first automatic night 2026-12-28 (~00:37Z): not reachable this round; confirmed instead on the 12-27 run at
  02:38Z (heartbeat, two weight rows, 0 blends).
- Kickoff times for 1,939 older Props contracts are the 14:00Z fallback (no kickoffAt stored then): their close is the
  game day's 00:08Z write at the latest, which is before any kickoff that day; Thursday and Monday night games lose
  one later write. Not traced game by game.
- That Kalshi's daily temperature contracts settle on the local standard-time day at every station (taken from the
  station table's standard offsets).
- Whether the history CLV readings (Props 0.308, Weather 0.531) hold forward: that is what the entries test.

## Deliberately skipped (low value this round)

- Conformal intervals (T1.3): no new graded rows since algo1, so they would re-read the same 14 cuts; the skeptic
  answered the same doubt with fewer assumptions. Next once new Props grades land.
- The compute job (T2): the skeptic's exact sign-flip runs in milliseconds in the nightly step (2^6 patterns), so
  minutes of Actions time are not needed yet.
- A page for CLV or edge labels: owner-facing display is G3 (last) and sig17's scorecard; nothing is proven to show.
- Re-running the gap table, calibration and candidate search: unchanged since algo1 (same inputs).
- Changing algo1's candidate search to stop proposing cuts the learning rule covers: the skeptic now marks them; a
  search change is better made once the rule's own forward verdict exists.

## Re-ranked top 10 for algo4 (Wave A order)

| Rank | Wave A step | Weakness | Evidence | algo4 action |
|---|---|---|---|---|
| 1 | core | the first nights with the algo3 block | due on the first night after deploy | read `algo3-check` and the night's block; confirm one block a night, 14 verdicts stored, `clv.forward` counts growing; confirm the 12-28 night's two weight rows and first blends (`algo2-check`) |
| 2 | T1.3 conformal | intervals are normal-theory on few days (CLV, gaps, proposals) | Props 13-18 due days; station cells 25-28 | split-conformal by due date on the gap and CLV estimates; the engine's own coverage nightly |
| 3 | T1.6 / core | the search keeps proposing what the rule tests | 14 of 14 held for overlap | register nothing; let the search skip cells whose gains repeat a rule member (a search change, its own entry if it changes the scan's registered rule) |
| 4 | TR1 | CLV blind on 2,310 Props contracts | one write before kickoff | owner question 3; design a crowd + props-news close as a new registered version, expected answer first |
| 5 | TR3 (Wave B, early read) | Props CLV points the wrong way on history | 0.308, t -2.74 on 13 days | diagnostics only: by stat, by move size, after injury news (bp7 news timing); no registration before the 01-27 look |
| 6 | G1 cells | Props role blindness | +0.0652 on 443 rows | resolution inputs (bp8's Questionable sit rate as a role input) via a models or bp round; the engine tracks it |
| 7 | G1 cells | Weather centre | lead 36-48 +0.0224 | the station's own NBM centre (bp5 switch) and its CLV (LAX +0.0105) |
| 8 | G4 | rain store refused by api.weather.gov | refusedHosts | owner question 1; hand to a data round |
| 9 | TR2 | Weather stations too thin to label | 145-158 rows each | nothing to do but wait; the labels move as grades land (src7's nine more series would roughly double Weather rows once switched on) |
| 10 | T2 compute job | heavy checks later (MCMC, large backtests) | not needed yet | design the write-back route only when a check needs minutes |

## Changelog lines

- feature: The learning engine now measures closing line value on every contract it can see a close for (the last stored price before kickoff or the station's local midnight), for our own chance and each registered challenger, so the owner can see whether the market moved toward or away from our numbers before the event; it never changes a shown chance.
- model: Two registered tests (Weather and Props, with checkpoints fixed in advance) now check whether closing line value predicts where our chance beats the price, so that if it passes the engine can look first where the market is moving our way; on history it did not (Weather about a coin, Props the wrong way), and the tests decide forward.
- feature: Every idea the engine proposes now passes a fixed skeptic (look-ahead, an old idea in a new cut, one or two days carrying it, luck) before any round may register it; on 12-27 none of its 14 ideas passed, because each repeats a correction the registered learning rule already tests.
- feature: The engine now labels each cell proven-edge, no-edge or too-little-data from graded results and recorded test verdicts only; on 12-27 no cell has a proven edge over the price (Props and Weather trail it), and untested challengers are never labelled as edges.
