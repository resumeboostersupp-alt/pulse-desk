PULSE DESK: BUILD PLAN TO MAKE "OUR PICK" AT LEAST AS ACCURATE AS THE CROWD PICK (judge's ruling, 2026-12-02)

Terms used below:
- Crowd pick: the outcome the exchange's prices favour.
- Brier: a miss score where lower is better.
- De-vig: taking a bookmaker's built-in margin out of its odds.
- Clustered error bar: an error bar that allows for rows moving together, such as seven stations on one weather day or players in one game.
- Decisive event: an event where exactly one of the two picks was right.

I only read the files. Nothing was edited and nothing was joined to an outcome. The register field names below were checked against /Users/campbellaabbott/Documents/GitHub/pulse-desk/research/register.json.

The short version: today the most accurate pick the site can show is the crowd's pick on every page. The plan makes "Our pick" equal the crowd's until a model has earned a say through a test that was registered before it ran. It then spends effort on the few places where a public input really is under-used.

======================================================================
1. WHY THE CROWD PICK WINS OR TIES TODAY
======================================================================

WEATHER (crowd 13 of 21, ours 8; where the picks differed, crowd 5 of 6, ours 0)
- The live pick is not the model that was tested. weather.functions.ts builds its correction from an IEM feed (stationDays in market.functions.ts:682). When that feed fails, the pick falls back to the raw three-model average, which runs 0.1 to 3.0°F cold in winter. That is about one range too low, which fits the 0-of-6 record.
- Even the tested, corrected model lost to the crowd on 1,322 priced station-days (Brier t of -9.2 and -6.1 in the two halves).
- The crowd prices from forecasts tuned to the exact station that we don't read, the NBM (the National Weather Service's blended station forecast) and HRRR, plus live thermometer readings. Its chances are well calibrated: when it says 40%, it happens about 40% of the time.

NFL PROPS (crowd 54 of 105, ours 55; where they differed, 18 against 19)
- This is a coin-flip tie. Our chance uses only the player's own box scores. The crowd also sees volume, the game total and spread, and injury news.
- The two variants already tried (recent form, opponent defence) moved Brier by less than 0.002.
- The 402-contract comparison overstates its own precision:
  - its error bar treats every row as independent;
  - it dropped 373 "unmatched" contracts, mostly players who didn't play, which flatters ours.

ECONOMY
- Our pick mostly is the crowd's already. Where an outside source speaks, it is one the crowd already reads: fed futures match Kalshi within about 1 point, and the Cleveland Fed nowcast is a public input.
- A Fed working paper (Diercks, Katz and Wright, FEDS 2026-010) finds Kalshi as good as or better than the professional consensus on CPI, unemployment and the Fed.
- Two weekly questions are partly arithmetic before they settle, and our readers ignore that:
  - mortgage rates (KXFRM) move with Treasuries during the survey week;
  - gas (KXAAAGASW) follows wholesale prices with a lag.
- econ-pick.ts names a different pick on a 1-point gap, which is noise.

POLITICS
- Our pick is whichever single outside venue matches (PredictIt or Smarkets), or the crowd's. Venues are kept close by traders moving money between them.
- Following one thin venue when it disagrees can only lose.
- Rows are written with ours = null (ledger.server.ts:154), so nothing is ever scored.

NFL GAMES
- "Ours" is the de-vigged DraftKings/ESPN closing moneyline. That is a copy of the same market, so it can only tie, with noise on coin-flip games.
- The Kalshi game rows are written with ours = null (market.functions.ts cardFromMarkets, then collectCrowd), so pick-record.ts never scores this page.

======================================================================
2. UPGRADES WORTH BUILDING, BEST FIRST (ten)
======================================================================

Order = (revised chance our pick matches or beats the crowd) x (how often it changes a pick) / effort.

--------------------------------------------------------------
BUILD NOW (no test needed: these make the pick no worse than public information)
--------------------------------------------------------------

[1] One "earned say" pick rule on every page, starting at the crowd
Matches the crowd 0.97. Beats it 0.03. Small to medium effort.
How often it changes a pick: today it removes every losing disagreement (about 29% of weather events, 35% of prop lines).

