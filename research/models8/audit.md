# models8 (round of 2026-12-23): upgrading the prediction models

Owner, 2026-12-23: "Can we upgrade our prediction modeling". Brief: `~/.config/pulse-desk/briefs/models8-brief.md`.
Branch `builder/models8` (pushed as `builder/models8-r2`, see the hand-back). Not advice; no orders, no sizing.

## The answer

**No upgrade won, so every shown chance stays as it is.** Three challengers were registered first, fitted on rows due
before 2026-12-15 and judged once on rows due 2026-12-15 to 2026-12-22. None passed its bar. The closest was the bet
cards' own chance moved toward the exchange price. On 1,608 held-out questions its miss score fell from 0.196 to 0.187
(t 1.96 against a bar of 2.0, and 0.69 after the whole-register correction). That is no better than the price itself
(0.187).

What users can now trust that they could not before: the Track record tab says, for every chance the site shows, how
it scored against the simplest figure it has to beat. The plainest finding there: **on Kalshi and Polymarket cards the
site's own chance has been less accurate than the price** (3,602 questions, miss score 0.189 against 0.178, t 3.0 by
day). Weather is the worst (0.125 against 0.101, t 4.2).

## Order of work (what was seen when)

| When (UTC) | What |
|---|---|
| 04:30:21 | Per-kind counts only from `/api/jobs?scorecard=1`. Every said, happened and score field was dropped before saving. |
| 04:36:33 | Commit 6f9c342f: six register entries and their ledger rows (models8-a.mbox). Pushed at 04:36:47 as `builder/models8-r2`. |
| 04:37-04:38 | One read of `estimates` through `/api/jobs?backup=page&table=estimates`: 82,605 rows, inside the window, kept outside the repo. |
| ~04:50 | Commit cf611707: the scorer, its unit tests and the empty results file, committed before the run. |
| after | One run of `scripts/models8-score.mjs`. It writes `src/lib/models8-results.ts` and refuses to run again. |

The disclosure is in each entry. The models9 read of 2026-12-14 covered rows due up to 12-14, which is only the fit
period. The Track record page shows aggregate calibration to any visitor, but this builder did not open it.
`registeredAt` reads 04:34Z: that is when the text was appended, two minutes before the commit, and not ahead of the clock.

## 1. Inventory: every model shown, with its live forward record

Live figures come from the one read (2026-12-23T04:38Z): Brier miss score (lower is better), with the error clustered
by settle day. "n" means graded rows; for bet cards it means first-day rows, one per question.

