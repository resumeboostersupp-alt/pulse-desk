# sig1: buy signals and indicators audit, round 1 of 20 (2026-12-23)

Owner, 2026-12-23: "Can we audit our buy signals and indicators 20 times as well". This is round 1 of the signals
track. Brief: sig1-brief.md. Branch `builder/sig1`, from refs/remotes/origin/main d4aa0d11. Not advice: no orders,
no sizing.

Reads: once, inside the 07:00 window (07:00:01Z), through the site's read-only routes with the cron secret:
`/api/jobs?scorecard=1` and `/api/collect?show=<kind>&limit=4` for 16 buy-side kinds. The answers are kept outside the
repo. No refused host was asked, no browser was opened, nothing was written to the store, and no workflow was started.
Every test run here replaces `fetch` with one that throws.

## The answer

**No stock buy signal shown on the site has a passed live record, and none can have one before about 2027-01.** No
stock buy-side record has a graded session yet. Two forward records were set to stay empty for good, and the cause was
a store that holds no volume:
- **The likely-laggard list** (2026-12-20-learn2-laggard-forward). It reads its $1M-a-day rule from closes_daily, which
  holds no volume. Every monthly list from January 2027 would have been "skipped: only 0 eligible names". Four other
  records read that list: the laggard short, the laggard part of Opportunities and Best buys, the learn5 formula's veto,
  and the formula challenger. learn5's formula record cannot start without it.
- **The insider-cluster record** (2026-12-22-ratings5-insider-cluster-forward) has the same fault. Every cluster would
  have been written "ineligible" and never labelled.

Both are fixed after amendments that were registered first (sig1-a). Neither record had written a row: there is no
laggard list, and there is no insider-cluster row.

The Opportunities and Best buys records had a look-ahead. An insider purchase counted for a session by its trade day,
while the record is written at least 8 hours after the close. A Form 4 accepted that evening could add a point of
evidence. That is now amended and fixed, and the rows already written stay as written.

On the display side, several "passed" words sat beside history tests that do not survive the whole-register
false-discovery correction. They now say so:
- breakout pills;
- buying windows;
- the commodity direction chip;
- the options lean.

Separately, the monthly stocks list said "untested" for a model that failed three history tests.

## 1. Inventory (built this round; later rounds update it)

Verdicts are the ledger's own (`verdictFor` over all 477 entries; the counts below are from before this round's three
amendments): 177 running, 113 did not pass, 75 not yet run, 36 descriptive, 31 passed in part, 18 passed, 13 void,
10 too few to tell, 1 withdrawn. The whole-register correction (m6-register-fdr, m = 500 parts) is survived by one buy
signal only: Under $10 arm B, 2026-12-02-cheap-stock-jump. Live counts below are written / graded rows at 07:00Z.

