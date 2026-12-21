# learn6 audit: formulas, next round (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas")

Builder learn6, branch builder/learn6, base origin/main. Registered first, in one commit before any script or data
read (research/register.json, 2026-12-21T01:03Z): 2026-12-21-learn6-champion-on-screened-export (described only),
2026-12-21-learn6-signal-inputs-challenger (judged by 2026-12-20-learn5-wl-promotion-rule) and
2026-12-21-learn6-bets-why-study (described only, with its forward trigger fixed in the entry). No scored entry,
verdict or pass bar was touched.

## Value ranking (done in this order)

1. Item 3, why the bets lose: one read of stored, frozen figures that settles whether any band deserves a forward test.
2. Item 5, figures whose words claim more than their record: the owner reads these words every day.
3. Item 4, the best-buy formula's forward record: the report card hid why it has written nothing.
4. Items 1 and 2, the champion on the screened export and the signal-inputs challenger: one Actions run.

## Item 1: the repair rule and the champion's held-out check (described only)

tabs20 registered the repair rule (2026-12-21-tabs20-history-price-screen, price-screen.ts version 1), so no second
rule was registered. The deployed export is still body version 3 (tabs20's version 4 is not deployed), so the run
applies tabs20's file, pinned by sha256 (c6c65962...), to every US Marketstack series of the version 3 export right
after learn3's split repair, which is the order the tabs20 entry fixes (scripts/learn3.mjs assemble takes an optional
screen; without it nothing changes). The workflow fetches the file from builder/tabs20 while main lacks it.

Run 50705399632 (builder/learn6-run at commit 72ab5185, before the rebase; the script and entries are unchanged
since), 31 minutes; results copied unchanged to src/lib/learn/learn6-results.ts and research/learn6/learn6-run.json.
Both entries' sha256 in the file match the register (learn6.test.ts checks it).

- Data: the champion rerun read 3,899 cache stocks, 201 decision dates, 583,436 rows and reproduced wl-1 exactly
  (reproducesWl1 true). Export parts all body version 3. Unscreened clean panel 5,141 stocks, 1,558,682 rows; screened
  5,018 stocks, 1,548,842 rows.
- The screen on the runner: 529 series touched; 406 splits applied twice multiplied back, 123 runs of placeholder
  closes, 441 share-basis steps and 38 steps onto no volume; 354,699 sessions left out (most are the history before an
  unrecorded change of share basis). tabs20's own count on the export it read: 389 / 91 / 390 / 35 (the runner's
  split repair uses the Yahoo cache as its second source first, so a few more steps reach the screen).
- Extreme labels on the champion's 20-session report dates (2025-07-25 to 2026-11-02): over +100% against SPY 459 ->
  380, under -90% 117 -> 28, largest +789,899% -> +2,024%. At 5 sessions: 89 -> 58, 43 -> 11, largest +38,699% ->
  +2,215%. What is left above +100% is mostly real (small biotech and squeeze moves); the -90% tail is nearly gone.

| Read (held out) | Rows | AUC | Top minus bottom tenth after costs (t) |
|---|---|---|---|
| Champion, its own cache labels (wl-1 as shipped), 5 sessions | 229,124 | 0.5154 | -0.81% (-1.42) |
| Champion's chances on the unscreened export's labels, 5 sessions | 224,283 | 0.5135 | -0.71% (-1.25) |
| Champion's chances on the screened labels, 5 sessions | 224,361 | 0.5135 | -0.71% (-1.25) |
| wl-1 refitted on the screened panel, 5 sessions | 224,361 shared | 0.5154 | -0.79% (-1.58) |
| Champion, own labels, 20 sessions | 207,197 | 0.4974 | -0.52% (-0.37) |
| Champion's chances on the unscreened labels, 20 sessions | 201,766 | 0.4957 | -0.41% (-0.29) |
| Champion's chances on the screened labels, 20 sessions | 201,835 | 0.4958 | -0.39% (-0.28) |
| wl-1 refitted on the screened panel, 20 sessions | 201,835 shared | 0.5001 | +0.74% (+0.76) |

Reading: the screen does not change the champion's held-out record (it was scored on its own Yahoo labels, and its
chances rank nothing either way). It does explain learn5's refit figure: on the unscreened panel the refit's 20-session
spread read -40.56%; on the screened panel the same procedure reads +0.74% (t 0.76). Still nothing that passes, and
no promotion (described only, as registered).

## Item 2: the signal-inputs challenger

