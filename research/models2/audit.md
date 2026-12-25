# models2: prediction models audit, round 2 (2026-12-24 to 12-25)

Owner, 2026-12-24: "audit our predictions models 20 times and upgrade any fixes each time focused on constant
improvement. Find all weakness each time and fix them", and "include our buy ratings and indicators in the audit".

- Brief: models2-brief.md (items 1 to 8, from research/models1/audit.md's ranked list).
- Branch builder/models2, started on origin/main b105324d (models1 and weak7 deployed: /api/version served b105324d at
  23:01Z), rebased onto 7464dc05 (sig8-a changelog), then onto 68521cd7 (audit21-a changelog) as builder/models2-r3.
- Not advice: no orders, no sizing.

## Reads

| What | When | Notes |
|---|---|---|
| `/api/version` | 23:01:28Z | build b105324d |
| The whole `estimates` table, through `/api/jobs?backup=page&table=estimates` (read-only, cron secret) | 23:01:34Z to 23:02:36Z, database window, `date -u` checked first | 19 pages, 90,708 rows; kept outside the repository |
| The `estimates` rows after id 685733, same route | 2026-12-25 04:00:00Z to 04:00:09Z, database window, `date -u` checked first | 1 page, 1,270 rows (ids 686226 to 698311, written 12-24 23:08Z to 12-25 03:38Z); kept outside the repository |
| GitHub's release listing for nflverse `injuries` (`gh api`, the host the NFL desk already reads) | 2026-12-25 03:47Z | one listing: `injuries_2026.csv.gz` updated 2026-12-24T17:01:18Z |
| The committed season file `src/lib/nfl-season.ts` (through week 15) | | committed data |

Not done:
- No outside host, and no refused host, was asked. No browser was opened. Nothing was written to the store. No workflow
  was started.
- No registered forward challenger's outcome was read: weak3's, weak4's, weak7's and models1's rows are counted only.
- Kalshi's NFL tie rule was not read: it is not in the repository, and the stored `bet_rules` table has no read-only
  route (no new host was asked). See upgrade 3: the amendment does not depend on it.

## Registrations (models2-a, each before any figure it names was computed)

1. **`2026-12-24-models2-forward-plumbing-read`** (descriptive). Committed 23:06Z, after the read and before any count or
   split was computed. Its expected answer, written first, against what came:
   - (1) oursNws on 80% or more of Weather rows since the deploy: **not yet readable** at 23:01Z (no Weather row has been
     written by the new build: the 37 Weather rows since 16:00Z were all written by the build before it, none has the
     `oursNws` key). Read again at 04:00Z: the 41 Weather rows written by the models1 build (40 at 00:08Z, 1 at 02:38Z, all for 12-25) carry the key; **28 of 41 (68%) have a chance: wrong, below 80%**. The 13 silent rows are every contract of two stations (Miami 6, KXHIGHTBOS 6: no NWS centre stored) and the one NYC low contract first written at 02:38Z while the other four, written at 00:08Z, have a chance. Why each is silent cannot be read: no reason is stored (W2, fixed by upgrade 6; W17). Of the 28: 0 equal to our own chance, 0 equal to the price.
   - (2) no duplicate ticker-day, no late stamp, no tie with the price, no version stamp missing: **right on the first
     three** (0 duplicate ticker-days in 14,412 crowd rows; 0 inputs stamped after the write; 0 challenger chances equal
     to the price); **wrong on the fourth**: no challenger field carries a version stamp (fixed for wx-nws-v1, upgrade 6).
     weak7 rain v2 0 rows and weak4 gas 0 rows: **right**.
   - (3) the price's centre 0.1 to 0.3 F better at 17Z than at 15Z: **wrong, smaller**: 0.04 to 0.06 F (upgrade 2).
   - (4) Props rows a week or more behind: none after 12-21: **right** (0 of 646 rows that store the week); before 12-23
     rows did not store the week at all, so "many from 12-01 to 12-20" could not be counted from the rows.
   - (5) no buy record graded: **right** (upgrade 8).
   - (6) no NFL tie: **wrong**: one tie, graded a miss (upgrade 3).
2. **`2026-12-24-models2-weather-voices-station-shift-forward`** (wx-fwd-shift-v1). A new version of the frozen
   `2026-12-02-weather-forward-nbm` voices nbm and hrrr. Frozen in src/lib/models2/params.ts (window 21 climate days, at
   least 7 misses, spread 2.5 to 6 F), chosen a priori before any shifted figure was computed.
   - Judged against the same voice unshifted, never against the crowd, so the frozen entry's kill clause is untouched.
   - Judged 2027-03-31, each voice on its own: 300 station-days on 30 dates, t >= 2 by date, both halves, BH.
   - **Expected answer, written first: HRRR PASSES; NBM PASSES with a smaller gain or DID NOT PASS.**
   - Disclosure (in-sample replay, computed after registration, not a test): on the 77 stored station-days per voice
     that have 7 earlier settled misses (11 dates), range Brier unshifted against shifted: NBM 0.768 to 0.736
     (t 1.89, both halves above 0), HRRR 0.988 to 0.885 (t 1.95, halves +0.014 and +0.177). The crowd's mids: 0.578.
     Hits of the likeliest range: NBM 25 to 36 of 77, HRRR 12 to 14, crowd 38. Mean shift +1.23 F (NBM), +3.05 F (HRRR).
3. **`2026-12-24-models2-nfl-favourite-tie-void`** (procedural amendment). From the grader change on, a game that ends
   level is void on the "likelier team" rows.
4. **`2026-12-25-models2-injury-report-pre-kickoff-read`** (owner YES 2026-12-25; registered 03:52Z, before the read
   existed). A new input-timing version of `2026-12-08-nfl-injury-benefit-forward` (inj-v1), whose data line reads the
   report "as read by the core loader, at most every 6 hours". Rule, test, pass rule and the estimate's version string
   are unchanged. Two cells: (1) counted, never judged: how often the game-day read finds a changed report; (2) inj-v1's
   own test on the rows whose final write came from the game-day read (`detail.reportRead.kind` 'pre-kickoff'), apart
   from inj-v1's cell.
   - **Expected answer, written first: (1) a changed report on at most a third of game days; (2) TOO FEW TO TELL by
     2027-02-15.** Seen before it: the asset time above, and no injury row's outcome.
   - It does not change weak4's oursInj (written at the daily crowd write, not before kickoff): W5 stands.

Each has its test-ledger row. Nothing is scored. No older entry was re-scored, no verdict or bar moved, no frozen
record edited (wx-fwd-shift-v1 is written beside the frozen voice, whose figure, spread, pick and quoted chance are
unchanged).

## Score table update (stored rows only; same scoring as models1's inventory)

Nothing new was graded between models1's read (17:30Z) and this one (23:01Z) in the two scored groups, so the table
stands as models1 left it:

| Group | Rows with ours | Due days | Brier ours | Brier price | Brier base rate | Ours minus price (t) | RES ours / price |
|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | **0.2089** | 0.2458 | +0.0085 (2.6) | 0.0299 / **0.0383** |
| Weather | 980 | 25 | 0.1228 | **0.1006** | 0.1380 | +0.0222 (4.3) | 0.0178 / **0.0376** |
| NFL "likelier team" (the line's chance, not ours) | 50 graded, 1 a tie | 14 | (line) 0.2254 | | 0.2446 | | |
| Forward voices (weather-fwd, range Brier, 77 station-days with a shift) | NBM 0.768, HRRR 0.988 unshifted; 0.736 and 0.885 shifted (in-sample) | 11 | | crowd 0.578 | | | |

New this round (descriptive, no verdict):

| Record | Graded | What came |
|---|---|---|
| Unusual call volume (opt-call), 10 sessions vs SPY | 151 rows, 2 signal days | beat SPY 55 of 151 (36%), mean excess -0.43% (t -0.4 over 2 days): too few days to tell |
| Unusual put volume (opt-put) | 68 rows, 2 days | 38 of 68 above SPY, mean excess -0.07%: too few |
| Explode-next chances (c4-explode, 25% move by the report) | 27 rows, 5 days | said 3.2%, happened 3.7% (1 of 27); Brier 0.0367 against 0.0359 for its base factor alone: too few |
| Best buys, Opportunities, Buy signal, wide screener, Undervalued, model portfolio | 0 graded sessions | first Best buys and Opportunities 5-session grades after the 2026-12-30 close; Buy signal and screener at 20 sessions (from 2027-01-13) |

## Upgrades (10)

"Before" for upgrades 3 to 7 is research/models2/failing-first.log: 5 of the round's 11 tests fail on main's files; all 11
pass on the branch.

| # | Kind | What the owner can now do or trust | Before | After |
|---|---|---|---|---|
| 1 | data | Every price-free challenger's forward rows are checked for plumbing before any is judged | not checked since they were written | 14,412 crowd rows: 0 duplicate ticker-days, 0 inputs stamped after the write, 0 challenger chances equal to the price; weak3 Props 189 rows and Weather 41 since 06:00Z; weak4 Props 155 (153 equal to ours, "no listing"; 2 changed); weak4 Weather 0 (its local-hour rule; first rows due about 00:10Z 12-25); weak7 rain v2 0 (the normals are not stored yet); weak4 gas 0 (AAA refused, EIA paused) |
| 2 | data | Moving the Weather write later would not close the gap: the decision can stop being asked | models1 listed "15Z write before the 12Z runs" as a lead | on 140 station-days with the same contracts at both writes, the price's centre misses by 1.743 F at the ledger's 15Z write and 1.678 F at the forward log's 17Z write (0.064 F, t 1.8; full ladders only: 74 days, 0.041 F, t 1.4). Our own centre at 15Z: 2.113 F. A naive comparison over each write's own listed contracts showed 0.655 F (t 5.0): that was the partial ladders, not the hour |
| 3 | fix | An NFL game that ends level no longer counts against the favourite on the "likelier team" record | 2026_15_BAL_PIT (13 to 13, 2026-12-20) graded a miss: the line's two-way chance leaves ties out | a tie is graded void (hit null, reason "tie: the line's two-way chance leaves ties out"), registered first (2026-12-24-models2-nfl-favourite-tie-void); rows already graded stay as stored |
| 4 | model | The forward log's NBM and HRRR voices get a registered, price-free, station-shifted version | the frozen voices use the raw figure at 2.5 F (HRRR +2.78 F cold, NBM +1.21 F) | wx-fwd-shift-v1 written beside each frozen nbm and hrrr row as `shifted` (shift, sd, spread, n, centre, pick, chances), from that voice's own settled misses at the station, D-22 to D-2; silent with `shiftedWhy` under 7 misses; the frozen fields are unchanged |
| 5 | data | The challengers' count route says why models1's Weather challenger was silent | `models1Weather` reached main in the integrator's follow-ups (40fc4530) after this round started; a silent row still had no reason to count | `models1WeatherSilent`: rows written by a build carrying wx-nws-v1 (they name `nwsV`) where it was silent, by its stored reason; still no hit or outcome selected |
| 6 | data | A Weather row on which wx-nws-v1 is silent says why, and every row names the version | a null oursNws could be a missing NWS figure, a figure 12 F away, no station correction or a plumbing fault, with nothing stored to tell | `oursNwsWhy` ("no NWS figure", "NWS figure too far from the blend", "no station correction", ...) and `nwsV: "wx-nws-v1"` on every Weather crowd row; models1's frozen figures and chance are unchanged |
| 7 | feature | The Props card says when the player histories behind our chances lack finished games | the season record sat at week 12 from 12-01 to 12-20 (models1: cost 0.0026 Brier) and neither the card nor the rows said so; the rows stored the week only from 12-23 | the board counts the finished games (more than two days ago, the daily health item's rule) the season record lacks (`seasonBehind`), each Props row stores `seasonMissing`, and the card (desk.tsx, uiux8's file: models2-desk-props-age.patch) adds one line only when games are missing |
| 8 | data | Which buy ratings and indicators have a forward record that can be read yet | "first grade after 12-30" | 36 day-list kinds: none written before its session's close, no duplicate list for a session; no buy list graded; three graded indicator records read above (options flow, explode-next): too few days; swing2-top20-day missed 3 sessions (12-16, 12-17, 12-23) |
| 9 | data | The Model tab's and model portfolio's words match their verdicts | models1 fixed one ("sharper") | all 520 test-ledger rows read: 90 carry "beats", "passed" or similar; every one is phrased as the question ("Whether ... beats") or names a part that did pass; the model portfolio's "its history test did not pass" matches NO EDGE |
| 10 | feature | The NFL injury news reads the injury report once more on each game day, about 90 minutes before the first kickoff (owner YES) | the report behind the injury rows could be up to 6 hours old at the one-hour freeze; a player ruled out on the day missed the row | one request a game day (the injuries file alone, through politeFetch, github.com only) 90 to 125 minutes before the day's first kickoff replaces only the stored report and records `preKickoff {at, kickoff, changed, week}`; the injury step takes its turn at once; its rows store `reportRead {kind, at}`; a refusal pauses github.com for a day, no retry. Tests: src/lib/models2/pre-kickoff.test.ts (4) |

## Weaknesses found (fixed or not, and why)

| # | Model | Weakness | Evidence | Status |
|---|---|---|---|---|
| W1 | NFL "likelier team" | A tie graded as a miss | 1 of 50 graded rows | **fixed forward** (upgrade 3); the 12-20 row stays a miss: owner question 1 |
| W2 | wx-nws-v1 | A silent row stored no reason, and no row named the version | detail keys of every Weather row | **fixed** (upgrade 6) |
| W3 | Challenger counts | models1Weather missing from the dry route; silent rows not counted by reason | forward-counts.ts | models1Weather fixed on main by the integrator's follow-ups; silent reasons **added** (upgrade 5) |
| W4 | weak3/weak4/weak7 challengers | No version stamp on oursObs, oursInj, oursRain, oursRain2, oursGas | 0 of 155 oursInj rows carry one | not fixed: their writers are frozen with their entries and the params files are pinned by tests; the version is the git history of each params file |
| W5 | weak4 Props injury challenger | Its judged cell (oursInj differs from ours by 0.005 or more) has 2 rows of 155 in the first 14 hours; the bar is 150 on 6 due days by 2027-02-15 | counts only | not fixable without a new entry; likely TOO FEW TO TELL. Reported for the record; owner's open question (a second injury read about 90 minutes before kickoff) would raise it |
| W6 | Forward voices | HRRR and NBM biased cold and too sure | +3.05 F and +1.23 F mean shift on 77 station-days | **new version registered** (upgrade 4) |
| W7 | Weather "Our pick" | Resolution, not the write hour | upgrade 2 | not a write-hour fault; wx-nws-v1 is the registered try; the rest is information the price has |
| W8 | Props season record | No age guard on the card or the row | models1 W4 | **fixed** (upgrade 7; the card line is a patch for uiux8's file) |
| W9 | Weather station correction | 60 of 503 first rows since 12-14 without it (43 on 12-14, 17 since) | rows | not changed: the fallback is by design and the row says so (`correctedBy` null) |
| W10 | swing2-top20-day (Swing ranking record) | 3 sessions missing (12-16, 12-17, 12-23); the swing-setups list for 12-16 and 12-17 was written after 00:00Z the next day | slots and write times | not fixed here (the swing track's files, swing2.server.ts): next round, read its run notes |
| W11 | explosive-spark-day | 3 sessions missing (12-17, 12-22, 12-23) | slots | as W10 |
| W12 | breakout-day | rows carry no version or registerId | detail keys | not fixed (sig track's writer); note |
| W13 | Explode-next (c4-explode) | Brier 0.0367 against 0.0359 for its base factor alone | 27 rows, 1 hit | too few to tell; read again at 100 graded |
| W14 | Unusual call volume | beat SPY 36% of 151 | 2 signal days | too few days; read again at 10 days |
| W15 | Kalshi rules text | No read-only route to the stored rules (bet_rules) | backup.ts table list | not changed: the tie amendment does not need it; a read route would be a new data path |
| W16 | Buy records | None graded | 0 sessions | by design until 12-30; first read in round 3 or 4 |
| W17 | wx-nws-v1 | Silent on 13 of its first 41 rows (two whole stations and one late-listed contract), reasons not stored | 04:00Z read | the reason is stored from the deploy (upgrade 6); read the reasons in round 3 |
| W18 | NFL injury news (inj-v1) | The report behind a row could be up to 6 hours old at the freeze | loader code (CORE_KEEP_MS 6 h) | **fixed forward** (upgrade 10, registered first) |
| W19 | NFL desk core loader | Its own five-file read uses plain fetch, not the pacer (the injury section's reads do use politeFetch) | nfl-data.server.ts loadNflCore | not changed: out of this round's scope and it already pauses on any refusal; next round |
| W20 | inj-v1 judging | tally() does not yet set the game-day-read rows apart | nfl-injury.ts tally | not needed until inj-v1 is judged (60 cases or 2027-02-15); next round, before any judgement |
| W21 | Code comment | nfl-injury.server.ts says nflverse rewrites the injuries file near 07:00 UTC; the asset read 03:47Z was updated 17:01Z | release listing | not changed (comment only); the game-day read does not depend on it |

## Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

1. `GET /api/bets14?mode=challengers&dry=1`
   - should print `models1Weather` with `rows` above 0 after the first daily ledger on the new build (about 40 to 45 a
     day), `graded` 0 until the next day's reports, and `models1WeatherSilent` `{ rows: N, why: {...} }`, with most
     silent rows under "no NWS figure" or "no station correction" and none under "no reason stored".
   - The existing cells (weak3, weak4, weak7) print as before.
2. The forward log after the first 17:00Z to 18:59Z write on the new build: `/api/jobs?backup=page&table=estimates&after=["<newest id>"]`
   should show each `<station>|nbm` and `<station>|hrrr` row with a `shifted` object
   `{ v: "wx-fwd-shift-v1", shift, sd, spread, n, center, pick, chances }` (n about 18 to 21; HRRR shift about +2 to +4
   F at most stations, NBM about +1), and the frozen `center`, `spread: 2.5`, `pick` and `quoted` as before. The nws and
   crowd rows have no `shifted`.
3. NFL: after the next tie (rare), `gradeNfl`'s row shows `hit: null` and `outcome.tie: true`. No dry route needed:
   the collector's run note `nfl graded N` counts it.
4. Props: the Props board answer carries `seasonBehind: { missing: 0, oldestKickoff: null, days: null }` while the
   season record is current; each new Props crowd row stores `seasonMissing: 0`.
5. NFL game-day read (upgrade 10): on the next game day (2026-12-27; first kickoff about 18:00Z), the collector's
   note line is unchanged (kv is not served by the backup route, so the store's `preKickoff` is not read directly).
   `/api/jobs?backup=page&table=estimates&after=["<newest id>"]` after 16:40Z should show `nfl-injury-benefit` rows for
   that day's games with `made_at` after the read and `detail.reportRead: { kind: "pre-kickoff", at }`, `at` between
   15:55Z and 16:30Z (the 16:07Z collector run, normally); rows written before it show `kind: "core"`. If the read
   failed, every row stays `kind: "core"` and nothing more is asked that day.

Nothing here writes on a dry route.

## Owner questions

1. NFL: the one tie (Baltimore at Pittsburgh, 13 to 13, 2026-12-20) stays graded a miss in the store. May the integrator
   re-mark that one row void (one update, listed in the amendment)? Without a yes it stays as stored.
2. Answered YES 2026-12-25 and done (upgrade 10, registered first). Left for the owner: weak4's Props injury challenger
   (oursInj) is written at the daily crowd write, so this read does not reach it; moving that challenger's write later
   would be a new entry. Should round 3 register one?

## Not verified

- Nothing was deployed. The shifted voices, `oursNwsWhy`, `models1Weather` counts and `seasonMissing` exist only after
  the integrator's deploy and the next writes.
- The Props card line was not seen rendered (no browser from this Mac); the patch applies to main and to uiux8's working
  copy (checked with `git apply --check` only).
- Kalshi's own NFL tie rule (not read; see W15).
- The in-sample replay of the shifted voices uses rows the settler graded; at the 17Z write the newest settled day is
  usually D-3, so forward n is about 18 to 20, not 21.
- The game-day injury read has run only against the fake GitHub in its tests; its first real read is on 2026-12-27.
- The clock-ahead pass of the 442 related files on the final head.
- Why the 13 wx-nws-v1 rows were silent (no reason stored before upgrade 6).

## Skipped as low value

- A Kalshi rules read route for one tie: the amendment stands on the line's two-way chance.
- Version stamps on weak3/weak4/weak7 challenger fields: their files and params are pinned; adding fields there would
  touch frozen writers for no decision.
- Re-running the full inventory: nothing new graded since models1's read.
- sig8's conventions module (src/lib/sig8/conventions.ts) is not on main yet; nothing here imports it. The indicator
  conventions it pins were checked by sig8; this round adds no indicator surface.

## Ranked next round

1. Read `/api/bets14?mode=challengers&dry=1` and the forward log's first shifted rows after the deploy (dry routes 1, 2).
2. The first Best buys and Opportunities 5-session grades after the 2026-12-30 close: score them against SPY after costs
   with the sig track's record (read-only).
3. swing2-top20-day and explosive-spark-day missing sessions (W10, W11): read their run notes, hand the cause to the
   swing and explosive tracks.
4. Unusual call/put volume and explode-next at 10 signal days (W13, W14).
5. NFL: read the first game day's `preKickoff` record and rows (dry route 5); set inj-v1's tally apart by `reportRead` (W20); put the core loader's read through the pacer (W19).
6. Weather: our centre is 0.37 F worse than the price's at the same 15Z write; read wx-nws-v1's first forward counts
   and, at 2027-01-15, its running count (counts only).
7. A read-only route to the stored rules text (bet_rules), if any other rule question comes up.

## Checks

- failing-first: research/models2/failing-first.log (5 of the first 11 tests fail on main's files, all pass on the branch);
  src/lib/models2/pre-kickoff.test.ts (4) cannot run on main (its module is new) and passes on the branch.
- Related tests (scripts/related-tests.mjs: 442 files, 37 batches of 12), on the branch rebased onto 458e0c57, with
  scripts/no-real-fetch.mjs: 3,380 pass, 1 fail: ux1.test.ts "stage B ... well under a second" (5.1 s against a 3 s
  bar at load about 40; it passed 11/11 alone in the earlier round and is not touched by this branch). The clock-ahead
  pass was still running at hand-back (see Not verified).
- After the final rebase onto 68521cd7 (audit21's appends kept on both sides of register.json and test-ledger.ts): the
  focused set (models2, pre-kickoff, nfl-data.server, nfl-injury, nfl-injury.server, test-ledger, register checks,
  fetch-guard, weak4 forward counts) both ways; see the report.
- node scripts/narrow-tsc.mjs: exit 0 (17 files).
- Personal-information grep of the diff (owner name, local paths, mail addresses): 0 hits.
- e2e2-spikes-ledger.patch: `git apply --check` passes on top of this branch; not applied.
- models2-desk-props-age.patch: `git apply --check` passes on main 458e0c57.

## Changelog lines

- fix: An NFL game that ends in a tie no longer counts as a miss for the favourite on the "likelier team" record; the betting line's win chance leaves ties out, so a tie is now void.
- model: The forward weather log's NBM and HRRR forecasts now also carry a version corrected by each one's own recent miss at the station, with its spread widened to that miss; it is recorded on future rows only, never uses the exchange price, and is judged against the uncorrected forecast on 31 March.
- feature: The Props card now says when the player histories behind our chances lack finished games, and how many, so a stale season record can no longer go unnoticed as it did from 1 to 20 December.
- data: Each Weather row now says why the Weather Service challenger gave no chance when it gives none, and names its version, and the challengers' counts now include that challenger.
- feature: On each NFL game day the injury news now reads the injury report once more, about 90 minutes before the first kickoff, so a player ruled out that day reaches the record; it is one extra request a game day to the same source.
- data: A new audit checked every price-free challenger's stored rows for duplicates, late inputs and copies of the price (none found), and showed that writing the Weather rows later in the day would not close the gap to the exchange price.
