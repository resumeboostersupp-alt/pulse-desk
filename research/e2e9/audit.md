# e2e9: data end to end, round 9 of 40 (2026-12-26)

Focus (briefs/focus-1225.md): G1 (beat the price) and G4 (figures correct end to end), with G2 (records graded right)
where a record's inputs are touched. Brief items from research/e2e8/audit.md's ranked list: (1) the Futures tab's roll
joins from e2e6's kept log, both forward records' input amendments first; spreads through cleanBars if a spike is found;
(2) Kraken's 24-hour basis; (3) the 49 dividend payments the two sources disagree on: size only; (4) e2e6's write-counts
for 12-28 (not readable before 12-29: not done).

How it was checked:
- Live reads, read only, inside the windows through cron-secret routes (deployed build of main): audit1
  `family=dividends&keep=130` (07:00:22Z), audit1 `family=symbols` for the 13 sampled listings (07:01:42Z),
  `/api/figures` for the Commodities price row (07:00:11Z: refused, the row is not on the figures map),
  `/api/quotes?board=crypto` (08:30:15Z, 09:00:33Z, 09:03:20Z, 09:30:20Z, 09:34:31Z), `/api/version` (09:04:01Z: build 6e36631e, main's
  head with e2e8, sig13 and models7).
- Code read hop by hop: the Futures tab (tab-extras.server.ts section: Yahoo closes -> kept joins -> newest-bar join ->
  changesFrom, realizedVol) into the two commodity direction records (directionRows/isEventRow; rollRows/rollCheck/
  rollCleanEvent) and their grades; the audit1 dividend check's SQL against Yahoo's and Marketstack's share bases;
  the Kraken coins' 24-hour change (market.functions.ts quoteWide -> e2e3/coin-day-base.ts base24 and the kv samples).
- Pure functions and hand-made rows (PGLite with every migration); before figures from main's own code on the same
  inputs (research/e2e9/failing-first.log). No outside host was asked from this machine; every test ran with
  scripts/no-real-fetch.mjs. Nothing was re-scored; no verdict, pass bar or scored entry changed.

## Live readouts

- **Kraken's 24-hour basis (brief item 2)**: `/api/quotes?board=crypto`, 208 coin rows: 190 `rolling-24h`, **all 18
  Kraken coins `utc-day`** at 08:30:15Z, at 09:00:33Z (asOf 09:00:00Z) and at 09:03:20Z (asOf 09:03:00Z),
  at 09:30:20Z and at 09:34:31Z (asOf 09:34:00Z), six reads across two windows; every other coin `rolling-24h`.
  Not yet a failure by itself: a Kraken row turns "over the last 24 h" only when the instance answering holds a kept
  sample within 45 minutes of 24 hours before, and the samples began with e2e3's deploy, which was after its merge at
  09:23Z on 12-25 (e2e4 at 12:51Z: "not yet deployed"), so 09:00Z on 12-26 was too early to expect one. But the trace
  found why it may never turn (fix 9): the samples reach kv only through a merge the board starts without waiting.

- **Dividends** (audit1 `family=dividends`, 07:00:34Z): 5,631 listings, 90,192 payments, 0 duplicates, 0 impossible,
  0 stale payers; 124 payments over 25% of their month's close: 73 Marketstack lists the same, **49 Marketstack lists
  another amount**, 2 no second source. 20 impossible marks (19 stocks, 1 fund), as e2e7.
- **The 49, sampled** (the route returns 50 of the 124; 14 of them are "another amount"; their stored splits read through
  audit1 `symbols` at 07:01:42Z): **13 of the 14 are one payment on two share bases**. Yahoo's amount is on today's
  basis (every later split applied), Marketstack's as paid; put on today's basis with the splits Yahoo's own read lists
  after the ex-day, the two agree within 2% on all 13 (ORKA 1.61 x 12 = 19.32 against 19.356; CBIO 1.43 x 100 = 143;
  QXO 3.27 x 8 = 26.16 against 26.184; VATE x10; NORD x500; SUNE x600,000 over four reverse splits; SLNH x25; VHC x20;
  TULP x7; CLRO x15 twice; SCNX x25; GYRE x1,575 over three). One disagrees: CMBT 2024-05-22, Yahoo 4.57 against
  Marketstack 1.08, no split after. So the check's "49 disagree" is mostly its own share-basis mismatch (the same one
  pipeline6 fixed in the reconcile's last-payment comparison), not two sources disagreeing: about 3 to 4 of the 49 are
  expected to stay apart after fix 4 (13 of 14 in the sample).