Same run. Candidates: the 21 wl-1 inputs, A1's 9 and A2's 8 stock inputs (38). The filings export holds 39 numeric
fundamentals, quality and value among them (fscore, gross_prof, accruals, asset_growth, debt_assets, interest_cover,
share_chg_12m ...), but each is present on 0.1% to 2.3% of the selection period's stock-dates, under the registered 30%,
so none could enter. Estimate revisions are not stored point in time anywhere.

Screen (selection span only, |NW t| of the mean per-date rank correlation >= 2):
- 5 sessions, 10 kept: mom12_1 (+, t 2.73), riskMom (+, 2.93), hi52 (+, 2.31), lnPrice (+, 2.56), dvol20 (+, 2.74),
  earnDrift (+, 3.78), idio120 (-, 2.20), macdGap (-, 2.44), dtc (-, 2.58), ev8k21 (-, 2.47).
- 20 sessions, 7 kept: riskMom (+, 2.12), dvol20 (+, 2.61), earnDrift (+, 2.56), idio120 (-, 2.05), volRatio (-, 2.04),
  volTrend (-, 2.98), ev8k21 (-, 2.97). So momentum, earnings drift, liquidity and fewer recent filings rank returns;
  idiosyncratic risk and days-to-cover rank against them.

Against learn5's promotion rule (2026-12-20-learn5-wl-promotion-rule), **did not pass at either horizon; the champion
is kept**:

| Horizon | Report AUC | Brier vs base | Top minus bottom tenth after costs (t) | Log loss gain vs champion on shared rows (t) | Model rule | Promoted |
|---|---|---|---|---|---|---|
| 5 sessions | 0.5186 | 0.24450 vs 0.24497 | -0.64% (-1.27) | +0.0011 on 224,361 rows (0.90) | no (spread negative) | no |
| 20 sessions | 0.5085 | 0.24719 vs 0.24728 | +0.51% (+0.44) | +0.0042 on 201,835 rows (1.05) | no (spread t under 2) | no |

The challenger is better calibrated than the champion at both horizons (lower Brier and log loss), but not by a
reliable margin, and its top tenth does not beat its bottom tenth after costs. Nothing changes on any page.

## Item 3: why every history backtest lost (described only)

Read once at 2026-12-21 ~01:05Z through /api/jobs?bets=record (keys bets7-judged, bets8-v3, bets5): the frozen grid of
2026-12-20-bets7-time-decay-backtest (60 cells, 195,102 sides, judged 2026-12-21T00:01Z), the v2 bands, and the graded
live record by price band and hours. Nothing re-scored. Code: src/lib/bets-why.ts (pure), scripts/learn6-bets-why.mjs;
figures: research/learn6/bets-why.json.

