# models6: prediction models audit, round 6 of 40 (2026-12-25)

Owner, 2026-12-25: "Let's focus on what's not improved yet". Gap G1 first (our forecasts trail the price), then G2 (buy
records graded right) and G4 (figures correct end to end); G3 (UI/UX) last.

- Brief: models6-brief.md, focus-1225.md (with its two updates), models1-brief.md; starting from models5's ranked list.
- Branch builder/models6-r2 (builder/models6 belongs to an older series and is left alone), cut from origin/main
  44cdbb4b (models5-a changelog) after models5 merged at about 17:30Z.
- Not advice: no orders, no sizing.

## Reads

| What | When | Notes |
|---|---|---|
| models5's stored copy of the whole `estimates` table (read 2026-12-25 12:00Z to 12:01Z by models5) | | 93,061 rows; reused, not read again, since nothing in the two scored groups grades between 12:00Z and the evening |
| The rows written since that copy (ids after 710,877), through `/api/jobs?backup=page&table=estimates` (read-only, cron secret) | 2026-12-25 17:36:29Z, database window, `date -u` checked first | 1,057 rows, one page; includes the forward weather log's 17:08Z write for 12-26 |
| `/api/version` | 15:42Z | e34d7a01 (sig10 explorer changelog): models2, models3 and models4 are live, models5 is not |

Disclosed: a first attempt at the 17:33Z read used a copied script whose output path I had edited wrongly; it asked
the same read-only backup page 40 times at about 3-second spacing (17:33:50Z to 17:35:59Z, all inside the window,
our own host only) before stopping. Nothing was written. The 17:36Z read above is the one used.

Not done: no outside host and no refused host was asked; no browser; nothing written to the store; no workflow started.
No registered challenger's outcome was read (weak3, weak4, models1 to models5 rows are counted only).

## Registrations

None this round. Item 3's one idea did not help on either half (no version is registered, as its pre-commitment
said); item 4's refits wait for graded current-record rows (0 today), so only their plan and expected answers are
written below. No older entry was re-scored, no verdict or bar moved, no frozen record edited. There is no models6-a.

## Score table update (stored rows only; models1's scoring)

Nothing new graded in the two scored groups since models5's read (the 12-25 Props games and the 12-24 Weather day
settle after this round's read): the table stands.

| Group | Rows with ours | Due days | Brier ours | Brier price | Brier base rate | Ours minus price (t) | RES ours / price |
|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | **0.2089** | 0.2449 | +0.0085 (2.6) | 0.0299 / **0.0383** |
| Weather | 996 | 25 | 0.1233 | **0.1000** | 0.1382 | +0.0233 (4.4) | 0.0179 / **0.0384** |

## Brief items

1. **models5-check (oursInj2 from 12-26 00Z; props-inj-late2 on 12-27): not yet readable.** models5 merged at about
   17:30Z and is not deployed (live build e34d7a01 at 15:42Z); its first daily rows are the 12-26 00:08Z ledger's and
   its first late rows 12-27 after about 16:10Z, both after this round. Carried to next round, item 1.
2. **Weather challengers: the first shifted voices are written; wx-ens-v1 can speak from the 12-26 00Z ledger.** The
   forward log's 17:08Z write for climate date 12-26 is the first by a build with models2's shift: all 28 rows
   (7 stations x crowd, NWS, NBM, HRRR), and all 14 NBM and HRRR rows carry `shifted` (wx-fwd-shift-v1) with
   n = 19 settled misses each (not 21: see W1), so none has a `shiftedWhy`. Shifts added: NBM +0.01 F (New York low)
   to +1.98 F (Boston), HRRR -0.20 F (Los Angeles) to +4.94 F (New York low); at least 7 misses everywhere. Every
   earlier forward row lacks `shifted` (by design: models2 went live on 12-25), so wx-ens-v1 was silent on every
   ledger row before 12-26 with "no nbm figure stored" or "no station correction", as registered. wx-nws-v1's
   Boston and Miami reasons, wx-ens-v1's first rows and the observation trail come with the 12-26 ledger: next
   round, item 2 (models5-check `weather.silent`, models4-check `obsTrail`).
