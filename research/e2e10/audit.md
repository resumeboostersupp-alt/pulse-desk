# e2e10: data end to end, round 10 of 40 (2026-12-26). Focus G1 (inputs of the Props records), G4.

Brief: briefs/e2e10-brief.md (same rules as e2e7). Built on refs/remotes/origin/main 3f4b5bf8 (the deployed build at
15:03Z). Not advice: no orders, no sizing; the site's pick is its own.

## Live readouts (cron-secret routes, inside the windows; `date -u` before each call)

| Read | When (UTC) | What it said |
|---|---|---|
| `/api/version` | 15:03:37 | build 3f4b5bf8 (main head: e2e9 and bp1 deployed) |
| `family=e2e9&step=div-disagree` | 15:03:38 | 16 payments Marketstack lists at another amount on today's basis; inside a shown 5-year return 1, 10-year 1 (1 would move by more than a point a year); recompute matches the tab on 2 of 2; CMBT 2024-05-22 listed |
| `family=dividends&keep=50` | 15:03:53 | div-event-yield bad 124 (as expected, unchanged); causes: same payment 73, same payment before a later split 33, another amount 16, no second source 2 |
| `mode=models5-check` | 15:04:26 | Props rows by write day: from 12-24 every row stamped seasonFrom database (week 15, then 16 from 12-25); repeat pairs 100% identical (as models5 found) |
| estimates pages after id 710877 (backup route, read only; Props crowd rows' structural fields and props-book kickoffs kept, outcomes and challenger fields dropped) | 15:30:19-15:30:22 | 3 pages; 431 Props rows written 12-25 12:00Z to 12-26 15:00Z; 259 matched a stored kickoff: Kalshi's close is kickoff + 48 h on 259 of 259, hoursLeft minus hours to kickoff is 48 on 259 of 259, written after kickoff 0 |
| `family=e2e9&step=coin-basis` | 15:30:31 | samples oldest 2026-12-25T13:30Z (about 26 h back: the merge lands since fix 9); the board copy read 15:09:57: 0 rolling-24h, 18 utc-day, 0 agree, each "a kept sample now exists for that time (merged after the read)" |
| `/api/quotes?board=crypto`, twice | 15:30:33, 15:31:18 | Kraken 18 of 18 `utc-day` both reads (190 others rolling-24h) |

Item 2 (coin-basis after about 11:00Z 12-27) is not reached in this round: the reads above are a day early and are
not the judged read. They already show the samples reaching kv with a 26-hour reach; the board copies of 15:09Z were
written by an instance whose samples lacked the 24-hours-back point when it read. The read to judge is the one the
brief names (both routes after 11:00Z 12-27, twice); if it still says utc-day with the samples 26 h deep, the board's
own read of the samples needs the merge awaited inside the window: an owner question (fast-lane rule), not changed here.

Item 3, against e2e9's expected counts:
- bad 124: as expected (exact).
- "before a later split" 33 against "about 45"; "another amount" 16 against "about 3 to 5". The 16 are five listings:
  DEC 12 payments (2021-2023, Yahoo 0.80-0.88 against Marketstack 0.04: a ratio of about 20, the 1-for-20 share
  consolidation before its US listing, which Yahoo's own split list does not carry), LENZ 1 (ratio 7.0, its 1-for-7
  reverse split of March 2024, also not on Yahoo's split list), AIV 1 (ratio 10.0), TG 1 (5.97 against 6.09, 2%
  apart: a real small disagreement) and CMBT 1 (4.57 against 1.08: the one real disagreement e2e9 named). By listing,
  5, inside e2e9's "3 to 5"; by payment, 16, because e2e9's sample of 14 held one DEC payment and DEC has twelve.
- Only CMBT sits inside a shown return (5-year 27.5% a year, 23.0% on Marketstack's amount; 10-year 19.3% against
  17.2%). No DEC, LENZ, AIV or TG payment is inside a shown 5- or 10-year window, so no shown figure moves.

## The Props trace (brief item 1)

Every figure on the Props page and in the Props ledger rows, from its source to the stored row and the pixel. Sources:
Kalshi's market list (the server's queued reader, KXNFLRSHYDS / KXNFLRECYDS / KXNFLREC, 1,000 a page, 150 ms apart),
the season record (nfl-season.server.ts: the newer of the built-in file and the database copy), the NFL desk's
schedule and injury report (kv nfl-desk-core), nflverse usage (kv nflverse-props), the props-book collector's stored
sportsbook pairs (estimates kind props-book), Open-Meteo kickoff weather (kv nfl-desk-weather).