By price band of the side, all hours together (cents a share; edge = how often it won less its marked price; cost =
edge less the mean after costs; fee estimated with legFee at each cell's average price, 100 contracts):

| Exchange | Band | Sides | Won vs mark (edge) | Spread paid | Fee | Mean after costs |
|---|---|---|---|---|---|---|
| Kalshi | 2-10¢ | 16,252 | -0.17 | 2.49 | 0.36 | -3.01 |
| Kalshi | 10-25¢ | 17,323 | -0.61 | 2.95 | 0.99 | -4.54 |
| Kalshi | 25-50¢ | 34,659 | -0.28 | 2.12 | 1.67 | -4.08 |
| Kalshi | 50-75¢ | 34,979 | +0.27 | 1.81 | 1.68 | -3.22 |
| Kalshi | 75-90¢ | 17,211 | +0.59 | 1.71 | 1.01 | -2.13 |
| Kalshi | 90-98¢ | 16,712 | +0.21 | 1.16 | 0.37 | -1.32 |
| Polymarket | 2-10¢ | 6,963 | +0.86 | 4.81 | 0.24 | -4.20 |
| Polymarket | 10-25¢ | 6,744 | -0.46 | 3.63 | 0.71 | -4.80 |
| Polymarket | 25-50¢ | 15,084 | -0.73 | 3.26 | 1.19 | -5.17 |
| Polymarket | 50-75¢ | 15,303 | +0.76 | 2.93 | 1.19 | -3.37 |
| Polymarket | 75-90¢ | 6,707 | +0.32 | 1.91 | 0.73 | -2.32 |
| Polymarket | 90-98¢ | 7,165 | -0.77 | 1.34 | 0.25 | -2.36 |

(Spread and fee columns are the bets-why.json `spread` and `fee`; the fee is an estimate, the sum is measured.)

- Favourite-longshot: none worth trading. In every band on both exchanges the side won within 0.9¢ of its marked price.
  Favourites (75-98¢) won a little more often than priced on Kalshi (+0.2 to +0.6¢), long shots a little less (-0.2 to
  -0.6¢), the classic shape, but a tenth of the cost of buying.
- Fees and spread: the whole loss. Buying at the ask over the mark costs 1.2 to 4.8¢, the fee 0.2 to 1.7¢ (largest at
  25-75¢ on Kalshi): 1.5 to 5¢ a share. Every band's mean after costs is -1.3 to -5.2¢.
- Time to close: the cost is flat on Kalshi (2.8 to 3.3¢ in every hours band). On Polymarket it rises with time:
  3.5 to 3.7¢ inside 3 days, 5.0¢ at 3 to 7 days, 8.2¢ at 7 to 14 days (wider books further out).
  By hours band both sides of every question are counted, so the edge there is 0 by construction; the hours view reads
  the cost only.
- The v2 history BUYs: they lost 0.3 to 1.8¢ before costs against their own prices (6 to 24 h: won 37.1% vs 38.9%
  implied; 1 to 3 days: 47.3% vs 47.6%; 3 to 7 days: 34.2% vs 35.5%), then 0.9 to 1.3¢ more in costs. So the history
  rule picked sides slightly worse than the price, on top of the cost every side pays.
- Trigger (fixed in the entry): no eligible grid cell has a positive mean, and no exchange x price band has a positive
  mean after costs. No forward test was registered.

## Item 4: the best-buy formula's forward record

- Being written: no, and correctly so. Every learn5-card call since the deploy (last: learn1-ratings run 50695082748,
  2026-12-20 23:31Z) says "formula: no likely-laggard list stored yet; graded 0, waiting 0". The registered formula
  vetoes the likely-laggard list, and learn2's first monthly list is written on the first stored session of January
  2027 (laggard.ts START). The first formula row is therefore due on 2027-01-04's run, then one a session.
- Graded on schedule: the grader runs in the same call, at 20 and 60 NYSE sessions once SPY's close is stored. Nothing
  to grade yet.
- The report card's count: the row showed only "Too few graded yet: 0 sessions graded." It now also says what is
  written and why the latest session was not: "0 sessions written; the latest was not: no likely-laggard list stored
  yet (the formula's veto; learn2's monthly lists start in January 2027)." (report-card.ts writtenWords,
  report-card.server.ts formulaWhy; the card job passes the formula step's note.)

## Item 5: one formula per tab

An inventory of every computed figure on every tab (49 tabs, nav.ts; desk.tsx draws each) against its record. Most
figures already carry their record's words (Signal card and bets verdicts "LEANS UP / LEANS YES · not a proven edge",
range blocks passed, dividends "untested", catalysts' size "tested" (passed), weather "Crowd is ahead", picks
"failed its test", congress "no edge").

Fixed this round (the words now match the record):

