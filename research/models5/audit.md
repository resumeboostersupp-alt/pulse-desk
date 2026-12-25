# models5: prediction models audit, round 5 of 40 (2026-12-25)

Owner, 2026-12-25: "Let's focus on what's not improved yet". Gap G1 first (our forecasts trail the price), then G2 (buy
records graded right) and G4 (figures correct end to end); G3 (UI/UX) last.

- Brief: models5-brief.md, focus-1225.md (with its two updates), models1-brief.md; starting from models4's ranked list.
- Branch builder/models5, cut from origin/main 0aecb5d7 (models4-a changelog) after models4 merged at 13:55Z.
- Not advice: no orders, no sizing.

## Reads

| What | When | Notes |
|---|---|---|
| The whole `estimates` table, through `/api/jobs?backup=page&table=estimates` (read-only, cron secret) | 2026-12-25 12:00:30Z to 12:01:43Z, database window, `date -u` checked first | 19 pages, 93,061 rows; kept outside the repository |
| `/api/version` | 12:01:52Z | 096d8fea (sig9 portfolio changelog): models3 is live, models4 is not |
| The committed code on origin/main, builder/sig10 and the models4 track patches | | |

Not done: no outside host and no refused host was asked; no browser; nothing written to the store; no workflow started.
No registered challenger's outcome was read (weak3, weak4, models1 to models4 rows are counted only). The models4 check
route is not deployed yet, so its counts below are computed from the same stored rows instead.

## Registration (models5-a, commit 2b953ce5 at 13:57Z, before any row or code it describes)

**`2026-12-25-models5-props-injury-team-week-forward`** (versions inj-props-v2 daily and inj-props-late-v2 late). A new
version of weak4's `2026-12-24-weak4-props-injury-news-forward` and models3's `2026-12-25-models3-props-injury-late-forward`
for one thing only: which stored injury report line counts. inj-props-v1 keeps a line when its week is at or after the
season record's league-wide throughWeek + 1; the new version keeps it when its week is after the last week in which that
team has a finished game in the record. Same frozen factors, matching, timing, cell rule and judge date (2027-02-15).

- **Expected answer, written first: TOO FEW TO TELL at the judge date, else DID NOT PASS; on the changed rows a gain, if
  any, under 0.01 of Brier.** Plumbing, also expected: on rows written after a week's first game and before the next
  week's report, the new version speaks on at least 80% of the rows where inj-props-v1 is silent, and where both speak
  they agree exactly.
- Its primary cell (the late rows, kind `props-inj-late2`) joins the whole-register Benjamini-Hochberg family.
- Disclosure: the entry's repeat-pair figures (2 of 229 identical against 1,243 of 1,662) split the pairs by whether
  the later row names its season copy (stamped from 12-23 13Z), not by date; by write date they are 1,243 of 1,272 on
  12-08 to 12-20 and 0 of 524 on 12-21 to 12-24 (item 1). Same conclusion; the entry is not edited.

It has its test-ledger row. Nothing is scored. No older entry was re-scored, no verdict or bar moved, no frozen record
edited: inj-props-v1 and inj-props-late-v1 keep writing exactly as registered.

## Score table update (stored rows only; models1's scoring)

Nothing new was graded in the two scored groups between models4's read (08:30Z) and this one (12:00Z): the table stands.

| Group | Rows with ours | Due days | Brier ours | Brier price | Brier base rate | Ours minus price (t) | RES ours / price |
|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | **0.2089** | 0.2449 | +0.0085 (2.6) | 0.0299 / **0.0383** |
| Weather | 996 | 25 | 0.1233 | **0.1000** | 0.1382 | +0.0233 (4.4) | 0.0179 / **0.0384** |