| Signal shown (where) | Definition, source and health | Registered test, verdict | Live forward record (07:00Z) | Display vs verdict |
|---|---|---|---|---|
| Signal card BUY/SELL, the indicator rule (Signal card, Signals today, list columns) | trend above the 50- and 200-day averages, MACD over its signal, RSI 40-70, beats SPY over 3 months; closes_daily, fresh to 12-22 | 2026-12-14-signals1-indicator-rule-forward running. Its parts tested alone (2026-12-06-indicator-direction-baselines): no edge (held-out hit 53.8% vs 53.8% base) | signals1-day: 6 sessions written (2 with 2,397 stocks, the 4 empty 12-15..18 stay), 0 graded; first grade about 2027-01-21 | badge "LEANS UP · not a proven edge": matches. **The reasons listed beside it read as buy reasons** (fixed, upgrade 11) |
| Every stock BUY (Screener) | the same rule on each listing's stored pack | 2026-12-20-screener2-wide-indicator-forward running | 2 written (3,926 and 3,458 names), 0 graded | matches ("LEANS UP"); reasons fixed with the card's |
| STRONG suffix | every BUY condition held by a margin | none of its own. learn8 base rates: 41.5% beat SPY at 20 sessions vs 40.9% for any stock (gap t -0.15) | none | "strong" carries no qualifier on four surfaces: **left** (low value, see Skipped) |
| Model rating, wl-1 (Signal card) | GBT chance to beat SPY over 20 sessions | 2026-12-14-learn1-wl-model-history did not pass (AUC 0.515) | learn1-wl-day 3 written (2,385 to 2,391 rows), 0 graded | words match. **The chance was shown with no base rate** (fixed, upgrade 13) |
| Likely laggard (card warning, -1 in Opportunities, the formula's veto) | frozen lg-1 sell score, monthly | history did not pass (failed Holm); forward running | **no list possible: 0 eligible** (fixed, upgrade 1) | "(not proven)": matches |
| Best buys order (Screener) | tiers, then evidence = BUY + Undervalued + 2+ insiders - laggard | 2026-12-21-screener4-best-buys-forward running | screener4-best-day: 1 written (12-22: top 10, pool 269), 0 graded; first 5-session grade about 12-30 | header qualified. **Its record line had no baseline and showed t from overlapping windows** (fixed, upgrade 12) |
| Opportunities (Screener) | evidence of agreeing readings | 2026-12-20-screener3-opportunities-forward running | 2 written (343 and 375), 0 graded | "not yet tested": matches; look-ahead in its insider part (fixed, upgrade 3) |
| learn5 best-buy formula (Best buys line) | the model chance's pool rank + strong BUY, laggards vetoed | 2026-12-20-learn5-best-buy-formula passed in part (+4.02% at 20 sessions, not at 60, today's listings) | learn5-formula-day: **0 rows, and none possible without a laggard list** (fixed by upgrade 1) | already qualified (signals1) |
| ratings4 buy challengers | Signal card BUYs by challenger rules | running | 1 written (206 rows) | n/a (record only) |
| Undervalued (value score) | 5 yields as percentiles, quality gates | running, no history test | value1-month: 1 list (2,347 names), 0 graded | "LEANS UP": matches |
| Insider buying column and the insider part of the evidence | Form 4 code P, 90 days | sig-11 not yet run; ratings5 insider clusters running | ratings6-insider-cluster: **0 rows; every cluster would be ineligible** (fixed, upgrade 2) | "0 insiders" was shown from reads of any age (fixed, upgrade 14) |
| Breakout radar (36 detectors) | practitioner bases on daily bars | 2026-12-05-breakout-rules-history passed in part (2 rules); not after the correction (adjusted p 0.277); edge ledger: no edge | breakout-day: 12 written (282-283 a session), 0 graded | **pill read "passed"** (fixed, upgrade 5) |
| Buying windows | rule-sweep B12/B14/B17/B20 and size tiers | 2026-12-02-rule-sweep passed; not after the correction (adjusted p 0.361), survivors only | buying-window: 211 written, 0 graded | **"every window comes from a test that passed"** (fixed, upgrade 6) |
| Explosive assets direction (commodities) | walk-forward logistic after an unusual move | passed in part (commodity, 10 sessions); not after the correction | explosive-direction-day: 11 written, 1 closed, 0 scored | **green "passed a test" chip** (fixed, upgrade 7) |
| Options lean (Options, Under $10 context) | OCC call share, top fifth | passed in part before costs; failed after costs; not after the correction | options-card-day: 269 written, **nothing new since 12-08** (Nasdaq refusal) | **"cleared the bar"** (fixed, upgrade 8) |
| Squeeze watch | rebuilt squeeze score | passed against all stocks; 2026-12-14-m8-squeeze-rebuilt-vol-matched no edge | squeeze-watch-day, v2-day, v3-day: 12, 10, 10 written, 0 graded | rows right; **summary led with the pass** (fixed, upgrade 10) |
| Explosive Today, explosive4 | 25% move either way in 10 sessions | passed (size, not direction) | explosive-top-day 7 and explosive4-day 30 written, 0 graded | "size, not direction": matches |
| Under $10 setup and lists A/B | setup parts; cheap-stock jump | arm B survives the correction; A does not | under10-setup-day 7 (2,140-2,164 a session), cheap-a 21, cheap-b 183, 0 graded | matches |
| Swing setups, swing2 | five setups; model top 20 | did not pass; forward running | 10 and 8 written, 0 graded | "Watching (untested)": matches |
| Monthly stocks list (What to buy) | picks engine | picks-engine, -harness and boosted-trees holdout all did not pass | no monthly list yet | **"Our lean … (untested)"** (fixed, upgrade 9) |
| Earnings beat chance | earnings model | 2026-12-02-earnings-beat passed (no readable p) | 13 written, 0 graded, **not grading: api.nasdaq.com refused since 12-08** | shown as a record; source held |
| Analyst forecasts and insiders (Nasdaq snapshots) | snapshot rows | none | analyst-insider: 498 written, **stopped 12-08** | dated "as Nasdaq showed it on …": matches |
| Catalyst big movers (c4-explode) | earnings-report movers | catalysts4 passed in part | 669 written, 102 closed, 25 scored, 1 hit | too few |

Mismatches between what is shown and the verdict, found this round: 9 surfaces. All are fixed except the STRONG suffix
(left; see Skipped) and two in files other builders change (see "For the integrator").

