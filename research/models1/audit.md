# models1: prediction models audit, round 1 of 20 (2026-12-24)

Owner, 2026-12-24: "audit our prediction models 20 times and upgrade any fixes each time focused on constant
improvement. Find all weakness each time and fix them". Added: "include our buy ratings and indicators in the audit".

- Brief: models1-brief.md.
- Branch builder/models1, rebased onto origin/main 03a6cfea (audit20-a changelog).
- The inventory, with every model's live score against the price and a base rate, is in
  research/models1/inventory.md.
- Not advice: no orders, no sizing.

## Reads

| What | When | Notes |
|---|---|---|
| One read of the whole `estimates` table, through `/api/jobs?backup=page&table=estimates` (read-only, cron secret) | 17:30:26Z to 17:31:31Z, database window, checked against `date -u` first | 18 pages, 87,606 rows; kept outside the repository |
| The stored season file `src/lib/nfl-season.ts` (through week 15) | | committed data |
| pipeline11's copy of `screen_days` | | an earlier read, kept outside the repository |

Not done:
- No outside host was asked, and no refused host.
- No browser was opened.
- Nothing was written to the store.
- No workflow was started.
- No registered forward challenger's outcome was read. weak3's, weak4's and this round's rows are counted only.

## Registrations (models1-a, before any outcome they name was computed)

1. **e01706f9: `2026-12-24-models1-inventory-read`** (descriptive). Committed at 17:34Z, after the read and before any
   split was computed. Its expected answer, written first, was right on 4 of 5 points:
   - Props gap: expected 0.004 to 0.008, came 0.0085 (just outside).
   - Weather gap and resolution: as expected.
   - No ties with the price, and no input stamped after its write: as expected.
   - The Props season record as the stalest input: as expected.
2. **0c3bf3ff: `2026-12-24-models1-weather-nws-blend-forward`** (wx-nws-v1). Frozen in src/lib/models1/params.ts:
   w 0.25, maxApartF 12.
   - Forward only, price-free, judged 2027-02-15. BH runs over the whole register, CR1 t ≥ 2, both halves above 0,
     at least 300 rows on at least 10 due days.
   - **Expected answer, written first: DID NOT PASS, mean d 0 to +0.003.**
   - Disclosure: w was chosen between 0.25 and 0.5 on 137 stored station-days, so it was set in-sample.
