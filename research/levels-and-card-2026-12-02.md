# Entry and exit levels, stock ranges, and the simple card: designs and build spec (2026-12-02)

No result was computed in the design run.

```


===== LEVELS =====
SOUND
Both designs are sound once the fixes below are folded in, and the corrected entries include them. As first written, neither should be registered. Three of the problems are factual errors about the data:
(1) Yahoo's DD history before 2017-09-01 is Dow Chemical's price line, not DuPont's. I checked this on the cached file: the 2015 and 2017 prices, scaled back by the coded 2019-2026 split ratios, match Dow Chemical. DuPont's 2015 Chemours spin-off and the 2017 merger are not coded as events at all.
(2) The claim that no script has read the 13 later-span stocks is false. scripts/backtest-volume.mjs (run 2026-11-30, data in data/cache/daily-volume.json) read daily close, high, low and volume from 2016-11-30 to 2026-11-27 for 11 of them: AIG C GE IBM INTC MMM MO PFE T RTX VZ. It asked a different question, so this becomes a disclosed label, not an exclusion. Only DD and HPQ after 2016 are truly unread.
(3) Build step 0 would overwrite data/cache/levels-manifest.json. Another agent already wrote that file at 07:13 for its stock-weekly-ranges and stock-fund-range-repair entries.
There are also method fixes. The standard error has to allow for the curve being refitted only once a year (lag and blocks of 52 weeks). The "buy now" side must not swap in a stale or missing open for the real one. And the no-drift placebo for the wait test would have voided a correct pipeline, because a path simulated in discrete steps overshoots the level. It now uses exact continuous-path lows and highs on a log price with no drift.
Verdict per entry, after the fixes:
- levels-fill-odds: sound. Its weak spots are disclosed: the fund classes may turn out to be "underpowered" and the synthetic run decides that in advance; after 2016 three classes rest on a single fund; the stock swing forecast has never been tested on its own.
- levels-wait-or-now: sound.
No result was computed. Every check I ran was on file shape, hashes and code.

FAULTS FIXED
DATA ERROR (survivorship and identity): Yahoo's DD history before 2017-09-01 is Dow Chemical, not E.I. du Pont, the company that was in the Dow in 2004. Mid-2015 DD closes of about 94, multiplied by the coded 2019-2026 split product (about 0.56), give about 52, which is Dow Chemical's price. No event is coded at the 2015-07-01 Chemours spin-off or the 2017-09-01 merger. Fix: DD is missing before 2017-09-01 and scored only from that date as DowDuPont/DuPont, the member's successor.
UNSEEN CLAIM FALSE: backtest-volume.mjs (2026-11-30, cache daily-volume.json, 391 stocks) read close, high, low and volume from 2016-11-30 to 2026-11-27 for AIG, C, GE, IBM, INTC, MMM, MO, PFE, T, RTX and VZ. The question was whether heavy-volume moves carry on over five sessions, not whether an order fills, so this is a touched-by label and not an exclusion. Only DD (2017-09 onward) and HPQ (2016-11 onward) are unread; they are reported as a 'never read by any script' sub-block. The 15 touched Dow names, SPY, TLT, GLD and the FX majors also had full-history closes read by backtest-trend.mjs, and the nine funds' closes were read by deep-break and cut-winners. These are labels too. Confirmed: no script read the nine funds' highs or lows.
FILE COLLISION: data/cache/levels-manifest.json already exists. Another agent wrote it at 07:13 to pin the same files for 2026-12-02-stock-fund-range-repair and 2026-12-02-stock-weekly-ranges. Step 0 would overwrite it. Fix: use data/cache/levels-fill-manifest.json. All three entries are registered before any of their exams runs, and each adds a dated touched-by label for whichever runs first.
GLOB HAZARD: the cache also holds the 23 foreign-index files reserved for the redesigned hint tests (levels-yahoo-idx-*, OBX.OL, PSI20.LS, XU100.IS, GD.AT), plus HWM and the post-2004 Dow joiners. The build must load files only from the explicit list and never glob levels-yahoo-*.
HINDSIGHT IN THE CURVE: the exam start was ambiguous. 'The first 1 January for which the class curve exists' would let the stocks' pre-2004 history (before they joined the Dow) into the curve. Fix: the stock curve pool uses only origins on or after 2004-04-09 (DD: on or after 2017-09-01). The first scored year becomes about 2005, so about 1,140 weeks instead of 1,170.
SE TOO SHORT: the curve is refitted once a year, so its estimation error is shared by all 52 weeks of that year, and calm or wild stretches last for months. Newey-West lag 6 with 26-week blocks understates the standard error. Fix: SE = the largest of Newey-West lag 6, Newey-West lag 52 and a 52-week block bootstrap, in both tests. The power arithmetic is redone to match.
TESTED STATEMENT DID NOT MATCH THE SITE: only Friday origins were scored, but the site states odds every day. Fix: every daily origin is scored, grouped by the week of the origin (each week counts once). Friday-only becomes a reported variant.
CALIBRATION IN ONE TAIL OR ONE REGIME: the calm/middling/wild check covered only the 50 level. Fix: add the 25 and 75 levels per tercile, with a 10-point band and the |t| <= 2.87 check, both sides.
WAIT TEST, BUY-NOW PRICE: the design checked whether open_1 was outside [low, high] AFTER the bad-print fix, which can never be true. It also substituted close_t, which skips the overnight move. Stale opens (open = previous close; KO 17% and IBM 7% of 2000s rows) were used for NOW but not for WAIT. Fix: check before the fix; when open_1 is null, outside the range or equal to close_t, drop the decision from both arms and count it. Never substitute close_t. (Stale opens cannot create a false gap fill for WAIT: a stale open equals the previous close, which already sits above an unfilled buy level.)
WAIT TEST PLACEBO COULD FALSELY VOID: on 78 discrete Gaussian steps a level is crossed with an overshoot of about half a step, roughly 0.1-0.15% for a stock. Filling at the level then makes G negative even with no true effect, which is comparable to an SE of about 0.07%. Removing gaps hides any bug in the gap-fill code. Fix: no drift in LOG price, gaps kept, and each step's extreme drawn exactly from the Brownian-bridge law. Then E[G] = 0 exactly at cost 0. VOID if 10 or more of 200 runs make any direction call in the class's 6 cells.
PLACEBO P3 UNDEFINED: the '57-in-100 alternative' had no construction. Fix: (b) in exam years only, scale shocks by a lambda found on 20 pilot runs so that the 50 buy level fills 57 in 100; (c) a one-sided drift alternative where buys fill 43 and sells 57. Pass in at most 20 of 100 runs, or the class is pre-labelled 'band too loose'. The generator's long-run swing per class is fixed in advance and needs no real data.
BAD PRINTS: setting low = min(low, open, close) on a broken row creates a fake fill. Fix: any row with low <= 0, low < 0.5 x close or high > 2 x close excludes every window containing it (counted). The DD 2019-06-03 row (open 82.43, close 95.52) shows event-day rows can be broken; the any-split rule already removes it.
EVENT WINDOWS CANNOT BE KNOWN LIVE: the chart endpoint lists only past splits and dividends, so the site cannot leave out next week's spin-off. Fix: report an 'all windows' variant with event windows included, and footnote it.
COMPOSITION DRIFT DISCLOSED: SPY, IWM, TLT and GLD end 2016-11-25. After that, us-stock-funds is VNQ alone (a real-estate fund), bond funds are IEF alone, commodities are DBC alone, and single stocks are 13 names. The second halves rest on different markets. Per-series figures are reported, and a per-series display guard is added (pooled 50-level deviation within 10 points on both sides).
SITE OVER-REACH: a pass on 2004 Dow members does not cover meme stocks or small caps. Fix: single-stock odds are shown only for US common stocks in the universe's top 200 by market cap whose swing today lies between the 1st and 99th percentiles of the exam swings. Otherwise 'odds untested for this stock'.
BIAS DIRECTION OVERSTATED: the design said the missing GM bankruptcy 'flatters a pass'. On swing-standardised fill odds the sign is unknown. The entry now says so and says the pass speaks only for large US companies.
MINOR: ^GSPC 1983-2016 and SPY 1997-2016 cover the same market, so the headline notes the overlap. The power gate assumes a single 0/1 fill per week, which is conservative and kept. The P1 stale-swing VOID rule now also applies per class, to stop a class saying 'scaled to this week's swing'.
VERIFIED, NO CHANGE NEEDED: all 28 stock hashes, the 9 fund hashes, the 3 FX hashes and the ^GSPC hash match (the stock hashes also equal the other agent's manifest). Stock files have no duplicate dates, weekend rows or null closes. Dividends are on the split-adjusted basis (C 4.0 after the 1:10 reverse split; AIG 1.3-1.5 after 1:20). Spin-offs are coded as fractional splits (including VZ Idearc 2006-11-20 and Fairpoint 2008-04-01, GE 1:8 in 2021) or as giant dividends (MO). MSFT's 2004-11-15 special dividend (10.3% of the previous close) falls under the 10% rule. RTX is the UTX line. Swing forecasts look back only: HAR is refitted each 1 January on data through the previous 31 December, and EWMA has no parameters. The FX files have few high = low rows after 2000.

BUILD PLAN
The order is fixed. Each step that produces numbers is committed before the next step reads anything new.

0. Coordination. Check that 2026-12-02-stock-weekly-ranges and 2026-12-02-stock-fund-range-repair (another agent, same files) are registered or held. Register both levels entries (replace xx with the date) in research/register.json and commit, before any script runs. Write data/cache/levels-fill-manifest.json with the 41 hashes: 28 stocks, 9 funds, 3 currencies and ^GSPC. Do NOT touch the existing levels-manifest.json. No download is needed.

1. scripts/levels-lib.mjs. Reuse xasset-ranges-lib.mjs for dating, verifyHashes, getForecasts, nwSE, bootSE, mulberry32, quantile7 and writeTs. Add:
- an explicit-list loader (it refuses to glob);
- the bad-print rules in their stated order;
- event windows (any split, or a dividend above 10%);
- per-series pool starts (DD 2017-09-01, other stocks 2004-04-09);
- the FINRA D(j) reduction;
- EWMA for the stocks and ^GSPC;
- the m_buy and m_sell reach values;
- the yearly curve;
- the level, fill and fill-price rules;
- daily origins grouped by ISO week;
- the three-way SE: Newey-West lag 6, Newey-West lag 52, and a 52-week block bootstrap.

2. Unit tests, written now and run only when allowed:
- a dividend reduction on a hand-made ex-date;
- a gap fill at the open;
- an exact touch is not a fill;
- a clipped level;
- the London weekday assertion;
- the curve uses only windows that ended before 1 January;
- a DD origin before 2017-09-01 is rejected;
- a stale open_1 drops the wait decision;
- glob loading is refused.

3. Shape step, scripts/backtest-levels-shape.mjs. Per series, print the first and last scored origin, week counts, the split week, event, bad-print and currency exclusions, and the power gate. Commit the output.

4. Synthetic run, scripts/backtest-levels-power.mjs (Brownian-bridge extremes, fixed class swings, seeds as registered):
- fill-odds P3 (a), (b) and (c);
- wait-test P1, 200 runs per class.
Commit the labels: underpowered, band too loose, void.

5. Real-data placebos: stale swing (P1) and the fixed-distance curve (P2). Commit.

6. Exam:
- backtest-levels-fill.mjs writes src/lib/levels-fill-results.ts;
- backtest-levels-wait.mjs writes src/lib/levels-wait-results.ts.
Each re-verifies the hashes and refuses to run unless steps 3-5 are committed.

7. One site commit, after both exams. entry.ts takes the class swing model and the registered curve where the odds held. entry-results.ts is retired. Add the single-stock guard and the per-series guard.

8. Changelog and register verdicts.

The site's "scored odds" line can be relabelled now as "estimated on recent data; not yet tested on clean data". That change needs no result.

SITE USE
The card holds three lines at most.

If the odds hold for the class:
- "Buy order at $X (about Y% below today): has traded within the next 5 trading days about N times in 100 on past data."
- The 25 and 75 levels go in the details.
- Footnote: "Tested on <the series actually tested, e.g. SPY and IWM 1997-2016, VNQ 2008-2026>, on data never used to build it. Odds, not a forecast of direction. Assumes your broker lowers the order by any dividend on its ex-date. Weeks with a split or spin-off are not covered."
- Single stocks add: "tested on large US companies (2004 Dow members), 2005-2026." Odds are shown only for US common stocks in the universe's top 200 by market cap whose swing today is inside the 1st-99th percentile of the swings tested. Otherwise: "odds untested for this stock".
- A series whose own 50-level miss is over 10 points shows distances only.
- Drop "scaled to this week's expected swing" where P2 also held or the stale-swing placebo passed.

If the odds fail:
- No odds. Show plain distances ("$X, about Y% below, about Z weekly swings") with the line: "We tested odds like these on <class> and they did not hold: levels said to fill 50 in 100 times filled <n> in 100."

If too few to tell, or untested (crypto, futures, other currency pairs): distances only, with "odds untested for this market".

The wait sentence sits beside the levels, never above them:
- Waiting cost: "If you have decided to buy, waiting for a lower price has cost about <x>% on average, because when the order misses the price has usually moved away."
- Waiting saved: "...saved about <x>% on average after costs; in <n> of 100 weeks the order never traded and you paid more."
- Neither: "made no clear difference (within about <y>%)."
- Selling is worded the same way.
- The current 0.3% wording is withdrawn now.

Research page: a small table per class with the verdict, the calm, middling and wild fill rates, and per-series rows, so the simple card can be checked.

Everything on the card can be computed daily from: the class curve, fixed each 1 January; today's EWMA or HAR swing, from closes; and the quoted close.

ODDS
Revised, after the stricter SE and the composition changes. These are my priors, not results.

Fill odds hold, per class:
- Bond funds: about 0.45
- Commodity funds: about 0.4
- Currencies: about 0.35
- Single stocks: about 0.35
- US stock funds: about 0.25 (VNQ alone carries 2016-2026, and stock-fund ranges already failed the calm/middling/wild check)
- Foreign stock funds: about 0.35
- ^GSPC: about 0.35

Chance the synthetic run labels at least one fund class "underpowered" in advance: about 0.5.
Chance at least one class holds: about 0.75.
Chance all classes hold: about 0.03.
Chance the stale-swing placebo voids the design: about 0.08.

Wait or buy now, at the 50 level:
- Stocks, buying: "waiting cost" about 0.5, no clear difference about 0.45. The longer-lag SE needs about 0.16% per half, and drift alone is about 0.1-0.2% a week.
- Stock funds, buying: "waiting cost" about 0.35.
- Bonds, currencies and commodities: no clear difference about 0.8.
- Selling in stock classes: "waiting saved" about 0.3, otherwise no clear difference.

Chance the bridge-based no-drift placebo voids a class: about 0.05 (it was about 0.3 with the original discrete-step, no-gap generator).

NOTES
Nothing was computed. No network request was sent. No repository file was edited. There was no git command, npm test, build or server.

What I ran (shape and integrity checks only, on cached files):
- sha256 of every pinned file. All match the design and the other agent's levels-manifest.json.
- Event lists for DD, C, AIG, RTX, MSFT, MO, HPQ, VZ, GE, MMM, T, HON, PFE, IBM, MRK, DIS and AXP.
- Raw rows around DD 2015-07, 2017-09 and 2019-04/06, RTX 2020-04-03, MSFT 2004-11-15 and VZ 2006-11-20. These showed that DD before 2017-09 is the Dow Chemical line.
- Counts of duplicate dates, weekend rows and null closes for 15 stocks (all zero).
- Per-decade counts of null, high = low and no-range rows for the FX files and ^GSPC.
- The keys and date span of data/cache/daily-volume.json, which shows backtest-volume.mjs read 11 of the 13 later-span stocks from 2016-11-30 to 2026-11-27.
- The symbol lists and ranges in the backtest-entry, compare-vol, compare-regime, backtest, backtest-volume, backtest-screens, backtest-trend, deep-break, cut-winners and pullback-repeat scripts.
- xasset-ranges-lib.mjs forecastDaily: HAR uses only earlier data and EWMA has no parameters.

Files:
- Corrected entries: /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/levels-entries-skeptic.json (minified copy: levels-entries-skeptic.min.json in the same folder).
- Shape helper: /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/skeptic-shape.mjs

For the orchestrator:
1. An untracked swing-within-v2 work set is in the repo: scripts/backtest-swing-within-v2.mjs, scripts/xasset-hints-v2-lib.mjs and src/lib/swing-within-v2-results.ts. Another agent is active.
2. levels-manifest.json belongs to the other agent's range entries. Its design overlaps this one on all 28 stocks and must be registered in the same commit window.
3. The house standard of Newey-West lag 6 with 26-week blocks, used in range-calibration, has the same weakness for any curve refitted once a year. Consider a dated amendment there too.

DATA
I made no downloads and sent no requests to any host. All files were already in data/cache/.

Single stocks:
- 28 levels-yahoo-<SYM>.json files were fetched at 07:06-07:08 on 2026-12-02 by another agent in this run (Yahoo chart, period1=0, interval=1d, events=div,splits). I reused them and pinned them by sha256. The hashes are listed in the entry.
- The list is the 30 Dow Jones Industrial Average members in force from 2004-04-08 (S&P Dow Jones Indices change announced 2004-04-01: AIG, Pfizer and Verizon replaced AT&T Corp., Kodak and International Paper).
- Two names are missing. General Motors went bankrupt in 2009 and Yahoo's GM is the new company from 2010. Old Alcoa: HWM starts 2016-11-01. The bias this leaves: blue chips only, and the one bankruptcy, which would have made buy orders fill more often than stated, is absent. That flatters a pass.
- I did not try the old GM ticker, to avoid extra requests while the other agent was fetching.

Funds and currencies: the files are already pinned in xasset-ranges-manifest.json, and I confirmed the hashes match. ^GSPC is history-us-yahoo-GSPC.json (sha256 744ed298...).

Shape only (counts and dates; nothing about fills, ranges or returns was computed):
- Every Yahoo file has open, high, low, close, volume, adjclose and dividend and split events.
- Open, high, low and close are adjusted for splits but not for dividends. Adjclose is adjusted for both. Dividend amounts are on the split-adjusted basis.
- Yahoo records spin-offs in two ways:
  - as fractional "splits", which scale all earlier prices: AXP 2005-10-03 10000:8753; HPQ 2015-11-02; VZ 2010-07-02; DIS 2007-06-13; RTX 2020-04-03; T 2022-04-11; GE 2019, 2023 and 2024; MMM 2024; IBM 2021; MRK 2021; PFE 2020; DD 2019 and 2025-26; HON 2016-2026;
  - as huge "dividends": MO 21.909 on 2007-04-02 (Kraft) and 51.06 on 2008-03-31 (Philip Morris International).
  - Any five-day window containing a split event, or a dividend above 10% of the close, is excluded.
- Single stocks have complete open/high/low/close since 2004. High equal to low happens only before 1990.
- Stale opens (open equal to the previous close) are common before about 2005: KO has 434 of 2,515 rows in the 2000s. They are rare after 2010.
- The nine funds are complete, with no high = low rows (EEM has 1). SPY has 26 stale opens in the 2000s.
- ^GSPC: 14,351 rows from 1970. Its opens are stale on 1,604 of 2,515 rows in the 2000s and 157 in the 2010s, so its opens cannot be used. It is used for fill odds only, not the wait test.
- Currencies:
  - EURUSD: 6,002 rows from 2003-12-01, 34 null rows, open = close on 349 rows in the 2010s and 980 in the 2020s.
  - JPY: from 1996-10-30.
  - GBPUSD: from 2003-12-01.
  - Opens are unreliable, so currency fills use high and low only, and "buy now" uses the close.

ALREADY SEEN
These are the data already read for the price-levels question (how often a resting order trades within five trading days). None of it can be the exam.

1. The unregistered "scored odds" work (scripts/backtest-entry.mjs and scripts/compare-vol.mjs, run on 2026-11-29 with range=10y) read the daily lows and highs of 99 symbols from about 2016-11-29 to 2026-11-27:
- 60 US stocks and funds: SPY QQQ IWM DIA GLD TLT XLF XLE XLK XLV SMH HYG AAPL MSFT NVDA AMZN META GOOGL AVGO TSLA AMD JPM LLY JNJ XOM UNH COST WMT ABBV PEP MA ORCL CAT HD GS BAC NFLX CRM DIS BA NKE MU KO MCD HON UNP LOW AMAT QCOM INTU BKNG NEE PG MRK CVX WFC AXP SBUX LIN CSCO.
- 18 coins, 7 currency pairs (EURUSD JPY GBPUSD AUDUSD USDCHF USDCAD NZDUSD) and 14 futures.
- Its older 60% of cases (about 2017-03 to 2022-12) were used to choose the volatility measure and fit the shape. Its newer 40% (2023-01 to 2026-11) were scored on the same data.
- So the clean end for all of these is 2016-11-25, not 2022-12-31. The touched-by label in swing-size-results ("5-day levels read for 2023-2026") understates what was seen.

2. The site has shown live levels for many other names since about 2026-11. Every untouched series therefore stops at 2026-10-30.

3. Close-to-close weekly and monthly swings and ranges (a related but different quantity) were scored by 2026-12-02-swing-size-forecast and 2026-12-02-range-calibration on SPY IWM VNQ EFA EEM TLT IEF GLD DBC, BTC ETH, EURUSD JPY GBPUSD and French. This is disclosed as a label, not an exclusion. Lows and highs were never scored on those funds.

What is clean for this question:
- Single stocks, ending 2016-11-25: AXP BA CAT DIS HD HON JNJ JPM KO MCD MRK MSFT PG WMT XOM.
- Single stocks, ending 2026-10-30: AIG C DD GE HPQ IBM INTC MMM MO PFE T RTX VZ. No script or test in the repo has read these 13 histories.
- Funds: SPY IWM TLT GLD up to 2016-11-25. VNQ EFA EEM IEF DBC up to 2026-10-30.
- Currencies (EURUSD=X JPY=X GBPUSD=X): up to 2016-11-25.
- ^GSPC: 1983-01-03 to 2016-11-25. ES=F and SPY covered the same market after that.

Not testable cleanly:
- Crypto: the coins were read from 2016-11, and BTC's earlier Yahoo history is only about 2 years.
- Futures: read from 2016-11, and continuous-contract roll jumps would look like fills.

The rule is strict: rows after a series' end date are not read at all, not even to fit the curve.

===== STOCK-RANGES =====
SOUND
Neither entry is sound as written. Both can be registered once the fixes below are made. No result was computed in this review. I verified the sha256 pins (55 of 55 match), looked at file shapes, and listed corporate-action events. Six faults are serious.
(a) A wrong removal date leaves a fake 25% drop inside the stock exam. Altria's (MO) Kraft spin-off shows in the file on 2007-04-02: the close goes 87.81 to 68.22, and Yahoo logs it as a $21.91 "dividend". The design removes 2007-03-30 instead. MO was a Dow member in 2007, so that drop would be scored. Microsoft's $3.08 special dividend (10% of the price, 2004-11-15) is also inside the window and is not handled. DuPont (DD) shows no Chemours drop on either 2015-07-01 or 07-02.
(b) The placebo cannot do its job. Its stale-forecast, stale-label version is almost sure to fail check (iv), so it can never void anything. The real worry is the opposite: because the repair sets its quantiles separately for each calm/middling/wild label, it can pass the calm/middling/wild check through the quantiles alone, even with a stale forecast. Nothing in the decision guards against that.
(c) The power simulation draws from GARCH. EWMA-T does not fit GARCH data exactly. So "share passing" measures how wrong the model is for that kind of data, not how strict the test is. The "not shown calibrated" label would then rest on the wrong number.
(d) Arm I is described as "fresh as weekly-range evidence", which overstates it. Below-line-swing PASSED a how-far question on these same 49 industries. volshare scaled by monthly swing on French's 30 industries, which hold the same firms (it is not disclosed). Flip-recal and flip-recal-v2 stage 1 fitted or recorded width corrections on the 49.
(e) Arm F is described as all price-only in local currency. It is not. OBX.OL is the "OBX Total Return Index" in NOK, and JN0U.JO is "Top 40 USD Net TRI". EFA and EEM are in USD; the other six indexes carry no currency moves.
(f) The site wording is wrong in three places. It says the lower edge has "roughly a 1-in-10 chance of being reached by the week's close". The test measures the week's last close ending beyond the edge, not the price touching it during the week. It shows stock ranges on any US stock with 1,000 sessions, but the test covers only large companies. It does not say which quantile table the live fund cards use.
Checked and fine:
- The point-in-time Dow table matches the changes I know of (2004-04-08, 2008-02-19, 2008-09-22, 2009-06-08, 2012-09-24, 2013-09-23, 2015-03-19). It still needs checking against a published source.
- Scoring starts only after membership. The quantiles use only moves that ended before 1 January of the scoring year, and regimes() uses only earlier values. There is no look-ahead in the label or the EWMA.
- ISO target weeks do not overlap.
- Clustering by calendar week, with the larger of Newey-West at lag 6 and a block bootstrap of 26 weeks (LAG[0]=6, BLOCK[0]=26 in the lib), is honest for markets moving together and for misses bunching in time.
- The stock exam window was not read by the entry work, compare-vol, screens or volume, which all fetched range=10y from about 2016-11-29 onward. backtest-factors read monthly prices only, for direction.
- The eight Arm F indexes appear in no script, and none of them is among the 23 reserved indexes.
- The Athens closure appears as null rows from 2015-06-29 to 2015-07-31, so the 15-day gap rule fires as the design says.
- OMXC25's New York stamps fall at 13-14 UTC, which is the same calendar date in Copenhagen.
- Quote closes are split-adjusted and not dividend-adjusted, as the design says.
After the fixes, both entries are fit to register. A pass would give the owner one simple statement the site can work out each week. Nothing in either entry addresses the "wait or buy now" question or the odds of a resting order filling during the week.

FAULTS FIXED
LOOK-AHEAD / FAKE MOVE (stock entry, serious). The removal date for MO's Kraft spin-off is wrong. In levels-yahoo-MO.json the close goes 87.81 (2007-03-30) to 68.22 (2007-04-02), and Yahoo logs a 21.909 'dividend' on 2007-04-02. The design removes the session 'on or after 2007-03-30', which is the 03-30 return. The -25% drop stays in, during a week when MO was a Dow member. The same date error affects MO 2008-03-31 (Philip Morris International) and MDLZ 2012-10-02 (Kraft Foods Group); both fall after those stocks left the Dow, but the list is wrong. FIX: remove sessions by a mechanical rule, not dates from memory: (1) every session where the file lists a dividend of at least 3% of the previous quote close; inside the 2004-2016 window that is MSFT 2004-11-15 (10.3%), MO 2007-04-02, MO 2008-03-31, AIG 2011-01-20 and MDLZ 2012-10-02; (2) every fractional 'split' session; (3) for each spin-off Yahoo did not record, the listed date AND the next session.
UNHANDLED SPECIAL DIVIDEND. On MSFT's ex-date, 2004-11-15, the price closed 29.97 then 27.39. The site could not have forecast that drop from the price data. The fix above removes it, and the stock card must say a large special payout makes the price fall by that amount.
DD CHEMOURS UNLOCATED. The DD file shows no drop on 2015-07-01 or 07-02 (closes 91.42, 91.81, 91.79), and no dividend-adjustment jump over 3% anywhere in 2004-2016. The spin-off's price effect is not where the design put it. FIX: do not score DD target weeks that contain any session from 2015-06-22 to 2015-07-10. Remove the returns for those sessions from the forecast, the label and the standardised moves.
MECHANICAL PASS OF CHECK (iv). The repair sets its quantiles separately for calm, middling and wild origins, and check (iv) scores coverage by that same label. Any forecast, even a stale one, can pass (iv) through the per-label quantiles. The stale-everything placebo also stales the label, so it is almost sure to fail (iv). It therefore cannot void anything, and it says nothing about this risk. FIX: (1) the deciding placebo becomes STALE FORECAST, FRESH LABEL, and it must fail the full rule; (2) add a deciding check (vi) that does not use the label: 80% coverage in the weeks right after an 80% miss on the same series; (3) the stale-everything run is reported only.
ONE-TAIL AND CALM-ONLY GAPS. Check (iv) scores only the 80% level by tercile. A range could fail the wild-week 95% tails, where crashes happen, and still pass. FIX: add to (iv) the wild tercile's 95% lower-tail and upper-tail miss rates, each with |t| <= 2.87.
POWER DGP MISSPECIFIED. The synthetic histories are GARCH(1,1) paths, which pull back toward a long-run level. EWMA-T is not exactly right for such data, so share (a) mixes how strict the test is with how wrong the model is, and the 'not shown calibrated' pre-label rests on the wrong number. FIX: the deciding power run uses a process where EWMA-T is exactly right: v follows the 0.94/0.06 recursion, kept between 1/4 and 4 times the long-run variance, with independent t(5) shocks and a common market factor. GARCH is reported as a second, 'model wrong' check.
ARM I SEEN STATUS UNDERSTATED. The 49 industries are not fresh for how-far questions. 2026-12-01-below-line-swing PASSED on them (t 6.55 and 11.58), and that question was the size of next month's swing. Not disclosed: volshare (2026-12-01-volshare-episodes) used French's 30-industry daily returns to scale by monthly swing; those portfolios hold the same firms. flip-recal and flip-recal-v2 stage 1 fit or record width corrections on these 49. Relabel the arm: 'never used for weekly ranges; seen for monthly swing questions, including one pass; same US market as a seen failure'.
ARM F MISDESCRIBED. The design calls the indexes price-only in local currency. OBX.OL is the 'OBX Total Return Index' (NOK). JN0U.JO is the 'Top 40 USD Net TRI Index' (USD, net payouts). The other six are price indexes in local currency. The arm decides for EFA and EEM, which are priced in USD; six of the eight indexes carry no currency moves, so the transfer is untested on that point. Disclose this. The guard on the seen 2023-2026 fund block stays the only check on the funds themselves.
FUND RANGES: TESTED ON VALUE WITH PAYOUTS, SHOWN AS A PRICE. Arm I uses industry total returns, but the site shows '$A to $B' as a fund price. FIX: show the range for the price, and in a week where Yahoo's dividend events already list an ex-dividend date inside the week, lower both edges by that amount. Otherwise the card says 'a payout during the week lowers the price by its amount'.
LIVE QUANTILE SOURCE UNSPECIFIED. The design never says which quantile table the site uses. FIX: US fund cards use Arm I's pooled 49-industry table through the last 31 December. Foreign fund cards use Arm F's 8-index table. Stock cards use the table pooled over the 30 forward-list members. A registered script refreshes each table every January, and the results file stores it. Ranges are set only at the week's first origin (the last close of the previous week) and are not rebuilt midweek. That is the only origin the test scores.
STOCK SCOPE OVERREACH. The site plan shows stock ranges on any US-listed stock with 1,000 sessions. The exam is large Dow companies only, and small or volatile stocks have fatter tails. FIX: show stock ranges only for the 30 forward-list names. Any other holding shows 'no weekly range: tested only on large US companies'.
WRONG ENTRY/EXIT WORDING. The site plan says the lower edge has 'roughly a 1-in-10 chance of being reached by the week's close'. The test scores whether the week's LAST CLOSE ends beyond the edge. A resting order fills if the price TOUCHES the level at any time during the week, which happens more often and is untested here. FIX: 'About 1 week in 10, the price ended the week below this edge. It dips below during the week more often; that was not tested.' This design does not answer 'wait or buy now' (point 6 of the brief). The fill odds and wait-cost work stays unregistered, and nothing in these entries may be cited for buy or sell timing.
ARM I SIZE. About 4,800 weeks across 49 correlated series gives an SE near 0.4-0.6 points, so the |t| <= 2.87 limits fail a bias of about 1.5 points. That is a test of exact calibration. The rules stay unchanged; loosening them after seeing the failure would favour the repair. FIX: the corrected power run decides the 'not shown calibrated' pre-label, and the expected strictness is stated before anything runs.
SURVIVORSHIP REMAINDER. GM (bankrupt 2009-06, a member until 2009-06-08) and Alcoa before 2016 are missing. Stocks that later lost value badly while in the Dow (AIG, C) are present. Coverage in 2008-2009 is slightly flattering. That is disclosed, cannot be fixed with free data, and is acceptable.
DOW TABLE FROM MEMORY. The dates match the changes I know (2004-04-08 AIG/PFE/VZ in; 2008-02-19 BAC/CVX in, MO/HON out; 2008-09-22 KFT for AIG; 2009-06-08 CSCO/TRV for C/GM; 2012-09-24 UNH for KFT; 2013-09-23 GS/NKE/V for AA/BAC/HPQ; 2015-03-19 AAPL for T). They must still be checked against a published list before any hit is read. The forward list has to be checked against current Dow membership, since 2025-2026 changes were not checked.

BUILD PLAN
Same order as the design. Corrections:

0. Register:
- Put both corrected entries in research/register.json and commit before any scoring script exists.
- Commit data/cache/levels-manifest.json. All 55 pins were re-verified on 2026-12-02.
- Make three checks first, each written up as a dated amendment before any hit is read:
  - the Dow table against a published change list;
  - the ex-distribution dates of the unrecorded spin-offs (AXP 2005, VZ 2006/2008/2010, DIS 2007, HON 2016);
  - the forward 30 against current Dow membership.

1. scripts/levels-ranges-lib.mjs, as designed, plus:
- Removed sessions are built mechanically: every dividend at least 3% of the previous close, every fractional split, each unrecorded spin-off with its next session removed too, and the DD 2015-06-22..07-10 exclusion.
- The post-miss check.
- The wild 95% tail statistics.
- A P-LABEL builder.
- The EWMA-consistent synthetic process (clipped 0.94/0.06 recursion, t(5) shocks, a common market factor), with GARCH kept as the reported second process.

2. scripts/backtest-range-repair.mjs, in order:
- (a) Verify hashes.
- (b) Print data checks, the half boundaries and the removal list.
- (c) Power run under both processes. Write data/cache/levels-power-repair.json and commit it.
- (d) P-LABEL placebo, deciding; stale-everything, reported.
- (e) Arms I and F, the comparators, and the reported-only arms.
- (f) Write src/lib/range-repair-results.ts, including each arm's live quantile table.

3. scripts/backtest-stock-ranges.mjs, in the same order:
- P-LABEL and P2 as deciding placebos, the post-miss check, and check (v).
- Write the power file and src/lib/stock-range-results.ts, with the live table pooled over the forward 30 and an empty forward ledger.

4. Site, only after a pass:
- Add an 'ewma-t' model to src/lib/ranges.ts, ported line for line, with tests against the cached files.
- Cards set the range only at the last close of the previous week.
- Fund prices are lowered by a dividend whose ex-date already appears in Yahoo's dividend events for that week.
- Stock ranges appear only for the 30 forward names.
- Cards use the corrected close-not-touch wording. Changelog after a verified deploy.

5. Machine-load limits apply. Scoring happens in a separate, approved run.

This run edited no file, ran no git/npm/test/build/server command, and made no network request.

SITE USE
Each card's wording comes from its results file.

US funds (SPY, IWM, VNQ), if Arm I passes:
"Range for the week ending Fri <date>: $A to $B (set at last week's close). In tests, the week ended inside ranges built this way N times in 100, on 49 US industry groups, <years>. Wider in wild weeks, narrower in calm ones. It does not say which way the price goes."
- If a payout goes ex inside the week: "Lowered by this week's $d payout."

EFA, EEM: the same card, but the evidence line says "on 8 foreign stock markets, mostly in local currency", plus "width not shown to beat a constant range".

Single stocks: only the 30 forward names (current Dow members), and only after a pass.
"Range for the week ending Fri <date>: $A to $B. Ranges like this held N in 100 for large US companies, 2004-2016. It does not know whether <company> reports results this week; report weeks usually move more. Price only: payouts not added."
- The 50-in-100 band can sit inside it as the "likely zone".
- Any other holding: "No weekly range: tested only on large US companies."

What the range means for buying and selling. The card must say this plainly:
"About 1 week in 10, the price ENDED the week below the lower edge, and about 1 in 10 above the upper edge. During the week it dips past an edge more often; that was not tested. So the edges are not buy or sell signals and not fill odds."
- Fill odds and "wait or buy now" stay with the unregistered 5-day levels, which this run does not touch.

On a fail or VOID, the card states the tested number instead. Nothing appears on the site until a registered result passes.

ODDS
These are my estimates after the fixes, before anything is computed. The added checks (post-miss, wild-week 95% tails, the P-LABEL placebo) lower the chances of a pass a little, but a pass now means more.

- Arm I passes: about 0.25. Its large sample makes the |t| limits a test of exact calibration, so a 1.5-point bias in one tail or tercile fails it.
- Arm F passes: about 0.35. Small markets have crisis jumps; Athens is the likely weak spot.
- Both arms pass: about 0.12.
- Single stocks pass: about 0.2. Earnings jumps and the 2008 banks threaten the per-stock check (v) and the wild-week 95% lower tail.
- P-LABEL passes and voids an arm: about 0.1. That is the case where the label does the work, which is exactly the risk this placebo is there to catch.
- P2 voids the per-stock wording: about 0.1.
- The deciding power run's share (a) is below 0.5 for Arm I: about 0.4. If so, a fail there reads "not shown calibrated".

NOTES
What I checked, without computing any result:
- All 55 sha256 pins in /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/levels-manifest.json match their files.
- Corporate-action shape for 2004-2016:
  - Dividends of 2% or more of the previous close.
  - Jumps of more than 3% in the gap between adjusted and quote closes. Only MSFT 2004-11-15, MO 2007-04-02, MO 2008-03-31, MDLZ 2012-10-02 and AIG 2011-01-20 show one.
  - Closes on four corporate-action days: MO 2007-03-28 to 04-03, DD 2015-06-29 to 07-03, MSFT 2004-11-11 to 11-16.
- Athens null rows 2015-06-29 to 2015-07-31.
- OMXC25 timestamps.
- Index names and currencies from the file metadata.
- The scripts each earlier test fetched from:
  - range=10y in backtest-entry, compare-vol, screens and volume.
  - Monthly range=max in backtest-factors.
  - ^GSPC and fund symbols in backtest-pullback-repeat.
  - French 30-industry daily data in volshare.

Points for the owner:
- These entries answer only "how far might it move this week". They do not answer the owner's "good entry and exit points" in the trading sense.
- The site's only entry/exit content, the 5-day price levels, still rests on an unregistered test chosen and scored on the same 2023-2026 data. A separate registered design is still needed for fill odds and for what waiting for a better price costs, with the never-filled case included. The data for it would have to start after 2026-11-29, or come from untouched names and years.
- The design's scratchpad copy at /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/entries.json still holds the UNCORRECTED entries. Register the corrected text above instead.
- The forward stock list may need updating if the Dow changed in 2025 or 2026. Pin it by name either way.

DATA
Downloads, from query1.finance.yahoo.com only:
- Settings: v8 chart, period1=0, period2=2026-12-02, interval=1d, events=div,splits, the required User-Agent, requests 600 ms apart.
- 64 symbols requested, plus 2 earnings-probe requests for IBM.
- No 429, 403 or bot challenge.
- 3 symbols returned 404: ^OSEAX, ^IPSA, ^SPBLPGPT.
- 7 symbols returned no rows: PSEI.PS, ^MERV, ^SET.BK, ^CASE30, ^TASI.SR, WIG20.WA, ^BUX.BD. I moved these files out of the cache to /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/norows.
- No other host was contacted.

54 files are cached as /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/levels-yahoo-<T>.json. The sha256 pins, plus the existing 49-industries zip (b9d36d57…e7520), are in the new file /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/levels-manifest.json.

The 44 stock files:
- Tickers: MMM AXP T BAC BA CAT CVX CSCO KO DD XOM GE HPQ HD INTC IBM JNJ JPM MDLZ MCD MRK MSFT PFE PG TRV RTX VZ WMT DIS HWM MO AIG C HON AMGN AMZN AAPL GS NKE NVDA CRM SHW UNH V.
- All are type EQUITY, timezone America/New_York.
- None has weekend rows, duplicate dates, gaps over 10 days or null closes.
- No row has a high below its close or a low above it.
- History mostly starts 1970-1990. Exceptions: MDLZ 2001, GS 1999, V 2008, CRM 2004.
- HWM starts only 2016-11-01, so old Alcoa's history is not available.
- open/high/low/close are adjusted for splits but NOT for dividends. adjclose is adjusted for both.
- Yahoo records some spin-offs as fractional 'splits' (IBM 1046:1000 on 2021-11-04; HPQ 2202:1000 on 2015-11-02; RTX 15890:10000 on 2020-04-03). Others are not recorded at all (DD/Chemours on 2015-07-01). These sessions are listed and removed.
- Many early rows have high = low (AIG 1,828; HD 394; WMT 269). The tests do not use highs or lows.

The 10 index files (the first 8 form Arm F):

| Index | Start | Rows | Null closes |
|---|---|---|---|
| ISEQ | 1997 | 7,529 | 94 |
| GD.AT | 1997 | 7,446 | 146 |
| XU100.IS | 1997 | 7,574 | 226 |
| TA125.TA | 1992 | 8,653 | 647 |
| OBX.OL | 2004 | 5,590 | 26 |
| OMX | 2008 | 4,529 | 6 |
| OMXH25 | 2013 | 3,452 | 14 |
| PSI20.LS | 2013 | 3,479 | 15 |
| OMXC25 | 2016 | 2,502 | 80 |
| JN0U.JO | 2017 | 2,298 | 2 |

- OMXC25's meta timezone is America/New_York.
- No daily move is larger than 25%. XU100's 2020 rebase is already adjusted.
- TA125's dates cannot be trusted for building weeks: it has no Sunday rows and 1,130 Friday rows, but Tel Aviv traded Sunday to Thursday until 2026. Together with Turkish lira inflation in XU100, these two are reported only.

49 industries (existing file): 1926-07-01 to 2026-09-30, 26,338 rows, 1,158 Saturday rows. 13 industries start after their last -99.99 value, the latest being Softw on 1971-03-11.

Earnings dates are not available:
- The chart endpoint with events=div,splits,earnings, and again with events=div|split|earn, returned only dividends and splits.
- No allowed host publishes earnings history.
- So earnings weeks cannot be identified.

ALREADY SEEN
I read the PUBLISHED results in src/lib/range-calibration-results.ts. Nobody can use these as an exam now:
- us-stock-funds, weekly, HAR: 82.6% of 80-in-100 ranges held (90% CI 80.6-84.5). By tercile: calm 85.6, middling 80.6, wild 79.0. It failed the CI check and the tercile check.
- us-stock-funds, weekly, EWMA: 80.4% held. Calm 76.9, wild 83.8. It failed one tail test: too few upper misses at the 95-in-100 level in half 1 (t -3.39).
- foreign-stock-funds, weekly, HAR: 82.2% held (CI 80.2-84.2).
- foreign-stock-funds, weekly, EWMA: wild tercile 85.5 (t 3.42).
- us-long (French US market 1930-2022), weekly, HAR: calm 85.4, wild 75.9.
- us-long, weekly, EWMA: calm 75.3, middling 83.2, wild 86.4.
- Recent blocks (2023 onward), published for every class. For example, us-stock HAR held 79.4%.
- I also read the swing-size verdicts. For us-stock-funds weekly, EWMA passed. For foreign-stock-funds weekly, the verdict was 'too few to tell'.

Data already used for this question, so it cannot be the exam:
- SPY, IWM, VNQ, EFA and EEM, from their starts to 2026-11.
- French US daily (Mkt-RF+RF) 1926-2026. This was the us-long exam and its recent block.
- French Europe, Japan and Asia-Pacific daily. These were the foreign-long exam.
- ^GSPC and ^SP500TR. They measure the same market.
- The 23 indexes reserved for the swing-within and flip-recal tests (from research/cross-asset-2026-12-02.md). I did not use them, and I did not fetch indexes on the same markets (STOXX50E, N100, AXJO, NSEI, KQ11, HSCE, 399001.SZ).
- The 60 stocks in the unregistered entry-level work (scripts/backtest-entry.mjs, range=10y, fetched 2026-11-29). Their daily lows and highs from about 2016-11-29 on were read.

The 49 French industries have never been used for weekly range calibration. But they are not clean either:
- Their daily data were read by below-line-swing, check-flip-chance (a monthly normal-curve range that failed on them), xasset-flip-recal stage 1 (fits a width multiplier on them), deep-break, cut-winners and trend-age.
- They share the US market with the failed us-long cell.
- They are labelled that way.

What is CLEAN:
- (a) The 8 unreserved foreign indexes, from their starts to 2026-11-29: ISEQ, GD.AT, OBX.OL, OMX, OMXH25, PSI20.LS, OMXC25, JN0U.JO. They are new as series. They are not new in time, because these markets sit inside EFA and EEM.
- (b) Point-in-time Dow stocks, 2004-04-12 to 2016-11-27. No range, swing or fill test has ever touched these stocks in that window.

What I looked at in this run (shape only):
- Dates, null counts, weekday and hour stamps, duplicate dates, gaps, split and dividend events, whether high/low/close are adjusted, and stale runs.
- One corporate-action check: I listed the dates of adjusted-close daily moves over 15% for 33 stocks, 2004-2016. This showed no unencoded spin-off drop that large.
- I computed no coverage, fill rate, return or comparison.

===== THE SIMPLE CARD: BUILD SPEC =====
BUILD SPEC: ONE "WHAT THE TESTS SAY" CARD (MarketCard)
Status: read-only design, 2026-12-02. Nothing in the repo was edited, nothing was downloaded, and no result was computed. Every figure the card shows comes from an existing results file or a live server function. None is typed by hand.

======================================================================
0. WHY THIS CARD, AND THREE PROBLEMS FOUND ON THE SITE TODAY
======================================================================
Today a market page stacks up to eight blocks about one market: StatusStrip, RangeLine, Recommend, the chart with a "1.5x / 2.2x" toggle and dotted entry lines, EntryLevels, ExitLevels with a stop/target table, TrendNote, Plan and NewsLean. A holding card has two competing pills (holdingStatus, plus the ten-month "When to sell" pill) and five folds. The card below replaces the decision part of both views with four one-line answers and one fold.

Problems to fix in the same change:
P1. Recommend (desk.tsx ~line 982; src/lib/recommend.ts lines 55-58) tells the visitor "If you are buying X anyway, buy at the market rather than waiting for a dip." That is the site giving "buy" advice, and it rests on entry-results.ts, which was never registered. It must go.
P2. EntryLevels and ExitLevels carry Badge "Fill odds scored" / "Odds scored", and the holding card's "Price levels" fold says "traded N% when scored". The method (range volatility, chosen in compare-vol.mjs) was picked on the same 2023-01 to 2026-11 data it was scored on. That data cannot be the exam for those symbols.
P3. Count mismatch: src/lib/entry-results.ts says crypto "names":15 (2022-12-28 to 2026-11-23). The task brief says 18 coins. The levels test being designed must list exactly which coins were read, because all of them are "seen" for 2023-2026.

======================================================================
1. COMPONENT TREE AND PROPS
======================================================================
New file src/components/market-card.tsx

export type CardMarket = { id: string; symbol: string; name: string; kind: Quote["kind"] }; // "equity" | "crypto" | "fx" | "futures"
export type MarketCardProps = {
  market: CardMarket;
  /** Live board price, else the last close. null while unknown. */
  price: number | null;
  /** Daily bars, when the host already loaded them (market page, holding). Only line 3 needs them, and only once levels pass. */
  bars?: Series["bars"];
  /** "full": market page and holding card. "compact": a Today row expanded (no header, tested fold starts closed, evidence stays inline). */
  variant: "full" | "compact";
  /** "framed" draws its own Panel; "embedded" draws no border (inside the holding card). */
  frame?: "framed" | "embedded";
  /** Heading level for the card title (h2 on the market page, h3 inside a holding). */
  as?: "h2" | "h3";
  /** Set when the visitor holds it: line 3 lists the above-price level first, and line 4 uses the sell-side wait sentence if one is registered. Never uses the price paid. */
  held?: boolean;
  /** Navigation to the Tests / What works pages for "how this was tested" links. */
  onGo?: (tab: "works" | "report") => void;
};

Tree:
MarketCard
 ├─ Panel (tone="plain"; with frame="embedded", a plain <section aria-label>)
 │   └─ PanelHeader (variant "full" + framed only)
 │        eyebrow = "What the tests say · same for everyone, not advice"
 │        title   = `${symbol}`  (as = props.as)
 │        children = `as of the ${asOf} close` (font-mono)  // asOf = newest of portfolio.asOf / last bar date
 ├─ <dl className="grid divide-y lg:grid-cols-2 lg:divide-y-0 lg:gap-px lg:bg-border">
 │   ├─ AnswerRow id="hold"   q="Hold or not?"                   → HoldAnswer
 │   ├─ AnswerRow id="move"   q="How far might it move this week?" → MoveAnswer
 │   ├─ AnswerRow id="levels" q="Where could I buy or sell?"      → LevelsAnswer
 │   └─ AnswerRow id="wait"   q="What would waiting cost?"        → WaitAnswer
 └─ TestedFold (Fold, "What has been tested about this", hint `${n} tests · ${p} passed`)

New file src/components/ui/answer-row.tsx (the one way a question and answer are shown):
export function AnswerRow({ id, q, answer, caption, pill, evidence, defaultOpen = false }: {
  id: string; q: string; answer: ReactNode; caption?: ReactNode; pill: { tone: PillTone; text: string } | null; evidence: ReactNode; defaultOpen?: boolean })
Markup: <details id={`card-${id}`}> with <summary className="flex min-h-11 ... list-none"> holding three things: a <dt> line (q, text-xs uppercase tracking-wider text-muted), a <dd> line (answer, text-base font-medium leading-snug, two lines at most at 375 px), and an optional caption (text-xs text-muted). The Pill (with dot) and a chevron "›" (aria-hidden, class fold-chev as in Fold) sit on the right. The body is <div className="border-t px-4 py-3 text-sm">{evidence}</div>. Tapping anywhere on the row opens the evidence. Native details/summary keeps keyboard and screen-reader behaviour, as Fold does.

New file src/lib/card-words.ts. Pure functions, no React, unit-tested. Every sentence the card prints is built here:
 holdWords(symbol, kind, fund, fundsState, matchedPass, today) → { answer, caption, pill, evidence: string[], state }
 moveWords(market, ranges) → { answer, caption, pill, evidence, state }
 levelsWords(market, bars, levelsFill, held, today) → …
 waitWords(market, levelsWait, held) → …
 testedAbout(market) → Array<{ id, group, asked, verdict, state }>
 NINE = ["SPY","IWM","EFA","EEM","VNQ","TLT","IEF","GLD","DBC"]
 cardPill(state) → { tone, text }
Move SELL_LOOK, exitWords and dayWords out of holdings.tsx into card-words.ts. Line 1 then writes the level and the day exactly as sellCall does.

New hook (in market-card.tsx or src/lib/use-card-data.ts):
 useCardData(market) → { funds: FundState[] | null | undefined, ranges: RangesNow | null | undefined }
 - funds: one shared module-level promise of loadPortfolio(), re-asked after an hour, failures not kept. This is the same pattern as useRanges in range-line.tsx, so three cards on one page make one request.
 - ranges: the existing useRanges. Export it from range-line.tsx, together with noRangeSentence and the rangeText builder, so the card and RangeLine print the same registered sentences.
 - bars: from props. Only once levelsFill.pass is true for the market's class may the card call loadSeries itself (Today compact rows, which have no bars).

======================================================================
2. WHAT FEEDS EACH LINE
======================================================================
Line 1, Hold or not?
 - src/lib/portfolio.functions.ts loadPortfolio() → FundState {price, up, line, exit, checkOn} and PortfolioNow.asOf.
 - src/lib/holdings.ts sellCall(symbol, fund, {pass: matchedRisk.pass === true}, freshLabel(symbol)).
 - src/lib/sell-tests.ts pastFlipRate(fund.price/fund.exit - 1) for the evidence. freshLabel is inside sellCall's lines already.
 - src/lib/matched-risk-results.ts matchedRisk.pass and .verdict, for the face chip.
Line 2, How far this week?
 - src/lib/ranges.functions.ts loadRanges() → RangesNow.classes (ClassFacts) and .markets[].horizons[].issued.
 - src/lib/ranges.ts marketFor(id), classFacts().
 - src/lib/range-calibration-results.ts rangeCalibration.site.markets (card === true, showRange), for the "which pairs were tested" sentence.
Line 3, Where could I buy or sell?
 - Gate: a new results file written by the levels fill-odds script once its register entry exists. Proposed name src/lib/levels-fill-results.ts, export levelsFill. The builder must use whatever name the registered entry fixes. The card reads only: registerId, status ("not run" | "run"), pass, and per row {kind, side "buy"|"sell", odds, verdict "holds as stated" | "does not hold" | "too few to tell" | "decided nothing", traded (share), n, fromYear, toYear, symbolsScored[]}.
 - Until the script writes it, a stub file holds { registerId: <id or null>, status: "not run", rows: [] }. A null registerId means "being written". The stub carries no number.
 - Prices: src/lib/entry.ts entryLevels / exitLevels / entryVol, but only with the grid the registered script writes into levelsFill (or a successor), never entry-results.ts.
Line 4, What would waiting cost?
 - Gate: proposed src/lib/levels-wait-results.ts, export levelsWait, with the same stub rule. Per row {kind, side, odds, verdict "costs" | "saves" | "no clear difference" | "too few to tell" | "decided nothing", mean, se, smallestDetectable, fromYear, toYear, siteSentence | null}. If the register entry writes a siteSentence, the card prints that sentence verbatim and nothing else from the row.
Tested fold
 - SELL_TESTS and FORECAST_TESTS (src/lib/sell-tests.ts).
 - matchedRisk (matched-risk-results.ts), turnOfMonth (turn-of-month-results.ts), pullbackRepeat (pullback-repeat-results.ts), fundTiming (fund-timing-results.ts), shortSignalResults (short-signal-results.ts), lowvar-results.ts, optionsSwing (options-swing-results.ts), trendResults (trend-results.ts).
 - levelsFill and levelsWait.
 - outsideCheck() and playsCompare for the strongest-tenth list line (stocks only).
 - entry-results.ts only for the line "An earlier check of levels was not registered" (no figure on the card).

======================================================================
3. EXACT WORDING, BY LINE AND STATE
======================================================================
Notation: {L} = exitWords(fund.exit) prefixed "about". {checkDay} = dayWords(fund.checkOn). {pct} = |price/exit - 1| as x.x%. Every number is in font-mono tabular-nums.

LINE 1 — "Hold or not?"
State by symbol: if NINE.includes(symbol) the ten-month rule applies. Otherwise state "none" at once, with no loading.
 in      pill "Rule: in" (tone up, dot)
         answer "Ten-month rule: in. It stays in if the {checkDay} close is above {L}."
 watch   pill "Rule: in, below level" (tone accent, dot)
         answer "Ten-month rule: in until the {checkDay} check. Today is {pct} below {L}, the level that check uses."
 out     pill "Rule: out" (tone muted, dot; never red, because out is not a forecast of a fall)
         answer "Ten-month rule: out, in cash. It comes back in if the {checkDay} close is above {L}."
 in / watch / out caption, shown only while matchedRisk.pass !== true:
         "Same as a smaller stock holding" (the registered kill label of 2026-12-01-derisking-matched-risk).
         Tapping opens the full sellCall line "On a hundred years of US data, this rule's smaller falls could not be told apart from simply holding less stock."
 none    pill "No tested rule" (muted)
         answer "No tested rule says when to buy or sell {symbol}."
         caption, kind equity and not in NINE: "Every stock-picking rule tried here failed once failed companies were counted." (existing GoTile text)
         caption, other kinds: "Patterns, trend rules and macro states were tested for direction; none held up." (existing holdingStatus text)
 nine fund, too new (fund.up == null or exit == null)
         pill "No reading"; answer "Too little history to read the ten-month rule for {symbol}."
 loading (nine fund, funds === undefined)
         pill "Loading"; answer "Reading the ten-month rule…"; role="status"
 error (funds === null)
         pill "No data"; answer "Fund prices did not load, so the ten-month rule cannot be read just now."; caption "The refresh button at the top tries again."
 stale (PortfolioNow.asOf more than 4 calendar days before today, UTC)
         answer prefixed "As of the {asOf} close: "; extra caption "Prices may be out of date."
 Evidence, on tap:
 - a 3-cell dl: "Level the check uses" {L}, "Next check" {checkDay} close, "Today against that level" {±pct}.
 - pastFlipRate sentence, as in holdings.tsx today (in state only).
 - every sellCall line.
 - link "How this rule was tested →" (onGo("works")).
 The face never uses the price paid.

LINE 2 — "How far might it move this week?" (weekly only; the monthly line stays in the evidence, as RangeLine does)
 Shown (classFacts week.showRange and an issued range exists: TLT, IEF, GLD, DBC, EURUSD, JPY, GBPUSD)
   pill "Range tested" (accent)
   answer = the registered head sentence, verbatim: "80-in-100 range for {targetDate}: {low} to {high} ({value including payouts|price}), issued {originDate}." The two prices are in font-mono font-semibold.
   caption = "This is how far it may move, not which way. Ranges like this held {held80} in 100 on {label} history this forecast never scored ({fromYear}-{toYear})."
   evidence = the tails sentence, the widthLabel sentence (currencies), the 50 and 95 ranges, the monthly line, the fund payout note, the 80-in-100 definition, touchedBy, and "Register entry 2026-12-02-range-calibration." All of these come from the exported range-line builders.
 Not calibrated (SPY, IWM, VNQ, EFA, EEM; uses noRangeSentence(week) verbatim)
   pill "No range"; answer "No range shown."
   caption = "Weekly: Ranges for {label} did not hold as often as stated on past data (80-in-100 ranges held {x} in 100). No range is shown."
 Too few (BTC-USD, ETH-USD)
   pill "Too few to tell"; answer "No range shown."; caption "Weekly, {label}: too little clean history to test; no range shown."
 Not covered. The face answer is always "No range shown." The caption depends on the market:
   - single stock, or an equity fund outside the nine: "No weekly range was tested for single stocks or this fund. For US stock funds, ranges did not hold as often as stated ({x} in 100)." {x} comes from the us-stock-funds week ClassFacts.notCalibratedHeld80.
   - coin other than BTC or ETH: "No weekly range was tested for this coin. For Bitcoin and Ether there was too little clean history to test."
   - currency pair outside the three: "Weekly ranges were tested on {list from rangeCalibration.site.markets where cls=currencies and card}; this pair was not in that test."
   - futures: "No weekly range was tested for futures contracts."
   pill "Not tested".
 Loading: "Reading this week's range…" (role=status). Error: "This week's range did not load."
 Stale or not issued: "This week's range could not be issued: the price history did not load or is out of date." (existing wording)
 Never draw the range in up or down colours. Never write "most likely between" or "calibrated across asset classes". Never show a range for the US or foreign stock funds or for crypto, even though site.markets computes one.

LINE 3 — "Where could I buy or sell?"
 Recommendation: HIDE the existing unregistered levels everywhere a market or holding is shown, and keep them only on the Tests page under a "not registered" label. Reasons:
 (a) A price with "75% chance" beside it reads as a target or a forecast whatever label sits under it. On a five-second card a label like "not yet tested to the site's standard" is the part people skip.
 (b) The odds come from a method chosen on the same 2023-2026 data they were scored on, so the site cannot say they hold.
 (c) The same unregistered file already turned into "buy" advice in Recommend (P1).
 (d) The owner asked for less on the page. A hidden figure costs nothing until the registered test passes.
 States:
 not yet tested (levelsFill.status === "not run")
   pill "Not yet tested" (accent)
   answer "No price levels shown yet."
   caption, registerId non-null: "A test of how often an order resting at a price trades within a week is registered ({registered date}) and not yet run."
   caption, registerId null: "A test of how often an order resting at a price trades within a week is being written."
   evidence: "An earlier check of these levels was not registered: its method was chosen on the same 2023-2026 data it was scored on, so its odds are not shown here. They stay on the Tests page, labelled." Link "See the earlier check →" (onGo("report")).
 passed for this market's kind (rows for kind with verdict "holds as stated")
   pill "Tested: held as stated" (accent)
   Show 2 levels on the face and up to 4 more behind the tap, only odds whose row passed:
     not held: first "Below {price}: traded within 5 sessions in about {k} in 100 past weeks", second "Above {price}: about {k} in 100"
     held: the above-price level first.
   {k} = round(100 × row.traded), not the quoted odds. Face caption: "{class label}, {fromYear}-{toYear}, weeks the levels were not set on. Says how often a price traded, not which way the market goes."
   evidence: the other odds per side, n, the symbols scored, the gap-fill note, and the register id.
   Prices use the per-row digits rule (fmt(price, price < 20 ? 4 : 2)).
 failed for this kind
   pill "Did not hold"; answer "No price levels shown."
   caption "In testing, levels for {class} did not trade as often as stated (about {traded} in 100 against {stated} in 100)."
 too few: pill "Too few to tell"; answer "No price levels shown."; caption "Too little clean history to test levels for {class}."
 decided nothing (VOID): pill "Decided nothing"; answer "No price levels shown."; caption "The test's own check of its method failed, so nothing was decided."
 kind not in the test: pill "Not tested"; answer "No price levels shown."; caption "{Kind plural} were not in the levels test."
 After a pass only:
   - loading bars: "Working out this week's levels…"
   - no bars: "No price history came back, so no levels."
   - stale (last bar more than 4 calendar days old; 2 for crypto): "The last price here is from {date}, so no levels are shown."
 Words forbidden here: "entry", "target", "stop", "good price", "buy here", "sell here". The side is named only as "below" and "above".

LINE 4 — "What would waiting cost?"
 not yet tested
   pill "Not yet tested"; answer "Not yet tested."
   caption "Whether waiting at a lower price has cost or saved money on average, counting the times the order never traded, is {registered and not yet run | being written}."
   evidence: the same earlier-check note as line 3. No figure.
 passed with a siteSentence: answer = siteSentence verbatim; pill from verdict ("Costs on average" / "Saves on average" / "No clear difference").
 no siteSentence, the card's own fallbacks:
   costs: "In tests on {class} ({fromYear}-{toYear}), waiting at a price with about {k} in 100 odds of trading cost about {|mean|}% on average against buying at once, counting the times it never traded."
   saves: the same sentence with "saved".
   no clear difference: "In tests on {class}, waiting for a lower price made no clear difference on average; a difference smaller than {smallestDetectable}% could not have been seen."
   too few / decided nothing / not covered: the same shapes as line 3.
 held === true and the test has no sell-side rows: caption "The waiting test covers buying only; waiting to sell at a higher price was not tested."
 The site's own voice never uses "should", "will", "better to" or "don't wait".

TESTED FOLD — "What has been tested about this"
 hint "{n} tests · {p} passed". It is closed by default in both variants.
 Rows are grouped under small headings, in this order: "Holding and selling", "How far prices move", "Price levels and waiting", "Which way prices go".
 Each row: <li> with `asked` in the fewest words, the verdict pill, and the register id in text-xs font-mono muted.
 Pill words, from a fixed map of results-file verdict strings: "Passed", "Did not pass", "Too few to tell", "Decided nothing", "Not yet run", "Lead, not proven", "Faded since published".
 Inside each row, one nested Fold "What it found" holds the existing `found` string from SELL_TESTS or FORECAST_TESTS, or the results file's verdict sentence.
 Which tests appear (testedAbout):
  - NINE funds:
    - ten-month rule: matched-risk; ten-month-fresh-markets; century-trend-yearly (x2); walkforward-family; below-line-swing; check-flip-chance; xasset-flip-recal; xasset-swing-within; cut-winners; deep-break-exit; trend-age; volshare-episodes; turn-of-month ("Faded since published"); fund-entry-exit; pullback-repeat ("Did not pass", from verdict "not repeated"); pullback-corrected.
    - forecasts: swing-size-forecast (the class's weekly cell verdict); range-calibration (the class week cell); options-implied-swing (SPY, EFA, EEM, TLT, GLD only); portfolio-comovement (holdings only).
    - levels: the two new entries.
  - Single stocks and other equity funds: short-horizon-signals ("Did not pass": no edge seen); published-signals; lowvar-alpha; turn-of-month; strongest-tenth list ("Lead, not proven" while outsideCheck().confirmed is false; for a held stock also holdingStatus().headline plus why[] in the nested fold); swing-size ("Not tested on single stocks"); levels entries.
  - Coins: swing-size crypto week; range-calibration crypto ("Too few to tell"); levels entries.
  - Currencies: swing-size currencies week ("Too few to tell"); range-calibration currencies week and month; levels entries.
  - Futures: levels entries, plus one row "No buy or sell rule tested for futures contracts" with pill "Not tested".
  - Always last: "An earlier check of price levels (not registered)" with pill "Not registered" and the line "method chosen on the same 2023-2026 data it was scored on". It carries no figure.
 Footer: "These are the same for everyone who opens this page. They know nothing about your taxes, your other holdings or what you can afford to lose. Not advice."

======================================================================
4. LAYOUT
======================================================================
375 px (16 px side gutter, one column, DOM order = reading order):
┌─────────────────────────────────────────┐
│ WHAT THE TESTS SAY · same for everyone… │ eyebrow, text-xs
│ TLT   as of the {date} close            │ h2 text-lg / mono xs
├─────────────────────────────────────────┤
│ HOLD OR NOT?               (● Rule: in) │ q xs caps muted · Pill
│ Ten-month rule: in. It stays in if the  │ answer text-base medium
│ {checkDay} close is above about {L}.    │ (≤2 lines)
│ [Same as a smaller stock holding]     › │ caption chip · chevron
├─────────────────────────────────────────┤ every row ≥ 44 px tall
│ HOW FAR MIGHT IT MOVE THIS WEEK?        │
│                       (● Range tested)  │
│ 80-in-100 range for {Fri date}:         │
│ {low} to {high} (value incl. payouts),  │ prices mono semibold
│ issued {date}.                          │
│ How far, not which way. Held {x} in 100…│ caption xs
├─────────────────────────────────────────┤
│ WHERE COULD I BUY OR SELL?              │
│                     (● Not yet tested)  │
│ No price levels shown yet.              │
│ A test … is being written.            › │
├─────────────────────────────────────────┤
│ WHAT WOULD WAITING COST?                │
│                     (● Not yet tested)  │
│ Not yet tested.                       › │
├─────────────────────────────────────────┤
│ › What has been tested about this       │ Fold, 44 px
│   · {n} tests · {p} passed              │
└─────────────────────────────────────────┘
On a phone the Pill wraps under the question label when the label and the pill together are wider than the row (flex-wrap). The answer never truncates.

Desktop (lg and up, card inside the market column, about 640-760 px wide):
┌──────────────────────────────────────────────────────────────┐
│ WHAT THE TESTS SAY · same for everyone, not advice            │
│ TLT                                   as of the {date} close  │
├──────────────────────────────┬───────────────────────────────┤
│ HOLD OR NOT?    (● Rule: in) │ HOW FAR THIS WEEK? (● Range…)  │
│ Ten-month rule: in. …        │ 80-in-100 range for …          │
│ [Same as a smaller…]       › │ How far, not which way…      › │
├──────────────────────────────┼───────────────────────────────┤
│ WHERE COULD I BUY OR SELL?   │ WHAT WOULD WAITING COST?       │
│ No price levels shown yet. › │ Not yet tested.              › │
├──────────────────────────────┴───────────────────────────────┤
│ › What has been tested about this · {n} tests · {p} passed    │
└──────────────────────────────────────────────────────────────┘
The 2x2 grid keeps DOM order 1, 2, 3, 4 (row by row). An opened evidence body spans its own cell only. The tested fold spans both columns.

Placement:
 - Market page (desk.tsx detail view): directly under the price header line (the `<p className="font-mono text-2xl">`), before the chart. variant "full", framed, as "h2".
 - Holding card (holdings.tsx HoldingCard): directly under the header row, above the paid / now / since-you-bought grid. variant "full", frame "embedded", as "h3", held.
 - Today (today-readings.tsx): each row of the "Held or watched" table gets a 44x44 disclosure button at the end ("›", aria-label "Show tested readings for {symbol}", aria-expanded, aria-controls). It inserts a full-width <tr><td colSpan={4}> holding the card in variant "compact", embedded, as "h3", held = row.item.held. Only one row is open at a time. The symbol button still opens the market page. On a phone the row keeps its current horizontal scroll; the expanded cell is max-w-[100vw]-safe (min-w-0, whitespace-normal) so the card itself does not scroll sideways.
 - Action board (the nine funds) is unchanged. Its RangeLine stays, because that board is the Today headline, not a per-market view.

======================================================================
5. ACCESSIBILITY CHECKLIST
======================================================================
[ ] Text contrast is at least 4.5:1 for text-muted on bg-surface and on bg-surface-2, in both themes, and for every Pill tone's text on surface. Check text-primary and text-up at the text-xs size: if under 4.5:1, use the fg colour for the word and keep the colour only on the dot.
[ ] Every interactive element is at least 44x44 px: AnswerRow summary min-h-11, Fold summary (already min-h-11), the Today disclosure button h-11 w-11, and the "How this was tested →" links as min-h-11 inline-flex.
[ ] Every number uses font-mono tabular-nums: prices, {L}, percents, "{x} in 100", years and dates in the as-of line.
[ ] No meaning rests on colour alone. Pills always have a dot and a word. Range prices are never green or red. Levels are named "below" and "above" in words. "Rule: out" is muted, not red.
[ ] Native details/summary. The chevron "›" is aria-hidden. Each summary's accessible name begins with the question.
[ ] Loading lines have role="status" and error lines role="alert" (the Status pattern). Heights are fixed so the card does not jump: each AnswerRow keeps min-h-14 while loading.
[ ] Visible focus ring on summary and buttons (focus-visible:outline-2 outline-primary).
[ ] The chevron rotation respects prefers-reduced-motion.
[ ] At 200% text zoom and 320 px width nothing is cut off. The answer wraps and the pill wraps to its own line.
[ ] Heading order: page h1 → card h2 (market page), or holding h2/h3 → card h3. Questions are <dt>, not headings.
[ ] The "{x} in 100" wording reads naturally aloud. No "%" sign where the registered wording says "in 100".
[ ] The card works with JavaScript-loaded data absent: each line shows its loading or error state, never a blank.

======================================================================
6. WORDING GUARD (unit tests in src/lib/card-words.test.ts)
======================================================================
 - For every state of every line, the site's own strings (answer, caption, pill, fold verdicts) contain none of /\b(should|will|buy now|sell now|recommend|expected to|likely to (rise|fall))\b/i.
 - "buy" and "sell" are allowed only in the question labels, in "No tested rule says when to buy or sell {symbol}.", and in sellCall's rule-reading lines.
 - A range answer never contains "most likely" or "which way it will".
 - Line 3 and line 4 print no number while levelsFill or levelsWait has status "not run".
 - Snapshot each state for TLT, SPY, AAPL (single stock), BTC-USD, SOL-USD, EURUSD, AUDUSD and CL=F.

======================================================================
7. CLEAN-DATA NOTE FOR THE LEVELS AND WAITING TESTS (no result computed)
======================================================================
The unregistered levels work (entry-results.ts generatedAt 2026-11-29) has already read:
 - equity: 60 US stocks and funds, 2023-01-04 to 2026-11-16
 - crypto: 15 coins per the file (not 18), 2022-12-28 to 2026-11-23
 - fx: 7 pairs, 2023-01-05 to 2026-11-19
 - futures: 14 contracts, 2023-01-05 to 2026-11-18
For those symbols, those windows are seen and cannot be the exam for fill odds or the cost of waiting. compare-vol.mjs also chose the volatility measure on them. Clean candidates: the same symbols before 2023-01-01 (from period1=0 history), and symbols outside those lists over any window. The registering agent must list the exact symbols the scripts read (backtest-entry.mjs and compare-vol.mjs symbol arrays) before naming an exam.

REMOVED
MARKET PAGE (src/components/desk.tsx detail view):
1. Recommend field (desk.tsx ~line 981-985, src/lib/recommend.ts recommendAsset). Removed from the page.
   - "Direction" reason → tested fold, "Which way prices go" group.
   - "Timing" reason (unregistered entry-results) → dropped as a claim; the tested fold's "earlier check (not registered)" row and the line 3/4 evidence say it exists and why it is not shown.
   - "Risk" / twelve-month trend reason → the TrendNote fold below the chart.
   - Strongest-tenth candidate reason → tested fold row "Strongest-tenth list", pill "Lead, not proven", with its record and its "what can go wrong" text in the nested fold.
   - Update or delete recommend.test.ts with it.
2. Standalone RangeLine on the market page (desk.tsx:980) → becomes card line 2, same data and registered sentences via the exported range-line helpers.
3. StatusStrip "Where it stands now" (above the chart) → moved below the chart inside a Fold titled "Where it stands against its trend line (a description, not a tested rule)". Its "None of them predicts the next move…" caveat is kept word for word.
4. Chart toggle "1.5× / 2.2×", the ReferenceLines for signal.stop/target and the dotted entry levels, and the legend phrase "green 2.2× move · red 1.5× move · dotted accent entry levels" → removed. The caveat "The green line is not a price target" and Plan's "The entry test that used these lines did not replicate, so they are not prices to aim at" → tested fold, pullback-repeat row ("Did not pass").
5. Plan component (stance title, "checklist N/6, not a probability", R multiple, the "Supports long / Against long" reads, the 1.5×/2.2× level tiles) → removed from the market page. Its reads and caveats move to the Patterns page ("Tested, nothing held"), where the setups are already listed as failed. Its kept-line ("signal.kept[0]") goes with them.
6. EntryLevels panel ("Entry levels, next 5 sessions", Badge "Fill odds scored") → removed from the market page. Its numbers stay only in EntryTests on the Tests page.
7. ExitLevels panel (exit levels plus the Tight/Reach/Wide stop-and-target table, Badge "Odds scored") → removed from the market page. The table stays only in EntryTests on the Tests page. Its caveats (touched-both counted as stop; holding averaged {hold}; plans "only cut the range of outcomes") move with it.
8. TrendNote → moved below the chart inside a Fold "Trend readings (descriptions; none told direction)". Its text is unchanged.
9. Kept unchanged below the chart: the 20/50/200-day toggles, NewsLean, and the FX and futures footnotes.

TESTS PAGE (EntryTests in desk.tsx): not removed. It is relabelled with the heading "Price levels: an earlier check, not registered" and the lead sentence "The method was chosen on the same 2023-2026 data it was scored on, so these figures are not the site's standard and are not shown on market or holding cards. A registered test is {being written | registered on DATE, not yet run}." All existing notes are kept.

HOLDING CARD (src/components/holdings.tsx HoldingCard):
1. Header-right holdingStatus Pill (Hold / On the list / Exit / Caution / No rule) → removed. Its headline and why[] go to the tested fold ("Strongest-tenth list" row for stocks; the trend sentence into the "Holding and selling" group).
2. "When to sell" block (SELL_LOOK pill, sell.headline, the "Level the check uses" / "Next check" dl) → replaced by card line 1. The dl moves into line 1's evidence.
3. Paragraph "{status.headline}. {status.why[0]}" → tested fold.
4. Fold "The sell reading in full" (pastFlipRate line plus sell.lines) → line 1's evidence, word for word.
5. Fold "{N} other ways to buy and sell were tested" (SELL_TESTS) → merged into "What has been tested about this", same asked/found strings.
6. Fold "Price levels" (sell levels with "traded N% when scored", the stop/target plans with the "Simply holding… averaged" note, and the buy levels) → removed from the card. The plans and their note live on the Tests page. The levels return only through line 3 after a registered pass.
7. Fold "Why this reading" → tested fold.
8. Footer button "Chart and full levels →" → renamed "Chart →".
9. Kept: the paid / now / since-you-bought grid, the "With US stocks" co-movement line, "Also on the public record", and Remove.
10. The HoldingsPage "How to read this" fold text that describes the four removed states (On the list / Exit / Caution / No rule) is rewritten to describe the four questions. Its privacy and not-advice sentences are kept word for word. The empty-state line "gets a hold, exit, caution or no-rule reading, with the price levels" becomes "gets the four tested readings: hold or not, how far it may move, price levels and the cost of waiting, each saying when nothing passed".

TODAY: nothing removed. Each row gains an expand button that shows the compact card.

FILES
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/components/market-card.tsx (new)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/components/ui/answer-row.tsx (new)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/card-words.ts (new: holdWords, moveWords, levelsWords, waitWords, testedAbout, NINE, SELL_LOOK/exitWords/dayWords moved here)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/card-words.test.ts (new: wording guard and per-state snapshots)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/levels-fill-results.ts (new stub, status 'not run', no numbers; overwritten by the registered script; name to match the register entry)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/levels-wait-results.ts (new stub, same rule)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/components/range-line.tsx (export useRanges, noRangeSentence and the rangeText builder; RangeLine itself unchanged)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/components/desk.tsx (mount MarketCard under the price header; remove Recommend, the RangeLine at ~980, Plan, EntryLevels, ExitLevels, the 1.5x/2.2x toggle, its ReferenceLines and legend text; fold StatusStrip and TrendNote below the chart; relabel EntryTests)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/components/holdings.tsx (embed MarketCard; remove the header pill, the When-to-sell block, Price levels, the sell-in-full, other-ways and why folds; rewrite the How-to-read and empty-state text)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/components/today-readings.tsx (per-row 44px disclosure and a compact MarketCard row)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/recommend.ts and recommend.test.ts (retire recommendAsset or leave it unused; drop its tests if retired)
/Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/changelog.ts (one entry describing the simpler card, after the change ships)

OPEN QUESTIONS
1. Range wording on the card face. I put the registered head sentence, "how far, not which way" and the held-share sentence on the face, and moved the tails sentence ("ended below/above N in 100") behind the tap. RangeLine shows the tails on the face today. Is moving it behind one tap acceptable under the registered wording? If not, it goes back on the face and line 2 runs to three lines on a phone.
2. Hide or label the unregistered levels. I recommend hiding them from every market and holding view and keeping them only on the Tests page, labelled not registered. The owner should confirm. The other option, showing them with "not yet tested to the site's standard", keeps a price-plus-odds that reads as a target.
3. Names and shapes of the two new results files (levels-fill, levels-wait). They depend on the register entries now being designed. The card needs from each: status, pass, per kind/side/odds a verdict, traded share or mean ± SE, smallest detectable, the years and siteSentence. If the entries also cover the sell side, line 4 for a holding should use it; otherwise it says selling was not tested.
4. Crypto count. entry-results.ts records 15 coins (2022-12-28 to 2026-11-23); the brief says 18. Which coins backtest-entry.mjs and compare-vol.mjs actually read decides which coins are clean for the new test.
5. Single stocks on the strongest-tenth list. Per the brief, line 1 says "No tested rule says when to buy or sell {symbol}", and the list's exit reading (a lead, not proven on complete data) moves into the tested fold. If outsideCheck().confirmed ever becomes true, should line 1 carry the list's reading for stocks?
6. The swing-size forecast passed weekly for US stock funds and crypto, but their ranges did not pass (US stock funds) or had too little history (crypto). The registered wording allows a weekly swing-forecast number for those cells. I left it off the card, to avoid a second number being read as a range. Should line 2's evidence show it for SPY, IWM, VNQ and BTC?
7. Bond and commodity funds (TLT, IEF, GLD, DBC). The "Same as a smaller stock holding" chip comes from a US-stock test. It is shown on all nine funds because sellCall already applies the label to all nine, and freshLabel adds the bond-specific line in the evidence. Should the chip be limited to the five stock funds?
```
