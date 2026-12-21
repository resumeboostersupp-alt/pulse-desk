# signals1 buy-ratings audit (2026-12-21)

## How this was read

- **Forward records:** read 2026-12-21 06:01Z with `/api/collect?show=<kind>&limit=40`. This reads the store only, inside
  the DB window, with the cron secret.
- **Coverage:** `/api/jobs?screener=status` and `screener=census`, read in the same window.
- **History figures:** each rating's registered results file, as the test ledger maps it. Nothing was recomputed.
- **Hit rate:** the share of names that beat SPY after costs, unless a row says otherwise.
- **Base rate:** the same share among every name the same test read.

**The headline: no stock rating has a single graded forward session yet.**
- Every forward hit rate below has n = 0.
- The first grades are due:
  - the indicator rule, about 2027-01-14 (20 sessions after the first non-empty session);
  - Every stock, about 2027-01-21;
  - Best buys, 2026-12-30 at 5 sessions;
  - the learn5 formula, from February 2027.
- Until then the only evidence is each rating's history test, where one exists.

## Per rating

### 1. Signal card indicator rule BUY / SELL ($1B+ scan), and Signals today

- **Formula:** BUY when the trend is up (close > SMA50 > SMA200), MACD is above its signal, RSI is 40-70 and the stock
  beats SPY over 91 days. SELL is the mirror. It needs 210 closes and SPY's 91 days. Code: asset-signal.ts indicatorRule.
- **Inputs, freshness and coverage:** closes_daily and screen_days to 2026-12-18. The rule read 2,463 of the 2,478 scan
  stocks for that session. 83 scan stocks had no reading.
- **Forward hit rate:** n = 0.
  - Record 2026-12-14-signals1-indicator-rule-forward, kind `signals1-day`.
  - **Error found:** all four sessions written so far (2026-12-15, -16, -17, -18) hold 0 stocks (quoted 0, rows []).
  - Cause: SPY's 3-month closes were missing from every store at those closes (tabs8: 18 of 2,478 read on 12-18).
    The row was written anyway, once (on conflict do nothing).
  - The view's done-check never looked at the record row, so those sessions could never be recorded later.
- **History:** none for the combined rule. Its three indicators were tested separately in
  2026-12-06-indicator-direction-baselines: held-out hit 53.8% vs base rate 53.8%, n 19,347 stock-dates over 99 dates,
  NO EDGE. Today's 200 largest stocks only.
- **Lookahead:**
  - The rule reads closes on or before the session.
  - The record is written after the close plus the settle time.
  - Index-counted windows (SMA, RSI, MACD, volume mean) stretch across a missing session. That is a small bias, not
    lookahead. It feeds the registered record, so it is left as registered.
- **Survivorship:** the forward grader leaves a name with no horizon close unlabelled, so a delisting does not count
  against the rule. This is the registered scorer. It is reported, not changed.