(This read's base rate on the same Props rows is 0.2449; models4 printed 0.2458.)

## Brief items

1. **Props' season record (G1, G4): current since 2026-12-21; nothing left to refresh.** It froze because the record was
   a file built by hand from ESPN, which refuses this site, and it stopped at week 12 on 2026-12-01. nfl2 (2026-12-20)
   rebuilds it from nflverse every morning and keeps it in the database; the Props board reads the newer copy. From the
   stored rows, by the write day of the later row of each repeat player-threshold pair (its first row per due day
   against the due day before):

   | Write days | Repeat pairs | Identical chance |
   |---|---|---|
   | 12-01 to 12-07 (the week-12 build of 12-01 still new) | 77 | 0 |
   | 12-08 to 12-20 | 1,272 | 1,243 (98%) |
   | 12-21 to 12-24 | 524 | 0 |
   | 12-25 (to 11:33Z) | 24 | 2 (a player with no game in between keeps his chance) |

   Every Props row since 2026-12-23 13Z names the database copy (`seasonFrom` "database") and was written from the copy
   built that morning or the evening before (11:35Z, 17:46Z, 06:31Z builds; the newest is read within an hour). Going
   forward the daily health item already turns red when a finished game is missing for more than two days, and the card
   names missing games (models2). This round adds the repeat-pair count to its check route so a relapse shows by day.
   The model's inputs did not change (same formula, a current input), so no version is registered for it; the old rows
   stay as scored, and models4's re-read on current-record rows stands (2027-01-12).
   But the current record broke the injury challengers: upgrade 1.
2. **Receptions near flat; weak3's per-stat recalibration (counts only).** Forward rows since 2026-12-24T06:00Z: 197
   (rushing 33, receiving yards 60, receptions 104), 0 graded yet (the 12-25 games settle tonight). Disclosed weakness:
   its parameters were fitted on rows 3,590 of 3,596 of which were written from the frozen week-12 record, so its
   receptions slope (0.68) corrects a frozen record's flatness while its forward rows come from a current one. Nothing
   re-scored or refitted (a refit is a new entry); read as registered on 2027-02-15.
3. **models4-check daily:** not deployed yet (live build 096d8fea). From the same rows: observation trail 0 rows (expected
   until models4 is live); current-record Props rows (`seasonMissing` 0) 16, graded 0; Explosive board-v2 records
   charted 111, 104, 111, 98, 49, 111, 82, 98, 111, 52, 47, 142 (12-09 to 12-24), `failed` and `chartsNote` absent on all
   (models4's explosive patch is on main since 13:56Z, not deployed), the 80% rule met on 12-24 only.
4. **Weather challengers' counts (counts only):** the 12-26 ledger has not run yet. At the 12-25 00Z ledger (40 Weather
   rows): wx-nws-v1 28 (Boston Logan and Miami silent, 12 rows; that build stored no reason, the next build stores
   `oursNwsWhy`), wx-obs-v1 36 (the 4 New York low rows are out by design), wx-ens-v1 0 (the first about-00Z row on a
   build that writes it is 12-26's), observation trail 0. The models5 check route prints these by day from the next run.
5. **swing2.server.ts's two "why" changes:** models4's patch is on main (be17abb9, 13:56Z: "; not qualified: under $20M a
   day 60" right after the qualify count); sig10's (whyNotNote: "; not qualifying: 60 under $20M a day; 60 charts
   without a bar for <day>", after the record part) is not merged yet and changes the same lines, so its mbox no longer
   applies to swing2.server.ts (it fails at line 245). Resolved by keeping both hunks, every run's note would carry the
   reasons twice, and sig10's own test (the note must read "baseline); not qualifying: ...") would fail.
   **Fix handed over as `models5-swing2-one-note.patch`** (not in the mbox; swing2.server.ts is sig10's file): on main,
   one note in sig10's words, with models4's counting kept and sig10's count of charts without the session's bar added,
   and models4's test on main updated to that wording (it also asserts the old "not qualified:" form is gone). Apply
   sig10-b's mbox without its swing2.server.ts hunk, then this patch. With it: swing2.server.test.ts 7 of 7 and sig10's
   swing test 1 of 1 pass, normally and with the clock ahead; without it sig10's swing test fails on main.

## Upgrades (5; honestly fewer than 10)

"Before" for upgrade 1 is research/models5/failing-first.log: the round's test file on main's files with only
src/lib/models5/ added. On main's own weak4 and models3 code the defect holds (v1 silent); 3 of 9 tests fail there (the
wiring), all 9 pass on the branch.

| # | Kind | Gap | What the owner can now do or trust | Before | After |
|---|---|---|---|---|---|
| 1 | model | G1 (Props late news) | The Props injury test reads each team's own injury report on the weekend's games again, so a teammate or the player ruled out reaches the forward record | Since the record became current, throughWeek is the week being played as soon as its first game is in, and inj-props-v1 drops every line of that week's report: 0 of 16 Props rows written 12-25 06:31Z to 11:33Z carry oursInj (393 of 411 at 00Z the same day). models3's late write calls the same rule: for a 2026-12-27 game with week-16 listings it prints "props late: no line with a usable report" (test) | inj-props-v2: weak4's rule called as it is, on the report narrowed to each team's week to play (a team's last finished week from the season record, the two spellings of a team joined). Daily: `oursInj2`, `inj2Why`, `inj2At`, `inj2V` on every Props crowd row, computed in its own try so it never takes inj-props-v1's rows with it. Late: rows of kind `props-inj-late2` written right after inj-props-late-v1's in the "nfl injury" step and graded by their own statement inside "grade nfl injury" (no new step, no request). On the 12-27 test board v2 writes 1 of 1 (1 differs from ours); v1's rows and kind are untouched |
| 2 | data | G1, G4 | The Props chance is known to move week to week from a current record, and a relapse would show by day | models4: "1,207 of 1,242 repeat pairs identical"; cause of the freeze not stated | the cause (the hand-built ESPN file, refused, stopped at week 12) and the fix (nfl2, 12-20) traced; 1,243 of 1,272 identical from 12-08 to 12-20, 0 of 524 from 12-21 to 12-24 (item 1); the check route counts repeat pairs by write day |
| 3 | data | G1, G2 | One read-only route for this round's counts after the deploy | none | `GET /api/jobs?mode=models5-check` (cron secret, database window): the Props rows' season copy, week and age at the write, the repeat pairs, inj-props-v1 and v2 rows by day and both late kinds by game day, weak3's forward rows by stat, the Weather challengers by day and their silent reasons. Counts only, writes nothing (test on an in-memory Postgres) |
| 4 | data | G1 | Whether weak3's per-stat recalibration can do what it was registered to do | "weak3's recalibration is the registered try" | its fit rows are 99.8% frozen-record rows, while its forward rows are current-record rows; stated here, nothing refitted (item 2) |
| 5 | fix | G2, G4 | Swing round 2's run note says why no stock qualified once, in one wording, when sig10 lands on main beside models4's change | two changes to the same lines; sig10's mbox does not apply, and keeping both doubles the note | one note (patch for the sig track, item 5); swing2.server.test.ts 7 of 7 and sig10's swing test pass both ways |

## Weaknesses found (fixed or not, and why)

| # | Model | Weakness | Evidence | Status |
|---|---|---|---|---|
| W1 | weak4 Props injury (inj-props-v1) and models3 late (inj-props-late-v1) | Silent on a week's remaining games once its first game is in the season record | 0 of 16 rows after 12-25 06:31Z; the late write's plan empty in the test | **new version** inj-props-v2 / inj-props-late-v2 (upgrade 1); v1's entries keep running as registered (their frozen text names the league-wide test), so their forward cells will be thin |
| W2 | Props "ours" | Season record frozen at week 12 to 12-20 | 1,243 of 1,272 identical repeat pairs, 12-08 to 12-20 | fixed by nfl2 before this round; verified from rows (item 1); monitored by the check route |
| W3 | weak3 per-stat recalibration | Fitted on frozen-record rows, judged on current-record rows | 3,590 of 3,596 fit rows | not refitted: a refit is a new entry, and the current-record rows are not graded yet; next round after the 01-12 read |
| W4 | Props "ours" | The stored calibration (a, b) and variant come from the 2026-11-30 backtest of weeks 9 to 12 | src/lib/props-results.ts generatedAt | not changed: model parameters; a refit on current-record rows with held-out halves is a candidate version once enough of them are graded |
| W5 | wx-nws-v1 | Silent on Boston Logan and Miami at the 12-25 00Z ledger with no reason kept | 12 of 40 rows | that build predates models2's reason field; the next ledger stores `oursNwsWhy`; the check route prints it |
| W6 | wx-ens-v1, obsTrail | No rows yet | build timing | expected: the first about-00Z row on a build with wx-ens is 12-26's; the trail needs models4 deployed |
| W7 | swing2 note | Two patches for the same note: models4's on main, sig10's pending on the same lines | item 5 | **patch** models5-swing2-one-note.patch (one note); for the integrator with sig10-b |
| W8 | Explosive board record | 0 counted sessions so far | 12 records | carried; owner question 1 (do not act) |
| W9 | Weather and Props "ours" | Still behind the price (+0.0233, +0.0085) | score table | the registered tries are running; this round's only new version targets Props late news |

## Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

1. `GET /api/jobs?mode=models5-check` (read only) should print `ok: true` and:
   - `propsSeason.byDay`: one line per write day of the last 21 days; from 12-23 on `fromDatabase` equal to `rows`,
     `fromFile` 0, `week` 15 then 16 (17 after the next Thursday game), `maxAgeH` under about 20; `unstamped` equal to
     `rows` on days before 12-23 13Z;
   - `propsSeason.repeats`: `identical` close to `pairs` on 12-08 to 12-20 (about 98%) and near 0 from 12-21;
   - `injury.byDay`: `v2` 0 until the first daily ledger on the new build; from then on days after a week's first game
     `v1` near 0 and `v2` near `rows`, `v2Only` close to `v2`, and `differ` 0 (where both speak they agree);
   - `injury.late`: `props-inj-late` and `props-inj-late2` lines by game day from 2026-12-27 (`props-inj-late` absent on
     12-27, by its rule), `graded` 0 until the games settle;
   - `recal.byStat`: rec, recyds, rush counts growing each day, `graded` rising after each game day;
   - `weather.byDay` and `weather.silent`: `nws`, `ens`, `obs`, `trail` by day, the silent reasons by field.
2. After the deploy, the next daily ledger's Props crowd rows carry `oursInj2` (a number or null), `inj2V`
   "inj-props-v2", and `inj2Why`/`inj2At` where it speaks; their `oursInj` is unchanged in shape.
3. The "nfl injury" step's note on 2026-12-27 after the pre-kickoff read should carry
   "props late: no line with a usable report; props late v2 2026-12-27: wrote N of N (K differ from ours)" with N in the
   several hundreds; "grade nfl injury" carries "; props late v2 graded N" once those contracts settle.

Nothing here writes on a dry route. For the 12-27 late rows the deploy must land before about 16:00Z on 2026-12-27; for
the 12-26 daily rows before about 00:08Z on 2026-12-26.

## Owner questions

None new. Open from earlier rounds (not acted on): one retry for the Explosive board's failed charts; a re-read of
swing2's charts.

## Not verified

- Nothing was deployed. inj-props-v2's rows exist only from the first daily ledger and the first game-day late write on
  the new build; they have run only against an in-memory store with a made-up board and season record.
- That the stored report (kv nfl-desk-core) and the season record spell every team the same way: both come from
  nflverse, and the two spellings the site already pairs are joined; a third spelling would leave that team's lines out.
- Whether the 12-25 00Z rows' inj-props-v1 listings were the right week is not checked against the report itself: they
  were written with throughWeek 15, so the week-16 report counted.
- The full count in item 1 covers rows to 2026-12-25 11:33Z; Christmas Day's games are not graded yet.

## Skipped as low value

- Refitting weak3's recalibration or the Props calibration now: too few graded current-record rows; a refit is a new
  entry.
- Any page change: the injury versions are forward records only.

## Ranked next round

1. After the deploy: route 1 daily; 12-26 00Z: the first `oursInj2` rows; 12-27: the first `props-inj-late2` rows and
   the step's note (route 3).
2. wx-nws-v1, wx-ens-v1, wx-obs-v1 counts and silent reasons from the 12-26 ledger on (route 1, `weather`).
3. models4-check daily once models4 is live (trail rows, current-record Props rows, Explosive `failed`).
4. The first Best buys 5-session grade (12-22 session, grade session 12-30, read on the 12-31 run) against SPY after
   costs (G2).
5. Integrator: sig10-b with models5-swing2-one-note.patch in place of its swing2.server.ts hunk; the Explosive records' `failed` and `chartsNote` from the next record.
6. 2027-01-12: models4's current-record Props re-read; then consider a registered refit of weak3's per-stat
   recalibration or the Props calibration on current-record rows, with held-out halves (W3, W4).

## Checks

- failing-first: research/models5/failing-first.log (3 of 9 fail on main's files, all 9 pass on the branch).
- node scripts/narrow-tsc.mjs: exit 0 (10 files).
- Registration commit: the 103 test files that read the register or the test ledger, both ways: 2,054 pass, 0 fail.
- Related tests (scripts/related-tests.mjs: 442 files in 37 batches of 12, under scripts/no-real-fetch.mjs, normally
  and with scripts/clock-ahead.mjs) on 0aecb5d7: 3,151 pass, 0 fail each way; every batch exit 0.
- After the clean rebase onto 9bc33f9d (models4's track patches; no shared file): the round's suite, models3, models4,
  weak4's injury test, nfl-injury, the pre-kickoff read, lanes, the test-ledger, test-list, test-figures, FDR and
  fetch-guard tests, both ways: 79 pass, 0 fail each way.
- models5-swing2-one-note.patch on 9bc33f9d: swing2.server.test.ts 7 of 7 and sig10's swing test 1 of 1, both ways;
  narrow-tsc exit 0 (12 files with the patch applied).
- Personal-information grep of the diff: 0 hits.

## Changelog lines

- model: The Props injury test has a new version that reads each team's own injury report until that team has played its game of the week; the registered version stopped reading the report for the whole weekend as soon as the week's Thursday game was in, so it said nothing on Sunday's games. The new version is recorded on future rows only, never uses the exchange price, and is judged on 15 February.
- data: The Props chances now move from week to week: since 21 December every Props row reads the season box scores rebuilt that morning, where from 8 to 20 December 1,243 of 1,272 repeat lines carried the same chance from one week to the next; a new read-only check keeps counting this, so a relapse shows.
- data: A new read-only check counts this round's new rows: the injury test's two versions, the Props recalibration test's rows by stat, and the Weather tests' rows with the reason each is silent.
