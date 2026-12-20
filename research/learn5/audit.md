# learn5 audit: BUY and SELL ratings, maximum accuracy (owner 2026-12-20)

Builder learn5, branch builder/learn5, base origin/main c76094aa. "Accuracy here means the rating says what its record
supports, and no more."

## Value ranking of the brief's items (done in this order)

1. Item 2, record-matched wording: highest value per hour. Every surface that said a plain BUY on an untested or failed
   rule now says "LEANS UP · not a proven edge" (bets: LEANS YES / LEANS NO). The owner can trust the word BUY itself.
2. Item 1, the report card: the one table that says, per rating, what its own live record shows so far.
3. Items 3, 4 and 6: one registered Actions run (refit on the split-repaired export, recalibration, the combined best-buy
   formula), stage b.
4. Item 5: moved to bets9 by the brief.

## Stage a (items 1 and 2)

### Item 1: the report card
- src/lib/learn/report-card.ts (pure), report-card.server.ts (the job), report-card.functions.ts (one kv read),
  src/components/rating-report-card.tsx, shown first on Sources › Research (learn-research.tsx).
- Job: /api/jobs?mode=learn5-card (write window only), the third call of learn1-ratings.yml (23:03 and 13:03 UTC, after
  that workflow's grade). kv learn5-report-card. Descriptive only: no verdict, register entry, pass bar or grader changes.
- Rows (19): Signal card BUY and SELL ($1B+ stocks, signals1-day), Every stock BUY (screener2-wide-day, buyLiquid arm),
  model BUY and SELL (learn1-wl-day; calibration bands from each graded session's stored chance and closes_daily),
  likely laggard (learn2-laggard-list), swing setups (swing-setups-day trades), Screener opportunities (screener3-opps-day
  AGREE group), Best buys (kv screener4-best-card, 20-session cell), Undervalued (value1-month cell A), futures / FX /
  crypto (signals1-assets-day archives: described only, as registered: no benchmark, no costs), Kalshi and Polymarket ×
  history / cross / fair (bet_verdicts; t clustered by close day; implied price beside the hit rate; calibration bands of
  the price paid against how often the side won).
- Registered minimums used (each record's own TOO FEW TO TELL rule): stocks 40 sessions and 500 names; laggard 12 lists;
  swing 150 trades; opportunities 40 sessions and 300 names; Best buys 40 sessions; Undervalued 12 cohorts and 300
  names; bets 20 close days and 100 graded rows per cell.

### Item 2: the words
- src/lib/rating-words.ts: ratingWords(board, call, {passingRule, verdict}) and modelRatingWords. A call is "proven" only
  when it comes from a rule whose own test passed (Signal card: recordPasses(card.record)) or the board's forward record's
  ledger verdict is "passed". A passed history test alone is not enough.
- rating-words.test.ts: per board (13), the helper's verdicts equal the test ledger's for that board's register entries,
  the words are qualified now, and only "passed" (or a passing rule) gives the plain word.
- Wired: the shared Signal-card VerdictBadge (every list with a Signal column, Today, the page header, the card;
  board by market kind), the bets VerdictBadge (Kalshi, Polymarket, both-exchange boards), the model rating, the Every
  stock table (board stocks-wide).
- asset-signal.test.ts stage 3 asserted the literal `{buy ? "BUY" : "NOT A BUY"}`; it now asserts the word comes from
  ratingWords (owner's accuracy direction supersedes the plain word; the binary BUY side / NOT A BUY stays).

### Not changed (files another builder owns this round) — for the integrator or the next tabs round
- src/components/undervalued-tab.tsx has its own VerdictBadge that prints "BUY" for the value score's top fifth
  (register 2026-12-14-value1-value-score-forward, running). It should read
  `ratingWords("stocks-value", "buy").word` / `.note`. undervalued-tab.tsx is changed by both tabs18 and pipeline4.
- src/components/alerts-poller.tsx notification text "turns BUY": should say "turns LEANS UP (not a proven edge)" until a
  record passes; low traffic, left for the next round.

## Stage b (items 3, 4 and 6): one registered Actions run

Registered first (research/register.json, appended 2026-12-20T21:00Z, before scripts/learn5.mjs existed; ledger
mappings "not yet run" until the results file is in):
- 2026-12-20-learn5-wl-refit-repaired-history: wl-1 unchanged (21 inputs, three families, walk-forward, purge, cuts and
  family on selection) refitted on learn3's assemble(true) panel (split repair, second-source screen; every export part
  must be body version 3). Same held-out years: the champion is rerun on its own cache, and the refit is scored on the
  champion run's own selection and report spans (scripts/learn-wl-train.mjs horizon got an optional `spans` argument;
  without it nothing changes). Head to head: per-date log loss on shared (symbol, day) rows, labels from the clean
  panel, paired Newey-West t.
- 2026-12-20-learn5-wl-promotion-rule: model rule, then log-loss gain t >= 2, then Holm 0.05 across 5 and 20 sessions;
  a promoted refit still needs the live-inputs check before it rates ("promoted, not live").
- 2026-12-20-learn5-chance-recalibration-history: Platt on logit(chance), fitted on the selection period only; judged on
  the report period by per-date Brier gain (NW t, Holm across the two horizons) and ten-bin calibration error. Shipped only
  on a pass at 20 sessions. Bets are not recalibrated (their chance is the exchange price; bets7/bets8 own that).
- 2026-12-20-learn5-best-buy-formula: pool = indicator BUYs (asset-signal.ts factsOf + indicatorRule on 460 closes),
  laggard veto (lowest tenth of learn2's walk-forward 120-session chance), score = rank of the model's held-out 20-session
  chance + wS x strongBuy + wI x insider buys (2+ in 63 sessions). Undervalued has no point-in-time history, so it is not
  an input (reported). wS, wI from {0, .25, .5, 1} on the selection half; top 10 on the report half (after a 12-date
  purge) against SPY after costs at 20 and 60 sessions, NW t, Holm, FNV placebo (seed 20261220, |t| >= 3 voids).
  Forward (estimates kind learn5-formula-day) starts only if the backtest passes at 20 sessions.

Run: .github/workflows/learn5-run.yml on builder/learn5-run (decrypts the models6 and models8 caches as
learn3-c-run.yml; reads the export once; deletes raw rows). Pure pieces: src/lib/learn/learn5.ts (tests in
learn5.test.ts); words: src/lib/learn/learn5-words.ts; shown on Sources › Research ("Upgrades tested this round") and as
one line on Best buys.

### Results (run 50680236423 at commit 5e23fb26; robustness run 50683145872 at 832448af; files copied unchanged)

Data: the champion rerun read 3,899 cache stocks, 201 decision dates, 583,436 rows, and reproduced wl-1 exactly
(5 sessions AUC 0.5154, spread -0.81% t -1.42; 20 sessions AUC 0.4974, spread -0.52% t -0.37). The clean panel had
5,010 stocks, 703 dates and 1,539,565 rows. Every export part was version 3, with 229 repairs on 201 series.

- Refit (item 3), against its registered model rule: **did not pass** at either horizon.
  - 5 sessions: AUC 0.5153, spread -0.89% after costs (t -1.79).
  - 20 sessions: AUC 0.5018, spread -40.56% (t -1.07).
  - Head to head on shared rows, its log loss is lower but not reliably: 5 sessions 224,423 rows, gain 0.0008, t 0.66;
    20 sessions 201,905 rows, gain 0.0046, t 1.24.
  - Promotion rule: champion kept at 5 and 20 sessions.
- Recalibration (item 4): **did not pass** and is not shipped.
  - Platt, 5 sessions: Brier 0.24535 shown vs 0.24538 recalibrated (t -0.04); calibration gap 0.64% vs 1.78%.
  - Platt, 20 sessions: Brier 0.25023 vs 0.24828 (t 1.06); calibration gap 1.52% vs 3.19%.
  - The fitted slopes were near 0 (b = -0.01 and 0.03). The chance carries almost no ranking information, so Platt
    flattens it to the base rate. That lowers the Brier score a little but makes the calibration gap worse.
- Best-buy formula (item 6), held-out backtest: **passed at 20 sessions and not at 60** (today's listings only).
  - Weights from the selection half (56 dates, 2024-02-15 to 2025-03-24): BUY strength 1, insider buying 0. Insider
    buys of 2 or more were present for 0.01% of pool names, so that input carried nothing.
  - Report half (45 dates, 2025-07-25 to 2026-06-10), top 10 at 20 sessions: +4.02% vs SPY after costs, t 2.45,
    Holm p 0.007. Hit 54.4%. Placebo +1.30% (t 1.16). Every BUY +0.34%. Model chance alone +2.75%.
  - Same at 60 sessions: +3.89%, t 1.15.
  - Mean pool 298 names; 12.7 laggards vetoed per date.
  - Forward record started: estimates kind learn5-formula-day, graded as learn5-formula-20 and -60, kv
    learn5-formula-card. It is written and graded in the learn5-card call of learn1-ratings.yml, and only once a
    likely-laggard list exists (the first is for the 2027-01-04 session).
  - Best buys shows the formula's top 10 as "tested forward, not yet proven" and keeps its evidence order.
- Robustness (descriptive, 2026-12-20-learn5-formula-robustness):
  - On the held-out 20-session dates, 425 of 212,847 clean-panel stock-dates beat SPY by more than 100%, and 100
    trailed it by more than 90%. The largest is +789,899%, which is a price error. That one row alone explains the
    refit's -40.56% spread (about 7,899 divided over a 300-name bottom tenth, on one of 65 dates).
  - Formula at 20 sessions with each name capped to [-90%, +100%]: +3.92% (t 2.41). Without its best date: +3.46%
    (t 2.11). Median date +2.17%. Capped placebo +0.80%. So the 20-session pass is not driven by the extreme rows.
    At 60 sessions the capped figure is +2.61% (t 0.86).

### Differences between the live forward record and the backtest (stated in the code header)
- Veto: live uses learn2's registered monthly likely-laggard list (top tenth by the frozen lg-1 sell score). The
  backtest used the walk-forward 120-session chance's lowest tenth. Both rank the same model's output, but they are not
  identical.
- Strong: live uses the Screener's strong-BUY code (2), which is asset-signal.ts strongBuy, the same function the
  backtest used.
- Pool: the backtest used the clean panel's eligible stocks ($1M median dollar volume). Live uses the Best buys view's
  tradable BUYs ($1M a day, "liquid").

### For the integrator
- Data quality: the split-repaired export still holds extreme 20-session moves. 425 rows are above +100% and 100 below
  -90% vs SPY in 2025-07 to 2026-11, with a maximum of about 7,899x. Any learn4/learn3 figure that averages raw labels
  can be swung by these rows; a repair or a screen belongs in a registered learn round.
- No migration, no new workflow schedule. The formula step runs inside the existing learn5-card call. It needs the
  learn1-wl-day row for the latest rated session and a likely-laggard list. Until 2027-01-04 its note reads "no
  likely-laggard list stored yet", which is expected.
- The learn5-run.yml data workflow is done. Do not push builder/learn5-run again unless a new registered mode is named.