- **Fix (F2):** amendment first (2026-12-21-signals1-empty-session-not-recorded, commit "signals1 register: amendment
  first"). Then today.server.ts writes a session only when the rule read at least half its stocks. The done-check now
  also requires the record row, so a session SPY could not read is tried again.
  - Test: src/lib/signals1.test.ts F2, on the four real empty rows (fixture signals1-day-empty.json) and against the
    store.
  - Failing first on main: research/signals1/failing-first.log, which shows "forward record written (0 stocks)".
  - The four empty sessions stay as written and grade to no names.

### 2. Every stock BUY / NOT A BUY (screener2), other listings

- **Formula:** the same rule on each listing's own stored pack. Code: screener-every.ts measurePack.
- **Coverage:** 14,640 of 25,998 listings carry a reading (8,942 stocks and ADRs, 5,092 funds), and 661 BUYs today
  (347 of them thin). The other 11,358 have no reading:
  - 7,134 trade on too few sessions (under 210 closes in a year);
  - 2,604 are newer listings with under 210 closes;
  - 1,289 have no free daily history;
  - 234 have a stale price;
  - 83 are scan stocks without a card reading;
  - 9 have history that ends before the newest close;
  - 5 have not had their first year asked for yet.
- **Forward hit rate:** n = 0 (`screener2-wide-day`). Nothing is written before the 2026-12-21 close, as registered.
- **History:** none.
- **Errors found:**
  - **F1:** the day, 5- and 20-session moves were counted in stored bars, so a session missing from a pack made a
    "day move" span two sessions. Real rows:
    - AHCO 2026-12-08 read −3.04%. 12-07 is not in closes_daily; the scan holds 7.71, so the day was −0.78%.
    - AADX's 12-17 scan row is +2.8% for its +1.4% day.
  - audit1 found 115 such scan rows and 232 stocks with gaps.
- **Fix:** sessionMoves counts in NYSE sessions.
  - No day move (and no × usual) across a missing session, with a reason in the row's note.
  - The 5- and 20-session moves are taken as of exactly that session (at most 2 sessions' slack).
  - The $1B+ scan's rows take their moves from the stock's own pack when it reaches the scan's session.
  - screen_days and metricsAt are unchanged: 18 registered tests read screen_days, and audit1 left the writer to
    pipeline7 with an amendment first.
  - Tests: signals1.test.ts F1, on the real AADX and AHCO rows. Failing first on main: AHCO "ret1 read −0.0304".

### 3. Best buys order (screener4)

- **Formula:**
  - Tier A: a rule whose test passed picked it. Empty: no rule has passed.
  - Tier B: the BUY is under a forward test.
  - Tier C: outside any record.
  - Inside a tier: passing count, then tradable ($1M a day), then agreeing readings (Undervalued BUY, 2 or more
    insiders, minus likely laggard), then dollar volume.
- **Inputs:**
  - The BUY readings above.
  - value_rows: the 2026-12 cohort, 2,347 stocks.
  - The likely-laggard list: none yet (the first is for 2027-01-04), so the −1 part is never on.
  - Insider buying: 54 listings with a purchase in 90 days.
- **Coverage:** the 661 BUYs. The page shows 100 tradable and 40 hard to trade.
- **Forward hit rate:** n = 0 (`screener4-best-day` begins 2026-12-22).
- **History:** none for this order.
- **Lookahead:**
  - Insider buys are counted by trade day. The live write happens after the close, when only filings already made are
    stored, so there is no live lookahead. A rebuilt past session could see later filings; no rebuild exists.
  - value_rows and the laggard list are read newest-first, with no session filter. This is safe for the live write and
    would matter only on a rebuild. Reported, not changed.
- **Errors:** the same empty-session shape as rating 1 could hit its once-a-session write.
  - Fixed under the same amendment: no tradable BUY read means nothing is written yet.
  - Its record also has no base rate: added for the rule lines it shows (below).
- **Challenger registered:** 2026-12-21-signals1-best-buys-formula-challenger.
  - It compares learn5's formula top 10 with this order's top 10 on shared sessions over 20 sessions.
  - It is judged once at 40 shared sessions or on 2027-09-30. Pass: mean d > 0, NW t ≥ 2, and the formula's own mean > 0.
  - Only on a pass does Best buys lead with the formula.
  - Not run: neither record has a graded session.

### 4. learn5 combined best-buy formula

- **Formula:** pool rank of the model's 20-session chance, plus 1 × strong BUY, with laggards vetoed; top 10.
- **Forward:** n = 0. `learn5-formula-day` waits for the first laggard list.
- **History:**
  - Report half: 45 dates, pool about 298 BUYs.
  - At 20 sessions: top-10 hit 54.4%, +4.02% vs SPY after costs (t 2.45). Placebo +1.30%. Every BUY in the pool:
    +0.34% mean (its hit rate is not in the file, so no base hit rate exists). The model chance alone: +2.75%.
  - At 60 sessions: hit 49.1%, +3.89% (t 1.15), did not pass.
  - Today's listings only; insider share 0.01%.
- **Error found:** the Best buys line said "passed its held-out test" without the 20-session and survivor limits.
- **Fix:** reworded (W1 test).

### 5. Model rating (wl-1)

- **History:** 2026-12-14-learn1-wl-model-history, did not pass.
  - At 20 sessions, n 207,197 stock-dates over 65 dates.
  - In held-out data it never rated a BUY (BUY band n 0).
  - SELL hit (trailed SPY by more than costs) 49.6% (n 8,169), vs a base beat share of 44.7%. The base trail share is
    not stored.
  - AUC 0.497.
- **Forward:** n = 0. `learn1-wl-day` holds 1 session (2026-12-18, 2,391 stocks). Sessions before it were not written.
- **Errors found:**
  - The history's "held up" check compares a band's hit with 50%, not the base rate (scripts/learn-wl-train.mjs).
  - No sell-side base rate is stored.
  - Not fixed: this is a scored entry, so it is not re-tuned. Named for the next learn round.

### 6. Likely laggard (learn2)

- **History:** did not pass (M SELL +0.77% a period, t 2.10, failed Holm; 54 periods).
  - STRONG SELL band hit 62.3% (n 92,248).
  - Its base is stored only as the beat share, 38.4%, so the comparable trail share is under 61.6%. The 62.3% may be
    little better than the base.
- **Forward:** none yet.
- **Not changed** (scored).

### 7. Undervalued value score

- **Forward:** n = 0. 1 cohort, 2026-12, with 2,347 stocks. Graded at 63 sessions.
- **History:** none.
- **Inputs:** audit1 fixed its 5 extreme yields (their branch). Nothing else was found here.

### 8. Board rules, Under $10, breakout, swing and explosive

All have forward records written daily, and none is graded yet.

| Rating | Hit rate | Base rate | Verdict | Notes |
|---|---|---|---|---|
| High tight flag (stocks) | 22.9% / 27.1% rose 50% in 60 sessions | 5.5% / 8.5% | PASS on hit rate | Collapse rate also 5× its base; median excess −9.5%; edge ledger no edge |
| Under $10 arm A | 20.4% | 12.3% | PASS ON HISTORY | 2,685 flags, no costs; edge ledger no edge |
| Under $10 arm B | 19.7% | 12.3% | PASS ON HISTORY | Edge ledger: edge before costs only |
| Swing families | 44-48% net win | none stored | All did not pass | |
| Explosive4 top 10 | 23% moved 25% | 5.0% | Passed | Size, not direction |

Each wording already says this. Nothing changed.

### 9. Screens, 52-week and 3-month chips

- **History:** pre-register backtest, 60 names, 5 sessions up:
  - surge 54.8% / 57.2% vs base 56.9% / 53.2%;
  - plunge 56.2% / 51.0%;
  - high 55.7% / 53.2%;
  - low 57.6% / 53.2%;
  - all no edge.
- **Forward:** none before this round.
- **Done:** registered 2026-12-21-signals1-indicator-forward, read later from screen_days and closes_daily from
  2026-12-22. Judged 2027-06-30, at 5 sessions vs the scan's base rate, NW t ≥ 2, Holm across six.

## Each rating's hit rate next to it (UX)

- The rule lines on Best buys now carry the base rate beside the hit rate ("N% beat SPY (base rate M%: every name it
  read)"), computed from the same graded record (F3 test).
- They show figures once 10 sessions are graded. Until then: "too few graded yet".
