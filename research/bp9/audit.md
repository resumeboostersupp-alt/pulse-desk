# bp9 audit: beat the price, round 9 of 40 (2026-12-27), focus G1

Notes and scripts: `research/bp9/news_worth.py` (definitions fixed in its header before its first run; output
`research/bp9/news-worth.json`). Code: `src/lib/bp9/` (the late-news cell, the practice status writer, the read-only
check), the blend bulletin's warm job in `src/lib/feed-warm.server.ts` and `src/lib/bp5/`. Migration 0359. Tests:
`src/lib/bp9/bp9.test.ts` and `src/lib/bp9/late.test.ts` via `scripts/bp9-suite.test.mjs`.

## What is new since bp8

- The blend bulletin (NBM) reader's delay is explained and fixed: it was switched on and never asked (item 1).
- First forward reading across the game-day inactives, with every stored version of ours beside the price (item 2).
- First figure for what the news after our scored Props row is worth, from price moves on 2,466 contracts (item 3).
- A registered cell that measures the same thing on settlements (item 3).
- The injury report's practice words are kept from now on (item 4), and one statement of bp8's audit is corrected.
- Not repeated: the scoreboard's Brier tables (last read by an earlier round, 01:00Z 12-27).

## Live readouts

Read-only routes with the cron secret, `date -u` before each call. The 18:01Z copies were taken by the integrator.

| Time (Z, 12-27) | Route | Readout |
|---|---|---|
| 18:01 | bp5-check | switch on since 01:33:25Z, tried null, readAt null, stations []; Weather rows of 12-27: 84, none with an NBM voice; reason "off until the dry read" although the switch was on. |
| 18:01 | bp7-check | inactives 194 rows, report 614. Across: mean price move +0.0017, mean absolute 0.0131, 10 moved 5c or more, our chance's mean absolute move 0. |
| 18:01 | bp8-check | 383 Props rows, 57 stamped and spoke, 2 touched (3.5%; bp8 expected 8% to 20% on a game week: a small partial day), touchedBelowV1 0, untouchedDifferFromV1 0. |
| 18:30-18:31 | bp5-check, bp7-check, bp8-check | read by this round: unchanged from 18:01Z on every figure above (still never asked; no further inactives row). |

## Item 1: the NBM reader was on and never asked

**Cause.** The feeds warm lane starts a job only when its newest stamp is a day old, and it read the "off" marker's
time as a stamp. The marker had been written at 21:08Z on 12-26; the switch went on at 01:33Z on 12-27; so the first
read would have come near 21Z on 12-27 instead of the registered "first warm step at or after 14:30Z", and each later read
would have stayed in the evening, after the 15-16Z Weather write that uses it. The rows kept the marker's words.

**Fix.** A warm job may now carry its own due rule; when it has one, that rule alone decides. The bulletin's rule is the
registered one (at most once a UTC day, first step at or after 14:30Z, a refusal pauses it). An "off" marker no longer
counts as a read. With the switch on and nothing read, a row says "switched on; no bulletin read yet (read once a day from
14:30Z)"; after a failed attempt it gives that attempt's time. Reproduced first: two tests written against the old
code both failed, and pass now. nbm-centre-v1's frozen rule, inputs and register entry are untouched, so no amendment.

**The other warm jobs with an "off" marker:**

| Job | Marker shares its job with | Longest wait after switching on |
|---|---|---|
| bp5 NBM | nothing (one daily key) | about a day, and at the wrong hour: fixed |
| etherscan | a 30-minute key | 30 min |
| sources4 | keys of 1 h or less | 30-60 min |
| sources5 | a 2 h key | 2 h |
| src1 | a 2 h key | 2 h |
| src2 | a retired reader | no reader left to delay |

Only the NBM job was materially delayed; the others are left as they are. Read from the code, not timed live.

## Item 2: can our chance move after inactives?

**No, and 0 is by design.** The shown chance reads only the player's season record. No declared source the site reads
carries game-day inactives in time:

- nflverse's injuries file: rewritten about 07Z; the site's extra read is 90 to 125 minutes before the day's first
  kickoff, before inactives, and the file carries the clubs' injury reports, not inactives;
- Sleeper's players file: at most one read a day by Sleeper's own documentation; its forward test is already registered;
- sportsbook pairs: stop 2 hours before kickoff;
- nfl.com: its terms bar it (bp8); ESPN refuses the site.

So nothing was built. The stored rows also show which versions move between the last crowd row before 16:30Z and the
inactives write (12-27 early slate; a move is 0.005 or more; no settlement read):

| Our stored version | Contracts with both | Moved | Largest move |
|---|---|---|---|
| shown chance | 173 | 0 | 0 |
| inj-props-v2 | 168 | 0 | 0 |
| props-role-v1 | 169 | 0 | 0 |
| props-role-q-v1 | 167 | 0 | 0 |
| props-book-v1 | 169 | 21 | 0.35 |

