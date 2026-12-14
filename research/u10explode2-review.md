# u10explode2 part 1: the Under $10 and Explosive tabs on the deployed site (2026-12-14)

Owner 2026-12-14: "lets also upgrade our under 10 and explosives tab". Read-only review of the deployed site, then the
plan for part 2. Builder base: refs/remotes/origin/builder/integrator 64fa2605.

## How it was looked at

Headless Chromium (the copy already on this machine), one page load at a time, 1440x900 and 375x812, each load left
to settle for 60 s, WebSockets closed by the script (so the "stream paused / refused this browser's connections" lines
in the captured text are the script's doing, not a site fault). No 429 or challenge on any load. Every server-function
answer was saved and decoded (seroval) so the figures could be checked against what the server sent. Four loads in
all; one extra request to /api/jobs?scorecard=1 answered 401 (it needs the cron key; not pursued).

## What a newcomer sees first

| | Explosive (`?tab=exploder`) | Under $10 (`?tab=cheap`) |
|---|---|---|
| First paint (DOM ready) | 1.6 s (1440), 1.5 s (375) | 1.0 s (1440), 1.4 s (375) |
| First paint shows | The page question and a loading shell whose three skeleton cards are named "Coins and other assets: going up or down?", "This week's stock list", "Explosive stocks & assets": **none of them is on the default view** (Today's 10 is) | Shell cards "Under $10 lists", "What's pushing these stocks", "Short squeeze watch" (the first is the default, the other two are not) |
| Settled first screen | Backdrop strip, then Today's 10 in Simple mode | "Growing revenue": a long list of companies, each "Revenue growth: model leans ... · did not pass" |
| Server-function data per load | about 10.2 MB (62 requests) | about 11.1 MB (56 requests) |
| Last data answer arrives | 31-36 s after the load | 32-33 s |
| Horizontal overflow at 375 | none (page width 375) | none |
| Console errors | none | none |

Why so much data: every card of the tab is mounted while its sub-tab is hidden (desk-grid.tsx: "it stays mounted while
another is open"), so the default view pays for all sub-tabs. On top: the breakout radar's stored view (534 KB) is
asked twice per Explosive load (explosive-assets.tsx and breakout.tsx each call loadBreakoutRadarBoard); one 571-794 KB
quote list is asked three times on each tab; the Under $10 wide view (1.7 MB) and the cheap growth board (1.6 MB) load
on the Growing revenue view although only the second is shown there.

What a newcomer understands from the first screen:
- Explosive: "the 10 stocks the model rates most likely to move 25% or more, up or down" with "which way is not known";
  clear. But each of the 10 rows repeats the same five-line "how much to trust it" block, so on a phone the ten rows
  are about 3,700 px tall; the risk line appears only on rows with a risk on file (4 of 10), so a row with no filings
  read (6 of 10, e.g. CD, AREC, MEI) reads as if it had no risks; nothing says what a round trip costs.
- Under $10: the default view answers "is the business growing?", not the tab's own question ("which tend to jump").
  Every one of the 74 rows carries "did not pass". The only Under $10 rule with a passed history test that survives the
  whole-register correction (arm B, strongest 20-session run; models6 entry 2026-12-14-m6-register-wide-fdr) sits two
  sub-tabs away under "Price flags".

## Freshness and errors

- Both tabs read the 2026-12-11 close (Friday) on Monday 2026-12-14 before the open: current.
- Health strip: 7 red, "2 feeds under 99.0% live" (site-wide; not these tabs' doing).
- No NaN, undefined, null, Infinity or exponent notation in the visible text of either default view. The exponent
  notation reported by data-audit C6 is real but sits in folded research tables (squeeze-watch.tsx 154, 171, 577-578,
  669-670, 700: `toExponential(1)`), not on the first screen.
- catalysts4 cards on Explosive (not this builder's files; passed to their owner): "Stated size: $0K (0.0% of the
  company's value)" on 7 dividend, upgrade and offering rows (a size parsed as zero is printed instead of omitted); the
  GME offering reads "$0K ... 600 million shares"; SMFG's "upgrade" on 2026-12-10 is carried by a headline dated
  2025-10-31 ("Validea ... Daily Upgrade Report - 10/31/2025").
- "Coiled x1.00" on all 25 "Most likely to explode next" rows: catalysts4's Coiled factor never fires today; the
  registered contraction ablation (2026-12-13) found tight ranges add nothing in explosive4. Their call.

## Figures checked against what the server sent

| Figure on screen | Stored input | Check |
|---|---|---|
| CD "79 in 100", $3.92, new today | explosive-today view row: p 0.785714, price 3.92, isNew true | matches |
| AREC 61, MEI 58, PUSA 46 ... ANNX 24 | same view, p rounded | matches |
| "9 of the 10 trade under $10" | prices of rows 1-10 (QMCO $15.14 the only one over) | matches |
| PUSA "Share count up 1035% in a year", "2 share-offering papers (newest S-3, 2026-10-19)" | row risks | matches |
| Under $10 "Lists from the 2026-12-11 close. 82 companies listed ..." | growth board day 2026-12-11, rowCoverage rows 82 | matches |
| "Forward record: 79 flags written down ... 8 sessions" | growth flipped/forward counts | matches |
| Price-flag arms today: A 3 flags, B 14 flags (2026-12-11) | cheap board arms rows | matches |
| CD squeeze inputs (days to cover 11.45, shorts up 4%) | squeeze view si.daysToCover 11.45, change 0.0399 | matches |

No figure on either default view disagreed with its stored input.

## The forward records today (what each model's live record says)

Nothing on either tab has a graded forward row yet; every record is "filling in":

| Record (register) | Written | Graded | First grade due |
|---|---|---|---|
| explosive4-day (2026-12-08-explosive4-forward) | 9 sessions | 0 | about 2026-12-22 (10 sessions) |
| explosive top-10 scorecard (2026-12-12-explosive-top10-forward) | starts with the 2026-12-14 close | 0 | about 2026-12-29 |
| fuel-and-spark (2026-12-13-explosive-fuel-spark-forward) | starts 2026-12-15 | 0 | |
| explosive board v1/v2, direction day | 4 each | 0 | |
| squeeze watch / v2 / v3 day | 5 / 3 / 3 | 0 | v3 judged at 300 big movers over 60 sessions |
| Under $10 arm A / arm B (2026-12-02-cheap-stock-jump forward) | 10 / 116 flags | 0 | 20 sessions after 2026-12-02, about 2026-12-31 |
| Under $10 growth lists (2026-12-02-cheap-growth-forward) | 79 flags | 0 | 60 sessions |
| Under $10 setup (2026-12-13-under10-setup-forward) | starts 2026-12-14 | 0 | 20 then 60 sessions |
| catalysts4 explode-next (2026-12-13-catalysts4-explode-next-forward) | 0 rows | 0 | |

What passed and failed on history (unchanged registered verdicts):
- explosive4 stocks, size of a 25% move in 10 sessions: passed (AUC 0.861 vs 0.816 for recent swings alone); about two
  thirds of the gain is volatility; inside each volatility tenth AUC 0.756 vs 0.537; against "twice its own usual
  move" 0.515 (a coin toss). Direction: no test passed.
- Squeeze v3: passed in part. The +25% chance beats v2 (Brier gain 0.000478, t 4.05) and the base (t 5.56); the
  direction part did not pass (AUC 0.531). Owner 2026-12-14: show v3's +25% chance on screen (switch ON in stage a).
- Under $10 arms (2026-12-02-cheap-stock-jump), re-measured from the next open with price-band costs
  (2026-12-14-m6-next-open-rescore): both arms still PASS ON HISTORY on today's survivors. Arm B: 19.3% of 7,763
  flags rose 30% within 20 sessions against 12.0% for the cheap group; average 20-session return after costs +2.2% vs
  +0.6% (at 2x costs +0.8% vs -0.8%). Whole-register correction: arm B's pass survives (the one pass in the register
  that does); arm A's does not survive. Survivor-free test: not run yet (Tiingo fill), so every figure is "on today's
  survivors only".
- Contraction (tight range) inside explosive4: did not pass (t 0.26).

## Backlog items routed here (12-14), checked

| Item | Where | State |
|---|---|---|
| Exponent notation on Squeeze (data-audit C6) | squeeze-watch.tsx 154, 171, 577, 578, 669, 670, 700 | open: fix in a |
| "Six-stage lifecycle" hyphen (exploder-study.tsx:23) | the heading is now explosive-v2.tsx:336 | checked: plain ASCII hyphen in a compound word; nothing to fix |
| Drawers built up front because Fold renders children (uiux7-bc:31) | Under $10 growth drawer, Explosive research folds | open: a |
| cheap-stocks.tsx not in plain/converted.ts | src/lib/plain/converted.ts | open: a (the arms block gets the three-part line) |
| KPI row on Explosive (uiux5:123) | | a: a one-line count row on Today's 10 |
| "Being tested forward" figures blank (tabs3:131) | exploder-forward.tsx | open: a (state the reason in the cell) |
| Warrants/rights on the wide list (u10explode-plan:241) | under10-wide | open: a (mark the kind; filter hides by choice) |
| Drivers "lean up" beside "0 up 6 down" (data-audit M8) | drivers board | open: a |

## Plan for part 2 (stages, each register-first where a test is involved)

**a) Fixes and clarity**
1. Loading shells name the cards the default view really shows (Explosive: Today's 10, Most likely to explode next,
   Just happened; Under $10: Today's 10).
2. Under $10 opens on **Today's 10** (owner YES): the ten strongest 20-session runs among the cheap group (arm B's own
   rule and ranking, written to its forward record each session), with arm B's history as ranges, not points
   (95% month-block ranges from the stored standard errors), "on today's survivors only", the whole-register word, the
   30% fall rate shown with equal weight, the live record ("0 graded; first grades about 2026-12-31"), and on EVERY row:
   risk flags (dilution word, runway, going concern, listing notice, offering papers, reverse split, closed under $1,
   thin trading) or "filings not read" in amber, dollars traded a day, and the cost of a round trip for its price band
   (under $5 2.0%, $5-$10 1.0%, $10+ 0.3%, the bands the next-open re-score used) beside the one-cent floor. Arm A's
   flags today listed under it (its pass does not survive the correction: said). Nothing removed: the old default
   (Growing revenue) is one tap away.
3. Explosive Today's 10: the trust block once at the top, rows short; risk flags or "filings not read" on every row;
   the round-trip cost by band; the chance shown with the history check of its own level (top tenth said 23, saw 23
   in 100; the 10 highest a date moved 25% 57 in 100 times, with a 95% range) rather than as a bare point.
4. Squeeze v3's +25% chance on screen in place of v2's (owner YES), from v3's saved upFit; v2's figure moves to the
   detail; Today's 10's "two chances" line reads v3.
5. Backlog items in the table above; the radar's double read and the triple quote read shared in-flight.

**b) The model and context columns**
6. Plan item 18, the closes-only size model (the family's try 2 of 3): register first (hypothesis, data, scorer, bar,
   costs), fit once niced on the local cache, then a forward recorder written by the existing "explosive today" step
   (no new grading step: the grade lane is full; grading runs inside the writer's own step, which is in the stocks
   lane, or in its own Actions job if lanes.test.ts says so). Shown as "new version, untested" beside the frozen list.
7. Context columns on both Today's 10s (descriptive, no test): the small-company deals tab's deal events for the name
   in the last 30 days, and whether it is on the tightest-Bollinger list.

**c) Coordination**
8. These tabs read models6's Best plays rules and sentiment4's results: a signal that passes with a live record is
   shown first here; until then "not tested yet" stays.

## Owner decisions (still open, kept OFF)
- Revenue-growth forward record for the wide list (new entry or not).
- SEC reading pace for the ~938 unread wide-list names.