## 2. Break-it checks on the top shown items

| Check | Finding | Status |
|---|---|---|
| Look-ahead (filing vs event time) | Insider buys counted by trade day; the record is written 8 h or more after the close, so a Form 4 accepted after the close counted for that session. An empty owner ('' is the column default) counted as an insider | **fixed with amendment 3** (upgrade 3) |
| Look-ahead, earnings dates and short interest | earnings use `day <= last`, and short interest uses its settle date in the live view | fine |
| Survivorship | graders leave a name with no horizon close unlabelled, and the shown hit rates count labelled names only (Best, Opps, screener2, signals1). Under $10 grades at the last close | **left**: it is the registered scorer of running records. Next round: register a descriptive "unlabelled names and their last close" read |
| Splits | $1B+ names grade on closes_daily x adj_factor: fine. Pack-based labels (screener2, Opps, Best outside the $1B+ scan) have no split check: a 1-for-10 reverse split appended to an old pack reads about +900% | **left** (registered scorers; no graded row yet, the first 5-session Best grade is about 12-30). Top of next round's list: amendment plus a marketstack_splits check |
| Costs and spreads (sub-$10) | Best, Opps and screener2 charge 1% under $5, else 0.5%. Under $10 setup charges 1% under $2. The site's own cost line uses 2% under $5 and 1% for $5-10 | **left**: registered cost rules; reported. Next round: a descriptive re-read at the site's own costs |
| Liquidity and capacity | "liquid" can come from one heavy session when fewer than 5 volumes are stored (packs hold about 4 since 12-18) | **left**: a registered input. Next round, with the volume fix in hand |
| Overlapping windows and clustered SEs | Newey-West lag h-1 with Bartlett weights understates overlap. At 60 sessions with 10-59 graded, the lag is cut to n-1, so the Record table's t was close to meaningless | **display fixed** (upgrade 12). The registered 20-session judgement is unchanged |
| Multiple testing (BH across the register) | four "passed" displays did not carry the correction | **fixed** (upgrades 5-8) |
| Regime dependence | not run this round: no graded live row exists, and the history tests' halves are already in their results | nothing meaningful to add before live grades |
| Staleness from refused sources | earnings-beat (not grading), analyst-insider (stopped), options-card-day (nothing new since 12-08): all api.nasdaq.com. The scorecard says so for the first two; options-card-day reads "waiting" while nothing is written | reported (audit13 added its cadence; its amber needs the daily check after deploy) |
| Tier A of Best buys | the board firings are not checked against the session (latent: tier A is empty) | next round |

