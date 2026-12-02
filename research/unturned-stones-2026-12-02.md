# Unstudied areas: the ranked programme (2026-12-02)

Written by a read-only research run: six scouts, a skeptic each, a completeness critic and a judge. No result was computed.

PULSE DESK: THE PREDICTION-UPGRADE PROGRAMME (final judgement, 2026-12-02)

Nothing was computed for this. No signal was ever joined to an outcome. To check details I read the register's entry format (45 entries under "entries") and listed data/cache. One finding from that: VUSTX and VFITX have been used only for the correlation tests (comovement-record and comovement-search). Their weekly swing size has never been scored, so study 4 can use them.

Terms used throughout:
- **log loss / Brier**: scores for a chance forecast. Lower is better.
- **QLIKE**: a score for a forecast of how big a move will be. It punishes under-calling big moves.
- **pinball loss**: a score for a range.
- **SE**: standard error, meaning how far a figure could wander by luck. "2 SE in both halves" means the result has to clear twice its luck margin in each time half separately.
- **EWMA / HAR**: the site's two passed swing models, both built from past moves.

==================================================================
1. THE MAP: every territory, what was looked at before, what was proposed now, and what survived
==================================================================

| Territory | Studied here before | Proposed this run | In the programme | Empty or set aside (why) |
|---|---|---|---|---|
| How a bet's price moves (paths) | One daily momentum test (p1 minus p4, about 11 questions per half), failed and underpowered. The Kalshi calibration atlas (seen). | Calibrated range for a bet's price; jump continue-or-reverse; "excess movement" horizon fix; Polymarket relabel from Gamma; stale-rung catch-up; how futures absorb a finished game; order-flow pressure; label-free hitting-chance test | **#6 bet-price ranges.** The hitting-chance idea is replaced by #5, because on-chain outcomes make a label-free workaround unnecessary. | Excess movement: REFUTED (uses a later price; noise makes "excess" automatic). Gamma relabel: REFUTED (Gamma is the archive's own source; only 49 of 166,342 labelled losers traded at 90 or more, so the labels are not the fault). Stale rung: REFUTED (outcomes already read by the long-shot fills test; the live card uses the quote midpoint). Jumps 0.2, game-futures 0.1, order flow 0.1: weak, and the archive has no quotes, so spread effects look like signal. |
| Who trades (order flow) | Kalshi long-shot fills (maker arm killed after Apr 2025); taker sums used only to set a fill price | Skilled wallets; Kalshi taker imbalance; big-order reversal; maker profits by category; wash-trading screen; two-sided midpoint; holder concentration; live flow and depth log; on-chain Polymarket outcomes | **#5 on-chain Polymarket outcomes** (run first, because it unlocks the rest). **#10 live flow, depth and holders log.** | Maker returns: REFUTED (re-runs the killed arm on seen data). Midpoint as a claim: REFUTED (live site already uses the quote midpoint; it is kept only as a yardstick). Wallets 0.1, imbalance 0.12, wash 0.25, big orders 0.3: all wait for #5's reserved half (below). |
| Bet structure and settlement | Field rescaling (failed); live ladder gap log (no leg prices); same-question test; refuted lead-lag | Ladder read as one distribution; parlays against their legs; ladder-implied daily swing; settlement wait; how long a gap lasts; rules text as a risk flag; hourly crypto ladders against spot | **#7 settlement wait and voids** (with the rules-text arm folded in, report-only) | Ladder fit 0.15 (daily ladders open about 24 h before close; hourly series mixed in). Parlays 0.3 (82% have a single fill; the 26% premium is already published; quotes go only to the requester). Ladder swing 0.2 (likely ties VIX1D). Gap lifetime 0.2 (largely mechanical). Hourly crypto 0.15 (needs Coinbase hourly candles; held). |
| Outside forecasts (weather, macro, sport, crypto) | Weather high correction PASS, but not better than the crowd; refuted list (Fed, CPI, elections against the exchange) | Soccer: Pinnacle against the exchanges; NBM highs and blend; Cleveland CPI nowcast; Deribit strike chances; NBM rain; lows and longer leads; GDPNow; **de-vig method** (critic) | **#1 de-vig method.** **#8 weather forward log** (NBM highs and rain blend, corrected lows against Kalshi lows). | Soccer exchange test 0.35 (Pinnacle columns end Jan 2026; "neither better" is the expected verdict). Kept as a later Polymarket arm inside #5's reserved half. Cleveland CPI 0.5, but it replicates the Fed's own published record; a record line, not a study. Deribit 0.35 (a cousin of options-implied-swing). GDPNow 0.2 (about 22 real-time quarters per half). Lead-time arm barred by the weather kill clause. |
| Stocks and funds, not yet covered | Swing PASS; ranges calibrated for bonds, commodities, currencies and foreign funds; stock and US stock-fund ranges failed; options against model, no clear difference | Earnings-week swing; combining options gauge with model on new gauges; high-low range inputs; chance of a 10% fall; crypto funding rates; CFTC positioning; **FOMC-week swing** (critic) | **#2 earnings-week swing. #4 Fed-meeting-week swing for bond funds.** | 10% fall chance: REFUTED (one-sided monthly chance already failed on exactly those series). CFTC: REFUTED (prices start in 2000; direction family). Gauge combination 0.2 (the earlier results favour the gauge alone). Range inputs 0.35 (needs fresh sector-fund downloads; next in line). Funding 0.12 (forward only). |
| Method and machine | Luck count in the model audit; outside-forward 3-SE tally | Do confidence tiers sort accuracy; adaptive conformal ranges; continuous scorecard; drift alarms; forecast combination; multiple-testing ledger; pooling outside sources; language-model pilot; swing-model chance for index ladders | **#3 live scorecard and tier test. #9 drift alarms. #12 language-model pilot** (owner-funded). The **multiple-testing ledger** is adopted as a house rule, not counted as a study. | Pooling: REFUTED (t about 0.27 by design; combine.ts already tests mixing). Conformal 0.25 (stock arm has zero exam weeks as written). Combination 0.15 (C2 already seen). Index-ladder model chance about 0.15 (timing unclear; held). |
| Critic's additions (count ladders, sport models, chart ranks, mentions, props, posts, Manifold) | None scored. Readers shown as context only. | TSA nowcast; gas pass-through; MoneyPuck NHL; mention base rates; NFL props against lines; Netflix #1 persistence; post-counter scoring; Manifold as resolver | Post-counter and other chances the site issues itself are **folded into #3** (they are the site's own untested chances). | TSA 0.2 is **first in line when a wave-1 slot frees**: partly published counts are the one family where a mechanical edge is plausible. Gas, NHL, mentions, props, Netflix: 0.15 to 0.2 each, thin, one season or rule-mismatch risk. Manifold 0.35, but its traders copy Polymarket. Tennis, quakes, hurricanes, Rotten Tomatoes, app ranks: no free history or too thin; forward only. |
| Owner-only access | Kalshi API refused here; no sportsbook key; no paid data | Sportsbook odds key; language-model budget; collector reading Kalshi trades | **#11 time-stamped sportsbook odds. #12 language-model pilot.** | Paid survivor-free stock history: not needed by anything ranked. |

