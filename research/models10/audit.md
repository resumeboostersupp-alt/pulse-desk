# models10: prediction models, round 10 of 50 (2026-12-27), focus G1

Not advice; no orders, no sizing. No shown chance changes. Base: main b4efb4b4 (after e2e12; first built on dec5269b).

## The answer

- **Where the Props gap sits when a row is first written:** in players with a thin history. Rows whose chance was read
  from 3 to 6 past games are 12.5% of the graded rows and **62% of the gap to the price** (0.0452 a row against 0.0091
  overall; both held-out halves). We say 37%, the price 39%, and it happens 45% of the time.
- **Nothing is registered for it.** Two price-free readings were tried under rules fixed beforehand. Weighting recent
  games more does nothing. Adding the previous season helps on box scores but missed the bar set for it, and on real
  contracts closes only about 7% of the cell's gap.
- **The yearly global temperature chance had a fault.** Version 1 reads the contract's "0" as 0 °C and answers 0.995
  whatever the year does. A corrected version 2 is registered and written beside it.

## What is new since models9

- models9 is live (dec5269b), so its two check routes could be read for the first time by this track.
- bp9's measure that about five sixths of the Props gap is there at the first row: the reason for item 1.
- New here: the graded Props rows joined to each player's past games (no earlier round had this join); the previous
  season as an input; the settlement rule's text against version 1's reading of it.
- Unchanged and not repeated: the scoreboard tables, the Weather splits, algo4's cut by opening price.

## 1. The gap at the first row

`first_row_gap.py`; the definitions, the cuts and the stability rule were committed before the first run. Export of
18:07Z, every props-gate row dropped before the script reads it. 3,644 rows, 16 due days, 206 cells looked at, 137 with
enough rows. Errors cluster by due UTC day. X and C are halves by a hash of the game; E and L are earlier and later days.

| Games behind our chance | Rows | Days | Gap (se) | t | Share of gap | X gap (t) | C gap (t) | E / L |
|---|---|---|---|---|---|---|---|---|
| 3 to 6 | 457 | 16 | **+0.0452 (0.0166)** | 2.7 | **62%** | +0.0477 (2.5) | +0.0436 (2.1) | +0.013 / +0.071 |
| 7 to 10 | 1,224 | 16 | +0.0053 (0.0026) | 2.0 | 19% | +0.0139 (2.4) | -0.0039 (-0.5) | +0.007 / +0.004 |
| 11 and more | 1,958 | 15 | +0.0032 (0.0039) | 0.8 | 19% | +0.0040 (0.7) | +0.0021 (0.6) | +0.005 / +0.002 |

- Worst inside it: **rushing yards** (173 rows, +0.0618, t 4.5): we say 28%, the price 35%, it happens 45%.
- Where in the cell: 107 rows with the price 0.12 or more above us lose 0.163 each; 257 rows within 0.12 lose nothing.
- Eight cells pass the stability rule. Five are receptions cells, one is our band 0.20-0.35, one is rushing under 0.20.
  Existing entries already target those shapes (list below). Fewer than 7 games is the one with no entry of its own.
- **Part of the old gap is already fixed.** The season record was frozen for part of December. With today's formula on
  the games known at each write, the gap on 3,591 rows is 0.0070 instead of 0.0085 (difference -0.0015, t -1.3). The thin
  cell stays: 444 rows, +0.0336, t 2.9, both halves, 59% of the gap.

**Limits.** These are 65 players and 47 games. Five players hold about half of the cell's loss; leaving them out gives
+0.024 (t 2.5), leaving out ten +0.012 (t 1.1), which is harsh, since it removes the worst by design. The halves share due
days. No correction for 206 cells was made: this names where to look and proves nothing.

**Cuts that did not hold on both halves:** position, share of volume, recent over season share, missed last game,
opponent, hours to kickoff, week, rung over his median, spread of his games (steady players pass only on the rebuilt
chance). Home rows carry 78% of the gap
(+0.0144, t 3.1, both halves), short of the rule's concentration bar in one half; models4 tried home or away as an
addition and it did not help.

### What already targets each cell

| Cell | Entry that covers it |
|---|---|
| Receptions, any shape | weak3 per-stat recalibration; bp3 props-count-v1; algo2's rule (recal, temper) |
| Our chance too low or too spread | algo2's rule; weak3; models8's pooled recalibration |
| Recent role, teammates out or Questionable | bp2 props-role-v1, bp8 props-role-q-v1, inj-props-v1/v2 and their late versions |
| Line from a sportsbook or the game line | bp3 props-book-v1/v2 |
| News after the row | bp9 late-news worth; src4 Sleeper |
| **Few past games** | **none.** props-role-v1 speaks from 3 games, but with 3 to 6 games "last 3" and "season" are nearly the same, so it hardly moves |