| Model (where shown) | Predicts | Inputs / fit | Live n | Live miss score vs baseline | Calibration (live bands, n >= 30) | Leakage / as-of |
|---|---|---|---|---|---|---|
| Bet cards' own chance, "ours" (Kalshi, Polymarket, Weather, Props, Economy, Politics) | the chance the outcome happens | Per group: weather = the corrected ensemble, props = the projection, politics = named sources. Weight b = 1 by the owner's definition (stack.ts SAY) | 3,602 | 0.189 vs **price 0.178**, price better (t 3.0) | 0-20: said 9, happened 11. 20-40: 31 / 34. 40-60: 49 / 54. 60-80: 67 / 63 | Written once a day before the close; first-day row used; graded from the exchange's result (0 mismatches with `result`) |
| ... Weather | high/low range | corrected forecast | 868 | 0.125 vs 0.101, price better (t 4.2) | 40-60: said 45, happened 33 (79 rows) | the station day had not begun when written |
| ... Props | player prop yes | projection | 2,694 | 0.211 vs 0.205, price better (t 2.1) | under-says "yes" below 60 | 13 game days |
| ... Economy, Climate | | | 10, 30 | too few | | |
| Exchange price (shown first on every card) | the same outcome | the market | 3,582 | 0.179 vs 0.231 for the earlier questions' rate | 40-60: said 50, happened 56 (1,452 rows, mostly props) | the market's own figure |
| Bitcoin 15-minute chance (Today, Crypto) | the window closes above its open | btc-estimate.ts on the price so far | 1,156 | 0.232 vs 0.251 for the earlier windows' rate, better (t 2.7) | 20-40: said 29, happened 15 (67). 60-80: 69 / 58 (57) | written at least 300 s before the bell |
| NFL game model (NFL desk, recorded only) | home team wins | line plus model | 50 | 0.225 vs 0.233 for the line (de-vigged by share): too few | | graded from nflverse |
| Ranges said to hold 80 in 100 (market pages, conformal) | the price stays inside | conformal tables | 41 | conformal assets, 5 bars: held 84 of 32 over 4 periods (too few). Shown funds and markets: 9 | | registered reads at 60 periods (range-record.ts) |
| Stock 5/20-session conformal ranges; vol panel | range; size of the next move | conformal; pooled HAR | 0 graded rows (one weekly row each holds every stock) | waiting | history: held 79 in 100 | |
| Big-move chance (explosive4) | a 25% move either way in 10 sessions | logistic on volatility and earnings dates | 0 of 29 | waiting | history: AUC 0.861 | earnings dates are not point-in-time (models9 H8) |
| Winners and losers chance and the rating (Stock Signal, market pages, Screener, What to buy) | beats SPY after costs in 20 sessions | learn1 wl-1 | 0 of 3 | waiting (first grades about 2027-01-14) | history did not pass; AUC about 0.51 (learn6) | survivor-free forward |
| Best-buy formula (What to buy) | names that beat SPY after costs | learn5 weights | no graded forward row yet | history: +3.1% at 20 sessions with fair ties (learn8) | n/a (a ranking) | judged about mid-April 2027 |
| Squeeze, Explosive board, Under $10, swing, breakout, movers lists | lists (not chances) | various | 0 graded | waiting | n/a | each its own register entry |
| Revenue growth chance | next quarter beats a year ago | revgrowth model | 14 graded, 0 usable (no reported quarter yet) | waiting | | |
| Earnings beat chance | the company beats the forecast | earnings model | 13 written, 0 graded ("not grading") | | | named in the report for audit12 |
| Outside views / base-rate ladder (bet cards) | event base rates | outside1-3 | the daily record is outside3's | outside3: no edge after fees in 12 cells | | |
| Props: Kalshi vs bookmaker (power de-vig) | prop yes | the book | 20,337 graded (ten-minute slots) | its own register entry (2026-12-02-devig-method) | | not re-read here |

## 2. Ranking: the most wrong where users see them

1. **Weather "ours" on the bet cards**: the price has been closer (t 4.2), and the 40-60% band is 12 points over-confident.
2. **Bet cards' "ours" overall**: the price has been closer (t 3.0) on the site's largest graded record.
3. **Props "ours"**: the price has been closer (t 2.1). It says "yes" too rarely below 60%.
4. **Bitcoin 15-minute chance**: it beats the plain rate but is over-confident away from 50% (the 20-40 band: said 29, happened 15).
5. **Winners and losers chance**: shown widely, no ranking skill on history, and no live grade yet. It can only be judged forward.

## 3. Challengers (registered first) and held-out results

All six entries are in family `models8-2026-12-23`. BH is taken over the whole register: m = 634 cells, using
2026-12-22-ratings5-edge-family's definition with this round's three primary cells added.

| Entry | Challenger | Held-out n (days) | Miss score: current / challenger / baseline | Gain, day-clustered t | Placebo | Halves | BH adj. p | Verdict |
|---|---|---|---|---|---|---|---|---|
| 2026-12-23-models8-bet-pick-pooled-held-out | ours moved toward the price, b fitted per group (Weather b = 0; Props, Economy and Climate take the pooled b = 0.08) | 1,608 (8) | 0.1958 / 0.1865 / 0.1870 (price) | +0.0092, t 1.96 (by event: t 1.87) | 0.005 | +0.0068 / +0.0183 | 0.69 | **did not pass** |
| 2026-12-23-models8-bet-pick-recalibrated-held-out | shrunk Platt on ours (pooled a -0.02, c 0.87; Weather c 0.86) | 1,608 (8) | 0.1958 / 0.1956 / 0.1870 | +0.0002, t 0.37 | 0.31 | -0.0002 / +0.0019 | 1.00 | **did not pass** |
| 2026-12-23-models8-btc15-recalibrated-held-out | shrunk Platt on pAbove (a -0.013, c 1.04) | 378 (8) | 0.2479 / 0.2481 / 0.2506 (rate) | -0.0002, t -1.34 | 0.89 | both below 0 | 1.00 | **did not pass** |
| 2026-12-23-models8-challengers-forward | the three, parameters frozen, on rows made from 2026-12-23T06:00Z | | | | | | | running, judged 2027-02-15 |
| 2026-12-23-models8-wl-chance-shrunk-forward | the wl chance against the base rate and a 50/50 mix | | | | | | | running, judged with its parent |
| 2026-12-23-models8-live-scorecard-read | descriptive | | | | | | | descriptive record |