Stones found empty this run (each one now has a stated reason in the table above):
- excess movement
- relabelling Polymarket from Gamma
- stale-rung catch-up
- maker profits after April 2025
- a midpoint "price" as a claim
- one-sided monthly fall chances
- CFTC direction
- pooling market sources with the price

==================================================================
2. THE RANKED PROGRAMME: twelve studies, best first
==================================================================

Ranking = (revised chance of a pass) x (what it changes on the site, or money within reach after costs) / effort.

**Note on wave 1.** "Runs now" means no forward wait and nothing needed from the owner. Three of the five need a slow, keyless public download first (football-data.co.uk, Nasdaq's earnings calendar plus Yahoo, and federalreserve.gov plus a public Polygon node). That fits the rules: one reader per host, stop on any 429, 403 or challenge.

**Separate exam data.** Each wave-1 study uses exam data that no other wave-1 study touches:
- #1: football-data
- #2: S&P 100 names outside the 28 cached Dow names
- #4: VUSTX and VFITX
- #5: the non-reserved half of the Polymarket snapshot
- #6: Kalshi price paths only (no outcomes), plus the 2026 Polymarket price set

| Rank | Wave | Study | Revised pass odds | What a pass changes | Effort |
|---|---|---|---|---|---|
| 1 | 1 | De-vig method: is Shin's or the power method better than the proportional rule for turning bookmaker odds into chances? About 150k games. | 0.6 | Changes fairTriple, a number shown on every soccer question today | small |
| 2 | 1 | Earnings-week swing for single stocks, from each stock's own past report moves | 0.6 | First tested single-stock figure: "earnings week: moves of about ±X% are typical" | medium |
| 3 | 2 | Live scorecard on bet_marks: accuracy by venue, category and days-to-close. Includes the thin/wide-spread tier test and the chances the site issues itself (post-counter, quakes). | 0.85 (record); 0.4 (tier contrast) | Replaces the hand-written model-card figures; tests the "thin or stale" badge as it is actually defined | small |
| 4 | 1 | Fed-meeting-week swing bump for bond funds | 0.45 | Bond-fund weekly range widens in Fed weeks and narrows in others | small |
| 5 | 1 | Polymarket outcomes from the blockchain, run through the frozen atlas and discover-confirm. Half the condition ids are reserved for later studies. | Descriptive part certain; a tradable cell about 0.1 | Fills Polymarket "came true N in 100" for sports, crypto and culture, which are blank today; unlocks every Polymarket outcome study | medium |
| 6 | 1 | Calibrated 24-hour range for a bet's price (Kalshi decides; 2026 Polymarket repeats) | 0.35 | New line on the bet card: "in a day the price will likely be between a and b" | medium |
| 7 | 2 | Settlement wait and voids: log status changes, split void from "no answer", forecast the wait | 0.4 | Yearly-return figures use the real wait; void and early-close rates shown | small |
| 8 | 2 | Weather forward log: NBM high and rain chances blended with the crowd; corrected lows against Kalshi lows | 0.2 (beats the crowd); 0.7 (lows beat raw) | First outside source shown to add to the exchange; a lows row | medium |
| 9 | 2 | Drift alarms (sequential tests that stay valid however often you look) for the passed results, weather first | 0.55 (works as built) | Each passed result shows holding / under review / withdrawn | medium |
| 10 | 2 | Polymarket flow, depth and holders log, scored on bets that settle after it starts | 0.15 | Flow or holder facts get a tested size, or "tested: adds nothing"; depth shown | small |
| 11 | 3 | Time-stamped sportsbook odds (owner buys an API key) | 0.3 (accuracy); about 0.05 (money) | A same-instant bookmaker-against-exchange record for US sports and props | medium |
| 12 | 3 | Capped language-model forecasting pilot (owner funds it) | 0.05 | An "AI read" line only where it passes pooled with the price | medium |

**House rule, not counted.** From now on, set each new entry's pass bar from a running "online false-discovery" ledger (LORD++ with an error budget of 0.05, recorded in the register's "about" block). The ledger also publishes "luck alone would give about X passes" beside the test ledger. Count significance-type and calibration-type passes separately. The five wave-1 bars below are fixed now, before the ledger exists, and must say so.