3. **0c3bf3ff: `2026-12-24-models1-economy-no-copied-pick`** (procedural amendment; owner decision "our pick never
   copies the price").

Each has its test-ledger row. Nothing is scored. No older entry was re-scored, and no verdict or bar was moved.

## Upgrades (9; honestly fewer than the 10 the round rule asks for)

"Before" for upgrades 3 to 5 and 7 is research/models1/failing-first.log: this round's tests run against main's
desk.tsx, test-ledger.ts and ledger.server.ts. 4 of 8 fail there, and all 8 pass on the branch.

| # | Kind | What the owner can now do or trust | Before | After |
|---|---|---|---|---|
| 1 | data | Every forecast's live score against the price **and** a naive base rate, from stored rows only | weak1/weak3 split Props and Weather on rows to 12-23 12:00Z; no base-rate baseline; no tie or look-ahead check | inventory.md: Props 0.2173 vs price 0.2089 vs base 0.2458 (3,596 rows, 15 days); Weather 0.1228 vs 0.1006 vs 0.1380 (980 rows, 25 days); 0 ties, 0 inputs after the write, 0 duplicate writes; 90 kinds counted |
| 2 | model | Weather's own chance gets a registered, price-free challenger aimed at resolution | nothing in our chance used the Weather Service's own figure, which the board already holds | wx-nws-v1 written as `oursNws` beside `ours` on every Weather crowd row (ledger.server.ts collectCrowd; src/lib/models1/weather-nws.ts); in-sample on 137 station-days 0.1207 vs 0.1232 (t 2.0) |
| 3 | fix | An Economy card never shows the price as "Our pick" | with no outside source the "Our pick" box held the crowd's pick ("the crowd's: we have no independent view") and the better-record line could name it ours (612 of 893 Economy rows had no own chance) | the card shows the crowd's pick once and "No pick of our own here: no outside source states a chance for this release right now." (or names the source that spoke on too few lines); the two boxes appear only when the pick is our own call |
| 4 | fix | A source that names a side of a ladder but no middle shows its own side | the "Our pick" box showed the crowd's number (`ours.value` null fell back to `crowdText`) | "<rung>: yes/no" from the source's split rung |
| 5 | fix | The tests page no longer calls weak3's Weather challenger "sharper" when its frozen k (0.65) flattens the chances | "our own Weather range chances made sharper" | "raised to one power k, fitted then frozen at 0.65, which flattens them (registered as 'made sharper')"; the register entry is unchanged (append-only) |
| 6 | data | Where Weather loses: the centre, not the spread | "resolution trails" | over 171 station-days our implied centre misses by 1.72 F and the price's by 1.28 F (slope 1.06). NWS alone misses by 1.80 F; a quarter blend with ours by 1.64 F. Widening our spread x1.25 or x1.5 made Brier worse (0.1238, 0.1267 vs 0.1232) |
| 7 | test | The challenger is pinned: frozen parameters, the registered id, no price field, does not speak on missing inputs or a board read after the write, wired in the ledger | none | src/lib/models1/weather-nws.test.ts (5 tests) and models1.test.ts (3) through scripts/models1-suite.test.mjs |
| 8 | data | Which Props ideas are not worth registering, decided from stored rows | weak3 named "late inactives, observations"; untested history ideas | point-in-time histories from the season file for 3,615 graded rows: recency half-life 4 / 6: 0.2169 / 0.2163; current team only 0.2158; usage 0.2192; fresh baseline 0.2161; stored 0.2187; price 0.2090. The stale season record (12-01 to 12-20) cost 0.0026 Brier (t -1.6); nothing else gains |
| 9 | data | The scan's stored returns are arithmetic-true | not re-checked since formulas2 | ret1 44,522 of 44,541, ret5 34,628 of 34,650, ret20 51 of 51 match the stored closes; the 41 others are later close revisions (AES 12-01) |

Also delivered: `~/.config/pulse-desk/patches/models1-forward-counts.patch`. It adds `models1Weather` to weak4's
challenger counts (the dry route `/api/bets14?mode=challengers&dry=1`). It is made against weak7's branch, because
weak7 changes both files. weak4's forward-counts test passes with it on that branch.

## Weaknesses found (fixed or not, and why)

| # | Model | Weakness | Evidence | Status |
|---|---|---|---|---|
| W1 | Weather "Our pick" | Low resolution: the centre is worse than the price's | 1.72 vs 1.28 F; RES 0.018 vs 0.038 | **challenger registered** (upgrade 2); the rest is information the price has (newer runs, MOS) |
| W2 | Weather | 18 of 378 first rows since 12-14 written without the station correction (raw blend at 2.5 F) | inventory section 1 | not fixed: the fallback is by design when the correction read fails; the row says so (`correctedBy` null) |
| W3 | Props "ours" | Resolution 0.030 vs 0.038 | inventory | no price-free history variant helps (upgrade 8); next: inactives at T-90 min (weak4's injury challenger is the registered try) |
| W4 | Props | Season record had no age guard; stuck at week 12 from 12-01 to 12-20 | cost 0.0026 Brier (t -1.6) | fixed upstream by nfl2's database copy; weak7 adds a second weekly build. A guard is listed for next round |
| W5 | Props | Calibration fitted 2026-11-30 on weeks 9 to 12, hard-coded | props-results.ts | not changed: live REL 0.0028 equals the price's; a refit would be a new version with little to gain |
| W6 | Economy "Our pick" | Showed the price as ours | 612 of 893 rows without an own chance | **fixed** (upgrades 3, 4) |
| W7 | Politics "Our pick" | No own chance on any of the 184 written rows | inventory | not a fault: the card already says "no view of its own" |
| W8 | weak3 Weather challenger | Named "sharper", but k 0.65 flattens | params file | **fixed** on the tests page (upgrade 5) |
| W9 | Weather forward HRRR voice | Over-confident and biased cold: said 47%, happened 14%; centre bias +2.78 F (NBM +1.21, NWS +0.35) | 140 station-days | not fixed: a registered record (2026-12-02-weather-forward-nbm), so a station-shifted voice would be a new version. Next round |
| W10 | NFL games | The "forecast" is the price (the favourite); a tie counts as a miss, not void | ledger.server.ts gradeNfl | not fixed: no tie in the 50 graded rows; how Kalshi settles a tie has to be checked first. Next round |
| W11 | btc15 | Graded on Yahoo's 5-minute close, not the exchange's index | ledger.server.ts gradeBtc | not a fault for our own record (it is our model of that close); would matter only against an exchange price |
| W12 | Entry / exit levels | said 50%, happened 61.9% / 39.4% | 9,780 each over 17 days | retired from pages (models9 L4); direction drift, not shown |
| W13 | Coin order flow | The stored `quoted` is the coin's mid, not a chance | rows | not scored here; its own grader judges 2027-03-07 |
| W14 | Indicators | Duplicate implementations with different conventions (simple vs Wilder RSI, EMA seeds, ATR seeds, a flat RSI of 100 in define.ts) | inventory section 3 | not changed: each feeds its own registered test, and the screener's hover already says "simple averages". Next round: one shared module when a version changes |
| W15 | Buy records (sig track) | No graded session yet for Best buys or Opportunities | 2 and 3 rows | sig7 owns them. Note for sig7: this round did not re-check the buy records' write times, which sig6's on-time route covers |
| W16 | m5 "size of move" | Rows written only when a visitor opens a page | 57 rows | not changed (registered design); the sample follows views |

## Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

1. `GET /api/bets14?mode=challengers&dry=1`, with models1-forward-counts.patch applied after weak7.
   - Expected after the first daily ledger following the deploy (about 00:00Z): `models1Weather.rows` about 40 to 45
     a day (6 stations x about 6 ranges; the 7th station when its NWS figure is in).
   - `graded` 0 until the next day's reports.
   - No outcome is selected.
2. Without the patch, the backup page gives the same count: `/api/jobs?backup=page&table=estimates&after=["673827"]`,
   counting crowd rows whose detail has a non-null `oursNws`.

Both are read-only. Nothing in this round writes on a dry route.

## Owner questions

1. Weather: if wx-nws-v1 passes on 2027-02-15, may the Weather card's own chance take the NWS figure into its centre?
   It stays our own: the price is never part of it.
2. Props: the remaining gap is late news (inactives, game script). The weak4 injury challenger is the registered try.
   Is a second read of the injury report about 90 minutes before kickoff acceptable? It is the same host, one more
   request on game days.

## Not verified

- Nothing was deployed. The `oursNws` rows exist only after the integrator's deploy and the next daily ledger.
- The Economy card was not seen rendered (no browser from this Mac). The source tests and narrow typecheck are the
  checks.
- The in-sample Weather figures take NWS from the forward log's read about 17:00Z. The ledger rows were written at
  15:00 to 16:00Z, so the forward gain may be smaller.
- My refit of our chance to a centre and spread failed on 25 of 162 station-days, which are left out.
- The forward-counts patch was tested on weak7's branch, not on main.

## Skipped as low value

- A Props recency, current-team or usage challenger: each was measured on stored rows and none gains (upgrade 8).
  Registering one would spend a whole-register test on a known non-gain.
- A wider Weather spread: it made Brier worse.
- Unifying the duplicate indicators now: every copy feeds a registered test, so this would be churn without a decision.

## Ranked next round

1. Read `models1Weather` counts (dry route) daily from 12-25. Check the NWS figure is present on most station-days.
2. HRRR and NBM forward voices: register a station-shifted version (the same 21-day shift our own chance uses). The
   +2.8 F and +1.2 F centre bias is the largest single fault found.
3. Props season-record age guard: say on the Props card and in the row when the record is a week or more behind the
   finished games.
4. NFL game ties: check Kalshi's tie settlement, then void ties by amendment.
5. Weather: the 15:00 to 16:00Z write is before the 12Z model runs land. Measure the price's and our centre's miss by
   write hour from weather-fwd (17Z) against the ledger (15Z), to see whether a later write would narrow the gap.
6. Re-read the inventory after Christmas (12-28) with weak4's and weak3's first forward counts.
7. Model tab cards and the model portfolio: check each card's wording against its register verdict.
8. Indicators: one shared module the next time any indicator-based version is registered.

## Checks

- Related tests (`node scripts/related-tests.mjs`): 413 files before the last rebase and 417 after. They are the
  related tests, their importers' tests, test-list, test-figures, the test-ledger tests and every scripts/*.test.mjs.
  All ran in batches of 12 under scripts/no-real-fetch.mjs, normally (35 batches) and with scripts/clock-ahead.mjs
  (35 batches, after the rebase onto d60e0984).
  - Normal: 3,021 passed, 3 failed. Ahead: 3,054 passed, 1 failed.
  - All four failures are timing tests, failing while the machine's load average was 30 to 96:
    - audit18's host-lock note: "0.3 s behind its own" appeared.
    - host-lease's 250 ms gap: "starts 194 ms apart".
    - ux1's 3-second replay: 6,640 ms. It also failed on main's files under the same load (4,042 and 3,160 ms).
  - Re-run alone at load 6.6, each passes: ux1 18 of 18, host-lease 7 of 7 normally and 7 of 7 ahead, audit18's
    suite. audit18 also passed twice on the branch and twice on a clean main.
- At low load: scripts/models1-suite (2 of 2), test-list, test-figures, test-ledger and tabs41 all pass.
- `node scripts/narrow-tsc.mjs`: exit 0. It checked 7 changed TypeScript files: desk.tsx, ledger.server.ts,
  test-ledger.ts and the four models1 files.
- Failing first: research/models1/failing-first.log. 4 of 8 tests fail on main's desk.tsx, test-ledger.ts and
  ledger.server.ts; all 8 pass on the branch.
- The diff was grepped for personal names, local paths and mail addresses: none.

## Changelog lines

- fix: An Economy card with no outside source of its own no longer shows the exchange's pick in the "Our pick" box; it names the crowd's pick once and says this site has no pick of its own there, so "Our pick" always means our own call.
- fix: Where an outside source names a side on one line of an Economy ladder but gives no middle, "Our pick" now shows that side instead of the crowd's number.
- fix: The tests page now says the frozen Weather power test flattens our chances (its power is 0.65), instead of calling it sharper.
- model: Our own Weather chance has a new test version that moves its centre a quarter of the way toward the Weather Service's own forecast for the day; it is recorded on future rows only, never uses the exchange price, and is judged on 15 February.
- data: A new audit scores every forecast the site makes against the exchange price and against a plain base rate from stored rows: both our Props and Weather chances beat the base rate but trail the price on how well they separate outcomes, not on calibration.
