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