3. **One new Weather centre idea, on held-out halves: inverse-variance voice weights. No gain on either half; not
   registered.** Pre-commitment written at 15:41Z before any figure (kept outside the repository): weight the three
   wx-ens-v1 voices (NBM shifted, HRRR shifted, NWS as written) by the inverse of each one's own squared miss at the
   station over the shift's window (settled rows D-22 to D-2, graded before the voice row's write, at least 7),
   instead of equal weights; same rows and spread for both; register a forward version only if both date halves
   improve on both measures; guessed answer "no gain on both halves". Not tried in models3 or models4 (models3 tried
   equal means, voice-disagreement widening and our centre added; models4 the observation trail).

   | Half (climate dates) | Station-days | Mean abs miss, equal / weighted (F) | Range Brier a station-day, equal / weighted | Gain (t by date) |
   |---|---|---|---|---|
   | first (12-12 to 12-16) | 31 | 1.638 / 1.645 | 0.7412 / 0.7414 | -0.0002 (-0.02) |
   | second (12-17 to 12-22) | 39 | 1.429 / 1.504 | 0.6663 / 0.6707 | -0.0044 (-0.28) |
   | all | 70 | 1.521 / 1.566 | 0.6995 / 0.7020 | -0.0025 (-0.28) |

   Same rows: our stored chance 0.7303, the price 0.5753. Mean weights NBM 0.41, HRRR 0.27, NWS 0.32: the weights
   move toward NBM, but a station's 7 to 21 misses are too few to rank its voices, and the equal mean stays better.
   Choices, all disclosed: the station-days are the forward log's crowd rows with a climate reading and every voice
   with at least 7 prior misses (first 12-12); the three voices within 12 F (wx-ens-v1's rule); the variance floored
   at 0.25 F^2; the NWS voice's weight from its raw mean squared miss (it is not shifted), the two shifted voices' from
   their miss variance; the spread for both centres is the one fitted to our own stored chances at the first 14 to
   16Z ledger row (models3's method); halves split by climate date at the middle. The price is never used in a centre.
   Script: research/models6/voice-weights.py (reads a stored copy; no network).
4. **Props refits: plan and expected answers; nothing registered (0 graded current-record rows).** Current-record rows
   (`seasonFrom` "database", written from 12-23): 1,107 written by 11:33Z 12-25, 16 with `seasonMissing` 0, 0 graded.
   The plan, to register on or after models4's 2027-01-12 read and before any fit is run:
   - Rows: Props crowd rows with ours, `seasonFrom` "database" and `seasonMissing` 0, first made row per contract,
     graded, due by 2027-01-11 (weeks 16 to 18). Gate: at least 600 rows on at least 4 due days, else wait for the
     2027-02-15 read.
   - Fits, each on half A and judged on half B and the reverse (halves by a hash of the game code, as models4), with
     the frozen shrinkage of weak3 (25 (a^2 + (c - 1)^2)): (a) weak3's per-stat line refitted (version weak3-recal-v2);
     (b) the base Props calibration (a, b) of src/lib/props-results.ts refitted with one line for all stats.
   - Register a forward version only when both halves gain; the forward cell joins the whole-register BH family.
   - **Expected answers, written now:** (a) receptions' slope c above 0.85 on current-record rows (it was 0.68 on the
     frozen record), so the refit moves little; the held-out gain over the stored chance under 0.003 of Brier and not
     on both halves; (b) b near 0.84 (the 2026-11-30 fit) within 0.1; no held-out gain on both halves. Neither closes
     the 0.0085 gap to the price: models4 found the price's lead already there 120 hours out.
   - The check route below counts these rows by stat and due day so the gate can be read without opening outcomes.

## Upgrades (4; honestly fewer than 10)

"Before" for upgrades 1 and 2 is research/models6/failing-first.log: the round's test file on main's files with only
src/lib/models6/ added; 2 of its 4 tests fail there (the collector's notes and the route wiring), all 4 pass on the branch.

| # | Kind | Gap | What the owner can now do or trust | Before | After |
|---|---|---|---|---|---|
| 1 | data | G1 (Weather centre), G4 | A day the forward log has no model voices says why in the run's note | On 12-22 and 12-23 the 17Z write stored the crowd and NWS rows at all 7 stations and no NBM or HRRR row: wx-ens-v1 has no voices those evenings and every station's shift window lost two days (n 19 of 21). The collector notes only "hrrr incomplete" (never NBM) and "open-meteo unavailable" with no reason, so the cause cannot be read from the notes | Each model voice with no figure is noted with the hours it had ("KMDW nbm incomplete (18 of 24 hours)", or "(no hours)"); a failed answer keeps the error's own words (at most 80 characters). The figures, rows and rules of the registered log are unchanged (test pins the two daily-extreme lines) |
| 2 | data | G1, G4 | One read-only route for this round's counts after the deploy | none | `GET /api/jobs?mode=models6-check` (cron secret, database window): the forward log by climate date (rows per voice, shifted figures, graded count) with the shift's silent reasons, the collector's "weather forward <date>" notes by date, and the current-record Props rows by stat and due day (item 4's gate). Counts only, writes nothing (test on an in-memory Postgres) |
| 3 | model (negative) | G1 (Weather centre) | The voice weighting question is settled on held-out halves, so the next try aims elsewhere | wx-ens-v1's equal weights untested against any other weighting | inverse-variance weights worse on both halves (item 3); not registered |
| 4 | data | G1 | wx-ens-v1 will have its voices from the 12-26 00Z ledger | "the first about-00Z row on a build that writes it is 12-26's" (models5, not shown) | the 12-25 17:08Z write carries the shifted NBM and HRRR at all 7 stations (item 2) |

## Weaknesses found (fixed or not, and why)

| # | Model | Weakness | Evidence | Status |
|---|---|---|---|---|
| W1 | Forward weather log (NBM, HRRR) and so wx-fwd-shift-v1 and wx-ens-v1 | No model voice on the 12-22 and 12-23 writes at any station; cause unknown | 14 of 28 rows for climate dates 12-23 and 12-24; shift n 19 | **cause now kept** from the next such day (upgrade 1); the two days cannot be re-asked (the log writes only the day before); the cause of these two days is in the collector notes the check route prints, if they are still kept |
| W2 | wx-ens-v1 | Silent on every ledger row before 12-26 | no `shifted` before the 12-25 17:08Z write | expected (models2 went live 12-25); first rows 12-26 00Z |
| W3 | Weather "Our pick" | The best price-free centre still trails the price (range Brier 0.6995 a station-day against the price's 0.5753 on the same 70 station-days) | item 3 | not fixable by reweighting the stored voices; the trail (models4) and newer runs are the next candidates |
| W4 | inverse-variance weights | Too few misses per station to rank voices | weights from 7 to 21 misses; worse on both halves | not registered |
| W5 | Props calibration, weak3 recal | Fitted on frozen-record rows | models5 W3, W4 | plan and expected answers written (item 4); register after 01-12 |
| W6 | models5 injury versions | Rows not yet written | not deployed | next round item 1 |
| W7 | Weather and Props "ours" | Still behind the price (+0.0233, +0.0085) | score table | the registered tries are running |

## Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

1. `GET /api/jobs?mode=models6-check` (read only) should print `ok: true` and:
   - `forwardLog.byDay`: one line per climate date of the last 21 days with `crowd`, `nws`, `nbm`, `hrrr` 7 each,
     except 2026-12-23 and 2026-12-24 with `nbm` and `hrrr` 0; `shifted` 0 before 2026-12-26 and 14 from 2026-12-26;
     `graded` 28 (14 on the two short days) once each date settles;
   - `forwardLog.shiftedWhy`: empty (every station has at least 7 misses);
   - `forwardNotes`: per climate date the "weather forward <date>: N rows (...)" notes the runs still keep; for
     2026-12-23 and 2026-12-24 (if kept) the old wording ("... open-meteo unavailable" or "... hrrr incomplete"), and
     after the deploy, on a short day, "<station> nbm incomplete (k of 24 hours)" or "open-meteo unavailable: <words>";
   - `propsRefit.byStatDay`: rec, recyds, rush rows by due day from 2026-12-25, `graded` rising after each game day;
     `rows` in the hundreds by 12-28.
2. After the next 17Z forward write on the new build, its "weather forward <date>: 28 rows" note has no voice notes on
   a full day (nothing changes in the rows).

Nothing here writes on a dry route.

## Owner questions

None new. Open from earlier rounds (not acted on): one retry for the Explosive board's failed charts; a re-read of
swing2's charts.

## Not verified

- Nothing was deployed. The new notes appear only on a day a model voice is missing; the check route has run only on
  an in-memory store.
- Why NBM and HRRR were missing on 12-22 and 12-23: the collector notes that would say are not in the backup route's
  tables; the check route prints them after the deploy if the runs are still kept (14 days).
- Item 3 rests on 70 station-days on 11 climate dates (7 stations); a null result on this few is not proof that no
  weighting helps, only that this one does not on the rows there are.

## Skipped as low value

- A second Weather idea (the brief allows one): the observation trail's registered read (2027-01-20) is the next.
- Any page change.

## Ranked next round

1. After models5's deploy: models5-check daily; 12-26 00Z the first `oursInj2` rows; 12-27 after about 16:10Z the
   first `props-inj-late2` rows and the step's note (v2 speaks where v1 is silent, agrees where both speak).
2. The 12-26 ledger's Weather rows: wx-ens-v1's first rows (expect about 40 rows a day, with `oursEns` on the about-00Z rows),
   wx-nws-v1's Boston and Miami `oursNwsWhy`, the observation trail (models4-check).
3. models6-check after deploy: the 12-22/12-23 notes, if kept; forward-log voices daily.
4. The first Best buys 5-session grade (12-22 session, grade session 12-30, read on the 12-31 run) against SPY after
   costs (G2).
5. 2027-01-12: models4's current-record Props read, then item 4's two refits registered with the expected answers
   above, fitted on held-out halves.
6. 2027-01-20: the observation trail read (models4 registration 1).

## Checks

- failing-first: research/models6/failing-first.log (2 of 4 fail on main's files, all 4 pass on the branch).
- node scripts/narrow-tsc.mjs: exit 0 (5 files).
- Related tests (scripts/related-tests.mjs: 261 files in 22 batches of 12, under scripts/no-real-fetch.mjs, normally
  and with scripts/clock-ahead.mjs) on 44cdbb4b: 1,485 pass, 0 fail each way; every batch exit 0.
- After the clean rebase onto 714f2a33 (e2e6 merged; no shared file): the round's test and suite, models2, models5,
  test-list, test-figures, test-ledger, fetch-guard and route-policy tests, both ways: 60 pass, 0 fail each way;
  git diff --check clean.
- Personal-information grep of the diff: 0 hits.

## Changelog lines

- data: The forward weather log now says why a forecast voice is missing on a day: on 22 and 23 December the NBM and HRRR forecasts were not stored at any station and the run's note could not say why; from now on the note names each missing voice with how many of the day's hours it had, or the error's own words. No figure or row of the record changes.
- data: The Weather test that averages three corrected forecasts starts tomorrow: the 25 December evening write is the first to store the corrected NBM and HRRR forecasts at all seven stations.
- model: Weighting the three forecasts by each one's own past misses at the station was tested on past days and did worse than the plain average on both halves, so it is not adopted; our Weather chance and its registered tests are unchanged.
- data: A new read-only check counts the forward weather log's forecasts by day, the run notes behind a missing one, and the Props rows a later recalibration would be fitted on.
