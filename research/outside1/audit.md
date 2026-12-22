# outside1 audit, 2026-12-22: logical, accurate outside views for every bet, and how they are shown

Owner 12-22, with a photo of the bets board where nearly every row's "Outside view" column read "no outside evidence":
"Can we come up with a better way to come up with logical and accurate outside views and display them". Base
378446e3 (uiux3 and bets13 changelog). An outside view here is a chance for THE SAME outcome that does not come from
this market's own price; its mapping rule is in code (src/lib/outside1/ladder.ts), and it is shown as something to
compare with the price only where its own record on settled questions matches or beats the market.

## What the owner can now trust (one sentence)

Almost every open bet now shows an outside figure with its source and count (most often "of N settled bets like this
one, X% won"), and the board says plainly that none of them has beaten the market's own price on settled questions, so
it is context and not a reason to disagree with the price.

## 1. Inventory

Read once, through the site's read-only export route (/api/jobs?backup=page) inside the 21:00 UTC window (21:00:00 to
21:00:12): bet_marks 286,354 rows, bet_results 118,809, bet_mark_events 108,856. Raw pages stayed in the scratch folder.

**Before (the stored outside view alone).** Not re-counted per family this round: the per-event store (bet_outside_view)
is not in the export route, and no other read-only route returns it. The last counted figure is betsmedia3's
(2026-12-12): about 40 of 4,838 open events had a same-question source and 552 had any outside evidence (a source, a
proxy or matched coverage); the rest read "no outside evidence". The new route /api/jobs?outside1=inventory prints the
before and after per venue and family from the stored rows (integrator, below). Its before reasons are: "no same-question
source found" (no venue the site reads lists the question in the same words, OR the matcher missed it: the two cannot be
told apart without a labelled corpus, see 2a), "related only" (a proxy), "media only", "source stale or too thin".

**After (the ladder), on the open bets written down today** (bet_marks of 2026-12-22, the 3,000 most traded per
exchange closing within 45 days, still unsettled: 12,573 outcomes), with the base-rate table built from every settled
graded mark:

| Exchange | Family | Open outcomes | Base rate, series | Base rate, family | Few settled | Priced under 2¢ or over 98¢ | No class |
|---|---|---|---|---|---|---|---|
| Kalshi | Sports | 7,046 | 74.0% | 23.4% | 0 | 2.6% | 0 |
| Kalshi | Fed and economy | 509 | 1.2% | 79.2% | 0 | 19.6% | 0 |
| Kalshi | Weather | 342 | 12.0% | 78.7% | 0 | 9.4% | 0 |
| Kalshi | Politics | 339 | 0 | 58.1% | 0 | 41.9% | 0 |
| Kalshi | Crypto | 205 | 20.0% | 62.4% | 0 | 17.6% | 0 |
| Kalshi | Entertainment | 146 | 2.7% | 78.1% | 11.6% | 7.5% | 0 |
| Kalshi | AI and tech | 124 | 2.4% | 79.8% | 0 | 17.7% | 0 |
| Kalshi | Other | 120 | 0 | 95.8% | 0 | 4.2% | 0 |
| Polymarket | Sports | 1,161 | – | 88.6% | 0 | 11.4% | 0 |
| Polymarket | Weather | 559 | – | 57.1% | 0 | 42.9% | 0 |
| Polymarket | Fed and economy | 538 | – | 63.4% | 0 | 36.6% | 0 |
| Polymarket | Crypto | 437 | – | 49.9% | 0 | 50.1% | 0 |
| Polymarket | Politics | 389 | – | 49.6% | 2.1% | 48.3% | 0 |
| Polymarket | Entertainment | 342 | – | 51.2% | 3.2% | 45.6% | 0 |
| Polymarket | AI and tech | 308 | – | 38.0% | 20.8% | 41.2% | 0 |
| Polymarket | Other | 8 | – | 0 | 0 | 0 | 100% |
| All | All | 12,573 | 42.2% | 42.7% | 0.8% | 14.2% | 0.1% |