==================================================================
3. READY-TO-REGISTER ENTRIES FOR WAVE 1 (not written to the repo)
==================================================================

**#1**
{"id":"2026-12-xx-devig-method","claim":"For three-way soccer odds, Shin's method or the power method turns pre-closing bookmaker odds into chances with lower multi-outcome log loss than the proportional rule (1/odds scaled to sum to 1) that src/lib/outside/soccer-odds.ts fairTriple uses today.","why":"The proportional rule is known to leave a favourite-longshot lean: long shots are shown too likely, favourites too unlikely, and draws are mispriced (Štrumbelj 2014, IJF, 'On determining probability forecasts from betting odds'; Clarke, Kovalchik and Ingram 2017 on the power method; Shin 1993). The site applies the rule to every soccer question and to US moneylines (bookmaker-lines.ts fairChances). Pinnacle's columns end in Jan 2026, so the test uses the odds the live reader actually shows.","data":"football-data.co.uk mmz4281/<season>/<div>.csv, seasons 0506 to 2425. 22 divisions fixed now: E0 E1 E2 E3 EC SC0 SC1 SC2 SC3 D1 D2 I1 I2 SP1 SP2 F1 F2 N1 B1 P1 T1 G1. About 440 small requests, one reader, at most 1 request every 2 s, stop on any 429 or 403. Fields: Date, Time, HomeTeam, AwayTeam, FTR. Deciding odds are the market-average pre-closing triple: BbAvH/BbAvD/BbAvA up to season 1819, AvgH/AvgD/AvgA from 1920 (columns as named in notes.txt; read the header of each file and log the mapping before any result column is read). Reported only: B365 pre-closing, BFE pre-closing (1920 on), and AvgC closing (1920 on). Season 2526 is excluded. CLEAN: no football-data odds have ever been joined to a result in this repo; soccer-odds.ts reads fixtures only. Games missing any deciding odd or the result are dropped and counted by division and season.","test":"Unit: one game. Methods, all fixed now: P0 proportional (the incumbent); P1 power (p_i = (1/o_i)^k, k solved so the three sum to 1); P2 Shin (z solved by the standard fixed-point iteration, at most 1,000 steps, tolerance 1e-12). Score: three-outcome log loss, chances held at 1e-6 or more. Paired difference d = LL(P0) - LL(Pj) per game. Mean d with SE clustered by match date (every game on one calendar date is one cluster), taking the larger of that and a 4-week block bootstrap (1,000 draws). Halves: seasons 0506-1415 and 1516-2425. Leagues E0, SP1, D1 and I1 are scored separately as well.","passRule":"A method passes if d > 0 at t >= 2.24 (Bonferroni over 2 challengers) in BOTH halves, AND d > 0 in at least 3 of E0, SP1, D1 and I1 over the full period. If both pass, the one with larger mean d over the full period is adopted. Otherwise fairTriple stays proportional.","placebo":"(1) SIMULATED NULL, which can fail: replace every result with a draw from the P0 chances (200 seeds) and rerun. P0 is then right by construction, so a challenger reaching t >= 2.24 in both halves in more than 5% of seeds means the pipeline favours challengers mechanically, and the entry is VOID. (2) Shuffle FTR among games on the same date within the same favourite band (favourite P0 chance in 0.33-0.45 / 0.45-0.6 / 0.6-0.75 / 0.75+). No method may pass in more than 5% of 200 shuffles.","power":"Stated before any result is read, from odds alone: simulate outcomes from P1 (the alternative) and from P0, and print the share of 200 simulated worlds in which the pass rule fires when P1 is true. Expected size is about 75k games per half and per-game log-loss SD about 0.25 (the paired SD is much smaller). If that share is under 0.5, the entry is pre-labelled 'likely too few to tell'.","mustAlsoReport":"Mean d per method by division and by season. Calibration by band for home, draw and away under each method (draws reported separately). Average bookmaker margin by season. The same comparison on B365, on BFE (commission-only, so de-vig matters less) and on AvgC closing odds. Pre-closing against closing log loss, which is what the reader's Friday/Tuesday timing costs. A dated, report-only check of the US moneyline rule is not part of this entry.","kill":"If no method passes, fairTriple keeps the proportional rule with a line 'tested on N games: other margin-removal methods were no better'. No other de-vig method may then be registered and judged on football-data seasons 0506-2425."}

