# models11: prediction models, round 11 of 50 (2026-12-28), focus G1

Not advice; no orders, no sizing. No shown chance changes and no challenger was added. Built on main 4416add4, rebased onto 9eafbf6b (buys4).

## The answer

- **The data for a player's role is there, point in time, from files the site already reads.** Depth order and snap share
  cover 99% and 97% of the thin rows (3 to 6 past games), and the role had changed on 70% of them.
- **Moving our chance by that change did not earn a test against the price.** Fitted on 2025 and checked on 2026 weeks 6 to
  12 box scores, it improved log loss by 0.0018 a line (95% interval -0.0013 to 0.0049, t 1.43) where t 2 was asked for. By
  its own rule it stopped there: **the rows with prices were never scored**, and nothing runs in shadow.
- **Last season's games at a quarter weight help again, and miss the bar again.** 2024: Brier better by 0.0022 a line (0.0009
  to 0.0035, t 3.72). After the whole-register correction the p is 0.30, so it did not pass.
- **The thin-history shortfall is not a general fault of our formula.** On contracts it says 37% where 45% happens. On two
  seasons of box scores it says too much, not too little (by 3 points). So the contract figure comes from who gets listed,
  or from few players.
- **The exam freezer's idle turns are explained and fixed.** 3 of 7 turns met Kalshi's cool-off, read nothing and still cost
  six hours each. Such a turn now comes again in 30 minutes.

## What is new since models10

- models10 is live. New here: depth charts and snap shares joined to Props rows, the 2023 season, and the freezer's turn at 00:08Z.
- Not repeated: the first-row gap table (few new grades), Weather, the injury challengers' counts.

## 1. What the store and its files hold on role

`coverage.py`, counts only: it never reads an outcome, a price or a chance. Export of 19:00Z 12-27: 4,673 first rows, 39 more
unmatched. Files read once each from the nflverse release folder on github.com, which the site reads daily.

| | Thin, 3 to 6 games | 7 and more |
|---|---|---|
| Rows / players | 572 / 80 | 4,002 / 264 |
| Depth rank at the write and at 3+ stored games | **98.6%** | 99.8% |
| Snap share in 3+ stored games, newest known one included | **97.2%** | 99.8% |
| Targets and carries | 100% | 100% |
| Depth rank moved by 0.5 or more (up / down) | 47% (37% / 11%) | 20% (13% / 7%) |
| Newest snap share 0.10 or more from his mean | 48% | 40% |
| Role changed, either way | **69.9%** | 49.5% |

- **When each was public.** Depth charts: 370 dated snapshots since March, two a day of late; counted only when 24 hours old
  at the write. The file keeps every snapshot, so the past can be rebuilt at any time and the site need not store it. Snaps:
  a copy read on 12-07 at 19:31Z already held games that kicked off 18 hours earlier; counted from 72 hours.
- **Not held:** routes run (no file the site reads has them in season), and starts as such (depth rank 1 is the nearest).
- The site itself keeps only the newest depth chart, not the one at each stored game.

## 2. props-role-change-v1: DID NOT PASS

Registered before its script. Next-game volume as his mean volume times exp(b1 x depth ranks gained + b2 x log change of snap
share), fitted on box scores; the ratio then scales his past games in the site's own formula.

| Fitted on 2025 | n | b1, a depth rank gained | b2, log snap share |
|---|---|---|---|
| Carries, running backs | 1,045 | 0.222 | 0.263 |
| Carries, quarterbacks | 409 | 0.380 | 0.102 |
| Targets, 3 to 6 games | 1,603 | 0.025 | 0.297 |
| Targets, 7 or more games | 2,020 | 0.171 | 0.359 |

| The gate: 2026 weeks 6 to 12, 3 to 6 games | n | Log-loss gain (95% interval) | t |
|---|---|---|---|
| **All** | 2,226 (7 weeks) | **+0.0018 (-0.0013 to +0.0049)** | **1.43** |
| Rushing yards | 338 | +0.0039 (-0.0036 to +0.0115) | 1.27 |
| Receiving yards | 944 | +0.0007 (-0.0011 to +0.0026) | 0.99 |
| Receptions | 944 | +0.0021 (-0.0057 to +0.0099) | 0.66 |

