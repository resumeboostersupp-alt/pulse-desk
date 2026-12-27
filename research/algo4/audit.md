# algo4: the learning engine, round 4 of 175 (2026-12-27)

Focus: G1 (beat the price) and G4 (figures correct end to end), through Wave A's T1.3 (conformal intervals), the trader
item TR1 (closing line value, version 2) and the engine's own search. Round shape (owner, fixed): weakness scan first,
upgrades only on the top-ranked weaknesses, re-ranked list handed on. Not advice: no orders, no sizing. The engine still
only proposes, and nothing here changes a shown chance.

Registered first (algo4-a, alone in its commit with five test-ledger rows, 18:09Z, before any of this round's code
existed): `2026-12-27-algo4-clv-v2-props-last-price-forward`, `2026-12-27-algo4-clv-censoring-read`,
`2026-12-27-algo4-conformal-intervals-read`, `2026-12-27-algo4-conformal-weather-coverage-forward`,
`2026-12-27-algo4-search-skips-repeats-read`. The register goes 585 -> 590, append-only (0 removed lines).

## What is new since algo3

| Item | New? | Evidence |
|---|---|---|
| algo3 deployed, its block stored for 12-27 | yes: 3,950 contracts with a close, 0 of 14 proposals clear, edge 0 / 5 / 25 | `algo3-check`, `algo2-check` 18:07Z |
| Later prices on props-news rows | yes, since 12-27 only | export 18:07Z |
| Graded Props due days | one more than algo3's inputs: a replay of algo1's own search at 18:07Z makes 45 tries and 15 proposals (the stored night has 42 and 14) | in-memory replay |
| Learning-rule blends | none yet (they start with rows made from 12-28) | `algo2-check` 18:07Z |
| Rain store | unchanged: newest LAX month-to-date 12-21, api.weather.gov refused | same |

## What was read

- 18:06:56-18:07:10Z: the `estimates` table, paged by the backup route inside the window: 105,764 rows, 16,250 crowd.
- 18:07Z: `algo1-check`, `algo2-check`, `algo3-check`. The clock was read immediately before every call.
- No outside host, no exchange read, nothing written to the site, no switch flipped. No forward row's outcome was compared
  with any challenger.

## 1. The weakness scan