- **Size inside a shown return (brief item 3)**: of the 14 sampled, 8 sit inside today's 5-year window (Dec 2021 to
  Nov 2026) and 13 inside the 10-year one; the one genuine disagreement, CMBT, sits inside both. If Marketstack's 1.08
  were right, CMBT's month would compound (16.91 + 1.08) / (16.91 + 4.57) = 0.838 of what the tab uses: its 5-year total
  return a year x0.965 (about 3 to 4 points a year lower), 10-year x0.982. Which source is right is not knowable from here
  (Euronav's 2024 distributions). The full count is fix 5's route after the deploy.
- **Commodity spreads (brief item 1, second half)**: the stored Commodities price row (kv feed:commod-prices) is not
  readable through any read-only route (`/api/figures` refuses it: not on the per-tab map), and it keeps the legs' 52-week
  ranges after cleaning and roll joins, not the bars, so a raw one-day spike cannot be told from a roll's scaling there.
  No spike found; the spreads were left as they are (below).

## Pipelines traced, and where values broke

1. **The Futures tab into the two commodity direction records** (G1, G4, G2). The tab reads a year of Yahoo's
   continuous front-month closes, joins a roll only while it is the newest bar (commodities3), and hands each row's
   price, d1, vol20 and place52 to the records. From the session after a roll the old contract's closes are back: vol20
   carries the roll step for 20 sessions and place52 measures across two contracts for a year. e2e6 keeps every roll the
   Commodities tab finds at the newest bar (kv commod-roll-log:v1; all 27 listed commodity futures are on that tab under
   the same Yahoo symbol), but the Futures tab never read it. Fixed (fix 1, 2, 3), both records' input amendments
   registered first.
2. **The roll-clean record's roll-day test** (G2). Built 2026-12-14 06:06Z with tests that hand in Futures rows; at
   15:43Z the same day commodities3 made the Futures tab rewrite a rolled row's d1 to the board's day change. rollCheck
   reads that d1 as "the bars' last-step change", so on every roll the tab joins (a step more than half a point from the
   board's) the bars and the board agree and the day is written as checked: the registered ROLL DAY test could not see
   the rolls it exists to remove, a roll day could be an event, and its sd took the day in. No stored row says how many
   (a joined day's barD1 equals its board change). Fixed forward (fix 4), registered first as a procedural amendment.
3. **The original direction record's d1** (G4, disclosed, not changed). Its entry reads "the Futures tab's figures for
   that session"; since commodities3 those figures join a roll at the newest bar, so from 2026-12-14 a roll jump is no
   longer an event on its d1 while rows 12-08 to 12-11 read the raw step. Its grade (close(t+10)/close(t) on the
   continuous series) still spans rolls, as its entry says. Owner question 1.
4. **The dividend check's second source** (G4). audit1 div-event-yield compared Marketstack's as-paid amount with
   Yahoo's today's-basis amount; a payment before a reverse split read as "another amount" (fix 5).
5. **Kraken coins' 24-hour change** (G4). quoteWide reads Kraken's ticker (last price, open at 00:00 UTC), notes one
   sample per coin per half hour in the instance's memory, and measures the change from the sample nearest 24 hours
   before, within 45 minutes (coin-day-base.ts base24); without one the row keeps Kraken's since-00:00 figure and says
   so. The formula re-derives (price over the sample, the label from whether a sample was found). Two weak links: (a) the
   memory reaches kv (coin-day-samples:v1), and other instances, only by syncCoinSamples, which the board starts with
   `void` inside the database window and never awaits, so on a serverless host the read-merge-write can be cut off when
   the answer is sent; the site already hands such work to the host's waitUntil for its stored answers
   (stored-answer.server.ts hostDefer), not here (fix 9); (b) the answer is computed from memory before that merge lands,
   so the first board read on a fresh instance in a window is "since 00:00 UTC" for every Kraken coin even when kv holds
   the samples. (b) is the fast lane's rule (nothing on the answer's path waits on the database): left, and fix 7 counts
   it.

## Fixes with before and after

| # | Gap | Fix | Before (main) | After |
|---|-----|-----|---------------|-------|
| 1 | G1, G4 | The Futures tab lays the Commodities tab's kept rolls on its own closes before the newest-bar join (tab-extras.server.ts section, e2e6/roll-log.ts applyKeptJoins; kv read memoised 5 minutes, never written here). Registered first: 2026-12-26-e2e9-futures-tab-kept-rolls-direction and -roll-clean | A year of closes, a -4.4% roll 6 sessions back, kept in the log: week -3.29%, month -2.96%, year +15.66%, place52 0.76, 52-week low 434.60, vol20 22.8% | week +1.16%, month +1.51%, year +20.98%, place52 1.00, low 415.48, vol20 13.0%; price and day change identical; the row names the roll laid |
| 2 | G1, G2 | Both records keep, on a row with kept rolls laid, kj (how many) and s0 (the event without them); rows without carry neither (explosive-direction-forward.server.ts keptJoinFields; roll-clean-direction.server.ts rollRows) | Not measurable: a record row cannot say whether its event came from a roll | Hand-made: a +2.5% day, vol20 16% with the kept roll (an event) and 32% without: s 1, s0 0, kj 1; the roll-clean edge leg 0.99 joined against 0.90: s 1, s0 0 |
| 3 | G4 | The Futures tab's row says "earlier roll joined: 2026-12-21 (−4.40%)" (e2e9/kept-rolls-text.ts; market-extra.tsx), as the newest-bar join already does, because its 52-week low and high are on the joined scale | The 52-week low and high differ from Yahoo's raw closes with no word | One line under the market's name, newest first, three named at most |
| 4 | G2 | The roll-clean record's roll-day test reads the bars' own last step, (1 + d1) x (1 + gap) - 1 when the tab joined the roll (roll-clean-direction.server.ts rollCheck). Registered first: 2026-12-26-e2e9-roll-clean-roll-day-raw-step | Corn 2026-12-14 as the tab hands it after commodities3: barD1 +0.45%, roll false (a checked day, could be an event) | barD1 +4.39%, roll true, never an event; rows without a join unchanged |
| 5 | G4 | The dividend check compares Marketstack's payment after the splits Yahoo lists after the ex-day as well (audit1/checks.ts div-event-yield; new cause "Marketstack lists the same payment before a later split (a real special)", `later_splits` on each example) | ORKA 19.356 against 1.61 and CMBT 4.57 against 1.08: both "another amount" (49 live) | ORKA the same payment before a later split; CMBT another amount; the 124 stay listed (each is over 25% of its month) |
| 6 | G4 | Read-only route `family=e2e9&step=div-disagree`: each payment still apart on today's basis, whether its month is inside the window of a shown 5- or 10-year total return, and the return on Marketstack's amount (e2e9/div-disagree.ts) | Not countable | Hand-made: a 4.00 payment on a 10 close inside both windows, 1.00 by Marketstack: the 5-year return a year 6.96% against 1.92% |
| 7 | G4 | Read-only route `family=e2e9&step=coin-basis`: every Kraken coin on the board's kv copy, its change worked again from the kept half-hourly samples at the copy's read minute (e2e9/coin-basis.ts) | Not checkable from the store | Hand-made: a rolling row agrees to 1e-9, a utc-day row has no sample near 24 hours before; a wrong change is caught |
| 8 | G1, G2 | Read-only route `family=e2e9&step=kept-joins[&since=]`: the kept roll log, both records' rows with kj and s differing from s0, and each kept roll's roll-clean row marked a roll day (the three entries' expected answers) | Not countable | Hand-made: 2 rows, 1 with kj, 1 changed, 0 s0 without kj; a kept roll's row marked roll |
| 9 | G4 | The Kraken coins' sample merge (read kv, merge, write, inside the window only) is handed to the host's waitUntil, as stored answers are (e2e3/coin-day-base.server.ts syncCoinSamples, stored-answer.server.ts hostDefer) | Started with `void` and left to run on its own: 0 handed to the host | 1 handed; the merged samples written; no new database call, none outside the window |

On main, 7 of src/lib/e2e9/e2e9.test.ts's 11 tests fail (with this round's new modules copied in and a stub
keptJoinFields export so the file loads): research/e2e9/failing-first.log. The 4 that pass test the new pure helpers
or that a row without a kept roll is unchanged.

## Weaknesses not fixed, and why

- **Spreads through cleanBars** (brief item 1, second half): conditional on a spike in stored rows; none is readable
  (above). The filter only drops a one-day print three times away from both neighbours, which a front-month future has
  not shown in any stored row this track has read. Left as is; the shared filter can be put on the spread legs when a
  stored copy shows one (cheap, display only, no record reads the spreads).
- **The Futures tab only reads the log**: the Commodities price read writes it, inside the database window. A roll it
  never sees at the newest bar (its print and previous close differ from the board's, or no collector read in that
  session's window) is never joined on either tab. Counted by fix 8 (kept rolls against roll-clean roll days).
- **Rolls before e2e6's deploy** are not in the log and are never joined.
- **Roll days 2026-12-15 to the deploy** in the roll-clean record were written as checked days where the tab joined
  them; they stay as written (forward only). The amendment's mustAlsoReport discloses it.
- **The original direction record** reads a joined d1 since commodities3 (pipeline 3): disclosed, owner question 1.
- **The dividend sample** is 14 of the 49 (the route returns at most 50 examples of the 124, in no order); the full
  count is fix 5's cause split and fix 6's route after the deploy.
- **CMBT 2024-05-22**: which source is right is not knowable from the site's two sources.
- **e2e6's write-counts for 12-28**: not readable before 2026-12-29 (brief item 4).

## Registrations (e2e9-a, alone, before the code)

- `2026-12-26-e2e9-futures-tab-kept-rolls-direction` (input amendment of 2026-12-07-explosive-direction-commodity-forward:
  vol20 and place52 on kept rolls; descriptive kj, s0). Expected first: (1) exact: close and d1 unchanged, a row
  without kj unchanged, s differs from s0 only with kj; (2) a kept join laid on a row by 2027-01-08; (3) kj on at least
  5% of rows in sessions 21 to 40 after the deploy (low confidence); (4) s differs from s0 on under 3% of rows with kj,
  each within 20 sessions of a kept roll or at the 52-week edge; (5) the record's own answer unchanged.
- `2026-12-26-e2e9-futures-tab-kept-rolls-roll-clean` (input amendment of 2026-12-14-m6-commodity-direction-roll-clean-
  forward: place52 on kept rolls; kj, s0). Expected first: (1) exact: close, barD1, boardD1, boardLive, roll, sd
  unchanged; s differs from s0 only with kj and only at the 52-week edge on one reading; (2) a kept join by 2027-01-08;
  (3) s differs from s0 on under 2% of rows with kj.
- `2026-12-26-e2e9-roll-clean-roll-day-raw-step` (procedural amendment of the same record: the roll-day test's input
  restored to the bars' own last step). Expected first: (1) exact: no rollJoin, no change; with one, roll true and s 0;
  (2) at least 80% of kept rolls on listed markets from the deploy to 2027-02-26 have a roll-clean row marked a roll day
  the same session; (3) roll days at least twice the earlier rate (judged only if the earlier rate is above 0). Entered
  at 07:12Z, after fixes 1 to 3 and 5 to 7 were written and before fix 4's code.

## Read-only checks for the integrator (inside the window, cron secret, after this branch is deployed)

- `GET /api/collect?only=audit1&family=dividends&keep=50`: `div-event-yield` causes gain "Marketstack lists the same
  payment before a later split (a real special)" (expected about 45) and "Marketstack lists another amount" falls from
  49 to about 3 to 5; bad stays 124 (each is still over 25% of its month's close); examples carry `later_splits`.
- `GET /api/collect?only=audit1&family=e2e9&step=div-disagree`: `lines[0]` names the payments still apart (about 3 to
  5); `lines[1]` how many sit inside a shown 5- and 10-year return and how many would move by more than a point a year;
  `lines[2]` "the check's own recompute matches the tab's shown return on N of M" with N = M (else the recompute is not
  the tab's and the sizes are not to be read). CMBT 2024-05-22 should be in `list`.
- `GET /api/collect?only=audit1&family=e2e9&step=coin-basis`: `samplesAt` set and `samples` holding each Kraken coin
  with an `oldest` about 26 hours back (if `samplesAt` is null or the oldest is under 23 hours old a day after the
  deploy, the merge still does not land: fix 9 did not cure it); `line` "18 Kraken coins on the board copy read ...: R
  over 24 hours, U since 00:00 UTC; A agree" with A = 18; R = 18 on a copy written after its instance's first merge. A
  row with `agrees: false` names why.
- `/api/quotes?board=crypto` in a window a day after the deploy: the 18 Kraken rows `rolling-24h` (a first read on a
  fresh instance can still say `utc-day`; read twice a few minutes apart).
- `GET /api/collect?only=audit1&family=e2e9&step=kept-joins`: `lines[0]` "kept roll log: no row yet" until the first
  roll is found at the newest bar inside a window (crude, RBOB, heating oil and natural gas roll in late December), then
  "N joins on M markets"; from the next session `direction.withKj` and `rollClean.withKj` above 0, `s0WithoutKj` 0
  (exact), `eventChanged` small; `rollDays.markedRoll` = `rollDays.rowFound` for rolls on and after the deploy day.
- The Futures tab after a kept roll: the market's row reads "earlier roll joined: <day> (<gap>)".

## Owner questions (1)

1. The original commodity direction record (2026-12-07-explosive-direction-commodity-forward) reads the Futures tab's
   d1, which since commodities3 (2026-12-14 15:43Z) is the board's day change on a roll day, not the continuous
   series' jump its history was scored with. Its rows of 12-08 to 12-11 (4 sessions) read the raw step, every later row
   the joined one. Keep it as is and disclose (this round's choice, no change made), or register an amendment that names
   the change from 12-14 in its report? Count: 27 markets x the sessions since 12-14; the rolls among them are not
   countable per row.

## Not verified

- Every new field live: they need the deploy, the first kept roll and the next records (late December rolls).
- Whether the Commodities price read runs inside a database window often enough to keep the late-December rolls
  (e2e6's open question; fix 8 counts it).
- The dividend split-basis share beyond the 14 sampled (fix 5's cause split after the deploy).
- The Futures tab line on a page: no page was opened from this machine.
- Fix 9 live: whether the samples were being lost (the cause) or only had not had a day yet; fix 7's route reads the
  kept samples' age after the deploy and tells the two apart.

## Ranked next-round list

1. Read `family=e2e9&step=kept-joins` after the first late-December roll (G1, G2): kj rows, s against s0, roll days
   marked on kept rolls, against the three expected answers.
2. `family=dividends` and `family=e2e9&step=div-disagree` after the deploy (G4): the cause split and the shown-return
   sizes; register nothing unless a disagreement moves a shown return by more than a point and a third source exists.
3. `step=coin-basis` across several windows (G4): every Kraken coin rolling-24h and agreeing; if the samples still do
   not reach kv, the merge needs awaiting inside the window (a fast-lane rule change: owner question).
4. e2e6's write-counts for 12-28 (from 12-29) and the first Best buys grade (12-31) through e2e3's route (G2).
5. The original direction record's question (owner question 1).
6. Spreads through cleanBars only if a stored copy shows a spike.

## Skipped as low value

- A Commodities-tab line for the spreads' raw basis: no figure changes.
- Re-deriving the 12-15 to deploy roll days of the roll-clean record: not knowable per row; forward only.

## Checks run

- src/lib/e2e9/e2e9.test.ts (11) via scripts/e2e9-suite.test.mjs; 7 fail first on main (research/e2e9/failing-first.log).
- Related tests (node scripts/related-tests.mjs, after the rebase onto refs/remotes/origin/main 6e36631e: 457 files), in
  batches of 20 under nice: normal 3,144 passing and 0 failing; under the clock-ahead import 3,144 and 0. Before that
  rebase (447 files on 571978a6, without fix 9): 3,091 and 0 in both modes; CI success on builder/e2e9 at 460961b8
  (run 51918241880).
- After the first rebase (onto 68f873fa): the e2e9, test-ledger, roll-clean, commodities3, tab-extras, audit1,
  datacheck2, dataaudit6, models7, audit25 and explosive-direction tests, 78 and 0 in both modes.
- narrow-tsc on the 13 changed TypeScript files: exit 0. Secret scan: 0 findings. The personal-information grep: 0 hits.
- No migration, dependency, workflow, schedule, package.json or changelog.ts edit; no file of another running builder
  or merging round (exchange-pacer.ts, bets-guard.ts, the props gate, buy pools, gap spell files and price chart files
  untouched).

## Changelog lines

- fix: The Futures tab's week, month, year, 52-week and volatility figures no longer count a futures contract roll as a price move once the roll has been seen, so the commodity direction records judge an unusual day against one contract's own moves.
- fix: The roll-clean commodity direction record again recognises a contract roll day from the futures series' own jump, so a roll is never taken for an unusual move.
- data: The dividend check now matches a payment across the two sources after later share splits, so most of the 49 payments said to disagree are shown to be the same payment, and the few left can be counted against the 5- and 10-year returns they sit in.
- fix: The board's half-hourly Kraken coin prices are now always saved for the other servers, so the 18 Kraken coins can show their change over the last 24 hours instead of since midnight UTC.
- data: Three new read-only checks: rolls kept and their effect on the commodity direction records, disagreeing dividends inside shown returns, and the Kraken coins' 24-hour change worked again from the kept samples.
