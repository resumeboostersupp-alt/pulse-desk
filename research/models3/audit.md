# models3: prediction models audit, round 3 of 40 (2026-12-25)

Owner, 2026-12-25: "Let's focus on what's not improved yet": our forecasts trail the price (G1), and no buy record has
been graded yet (G2). Owner YES 2026-12-25 to items A (void the one tie row) and B (a later write for weak4's injury
challenger).

- Brief: models3-brief.md, focus-1225.md (G1, G2, G4 first; G3 last).
- Branch builder/models3, cut from origin/main 5f7d5a05 (models2-a changelog and the scrub, on main at 06:31Z).
- Not advice: no orders, no sizing.

## Reads

| What | When | Notes |
|---|---|---|
| The `estimates` rows after id 698311, through `/api/jobs?backup=page&table=estimates` (read-only, cron secret) | 2026-12-25 05:32:00Z, database window, `date -u` checked first | 1 page, 167 rows; kept outside the repository |
| The whole `estimates` table, same route | 05:32:08Z to 05:33:11Z, database window | 19 pages, 92,145 rows; kept outside the repository |
| The committed code on origin/main and builder/models2-r3 | | |

Not done: no outside host and no refused host was asked; no browser; nothing written to the store; no workflow started.
No registered challenger's outcome was read (weak3, weak4, weak7, models1, models2 rows are counted only).

## Registrations (models3-a, commit 3eaa78f0, 06:31Z, before any row or code they describe)

1. **`2026-12-25-models3-nfl-tie-row-void`** (procedural amendment, owner YES). The one row graded a miss on a tie
   before the tie rule's grader existed (estimates id 408996, 2026_15_BAL_PIT, "home 13, away 13", hit false) is
   re-marked void by `2026-12-24-models2-nfl-favourite-tie-void`'s own grading. Nothing else changes.
2. **`2026-12-25-models3-props-injury-late-forward`** (inj-props-late-v1). A new version of weak4's
   `2026-12-24-weak4-props-injury-news-forward` for its WRITE TIME only: the same frozen rule, written once per game day
   after the pre-kickoff injury read and before each game's one-hour freeze. weak4's entry and rows are unchanged.
   - **Expected answer, written first: TOO FEW TO TELL at 2027-02-15, else DID NOT PASS; a gain under 0.01 of Brier on
     the changed rows; the late rows differ from ours on at least twice oursInj's share.**
