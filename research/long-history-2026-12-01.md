# Learning when to buy and sell from long market history: research run of 2026-12-01

Written by a ten-agent run: three gatherers, three designers, three skeptics, one judge. No strategy result was computed in this run.

```
PULSE DESK: ONE PROGRAM FOR LEARNING WHEN TO BUY AND SELL FROM LONG MARKET HISTORY (final judgment, 2026-12-01)

Before writing this I read research/register.json (22 entries), the two 2026-12-01 research notes, src/lib/holdings.ts (sellCall, lines 144-205), src/components/action-board.tsx (lines 39, 58, 100 and 131) and the portfolio.functions.ts fetch (range=2y). No repo file was edited, nothing was computed and nothing was committed.

My verdict on the three designs:
- The site's most important open question is not "which new rule wins". It is "does the one rule we show, the ten-month rule, beat simply holding less, on markets we have never looked at?" The best design is the one that answers that question honestly, even though the answer will probably be "too few to tell".
- I took the cross-market design and the walk-forward design, folded in every skeptic fix, and gave each one its own exam data so that one exam does not count twice.
- I dropped the learned regression model. Its revised odds are 3%. Its gain cannot be told apart from volatility scaling. And two of its five inputs (the BAA minus AAA credit spread, and GW's lty minus tbl) have no allowed live source, so the site could not show it even on a pass.

======================================================================
1. THE DATA
======================================================================
All files are in /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/ and are pinned by sha256 in history-us-manifest.json, history-world-manifest.json and history-pred-manifest.json. "Fresh" means no site test has read those market-months for timing.

| File | Range | What it is good for | Already tested on? |
|---|---|---|---|
| history-world-french-F-F_International_Countries.zip (+_Wout_Div) | 1975-01 to 2025-12, monthly, 21 countries, USD and local currency | Monthly total returns for foreign stock markets. The deciding exam for the ten-month rule on stocks | Fresh up to 1990-06. Developed ex US (volshare) starts 1990-07. Country ETFs start 1996 |
| history-world-jst-JSTdatasetR6.xlsx | 1870 to 2020, annual, 16 countries with stock returns | The only route to a claim covering "more than a century". Yearly rules only | Fresh. No script has read it |
| history-world-aqr-Commodities-for-the-Long-Run...xlsx | 1877-02 to 2025-05, monthly excess returns | Equal-weight commodity futures basket | Fresh up to 1999-12. trend.mjs used futures from 2000 and DBC from 2006 |
| history-pred-goyal-welch-2024-monthly.csv (ltr column) | 1926-01 to 2024-12 | Total return on long US Treasuries | Fresh up to 1999-12. ZN/ZB futures used from 2000 and TLT from 2002. Comes from a third-party mirror, sha256 c906783d... |
| history-us-french-F-F_Research_Data_Factors(+daily).zip | 1926-07 to 2026-09 | US market and the cash rate (RF) used everywhere | SEEN: direction, after-exit, matched-risk and turn-of-month tests. Usable only for choosing rules and as a cash rate |
| French momentum, reversal, BE-ME, E-P, D-P, 49 industries monthly | 1926 to 2026 | Style and industry history | Mostly seen through the US market, and backtest-french.mjs already ran 15 sorts. Not used here |
| French regional factor files (Europe, Japan, Asia-Pacific, Emerging) | 1989/1990 to 2026 | Regional factors | They double-count the country files, and the Developed ex US file is seen. Emerging 1990 to 2003-03 is reported only |
| AQR Century, TSMOM, BAB, QMJ, VME | 1926 to 2026 | Outside replications | These are other people's strategies, not the site's rule. Reported for context only |
| Gold (datahub) | 1833 to 2026 | A gold price | Likely a monthly AVERAGE (World Bank Pink Sheet), which flatters trend rules. Not deciding |
| Shiller ie_data.xls | 1871 to 2023-09 | US valuation | Its price is a monthly average and the Yale copy is stale. Not used |
| Yahoo indices, futures, FX; datahub oil and FX | 1927 to 2026 | Price-only or non-holding series | None is a holding return (no dividends, not roll-adjusted, no interest carry). Not used |
| Coinbase BTC/ETH | 2015/2016 to 2026 | Crypto prices | Already tested by trend, and too short. Not used |

What could not be had:
- FREE DAILY SINGLE-STOCK HISTORY THAT INCLUDES DEAD COMPANIES. CRSP through WRDS is a paid licence. Yahoo drops delisted tickers. Nasdaq's tables need a key (the host answered 403). Kaggle copies need an account. Any test on single stocks would use survivors only, so this program stays on market and basket series.
- Also missing: the current Shiller file (its host, img1.wsimg.com, is not on the allowed list); the official Cboe VIX file; FRED (it timed out); and the Goyal-Welch 2025 vintage (behind Git LFS).

Two files need the owner's sign-off before entry 2 runs:
- JST arrived through a 302 redirect to the site's own CDN (sfff5b3ac9317c4be.jimcontent.com), which is not on the allowed list. Its licence is CC BY-NC-SA 4.0: personal and non-commercial use, and it must be cited.
- The Goyal-Welch file is a pinned third-party mirror. The author's own site is not an allowed host, so the copy cannot be checked against the original.

======================================================================
2. THE PROCEDURE: three entries, best first. Text only; none is written to the repo
======================================================================
Rules shared by all three entries:
- Glossary. Excess return: return minus US one-month T-bill (French RF). Share: the fraction held; the rest earns RF. SR (Sharpe ratio): mean monthly excess return divided by its standard deviation, times sqrt(12). dSR: SR(rule) minus SR(holding the same thing all the time). Because a scaled-down holding has the same SR, dSR is exactly "beat holding a smaller amount at the same swing", which is the matched-risk yardstick.
- Costs: 0.1% times the change in share, every month. The result at 0.25% is always printed beside it.
- Standard error (SE): the LARGER of (a) the Ledoit-Wolf HAC SE, using sharpeTest()/hac() copied unchanged from scripts/backtest-lowvar.mjs with lag floor(4 x (T/100)^(2/9)), and (b) a circular block bootstrap with 12-month blocks and 10,000 draws.
- Integrity: every input is checked against its manifest sha256 and the script stops on any mismatch. No file is re-downloaded, because AQR and French rebuild their histories at each update.
- The script prints every shape count and the smallest detectable dSR (2.8 x SE, the size it would catch 80% of the time) BEFORE it prints any score.
- Shared-exam bar: entries 1 and 3 both score the commodity and Treasury classes. On those two classes, a PASS in either entry needs t >= 2.24 in both halves, which is a Bonferroni split for two looks at the same data. Entry 2 has two rules, so it also uses 2.24.

--- ENTRY 1 (best; odds of any class passing about 0.2, foreign stocks alone about 0.05) ---
{
 "id": "2026-12-xx-ten-month-fresh-markets",
 "claim": "The site's own ten-month rule (hold while the month-end total-return level is above the average of the last ten month-end levels, current one included; otherwise T-bills) earns a higher Sharpe ratio after 0.1% costs than holding the same market at all times, by 2 SE in both halves, on three markets this site has never timed: (E1) 20 developed foreign stock markets 1976-01 to 1990-06, (E2) an equal-weight commodity futures basket 1938-01 to 1999-12, and (E3) long US Treasuries 1951-04 to 1999-12. Each class gets its own verdict.",
 "why": "On US stocks 1927-2025 the rule's smaller falls could not be told apart from simply holding less (2026-12-01-derisking-matched-risk, t 1.63 and 1.84). The US record is used up. Every fund card still carries this rule, so the site needs a clean repeat to keep it, demote it or retire it. One fixed rule is tested, with no search. The rule and these markets were chosen knowing the published trend results: Faber 2007; Moskowitz-Ooi-Pedersen 2012; Hurst-Ooi-Pedersen 2017; Levine et al. 2018, who built the very commodity file used here. So a pass is a replication of the site's own matched-risk, one-market-or-cash question, not a discovery.",
 "data": "E1: history-world-french-F-F_International_Countries.zip (with dividends). From each .Dat file, take the first block, 'Value-Weight Dollar Returns, All 4 Data Items Not Reqd', column Mkt, in percent; -99.99 means missing. The 20 countries are AU AT BE CA DK FI FR DE HK IE IT JP NL NZ NO SG ES SE CH UK. Malaysia is dropped. E2: AQR 'Excess return of equal-weight commodities portfolio' plus French RF, giving a total-return index from 1926-07. E3: GW ltr from 1926-07. Cash for all three: French monthly RF. The exams end at 1990-06 (E1) and 1999-12 (E2, E3), before any month this site has read for these assets.",
 "test": "Rule R06, exactly as in portfolio.ts aboveTenMonth: the signal at month-end t sets the share for month t+1. The comparison is strict, so a tie counts as out. The signal is read on the total-return LEVEL, and the score is on excess returns. E1: the rule runs on each country's own dollar index. A country enters once it has 10 valid month-ends. A later missing month ends that country's run, and the count of such ends is printed. The strategy return is the equal-weight mean of the per-country strategy returns; the yardstick is the equal-weight mean of per-country buy-and-hold over the same countries. Fewer than 10 countries in any month means E1 decides nothing (14 countries start in 1975-01). E2 and E3: one series each. Signals run through every month, but these months are not scored: E2 1942-01 to 1946-12 (wartime price controls). E3 starts scoring at 1951-04, after the Fed-Treasury peg. Halves: E1 1976-01 to 1983-03 and 1983-04 to 1990-06. E2 1938-01 to 1968-12 and 1969-01 to 1999-12. E3 1951-04 to 1975-07 and 1975-08 to 1999-12. Score: dSR per half. SE: the larger of HAC and block bootstrap, seed 20261201 + class number (1, 2 or 3). Second reference: rotate the share series against the returns by every offset from 13 to T-13 months, circular within the half, with the same offset for every country. The real dSR must exceed the 97.5th percentile of those rotations. Averaging check: if the lag-1 autocorrelation of the held series' monthly excess return is above 0.25 in either half, the class decides nothing. Before any score: the script reproduces matched-risk-results.ts on the French US market 1927-06 to 2025-12 within 0.001, or it stops.",
 "passRule": "PASS for a class: dSR >= 2 SE in both halves (2.24 SE for E2 and E3), AND above the 97.5th rotation percentile in both halves, AND the averaging and placebo checks clear. BELOW: dSR at least 2 SE under zero over the whole window. Anything else: 'not shown to beat holding less', printed with the smallest detectable dSR and its gap in % a year at matched swing. A class failing a check: 'decided nothing', with the reason. If a class passes at 0.1% cost but its t falls below 1.5 at 0.25%, it is labelled 'cost-sensitive'.",
 "placebo": "1,000 drift-removed stationary-bootstrap paths per class: mean block 12, seed 777, every country and RF resampled together, run through the whole pipeline including warm-up. The class is void if more than 7% of paths reach |t| > 2 in a single half (the SE is miscalibrated), or if more than 1% pass the both-halves bar.",
 "mustAlsoReport": "- Per half: dSR, both SEs, t, and the gap in % a year at matched swing.\n- Time in cash, switches a year and cost paid.\n- Worst fall and Ulcer index at matched swing, with the count of 20%+ falls. E1's depth score is 'too few by construction' (fewer than 20 start years per half).\n- The result gross of cost and at 0.25%.\n- R06 read on the excess index instead of the level, reported only.\n- Reported only: the volatility share min(1, median past sigma / sigma over 12 months) on E1 1976-01 to 1989-12; Emerging 1990-01 to 2003-03; E1 after 1990-06, labelled 'seen'.\n- The number of countries each month.\n- Statements: returns are in dollars, so currency moves are included. All markets share the 1973-74 and 1987 crashes. Early AQR decades hold few contracts. ltr before 1977 is built from yields. A pass on E1 covers developed foreign markets, the closest fund being EFA (not EEM). E2 is an equal-weight basket, while DBC is energy-heavy. E3 is long bonds (TLT); IEF is shown only by extension, with a label.",
 "kill": "Per class, three outcomes.\n(a) BELOW: retire the rule from that class's cards. If E1 is BELOW, it is retired from all five stock-fund cards (EFA and EEM directly; SPY, IWM and VNQ by extension, said plainly, because the US test also failed to pass). E2 BELOW retires it from DBC; E3 BELOW from TLT and IEF.\n(b) Not shown: the rule is DEMOTED on that class's cards. The badges change from 'Hold / Stay in cash' to 'Rule reading: in / out', the sell headline drops 'this is a sell', and the generated not-shown sentence is added.\n(c) Whatever happens: no new lookback, band or stop variant of the trend rule may be registered on these classes and windows again."
}

--- ENTRY 2 (odds about 0.1; the only route to "over a century") ---
{
 "id": "2026-12-xx-century-trend-yearly",
 "claim": "On 15 non-US countries' annual stock returns 1872-1974 (JST R6), each of two yearly rules beats holding the same market at the same swing after 0.5% switching costs, by 2.24 SE in both halves: (Y1) hold next year only if this year's stock return beat the local bill rate; (Y2) hold next year only if this year's dividend yield is at or above the median of the last 20 years' dividend yields (at least 15 valid values).",
 "why": "The monthly rule cannot run on annual data, so Y1 is its yearly cousin, registered as a different rule. Y2 is the one valuation idea, and JST is the only clean place to examine it. Goyal-Welch-Zafirov 2024 and Asness-Ilmanen-Maloney 2017 find valuation timing weak, so the odds are low. The window ends at 1974 so it never overlaps entry 1's monthly exam (1976 onward) in time.",
 "data": "history-world-jst-JSTdatasetR6.xlsx. Countries: AUS BEL CHE DEU DNK ESP FIN FRA GBR ITA JPN NLD NOR PRT SWE. The USA is excluded (seen); Canada and Ireland have no eq_tr. Excess return x_y = (1+eq_tr_y)/(1+bill_rate_y) - 1, in local currency. A year is dropped if eq_tr, bill_rate or eq_dp is blank, or if eq_tr_interp = 1 or eq_dp_interp = 1. A year is also dropped if the ORIGIN year's CPI log change exceeds 0.4, a rule decided by information known at the origin. Every dropped country-year is printed.",
 "test": "The share for year y+1 comes from year y's data (main version). A CO-DECIDING lag version uses year y-1's data, to guard against year-average indices; a pass needs BOTH versions to pass. Yardstick: per country-half, the same market at constant share c = sd(rule excess)/sd(x). Score: the mean across countries of each country's annual dSR in that half, each country weighted equally. Halves: outcome years 1872-1922 and 1923-1974. SE: the larger of (i) a circular bootstrap over calendar years in 5-year blocks, all countries together, 10,000 draws, seed 4102, and (ii) a cluster-by-year SE. Rotation reference: shift each rule's shares by every offset of 3 years or more within the half, the same offset for all countries; the real score must exceed the 97.5th percentile.",
 "passRule": "PASS per rule: mean dSR >= 2.24 SE in both halves, for both the lag-1 and the lag-2 versions, and above the rotation 97.5th percentile. 'HELD WIDELY' wording is allowed only if, in addition, at least 70% of countries have dSR > 0 AND dropping each fixed region in turn leaves t >= 2.0. Regions: {GBR}; {FRA BEL NLD CHE}; {DEU}; {ITA ESP PRT}; {DNK FIN NOR SWE}; {JPN}; {AUS}. BELOW: 2.24 SE under zero over 1872-1974. Otherwise: not shown, with the smallest detectable gap.",
 "placebo": "1,000 drift-removed stationary-bootstrap paths over calendar years (mean block 5, all countries together), seed 4103, full pipeline. Void if more than 7% reach |t| > 2 in a half.",
 "mustAlsoReport": "- Per country: dSR, years used and years dropped.\n- N_eff = M/(1+(M-1)rho), with the statement in advance that below 5 'held widely' is impossible.\n- Reported only: 1975-2020 (seen), JST USA, JST bonds under Y1, and Y2 at a 10-year median.\n- Statements: annual checks miss falls that recover within a year, such as 1987. This says nothing about month-end timing or the ten-month window. Licence and citation: Jordà-Schularick-Taylor 2017 and Jordà et al. 2019 QJE. The file came through the JST site's CDN redirect.",
 "kill": "Y1 fails: the site may never say the trend rule 'worked for a century'. Y2 fails: the site says valuation timing did not beat holding less across 15 countries, 1872-1974, and no valuation sell or buy note is ever shown. JST 1872-1974 counts as spent for yearly timing rules."
}

--- ENTRY 3 (odds about 0.15; the "learn from history" design, fairly paid for) ---
{
 "id": "2026-12-xx-walkforward-family",
 "claim": "Choosing each year, on US stock history alone, the top three of 34 fixed one-sentence buy/sell rules, and holding the average of their shares, beats holding the same asset at the same swing after 0.1% costs, by 2.24 SE in both halves, on (E2) the commodity basket 1938-01 to 1999-12 and (E3) long Treasuries 1951-04 to 1999-12. Each class gets its own verdict.",
 "why": "This answers whether ANY simple trend variant, chosen without hindsight, does better than the one rule the site shows. The walk-forward pays for searching 34 rules: when the best rule in hindsight was best by luck, the chain records the following year's loss. Zakamulin (2014, 2017) and Sullivan-Timmermann-White (1999) find such gains mostly vanish after costs and snooping checks.",
 "data": "Selection, on seen data only: French US market (Mkt-RF+RF)/100, rule histories from 1927-07, picks for each year 1938 to 1999 using months up to the previous December. Exam: the same E2 and E3 series, windows, excluded months and halves as entry 1. Signal indexes for E2 and E3 start at 1926-07; there is no pre-1926 warm-up. E1 (foreign stocks) is reported only: too few months, with a smallest detectable dSR of about 0.55.",
 "test": "The rule family R00-R33 is exactly as in the walk-forward design:\n- R00: always in.\n- In if the index is above its n-month average, n = 3, 4, 5, 6, 8, 10, 12 (n = 10 is the site's rule).\n- Time-series momentum: in if the last k months beat T-bills, k = 1, 3, 6, 9, 12.\n- Moving-average crossovers: (2,10), (3,10), (3,12), (6,12).\n- A band of 1%, 2%, 3% or 5% around the ten-month line.\n- Drawdown exit at 10%, 15% or 20%, with ten-month re-entry.\n- Volatility share over 6 or 12 months, with the target taken from the median since 1926-07.\n- The two products (R26, R27), AND/OR combinations, two vote shares, and two two-month confirmations.\nScore: annualised SR after 0.1% costs on 1927-07 to December of Y-1. Picks: the top 3; ties go to the lower id. A picked rule without enough history is dropped and the remaining picks are averaged; if none remain, share = 1. Cost is charged on every share change, including when the picks change. The --stage select run writes data/walkforward-picks.json and its sha256. That file is committed before --stage exam, and the exam refuses to run on a hash mismatch. Exam score: the chained strategy's dSR per half against holding the asset. SE as shared, seeds 20261201+2 and +3. Averaging check as in entry 1.",
 "passRule": "PASS per class: dSR >= 2.24 SE in both halves, the checks clear, and 'cost-sensitive' if t < 1.5 at 0.25% cost. WORSE: 2.24 SE below zero in both halves. Otherwise: 'not shown to beat holding at the same swing', with the smallest detectable dSR.",
 "placebo": "1,000 drift-removed stationary-bootstrap paths, mean block 12, seed 777, run through the full pipeline with warm-up, keeping the real picks. Void if more than 7% reach |t| > 2 in a single half, or if more than 1% pass the both-halves bar.",
 "mustAlsoReport": "- Before any exam return: the picks per year, how often the picks changed, and how often each rule was picked.\n- With the results: R06 alone, the single best rule, an own-class selector, and costs of 0% and 0.25% (all reported only).\n- On the US pool only, as diagnostics: Hansen SPA, White's Reality Check and the Deflated Sharpe Ratio with N = 34.\n- Time in cash and switches.\n- Statements: the family and asset classes were chosen knowing Hurst-Ooi-Pedersen and Levine et al. A pass covers an equal-weight commodity basket like DBC and long Treasuries like TLT, not IEF, stocks or gold.",
 "kill": "No class passes: the site says 'choosing each year among 34 simple buy/sell rules by their US record was tested on commodities 1938-1999 and long Treasuries 1951-1999 and did not beat holding the same asset at the same swing'. No lookback, band, stop or volatility variant of the trend rule may be registered on these classes again unless it uses data that is truly new."
}

How many things are searched:
- Entry 1: one rule, three classes.
- Entry 2: two rules, with lag versions co-deciding.
- Entry 3: 34 rules, searched only inside seen US data and paid for by the walk-forward chain. Each class's exam sees one strategy.
- Commodities and Treasuries are each looked at twice (entries 1 and 3), which is why their bar is 2.24.
- Holm-adjusted figures are printed for everything.

======================================================================
3. HOW A PASS REACHES THE SITE
======================================================================
Files: src/lib/holdings.ts (sellCall); src/components/action-board.tsx (line 39 header, lines 58 and 100 badges, line 131 paragraph); src/lib/sell-tests.ts ('what was tried'); src/lib/portfolio.ts and src/lib/portfolio.functions.ts (entry 3 only); new results files src/lib/fresh-markets-results.ts, src/lib/century-trend-results.ts and src/lib/walkforward-results.ts; src/lib/changelog.ts. Every {braced} value is generated from the results file. Every line cites its register id.

ENTRY 1
- PASS on E1:
  - The EFA card replaces the matched label with: "Tested on 20 developed foreign stock markets this site had never used (1976-1990), the ten-month rule earned more per unit of swing than holding a smaller amount of the same markets: {gap}% a year at the same swing (t {t1} and {t2} in the two halves). Register 2026-12-xx-ten-month-fresh-markets."
  - SPY, IWM and VNQ keep the US label and add: "On 20 foreign markets (1976-1990) it did beat holding less; on US stocks (1927-2025) that could not be shown."
  - EEM adds: "Tested on developed markets, not emerging ones."
  - Line 131 drops "not as an edge" for EFA only.
- PASS on E2 or E3: the same sentence for DBC ("an equal-weight commodity basket like DBC") or TLT ("long Treasuries like TLT"; IEF gets "shown by extension: IEF is a shorter bond").
- NOT SHOWN on a class (the expected outcome):
  - Badges at lines 58 and 100 read "Rule: in" / "Rule: out".
  - The sellCall headline becomes "The ten-month rule's reading is out of {symbol}" (no "this is a sell").
  - The label line becomes: "On a hundred years of US stocks and on {N} {foreign markets / years of commodities / years of Treasuries} it had never seen, this rule could not be told apart from simply holding less; a gain smaller than {X}% a year could not have been detected."
  - The line 131 paragraph says the same.
- BELOW on a class: that class's funds get sellCall state "none" with: "No tested rule says when to sell {symbol}. The ten-month rule was tested on {class, years} it had never seen and did worse than holding a smaller amount of the same market." No badge or exit level is shown for those funds, and the line 39 header counts only the funds still covered. For stock funds, the sentence adds: "This was measured on foreign markets and is applied here to US funds."

ENTRY 2
- PASS on Y1: the line 131 paragraph and the stock-fund common lines gain: "A yearly cousin of this rule (hold a country's stocks only after a year that beat cash) did better than holding less stock in {N} of 15 countries, 1872-1974. It checks once a year, so it says nothing about the month-end check." The words "held widely" appear only if that condition passed.
- PASS on Y2: a board header background line: "US stocks' dividend yield is {above/below} its 20-year middle value. Across 15 countries, 1872-1974, holding only when it was at or above that middle beat holding less. This is a yearly reading and never a sell signal." The live yield comes from SPY adjclose versus close, from Yahoo period1=0.
- FAIL: sell-tests.ts gains one 'tried' line per rule. Nothing else changes.

ENTRY 3
- PASS on a class: the board for DBC and/or TLT reads: "This year's rules (chosen from 34 fixed rules by their record on US stocks through last December): {three sentences}. Together they say hold {X}%. Tested on {class} it never saw: beat holding the same fund at the same swing by {Y}% a year (t {a}, {b})."
- sellCall gains a 'walkforward' branch: the current share, then the month-end price at which each picked in/out rule would switch, then the check date. Volatility-share rules show only the share, never a flip price.
- portfolioNow() fetches the fund's full monthly history (period1=0) for these funds, and pickRules(year) reads data/walkforward-picks.json, re-selected each January.
- FAIL or WORSE: the kill sentence goes into sell-tests.ts and the research page. Nothing changes in the tracker.

All wording stays "what one tested rule says". It is never advice, and no trade is placed.

======================================================================
4. THE BUILD PLAN
======================================================================
Order for every entry: the register entry is written and committed first; then the script is built and checked on synthetic random-walk data, where dSR must come out near zero; only then is the real exam run.

To let the three scripts be built in parallel, each one is self-contained. Readers are COPIED, not shared, so no two builders touch the same file. The xlsx reader, the .Dat parser and pq.mjs are in /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/tools/ and /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/hw/tools/. That folder can be wiped, so copy them now.

1. scripts/backtest-fresh-markets.mjs
   - Inputs: history-world-french-F-F_International_Countries.zip, history-us-french-F-F_Research_Data_Factors.zip, history-world-aqr-Commodities-for-the-Long-Run-Index-Level-Data-Monthly.xlsx, history-pred-goyal-welch-2024-monthly.csv, and src/lib/matched-risk-results.ts for the reproduction check.
   - Outputs: src/lib/fresh-markets-results.ts.
   - Run time: about 1-3 minutes.
2. scripts/backtest-century-trend.mjs
   - Inputs: history-world-jst-JSTdatasetR6.xlsx.
   - Outputs: src/lib/century-trend-results.ts.
   - Run time: under 1 minute.
   - Blocked until the owner accepts the JST redirect copy.
3. scripts/backtest-walkforward.mjs
   - Runs as --stage select, then --stage exam.
   - Inputs: the French factors zip, the AQR commodities xlsx and the GW CSV.
   - Outputs: data/walkforward-picks.json (committed with its sha256 before the exam stage), then src/lib/walkforward-results.ts.
   - Run time: about 5-10 minutes (1,000 placebo pipelines).

Builders must NOT:
- download anything or swap in a newer vintage of any file;
- touch, re-run or read inputs from the six running tests (below-line-swing, flip-chance, volshare, cut-winners, deep-break, trend-age);
- edit register.json after the run, or change any setting after the first run;
- run a script on real data before its synthetic check passes;
- promote a reported-only variant;
- use Yahoo, Shiller, gold or the datahub series in a deciding arm;
- write site wording by hand.
In this run, also no git, npm test, build or server, per the run's limits.

======================================================================
5. WHAT THIS CANNOT DO
======================================================================
- It cannot pick single stocks. No free history of single stocks includes dead companies, so any single-stock rule would be scored on survivors and look better than it was. Every earlier stock-picking test here (backtest, screens, volume, factors, french since 2001, signals) found no edge.
- It cannot call exact tops or bottoms, or say which day to act. Turn of the month has faded since 2006, and every daily stop and pullback rule failed. Even a passed rule is checked once a month and acts after a fall has begun: it was 100% invested in October 1987.
- It cannot give an answer about the owner's own taxes, other holdings or what they can afford to lose. It is not advice.
- It cannot make shared crashes independent. 20 markets falling together in 1973-74 and 1987 are a handful of episodes, not 20 samples. Most likely outcome for each class: "not shown", with a stated smallest detectable gap of roughly 0.2 to 0.5 Sharpe.
- Realistic best case: one or two classes (most plausibly commodities or long Treasuries) pass. A ten-month or walk-forward reading then carries a tested record line on DBC or TLT, worth roughly 0.2 to 0.4 Sharpe a year at the same swing before taxes. On stock funds, the likeliest honest end state is that the ten-month rule is demoted to "a way of holding less", or retired, and the site says plainly that history offered no tested sell signal for stocks beyond holding a smaller amount.

```