props-book-v1 moved because a sportsbook line was read between the two writes (at 13-16Z), not because of inactives.
11 of the 21 moves went toward the exchange price and 10 away (7 of the 9 moves of 0.10 or more went toward it); the
largest are players going from "game line only" to a sportsbook line. That describes a registered version still waiting
for its judge date; it is not a verdict.

## Item 3: what the news after our scored row is worth

If the later price is fair, the expected Brier gain of knowing everything the price learned between two writes is the
mean squared price move. No grade was read. Export of 18:07Z 12-27, first crowd row as scored:

| Span | Contracts | Kickoff days | Mean squared move | se by day | Share of the 0.0085 gap |
|---|---|---|---|---|---|
| first row to last row before kickoff | 2,466 | 20 | 0.00146 | 0.00013 | 17% |
| the last day only | 1,669 | 17 | 0.00040 | 0.00005 | 5% |
| first row to the inactives write | 180 | 1 | 0.00169 | none (one day) | 20% |
| across the inactives | 182 | 1 | 0.00034 | none (one day) | 4% |

**Reading:** news after the scored row looks worth about a sixth of our gap, and inactives about a twenty-fifth. Most
of the gap is already there when the row is written. This rests on the price being fair and, for inactives, on one
early slate. (This count finds 5 contracts moving 5c across inactives where bp7-check says 10: it compares with the
last stored row at least 90 minutes before kickoff, bp7-check with that UTC day's crowd row.)

**Registered, alone in its commit, before the cell's code:** `2026-12-27-bp9-props-late-news-worth-forward`. Per
contract: our gap to the price at the inactives write minus our gap at the scored first row, on settlements. Rows from
19:30Z 12-27 on, so the slate whose price moves were seen is left out. One-sided 0.025, O'Brien-Fleming, looks on
2027-01-08 (450 units), 2027-01-15 (900) and 2027-02-17 (final); hash c524b5983af8ece6; no props gate exam unit.

EXPECTED ANSWER (written in the entry first): CONTINUE at both interim looks; DID NOT PASS at the final look, mean d
between 0 and +0.004 (centre +0.0016), t between 0.5 and 2.0; about one chance in three that it passes.

What it decides: a pass with a mean of 0.0021 or more (a quarter of the gap) says Props news is a binding limit and a
licensed source may be put to the owner with a figure. Anything else says it is not worth asking about.

## Item 4: the practice status

bp8 wrote that the stored report drops the practice status. **Not quite:** the stored copy already carries it, but
each read overwrites the last and the day trail drops older weeks, so what was known at a given write was lost.
Migration 0359 adds `nfl_practice_status`: one row per change of a player's practice word (Full, Limited, DNP) or game
status, with the first and last read times. It is written by the NFL injury step from the copy already read: no new
host, no new request. No page and no chance reads it. History starts at the first new report read after the deploy; a failed write is
retried only at the next report read (about 6 hours).

## Milestone

**No registered challenger beats our current chance yet.** No entry has reached its judge date.

| Group | Ours | Price | Gap | t | First judge date |
|---|---|---|---|---|---|
| Props (3,596 rows, 15 days) | 0.2173 | 0.2089 | +0.0085 | 2.58 | 2027-01-13 (props-role-q-v1, first look); the others 2027-02-16 |
| Weather (1,057 rows, 27 days) | 0.1223 | 0.0992 | +0.0231 | 4.80 | 2027-03-01; nbm-centre-v1 2027-03-15 |
| Climate (30 rows) | 0.1189 | 0.0640 | +0.0549 | too few | none |

Lower is better. Figures from bp-scoreboard at 01:00Z 12-27.

## Upgrades (each with before and after)

1. **The NBM reader runs at its registered hour.** Before: switched on, never asked, first read due near 21Z. After: asked
   at the first feeds step from 14:30Z each day. What the owner can now trust: switching it on takes effect the same
   day, before that afternoon's Weather write.
2. **Rows say the true reason the NBM voice is missing.** Before: "off until the dry read" with the switch on. After: the
   switch's real state and the last attempt. What the owner can now trust: a missing voice names its actual cause.
3. **Inactives and our chance has an answer.** Before: 0 movement, cause open. After: by design, with no usable source
   among those read. What the owner can now trust: the 0 is not a broken step.
4. **Props news has a price tag.** Before: ranked first with no figure. After: about 17% of the gap, inactives about 4%,
   if the price is fair. What the owner can now do: hold off paying for a news feed until a result says otherwise.
5. **That price tag will be tested on settlements.** Before: no entry. After: a sequential entry with a first look on
   2027-01-08. What the owner can now trust: the paid-feed question comes back only with a judged figure.
6. **Practice words are kept.** Before: overwritten every few hours. After: one row per change with its read times. What
   the owner can now trust: a later version can use exactly what was known when each row was written.
7. **One check route.** `mode=bp9-check` shows items 1 to 4 and selects no settlement before a checkpoint (tested on its
   own queries).

Seven, not ten: these are the ones that are new. Skipped as low value: due rules for the other switched jobs (30 minutes to 2
hours); a change to props-book-v1 (registered, frozen); any page change (no figure's meaning changed).

## Check route and switches (after deploy, inside a window)

- `/api/jobs?mode=bp5-check`: after the first feeds step at or after 14:30Z, `nbm.mode` on, `tried` and `readAt` set, seven stations; the next 15-16Z
  Weather write has `nbm` above 0. Before that hour the reason reads "switched on; no bulletin read yet (read once a day
  from 14:30Z)". If the old build reads first on the evening of 12-27, the next read is 12-28 after 14:30Z.
- `/api/jobs?mode=bp9-check`: `nbm.dueNow` false except between 14:30Z and that day's read; `lateNews.checkpointDue` null
  and `cell` null until 2027-01-08; `lateNews.units` above 0 once an inactives row is written after 19:30Z 12-27;
  `across.ours.moved` 0; `practice` an empty list until the next new injury report read, then rows for the current week.
- No new switch. Migration 0359 (additive; 0358 is e2e12's).

## Owner questions

None that block. For information: the default stays "leave inactives unread" (bp8 question 1) until the late-news
entry is judged.

## What is not verified

- Nothing of bp9-b has run on the deployed server; the NBM read at 14:30Z is shown by tests on an in-memory database.
- What an across-inactives move is worth rests on one early slate (182 contracts, one day), so it has no error bar.
- The mean-squared-move figures assume the later price is fair. The registered entry exists to test that.
- The 900 to 1,700 units expected by 2027-02-16 is a guess from one slate and the playoff schedule.
- The other warm jobs' waits are read from the code, not timed.

## Re-ranked weaknesses (G1 first)

1. **The gap at the scored row itself** (new first): about five sixths of the Props gap is there before any later news,
   if the price is fair. Role, usage and calibration, not timing.
2. **Weather centre miss** (bp8 rank 7, up): the widest gap with many rows; its best new voice was not being read until
   this fix.
3. **Props role blindness** (bp8 rank 4): props-role-v1 (2027-02-16) and q-v1 (first look 2027-01-13).
4. **Our chance reads no news** (bp8 rank 1, down): worth about a sixth of the gap; now registered.
5. **Questionable starters read as playing** (bp8 rank 3): touched rows were 2 of 57 on the first partial day.
6. **No official inactives source** (bp8 rank 2, down): about 4% of the gap on one slate; blocked by terms.
7. Practice status not usable yet (bp8 rank 5, eased): stored from the deploy on.
8. Props proof slow (bp8 rank 6, eased): two entries now have checkpoints.
9. Challengers that do not write; the Props grading backlog; Props over-spread (unchanged).

## Ranked next round

1. **Split the gap at the scored row** (G1, weakness 1): by stat, role change and lead time on the first crowd rows, to
   name the one input that explains most of it; register what follows.
2. **First NBM days** (G1, weakness 2): bp5-check after two 14:30Z reads; seven stations and the centre's silent reasons.
3. **Touched share of props-role-q-v1** (G4) on a full game week against 8% to 20%; if it stays near 3.5%, its first look
   on 2027-01-13 will be short of its 150 units.
4. **Sit rate by practice word** (G1, weakness 7) on 2024-25 halves, for a later registered version.
5. **bp9-check** after the late 12-27 slate: units, price moves, practice rows.

## Tests and checks

- `src/lib/bp9/bp9.test.ts` (7) and `src/lib/bp9/late.test.ts` (7), plus one assertion in `src/lib/nfl-injury.server.test.ts`.
  The two NBM tests were run first against the old code and failed; they pass now.
- Eight break-it changes (the sign of d, the 6-hour rule, first against newest crowd row, settlements read early, the
  checkpoint's date, an old copy overwriting, a status-only change dropped, the writer unhooked): each fails a test. Two
  of them passed at first, so the tests were tightened.
- Related tests: 104 files (every one that touches the warm lane, the register, the ledger, the injury step or the job
  lanes), 972 pass and 0 fail on the normal clock and the same with the clock 120 days ahead.
- narrow-tsc on the 15 changed files: exit 0. The personal-information grep: 0 hits.
- No dependency, workflow, schedule, package.json or changelog.ts edit; no algo, e2e12 or props-gate file.

## Changelog lines

- fix: The National Blend of Models reader for the Weather page now runs at its set hour (from 14:30 UTC each day). It had been switched on but was still waiting on its old "off" stamp, so no bulletin had been read.
- data: The NFL injury report's practice words (full, limited, did not practise) are now kept with the time each was read, one row per change. No chance uses them yet.
- model: A new forward test measures how much of our Props gap to the price comes from news after our scored row is written. It is read only at checkpoints fixed in advance (first 2027-01-08) and changes no shown chance.