3. **`2026-12-25-models3-weather-voices-ensemble-forward`** (wx-ens-v1). Our Weather range chances with the centre at
   the plain mean of the forward log's stored shifted NBM, shifted HRRR and NWS figures; same station spread. Judged
   against our own stored chance (never the crowd, so the forward log's kill clause is not touched), 2027-02-28.
   - **Expected answer, written first: PASSES with a smaller per-row gain than in-sample (+0.002 to +0.008 a row); DID
     NOT PASS next most likely; it does not reach the price.**
   - Disclosure: the combination was chosen among about 15 on the 11 stored climate dates (below, upgrade 3).

Each has its test-ledger row. Nothing is scored. No older entry was re-scored, no verdict or bar moved, no frozen record
edited. The single void (item A) follows the registered tie rule with the owner's yes, and only when the integrator
runs the route.

## Score table update (stored rows only; models1's scoring)

Nothing new was graded in the two scored groups between models2's read and this one (05:32Z): the table stands.

| Group | Rows with ours | Due days | Brier ours | Brier price | Brier base rate | Ours minus price (t) | RES ours / price |
|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | **0.2089** | 0.2458 | +0.0085 (2.6) | 0.0299 / **0.0383** |
| Weather | 980 | 25 | 0.1228 | **0.1006** | 0.1380 | +0.0222 (4.3) | 0.0178 / **0.0376** |
| NFL "likelier team" (the line's chance) | 50 graded, 1 a tie (void once item A runs) | 14 | (line) 0.2254 | | 0.2446 | | |

New this round (in-sample, descriptive, Weather centre, 77 station-days on 11 climate dates with every voice):

| Centre | Mean absolute miss (F) |
|---|---|
| price (forward log crowd, 17Z) | **1.18** |
| ours at the 15Z ledger write | 2.22 |
| NBM / NBM shifted | 1.75 / 1.62 |
| HRRR / HRRR shifted | 2.91 / 2.35 |
| NWS / NWS shifted | 1.73 / 1.92 |
| 0.75 ours + 0.25 NWS (wx-nws-v1's rule) | 1.90 |
| **mean of NBM shifted, HRRR shifted, NWS (wx-ens-v1)** | **1.57** |
| the same with our centre added | 1.60 |

## Upgrades (6; honestly fewer than 10)

"Before" for upgrades 1, 2 and 3 is research/models3/failing-first.log: the round's test file run on main's files with
only src/lib/models3/ added; 3 of 13 fail there (the wiring), all 13 pass on the branch.

| # | Kind | Gap | What the owner can now do or trust | Before | After |
|---|---|---|---|---|---|
| 1 | fix | G4 | The 12-20 Baltimore at Pittsburgh tie stops counting as a miss for the favourite, once the integrator runs one route | the row graded hit false; the tie rule applied only to later games | `GET /api/jobs?mode=models3-tie-void` (dry) shows the 1 row before and after; `&write=1` sets hit void with the stored grade kept under `outcome.voided {at, by, rule, ownerYes, before}`; a second run changes nothing; any other level game graded with a hit stops the write (tests: dry writes nothing, write once, idempotent, unlisted row refused) |
| 2 | model | G1 (Props late news) | The Props injury challenger can see a player ruled out on the day | weak4's oursInj is written at about 00:00Z, up to 18 hours before kickoff (2 of 155 rows changed in 14 hours) | inj-props-late-v1 rows (kind `props-inj-late`) written by the "nfl injury" step right after the game day's pre-kickoff read, for every Props line whose game is more than an hour away; graded store-only from the ticker's crowd row inside "grade nfl injury" (one SQL statement, no new step, no request) |
| 3 | model | G1 (Weather centre) | Our Weather chance gets a registered challenger that uses the three price-free figures the store already holds | our centre misses by 2.2 F on these days; the forward log's voices were never read into our chance | wx-ens-v1 (`oursEns`, `centreEns`, `ensVoices`, `ensV`, or `oursEnsWhy`) on every Weather crowd row; in-sample on the 00Z rows (73 station-days, 438 rows) range Brier 0.752 to 0.694 a station-day (t 2.9, both halves +0.058), price 0.571; on the 15Z rows 0.730 to 0.700 (t 1.4) |
| 4 | data | G1 | Which stored information could close the Weather gap, decided from rows | three candidates named in the brief | centre: the shifted-voice mean (upgrade 3). Model agreement: our miss grows with the voices' disagreement (third with least disagreement 1.23 F, most 2.91 F), but widening the spread to it made Brier worse (0.705 against 0.700): not registered. Station observation trend in the write hour: not stored as a history (kv keeps the latest METAR only), so it cannot be measured; weak4's wx-obs-v1 is the registered try |
| 5 | data | G2 | When the first buy grades come due, from one route | "first grade after 12-30" | `mode=models3-check` prints each Best buys session's 5-session grade day (12-22's is 2026-12-30, graded by screener-grade.yml at 13:03Z on the next run, about 12-31) and each Opportunities session's 20-session day (12-21's is **2027-01-21**, not after 12-30: Opportunities is graded at 20 sessions only), whether its close is stored and whether it is graded |
| 6 | data | G2 | Why two Explosive and Swing records skipped sessions | "missed 3 sessions each" (models2 W10, W11) | explosive-spark-day: by its own rule (explosive-today.ts sparkRecord needs a top tenth of at least 10, so at least 91 scored names); the board held 49 (12-15), 82 (12-17), 52 (12-22) and 47 (12-23) names those days, and the spark record was written on every day from its first (12-15) with 97 or more. swing2-top20-day: not decided from rows; the check route prints the collector's own "swing candidates <day>" notes for each missing session (12-16, 12-17, 12-23) from the runs still kept. On all three the five-family list (swing-setups-day) was itself written after midnight UTC (00:03Z, 01:32Z, 00:08Z) |

## Weaknesses found (fixed or not, and why)

| # | Model | Weakness | Evidence | Status |
|---|---|---|---|---|
| W1 | NFL "likelier team" | The 12-20 tie still a miss | row 408996 | **fixed by route** (upgrade 1); the integrator runs it |
| W2 | weak4 Props injury | Written about 18 hours before Sunday games | write hours | **new version** (upgrade 2) |
| W3 | Weather "Our pick" | Centre misses 2.2 F where the shifted-voice mean misses 1.57 F (price 1.18) | 77 station-days | **new version** (upgrade 3); our own chance is unchanged until it is judged and the owner agrees |
| W4 | Weather "Our pick" | Over-sure when the voices disagree | miss 1.23 F to 2.91 F by thirds | not registered: a spread widened to the disagreement made Brier worse in-sample |
| W5 | Weather | Even the best price-free centre trails the price by 0.39 F | upgrade 3 table | not fixable from stored data: the price carries information we do not store (newer runs, MOS, the day's observations) |
| W6 | wx-ens-v1 | Silent on the 15Z first rows by construction (the forward log writes D's voices at 17Z on D-1) | timing | stated in the entry; the cell is the about 00Z row |
| W7 | Opportunities | "First 5-session grade after 12-30" was wrong for Opportunities: it is graded at 20 sessions | screener-opps.server.ts gradeOppsRecords | corrected here (upgrade 5); first Opportunities grade 2027-01-21 |
| W8 | explosive-spark-day | No record on days the board holds 90 names or fewer | 4 of 9 sessions | not a plumbing fault (its registered rule); the board's shrinking universe on those days is the cause: next round, read why the board held under 60 names on 12-15, 12-22 and 12-23 |
| W9 | swing2-top20-day | 3 sessions missing; cause not proven | slots, write times | the check route prints the step's own notes; likely the late five-family list plus a Yahoo pause until the 13:00Z give-up (then an empty list writes no record), not confirmed |
| W10 | props-inj-late | No row on a game day whose pre-kickoff read failed | design | stated in the entry (silent without the read) |
| W11 | Weather station obs trend | Not stored as a history | kv weather-live:metar keeps the latest only | not changed: storing it is a new data path; listed next round |

## Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

1. `GET /api/jobs?mode=models3-tie-void` (dry) should print `ok: true, dry: true, found: 1, wrote: 0`, one row
   `{ id: 408996, subject: "2026_15_BAL_PIT", before: { hit: false, outcome: { score: "home 13, away 13", ... } },
   after: { hit: null, outcome: { winner: null, tie: true, reason: "tie: the line's two-way chance leaves ties out",
   voided: { by: "2026-12-25-models3-nfl-tie-row-void", rule: "2026-12-24-models2-nfl-favourite-tie-void",
   ownerYes: "2026-12-25", ... } } } }` and the note "dry: would void 1 row(s); run again with write=1".
   - Write: `GET /api/jobs?mode=models3-tie-void&write=1` should print `ok: true, dry: false, found: 1, wrote: 1` and
     "voided 1 row(s) under 2026-12-24-models2-nfl-favourite-tie-void (owner yes 2026-12-25)".
   - Run again (dry or write): `found: 0, wrote: 0, alreadyVoid: [408996]`, "dry: nothing to void" / "nothing to void".
   - If it prints `ok: false` with "a level game the amendment does not list", nothing was written: stop and report.
2. `GET /api/jobs?mode=models3-check` (read only):
   - `tieVoid` as above;
   - `propsLate`: empty until the first game day after the deploy (2026-12-27: rows for slot "2026-12-27" after about
     16:10Z, several hundred, a few to a few tens `changed`, `graded` 0 until the games settle);
   - `wxEns.byDay`: from the first daily ledger after the deploy and after the first 17Z forward-log write on the new
     build, about 40 rows a day with `speaks` on the about 00Z rows; the 15 to 16Z rows silent with "no nbm figure
     stored" (the voices for that day are not written yet);
   - `buys.bestBuys5`: 2026-12-22 with `gradeSession: "2026-12-30"`, `closeStored` false until the 12-30 close is
     stored; `buys.opportunities20`: 2026-12-21 with `gradeSession: "2027-01-21"`;
   - `misses.sparkMissing`: 12-15, 12-17, 12-22, 12-23 with board sizes 49, 82, 52, 47; `misses.swing2Missing`: the
     sessions with each one's last "swing candidates" note, or null where the run notes are gone.
3. The nfl injury step's note on 2026-12-27 should carry "props late 2026-12-27: wrote N of N (K differ from ours)";
   "grade nfl injury" carries "; props late graded N" once the contracts settle.

Nothing here writes on a dry route.

## Owner questions

1. None new needed for the build. If wx-ens-v1 PASSES on 2027-02-28, may the Weather card's own chance take the three
   voices into its centre? It never uses the price.

## Not verified

- Nothing was deployed. The tie void, the late Props rows and wx-ens-v1's fields exist only after the deploy (and the
  void only after the integrator's write run).
- The late write has run only against an in-memory store with a made-up board; its first real day is 2026-12-27 and it
  depends on models2's pre-kickoff read succeeding that day.
- wx-ens-v1 depends on models2's shifted voices (written from the first 17Z forward-log run on the deployed build).
- The swing2 cause (W9).
- The in-sample Weather figures fit our spread from our stored chances; 4 to 7 station-days per set did not have every
  range's chance and were left out.

## Skipped as low value

- A spread widened to the voices' disagreement: worse in-sample.
- A wx-ens variant with our own centre in the mean: 1.60 F against 1.57 F; one version only.
- Shifting the NWS figure: its shift made it worse (1.92 F against 1.73 F).

## Ranked next round

1. After the deploy: run route 1 (dry, then write once), read route 2 daily; on 12-27 read the late Props rows.
2. The first Best buys 5-session grade (12-31 morning run): read it with `mode=sig4-best-first-grade`, score against
   SPY after costs (G2).
3. swing2-top20-day's missing sessions from the check route's notes; hand the cause to the swing track (W9).
4. Why the Explosive board held under 60 names on 12-15, 12-22, 12-23 (W8).
5. Weather: store a short history of the station's observed running high at the ledger write, so the obs-trend idea
   can be measured (W11); register nothing before it is.
6. wx-ens-v1 and wx-nws-v1 counts at 2027-01-15 (counts only).

## Checks

- failing-first: research/models3/failing-first.log (3 of 13 fail on main's files, all 13 pass on the branch).
- node scripts/narrow-tsc.mjs: exit 0 (13 files).
- Related tests (scripts/related-tests.mjs: 451 files in 38 batches of 12, under scripts/no-real-fetch.mjs, normally
  and with scripts/clock-ahead.mjs):
  - before the rebase onto c837f056: 6,444 pass, 2 fail, both timing tests at load 40 to 50 (host-lease's 250 ms gap,
    ux1's stage B replay at 5.2 s); each passed alone both ways (7 of 7, 18 of 18);
  - after the rebase: 6,492 pass, 0 fail, both ways.
- narrow-tsc after the rebase: exit 0.
- Personal-information grep of the diff: 0 hits.

## Changelog lines

- fix: The 20 December Baltimore at Pittsburgh game, a 13 to 13 tie, no longer counts as a miss for the favourite on the "likelier team" record; it is now void under the tie rule, with the owner's agreement, and its old grade is kept beside it.
- model: The Props injury test now also writes its chance again on each NFL game day after the injury report is re-read about 90 minutes before the first kickoff, so a player ruled out that day reaches the record; it never uses the exchange price and is judged on 15 February.
- model: Our Weather chance has a new test version whose centre is the average of the forward log's corrected NBM and HRRR forecasts and the Weather Service's own forecast; on past days its centre missed by 1.57 F against 2.2 F for ours; it is recorded on future rows only, never uses the exchange price, and is judged on 28 February.
- data: A new read-only check says when each buy record's first grade comes due (Best buys on 30 December, Opportunities on 21 January) and why the spark and swing records skipped sessions.