**#2**
{"id":"2026-12-xx-earnings-week-swing","claim":"For large US stocks, a forecast of the size of the two-session move around an earnings report that blends the stock's own last eight report moves with a generic earnings bump beats the generic bump alone by QLIKE, out of sample, in both halves.","why":"Report days carry several times a normal day's variance, and the size of the jump is firm-specific and persistent (Patell and Wolfson 1979; Dubinsky, Johannes, Kaeck and Seeger 2019, RFS; Gao, Xing and Zhang 2018, JFQA). The single-stock range test failed and says it 'does not know earnings dates'. Nasdaq's public calendar gives dates from 2008 without a key, and the site's earnings-calendar.ts already uses that host. The yardstick already knows that report weeks are bigger, so a pass says something about THIS stock, not just that reports move prices.","data":"DATES: api.nasdaq.com/api/calendar/earnings?date=YYYY-MM-DD, one request per NYSE trading day 2008-01-02 to 2026-11-30 (about 4,750), at most one every 1.5 s, one reader, stop on any 403 or 429. Rows carry today's ticker and no time of day. UNIVERSE, fixed by rule before any price is read: S&P 100 members as of 2026-12-01, minus the 28 names with data/cache/levels-yahoo-* files, minus any name with fewer than 40 listed events 2008-2026. The list and counts are printed and hashed first. TICKER MAP, fixed now: FB->META, PCLN->BKNG, GOOG->GOOGL, plus any further rename found by the rule. Rule: if a ticker's company name in the Nasdaq rows changes within the sample, events under the earlier name are dropped. Events before the ticker's first Yahoo trading date are dropped. PRICES: fresh Yahoo v8 daily (period1=0, events=div,splits) for each name; quote close; corporate-action sessions removed by the same rule as 2026-12-02-stock-weekly-ranges (dividend >= 3% of previous close; split or spin-off rows). CLEAN: no test here has read these names for any size question. Their 2016-2026 closes sit in daily-volume.json, read only by the volume direction test and the entry-odds work, so they are labelled 'touched by a direction test, never by a size question'. SURVIVOR BIAS: today's large names only. Stated, and expected to inflate move size somewhat.","test":"Window: close of the session before the listed date to close of the session after it (two sessions, which covers before-open and after-close reports). Target: squared log change over the window. E = root-mean-square of the stock's last 8 window moves before the origin, needing at least 4. EWMA: lambda 0.94 daily variance at the origin. P_k = EWMA x 2 x k, where k is reset each 1 January as the median, over ALL stocks' events in earlier years, of (window squared move) / (EWMA x 2) at those events. DECIDING MODEL M = exp(0.5 ln E^2 + 0.5 ln P_k), the geometric mean. Score: QLIKE per event, averaged within each calendar week, then mean(QLIKE(P_k) - QLIKE(M)) across weeks. SE: the larger of Newey-West (lag 4 weeks) and an 8-week circular block bootstrap (1,000 draws). Halves by event date: 2010-01-01 to 2017-12-31 and 2018-01-01 to 2026-11-30. Events before a stock's 5th listed event, and 2008-2009 (used to seed k), are not scored.","passRule":"M beats P_k at t >= 2.24 in BOTH halves (2.24 because M is also reported against plain EWMA x 2). DATE GATE first, run before the exam on the seen Dow names only: in at least 90% of their listed events, volume on the listed day or the next session is at least 2x the 60-session median. If the gate fails, the entry is VOID.","placebo":"Shift every listed date +10 sessions, rebuild E, k and M from the fake dates, and score against the fake windows. M_fake must not beat P_k_fake at t >= 2.24 in both halves; if it does, the entry is VOID.","power":"Before the exam, simulate the universe's event counts with report-window variance 3x a normal two-session window and a per-firm persistence of 0.3 in log jump size. Print the share of 200 worlds in which the pass rule fires. Expected about 2,000 events per half over about 250 earnings-season weeks per half.","mustAlsoReport":"E alone and plain EWMA x 2 against P_k. Results by sector and by size of k. Coverage of an 80-in-100 earnings-week range built from M times pooled earlier-year quantiles of standardised window moves (report only; a range claim needs its own entry). The 28 Dow names as a labelled seen arm. Share of events dropped by the ticker and name rules.","kill":"If M fails, the stock card says 'past report moves did not forecast the next one better than a general earnings bump' and keeps 'no range for single stocks'. No other per-firm earnings-size forecast may then be registered and judged on this universe and period."}