| Figure | Source -> store -> shown | Re-derived | Finding |
|---|---|---|---|
| Kalshi (cents) | yes_bid/yes_ask -> mid of the rung nearest 0.5 with ask - bid <= 0.10 -> board kv page:props -> ledger quoted -> `cents()` | mid, nearest rung, spread rule (props.functions.ts) | correct; the ledger row's price is the board's (same priceAt) |
| Line | "Name: N+" -> threshold N; settles on at least N | parseProp; propChance's `threshold - 0.5` continuity | correct |
| Projection | season record -> logFor (player id, the game's two teams) -> propChance (count + Normal, cv per stat) -> recalibrate (a -0.193, b 0.836, 11-30) -> `pct()` | worked again on 206 of 206 stored rows of 12-23/12-24 whose team's week 15 was complete in both season copies: identical to 1e-9 | correct. 841 other rows differ from the built-in file only because the file (built 12-20 20:45Z) holds 3 of week 15's games; the rows read the database copy |
| Gap | `shownGapPts(ours, crowd)`: rounded percents' difference | yes | sorting by "Gap" uses the raw difference, so two rows a point apart can sort against their shown gaps (display only, not fixed: G3) |
| Book | props-book pair (power de-vig) at exactly the line, newest slot per subject, `due_at > now()`, 600 at most | power method, slot order | the 600 cap never binds: at most 177 upcoming subjects at the sampled slots of the 12-25 export |
| Matchup rank / per game / ratio | nflverse weekly rows: what each defense gave up to the position, per game it played; rank 1 = gave up most; ratio to the league per team-game | defenceTable | rank sorts on values already rounded to 0.1 (ties broken by team name) |
| Usage trend | last-3 mean of per-game shares against the season's share of team totals in the games he played; arrow at 3 points and 10% (snaps 5) | playerContext, dirOf | as the page says; mean of ratios against a ratio of sums, disclosed |
| Ledger hoursLeft | Kalshi close_time - write time | **close = kickoff + 48 h on 5,653 of 5,653 matched rows (12-25 export) and 259 of 259 live (12-25/12-26)** | **defect of meaning: "hours left" for Props is hours to kickoff + 48** |
| Ledger due_at | close + 2 h | kickoff + 50 h | due UTC day is not the game day: 3,716 graded first rows on 15 due days but 12 game days; 4 Sunday slates split in two (the night game a day later); 12-19 and 12-20 share due day 12-22 |
| Written after kickoff | loadProps drops started games (notStarted) | 0 of 5,653 and 0 of 259 | correct |
| "scored worse than it on 402 settled lines" | props-results.ts (backtest of 11-30, weeks 9-12) | | true but stale: the live record has 3,596 graded rows (bp1: 0.2173 against 0.2089); the Data checks row "Props scoring: run 26 days ago" says so. Not changed (needs a stored live figure: bp2's scoreboard) |

What the 48 hours does to readings already made (descriptive; nothing re-scored): bp1's 1a table "written 120 h or
more before the close" is written 72 h or more before kickoff; "72 to 120 h" is 24 to 72 h; "48 to 72 h" is the last
day before kickoff. bp1's reading (ours is nearest the price on early rows; late rows lose more) stands, at kickoff-true
horizons. bp2's scoreboard cuts Props `byHoursLeft` at 0/24/36/48/72/120: for Props the bands under 48 are empty by
construction. Every Props t clustered by due UTC day uses 15 clusters where there are 12 game days (bp1 already noted
the sample is nearer four slates).

## Upgrades (numbered, with before / after)

1. **G1/G4: what a Props row's hours mean, registered and disclosed** (e2e10-a, register
   2026-12-26-e2e10-props-hours-to-kickoff). Before: hoursLeft read as hours before the game in bp1, models4 and bp2's
   scoreboard. After: the entry states hoursLeft = hours to kickoff + 48 for Props, with the counts above, and its
   expected answers for the route and the writer change.
2. **G1: Props rows store the kickoff** (writer change, handed to bp3 as `e2e10-ledger-kickoff.patch`, because bp3 is
   changing the Props ledger writer, src/lib/ledger.server.ts). Each Props crowd row gains `kickoffAt` and
   `hoursToKickoff` from the same board its price and chance come from (`kickoffFields`, e2e10/props-trace.ts).
   Before: `{hoursLeft: 101}` only. After: `{hoursLeft: 101, kickoffAt: "...", hoursToKickoff: 53}`. No chance, price or
   grade changes.
3. **G4: the Props trace route** `GET /api/collect?only=audit1&family=e2e10&step=props-trace[&days=N]`: the close
   against kickoff, rows after kickoff, first rows by hours to the close and to kickoff, due days against game days,
   our chance worked again from the season copy each row read, the kept board worked again and its price against the
   ledger rows written from it. Before: a 98,000-row export and an offline script (this round's) to see any of it.
   After: one read-only call; on the export's rows the same arithmetic gives 206 of 206 identical and 48 h on 5,653 of
   5,653. It reads no outcome and no challenger field (tested).
4. **G4: kickoffs matched across spellings** (`kickoffOf`): Kalshi's tickers write JAC and WAS, the scoreboard JAX and
   WSH; a Sunday night game keeps its slate's New York day. Used by the route; ready for bp2's scoreboard to cluster
   by game day.

Fewer than ten, honestly: the Props pipeline re-derived clean everywhere else it was checked (price, line, projection,
book, written-after-kickoff, the Book cap).

## Weaknesses found (fixed or why not)

- hoursLeft is hours to the exchange's close (kickoff + 48 h): disclosed and registered; field added forward (patch).
- Due-day clustering splits slates: reported by the route; the fix belongs in bp2's scoreboard (bp2's file, merging):
  cluster Props by the ticker's game day (`parsePropEvent(ticker).day`), registered as a change to that read.
- The season history drops games where a player had no carry, target or catch (scripts/nfl-season-lib.mjs keeps a
  line only when ra, tgt or rec is above zero), so a zero game never enters his history: the count and the mean lean
  toward yes for players who sometimes play without a touch. A model input: only a new registered version may change
  it (next round, G1); not counted here (the stored file cannot show the dropped games; nflverse snap counts can).
- The page's headline count (402) is the 11-30 backtest's; the live record's is 3,596. Needs a stored figure (bp2's
  scoreboard) before the sentence can change.
