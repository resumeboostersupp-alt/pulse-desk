# formulas2 inventory: the delta on formulas1's 213 rows (2026-12-22)

formulas1's inventory (research/formulas1/inventory.md, 2026-12-21) is unchanged except where a row below says so.
Each new row has a hand-worked case and an independent recompute in src/lib/formulas2/inventory-delta.test.ts (ID),
src/lib/formulas2/formulas2.test.ts (F2) or src/lib/formulas2/pairs.test.ts (PR), all run through
scripts/formulas2-suite.test.mjs. Verdicts as in formulas1: right, choice, fixed, owner/left, nit.

## Added since 2026-12-21 (on main 5163138f)

| Family | Where | Formula | What it computes | Case | Verdict |
|---|---|---|---|---|---|
| Data repair | src/lib/pipeline10/dropped.ts onLine / onLineToTheCent | dropped-days fill | a filled close on the calendar-weighted line between its neighbours (single precision; to the cent from another store) | ID: 10.00 / 10.75 / 11.00 over Fri-Mon-Tue on, 10.76 off; 10.754 on to the cent | right |
| Data repair | src/lib/pipeline11/same-split.ts sameRatio, oneEach | same-split | two lists' ratios are one split within 1% (log) or the same three-decimal rounding; earliest dating stands | ID: 0.3333333 = 0.333; 4 = 4.03; 4 != 4.05 | right |
| Data repair | src/lib/pipeline11/carried.server.ts | carried | a filled close on a day with no trade marked volume 0 | covered by pipeline11 tests (store side) | right (not re-derived) |
| Data repair | src/lib/pipeline12/basis.ts stepsOf, seenBy | basis | off days grouped by ratio, a split seen when a step matches it | pipeline12 tests; not re-derived here | right |
| Yields and valuation | src/lib/pipeline12/share-change.ts isShareSplit, shareSpan | share-change | a ratio is a split when whole to 1,000 or p/q (2..10), in full or to 3 decimals; a count's multiple through the splits only | ID: brute-force recompute over 13 listed ratios; CMCSA 2 and 1.067 after a 2016 count: multiple 2, one change of unknown kind | right |
| Data repair | src/lib/pipeline12/bar-spikes.ts spikesOf, judgeSpike, spikeVerdict (new) | bar-spikes | an interior close over 3x both neighbours; the newest over 3x the one before; a second store's verdict | ID: 0.005/0.154/0.005 is 30.8x interior; 0.11/0.154/0.005 lists only the newest | right |
| Data repair | src/lib/pipeline12/prev-undo.ts planUndo | prev-undo | which repaired previous closes may be put back from the log | pipeline12 tests (MECPF 0.154 -> 0.007) | right (not re-derived) |
| Price checks | src/lib/pipeline13/price-checks.ts judgeJump, judgeCopies, guardDayChange, skipForRatings | price-checks | a jump's verdict by listed split, sub-cent, as-traded volume; two copies by other stores | ID: CDT-like 71.05x share change (0.01 <= 3/71); SXTC 28.1x listed (ln 25/28.1 = 0.118 <= ln 1.25); 4x with 20x money real; GLTR uncertain; a Marketstack 15.3 sides with the pack | right; guardDayChange fixed (sub-cent floor, F2) |
| Ratings inputs | src/lib/ratings4/newest-jump.ts newestJump | newest-jump | the newest close over the one before, over 3x either way | ID: RETO 52.2x; 2.99x none; PR P4: the same edge as guardDayChange | right |
| Ratings inputs | src/lib/ratings4/challengers.ts | rating-evidence / challengers | ratings4's challenger BUY rules (registered 2026-12-22-ratings4-buy-challengers-forward) | registered scorer: not re-derived, not changed | choice (registered) |
| Feeds | src/lib/feed-cadence.ts judgeFeed (macro-extra sections, tabs30) | feed-cadence | a kept copy late past its own cadence or a step's limit | feed-cadence tests (tabs30); not re-derived | right |
| Spike rule (new) | src/lib/formulas2/spikes.ts spikeDaysOut, SPIKE_FREE_SQL | one-session spike out | the bars every high, low, range and usual move reads, less unconfirmed interior spikes | F2 and PR P1 (TS = SQL), P2 (= price-quality), P3 (pack range = long-store range) | fixed W1 |
| Display floor (new) | src/lib/formulas2/ticks.ts subCentNote | sub-cent floor | no % move when an end is under $0.01 (one $0.0001 step over 1%) | F2: 0.0001 -> 0.0002 is 100% a step; MECPF 0.007 -> 0.005 2% | fixed W3 |
| Statistics (new) | src/lib/formulas2/clustered-gap.ts clusteredGap | CR1 event-clustered gap | the L2 descriptive read's scorer | PR: gaps 1,3 / -1,1: iid 0.8165, CR1 1.000; one rung per event: CR1 = iid | registered descriptive, not yet read |

## Not on main when this was written (listed, not checked)

ratings5 (edge scorer src/lib/ratings5/edge.ts, survivorship survivor.ts) and bets12 (src/lib/bet-evidence.ts,
bets12-pairs.ts) were on their builder branches. Their own tests carry their hand-worked cases; this round did not
re-derive them. The integrator can add their rows when they land.

## Rows changed from formulas1

| formulas1 row | Change |
|---|---|
| Technical levels, live-now.ts storedBreadth ("left: raw closes across a split") | right: pipeline7 b reads the long store on today's shares (pinned on SITM's rows, F2); formulas2 adds the spike rule |
| price-quality cleanBars (5x both neighbours) | 3x, strictly over, the same rule as spikesOf (PR P2) |
| screener-every.ts range52Of / scanRowsOf r52 | both on the spike-free series; they agree (PR P3) |
| props-book-line.ts decimalOf (L7 nit) | fixed: an American price between -100 and +100 is no price (F4) |
| nfl-role-news.ts clustered (L7 nit, comment) | comment says CR1 |