**#4**
{"id":"2026-12-xx-fomc-week-swing","claim":"For US Treasury funds, multiplying the passed HAR weekly swing forecast by a bump for weeks holding a scheduled Fed rate announcement (b fitted only on earlier years) forecasts next week's swing better by QLIKE than HAR alone, in both halves.","why":"Bond-market variance is markedly higher around scheduled macro announcements, and the effect does not persist (Jones, Lamont and Lumsdaine 1998, JFE; Fleming and Remolona 1999, JF; Andersen, Bollerslev, Diebold and Vega 2003, AER; Savor and Wilson 2013, JFQA). The meeting calendar is public in advance, so nothing is looked up after the fact. Only pre-FOMC DRIFT (direction) is on the refuted list; the size of moves in meeting weeks has never been computed here. It aims at the site's calibrated bond-fund weekly range.","data":"PRICES in hand: data/cache/xasset-yahoo-VUSTX.json and xasset-yahoo-VFITX.json, with the bond-fund return rule as registered (ln of close ratio; distribution-date rule as in the comovement entries). CLEAN for this question: these two were used only for correlations (comovement-record, comovement-search), never for swing size. TLT and IEF (seen in swing-size) are a labelled report arm. DATES: scheduled FOMC meetings from federalreserve.gov/monetarypolicy/fomc_historical_year.htm (1994-2020) and the current FOMC calendars page (2021-2026). One reader. The announcement date is the meeting's last day. Unscheduled meetings and conference calls are EXCLUDED from the dummy, because they are not known in advance. The sample starts 1994-02 because the Fed did not announce decisions before February 1994. The date list is written and hashed before any price is read.","test":"Unit: ISO week; target = next ISO week's realised variance (sum of squared daily log returns), the same target as 2026-12-02-swing-size-forecast. Base: HAR exactly as registered there, refitted each 1 January on an expanding window from 1994. FOMC-week dummy D = 1 if a scheduled announcement date falls in the target week. Forecast F = HAR x exp(b D), where b is refitted each 1 January as the mean of ln(RV / HAR) over earlier FOMC weeks minus the same over earlier non-FOMC weeks, needing at least 16 earlier FOMC weeks. First scored year 1997. Score: mean over weeks of [QLIKE(HAR) - QLIKE(F)], averaged across the two funds within each week. SE: the larger of Newey-West (lag 6) and a 26-week circular block bootstrap (1,000 draws). Halves: 1997-01-01 to 2011-12-31 and 2012-01-01 to 2026-11-30.","passRule":"F beats HAR at t >= 2 in BOTH halves, with b > 0 in every refit after 2000.","placebo":"Move the dummy 3 weeks later (the same count of flagged weeks, wrong weeks). It must not pass the rule; if it does, the entry is VOID.","power":"Before reading any price: about 120 FOMC weeks per half and about 1.2 effective series. Simulate HAR-type paths with FOMC-week variance 1.3x normal and print the share of 200 worlds in which the rule fires. If under 0.5, pre-label 'likely too few to tell'.","mustAlsoReport":"Fitted b by year. Coverage of the existing calibrated bond-fund 80-in-100 weekly range in FOMC and non-FOMC weeks, and of a range rebuilt on F (report only; adoption needs a range-calibration re-check). TLT/IEF (seen arm) and SPY (seen) as labelled reports. Weeks with an unscheduled action, counted.","kill":"If F fails, the site keeps one weekly range regardless of the Fed calendar and says 'Fed-meeting weeks were not measurably bigger for these funds once recent swing is known'. No other announcement-week bump may then be registered and judged on VUSTX/VFITX 1997-2026."}

