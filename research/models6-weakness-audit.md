# models6 weakness audit: every buy-side signal and model on file (2026-12-14)

Owner, verbatim (latest): "Ok let's continue auditing our buying signals and buying indicators for the best
indicators"; earlier: "continue auditing our predictive modeling for weaknesses and upgrading them".
Brief: `~/.config/pulse-desk/briefs/models6-brief.md` (AUDIT FIRST, RAISED BAR, INTEGRATOR ADDITIONS) and the
findings-table rule in `models7-brief.md`. Branch `models6` (from `builder/integrator` 57b3b23f).

## How this was done, and how far to trust it

- **Read, not guessed.** Every verdict below was read through `src/lib/test-ledger.ts` `verdictFor` over all 305
  register entries (a script run on 2026-12-14, the same function the pages use), and every figure from the shipped
  `*-results.ts` file or the register entry it names. Page wording was read from the components.
- **Live forward records were NOT read.** They live in the database behind the site lock; no job route serves them
  (finding F11). The integrator's last read is the only live figure quoted.
- **Backtests ran in GitHub Actions, never on this Mac** (job `.github/workflows/models6-backtest.yml`; data = the
  builders' Yahoo cache, exported once, encrypted, branch `builder/models6-data`, bundle SHA-256 a12367b3...).
- **Earlier audits are not repeated.** `research/model-audit-2026-12-08.md` (28 weaknesses), the edge ledger
  (`src/lib/edge-ledger-results.ts`, 2026-12-08) and `research/models5-plan.md` (calibration) stand. Rows below are
  new, or an earlier row whose status changed.

## The register in one table (2026-12-14, 305 entries)

| Verdict | Count |
|---|---|
| running (forward record) | 104 |
| did not pass | 82 |
| not yet run | 47 |
| passed in part | 27 |
| passed | 16 |
| void | 13 |
| too few to tell | 10 |
| descriptive record | 5 |
| withdrawn | 1 |

146 entries have decided something (pass, part, fail, few, void). Of the 43 passes and part-passes, most are about
size, ranges and calibration. **Stock-direction passes after costs that survive the register-wide false-discovery
check: none.** The only stock return passes (rule sweep B12, B14, B17, B20) are on today's survivors and do not
survive it (edge ledger: BH 0.15 to 0.23).

## The answer in eight lines

1. **No buy signal on the site has earned a place in a "Best plays" list yet.** Every stock return pass is on
   today's survivors, and the four that pass (wild stocks, stocks down 50%, long-run losers, strong after a down
   month) are the rules that missing failed companies flatter most.
2. **The longer Marketstack history will not fix survivorship**: of twenty companies gone since 2012, Marketstack gave the full prices of one (registered test, 2026-12-30),
   and its queue is today's directory. Only the Tiingo research store is survivor-free, and at the Starter plan it
   fills 400 names a month: 396 of the 2,400 the two registered survivor-free tests wait for (ETA about 2027-05).
3. **Every stock-list test since 2026-12-05 used one five-year window** (2021-12 to 2026-12), and its "held-out"
   years (2023-2026 or 2024-12 to 2026-11) are a rising market that earlier tests had already scored.
4. **The stock universe is chosen with today's knowledge**: listed today AND worth $100 million or more on
   2026-12-02. A stock that grew into the list is in it; one that shrank out is not. That flatters every jump and
   long rate on small stocks more than plain survivorship does.
5. **Several lists measure the move from the close of the day they flag**, while the flag uses that day's close and
   volume; the first price a reader can get is the next open. Registered and run: the Under $10 arms re-measured
   from the next open still pass (arm A loses about 2 points of its jump rate to the first gap) (F5).
6. **The Bollinger squeeze tests ran** (Actions run 49216619720). Bigger moves after a squeeze: PASSED at 5, 10 and
   20 days, but only against the stock's own recent calm (in plain size the squeezed stocks moved about as much as
   others: 4.1% against 4.3% over 5 days). Squeeze break with the trend: DID NOT PASS (trailed SPY by 0.83% per
   10-day trade on held-out years, t -2.52).
