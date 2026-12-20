# nfl2 — NFL data and insights audit (2026-12-20)

Owner's ask: "some of the data on the nfl side was inaccurate". Every NFL figure the site shows was checked against
nflverse's release files (the only allowed NFL source since ESPN refused the site on 2026-12-08), and where possible
against the second stored source: the ESPN-built season file of 2026-12-01 (weeks 1-12, 179 games). No request was
made to ESPN or any refused host. Offline scripts: `research/nfl2/check-desk.mjs` (desk code on saved nflverse files),
`research/nfl2/rescore.mjs` (projection re-score). Failing-first logs: `a-failing-first.log`, `b-failing-first.log`.

## Findings

| # | Figure | What was wrong | Rows | Cause | Fix | Test (failing first) |
|---|---|---|---|---|---|---|
| 1 | Box scores behind projections, props context, defence-vs-position | Stopped at week 12 | 32 finished games missing (179 of 211) | `scripts/nfl-build.mjs` read ESPN, which refuses the site; last build 2026-12-01 | Builder rewritten on nflverse (schedule, player week stats, play-by-play for red-zone, weekly roster); daily `nfl-season.yml` stores it through `/api/jobs?snapshot=nfl-season`; site reads the newer of DB copy and built-in file; old game ids kept (`id` = ESPN id, `gameId` = nflverse) and games a new build drops are kept | `scripts/nfl-season-lib.test.mjs` (2 of 8 failed on old code) |
| 2 | Players on reserve lists | Projected as if they would play | 104 RB/WR/TE on IR/PUP/NFI this week | Old `rosterTeam` (670) included reserve and practice squad | `rosterTeam` = active/inactive only (429); `reserve` list shown and left out of picks, flagged as missing when projection ≥ 6 | same file |
| 3 | Team of traded players | Counted for the old team | 5 (e.g. Duvernay ARI→BAL, Dobbins DEN→JAX) | Stale roster file | Newest weekly roster week | same file |
| 4 | Indoor flag (weather chips, weather rules) | Wrong in 22 of 179 games | 22 | ESPN venue flag: SoFi treated as outdoor, retractable roofs ignored | nflverse `roof` (dome or closed = indoor) | same file |
| 5 | Game spread / total in the season file | Differed from closing line | spread 37 (mean 0.2 pt, 3 ≥1.5, 2 sign flips near pick'em), total 32 | ESPN pickcenter line, not the close | nflverse closing `spread_line` / `total_line` | same file |
| 6 | Player red-zone lines | Small mismatches | rz 62, rz TD 4, targets 14 of 3,450 lines | Different counting (two-point tries, no-plays) | Counted from play-by-play: run/pass plays inside the 20, excluding two-point tries, interceptions, no-play | same file |
| 7 | Injury status | No date or source shown | every row | Not stored on screen | "since <day> · <source>" under each status (report week via nflverse, or reserve list via weekly roster) | `src/lib/nfl2-injury.test.ts` |
| 8 | Missing box scores going unnoticed | No alarm | — | No check | Daily health item `nfl-season`: red when a finished game is more than 2 days missing | `src/lib/nfl-season-health.test.ts` |
| 9 | NFL top-scorer record | Not graded since 2026-12-08 | ~90 rows past due | Grader read ESPN box scores; removed when ESPN refused | `gradeTopRow` grades from the season record by the old rule (most points at the position in that game; tie = hit; no touch = miss); ESPN-id and nflverse-id rows both join | `src/lib/nfl2-audit.test.ts`, `models-regression.test.ts` (L6 updated) |
| 10 | Props Book cell | A line read hours ago looked current | any line older than 1 h (writing stops 2 h before kickoff) | No age shown | `bookAge()` text "read N h ago" / "time not stored"; hover shows the read time; "no line" kept where none is stored | `src/lib/nfl2-props.test.ts` |
| 11 | Travel chip text "kickoff H:00 on X's body clock" | One hour early in daylight-time weeks (1-8) | every fired chip Sep to early Nov | `localHour` uses the standard offset | `clockHour()` for the words only; `fired` (registered rule) unchanged — no kickoff slot crosses its 14:00 bar either way | `src/lib/nfl2-audit.test.ts` |

## Checked and found right

- Scores, weeks, teams: 0 of 179 differ between ESPN file and nflverse.
- Standings: 32 teams, 0 wrong (desk W-L-T vs direct count of final scores).
- Kickoff days and time zones: 0 kickoffs fall off their Eastern day; the 38 "date" differences are the old file using the UTC day by design. Kickoffs now stored as ISO (`easternToUtc`, DST-aware).
- Team abbreviations LA/LAR, WAS/WSH, JAX/JAC: maps in props-book-line.ts, props.functions.ts, props-context.ts, nfl-data.ts (KALSHI_ALIAS), dfs.ts, nfl-props-context.ts are consistent; season file keeps LAR/WSH and the builder maps nflverse LA/WAS. No bug found.
- Positions: 2 of 844 differ (nflverse newest roster row now used).
- Depth charts (nflverse 2026-12-20 snapshot): QB1 matches the last passer for 29 of 32 teams; the 3 others are explained (IND name suffix "Sr."; MIA Willis listed QB1 while McCord started; NO Shough listed QB1 while Rattler started, Shough on report "Out").

## Not fixed (reported)

- **Starting QB in `games.csv`**: fixed in the nfl2-qb follow-up (see below).
- **nfl-injury 55/55 voids**: green1 (bbabaeb1, live) already reclassified "not a case"/"qb" rows; daily health shows kind-nfl-injury-benefit green. The actual split is only on the gated page, so not verified from this Mac. Offline estimate for week 14: ~38 rows written, ~7 true new absences.
- Other builders' files: none needed a change.

## Item 5 — projection model re-scored on the complete season (description only)

`scoreSeason` (each week scored from earlier weeks only), weeks 5 onward. Best-in-game hit = the model's top pick at a position was the top scorer in that game.

| Data | Weeks | Cases | Best variant | Miss (pts) | RB | WR | TE |
|---|---|---|---|---|---|---|---|
| Old ESPN file | 5-12 | 1,693 | expected-touchdowns | 4.375 | 58/111 (52%) | 46/115 (40%) | 56/108 (52%) |
| nflverse | 5-12 | 1,723 | expected-touchdowns | 4.323 | 58/111 | 47/115 | 56/108 |
| nflverse | 13-15 only | 527 | expected-touchdowns | 3.982 | 15/32 (47%) | 9/32 (28%) | 14/32 (44%) |
| nflverse | 5-15 | 2,250 | expected-touchdowns | 4.243 | 73/143 (51%) | 56/147 (38%) | 70/140 (50%) |

Random pick: RB 23%, WR 15%, TE 26%. How the weeks 13-15 gap changed it: the ranking of variants is unchanged
(expected-touchdowns best before and after; season-average second). The data source change alone moved weeks 5-12
by little (miss 4.375 → 4.323, +1 WR hit). The three added weeks have smaller misses (3.98) but lower best-in-game
rates for WR (28%) and TE (44%) on only 32 games each, so the full-season WR rate fell from 40% to 38% and RB/TE
from 52% to 51%/50%. N=32 per position for the new weeks is far too small to call a change. Nothing was re-tuned.

## Item 4 — CLV, calibration and hit rate vs implied price

Not built in this run (see hand-back). It needs stored Odds API closing lines joined to graded prop/game rows and a
register entry written before any scoring; the stored lines exist (props-book collector, `BookLine.at`) but the join
and the registered claim were not reached. Until then every lean reads as it does today (no proven-edge claim is added).

## nfl2-qb follow-up: starting quarterbacks (owner 2026-12-20: "Yes, amend and fix")

Register amendment `2026-12-20-nfl2-qb-starter-from-play-by-play`, committed alone before any code changed.

| Figure | What was wrong | Rows | Cause | Fix | Test (failing first: `qb-failing-first.log`) |
|---|---|---|---|---|---|
| Quarterback of a finished game (desk `lastQb`, `qbChange`; model `qbGap`; anchored −1.5 chip) | Schedule names a QB who was not the main passer | 20 of 422 played sides; 12 named QBs threw no pass | `games.csv` home_qb_id/away_qb_id is the expected starter, not who played | Main passer in nflverse play-by-play (most pass attempts, not sacks or two-point tries; tie to the first dropback), carried as `games[].qb.*.gsis` in the season record; `walk()` uses it for finished games; games not yet played keep the registered input | `src/lib/nfl2-qb.test.ts` (real side 2026_12_NE_LAC NE: Maye named, DeVito played), `scripts/nfl-season-lib.test.mjs` (tie rule, committed file) |

Effect on the quarterback-change flag: it differs from the schedule-only reading in 22 games (23 sides), weeks 2–14,
none in week 15. (An earlier count of 10 games used the weekly player statistics and the current game's named starter;
the play-by-play count supersedes it.) The forward records start in week 14; two of their games are affected.

Effect on the recorded results, described only (`research/nfl2/qb-effect.mjs`: the desk's own code run as before each
week's first kickoff, closing moneyline as the market, no weather, so a reconstruction, not the stored rows):

| Game | Flag (recorded → corrected) | Model home chance | Anchored home chance | Market | Result |
|---|---|---|---|---|---|
| 2026_14_ATL_CLE | ATL change: yes → no (Dalton also passed most in week 13) | 0.731 → 0.682 | 0.669 → 0.627 | 0.627 | home won |
| 2026_14_HOU_WAS | WAS change: no → yes (Mariota week 13, Daniels week 14) | 0.469 → 0.413 | 0.405 → 0.363 | 0.405 | home won |

Over the 18 forward games with a result (weeks 14–15): model mean log loss 0.5284 recorded reading vs 0.5394
corrected; anchored 0.4834 vs 0.4931. In both affected games the wrong flag happened to lean toward the winner. Two
games say nothing about either reading. Recorded rows stay graded as recorded; nothing was re-tuned.