## 2. Two readings for thin histories, neither registered

| Idea | Rule fixed first | Result |
|---|---|---|
| Weight recent games more, or scale by recent volume (12 variants) | choose on 2024, then t >= 2 on 2025 | **No.** Best on 2024 gained 0.00001 (t 0.03; 2,481 units); 2025 +0.0001 (t 0.6; 2,446). The strongest weighting is clearly worse (t -2.9, -4.0) |
| Add the previous season's games at a lower weight (9 variants) | choose on half of 2025, then t >= 2 on the other half **and** on 2026 weeks 6-12 | **Missed.** Chosen: last 16 games at weight 0.25. X +0.0035 (t 5.6; 1,160), C +0.0019 (**t 1.64**; 1,286), 2026 +0.0037 (t 3.5; 1,853) |

- One other variant (last 8 games at 0.25) clears all three samples. It was not the one chosen on X, so taking it now
  would be choosing after the answer.
- On the graded contracts the chosen variant speaks on 259 of 457 rows and gains +0.0035 (se 0.0071, t 0.5); the cell's gap
  goes from 0.048 to 0.044. The X half is slightly worse, C better.
- So most of the thin-history loss is not the missing season. It is players whose role just changed, which no box score,
  this season's or last, contains.
- The brief said to register one challenger if a stable, uncovered cell was found. The cell was found; no challenger
  earned an entry under the rule set for it, so none was entered. Waiting costs little: about 60 such rows a week are left
  this season, while in weeks 4 to 8 of a season nearly every player has 3 to 6 games.

## 3. props-inj-late2 (19:00:03Z; counts only)

| Slot | Rows | Changed | Graded |
|---|---|---|---|
| 12-25 | 73 | 20 | 0 |
| 12-26 | 69 | 9 | 0 |
| 12-27 | 268 | 67 | 0 |

The 12-27 slot writes at 16:08, 17:08 and 18:08Z. **0 graded is right, not a stall:** the 12-25 slot's rows fall due at
23:30Z on 12-27 and 03:15Z on 12-28, not at 18Z as the brief had it.

## 4. models8-exam-check, twice (19:00:03Z and 19:00:04Z)

Identical in every field, and the same hash as models9's read at 05:31Z (26851fb7...): units 79, built 75, priced 69. It
has not moved because the freezer's 11:09Z and 17:39Z turns found the exchange queue cooling off and froze nothing.

**A pace to watch (counts only):** since the freeze the gate has had 6 turns and 3 of them froze nothing: 79 units in about
1.5 days, near 55 a day. To 2027-02-16 that is about 2,800, and the gate's rule needs 2,850 to be decided then. Under that it
is extended by its own registered rule. No bar moves; fewer idle turns would settle it.

## 5. The KXGTEMP rows

- **Why the 12-27 row has no chance: timing.** One contract is open, so one row a day. The 12-27 row was written at
  00:08:18Z, before the 08:54Z deploy, and a day's row is never rewritten. The first row with it is due about 00:08Z on 12-28.
- **A real fault, found on the way.** Kalshi sends the "Hottest" contract as "greater than 0", the margin over the old
  record. Version 1 takes a strike first and asks whether 2026 is above 0 °C: 0.995 always. The rule text says "above the
  2025 value and 1.28 degrees Celsius".
- **Fix:** gtemp-ytd-v2 (register `2026-12-27-models10-gtemp-rule-line-forward`, alone in its commit before its code) reads the
  line from the rule text. On the figures printed at 19:00Z (2026 near 1.325, sd 0.021) it gives about 0.97; the price is
  0.98. Those figures were seen before the entry, and it says so. Version 1 is frozen, so it is unchanged and still written.
- The card's own words were right and do not change.

## 6. Retrospective: rounds 1 to 10