- Role change does move volume in the expected direction. For chances on thin histories the effect is small: it moved the
  ratio by 5% or more on 48% of the units and gained almost nothing.
- **Against the price: not computed.** The registered rule forbids it once the gate fails, so those rows stay unread by any
  role input. A second specification would need a new entry and new rows.
- Intervals are by week here; the by-slate intervals belonged to the step that was not reached.

## 3. The previous season, once more: DID NOT PASS

One variant (last 16 games at weight 0.25), fixed by models10; 2024 with 2023 behind it, never scored before. Gain +0.00218 (0.0009
to 0.0035), t 3.72, 2,481 player-games, 13 weeks, p 0.003. It ranks 10th of the 708 cells in the whole-register
correction, adjusted p 0.30. The same variant gained in every sample so far: 2025 halves +0.0035 (t 5.6) and +0.0019 (t 1.6), 2026
weeks 6 to 12 +0.0037 (t 3.5), 2024 +0.0022 (t 3.7). The effect looks real and small; the entry's rule still says no. On real
contracts models10 measured +0.0035 with t 0.5.

## 4. Is the shortfall in the formula, or in who is listed?

`thin_bias.py`, registered as descriptive. Happened minus said, in points, over the ladder; 2025 weeks 6 to 18 and 2026 weeks 6 to 12.

| Past games | All | Role up | Flat | Role down |
|---|---|---|---|---|
| 3 to 6 | **-3.1** (-4.3 to -2.0), n 5,189 | -2.0 (-3.6 to -0.5), n 1,541 | -2.6, n 2,485 | -5.8 (-7.5 to -4.1), n 1,009 |
| 7 and more | -1.6 (-2.2 to -1.0), n 6,436 | +1.4 (+0.1 to +2.6), n 1,615 | -0.9, n 3,294 | **-6.7** (-8.2 to -5.2), n 1,406 |

- Contracts showed +8 on thin rows (models10); box scores show -3. A correction that raises every thin history would be wrong.
- The order down, flat, up holds everywhere, so role matters. **A role that shrank is where we say too much**, with short and
  long histories alike. That cell is new. props-role-v1 reaches part of it through his share of carries and targets; no
  running test reads depth or snaps.
- **Limits.** A player with a snap but no touch counts as zero here, while our history skips such games: that alone pushes these
  figures down, most for fringe players the exchange never lists. Rungs of one player are not independent. 12 cells were printed
  a group and none was corrected for.

## 5. The exam freezer's idle turns

| Turn (12-26 on, Z) | Result |
|---|---|
| 12-26 10:40, 16:41 | 28 and 26 units |
| 12-26 23:08 | Kalshi cooling off, nothing read |
| 12-27 05:11 | 25 units |
| 12-27 11:09, 17:39 | Kalshi cooling off, nothing read |
| 12-28 00:11 | 26 units |

- **Cause:** the step claims its six-hour turn before it asks Kalshi. When any reader has been refused, all Kalshi reads pause
  (15 minutes unless Kalshi names another time), so the freezer stops before its first request, and the turn is gone.
- **Whose refusal it was is not known.** `runs=graders` (01:33Z, 48 hours): the three graders 67 clean and 0 waits each, the
  freezer 3 clean and 3 waits. So it was not a grader; the stored notes do not name the reader.
- **Fix** (`src/lib/models11/gate-turn.ts`): a turn that met the wait before reading a single candle is given back and is due again in 30
  minutes. A turn that read anything is spent, as before. No unit, quote, rule or bar changes.
- **Pace, counts only:** 105 units after 7 turns, about 26 a working turn. At the old rate about 57 a day, near 3,000 by 2027-02-16
  against the 2,850 needed; with no idle turn about 100 a day, as far as games supply them.

## Expected answers against results