## 3. Upgrades (14), before and after

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | The likely-laggard list can exist, and so can the records that read it (laggard short, Opportunities/Best laggard part, the formula veto, the formula challenger) | learn2 read volume from closes_daily, which never stores one. In research/sig1/failing-first.log, the old code run on the live store's shape gives "no list for 2027-01-04: only 0 eligible names; recorded as skipped" | Dollar volume = close x volume of the same stored row (Marketstack's rows, else the Screener's packs); a missing session is missing, not 0; 10 of 20 needed. The same test now writes "33 of 330 eligible"; with 9 stored sessions a name is not eligible, with 12 it is (laggard.server.test.ts) |
| 2 | Insider clusters among $1M-a-day names get labels | the grader took the median of close x coalesce(volume, 0) from closes_daily = $0, so every cluster was "ineligible" for good, and the baseline was empty | the same stored dollar volumes. A row written ineligible only by the zero volume is decided again once, before any label. sig1.test.ts: AAA $2M eligible, BBB re-decided to $10M, once only |
| 3 | Opportunities and Best buys no longer count an insider purchase the market had not seen at the close | count(distinct owner) by trade day: the fixture with a purchase stored at 18:30 ET on the session and an empty owner reads 4 insiders | known-session rule (ratings6 knownSession), no empty owner: 2 insiders (screener3.test.ts, sig1.test.ts) |
| 4 | Best buys does not grade a session with a name's close still missing | it waited only while under 90% labelled, so 9 of 10 graded at once | waits for 95%, up to 3 sessions, as Opportunities (amendment 3) |
| 5 | A breakout pill no longer says "passed" for a pass that could be chance | "High tight flag: passed · 20% vs 9%"; "N of M passed" | "High tight flag: passed, not after correction"; the hover adds "does not survive the whole-register correction ... (adjusted p 0.2769)"; the header names it |
| 6 | Buying windows' "lean up" says its test does not survive the correction | "How far to trust it: every window comes from a test that passed on past data." | "… passed on past data, but the lean-up rules' test (2026-12-02-rule-sweep) does not survive the whole-register correction …, so those passes could be chance." Computed from the correction file |
| 7 | The commodity "Up/Down" call is not shown as a clean pass | green chip "passed a test"; "A small edge, not a promise." | chip "passed in part, not after correction"; the line adds "passed in part, for this class and horizon only. It does not survive the whole-register correction … (adjusted p 0.2769)" |
| 8 | The options lean is not read as a pass | "… next 20 sessions cleared the bar written down in advance"; options flow "passed on 20 sessions of history" | adds "That cell did not hold after trading costs, so it is not usable." and the correction sentence; options flow says "before costs, not after them, and not after the whole-register correction" |
| 9 | The monthly stocks list says its model failed | "Our lean: own for the month (untested)" | "Our lean: own for the month (the model did not pass its history tests; live check pending)"; sig1.test.ts pins the three verdicts |
| 10 | The squeeze summary leads with the volatility-matched failure | "How far to trust it: the rebuilt score passed its history test …", then the vol-matched "no edge" | "How far to trust it: not as a tested call. The rebuilt score passed against all stocks …, but not against stocks that swing as much. …"; follows the registered display rule (2026-12-14-m8-squeeze-rebuilt-vol-matched), as the rows already did |
| 11 | The reasons beside a BUY no longer read as three independent buy reasons | "Uptrend (…) · MACD above its signal · Stronger than SPY over 3 months" | "Uptrend (…; no edge alone) · MACD above its signal (no edge alone) · Stronger than SPY over 3 months", read from the direction test's results file (Every stock and Best buys rows) |
| 12 | The Best buys record cannot show a t from a handful of overlapping windows, and shows its baseline | the Record table showed "(t x.x)" from 10 graded sessions at every horizon, including 60; the line gave a hit rate with no baseline | t only from twice the horizon in graded sessions; before that "t from 40 sessions: windows overlap" (120 for 60). The line adds "10 drawn at random from the same BUYs: x%" |
| 13 | The model rating's chance has its base rate beside it | "62% chance to beat SPY over 20 sessions after costs" | "… after costs (any stock read on the same dates did 41% of the time, 2024-02 to 2026-06)", from learn8's date-matched base |
| 14 | The Screener's insider column does not say "none filed" from a months-old read | 0 from any `sec-form4:` read, however old (the reader is view-driven) | 0 only from a read in the 30 days to the close, else "not read yet" (sig1.test.ts) |

## 4. Registrations and scored results

Registered first, in commit "sig1-a" (research/register.json and their test-ledger rows; patch sig1-a.mbox), before
any code that uses them:
- **2026-12-23-sig1-laggard-dollar-volume.** An amendment to 2026-12-20-learn2-laggard-forward, which feeds five records. No list existed.
- **2026-12-23-sig1-insider-cluster-dollar-volume.** An amendment to 2026-12-22-ratings5-insider-cluster-forward. It had no row.
- **2026-12-23-sig1-insider-evidence-known-by-close.** An amendment to the Opportunities and Best buys records. No session was graded. The 12-21 and 12-22 rows stay as written.

**Scored: none.** These are amendments, with no outcome and nothing to score. **New signal ideas: none this round.**
The highest-value work was repairing records that would have stayed empty. A new idea would add a register cell (the
whole-register bar is already about p 0.00008) without a live record to judge it. Two candidates are on the
next-round list.

BH: unchanged. Amendments add no tested part, and m stays as each record's registration defines it.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

- `GET /api/jobs?mode=ratings6-insider-grade&dry=1`: `ok: true`. The note should say "N fired after 2026-12-22", and
  where a cluster had been written ineligible by the zero volume, "decided again with stored dollar volume". Nothing is
  written in dry mode.
- `GET /api/jobs?mode=learn2-laggards&dry=1` (if the route takes dry; otherwise the next scheduled run after the first
  stored session of January): the note should name "N of M eligible" with M of 300 or more. It must not say "only 0
  eligible". **If it says "only K eligible" with K under 300, report K.** That is the live coverage of Marketstack's
  rows and the packs, which could not be measured from here.
- `GET /api/collect?show=screener3-opps-day&limit=2` after the next close: the newest row's insider readings come only
  from purchases known by that close. Compare the "insiders" count with the previous build for a name with a same-day
  filing.

## 6. Owner questions

1. Costs for names under $5 in the Best buys, Opportunities and Every stock records are 1% a round trip. The site's own
   cost line says 2%. Should a descriptive re-read at the site's own costs be registered next round? That would add no
   verdict change.