| Where | Was | Now | Record |
|---|---|---|---|
| Market page, model chance (model-rating.tsx) | "N% chance to beat SPY ... · not tested live yet" | "... · its history test did not pass; live record running" | 2026-12-14-learn1-wl-model-history did not pass |
| Likely-laggard words (laggard.ts WORDING, the warning on every listed stock, Screener opportunities' reading) | "tested, not yet proven live" | "led its history test but did not pass it; live record running" | 2026-12-19-learn2-wl-trade-less-history did not pass (the arm led, t 2.10, failed Holm) |
| Laggard warning body (laggard-warning.tsx) | "expected to trail SPY", "stocks the model expects to trail SPY" | "ranked most likely to trail SPY ... (not proven)", "... its history test did not pass" | same |
| What to buy, coins section (top-picks.tsx, site map, page search) | "Coins: most likely to make a big move, either way" | "Coins ranked for a big move, either way (the coin test did not pass)" | 2026-12-08-explosive4-assets-history coins did not pass |

Found and NOT changed here: their files are changed by tabs20 this round.
- Already fixed in tabs20's diff (checked): the Screener title's "N BUY", the Undervalued badge (ratingWords
  "stocks-value"), the Crypto first line "read BUY today", "Today's BUYs, strongest first", "New BUY today" /
  "BUY dropped today".
- Still open, for the integrator or the next tabs round (all in desk.tsx):
  1. Today's Bitcoin card: a green "Range scored" badge over "Closes above its open: N%". The direction chance's
     record (2026-12-12-m5-btc15-forward) is running and not cited; the badge should name the range only and the
     chance should carry "untested".
  2. Card titles "Coins / Futures / Currencies / Commodities most likely to move big": explosive4 assets did not
     pass; read "ranked for a big move (the test did not pass)".
  3. desk.tsx:1665 "Likely laggards (a sell-side warning, tested, not yet proven live)": the same words as laggard.ts
     now ("led its history test but did not pass it; live record running").
  4. NFL players "Likely best back ..." / "Top picks", and Today's green "Picks scored": no register id backs them.
  5. nfl-desk.tsx (accuracy2 changes it this round): the model's standing line starts "Being tested." while its
     history verdict is did not pass; it should start "Tested: did not pass."

## Found on the way: suite runners that could not fail

scripts/*-suite.test.mjs (the pattern pipeline4 started) spawn each listed src test file under `node --test`. The
parent `node --test` marks its children with NODE_TEST_CONTEXT; the grandchild inherits it, reports its results to the
runner instead of exiting non-zero, and the suite's `status === 0` check passed. Proved: a deliberately failing
assertion in bets-why.test.ts left `node --test scripts/learn6-suite.test.mjs` at "pass 2, fail 0". Fixed (the child runs
without NODE_TEST_CONTEXT) in learn6, lists1, pipeline4 and commodities4's suites; every file they list passes now, both
normally and under clock-ahead, so CI stays green. Not fixed (their builders' files this round):
scripts/tabs20-suite.test.mjs and scripts/accuracy2-suite.test.mjs: the same two-line fix (`const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;` and `env: childEnv`). tabs20's listed files pass today.

## For the integrator

- Merge order: none needed (tabs20 is on main; price-screen.ts on main has the pinned sha256).
- No migration, no new schedule, no new job mode. learn6-run.yml runs only on a push to builder/learn6-run; it is
  done. Delete that branch after merging (`git push origin :builder/learn6-run`).
- The report card's new words appear after the next learn1-ratings.yml run (23:03 / 13:03 UTC). Check:
  `/api/jobs?mode=learn5-card` answer (write window) keeps "formula: no likely-laggard list stored yet", and the
  stocks-formula row's line reads "... 0 sessions written; the latest was not: ...".
- The suite fix for tabs20 and accuracy2 (above).
- desk.tsx and nfl-desk.tsx wording (item 5 list).

## Register

- 2026-12-21-learn6-champion-on-screened-export: descriptive record (run 50705399632; above).
- 2026-12-21-learn6-signal-inputs-challenger: did not pass at 5 or 20 sessions; champion kept (run 50705399632).
- 2026-12-21-learn6-bets-why-study: descriptive record (above); trigger not met, no forward entry.

## Skipped as low value

- A per-band fee split measured row by row (needs a new server job): the sum of spread and fee is measured; the split
  only says which of two costs is bigger, and the decision (no band clears) does not depend on it.
- A page for the bets study: the ledger line on Tests says it in one paragraph; no new page words.

## Changelog lines (for the integrator)

- Sources › Research: the stock model was checked again on the price history after the new price screen (splits
  applied twice repaired, bad prices left out). Its held-out record did not move (AUC 0.496 at 20 sessions before and
  after), and the refit's alarming -40.6% figure from learn5 came from one bad price (+0.7% on screened prices). You can
  trust that the model's weak record is the model's, not bad data's.
- Sources › Research: a challenger model that uses only the inputs that ranked returns in earlier years (momentum,
  earnings drift, liquidity, idiosyncratic risk, recent filings) did not beat the champion after costs at 5 or 20
  sessions, so the ratings stay as they are. Quality and value from filings are stored for under 3% of stock-dates, too
  few to use. You can trust that no untested model replaced the shown one.
- Tests: why the bets backtests lose, read from the stored judgements. On both exchanges and in every price band, sides
  win about as often as their price says (within 1 cent); the loss is the spread and the fee, 1.5 to 5 cents a share
  (5 to 8 cents on Polymarket questions 3 to 14 days out). No band earns its cost, so no new bet test was started. You
  can see in one line why no BUY on a bet is shown.
- Sources › Research › report card: the best-buy formula's row now says how many sessions it has written and why none
  yet: it waits for the first monthly likely-laggard list (January 2027). You can tell a record that has not started from
  one that is failing.
- Market pages, Stocks, Screener and What to buy: the model's chance now says its history test did not pass; the
  likely-laggard warning says it led its history test but did not pass it; the coins section says its test did not
  pass. You can trust that no figure on these pages claims more than its record.
- Tests stay honest: four suite runners (learn6, lists1, pipeline4, commodities4) passed even when a test inside them
  failed; they now fail as they should.