| Read | Expected | Result |
|---|---|---|
| Coverage | 85% to 95% depth, 90% snaps, 50% to 70% changed | better on coverage, 69.9% changed |
| Role-change gate | passes, gain 0.005 to 0.02 | **wrong:** 0.0018, t 1.43 |
| Previous season | passes | **wrong:** gain and t as expected, but the correction refuses it |
| Thin bias | thin within 2 points, role up above what we say | **wrong on both:** -3.1 and -2.0; right that the contract shortfall is not general |

## Milestone

**No registered challenger beats our current chance yet; none has been judged.** First Props look: 2027-01-08 (bp9), then 01-13.

## Upgrades (before and after)

1. **The props gate loses no more six-hour turns to a 15-minute pause.** The owner can expect its verdict on the planned date
   with less risk of an extension.
2. **Role data is known to be available, with its times.** Before: unknown. Any later version can use it with no new source.
3. **Two ideas have their answer**, one of them without spending the rows that hold prices.
4. **The thin-history weakness is re-read:** a blanket lift for thin histories would have made our chances worse.

Four, not ten. Skipped as low value: storing depth and snaps in the site (the files keep their own history), and any page change.

## Tests and checks

- `src/lib/models11/models11.test.ts` (5, via `scripts/models11-suite.test.mjs`): the collector's own claim statement and the give-back run
  on an in-memory database. Six break-it changes, each caught.
- `src/lib/weak4/crowd-wait.test.ts`: its text check of the freezer's wait follows the new wording; what it guards is unchanged.
- On this machine: the two changed test files, 9 pass and 0 fail on the normal clock and 120 days ahead; 144 of the 175 related
  files, 1,401 pass and 0 fail on the normal clock, then stopped to spare the machine.
- On GitHub Actions before the rebase (runs 52205543424 and 52208170924): typecheck, build and the full suite green on the normal
  clock and 120 days ahead. After the rebase CI runs the normal clock only; the hand-back gives that run.
- The personal-information grep: 0 hits. No migration, dependency, workflow, schedule, new host or changelog.ts edit.

## After the deploy (inside a database window, cron secret)

- `mode=models8-exam-check`: `freezer.notes`. After the next Kalshi wait the note ends "(nothing read; its turn comes again in 30
  minutes)", and the following freezer note comes 30 to 60 minutes later, not six hours. Units keep rising by about 26 a turn.
- Nothing else to switch or read.

## Not verified

- The give-back on the deployed server: it shows only when a turn next meets a wait.
- Which reader's refusal starts the pause.
- That fewer idle turns bring the gate to 2,850 in time; the number of games left also limits it.
- Why the contracts' thin rows happen more often than said: listing or luck. The next round's first item.
- The depth file's publish time: only the snapshot's own time is known, hence the 24-hour allowance.

## Rule slips

- The break-it runs kept a backup copy of a source file in the system temp folder instead of this round's scratch folder; it was
  removed when they ended. Nothing else.

## Owner questions

None.

## Re-ranked weaknesses and next round

1. **Does the thin-row shortfall repeat?** (G1) The same cell on rows graded after this round only, one rule fixed first. If it
   does not repeat, models10's 62% was mostly luck on few players and the track should stop working on it.
2. **Roles that shrank** (G1): we say 6 to 7 points too much on box scores. Register a one-sided correction for them on rows
   not yet graded; it was found after looking, so only new rows can test it.
3. **First rows where inj-props-v1 and v2 both speak**, after week 17's report (about 12-30).
4. **First global-temperature rows** for both versions, from 12-28.
5. **Previous-season history for the 2027 season:** a forward entry would need its own reason, since this rule gave none.

## Changelog lines

- fix: The step that collects quotes for our big Props test no longer loses a six-hour turn when Kalshi asks us to wait a few minutes; it tries again after 30 minutes. Three of its last seven turns had been lost that way.
- model: We tested moving our Props chance when a player's depth-chart place or snap share changes. On past box scores the gain was too small to tell from chance, so nothing changes and it was not tried against prices.
- model: Adding last season's games to short player histories helped a little on 2024 box scores, but not enough to pass once every test we have run is counted. Our Props chance stays as it is.
- data: On two seasons of box scores our Props formula says slightly too much for players with few past games, not too little, so the shortfall seen on listed contracts is not a general fault of the formula.