- New file src/lib/stack.ts:
  - Yes/no questions: p = sigmoid(logit(crowd) + b·(logit(voice) − logit(crowd))).
  - Range ladders: p_k ∝ crowd_k^(1−b) · voice_k^b, renormalised so the chances add to one.
- A "voice" is a model or an outside source.
- b = 0 until that voice's registered test for that page has passed. After that, fit b weekly (Monday 06:00 UTC):
  - use the first-day row of events settled before the refit;
  - pull b toward 0 with one penalty (ridge, lambda 25), not two;
  - require at least 50 events and 10 clusters.
- Write b and the date it was fitted into each row at write time, so a pick is never re-scored with hindsight.
- Hygiene folded in from the skeptics:
  - econ-pick.ts: name a different pick only when |our chance − crowd chance| ≥ 0.05. Applies to every source.
  - Politics: never differ from the crowd on one venue's word. Lower the Smarkets midChance limit from 1500 to 1000.
  - Weather: stand down to the crowd, with the reason shown, when:
    - (a) the local standard-time day has begun;
    - (b) any input is more than 9 hours old, or a model is missing;
    - (c) there is no fitted offset (all lows, new stations);
    - (d) the crowd's top range is at 0.70 or more and ours is more than one range away.
  - Fix those thresholds in the register now. Scrap (d) if, after 150 events, the picks it overrode were right 40% of the time or more.
- Props: keep every rung of the ladder (props.functions.ts lines 61-88 currently throw away all but one). Drop the long-shot term from pick decisions.