7. **The register-wide multiple-testing family is six days stale** (209 entries then, 305 now) and the edge ledger's
   verdicts are not recomputed when new passes land.
8. **Live records cannot be audited from outside**: 104 forward records, no read-only route. Fixed in the patch
   (`/api/jobs?scorecard=1`); the integrator must check it after deploy.

## Findings table (status per the models7 rule: a = implemented and verified, b = re-tested by a new registered entry, c = blocked with reason and revisit date)

| # | Model / page | Weakness | Kind | Severity | Evidence | Fix | Status |
|---|---|---|---|---|---|---|---|
| F1 | Rule sweep B12/B14/B17/B20; What to buy "Leans up" group; Picks rule table; stock price-target card | The only stock return passes are survivor-flattered rules, and What to buy files them as "Leans up" | survivorship | high | `rule-sweep-results.ts`: B12 "wildest tenth" +2.15%/month, hit rate 47.7%; B14 "down 50%+" +2.63%, hit 49.5%; B17 "weakest over two years" +1.84%, hit 47.2%: gains from a few huge winners, exactly where dead companies are missing. Published work finds the opposite for high volatility (low-volatility anomaly). Edge ledger: "not yet testable", BH 0.15-0.23 across 214 cells. `buying-windows.ts` WINDOW_SIGNALS gives all four tier 1 = "Leans up" | (1) What to buy: each rule-sweep tier-1 signal reads "Leans up, on today's survivors only" with the reason (survivor-free test pending; register-wide check from the edge ledger), and the page headline says so. (2) The two survivor-free re-tests already registered (2026-12-08-survivor-free-rules-history, 2026-12-09-tiingo-rule-sweep-sample) decide | (1) **a** in models6-a.patch (unit-tested; live check after deploy). (2) **c**: Tiingo store 396 of 2,400 names, Starter plan 400 symbols/month (`/api/jobs?tiingo=status`, 2026-12-14); revisit 2027-01-08 (next month's 400), ETA about 2027-05. Owner answered 2026-12-14: no purchase, so the design works around it: the store keeps filling at 400 symbols a month (the free path), What to buy keeps "on today's survivors only", and Best plays (models6 stage c) admits nothing until a survivor-free test passes; revisit dates unchanged |
| F2 | Marketstack 15-year history (marketstack3) as the "survivorship-free longer sample" in the brief | Marketstack is NOT survivor-free | survivorship | high | `marketstack.server.ts` probe note: Lehman (2008) answered 422, and of twenty companies gone since 2012 one came back full, 3 at all (registered test, 2026-12-30); queue = today's directory (12,921 US listings). Status 2026-12-14: 310 of 12,981 stored, ETA 2027-01-02 | Use Marketstack only for MORE YEARS and REGIMES (2011-2026 includes 2015-16, 2018, 2020, 2022), always labelled "today's listings only"; survivor-free claims only from Tiingo | **c**: history ETA 2027-01-02; revisit 2027-01-05 to register the regime re-tests (F3) on it |
| F3 | Every stock-list test since 12-05: swing families, breakout rules, squeeze v1/v2/v3/rebuilt, explosive v2/v3/v4, cheap stocks, bb squeeze, swing2 | One five-year window; held-out years are one rising market | regime | high | Cache 2021-12-02 to 2026-12-01 (3,899 names). Held-out: explosive4 2025-06 to 2026-11; squeeze 2023-03 to 2026-11; bb 2024-12 to 2026-11. bb direction run: SPY below its 200-day average on 13 of 102 held-out weeks only | Report every stock-list result by regime (SPY vs 200-day; VIX third) where the file allows (bb does); re-test the passes on the Marketstack 15-year history as NEW entries | **c**: data ETA 2027-01-02, revisit 2027-01-05 |
| F4 | bb squeeze held-out; any new test on the same cache | The "held-out" years are not fresh: earlier entries scored the same stock-days | multiple testing | medium | 2026-12-08-swing-setups-history (tight-range breakout V), breakout-rules (vcp, flatBase), squeeze/explosive all scored 2021-12 to 2026-12 before the bb entries were written | Say it in the bb verdict; count the bb family in the register-wide family (F7); the forward record is the fresh sample | **a** (this file; bb line names "today's listings only"); register-wide part is F7 |
| F5 | Under $10 arms A and B; squeeze watch "+25% within 10 sessions after costs"; breakout rules; explosive4 | Move measured from the flag-day close while the flag uses that close and volume; a reader acts a session later | look-ahead (same bar) | medium | cheap-screen.ts outcomeAt: jump from closes[i], i = flag day. squeeze-rebuilt labels "from the close of t"; brk20 uses close and volume of t. Swing setups, options lean, sentiment gauges and bb direction already enter at t+1 | (1) New entry 2026-12-14-m6-next-open-rescore: both arms from the next open with costs by price band, run once in Actions. (2) Squeeze watch wording now says the chance is counted from the flag-day close | (1) **b**: registered 05:30Z before any outcome; run once in Actions 49217371269: BOTH ARMS STILL PASS from the next open (A 18.4% jumped 30% vs 12.0%, 2,685 flags; B 19.3% vs 12.0%, 7,763 flags; same-close originals 20.4% and 19.7%; arm A loses about 2 points to the first gap; average 20-session return after price-band cost A +1.5%, B +2.2% vs +0.6% for any cheap stock, today's listings only). Kept in `src/lib/m6-next-open-results.ts`, shown on Under $10. (2) **a** in models6-a.patch |
| F6 | Explosive4, squeeze v1/v2 "catalyst", catalyst size, bb report | Earnings dates are not point-in-time | look-ahead | medium | explosive-audit-results.ts: 61,988 of 305,274 explosive4 rows use an earnings date; "the cached calendar was downloaded after the fact and carries no 'known since' date" | Ablation entry: explosive4 without its earnings inputs (needs FINRA caches in the export) | **c**: needs data/cache/explosive/finra and squeeze-shortvol (113 MB) in the encrypted export and a scorer flag; revisit 2026-12-21 (models7 may take it) |
| F7 | Edge ledger, "What actually works after costs", Best plays | Register-wide false-discovery family is stale | multiple testing | high | edge-ledger-results.ts generated 2026-12-08 on 209 entries / 214 cells; register now 305. Not in the family: swing2 families, swing setups, m5 ranker, m4 direction, congress lean, shortage tightness, sig-03, sig-17, bb direction (all failed: they raise m), and every pass since 12-08 | Re-run scripts/edge-ledger.mjs in Actions with the new direction files added to `family()`; show the corrected verdict beside the raw one | **a** (stage c, 2026-12-14, registered first as `2026-12-14-m6-register-wide-fdr`): every register entry that tried an idea and is not in the 214-cell family counts as one more cell at p = 1, so the correction counts every idea without a parser per file (500 cells). Result: 44 of 138 judged tests passed at least in part, against about 7 by chance (the register as a whole beats chance), but only 1 pass survives BH at 5% (cheap-stock-jump arm B); 10 passes do not survive; 33 give no one-sided p. Every passed line in the test ledger now shows its word beside its raw verdict (`withRegisterCorrection`, shown only while the raw verdict matches). Readable p values for the 33 are a new entry each (**c**, revisit 2026-12-28); the edge ledger's own verdicts are not re-run here |
| F8 | Lists showing an after-cost figure on stocks under $10 (squeeze, explosive v2, cheap arms) | One cost for every price band | costs | medium | 0.5% round trip for stocks of $1 and more (squeeze-rebuilt, explosive-v2); the edge ledger uses 1% for $1-$10 but nothing uses more for sub-$5 names, where quoted spreads of 1-4% are common | Price-band table for every new entry: under $5 2.0%, $5-$10 1.0%, $10+ 0.3%, also at 2x (used in F5's entry) | **a** for new entries (register text + scorer); old entries keep their registered cost (never re-scored) |
| F9 | Universe of every stock-list test | Universe picked with today's knowledge | survivorship / look-ahead | high | cheap-universe-data.ts builtAt 2026-12-02, minCap $100 million, listed today; exploder-anatomy says size is NOT used as a condition for this reason, but the cut itself is by today's size | Tiingo store with market value at each date (its fundamentals give it) | **c**: same data block as F1; revisit 2027-01-08 |
| F10 | Combined passed-signals model; squeeze v2; explosive4 | Easy or tiny bars | pass bar | medium | Combined: Brier gain 8.35e-5 a month, t 2.21 (it passed on a gain a reader cannot feel). Explosive4: the volatility-only baseline (AUC 0.816 vs 0.861) was reported, not a bar; the 12-13 audit shows skill inside every volatility tenth (AUC 0.65-0.84), so explosive4 survives | Rule for new entries: a volatility-only (or the obvious) baseline is a BAR, not a report line. Picks-models wording: "passed by a very small margin" | **a** for new entries (F5's entry compares against the same group); wording on picks-models left for models7 to check (open, revisit 2026-12-21) |
| F11 | All 104 forward records; models7-9 decay checks | Live record vs backtest cannot be read from outside the site | live gap | high | No job route serves forward records; Track record draws them in the browser behind the site lock | `/api/jobs?scorecard=1`: the existing call scorecard (`callScorecardCached`) as JSON, read-only, cron-secret only | **a** in models6-a.patch (route; no unit test: the jobs route has no test harness); live check owed by the integrator after deploy |
| F12 | Shown signals with a forward record (rule sweep forward, explosive4-forward, sw2-ensemble v2, squeeze watch, cheap arms) | No automatic "paused: stopped working" state on a registered bar | live gap | medium | Rule sweep: "keeps its flag only if its forward gap is above zero after 24 graded months": two years before a decision; others judge once at 60 sessions | Register one decay bar per shown signal (e.g. forward hit rate below the history's lower 95% bound after N graded) before it ships | **c**: design in models6-plan.md (part 1 item 3); revisit 2026-12-21 |
| F13 | Earnings beat (passed) | Input went stale: forward grading stopped | stale input | medium | models5-plan C7: "grading stopped: Nasdaq refusal" | Keep the history verdict; show "no live record since <date>" until a source the site may read returns | **c**: needs a calendar host that does not refuse; revisit 2026-12-28 |
| F14 | Weather correction (passed) | Input source changes (mesonet to NWS CLI + NCEI, owner yes 12-14) | stale input | medium | weather-brief.md; the passed correction was fitted on the old observations | New forward entry when the weather builder ships; the old pass stays for the old source only | **c**: waits for the weather builder; revisit when weather.patch lands |
| F15 | bb squeeze expansion (passed today) | "Bigger move" is relative to the stock's own calm; a plain long-window volatility forecast may already know it | baseline | medium | bb-squeeze-results.ts held-out: ratio 1.26 / 1.28 / 1.31 at 5 / 10 / 20 days, but unscaled moves 4.07% vs 4.30% (5 days): squeezed stocks are below their own usual volatility and return to it | Card says so now. Next entry: squeeze vs the HAR/long-window forecast that passed (2026-12-13-m5-vol-panel-history) as the bar | Card: **a** in models6-a.patch. Next test: **c**, plan item, revisit 2026-12-21 |
| F16 | bb squeeze direction (failed today) | none: the honest result | n/a | n/a | Held-out 5,080 trades, mean -0.83% vs SPY per 10-day trade (t -2.52); no better than the unfiltered break-ups (difference t -0.33) | Card: "squeeze break-ups with the trend did not beat SPY after costs" | **a** in models6-a.patch |
| F17 | Options lean, calls top fifth, 20 sessions | Passed before costs, fails after 0.5% | costs | low | buying-windows-evidence.ts: "did not pass after a 0.5% cost"; trust "no edge" | none owed: already shown as context | **a** (verified in code 2026-12-14) |
| F18 | Under $10 arm A, high tight flag, squeeze, explosive | A jump-rate pass is not a return edge | baseline | low | cheap arm A: 20.4% jumped 30% vs 12.3%, but 10.7% fell 30% vs 5.9%; HTF: "none beat the average return" | none owed: What to buy files them as "bigger swings, no clear direction" (tier 2) | **a** (verified in code) |
| F19 | Commodity direction (2026-12-07-explosive-direction-logit-history passed for commodity, 10 sessions; its forward record 2026-12-07-explosive-direction-commodity-forward, running); Explosive assets | Contract rolls enter both the history and the live record (from dataaudit4 M14) | look-ahead / data | medium | Live: `explosive-direction-forward.server.ts` isEventRow reads the raw bar change d1 and vol20 from continuous front-month bars, so a roll (ZC=F +3.86% on 12-14 while the contract moved -0.06%) can be written down as an event, and the roll jump inflates vol20 (fewer real events for 20 sessions). History: the entry itself says "roll jumps are in the returns", so both its events and its 10-session labels include roll gaps. dataaudit4 fixed the display only | Old entries untouched: the running record keeps its rule and is judged by its own bar, with the caveat that some events may be roll days. NEW entry `2026-12-14-m6-commodity-direction-roll-clean-forward`: events from the board's own contract change, sd from the 20 returns with roll days left out, grades bridged across rolls by daily contract changes, frozen weights; it also reports how many of the old record's events were roll days. A roll-free HISTORY re-test needs per-contract bars, which the site does not hold | **b** registered 06:10Z before any record; recorder BUILT in models6 stage b (`src/lib/roll-clean-direction.server.ts`, collector steps "roll-clean direction record" / "grade roll-clean direction", first session 2026-12-15, ledger "running"). Build notes, all inside the registered wording: the roll tolerance is the registered 0.2 points (dataaudit4's display uses 0.5); sd is read from this record's own stored sessions, so the first events come about 15 sessions in; a roll day read after 18:00 New York (when a settled session's board change can fall back to its own last trade) cannot be chained and leaves the call ungraded, counted; history re-test **c**: no per-contract history stored; revisit 2027-01-05 with the Marketstack commodity series |
| F20 | Explosive assets currency rows; the explosive direction forward recorder's "2-sd event line" for currencies (from dataaudit4 M2) | A currency's "typical daily move" now divides annualised volatility by sqrt(260) instead of sqrt(252) | definition drift | low | dataaudit3 B4 annualised currency volatility with sqrt(260); the de-annualising step still used sqrt(252), so the daily sd read about 1.6% too large and the "N typical moves" multiple about 1.6% too small. dataaudit4 M2 makes it sqrt(260), which RESTORES the registered definition ("the sample sd of the 20 daily log returns ending at t") | Effect on registered entries: the HISTORY entries (explosive-direction-logit, explosive-assets) computed sd from daily returns directly, so their scored results are unchanged. The commodity forward record reads commodities only (sqrt(252) both ways), so it is unchanged. Currency rows have no passed direction cell and no direction forward entry, so no live record changes; the few borderline currency "events" before the fix (multiple within 1.6% of the 2-sd line) were slightly under-counted on screen. No new entry is needed; any later currency entry states the sqrt(260) pair explicitly | **a**: verified in code that the scored histories use daily sd, and that the forward record covers commodities only (2026-12-14) |

## What is in models6-a.patch (stage a, this hand-off)

- `.github/workflows/models6-backtest.yml`, `scripts/models6-actions.sh`: the Actions job for registered history
  tests on the builders' cache (encrypted export on `builder/models6-data`, checked by SHA-256 before use).
- The two Bollinger squeeze tests scored once (run 49216619720): `src/lib/bb-squeeze-results.ts`, ledger mappings,
  the Swing card's tested lines (F15, F16), `scripts/models6-bb-report.mjs` for the two report-only items.
- Register entry `2026-12-14-m6-next-open-rescore` (registered before its scorer existed), its scorer
  `scripts/backtest-m6-next-open.mjs`, and its result when kept (F5).
- What to buy: the rule-sweep "Leans up" signals read "Leans up, on today's survivors only", with why (F1).
- Squeeze watch: "counted from the close of the day it was flagged" (F5).
- `/api/jobs?scorecard=1` (F11).

## What the plan must carry (models6-plan.md, next)

Inventory, the candidate list and the first registered candidates follow in `research/models6-plan.md`. The rows
marked c above are its blocked list with dates. Nothing in the plan may be shown as working before it passes;
"Best plays" stays empty with the strongest untested candidates labelled "not tested yet".