**#5**
{"id":"2026-12-xx-polymarket-onchain-atlas","claim":"Using each Polymarket question's on-chain payout as its outcome, in place of the archive's labels, the frozen archive atlas and discover-confirm designs can score the Polymarket snapshot. Either (a) at least one Polymarket cell found on discover data repeats on confirm data and pays at prices actually filled after fees and the capital charge, or (b) a recorded null across all powered cells. The descriptive atlas rows are published either way.","why":"Both archive tests stopped with 'No Polymarket outcome was read'. The integrity gate failed on winners not reaching 90 (86.9%; NBA 63%, college basketball 54%), while labelled losers traded at 90 or more in only 49 of 166,342 markets. That says the gate measured trading at the end, not label truth. The payout recorded on the Conditional Tokens contract IS the settlement. Re-reading Gamma would not help: it is the archive's own source.","data":"data/cache/atlas/polymarket-snapshot.tsv: 143,717 rows, horizons 1d/7d/30d/G/S, taker prices and fees already computed, sha256 as in snapshot-manifest.json (refuse on mismatch). HOLDOUT, drawn before any outcome is pulled: condition ids whose sha256(condition_id + 'pulse-desk-holdout-2026-12') falls in the lower half are RESERVED for later studies (wallet skill, flow, wash-trade step 3, soccer bookmaker comparison, hitting chances). They are never read by this entry; the list is hashed and stored. EXCLUDED as seen: every condition id in data/cache/accuracy-polymarket.json and the earlier Polymarket samples (polymarket-shrink, cheap-yes, field-coherence, better-than-price), and the 2025 game rows scored in archive-same-question. OUTCOMES: payoutNumerators(conditionId) and payoutDenominator on 0x4D97DCd97eC945f40cF65F87097ACe5EA0476045 via eth_call, or ConditionResolution logs via eth_getLogs in small block ranges, at polygon-bor-rpc.publicnode.com only. One reader, stop on any 429 or 403. RULE: payout exactly [1,0] or [0,1]; split or 50/50 payouts are dropped and counted.","test":"Step 1, labels only with no price read: report the share of closed snapshot markets with a usable chain payout, and the agreement rate with the archive's outcome_prices (Wilson interval), by category. Step 2: run the frozen atlas (descriptive) and the frozen discover-confirm code unchanged, hash-verified, with only the outcome source swapped: the same power gate, median split, Holm correction, wild cluster bootstrap, F7 copula placebo, F8 clusters (category x New York day, crypto by ISO week, politics by month), and taker trade arm at the recorded fee and at 0.05 x P x (1-P), plus the F15 5%-a-year capital charge.","passRule":"(a) As frozen in 2026-12-02-archive-discover-confirm: a cell passes only if found on discover, confirmed on confirm, and its trade arm pays after both fee rules and the capital charge. (b) Otherwise a recorded null. COVERAGE GATE before Step 2: a usable payout for at least 95% of the non-reserved closed snapshot markets, else VOID.","placebo":"The frozen F7 copula placebo, run unchanged. Plus: the archive's winnerAt90 gate re-run with chain labels, reported as a diagnostic. If chain labels and archive labels disagree in more than 1% of markets, every disagreement category is reported before Step 2 is read.","power":"From the existing power-table.tsv, recomputed on the non-reserved half before any outcome join. Cells below the frozen power gate are reported as too few.","mustAlsoReport":"Atlas rows by category x horizon x band, with sports game markets as their own category. Share of markets dropped for split or 50/50 payouts. Agreement with archive labels. Number of condition ids reserved, and the reservation list's hash.","kill":"If (b), the site's Polymarket 'kinds of bets' record says no kind was mispriced after costs on N non-reserved questions. The non-reserved half may not be re-used for any new cell search. Later studies use only the reserved half or post-archive data."}

**#6**
{"id":"2026-12-xx-bet-price-range","claim":"For an open Kalshi bet, a 24-hour range for its traded price built from the bet's own recent hourly swings (EWMA) and pooled earlier quantiles beats both a fixed theoretical yardstick and pooled quantiles by price band and time left, on pinball loss, and its 80-in-100 range holds within 3 points, on data after the fitting period.","why":"Calibrated ranges are the site's clearest success, but they have only been built for funds and stocks. Swings cluster in nearly every traded price (confirmed here for eight asset classes). A bet's price is bounded and its swing must shrink as the close nears (Bürgi, Deng and Whelan 2025 find Kalshi prices sharpen as the close nears), so the fund method cannot be copied unchanged. The test is price-only, so no outcome is read.","data":"Kalshi trades (trade_id, ticker, count, yes_price, taker_side, created_time; 72,134,741 rows per drop-counts.json) and Kalshi markets (event_ticker; scheduled anchor from the frozen anchors.mjs, never close_time). Hourly same-side prices: the volume-weighted average of yes-taker fills, and separately the yes-implied average of no-taker fills; the unit uses their mean when both exist in the hour, else it is skipped. NO OUTCOME IS READ, so the archive is clean for this question. Polymarket repeat (sign only): markets ending 2026-01-26 onward, from gamma-api closed listings and clob prices-history with explicit startTs/endTs at fidelity=60. These are printed prices, labelled as a different price kind. The Polymarket archive is NOT used, which keeps #5 separate.","test":"Snapshot: 16:00 New York each day. A unit is (market, day) with at least 5 same-side fills in the prior 24 h, a current price between 3 and 97 cents, and a scheduled anchor more than 24 h + 1 h away (decided at the snapshot from the schedule, never from what happened). Target: the price at t+24h, defined as the last two-sided hourly price at or before t+24h. If the market traded at 2 or below or 98 or above, or stopped trading, before t+24h, the target is its last traded price (from trades, no label). Such units are never dropped and are flagged 'settled-in-window'. MODEL: EWMA (lambda 0.94) of past hourly logit changes over the market's life (at least 24 hourly points), scaled to 24 h. Quantiles of standardised 24-hour logit moves are pooled from the DISCOVER period (created before 2024-01-01), then mapped to price. Y0, nothing fitted: price-space normal with SD sqrt(p(1-p) x 24h / time-to-anchor), clipped to [0,1]. Y1: discover-period empirical quantiles of 24-hour price change by price band (ten 10-cent bands) x time-left band (<2d, 2-7d, 7-30d, >30d). Score: pinball loss averaged over levels 0.025, 0.1, 0.25, 0.75, 0.9 and 0.975, in price space. EXAM: confirm period 2024-01-01 to 2025-11-25 only, split into halves 2024-01-01 to 2024-12-31 and 2025-01-01 to 2025-11-25. Each event weighted equally (units of one event on one day averaged first). SE: two-way clustered by event_ticker and New York date.","passRule":"The model beats BOTH Y0 and Y1 on pinball at t >= 2 in BOTH exam halves, AND overall 80-in-100 coverage on the exam is within 3 points of 80, AND within 6 points among settled-in-window units.","placebo":"Shuffle the EWMA scale among units of the same day in the same price band x time-left cell (200 seeds). The shuffled model must not beat Y1 at t >= 2 in both halves in more than 10% of seeds; otherwise the entry is VOID.","power":"Before any target price is read: print per exam half the number of units, events and days, from the snapshot eligibility alone, and the minimum detectable pinball difference from the Y1 variance. A 7-day arm is reported only, and only where at least 40 events and 40 weeks per half per category exist.","mustAlsoReport":"Coverage at 50/80/95 by price band, time left, category and settled-in-window flag. The 7-day arm where powered. The 2026 Polymarket printed-price repeat (sign of model minus Y1, labelled as a different price kind). Share of units skipped for one-sided hours.","kill":"If it fails, the bet card shows only the theoretical bound p(1-p) labelled as an upper bound. No other EWMA-type bet-price range may then be registered and judged on Kalshi 2024-2025. Kalshi display stays blocked until a live hourly Kalshi price source exists."}