- "Gap" sorts by the raw difference, not the shown one (display; G3, last).
- Defence ranks sort rounded per-game values (ties to the team name): small, display.
- DEC, LENZ and AIV payments sit on a basis 7 to 20 times their month's close (reverse splits Yahoo's split list
  lacks): outside every shown window, no shown figure moves; the check's cause split could name them (low value).

## Registrations (e2e10-a)

- `2026-12-26-e2e10-props-hours-to-kickoff` (disclosure and a descriptive field; registered 15:15Z, before the writer
  change and before the route ran). Expected: (a) close - kickoff = 48 h on >= 99% of matched rows; (b) 0 rows written
  at or after kickoff; (c) our chance worked again identical on 100% of checked rows and of the kept board's rows when it
  read the same season copy; (d) the board's price equals the ledger rows written from the same read on 100%; (e) after
  the writer change, kickoffAt on >= 95% of new Props rows and hoursLeft - hoursToKickoff = 48 (+-1) on >= 99%; (f) game
  days fewer than due days when a slate has a night game. (a), (b) and (f) were already seen on stored rows offline and
  live (above); (c) offline on 206 rows.

## Check routes for the integrator (after the deploy, inside a window, cron secret)

- `GET /api/collect?only=audit1&family=e2e10&step=props-trace` (default 7 days): `lines[1]` "Kalshi's close is
  kickoff + 48 h on N of N; written after kickoff: 0"; `lines[3]` due days above game days; `lines[4]` "our chance worked
  again from the season copy the row read: K of K the same" (K is the rows written since the newest season copy,
  maybe 0 just after a new copy lands; then read with the next copy's rows); `lines[5]` "kept board ...: M of M rows'
  chance worked again the same; P of P ledger rows written from it carry its price" (P may be 0 when the newest ledger
  write came from an older board read); `lines[6]` "rows stamped with kickoffAt: 0" until the patch deploys, then
  `stamped.hoursLeftMinusHoursToKickoff` {"48": n} (a 47 or 49 is rounding).
- `family=e2e9&step=coin-basis` and `/api/quotes?board=crypto` twice after 11:00Z 12-27 (brief item 2, not read yet).

## Owner questions

1. None new this round. Carried: if the 12-27 coin-basis read still shows utc-day with the samples 26 h deep, awaiting
   the sample merge inside the window is a fast-lane rule change (the brief's owner question), not made here.

## Not verified

- The route on the deployed server (needs the deploy); its arithmetic was run on the 12-25 export offline.
- The writer patch live (bp3 or the integrator applies it after bp3's ledger change).
- Coin-basis after 11:00Z 12-27 (brief item 2).
- Whether DEC's, LENZ's and AIV's closes and returns elsewhere on the site carry the missing reverse splits.
- How many zero-touch games the season history drops (needs nflverse snap counts joined to the box scores).

## Ranked next round

1. Brief item 2 at 11:00Z 12-27: coin-basis twice and the quotes route twice; owner question if still utc-day (G4).
2. props-trace after the deploy: (a)-(d) of the entry; after the patch, (e) (G1, G4).
3. bp2's scoreboard: cluster Props by the ticker's game day and cut by hours to kickoff (a registered change to that
   read, bp2's file) (G1).
4. The zero-touch games: count them from nflverse snap counts; if material, a registered Props version that keeps them
   (G1).
5. The Props page's headline count from the live scoreboard once bp2's route is deployed (G4).

## Skipped as low value

- The dividend cause split for whole-ratio basis gaps (no shown figure moves).
- The Gap column's sort order and the defence ranks' rounding (display only).

## Checks

- Tests: src/lib/e2e10/e2e10.test.ts (7) via scripts/e2e10-suite.test.mjs. Related tests (433 files, 12 a batch, under
  nice): normal and clock-ahead, results in the hand-back report.
- No migration, dependency, workflow, schedule, package.json or changelog.ts edit; no file of bp3, audit27 or bp2.

## Changelog lines

- data: The hours before the game on each Props record row can now be read right: the exchange closes NFL player contracts 48 hours after kickoff, so the stored hours-left figure ran 48 hours long, and new rows also keep the kickoff itself.
- data: A read-only check now works the site's own Props chance again from the season record each row read, and the page's kept board the same way, so a fault between the box scores and the shown projection would show at once.