[2] Make every page scorable, and fair
Changes no pick. Matches 0.99. Small effort.
- ledger.server.ts collectCrowd:
  - Weather: compare against the station's local standard-time date (localDate in outside/nws.ts), not the UTC date (line 136). Require hoursLeft ≥ 18 for the day-ahead group.
  - Every row: store ours, the shown pick, b, the date b was fitted, the basis (corrected / raw / crowd / source), the input issue times, the crowd bid and ask, and the quote time.
  - Weather rows also store shift and sample.
  - KXNFLGAME rows: write ours = the de-vigged book chance (Polymarket's too, where it matches).
  - Politics rows: write the outside venue's chance instead of null.
  - Props rows: store the ESPN injury and roster status with the time it was fetched, plus the player's nflverse gsis id. Score only the last snapshot per player-stat-game.
- pick-record.ts and the score panel:
  - three columns: crowd, shown pick, and model (for reference);
  - a separate "deferred to crowd" count;
  - decisive counts each way;
  - "about 620 to 780 decisive differences are needed to tell a 55-45 edge from chance (more when rows move together); so far n";
  - rows written before this change count as shown = crowd and are labelled so, never back-filled;
  - the old 13-vs-8 tally stays visible beside the re-cut one.

[3] Weather: make the live model the tested one, off the forbidden host
Matches 0.25 as a model (the shown pick ties through [1]). Beats 0.04. Small effort.
- First check, before building: open the Weather page and look at each city's shift and sample. If they read null or 0, the fallback has been live and this explains most of the 0 of 6.
- Remove stationMisses() and stationDays() (IEM) from the pick path.
- Centre: the hourly temperature_2m maximum over the station's local standard-time day (standardZone, not timezone=auto), averaged across gfs_seamless, ecmwf_ifs025 and icon_seamless, plus the station-season offset from weather-bias-results.ts.
- Use the day-1 fit (latest refit's day1Offset and day1Sd) for the day-ahead pick. Use finalFit only for 2 or more days out.
- Lows: the crowd's pick, labelled "no fitted model yet".
- When the top two ranges are within 3 points, show "near-tie" with both ranges.
- The model only earns a say through [5] and then the forward record.

[4] Economy hygiene and honest context lines
Matches 0.95. Beats 0.02. Small effort.
- fed-futures.ts: add the checked FOMC calendar for 2026 to early 2027, taken from the Fed's own calendar page, with a unit test. This fixes wrong-meeting matches.
- Payrolls card: "Our pick is the crowd's: no free source states a chance."
- Context only (never moves the pick) until about 36 or more releases are scored:
  - the unrounded unemployment rate (100·LNS13000000/LNS11000000) and its distance to the next .x5 rounding boundary;
  - GDPNow rung chances from its own past misses at the same number of days before release. Build the miss table offline from GDPTrackingModelDataAndForecasts.xlsx at the new /-/media/Project/Atlanta/... path, never once per page view;
  - Cleveland Fed chances as a record line.
- Do not add a gas adjustment to CPI: the Cleveland nowcast already uses daily fuel prices.

--------------------------------------------------------------
TEST FIRST (these claim to beat the crowd; register the entry before any data is read)
--------------------------------------------------------------

[5] Weather: does the corrected model's pick even tie the crowd's on 1,322 priced days?
Cheapest decisive step on this page. Tie 0.2. Beats 0.04. Small effort.
{"id":"2026-12-03-weather-corrected-pick-hit","registered":"2026-12-03","planItem":5,"claim":"On station-days the crowd had priced 30-36 hours before close, the registered corrected weather model's likeliest range is right at least as often as the crowd's top range (a TIE claim); a BEAT is declared only under the stricter rule below.","why":"The owner's measure is pick accuracy. The corrected model lost on Brier (t -9.2 and -6.1 by half) but its top-range hit rate against the crowd's was never computed. This decides whether the corrected model may ever be more than 'model, for reference'. It is a new score of an already-registered shape (2026-12-02-weather-bias-correction), not a new correction shape, so the kill clause on 2025-05-19..2026-09-30 is not breached.","data":"The crowd block in src/lib/weather-bias-results.ts: 1,322 station-days, 5,289 contracts; crowd price = last Becker trade 30-36 h before close; model chances = the registered corrected model exactly as built (no refit). Outcome = cached ACIS CLI high. Declared: these rows were read for a Brier comparison; the hit-rate comparison has never been computed. A station-day is admitted only if its crowd-priced ranges sum to at least 0.80; excluded days are counted.","test":"Unit: admitted station-day. Crowd pick = highest-priced range (exact ties: excluded and counted). Our pick = highest corrected-model range. d = (ours right) - (crowd right), each 1 or 0. Statistic: mean d in each of the two halves already defined in weather-bias-results.ts. SE clustered by calendar date. Decisive days counted.","passRule":"BEAT: mean d > 0 at t >= 2 in BOTH halves. TIE: not BEAT, and the lower end of the 90% interval of mean d is above -0.03 in BOTH halves. LOSES: otherwise. Only BEAT lets the corrected model start earning weight under planItem 1; TIE or LOSES keeps the Weather pick equal to the crowd's.","placebo":"Model chances shuffled among stations within the same date (200 shuffles): BEAT may fire in at most 5%, else VOID. The same station's chances for the previous date in place of the right date must score LOSES.","power":"About 660 days per half; if picks differ on about 30% of days, SD of d is about 0.55 and the clustered SE per half about 0.025-0.03 (design effect about 1.5 assumed): about a 6-point gap is detectable. Smaller gaps read as TIE or LOSES, not as proof of no gap.","mustAlsoReport":"Admitted and excluded counts; share of days the picks differ; decisive counts each way; by station and by month; boundary days (model centre within 0.5 F of a range edge) separately; the Brier gap on the same admitted days.","kill":"If LOSES or TIE: no further day-ahead correction shape is judged against the crowd on any data dated before 2026-12-03; the next weather claim must come from the forward NBM log (planItem 10), and the page says the model ties at best."}

[6] Mortgage rates: condition the weekly chance on this week's Treasury move
Matches 0.6. Beats 0.15. Small effort.
Changes the pick in weeks with a large yield move, perhaps 20% of weeks.
{"id":"2026-12-03-mortgage-treasury-conditional","registered":"2026-12-03","planItem":6,"claim":"A chance for each rung of the weekly Freddie Mac 30-year rate question, built from last week's PMMS rate plus beta times the 10-year Treasury change from last week's Monday-Wednesday window to this week's Monday-Tuesday closes, has a lower Brier score than the crowd's price at Tuesday 16:00 New York.","why":"PMMS quotes are collected Monday to Wednesday and published Thursday, and lender quotes move with Treasuries, so much of the week's change is visible early. src/lib/outside/mortgage-rates.ts uses only the spread of past changes.","data":"Freddie Mac PMMS_history.csv; the Treasury daily par 10-year (route of src/lib/outside/treasury-yields.ts). Beta and the empirical miss table fitted on PMMS weeks 2022-12-01 to 2026-11-26 (after the November 2022 method change), frozen in a JSON file before any crowd price is read. Crowd: the deployed collector writes one KXFRM row per rung at Tuesday 20:00-21:00 UTC (one read in that hour, no other new Kalshi load) from the first Tuesday after registration. Outcome: the published Thursday rate. The market's settle rule is quoted into this entry before the first exam event. The 12-hour floor in mortgage-rates.ts is kept.","test":"Unit: one weekly event. Score: multi-rung Brier averaged per event, ours against the crowd mid at the Tuesday write. Statistic: mean gap (crowd minus ours). Interval: moving-block bootstrap, 4-week blocks, 2,000 resamples.","passRule":"Gap > 0 with the 90% interval excluding zero, at 40 forward events. Decided once at 40 events or on 2027-12-31, whichever comes first; VOID if fewer than 30.","placebo":"Treasury change taken from a random other week of the same calendar year (200 draws): pass in at most 5%. Beta = 0 (today's unconditional table) must not pass.","power":"At 40 events and a per-event gap SD near 0.06, SE is about 0.01: a gap of about 0.02 is detectable.","mustAlsoReport":"Pick record where picks differ; the gap at Wednesday 20:00 UTC (report only); an archive arm, report only: old-series FRM events 2021-07 to 2024-02 not flagged seen, beta fitted on 1990-01 to 2021-06 only, at the archive's 1-day horizon, scored only after its settle rule is confirmed to match KXFRM; share of weeks with a 10-year move over 10 basis points.","kill":"If it fails, the mortgage pick stays the crowd's, no other Treasury- or daily-index-conditioned PMMS model is judged on these events, and Mortgage News Daily is added as context only."}

[7] Props: the sportsbook's price for the same line, as a second view
Best props candidate. Matches 0.8. Beats 0.1. Medium effort.
- Forward only: no free history of sportsbook prop lines exists.
- First make one light request to confirm Bovada lists NFL player prop over/unders. If it does not, withdraw the entry unread.
- One reader per host. Stop on any 429.
{"id":"2026-12-03-props-sportsbook-line","registered":"2026-12-03","planItem":7,"claim":"On NFL player props, the margin-removed sportsbook over/under chance at the exactly matching line beats the Kalshi mid on the near-even rung (lower Brier, and more often right where the two picks differ).","why":"Kalshi prop books are thin; sportsbook prop lines are deep and move first on news. This is the only props input that does not depend on the site's own modelling. src/lib/outside/bookmaker-lines.ts already reads Bovada's public JSON for winners and skips props on purpose.","data":"Forward only. A Kalshi rung 'X or more' is matched only to a sportsbook line of exactly X - 0.5, never interpolated. Margin removed by the method 2026-12-02-devig-method selects, proportional if undecided when the first pair is written. Both prices captured by the deployed collector in the same run at most 10 minutes apart, on its existing schedule. Unit kept = last pair at least 2 hours before kickoff. Outcome = the exchange's settlement (a non-playing player settles as the exchange says).","test":"Unit: player-stat-game. Paired Brier, crowd minus book, SE clustered by game. Where the sides differ: share the book is right, one-sided sign test.","passRule":"All of: Brier gap > 0 at t >= 2; book right more often where picks differ, sign test p < 0.05; same sign in at least 2 of the 3 stats. Decided once at 1,500 units or after 2027 regular-season week 8, whichever comes first; VOID if fewer than 600.","placebo":"(1) Simulated null, outcomes drawn from the Kalshi price, 200 seeds: pass in at most 5%. (2) Book price from a different same-position player in the same week, 200 shuffles: pass in at most 5%.","power":"Per-unit gap SD assumed near 0.05; at 1,500 units the clustered SE is about 0.0015-0.002, enough for a gap near 0.004.","mustAlsoReport":"Matched units per week; share of Kalshi rungs with no exact match; by stat and by hours before kickoff; wide-quote drops by week.","kill":"If it fails, sportsbook prop prices are context only and no other sportsbook-derived props rule is judged on these units."}

[8] Props: fix the yardstick, then one season-end gate for a better model
Matches 0.8 (b = 0 floor). Beats 0.03 to 0.05. Large effort.
The instrument fixes, done first, in scripts/backtest-props.mjs:
- remove .slice(0, 450) (line 144);
- lift the 14-page cap and log the earliest week returned;
- keep "unmatched" (non-playing) contracts and score them as the exchange settled them;
- cluster the error bar by game;
- log wide-quote drops by week and stat;
- freeze the priced candles in data/props-crowd-2026.json.
The model (volume first, with the implied team total and the injury/teammate share-out from nfl-model.ts) then goes in as an input, never as the pick on its own.
{"id":"2026-12-03-props-model-gate","registered":"2026-12-03","planItem":8,"claim":"A stacked props chance, logit(p) = logit(crowd) + b x (logit(model) - logit(crowd)), where model = a volume-first player model with the implied team total and the injury/teammate-out share-out, beats the Kalshi price on the near-even rung.","why":"propChance() uses only the player's own box scores and two variants of that history already failed. The untried inputs are volume, game environment and injury news. With b = 0 the stack is the crowd, so the floor is a tie.","data":"Model built and frozen before any exam candle is read: dispersions and shares fitted on nflverse 2024; checked against outcomes only on 2025 at one synthetic rung (the player's prior-games median, yardstick 0.5). Exam inputs: nflverse stats and snaps up to the prior week; injury = nflverse injuries report_status, Sunday games only (term off for Thursday, Saturday and Monday games); spread and total only as stored on the site's own 'game' ledger rows written before the price time, else the game-environment term is off (counted); no separate wind or temperature term. b fitted on Kalshi weeks 9-12 (already read; LEARN), capped at 0.5, frozen. Exam: Kalshi candles 2026 week 13 through the Super Bowl, T-6h midpoint, quote width at most 0.10, read only after b is frozen; non-playing contracts kept.","test":"Unit: player-stat-game, near-even rung. Paired Brier and log loss, crowd minus stacked, SE clustered by game. Where picks differ: one-sided sign test.","passRule":"All of: Brier gap > 0 at t >= 2; stacked right more often where picks differ, p < 0.05; same sign in at least 2 of 3 stats. Decided at the Super Bowl; if fewer than 2,850 units, extended with model and b frozen through 2027 regular-season week 8; VOID if still fewer than 2,000.","placebo":"(1) Simulated null from crowd prices, 200 seeds. (2) Inputs shuffled among same-position players within team-week, 200 shuffles. (3) All inputs lagged one extra week. Each may pass in at most 5%; (3) must also score worse than the real model or the gain is called stale, not news.","power":"Per-unit Brier-gap SD about 0.094 (props-results.ts); a 0.005 gap at t >= 2 with 80% power needs about 2,850 independent units, about 3,500-4,300 with game clustering.","mustAlsoReport":"Fitted b; units per week; non-playing contracts and their scores; wide-quote drops by week and stat; the star/non-star mean (outcome minus price) as a description only, with no pass rule.","kill":"If it fails, the props pick stays the crowd's through 2027 and no other model of player history, volume or injuries is judged on these exam weeks."}

[9] Gas: the weekly AAA question, 3 days before close
Matches 0.6. Beats 0.12. Medium effort.
- Changes few visible picks, because the card shows the soonest event, which is usually 1 to 3 days out.
- If it passes, the card must show the 3-day event.
- Before using arm 1, count (without reading outcomes) the Becker KXAAAGASW events that have fills 60 to 84 hours before close.
- The skeptic named TSA checkpoint ladders as a stronger mechanical candidate: the agency publishes daily counts during the week. TSA is not in ECON_SERIES (odds.functions.ts:55). Consider registering it in the same shape in place of gas if gas has fewer than 30 events in the archive.
{"id":"2026-12-03-gas-weekly-3day","registered":"2026-12-03","planItem":9,"claim":"For the weekly AAA national gas question (KXAAAGASW), rung chances from today's AAA price plus a drift from the last 7 days' change and lagged wholesale gasoline, with an empirical error table, have a lower Brier score than the crowd 3 days before close.","why":"Retail gas follows wholesale with a 1-2 week lag; src/lib/outside/gas-prices.ts states no chance. At one day out the answer is arithmetic for everyone, so the test is at 3 days.","data":"Fit, frozen before any crowd price is read: drift a, b and the error table by days-ahead, from EIA weekly retail (EMM_EPMR_PTE_NUS_DPG) and EIA daily spot RBOB (PET_PRI_SPT_S1_D.xls), data dated before 2025-01-01; Wayback AAA captures only as a cross-check, each mapped by its parsed 'Price as of' date. Arm 1: Becker KXAAAGASW events with a fill 60-84 hours before close, excluding any series read by 2026-12-02-kalshi-longshot-fills, run only if at least 30 events have priced rungs summing to at least 0.80 (counted before any outcome is read). Arm 2: the deployed collector's KXAAAGASW row written 66-78 hours before close, from registration on. Outcome = the exchange's settled result.","test":"Unit: one weekly event. Multi-rung Brier, ours against the crowd; mean gap (crowd minus ours); moving-block bootstrap, 4-week blocks, 2,000 resamples.","passRule":"Gap > 0 with the 90% interval excluding zero at 40 or more events (arms pooled, arm stated), and the same sign in each arm with at least 15 events. Decided once at 40 events or 2027-12-31; VOID below 30.","placebo":"Drift = 0 (pure persistence) must score worse than the full model; the RBOB series shifted by a random 26-78 weeks (200 shifts) may pass in at most 5%.","power":"About 40 events for a Brier gap near 0.02, assuming a per-event gap SD near 0.06.","mustAlsoReport":"Arm counts; pick record where picks differ; the gap at 1 day before close (report only); shock weeks (refinery, hurricane) flagged.","kill":"If it fails, gas stays context only and no other gas drift model is judged on these events; KXAAAGASM is not added to the page without its own entry."}

--------------------------------------------------------------
FORWARD ONLY (the site's own record has to grow first)
--------------------------------------------------------------

[10] Forward logs that let a model earn a say later
Matches 0.9. Beats 0.06 to 0.15. Medium effort. Claim these through coordination, because weather overlaps research/unturned-stones-2026-12-02.md #8.

- Weather forecast log:
  - What to log at each NBM text cycle (01/07/13/19z) and HRRR run: the NBM station TXN/TNN and XND (noaa-nbm-grib2-pds or nomads blend/prod); a flag on days when the hourly NBH puts the maximum outside 7am to 7pm, because TXN is a daytime maximum and the settlement high is the whole standard-time day; and the release time taken from NCEP's published schedule, not S3 LastModified.
  - Crowd mids at release +0, +30, +90 and +180 minutes, only within the deployed collector's current Kalshi request budget.
  - Same-day nowcast, as group "Weather-sameday" and never in the day-ahead tally: the high so far from the aviationweather.gov METAR T-group and 6-hour maximum, plus HRRR for the hours left. Check times fixed at 10:00, 13:00 and 16:00 local standard time.
  - Register the NBM tie check and the slow-crowd test after about 150 events, roughly 4 to 6 weeks. Register the post-run lag test only if the crowd's top range lags a range-crossing new run more than half the time, which needs about 3 months.
- NFL games: with [2] in place, log the Kalshi mid, the de-vigged book and Polymarket per game. The 3,182 matched 2025 games were already read for 2026-12-02-archive-same-question, so a three-venue average can only be judged forward. At about 270 games a season and rare disagreements, expect years. Extend the de-vig method test to NFL moneylines before trusting the book's favourite on close games.
- Economy record lines, clustered by release date:
  - Cleveland Fed against the crowd: about 24 releases, roughly 2 years;
  - GDP chances: VOID for about 3 years;
  - unrounded unemployment: about 36 releases.
- Politics: outside-venue chance against Kalshi, clustered by resolution date. 30 clusters is likely 1 to 3 years.

--------------------------------------------------------------
DROPPED
--------------------------------------------------------------
- Star-player over lean on props: refuted. The near-even rung is the crowd's median by construction, and the test could not be decided this season.
- Politics pooling across venues: already marked refuted in unturned-stones. Only the hygiene in [1] survives.
- Gas adjustment for CPI: counts the same information twice.
- Separate wind and temperature terms for props: the total already prices them.
- Weather mixture curve: not testable yet; only the near-tie label survives in [3].
- NFL Elo game model: large effort. Beat odds 0.02. Its back-test can only use closing lines, and the QB-starter columns carry hindsight. Revisit only after [10] shows the games crowd is beatable anywhere.
- NBM station back-test and weather post-run back-test: moved into the forward log in [10]. The archive crowd coverage is unverified, and gridded NBM already scored worse (0.129, against 0.116 for our blend and 0.095 for the crowd).

======================================================================
3. THE RULE FOR "OUR PICK" FROM TODAY
======================================================================

1. Default: Our pick = the crowd's pick, on every page. Today no model or outside source has passed a registered test against the crowd on any events page, so today every page shows the crowd's pick.
2. A voice (model or outside source) may move Our pick only on a page where its own registered test has passed (BEAT, not TIE). Even then the pick is the stacked chance from [1], with b fitted as described there, never the raw voice.
3. Even with a say, the pick is named as different from the crowd only when ALL of these hold:
   - Yes/no: the stacked chance is on the other side of 0.5 and |stacked − crowd| ≥ 0.05. Ranges: the stacked top range's chance exceeds the stacked chance of the crowd's top range by at least 0.03.
   - The crowd quote is two-sided.
   - Every input is fresh: weather within 9 hours; economy source within its own update cycle; props injury status fetched within 24 hours.
   - On Politics, at least two outside venues agree.
4. Automatic stand-down to the crowd, with the reason shown: a stale or missing input; no fitted model (weather lows, new stations); a weather day already begun (the same-day nowcast is shown separately and labelled); or the weather rule (d) case.
5. Losing a say: if, over the last 150 events, the stacked pick's decisive record against the crowd falls to t ≤ −1, b returns to 0 automatically, and the page says when and why.
6. Wording:
   - While a voice has no say: "Our pick: same as the crowd. Our model says X (p%). It has not earned a say yet: where it differed, it was right k of n times, the crowd m."
   - On stand-down: "Same as the crowd: <reason>."
   - With a say: "Our pick: X. This differs from the crowd. Earned through test <id>; weight b, set <date>."
   - Never call a deferred tie a win. The panel shows deferred events in their own column.

======================================================================
4. HONEST EXPECTATION
======================================================================

Overall, our pick stops being knowingly worse the day [1] and [2] ship.
- A real "more accurate" claim needs about 620 to 780 decisive disagreements, more when rows move together.
- Pages that can realistically become MORE accurate: only Economy mortgage rates (about 0.15, about 9 to 12 months for 40 weeks) and gas (about 0.1, VOID risk), plus a props outside-price or injury-news edge (about 0.05 to 0.1, decided at the Super Bowl or by 2027 week 8).
- Pages that can only TIE: Weather day-ahead (beat about 0.04 to 0.06), Fed, CPI, payrolls, GDP, unemployment, Politics and NFL Games.

What the score panel can show, by when:
- Immediately after [1] and [2]: "matched the crowd on N of N (deferred)", with the model's own record shown for reference.
- Weather: [5] gives a tie-or-lose answer within days of registering. An NBM-based tie check needs about 150 forward events (4 to 6 weeks). A weather win is unlikely this season.
- Props: earliest verdict at the Super Bowl (about February 2027); likely 2027 week 8.
- Mortgage and gas: about 40 weekly events, late 2027.
- Politics and NFL Games: years. Show "same as the crowd" with no claim.

Key files (all in /Users/campbellaabbott/Documents/GitHub/pulse-desk):
- Weather: src/lib/weather.functions.ts; src/lib/market.functions.ts:682; src/lib/outside/weather-corrected.ts; src/lib/weather-bias-results.ts
- Ledger and scoring: src/lib/ledger.server.ts (lines 92-96, 136, 142-154); src/lib/pick-record.ts; src/lib/combine.ts
- Economy: src/lib/econ-pick.ts; src/lib/odds.functions.ts:55; src/lib/outside/mortgage-rates.ts; src/lib/outside/gas-prices.ts; src/lib/outside/fed-futures.ts
- Props and NFL: src/lib/props.ts; src/lib/props.functions.ts; scripts/backtest-props.mjs:144; src/lib/nfl-model.ts; src/lib/nfl.functions.ts:208; src/lib/outside/bookmaker-lines.ts
- Research: research/register.json; research/unturned-stones-2026-12-02.md