==================================================================
4. WAVE 2: forward logging to START NOW, and the rule that reads it
==================================================================

General rule for every log below: rows are written only from the commit date forward, and the registered rule is committed before the first row is written.

**#3 Live scorecard and the tier test**
- **Change bet_marks:**
  - add `marked_at` (a timestamp; today it is a date only)
  - add `scheduled_close_at` (copied from the first mark and never updated)
  - add `spread_cents`
  - add `quote_source` (midpoint / last-trade fallback)
- **Change bet_results:** replace `yes = null` with `outcome in {yes, no, void, unknown}`.
- **Change estimates:** each issued weekly range is written as kind 'range', with subject = symbol, slot = ISO week, and detail = 50/80/95 bounds and the model used.
- **The site's own chances:** each chance the site issues (post-counter, usgs-quakes, and so on) goes to outside_observations as kind 'site-chance' at issue time.
- **Record (descriptive):** scored from 2026-12-02. One score per bet per days-left bucket (<1d, 1-3d, 3-7d, 7-14d, 14-45d), at its first mark in that bucket, measured to the scheduled close. Early-resolved bets get their own row. Shown:
  - Brier and log loss
  - the calibration / sharpness / uncertainty split (CORP)
  - SE clustered by event
  - a cell appears only at 30 or more events
- **Tier test (decides):**
  - Unit: one event's first mark at least 24 h before the scheduled close.
  - Groups: THIN = spread over 10 cents or last-trade fallback, against active.
  - Score: surprise S = (y-p)^2 - p(1-p), compared within venue x category x price-band strata.
  - SE: clustered by event and close date.
  - Pass: THIN worse at t >= 2 in both time halves.
  - Decided at 1,500 events with at least 300 THIN, or on 2027-06-30, whichever comes first.
  - Placebo: tier label shuffled within stratum.
- **When readable:** first cells in about 3 weeks; the 14-45-day bucket in about 3 months.

**#7 Settlement wait and voids**
- **New table bet_status_events:** venue, market_id, event_id, observed_at, status, close_time, expiration_time, can_close_early, settled_at, result. A row is appended whenever any of these changes, checked on each collector run. Kalshi comes from the deployed collector; Polymarket from gamma closedTime / umaResolutionStatus.
- **Rule:**
  - Forecast of days from scheduled end to settlement: 50/80/95 quantiles by category from bets settled earlier.
  - Score: pinball loss against the yardstick "pays at stated end".
  - Pass: coverage within 3 points at each level, and pinball better by 2 SE in both halves.
  - Decided at 2,000 settled bets, about 3 months.
  - Report only: rules-text groups, void and early-close rates by category, and the money effect only for waits over 30 days.

**#8 Weather forward log**
- **New table weather_forecast_log:** station, climate_date, kind (high / low / rain), source (nbm_12z, nbm_00z, om_corrected), issued_at, center, spread, bins_json, and the Kalshi mid per rung at issued_at + 90 min.
- **Sources:**
  - NBM text bulletins, read daily by byte-range from noaa-nbm-grib2-pds (no key)
  - for rain, the 00Z P06 windows aligned to 06Z-06Z
- **Register a dated amendment:** this admits the corrected low and the NBM blend to the forward record.
- **Rules (all clustered by date across stations, 3-SE bar because the tally is looked at daily):**
  - (a) Logit blend of crowd and NBM high, w = 0.3, against the crowd alone.
  - (b) Corrected low against the KXLOWT mid.
  - (c) NBM rain against KXRAIN.
  - Each needs at least 100 dates before reading and stops at 300 dates (about 10 months).
