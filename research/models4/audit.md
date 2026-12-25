# models4: prediction models audit, round 4 of 40 (2026-12-25)

Owner, 2026-12-25: "Let's focus on what's not improved yet". Gap G1 first (our forecasts trail the price), then G2 (buy
records graded right) and G4 (figures correct end to end); G3 (UI/UX) last.

- Brief: models4-brief.md, focus-1225.md (with its two updates), models1-brief.md.
- Branch builder/models4, cut from origin/main b95451bd (models3-a changelog), after models3 merged at 10:17Z; rebased onto
  1750e139 (audit22-a changelog) as builder/models4-r2.
- Not advice: no orders, no sizing.

## Reads

| What | When | Notes |
|---|---|---|
| The whole `estimates` table, through `/api/jobs?backup=page&table=estimates` (read-only, cron secret) | 2026-12-25 08:30:10Z to 08:31:13Z, database window, `date -u` checked first | 19 pages, 92,574 rows, ids up to 705,782; kept outside the repository |
| `/api/version` | 08:31Z and 10:26Z | f4c6b5ea at 08:31Z; b95451bd (models3) at 10:26Z |
| `GET /api/jobs?mode=models3-check` (models3's read-only check) | 10:30:10Z, database window | the tie void's dry plan, buy grade sessions, spark and swing misses with the collector's own notes |
| `GET /api/bets14?mode=challengers&dry=1` (counts only) | 10:36:22Z, database window | the challengers' row counts |
| The committed code on origin/main | | |

Not done: no outside host and no refused host was asked; no browser; nothing written to the store; no workflow started.
No registered challenger's outcome was read (weak3, weak4, weak7, models1, models2 and models3 rows are counted only).
The tie void's write run (models3 route 1 with write=1) is the integrator's: only its dry plan was read.

## Registrations (models4-a, commit dd5fa300 at 10:17Z, 963fec98 after the rebase, before any figure or code they name)

1. **`2026-12-25-models4-weather-obs-trail-read`** (descriptive). Every Weather crowd row stores its station's stored
   METAR read with today's reports (`obsTrail`, wx-obs-trail-v1), from the one METAR answer the Weather tab already
   fetches; then one measurement fixed now: the 3-hour temperature trend before the read, on the about-00Z high-station
   rows, against the target day's centre miss of our own stored chance.
   - **Expected answer, written first: (1) the trail on at least 90% of rows of stations with a stored read, temps on at
     least 90% of those with reports, none stamped after the write; (2) no usable relation, |r| below 0.15.** A model
     version is registered only if |r| is at least 0.2 with both date-halves of the same sign. Read 2027-01-20.
2. **`2026-12-25-models4-props-current-record-read`** (descriptive). The Props gap re-read on rows our chance was
   written from a current season record (`throughWeek` stored, `seasonMissing` 0), with receptions' fitted slope.
   - **Expected answer, written first: ours still trails the price there, by 0.002 to 0.008 (not closed); receptions'
     slope above 0.5.** Read 2027-01-12; under 600 rows on 3 due days, TOO FEW TO TELL, read again 2027-02-15.
   - Disclosure: the in-sample figures behind the expected answer (upgrade 2 below) were computed before the entry.

Each has its test-ledger row. Nothing is scored. No older entry was re-scored, no verdict or bar moved, no frozen record
edited. No model version is registered this round: no price-free addition helped on held-out halves (upgrade 2).

## Score table update (stored rows only; models1's scoring)

| Group | Rows with ours | Due days | Brier ours | Brier price | Brier base rate | Ours minus price (t) | RES ours / price |
|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | **0.2089** | 0.2458 | +0.0085 (2.6) | 0.0299 / **0.0383** |
| Weather | **996** (was 980) | 25 | **0.1233** (was 0.1228) | **0.1000** | 0.1382 | **+0.0233 (4.4)** | 0.0179 / **0.0384** |
| NFL "likelier team" (the line's chance) | 50 graded, 1 a tie (void plan ready, not yet written) | 14 | (line) 0.2254 | | 0.2446 | | |

New this round (in-sample, descriptive, Props):

| Props cut | Rows | Ours minus price (t by due day) |
|---|---|---|
| due before 12-12 (season record at most a week old) | 1,327 | +0.0064 (2.5) |
| due 12-12 on (season record frozen at week 12) | 2,269 | +0.0097 (1.8) |
| receptions (KXNFLREC), due 12-12 on | 456 | ours 0.2658, price 0.2392; logistic slope on logit(ours) 0.17 |
| the price 120 h before the close against 66 h (1,567 contracts with two writes 12 h apart) | 1,567 | the price gains 0.0023 (1.6); ours behind the early price by 0.0092 (1.9) |
| the exchange's own quote 36 h against 2.5 h before kickoff (352 contracts with sportsbook rows) | 352 | late gain 0.0024 (2.4) |

## Upgrades (5; honestly fewer than 10)

"Before" for upgrade 1 is research/models4/failing-first.log: the round's test file on main's files with only
src/lib/models4/ added; 3 of its 4 tests then fail (the wiring), all 5 pass on the branch.

| # | Kind | Gap | What the owner can now do or trust | Before | After |
|---|---|---|---|---|---|
| 1 | data | G1 (Weather centre) | The observation-trend idea models3 could not test can be measured on stored rows from the next ledger run | kv weather-live:metar kept only the latest METAR read (models3 W11); no row held the day's observations | `metarDay` keeps today's reports as `temps` [minutes after the climate day's start, F] (newest 36) in the same stored section, from the same one request; each Weather crowd row stores `obsTrail` {v, at, ageMin, dayStart, highF, highAt, latestF, latestAt, reports, temps} or `obsTrailWhy`; nothing read after the write; the Weather tab's live view leaves `temps` out (no heavier page); no chance changes |
| 2 | data | G1 (Props resolution) | Why our Props chance trails the price, decided from rows, so the next try aims at the right cause | "Props loses on late news" | (a) the scored record is mostly our model on a frozen record: 1,207 of 1,242 repeat player-threshold pairs due 12-13 on carried an identical chance; gap 0.0064 with a current record against 0.0097 frozen. (b) Late news is the minority: the price is already 0.0092 ahead about 120 h before the close and gains 0.0023 to 0.0024 after. (c) No price-free addition helped on held-out halves (games split by a hash): home or away -0.0013 over a plain refit, opponent defence rank +0.0008, the last-three usage trend -0.0023, the strikes listed at the write +0.0007 (the ladder looked like +0.0042 only when strikes listed after the write were let in: look-ahead, rejected). Registered: the current-record re-read with its expected answer (registration 2) |
| 3 | data | G2, G4 | Why the Explosive board's forward record is not counting sessions, and the record now says why each session holds fewer names (patch for the explosive track) | models3: "held under 60 names on 12-15, 12-22, 12-23" | of 6 graded board-v2 sessions, **0 count**: the registered rule needs 80% of the 150-name shortlist charted (120), and the board charts 98 to 111 on ordinary sessions and 47 to 52 on the short ones; only 12-24 (142) clears it so far. At this rate the entry's 60 counted sessions are not reached before 2027-12-31 (TOO FEW TO TELL). By code, a record is written short of its shortlist either when the chart cursor ran through with failures or when a Yahoo refusal on record (this step's or another reader's, honoured for a day) ended the charts early; the record kept neither. `models4-explosive-record-why.patch` stores `failed` and `chartsNote` with each record (the count rule still reads only `charted`); 2 of 9 tests fail without it |
| 4 | data | G2 | Why the Swing ranking record (swing2-top20-day) skipped 12-16, 12-17 and 12-23 | "cause not proven" (models3 W9) | the collector's own notes (models3-check, 10:30Z): each of the three runs read all 60 charts and then "0 of 60 read stocks qualify", so the list was empty and no record is written by rule; all three ran after 00:00Z (00:03Z, 01:32Z, 00:08Z five-family lists). Which qualify test failed is not kept: `models4-swing2-why.patch` adds the reasons with counts to the run's note ("not qualified: under $20M a day 60"); 1 of 7 tests fails without it. The likely cause (charts without the session's own bar, so its volume is unknown and the 20-session dollar volume fails) is reproduced in that test, not proven live |
| 5 | data | G1, G2 | One read-only route for this round's counts after the deploy | none | `GET /api/jobs?mode=models4-check` (cron secret, database window): the trail rows by write day (with trail, with temps) and the silent ones by reason, the current-record Props rows by due day (written and graded counts only), the Explosive records' shortlist, charted, failed, chartsNote and whether the 80% rule lets each count. Writes nothing (test) |

## Weaknesses found (fixed or not, and why)

| # | Model | Weakness | Evidence | Status |
|---|---|---|---|---|
| W1 | Props "ours" | Most of the scored record was written from a season record frozen at week 12: identical chances game after game | 1,207 of 1,242 repeat pairs due 12-13 on | the record is current since 12-20 (integrator) and the card names missing games (models2); **registered re-read** on current-record rows (registration 2); the old rows stay as scored |
| W2 | Props "ours" | Receptions chances near flat on the frozen record (slope 0.17; 0.60 before) | 456 and 278 rows | not a new version: weak3's per-stat recalibration is already the registered try; re-read in registration 2 |
| W3 | Props "ours" | Behind the price by 0.0064 even with a current record; the lead is there 120 h out | upgrade 2 | not fixable from stored price-free data: none of four additions helped on held-out halves; most of the price's lead is not late news |
| W4 | Explosive board record (board-v2) | 0 of 6 graded sessions count: charted below 80% of the shortlist on 11 of 12 written sessions | records 12-09 to 12-24 | **cause kept from the next record** (patch, explosive track); whether to retry failed charts within the window or change the rule is the track's and the owner's (owner question 1): a rule change is a new entry |
| W5 | explosive-spark-day | Skipped on 12-14 (97 names), 12-15, 12-17, 12-22, 12-23 | models3-check | same cause as W4 (its registered size rule); no change |
| W6 | swing2-top20-day | Three sessions with 0 of 60 qualifying, reason not kept | the runs' notes | **reason kept from the next run** (patch, swing track); cause not proven live |
| W7 | Weather "Our pick" | Gap grew a little: +0.0233 on 996 rows (was +0.0222 on 980) | score table | the registered tries (wx-nws-v1, wx-ens-v1, wx-obs-v1) are running; the trail (upgrade 1) adds the next measurable lead |
| W8 | models1WeatherSilent | 0 rows by a build that names nwsV yet | challengers route 10:36Z | expected: the next daily ledger (about 00:08Z 12-26) is the first on such a build |
| W9 | obsTrail | Silent on a station whose METAR read is missing, and only as fresh as the stored read | design | stated in the entry (`obsTrailWhy`, `ageMin` on every row) |
| W10 | obsTrail | Rows written before the deploy have no trail; the trend needs about-00Z rows on 14 dates | design | read date 2027-01-20 |

## Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

1. `GET /api/jobs?mode=models4-check` (read only) should print `ok: true` and:
   - `obsTrail.byDay`: empty until the first daily ledger on the new build; from then about 40 to 45 Weather rows a day
     with `withTrail` close to `rows` and `withTemps` close to `withTrail` (the about-00Z rows carry most of the day's
     reports; a row on a station with no METAR row counts under `obsTrail.silent` "no METAR row for the station");
     no reason "METAR read after the write" or "METAR report stamped after the write" at all;
   - `propsCurrent`: Props rows by due day from the rows written since the models2 deploy (`seasonMissing` 0), `graded`
     0 until those games settle (first from about 12-27 to 12-29);
   - `explosive.sessions`: the last 21 days of records with `charted` as stored (49, 52, 47 on 12-15, 12-22, 12-23) and
     `failed` and `chartsNote` null until the explosive patch is deployed; `explosive.chartRuleMet` 1 of 12 (12-24 only).
2. After the first ledger run on the new build, one Weather crowd row from the read-only backup route should carry
   `obsTrail: { v: "wx-obs-trail-v1", at, ageMin (0 to about 15), dayStart, highF, latestF, reports, temps: [[m, F], ...] }`
   and its `ours`, `oursNws`, `oursEns`, `oursObs` unchanged in shape.
3. With `models4-explosive-record-why.patch` (explosive track): the next `explosive-board-day` record carries
   `failed` (shortlist minus charted when the charts ran through) and `chartsNote` (null, or "charts paused: ..." /
   "charts stopped: ..." when a refusal ended them); the collector note is unchanged.
4. With `models4-swing2-why.patch` (swing track): a "swing candidates" note with fewer qualifying than read ends its
   count with "; not qualified: <reason> <n>, ..." (nothing added when all qualify).

Nothing here writes on a dry route.

## Owner questions

1. The Explosive board's registered record counts a session only when 120 of its 150 shortlisted charts were read; it
   reads 98 to 111 on ordinary sessions, so 0 of 6 graded sessions count. Should the explosive track retry the charts
   that failed while the session's window is open (the same host and pause; one more try for each failed chart, about 40 to 50 requests a session), so
   sessions can count under the rule as written? Changing the 80% rule itself would be a new entry.

## Not verified

- Nothing was deployed. The trail exists only from the first ledger run after the deploy; its measurement needs
  about-00Z rows on 14 climate dates.
- The swing2 cause (charts without the session's bar after midnight UTC) is shown in a test, not live: the patch keeps
  the reason so the next empty run says it.
- Whether the Explosive board's 39 to 52 missing charts on ordinary sessions are failures or pauses: the records do not
  say, until the patch is deployed.
- The Props additions were tried on 3,596 rows in 15 due days, three of them holding most rows: the held-out halves
  are by game inside the same weeks.

## Skipped as low value

- A Props version with the exchange's listed strikes: +0.0007 over a plain refit when only strikes listed at the write
  are used; it would also read the exchange's listing.
- Props home or away, defence rank and usage trend: no held-out gain.
- A sportsbook-line blend for Props: it is a price, and our pick stays our own.

## Ranked next round

1. After the deploy: route 1 daily; on 12-27 to 12-29 the first current-record Props rows grade (counts only until the
   12 January read).
2. Integrator: models3's tie void write run, once (its dry plan read 10:30Z: found 1, row 408996).
3. Explosive and swing tracks: apply the two patches; owner question 1.
4. The first Best buys 5-session grade (12-22 session, grade session 12-30, read on the 12-31 run) against SPY after
   costs (G2).
5. wx-ens-v1, wx-nws-v1 and wx-obs-v1 counts from the 12-26 ledger (counts only).
6. 2027-01-12 and 2027-01-20: this round's two reads, against their expected answers.

## Checks

- failing-first: research/models4/failing-first.log (3 of 4 fail on main's files; the track patches 2 of 9 and 1 of 7).
- node scripts/narrow-tsc.mjs: exit 0 (8 files); on the two track patches: exit 0 (5 files).
- Related tests (scripts/related-tests.mjs, batches of 12, under scripts/no-real-fetch.mjs, normally and with
  scripts/clock-ahead.mjs): 420 files in 35 batches, 6,101 pass, 1 fail: ux1's stage B replay timing test at 4.7 s under load (normal run only); it passed alone (2.95 s), so it is timing, not this branch. The audit's files add src/lib/predict.test.ts and scripts/fetch-guard.test.mjs, run both ways: 28 pass, 0 fail.
- After the rebase onto 1750e139 (audit22-a changelog; register.json and test-ledger.ts appends kept from both sides): the 148 direct and register-reading test files, both ways, 1,498 pass, 0 fail; narrow-tsc exit 0.
- The track patches' related tests, both ways: explosive 252 pass, swing 65 pass, 0 fail.
- Personal-information grep of the diff: 0 hits.

## Changelog lines

- data: Every Weather record row now also keeps the station's observed temperatures so far that day, from the airport reports the Weather tab already reads, so whether the day's temperature trend could sharpen our Weather chance can be checked on stored rows before any model uses it; no chance changes.
- data: The Props record was re-read: most of its graded rows were written while the season record stood at week 12, and with a current record our chance trails the exchange by less (0.0064 against 0.0097 of Brier); a re-read of the rows written from a current record is booked for 12 January.
- data: A new read-only check counts this round's new rows and shows why the Explosive board's record has counted none of its graded sessions so far (fewer than 120 of 150 charts read on all but one session).