So 84.9% of the open outcomes have a base-rate figure; 14.2% are all but decided (the ladder says so instead of "no
outside evidence"); 0.8% have too few settled sides ("few settled, n=k"); 0.1% (8 Polymarket "Other" outcomes) have no
settled history at all. On the board the focus is the market's pick (or the outcome another venue prices), and a
one-winner field with nothing else gets the even split, so the board's own share is printed by the header (below) and
by the inventory route; it was not read here.

## 2. The ladder (src/lib/outside1/ladder.ts, LADDER_VERSION 1), best first

| Rung | Source | Mapping rule (one line) | Coverage today | Record against the market | Shown as |
|---|---|---|---|---|---|
| a, b | the stored outside view (outside-view.ts v1): another venue (the other exchange, PredictIt, Manifold) matched word for word, or a stored forecast (bet_refs: NWS and the weather models, sports models and bookmaker lines, Fed futures, nowcasts) | weighted consensus by kind, recency and liquidity, registered 2026-12-12 | about 40 of 4,838 events on 12-12 (not re-counted) | not yet judged: 2026-12-12-bet-outside-view-history from 2026-12-31, -forward on 2027-06-30 | context (no gap; the old untested "+6" gap is no longer drawn) |
| c | base rate from the site's own settled bets | of the settled sides priced in the same ten-cent band, in the same Kalshi series (else the same exchange and family), the share that won; at least 30 sides from 10 questions | 84.9% of open outcomes (table above) | scored once: does not match the market (below) | context |
| d | even split | 1 / N for a one-winner field of N listed outcomes, only when nothing else has a figure; a floor, not a forecast | one-winner fields without a base rate | never scored | context, labelled "floor" |

Combination: none (registered). The best rung is the first of a, b, c, d with a figure.

### 2a. Matcher misses (rung a): not measured this round

The corpus-first rule needs at least 300 real labelled pairs, measured on a held-out third, before the matcher is
changed. None was built here: datacheck1 owns the Kalshi-Polymarket pairing (crowd-match.ts and bets12-pairs) and was
running, and the base rate covers what the matcher cannot. The matcher is unchanged.

### 2b. The scored record of rung c (register 2026-12-22-outside1-ladder-history, scored once 21:01 UTC)

Walk-forward: each settled bet once at its graded mark (its last mark from a day before its close's day), its class
built only from bets that closed before that mark's day. 103,788 graded marks (2026-11-30 to 2026-12-21); 81,428 units
scored; 9,413 priced under 2¢ or over 98¢ and 12,947 whose class was under the bar left out and counted. D = Brier(market)
- Brier(base rate), positive when the base rate was closer; SE clustered by question. Whole-register BH (641 p values).

| Cell | Bets | Questions | Brier market | Brier base rate | Log loss market | Log loss base rate | D | SE | Halves | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| All | 81,428 | 26,701 | 0.16553 | 0.16737 | 0.4964 | 0.5024 | -0.00184 | 0.00013 | -0.00212 / -0.00153 | does not match |
| Sports | 72,767 | 23,883 | 0.17104 | 0.17268 | 0.5105 | 0.5156 | -0.00164 | 0.00013 | -0.00176 / -0.00151 | does not match |
| Weather | 5,773 | 1,869 | 0.13489 | 0.13625 | 0.4193 | 0.4248 | -0.00137 | 0.00043 | -0.00296 / +0.00027 | does not match |
| Crypto | 1,093 | 294 | 0.11083 | 0.12686 | 0.3592 | 0.4130 | -0.01603 | 0.00311 | -0.02436 / -0.00750 | does not match |
| Fed and economy | 789 | 309 | 0.08038 | 0.08256 | 0.2737 | 0.2842 | -0.00218 | 0.00144 | +0.00026 / -0.00462 | does not match |
| Entertainment | 322 | 102 | 0.04442 | 0.04502 | 0.1757 | 0.1826 | -0.00060 | 0.00195 | +0.00090 / -0.00264 | does not match |
| AI and tech | 293 | 115 | 0.06753 | 0.06942 | 0.2379 | 0.2547 | -0.00189 | 0.00227 | -0.00114 / -0.00267 | too few to tell |
| Politics | 288 | 99 | 0.11094 | 0.11643 | 0.3590 | 0.3890 | -0.00548 | 0.00379 | -0.00163 / -0.00934 | too few to tell |
| Other | 103 | 30 | 0.03431 | 0.04015 | 0.1449 | 0.1737 | -0.00584 | 0.00224 | -0.00634 / -0.00533 | too few to tell |

Every adjusted p is 1 (match and beat). The expected answer, written first, held: the market beats the base rate on
average, in every family with enough bets. Calibration (all families, by the base rate's decile; mean base rate, mean
market price, share won): 0: 4.8% / 5.6% / 5.4% (n 15,134); 1: 14.3 / 14.3 / 13.8; 2: 24.9 / 25.0 / 25.6; 3: 34.8 /
35.1 / 35.5; 4: 45.3 / 45.2 / 45.9; 5: 54.4 / 54.0 / 54.2; 6: 64.5 / 64.1 / 64.1; 7: 74.9 / 74.2 / 76.3; 8: 85.2 / 84.7 /
86.4; 9: 95.5 / 93.9 / 94.8 (n 3,595). Both are close to calibrated; the base rate is the price coarsened to a band, so it
loses resolution. It is still the honest answer to "how often do bets like this one come true", which is what the column
now shows, as context.

## 3. Display (src/components/bet-value.tsx; src/lib/outside1/ladder-card.ts)

- Board column (lg and up): the best rung's figure and short source: "base rate 72% · n 1,234", "elsewhere 23% · 2 min",
  "2 sources 41% · 3 h", "even split 13% · floor", then "· context" muted; a gap "· +6 pts" only when the rung's record
  passes and the gap is larger than the cost to act (none does today). Hover: every rung with its figure, source, age,
  n, rule and record line, then why there is no gap. "no outside evidence" is replaced by the reason when no rung
  exists ("few settled, n=12", "priced under 2¢ or over 98¢: all but decided", "no settled history for this series or
  family yet", "the base rates have not been worked out yet").
- Bet panel: the four-cell summary is unchanged; under it one "OUTSIDE VIEW" row (it replaces the outside-view chip
  where there was one), folding open to every rung's line.
- Header: one sentence counting the best rung across the events in scope; the untested-gap sentence and the mean-gap
  sentence are dropped when it is shown. The fold "How the outside columns are made" has one rewritten paragraph.

Heights, from the code (no page was loaded from this Mac):

| Where | Before | After |
|---|---|---|
| Board row, wide (lg) | one line | one line (the cell truncates; full text on hover) |
| Board row, phone | outside column hidden | unchanged (still hidden below lg) |
| Panel header, phone (375 px) | outside chip line about 28 px where a reading existed, else 0 | outside row about 46 px (two lines) everywhere; about +18 px where the chip was, +46 px elsewhere; open: about 60 px per rung |
| Panel header, wide | about 28 px or 0 | about 26 px (one line) |
| Board header, wide (sm and up) | summary paragraph | about one line taller (about +18 px: one sentence added, two shorter ones dropped) |
| Board header, phone | sentence inside the closed fold | unchanged closed; open, about four lines more |

## 4. The forward record (register 2026-12-22-outside1-ladder-forward)

bet_ladder_marks (migration 0349, additive): once per UTC day at the first bets run at or after 12:00 UTC (the outside
views step, view.server.ts writeOutsideViews), one row per open event with a ladder figure, never rewritten. First rows:
the first bets run at or after 12:00 UTC after deploy. First grade date: 2027-03-22 (printed by the forward route);
cells then under 300 events are judged once more on 2027-06-30. No new schedule, no workflow.

## 5. Dry-run routes (read only, database window only, CRON_SECRET; 409 outside the window)

- /api/jobs?outside1=inventory: {ok, readAt, version 1, events, rates: {at, settled, from, to, classes}, families,
  table: [{venue, family, events, before: {"outside view (a or b)" | "no same-question source found" | "related only" |
  "media only" | "source stale or too thin": {n, pct}}, after: {"a (context)" | "c (context)" | "d (context)" | "none": {n,
  pct}}, noneWhy}]}. Expect: after, "c (context)" the large majority; "none" a few percent, mostly "priced under 2¢ or
  over 98¢"; nothing "(passing record)". Before rates is null until the value record is worked out once after deploy.
- /api/jobs?outside1=rates: the base-rate table worked out now and NOT kept: {settled about 104,000 or more, from
  2026-11-30, classes about 10,000, kept: {at, classes} or null, top: the 12 largest classes, sample}.
- /api/jobs?outside1=forward: {registerId, judgeOn 2027-03-22, lastOn 2027-06-30, record: {marks, events, first, last},
  grade: null, note "not judged before 2027-03-22"}. marks 0 until the first noon run after deploy.

## Changelog lines (for the integrator; English)

- feature: The outside view column on the Kalshi, Polymarket and both-exchanges boards now shows a figure for almost every bet: another venue or a forecast where one prices the same question, otherwise a base rate (of the settled bets priced like this one in the same series or kind of question, the share that came true, with the count), and an even split as a floor for a field with nothing else; hover lists every view with its source, age, count, rule and record.
- model: Base rates were scored once against the market's own price on 81,428 settled bets, walk-forward (registered first): the market was more accurate in every kind of question with enough bets (Brier 0.1655 against 0.1674), so every outside figure is shown as "context" and no gap is drawn as a reason to disagree with the price.
- feature: Each bet's panel has one "Outside view" row under its four-cell summary, folding open to every view and its record.
- data: A daily forward record of each open bet's outside view beside its price is kept from now on, to be graded when the bets settle (first judged 2027-03-22).

## Deliberately skipped (low value or blocked)

- A matcher change for rung a: needs a 300-pair labelled corpus first, and the pairing is datacheck1's while it runs.
- New outside sources (Fed odds from Treasury bills, incumbency priors): no stored mapping rule exists, and a new source
  needs a format and licence read first; the base rate covers far more bets than any one of them would.
- Combining rungs: no registered rule; adding one now would be tuning on the data just read.
- Rung d's score: a floor is not a forecast.

## Not verified

- No page was loaded (refused from this Mac); heights are from the code.
- The board's own after-share and the before-share by family: the inventory route prints them after deploy.
- The base-rate kv row is written when the value record is next worked out (at most six hours after deploy); until then
  the board reads "the base rates have not been worked out yet".
- The forward writer has run only on PGLite.

## Window log

- 20:26 UTC: one read-only call (/api/jobs?backup=list, row counts only) four minutes before the 20:30 window: a slip.
- 21:00:00-21:00:12 UTC: the three paged reads (104 calls), inside the window.