2. The STRONG suffix has no edge over a plain BUY in learn8's base rates (41.5% vs 40.9% at 20 sessions). Keep it as
   an ordering word, or drop it from badges?

## 7. Not verified

- Nothing was deployed. Every after-figure comes from tests on in-memory Postgres or pure code.
- **Live coverage of the new volume source.** How many scan stocks hold 10 of 20 sessions in marketstack_eod or the
  packs on 2027-01-04 was not read: no read-only route counts it. Packs gain a volume a session from 12-18, so they
  hold about 11 sessions by then. Marketstack's daily rows cover the 469 most traded names, plus the rotation.
- No page was seen rendered (no local server for these tabs, no live site load from this Mac).
- The insider timing uses sec_filings.accepted_at where it is stored. A purchase with neither an acceptance time nor a
  filing day falls back to the session after its trade day, then to its storage time.
- The forward counts are one read at 07:00:01Z.

## 8. For the integrator (files other builders change)

- src/components/insider-filings.tsx (tabs34): its line "They are not used in any pick or ranking here." is false.
  "2+ insiders bought" orders Opportunities and Best buys (screener-opps.ts evidenceOf). Suggested words: "Two or more
  insiders buying adds one point to a stock's order in Opportunities and Best buys; that reading is untested."
- src/components/screener-opps.tsx (tabs34): its running record figures show from the first graded session. Best buys
  waits for RECORD_SHOW_MIN (10). Apply the same gate.
- src/components/explosive-board.tsx (tabs34): "Rows with a signal that passed on history first: options calls-heavy
  (top fifth) and the high tight flag", and the pills "calls-heavy · tested" and "passed". Both tests pass only before
  costs or before the correction. Use `passWord(id, true)` from src/lib/sig1/correction.ts.

## 9. Ranked next-round list

1. **Splits in pack-based labels** (screener2, Opportunities and Best outside the $1B+ scan). Register an amendment
   before the first 5-session Best grade (about 12-30): a session pair spanning a stored split (marketstack_splits) is
   unlabelled-by-split, counted and shown.
2. **Live coverage of the new dollar volumes** (dry-run above). If under 300 scan stocks are eligible on 2027-01-04,
   amend again before the list (for example, a 5-session minimum until the packs fill).
3. **Survivorship in the shown hit rates.** Register a descriptive read of unlabelled names and their last stored
   close beside each record's hit rate.
4. **Costs at the site's own cost line**, as a descriptive re-read (owner question 1).
5. **Liquidity from one heavy session.** Amend "liquid" to need 5 stored volumes, now that the volume source exists.
6. **Tier A's session check** in screener-best.server.ts (latent).
7. **STRONG suffix wording** (owner question 2).
8. Two new questions, each with the expected answer "no edge":
   - FINRA short-volume share (sig-12, registered, not yet run);
   - insider purchases by known session against same-volatility stocks.

## Skipped as low value

- The STRONG suffix rewording: it is an ordering word on four surfaces, and the owner decides (question 2).
- A regime split of live records: nothing is graded.
- Re-running any history test: nothing scored was touched.
- Plain "BUY" in a few Best buys and Opportunities sentences ("No tradable BUY at this close"): it names the reading,
  and the badge beside it is qualified.

## Checks

See the hand-back for exit codes.

## Changelog lines

- fix: The likely-laggard list could never have been written: it looked for trading volume in a store that keeps none, so every month would have read "0 eligible". It now uses the stored volumes, so the list, and the records and the best-buy formula that read it, can start in January.
- fix: Insider clusters are no longer all marked ineligible for the same missing volume, so their record can label clusters among stocks that trade $1M a day.
- fix: Opportunities and Best buys count an insider purchase only once it was public by that day's close, and no longer count a filing with no named insider.
- fix: Breakout pills, buying windows, the commodity direction chip and the options lean no longer say "passed" for history passes that do not survive the site-wide check for chance passes; they say so plainly.
- fix: The monthly stocks list says its model failed its history tests, instead of "untested".
- fix: The squeeze summary now leads with the finding that matters: no edge against stocks that swing as much.
- fix: The reasons beside a BUY say that the trend, MACD and RSI parts each showed no edge on their own.
- fix: The Best buys record shows its t only once enough sessions are graded for overlapping windows to matter less, and gives the random-10 baseline beside its figures.
- model: The model rating's chance now shows how often any stock beat SPY on the same dates (41%), so a 60% reads against the right baseline.
- fix: The Screener's insider column says "none filed" only from a filing list read in the last 30 days.