The expected answer, written first, was no improvement out of sample, and it held. The pooled challenger did help on
the held-out days (every day was positive, placebo 0.005), but it fell under the t bar. Even at its best it is only as
good as the price: the challenger against the price scored +0.0005 (t 1.32). Per group (secondary, no verdict):
Weather's fitted b is 0, so the mix there is the price, and it beat ours with t 2.72 on 294 rows over 7 days.

Checks: 0 crowd rows where `hit` disagrees with the stored `result`; 0 btc rows where `hit` disagrees with `above`;
0 crowd rows voided. In the stored file, `gainVsBaseline` of the descriptive read is the model's Brier minus the
baseline's (a loss, despite the name). The display reads the Brier fields only, and a unit test pins the sign.

## 4. What changed for users

- Track record tab: a new section, **"How good are our predictions?"** (`src/components/models8-scorecard.tsx`, mounted
  in `call-scorecard.tsx`). For each shown chance it gives graded n, dates, miss score against its baseline, which one
  was closer, and said-versus-happened bars per band with the widest gap. It also shows range coverage, and this
  round's three upgrades as shadow records, each with its test link.
- No shown chance changed. By the registered display rules, a challenger that does not pass leaves the cards unchanged.
- Hover lines on the shown chances (bet cards' "ours", the Bitcoin chance on Today and Crypto) live in `desk.tsx`,
  which tabs32 changes. They are NOT committed here. The integrator applies
  `~/.config/pulse-desk/patches/models8-desk-hover.patch` (61 lines: `useTrackRecord()` in CallBoard, BtcCard and Today,
  and a `title` on the three chance spans) after tabs32 lands.

## 5. Changelog lines (integrator)

- model: "The Track record tab now has 'How good are our predictions?': every chance the site shows, scored against the simplest figure it has to beat. The site's own chance on Kalshi and Polymarket cards has been less accurate than the price (3,602 questions), so read the price first."
- model: "Three upgrades to the shown chances were tested on eight days they were not fitted on, and none beat the current one by its bar, so nothing shown changed. They keep a forward record, judged 2027-02-15."
- model: "The winners and losers chance now has a registered check against the plain share of stocks that beat SPY, judged with its live record."

## 6. Not verified

- The scorecard has not been seen rendered: no local dev server (the Track record page reads the database) and no load of the live site from this Mac. Check after deploy, and check the hover patch after it is applied.
- The results file is one dated read and does not refresh. A refresh is a new descriptive entry.
- Only 8 held-out days: day clustering leaves 8 clusters, so the t values are rough.

## 7. Next round, ranked

1. Weather "ours": put its live record (price closer, t 4.2) to the owner against the 2026-12-02 definition (b = 1). The registered challenger keeps the forward record to 2027-02-15.
2. A live, auto-refreshing scorecard: add "ours" as a CHANCE_KINDS entry read from `detail->>'ours'` in `call-scorecard.server.ts`, so the scorecard is not a dated file.
3. The Bitcoin chance's tails (20-40 said 29, happened 15): register a band-wise test once 1,000 more windows grade.
4. Read the range-coverage records at their registered 60 periods (conformal ranges, about 2027-02).
5. The earnings-beat record writes rows and grades none ("not grading"). That is a grader fault for audit12.
6. The wl chance: judge it with its parent (about 2027-03); the base-rate display rule is registered.

## Deliberately skipped (low value this round)

- A new model page: the Track record already holds the calibration tables. The scorecard is one section in it.
- Recalibrating explosive4, squeeze or the stock lists: they have no graded live rows, and their history tests are their own.
- NFL game shrinkage: 50 graded games is too few to fit and judge.
- Props versus bookmaker: its own registered test, which audit12 is changing.