| Kind of upgrade | Entries, rounds 1-9 | Judged | Moved a judged score |
|---|---|---|---|
| Forward challengers (Weather: NWS blend, shifted voices, ensemble; Props: injury late, injury by team week; global temperature) | 6 | 0 | **0** |
| Descriptive and count reads | 4 | none by design | 0 |
| The pre-kickoff injury read (one count cell, one judged with an older entry) | 1 | 0 | 0 |
| Procedural entries (ties, no copied pick, write time, the gate's freeze and exam reader) | 6 | none by design | 0 |

- **No models round has moved a judged score, because none of its tests has been judged.** The first are due 2027-02-15.
- The one effect measured on history is a data repair: a current season record is worth about 0.0015 of the Props gap (t 1.3).
- **Track stop rule (15 rounds with no judged gain):** at the pace so far, round 15 comes before 2027-02-15, so the track
  will reach it with nothing judged either way. The integrator applies the rule; this is the plain state.

**Dropped from now on:**
1. New weightings of a player's own box scores (recency, trend, volume). Tried in models1, models4 and here; none helped.
2. Home, opponent or schedule factors added to the Props chance.
3. New entries on questions that settle once a year (version 2 above is a correction, not a new idea).
4. Re-reading a check whose rows have not changed.
5. Further recalibrations of our own chance: already under test in three entries.

**Kept:** data repairs, inputs our chance has never had, and checks of what a contract's rule really says.

## Upgrades (before and after)

1. **Our global temperature chance answers the right question.** Before: 0.995 for any year. After: version 2, against the
   rule's own line. The owner can now trust that this record will mean something when it is judged.
2. **Each Props row keeps its past-game count and average.** Before: only recoverable by rebuilding the player's history.
   After: `pastGames` and `pastAverage` on the row, so any later round or the engine can cut by them. No chance reads them.
3. **The Props gap has an address.** Before: "at the first row". After: thin histories, 62% of it, with its limits.
4. **Two ideas closed with figures**, so no later round repeats them blind.
5. **One check route counts all of it:** `mode=models9-check` adds version 2 and the thin rows a day.

Five, not ten: nothing else was new.

## Checks after the deploy (inside a window, cron secret)

- `mode=models9-gtemp`: `contracts[0].v1` now also holds `oursGtemp2` about 0.97 (0.95 to 0.985), `gtemp2Line` 1.28 and
  `gtemp2From` "rule"; `oursGtemp` stays 0.995.
- `mode=models9-check`, after the first 00Z crowd write that follows the deploy: that day's `gtemp` line has `rows` 1,
  `oursGtemp` 1, `oursGtemp2` 1. `propsPastGames` lists each day with `unstamped` equal to `rows` up to the deploy, then 0 on
  the first full day after it, and `thin` near 10% to 15% of `rows`.
- `mode=models5-check` after 23:30Z on 12-27: `late` slot 2026-12-25 `graded` above 0; 73 once the 03:15Z games are graded
  too (less any void). Counts only.

## Integrator steps

1. models10-a, then models10-b. No migration, no switch, no schedule, no new host.
2. **After algo4 is merged, apply `models10-fence.patch`** (two lines in algo1 and algo2 params, which were off limits here).
   Without it algo4's test "every registered challenger ... is in the fence" fails, because it does not know `oursGtemp2`.

## Tests

- `src/lib/models10/models10.test.ts` (6, via `scripts/models10-suite.test.mjs`). The first shows version 1's fault.
- Nine break-it changes, each caught. The 144 test files that touch the changed files, the register or the test ledger:
  1,373 pass and 0 fail on the normal clock, the same with the clock 120 days ahead. Narrow typecheck: exit 0.
- The personal-information grep: 0 hits. No dependency, workflow, schedule, migration or changelog.ts edit.

## Not verified

- Nothing of this round ran on the deployed server. Version 2 was run on constructed copies and on the live contract's shape.
- "About 0.97" is worked out from the route's printed figures; the kept 2025 mean itself was not printed.
- Players were matched by name and team to the committed season record, which ends in week 15; five rows had no match.
- That the thin-history loss is role change is inferred from where it sits; no news was read row by row.

## Rule slips

- While listing the export's row kinds, one props-gate exam row was printed, outcome included (one contract). Nothing was
  computed from it. Every later file had those rows removed before it was read.
- The worktree was first created inside the main checkout by a relative path and moved out within a minute.

## Owner questions

None.

## Next round, ranked

1. **Previous-season history, checked once more on fresh data** (G1): 2024 with 2023 behind it, the same variant and one rule
   fixed first. The 2023 file is not on this machine, so it needs a permitted read. If it passes, register before
   September 2027, when nearly every row is thin.
2. **Role change for thin histories** (G1): depth-chart or snap position as an input our chance has never had, from a source
   the site already reads.
3. **First rows where inj-props-v1 and v2 both speak**, after week 17's report (about 12-30).
4. **First gtemp rows** for both versions, from 12-28.
5. **The exam freezer's idle turns** (G4): half of them froze nothing, and at 55 units a day the gate lands just short of
   its 2,850. Find why the exchange queue is cooling off at those hours.

## Changelog lines

- fix: Our recorded chance on the yearly global temperature question now has a second version that uses the line in the contract's own rule (above 2025's figure and 1.28°C). The first version read the contract's 0 as a temperature. Neither is shown on a page.
- data: Each stored player line now keeps how many past games our chance was read from and their average. Lines read from 3 to 6 games hold about 62% of our gap to the price on the rows graded so far.