- **Discovery arm, report only, can run now:** NBM highs 2023-2024 against HIGH* with B refitted monthly. It informs nothing in the decision.

**#9 Drift alarms**
- **Needs:** the corrected weather chance written to estimates daily as 'ours-corrected', and the weekly ranges logged under #3.
- **Rule:**
  - Per passed class (4 range classes plus the weather stations by season), run a betting-martingale "e-process" on misses at each tail, and on the corrected-minus-raw log-score difference for weather.
  - The bet size (lambda) and the alarm level (20, which keeps the false-alarm chance at 5% or less over all future looks) are set by simulation on synthetic data only.
  - The simulated median time to alarm is stated in advance. For ranges it is measured in years; for weather, in weeks.
- **Withdrawal rule:** on alarm the result shows "under review" at once. It is withdrawn unless a refit on the 2 prior years holds on the next 26 weeks. Weather alarms reset at each season boundary.

**#10 Polymarket flow, depth and holders log**
- **New table bet_flow,** written at the first mark of each day for every Polymarket bet in bet_marks. Fields:
  - venue, market_id, event_id, marked_at, mid, bid, ask
  - taker_buy_usd and taker_sell_usd per side, covers_day
  - largest_order_usd (by transaction)
  - top10_share per side, after removing exchange, adapter and proxy addresses
  - holders_basis
  - depth within 2 and 5 cents per side
- **Rule:**
  - One mark per event: the first at least 24 h before the scheduled close.
  - Three signals: taker imbalance against the quote midpoint, top-10 concentration (two-sided), and big-order share.
  - Score: log loss against the mid. SE clustered by event and close date. Holm over the 3 signals.
  - Pass: t >= 2 in both time halves.
  - Decided at 1,500 settled events per signal, or on 2027-09-30.
  - Placebo: features taken from another bet marked in the same hour.

==================================================================
5. WAVE 3: what only the owner can provide
==================================================================

**#11 Time-stamped sportsbook odds**
- Needs an odds-API key.
- Cost: paid tiers are reported at roughly $30-$120 a month, and historical snapshots cost more. These figures are from memory; confirm on the provider's price page.
- Unlocks: bookmaker against exchange at the same instant for NFL, NBA, MLB and NHL; player props against game lines, forward; and soccer odds after Pinnacle's columns end.

**#12 Language-model forecasting pilot**
- Needs a budget, at about $0.30 per question: roughly $120 for 400 settled events, about half that through the Batch API. These are cached prices, not checked this run.
- Arm (b), pooled with the mid, is the only deciding arm.
- Includes a leak check: re-ask with retrieval cut off 48 hours before the ask time.

**A no-cost owner decision (not a study):** let the deployed collector read Kalshi's public trades and record per-rung bid and ask at fixed times before close. That would unlock:
- the Kalshi half of #10
- a forward ladder-fit exam
- the hourly crypto ladder test
- a Kalshi live display for #6

==================================================================
6. THE HONEST EXPECTATION
==================================================================

**How many will pass.** Summing the revised odds gives about 4.5 expected passes out of twelve, but that counts machinery that works almost by construction (#3's record, #9).

Counting only claims that could fail, expect about 3:
- most likely #1 (de-vig) and #2 (earnings-week swing)
- probably one of #4 (Fed weeks), #6 (bet-price range) or #7 (settlement wait)

Money:
- Expect 0 confirmed money edges after costs. #5's chance of a tradable Polymarket cell is about 0.1. The sportsbook and language-model studies are about 0.05 each on money.
- #8 (an outside source adding to the exchange) is about 0.2. It would be the site's first ever.

**If they pass, the site would:**
- turn bookmaker odds into chances by a tested method
- show an earnings-week move figure on stock pages, which is the first tested single-stock number
- widen bond ranges in Fed weeks
- show a 24-hour price range on Kalshi bet cards once a live hourly source exists
- fill Polymarket's "came true N in 100" record across sports, crypto and culture
- show the real expected wait before a bet pays
- keep a live accuracy scorecard instead of hand-written figures
- show a status light on every passed claim

Every new figure would carry its record.

**What will still be unknowable:**
- whether any kind of bet is reliably mispriced after costs (everything so far says no)
- direction for any stock, fund or bet
- the actual queue position and fill odds of a resting order on Kalshi
- anything about dead companies' stocks
- Kalshi's live order flow from this machine
- any sportsbook comparison without a key

Even the passes are accuracy and measurement gains, not a trading edge.

**Next in line when a wave-1 slot frees:**
- TSA partly published count ladders (0.2, small)
- high-low range inputs on fresh sector funds (0.35, small)
- the Cleveland CPI nowcast record (0.5, small, record only)

**Files consulted:**
- /Users/campbellaabbott/Documents/GitHub/pulse-desk/research/register.json
- /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/atlas/polymarket-snapshot.tsv (header only)
- /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/xasset-yahoo-VUSTX.json and xasset-yahoo-VFITX.json (existence and prior use only)
