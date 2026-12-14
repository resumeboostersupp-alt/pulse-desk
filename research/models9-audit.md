# models9 audit: the fourth check of the buy signals, live records against their history claims (2026-12-14)

Owner, verbatim: "continue auditing our buying signals and buying indicators for the best indicators", "Focus on
auditing for weaknesses and then upgrading them", "Make it four for each". Brief: `~/.config/pulse-desk/briefs/models7-brief.md`
(models9 section: live performance of every shown signal, pick and model against its registered claim, with intervals;
the regression guard; the findings-table rule). Branch `models9` from `builder/integrator` ae399637, with
`models8-a.mbox` applied first by `git am -3` (it was NOT on builder/integrator; 8 commits; three conflicts, all
"both sides appended": register.json, the package.json test list, changelog.ts, resolved by keeping both). Written by a
builder that wrote none of models6, 7 or 8. The one-page owner summary is `research/models-6-9-summary.md`.

## How this was done

- **Registered first.** Four entries were committed (8e5908a5, 10:33Z) and pushed before any outcome they name was
  computed: the explosive4 earnings/short-selling ablation (H8), the swing list's volatility companion (H5), a
  volatility companion for the catalysts5 study (K2, before that study's first run), and a descriptive live read (L).
  Disclosure: the four entries' `registeredAt` field reads 10:50Z and the catalysts5 companion's barNote says "no run
  exists at 10:45Z"; both were typed ahead of the clock by mistake. The true times are the commit (10:33:13Z) and the
  push (the Actions run it triggered was created 10:34:31Z); the check for a catalysts5 run was made at about 10:31Z.
  Left as committed: the register is append-only and the Actions run hashed the entry as written.
- **History runs in GitHub Actions only** (`.github/workflows/models9-backtest.yml`, run 49266351961 on eba0f2f3),
  reading the encrypted caches on builder/models6-data and builder/models8-data. Nothing ran on this Mac.
- **Live records read only through the deployed routes** with the cron secret: `/api/jobs?scorecard=1` (10:28Z) and
  `/api/jobs?backup=page&table=estimates` (49,645 stored estimates and their stored grades, read-only). The bet tables
  were deliberately NOT read: the favourite-longshot cells are judged on them on 2027-06-30.
- **Intervals allow for clustering.** Rows that settle on the same day move together (one market week, one NFL Sunday),
  so every live figure below carries a day-clustered standard error; row-level intervals would be far too narrow.

## The answer in six lines

1. **The big-move model leans on earnings dates, and not on short selling.** Refitted on the same history without its
   three earnings inputs it is measurably worse (AUC 0.8613 to 0.8342, per-date Brier loss 0.00105, t 4.06, both
   halves, BH 0.00005): about a sixth of its gain over the base rate comes from report dates whose known-since time
   the saved calendar cannot show (models6 F6). Without its five short-selling inputs nothing changes (AUC 0.8609,
   t -0.85). Today's 10 stops giving short-selling reasons; its fold says both.
2. **No live record of a stock buy signal has a graded row yet** (69 records; every stock list's first grades fall
   from 2026-12-18 to 2027-01). Nothing can yet be called decayed or confirmed live.
3. **Where the site's own chance meets the exchange price live, the price is better.** On 4,112 exchange questions
   with both figures, the site's chance scored worse than the price (Brier gap -0.0093, t -2.13 by day); for weather
   -0.021, t -3.16. The weather page already says the crowd has been right more often: wording matches evidence.
4. **The crowd's "said 37%, happened 38%" is mostly NFL player props from eight Sundays** (3,038 of 4,713). Clustered
   by question, no band gap is distinguishable from noise (overall t 0.9). It says the exchange prices are not badly
   off; it says nothing for or against the favourite-longshot cells (not read; judged 2027-06-30).
5. **The weather voices' own chances are over-confident live**: the picked range was said 42% and came true 26%
   (t -4.2 by day); the HRRR voice said 50% and was right 10% (7 of 70). That record is the registered
   2026-12-02-weather-forward-nbm (not yet judged; needs 300 station-days); the site's source changed today.
6. **Catalysts5 was about to repeat the pattern every audit found**: its controls match price and trading size, not
   volatility. A companion against equally volatile stocks now runs in the same first run, before any outcome.

## H8 result (2026-12-14-m9-explosive4-earnings-short-ablation; Actions run 49266351961)

| | Full model | Without earnings dates | Without short selling |
|---|---|---|---|
| AUC (judged months 2025-06 to 2026-11) | 0.8613 (reproduced to the digit) | 0.8342 | 0.8609 |
| Brier | 0.041891 | 0.042960 | 0.041858 |
| Top tenth's 25% rate | 23.0% | 21.7% | 23.5% |
| Per-date Brier loss from removing (mean; t; halves) | | +0.001052; 4.06; +0.00071 / +0.00138 | -0.000033; -0.85; both below 0 |
| Dates where removing hurt | | 28 of 35 | 15 of 35 |
| One-sided p / BH (2 sets) | | 0.000024 / 0.000048 | 0.80 / 0.80 |
| **Verdict** | | **HELPS** | **NO MEASURABLE HELP** |

113,145 judged rows, 35 dates, 5,706 big moves. Rows with an earnings input on: 22,010; their big-move rate 9.7%; mean
chance 8.6% with the dates, 4.9% without. Reading: earnings weeks really do move more (catalysts4's event study), and
most report dates are announced weeks ahead, so most of this skill is probably honest; but the history cannot separate
the few dates confirmed late, so the fold now says part of the skill rests on dates whose timing cannot be checked.
The live model reads the calendar as it stands each day, which is point-in-time by construction: the forward record
(2026-12-08-explosive4-forward) is the clean test.

## The live read (2026-12-14-m9-live-vs-history-read; estimates read 10:34Z, after the entry was committed at 10:33Z)

| Record (kind) | Graded | Days | Said | Happened | Gap (day-clustered SE) | History claim | Reading |
|---|---|---|---|---|---|---|---|
| Exchange prices (crowd), all | 4,713 | 14 | 36.7% | 37.9% | +1.3 (0.8); by question t 0.9 | none (the market's own number) | calibrated within noise |
| crowd: NFL props | 3,038 | 8 | 43.0% | 45.8% | +2.8 (1.1) | none | 8 Sundays; 60-80 band said 65, happened 52 |
| crowd: everything else | 1,675 | 15 | 25.3% | 23.7% | -1.6 (1.5) | none | calibrated |
| Site's chance vs price, same 4,112 questions | | 14 | Brier 0.1976 vs 0.1883 | | gain -0.0093 (0.0044), t -2.13 | weather and NFL models: market better on history | **price better live too** |
| btc15 (likelier side) | 762 | 16 | 58.1% | 57.5% | -0.6 (2.3) | 2026-12-12-m5-btc15-forward: vs price-so-far rule, read at 1,000 | calibrated; vs the rule 63 since entry: too few |
| NFL games (likelier team) | 33 | 9 | 67.1% | 60.6% | -6.5 (5.9) | history: market better (did not pass) | too few |
| Entry levels (said 25/50/75) | 4,461 | 7 | 50% | 58.0% | +8.0 (5.4) | 2026-12-02-levels-fill-odds: too few to tell, odds retired from pages | one week of falling prices |
| Exit levels (said 25/50/75) | 4,461 | 7 | 50% | 38.1% | -11.9 (3.2) | as above | same week: mirror image; widths roughly right, direction moved |
| Weather voices, picked range | 280 | 10 | 41.6% | 25.7% | -15.9 (3.8) | 2026-12-02-weather-forward-nbm: not yet judged | over-confident; HRRR 50% said, 10% right; NWS calibrated (31.7 / 31.4) |
| crowd on the same picked ranges | 280 | 10 | 32.7% | 25.7% | -7.0 (3.5) | | the picks are where voices disagree with the crowd |
| Props: Kalshi vs bookmaker (power de-vig) | 383 | 5 | 48.7 / 49.7% | 52.5% | book minus crowd Brier +0.0002 (0.0009) | 2026-12-02-devig-method: power slightly better on history | no difference |
| Props at T-6h (crowd) | 1,107 | 17 | 47.9% | 46.9% | -1.0 (1.3) | none | calibrated |
| Props: usage and matchup agree | 429 | 2 | 48.3% | 53.9% | +5.6 (1.7) | 2026-12-07-props-usage-matchup-forward (400 units or 2027 week 8) | 2 game days: cannot be read |
| Coin order flow, sign right at 4 h / 24 h | 628 / 629 | 7 | | 51.8% / 55.8% | vs 50: +1.8 (3.4) / +5.8 (7.8) | 2026-12-07-crypto-orderflow-forward, judged 2027-03-07 | nothing yet |
| NFL top scorer picked | 57 | | | 36.8% (Wilson 25.5-49.8) | random pick 20.3% | none | better than random; not grading since 12-08 (L6) |
| Stock lists (squeeze, explosive, swing, cheap, movers, breakout ...) | 0 | | | | | each its own | first grades 2026-12-18 to 2027-01 |
| Conformal and shown ranges | 0 | | | | | passed on history (79-80 in 100) | first stock grades 2026-12-18 |

## Findings table (a = implemented and verified, b = re-tested by a new registered entry with its outcome, c = blocked with reason and revisit date)

| # | Model / page | Weakness | Severity | Evidence | Fix | Status |
|---|---|---|---|---|---|---|
| H8 | Explosive4 big-move chance (Today's 10, Explosive tab); models6 F6 | Earnings dates not point-in-time; short-selling inputs given as reasons with no test that they add anything | medium | 61,988 of 305,274 rows used a date with no known-since stamp | 2026-12-14-m9-explosive4-earnings-short-ablation, registered first, run once in Actions | **b**: EARN HELPS (t 4.06), SHORT NO MEASURABLE HELP. Display **a**: short-selling reasons dropped on Today's 10, two fold lines (unit-tested, regression-guarded; live check owed after deploy) |
| H5 | Swing combined list forward v2 (models8 H5) | Judged only against SPY and the other floor-clearing stocks: a high-ATR list beats SPY by beta and swing | low | parent passRule | 2026-12-14-m9-sw2-ensemble-vol-companion registered before any session graded (0 of 3) | **c**: the tally code is owed at the parent's judge step (60 graded sessions, about 2027-03); revisit 2027-02-01 |
| K2 | Catalysts5 explosion study and set-up lift (not yet run) | Controls by price band and dollar volume, not volatility: a lift can be the volatility of the stocks that have such events | high (would have been shown as 'x times as often') | study.ts control cells; every earlier jump claim shrank when volatility-matched (m7 G1, m8 H1) | 2026-12-14-m9-catalysts5-vol-companion, registered before the first run; computed in the same run (`volCompanion` in study.ts), shown in the history line in the entry's words, ledger reads it | Code **a** (4 unit tests on synthetic worlds: an event that only lands on volatile stocks loses most of its lift; the parent's figures unchanged). Outcome **c**: the study runs when the integrator dispatches catalysts5-study.yml after deploy; the calendar forward part 2 companion is owed at its judge step (1,000 graded events) |
| L1 | Exchange cards: the site's chance beside the price | Live, the site's chance is worse than the price on the same questions | medium | Brier gap -0.0093, t -2.13 (14 days); weather -0.021, t -3.16; props -0.005, t -1.56 | None owed: the weather page already says the crowd has been right more often; the bets cards name no pick until 2026-12-08-favourite-longshot-bands-forward passes | **a** (wording checked against evidence in code: desk.tsx weather notes; nothing claims the site beats the price) |
| L2 | Track record "crowd calibration" (4,713 graded, said 37 / happened 38) | Read as broad evidence; it is 64% NFL props over 8 Sundays and clustered | low | by question t 0.9; Props 60-80 band said 65, happened 52 (122 rows, 7 days) | Report it with its make-up here; no page claim depends on it | **b** (this read) |
| L3 | Weather forward voices (2026-12-02-weather-forward-nbm) | The voices' chances for their own picked range are over-confident live; HRRR badly | medium | 41.6% said, 25.7% happened (t -4.2); HRRR 7 of 70 right at about 50% said | The registered test judges it at 300 station-days; the source changed today (NWS CLI + NCEI, weather builder) | **c**: judged by its own entry; revisit 2027-01-05 (old-source rows end 2026-12-13, which that entry must say) |
| L4 | Entry and exit levels record | Odds still written daily though retired from pages (levels-fill-odds too few to tell) | low | entry +8, exit -12 points over one falling week (7 days) | None: pages show distances only; the record stays as a forward record | **a** (verified in code: desk.tsx says the retired check is not read on a market page) |
| L5 | Every stock-list forward record (squeeze, explosive board, explosive4, swing, cheap arms, movers, breakout, catalysts4) | Cannot be compared with history yet | n/a | 0 closed rows at 10:28Z | Next read when 10-session records grade in numbers | **c**: revisit 2027-01-05 (as models8 H7) |
| L6 | Track record scorecard, NFL top-scorer record | Showed "not grading ... the database does not say why" though the grader states why | low | ledger.server.ts gradeNfl comment; 6 overdue since 12-11 | KIND_LINKS `held` reason in call-scorecard.ts | **a** (regression test; live check owed after deploy) |
| L7 | Conformal and shown ranges (passed on history) | No live grade yet | n/a | first stock rows due 2026-12-18, asset rows 2026-12-18 to 2027-01-02 | none | **c**: revisit 2026-12-21 |
| K3 | Options lean (passed in part before costs) | Return pass only before costs | low | models6 F17 | already "did not pass after a 0.5% cost" on What to buy | **a** (regression-guarded; in the deployed build f58825d8) |
| K4 | Swing setups, swing2 families, ensemble, ranker; the swing chance table | Every history test failed; the swing ranking's chance is flat on history (said 13% to 58% across tenths, happened 27% to 30%) | low | sw2-ensemble-history, m5-ranker-history (4 tries), chance table S | none owed: shown as untested/failed; the forward records judge | **a** (verdicts read through test-ledger) |
| K5 | Picks engine and combined model | Picks engine did not pass; combined passed by 0.3% Brier | low | models6 F10, models7 G6 | combinedMargin on the page | **a** (regression-guarded; deployed) |
| R | Regression guard (brief) | No single test held the earlier fixes in place | medium | | `src/lib/models-regression.test.ts`: 18 tests, one per implemented finding of models6-9; every models6/7 (a) string also checked in the deployed build f58825d8 (13 of 13 present) | **a** |
| G4, G8, G10, G11, H2 | carried rows | as models7/models8 | | | unchanged | **c** at their dates (2026-12-21 to 2027-03-01) |

## Earlier (a) rows still true live?

- Deployed build (`/api/version`, 10:41Z): f58825d8 = models6 and models7 shipped; models8 not yet deployed.
- Every models6/models7 (a) string checked in that build's source: 13 of 13 present (survivors-only lean, next-session
  note, register-wide word, small margin, scorecard route, squeeze calm, options after cost, bigger swings,
  same-volatility line, Best plays heading and pill, New York tally day in both tallies).
- `/api/jobs?scorecard=1` answered 200 with 69 records (models6 F11 true live).
- Pages themselves are behind the site lock and were not opened (no bet tab on a local server).

## Checks (real exit codes)

- `node --experimental-strip-types --test` on m9-explosive4-ablation, m9-explosive4-ablation-view,
  catalysts5/vol-companion, catalysts5/study, catalysts5/calendar, catalysts5/script, models-regression, test-ledger,
  test-figures, explosive-audit: all pass (exit 0). insights-b and the nav tests fail locally only on
  `@electric-sql/pglite` missing from this worktree (CI installs it).
- Actions run 49266351961 (models9 backtests): success; harness reproduced the stored AUC and Brier exactly.
- CI on builder/models9: see the hand-back.
- No new collector step and no lane seconds (lanes.test.ts in CI).

## What the integrator must run after deploy

1. Explosive tab, Today's 10: no row gives a short-selling reason ("Among the most heavily shorted ...", "Shorts held
   rose ..."); the method fold shows the two ablation lines with 0.8342 and 0.8609.
2. Track record: the NFL top-scorer line reads "Its rows stay open by design ...".
3. Dispatch catalysts5-study.yml as planned: the results file then holds `volCompanion`; the history lines carry
   "Against stocks equally volatile that day".
4. Delete builder/models9-run after merge; keep builder/models6-data and builder/models8-data.