| Rank | Weakness | Evidence | G |
|---|---|---|---|
| 1 | **The Props board forgets a contract as soon as another line is nearer to even** (found by this round; the cause of CLV's Props blindness) | 12-27 slate: 193 of 520 contracts have one crowd write; history: 2,074 have one write before kickoff and 1,944 of them were replaced on the board by another rung | G1, G4 |
| 2 | **The search re-tests what is already under test** | 15 of 15 proposals (18:07Z replay) repeat a registered entry or a learning-rule member; each costs the correction a hypothesis | G1 |
| 3 | **Intervals assume independent, normal days** | gaps rest on 16-28 due days; no interval's coverage had ever been measured | G1, G4 |
| 4 | **Two registered challengers could fall silent unnoticed** (found by this round) | `oursRoleQ` (judged 2027-02-17) and `oursGtemp` (2029-03-31) were missing from the judge fence | G4 |
| 5 | Props loses to the price where our chance is well below it (unchanged in kind) | exploratory, see "Not registered" | G1 |
| 6 | Weather centre (unchanged) | edge label Weather all: trails the price | G1 |
| 7 | Rain store refused by api.weather.gov (unchanged) | newest LAX month-to-date 12-21 | G4 |

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (earliest 2027-01-12).

## Upgrades (each names its weakness; before / after)

### 1. Closing line value v2, and the prices it needs (weakness 1)

- **The brief's premise did not hold, and the design changed because of it.** (a) `props-inj-late2` rows hold **no
  exchange price**: `quoted` there is our own late chance (408 subjects read, no price field). Using it as the close
  would score our chance against itself, so it is excluded. (b) `props-news` exists only since 12-27 and rescues few:
  26 of the 193 one-write contracts on the 12-27 slate. The ~2,310 history contracts cannot be recovered from the store.
- So v2 needs a price that was not being kept. `src/lib/algo4/offline.ts` keeps it: the Props board read already holds
  every line's quote, so a contract the ledger wrote and the board no longer shows gets a store-only row
  (`props-offline`) once a UTC day and once 85 to 10 minutes before kickoff. No new request; nothing grades, shows or
  bets on these rows; a failure never touches the board.
- v2 (`clv2.ts`) takes the last stored price over crowd, props-news and props-offline. On the export: 2,396 contracts
  with a close against v1's 2,370; 2,316 without. **The gain is forward only**, and was not observed: the rows
  start when this code is deployed.
- **Overlap with algo3's Props entry**: same contracts, same open, same outcomes, later close. The two are not
  independent evidence; a pass of both is close to one pass. v2 applies the last price to every Props contract, not only
  the one-write ones; the one-write subset is reported alone. algo3's two entries are unchanged, and nothing opposite to
  the wrong-way Props reading was registered (owner: wait until 01-27).

### 2. Why the closes are missing (weakness 1; history, descriptive)

- 2,074 contracts have one write before kickoff; 1,944 (94%) were replaced by another rung; only **15** show the direction
  of a move. Observed moves: median 0.015. The 15 bounded ones: at least 0.025.
- History agreement of v1's rule on this export: 0.317 on 41 stat-days (t -2.72); with the 15 added, 0.341 (t -2.20).
- **My expected answer was wrong.** I expected 35-70% with a known direction, moves at least twice as large, and an
  agreement of 0.35-0.55. The missing closes are mostly early quotes far from even that were replaced when a nearer line
  was quoted, not contracts whose price ran away. By the entry's own rule (under 0.35), selection does not explain the
  wrong-way Props reading; with only 15 contracts bounded, this read could not have moved it much either way.

### 3. The search skips repeats (weakness 2)

- `algo4/search.ts`, called by algo1's search before a candidate is scored: skip what a registered entry covers, what is
  already proposed, and what correlates at 0.8+ on its training rows with a learning-rule member or a kept idea. It is
  never handed a held-out row (tested), so skipping cannot pick winners.
- Before / after on the 18:07Z export: 45 tries -> **5** (15 registered, 24 rule members, 1 other idea); hypotheses in the
  correction 629 -> 595; proposals 15 -> 0. With the earlier proposals stored: 4 tries.
- Expected 8-20 still scored: **wrong, 5**. Expected 0-2 worth a look: right, 0. The two tries that cleared the
  whole-register bar under the old search (`shrink|Props|lead|72-120`, `recal|Props|hour|16-20`) are both skipped as
  repeats (0.975 with temper, 0.903 with recal); algo3's skeptic holds all 15, so none it would have cleared is lost.
- The 15 old proposals, by name: recal and shift on Props all (registered); recal and shrink on receptions (registered);
  recal and shrink on lead 72-120; recal, shift and shrink on hour 16-20; recal and shrink on hour 0-4; shrink on hour
  20-24; recal and shift on hour 12-16; shift on hour 8-12.
- Consequences to know: a stored proposal is no longer re-fitted nightly, so its `nights` count and evidence stay as they
  were and only its track record moves; a dropped one can be found again. In a cell where our chances all sit on one side
  of even, a plain shift looks like temper (0.90 in a constructed case), so a real one-sided fault there would be skipped.

### 4. Conformal intervals by due date (weakness 3; T1.3)

History replay, each unit judged by an interval made only from units due at least two days earlier:

| Group, unit | Level | Units / days | Covered | Halves | Width against the rival |
|---|---|---|---|---|---|
| Weather station-day | 80% | 153 / 22 | 0.804 | 0.857, 0.750 | 0.82x |
| Weather station-day | 90% | 118 / 17 | 0.958 | 0.964, 0.952 | 0.92x |
| Props stat-day | 80% | 36 / 12 | 0.806 | 0.778, 0.833 | 1.14x |
| Props stat-day | 90% | 18 / 6 | 0.944 | 1.000, 0.889 | 1.15x |
| Weather due day | 80% | 22 / 22 | 0.955 | 0.909, 1.000 | 1.04x |
| Weather due day | 90% | 17 / 17 | 1.000 | 1.000, 1.000 | 0.93x |
| Props due day | 80% | 12 / 12 | 0.833 | 0.833, 0.833 | 0.94x |
| Props due day | 90% | 6 / 6 | 1.000 | 1.000, 1.000 | 0.93x |

- Against the expected answers: Weather 80%, Props 80% and the Weather width (18% narrower) are inside; Weather 90% is
  just outside (0.958 against 0.85-0.95). The rival covers 0.810 at 80% on Weather, so conformal's gain there is width,
  not coverage; on Props the rival under-covers (0.722) and conformal is wider.
- Thin: Props rests on 12 days at 80% and 6 at 90%, and Weather's second half reads 0.750. The forward entry judges Weather
  80% once, on 2027-03-03. The interval describes an ordinary day's gap; it is not evidence of an edge.

### 5. The fence, and the self notes (weaknesses 1-4)

- `oursRoleQ` and `oursGtemp` join the judge fence, and a test now fails if a forward entry names a chance field the
  fence lacks. Edge labels on the export: 0 proven / 5 no-edge / **27** too little (was 25).
- The nightly block gains notes on the skips, the intervals and their measured coverage, and where Props CLV is blind.

### 6. Plumbing

- The house lane stores the block once a night (`summary->'algo4'`); a night missing only this block runs only it.
- `mode=algo4-dry` and `mode=algo4-check`: window-guarded, read only. No migration.
- `props-offline` is on the record-only list; without that the health page would have called the ungraded rows stuck
  three days after their due date.

## Registrations and expected answers

- CLV v2 forward: CONTINUE on 2027-01-30, then DID NOT PASS or TOO FEW on 2027-02-24; v2 closes at least 90% of contracts.
  It also expects a mean move at least 1.5 times v1's; the censoring read makes that look doubtful. It stands as written.
- Weather 80% coverage forward: PASSES (0.76-0.84), judged once on 2027-03-03.
- The three descriptive reads: answered above, with their misses.

## Not registered, and exploratory only

After the censoring read, one unregistered look at graded history (3,644 first Props rows, 16 due days) split our gap to
the price by how far the opening price was from even, with about 15 cuts tried and no correction. Rows opening within
0.15 of even trail the price by 0.0145 (t 3.23, 2,192 rows); the rest by 0.0010 (t 0.26, 1,452 rows). Within the first
group, 357 rows with our chance 0.12+ below the price account for 27.1 of 31.8 lost Brier points. **The split does not
hold in both halves** (first half: far rows 0.0078, near rows 0.0064), so it is an idea at most.

## Checks once deployed

- `mode=algo4-dry` (window): `ok: true, dry: true, wrote: false`; `search.tries` about 4 and `worthALook` 0, about 41
  `repeats`; `clv2.contracts` about 2,400 and `clv2.forward.contractsWritten` 0 until Props rows made from 12-30;
  `conformal.tonight` Weather 80% q about 1.21 on about 27 days, Props about 1.52 on about 16; about 10 KB.
- `mode=algo4-check` (window): `nightsWithBlock` empty until the first night after deploy, then one row a night with
  `skipped` above 0 for a night scanned by this code (null for a night scanned before it) and `q80` a number;
  `offlineRows` a "day" line after the next Props board read with a dropped contract, "inactives" lines on game days.
- `mode=algo2-check`: the heartbeat note is cut at 300 characters, so its algo4 part ("algo4: <n> Props contracts with a
  v2 close, intervals from ...") may be missing on a full night; `mode=algo4-check` is the proof that the block is stored.
- `mode=algo3-check`: `proven` 0; the edge's too-little count is 27 from the next stored night.
- Tests: `src/lib/algo4/algo4.test.ts` (13). Fifteen break-it mutations: 13 caught at first, two survived (the
  half-the-rows bar, a held-out row handed to the repeat check); the tests were tightened and all 15 are now caught.

## Integrator steps

1. No migration. Merge algo4-a before algo4-b.
2. In a window: `mode=algo4-dry`, then `mode=algo4-check`.
3. **By 2026-12-30T00:00Z**: v2's forward window opens then. Contracts written before the deploy but after that time
   would have no props-offline price, which lowers v2's coverage.

## Owner questions

1. api.weather.gov still refuses the rain store (carried from algo3): wait it out, or have a data round look for another
   permitted public source?
2. The search now finds almost nothing new, because every correction of our own chance is already under test. New ideas
   need inputs our chance does not use. Should algo5 spend its round on an input (role news, the station's own centre)
   rather than on more engine machinery? Recommended: yes.

## Not verified

- Nothing of this round ran on the deployed server. The figures come from the real code on an in-memory copy of the
  18:07Z export (16,250 crowd rows; under a second after loading).
- No `props-offline` row has been written from a live board: tested with constructed quotes only. v2's expected 90%
  coverage is therefore untested.
- Station-days due 12-26 and 12-27 may be only partly graded in the export, so the replay's last days can change.
- v1's Props kickoff fallback (14:00Z where no kickoff is stored) is inherited by v2 and was not traced game by game.

## Deliberately skipped

- A second Props CLV test in the opposite direction (owner: wait until 01-27).
- Showing an interval on a page: descriptive until judged.
- Loosening the 0.8 bar after seeing 5 tries: the bar was fixed before the read.

## Re-ranked top 10 for algo5

| Rank | Weakness | Evidence | algo5 action |
|---|---|---|---|
| 1 | Our chance lacks inputs the price has (Props) | the search has 0 ideas left of 45; exploratory: the loss sits in rows 0.12+ below the price | one new input as a registered challenger (role news), not another transform |
| 2 | props-offline unproven live | no live row yet | read `algo4-check`: share of started contracts with a v2 close against the expected 90%; fix before the 01-30 look |
| 3 | Weather centre | Weather trails the price | the station's own centre (bp5's switch), read by the forward entries only |
| 4 | Nights with the algo3 and algo4 blocks | first nights just starting | one block a night, skips stored, blends counted |
| 5 | Wrong-way Props CLV | 0.317 on 41 stat-days; selection does not explain it | wait for 01-27; then by stat and by news time |
| 6 | Conformal drift | Weather second half 0.750 | history only: coverage by month; never the forward units before 03-03 |
| 7 | Skips in one-sided cells | a shift there reads as temper (0.90) | count such cells; a new version only if it matters |
| 8 | Weather due-day intervals too wide | 0.955 at a nominal 80% | more days first; no change to conf-v1 |
| 9 | Rain store refused | newest LAX 12-21 | owner question 1; a data round |
| 10 | Heavy checks | nothing needs minutes yet | build the compute job only when one does |

## First automatic night (2026-12-28)

Not read by this round: it was handed back before 01:00Z on 12-28, and the integrator reads it. What to expect, from the
stored 12-27 night and the store's own history: one block for 12-28; at least 14 proposals, every one held by the skeptic;
two weight rows; and few blends. The rule blends contracts first written from 12-28T00:00Z, and on the nine nights 12-19
to 12-27 only 1 to 23 Props contracts and no Weather contract were first written by 00:45Z. Most of a day's contracts are
blended by the following night's run.

## Changelog lines

- data: The site now keeps the later prices of player prop contracts that drop off the Props board when another line becomes the closer call, so price moves before kickoff can be measured on them; it uses quotes the board already reads.
- model: A second registered test of closing line value on player props, using every stored price before kickoff, starts with contracts written from December 30 and is first checked on January 30.
- feature: The learning engine now skips ideas that repeat something already being tested; on stored history that cut 45 candidate ideas to 5, and none of the 5 was worth a closer look.
- feature: The learning engine now measures how wide an ordinary day's result can swing; on past Weather days its 80% range held 80.4% of 153 station-days, and a registered forward test judges it on March 3.
