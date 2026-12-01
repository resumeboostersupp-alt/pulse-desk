# Buy and sell rules: research run of 2026-12-01

Written by a thirteen-agent run: three builders and three reviewers for the registered stock tests, three researchers and three skeptics on entries and exits, one judge.

```
FINAL JUDGMENT: Pulse Desk buy and sell research, 2026-12-01
(Read only. Nothing in the repo was edited. I checked the register's shape in research/register.json, which has 16 entries with the fields id, registered, planItem, claim, why, data, test, passRule, mustAlsoReport and kill. I also checked action-board.tsx line 131 and holdings.ts lines 14-17.)

======================================================================
1. WHAT THE THREE REGISTERED TESTS FOUND (using the reviewers' final figures)
======================================================================

Turn of the month (2026-12-01-turn-of-month): NO PASS, and the kill clause applies.
From 1926 to 2005, the last trading day of a month and the first three of the next beat the month's other days by a wide margin: +15.2 basis points a day (t 7.34) for 1926-1987 and +12.9 (t 3.22) for 1988-2005. In 2006-2025 the gap was -0.3bp (t -0.08). That period could have detected a gap about half the original size, so this is a measured fade, not a test too weak to see anything. Holding stocks only in that window and T-bills otherwise made 2.7% a year in 2006-2025, against 11.2% for simply holding.
What it means for buy and sell calls: there is no tested reason to time a purchase or a sale within the month. When the month-end rule changes its reading, the site's record assumes the switch at that close. The owner can only act at the next session, and nothing is gained by waiting for any particular day. The site should say this effect "has faded since it was published".

Ten-month rule against a matched-risk holding (2026-12-01-derisking-matched-risk): NO PASS.
The rule's worst fall was smaller than that of a stock-plus-T-bill mix with the same average swing: 43% against 65% in 1927-1975, and 24.5% against 40.8% in 1976-2025. But each half has only about five big crashes, so neither gap clears the bar (t 1.63 and 1.84; 2 is needed in both). On the Ulcer index the rule was no better (t 0.07 and 0.64). In October 1987 it was 100% invested. The volatility-scaled share (stock share = the smaller of 1 and the typical swing divided by last month's swing) did clear the worst-fall bar (t 2.63 and 2.27). It did not beat the matched holding on the Ulcer index (t 0.15 and 1.06), which the register also names in its deciding score, and it was tested on one series only. So it is not a proven improvement.
What it means: the ten-month rule stays the only rule the tracker may attach. Every card must now carry the kill label: "same as a smaller stock holding". The site may no longer say the rule "protects" or "cut the worst fall from a third to a tenth" without that label. The volatility share cannot be shown to the owner until it passes a repeat (part 2, test 3).

Steadiest tenth of US stocks (2026-12-01-lowvar-alpha): NO PASS.
Extra return beyond market exposure: t 0.92 in 1963-1994 and t 1.98 in 1994-2025. Return per unit of risk against the market: t 0.49 and 0.60. These stocks swung less and earned less, roughly in proportion. Label: "no extra return; risk not shown".
What it means: this gives no buy signal for "low-volatility" stocks or funds, and it changes nothing in the sell logic. It belongs on the list of things tried.

Net effect: no test today added a buy or sell rule. The ten-month month-end rule remains the only rule a holding can be tracked against, and it must now be described as a risk rule whose benefit has not been shown to beat simply holding less stock.

======================================================================
2. RANKED TESTS WORTH REGISTERING NEXT (best first; at most six)
======================================================================
Counting: the register holds 28-36 (short-horizon signals), 37 (turn of month), 38-39 (matched risk, two rules) and 40 (low variance). These entries are about tests 41-49 on stock and fund rules, and each entry must state its numbers. Where a test gives the smallest detectable effect, the script prints it from memoryless placebo paths before it computes the real comparison.
Shared data for all six (free, no key, already reachable): Kenneth French library at mba.tuck.dartmouth.edu (49_Industry_Portfolios_daily and monthly, which no repo script has read yet; F-F_Research_Data_Factors daily and monthly; Portfolios_Formed_on_ME). Yahoo v8 chart adjusted daily closes with period1=0 for the nine funds (common days from 2008-03-13) and the twelve R2 funds. Reuse the zip reader and cache from backtest-matched-risk.mjs. If any host answers 429 or a bot challenge, stop.
A caution that every entry must repeat: the French US-market monthly series has already been read for direction, for after-exit returns and for matched risk. The 49 industries are largely that same market, so they repeat it rather than give new evidence for those questions.

--- #1 (pass odds about 0.85): what the "out" state means ---
{
 "id": "2026-12-xx-below-line-swing",
 "registered": "2026-12-xx",
 "claim": "In the month after a month-end close below the ten-month line, the daily swing is larger than in the month after a close above it, by 2 SE in both halves, on the nine funds plus the twelve R2 funds and on the 49 US industries.",
 "why": "The tracker must say what history shows after the rule's reading turns out, and must not let 'out' be read as 'it will fall'. Volatility clustering and the leverage effect (Black 1976; Christie 1982) predict higher swing. The repo's direction results predict no clear return gap. The trend rule's protection already failed the matched-risk test, so the sentence must not claim protection. Test 41.",
 "data": "Yahoo adjusted daily closes for the nine funds and the twelve R2 funds (BIL as cash). French 49 industries daily, value-weighted, from 1926-07, with French daily RF. An industry is used only from its first month with no -99.99 value. The number of industries in each half is reported.",
 "test": "Unit: series-month. State: above or below the line at the previous month-end, where the line is the average of the last 10 month-end closes, current close included, as in compare-fund-trend.mjs line 55. Score: log of the next month's realised daily standard deviation, below-state minus above-state, averaged across series within each calendar month. SE from monthly sums with a 1-month Newey-West lag. Halves by the middle month, separately for the fund sample (deciding together with the industries) and for the industries.",
 "passRule": "PASS: below-state swing is higher by 2 SE in both halves in the funds AND in the industries. Otherwise: 'no clear swing difference'.",
 "mustAlsoReport": "The next 1, 3 and 12-month return over T-bills, below against above, with SE and smallest detectable gap. The 12-month figure uses Newey-West with 11 lags and also non-overlapping exits only. The worst-5% month in each state. The count of distinct calendar months with an exit per half. That the industries are not independent of the US-market series already read for direction. That there are about 85 fund exits per half, clustered in a few crises.",
 "kill": "Fail: the out-state card shows no swing sentence, only 'after past outs, the average return that followed was not clearly different'."
}

--- #2 (pass odds about 0.5): chance the next check turns the reading out ---
Before this, as arithmetic and not a research claim: the level that decides the next check is exact. At the next month end the rule stays in if that close is above L, where L is the average of the last nine finished month-end adjusted closes. Ship that with a random-path unit test of the identity.
{
 "id": "2026-12-xx-check-flip-chance",
 "registered": "2026-12-xx",
 "claim": "For a series the ten-month rule holds, the chance that the next month-end check turns its reading out, worked out with nothing fitted from distance to L and recent swing, p = NormalCDF( ln(L/P_now) / (s60 x sqrt(sessions left)) ), forecasts the outcome better than the past flip rate for the same distance band, by 2 SE in both halves, and is calibrated.",
 "why": "The tracker's daily question is how close a holding is to the rule's exit. A distance-only yardstick isolates what scaling by swing adds; a base rate that ignored distance would lose to almost anything. Test 42.",
 "data": "Main sample: French 49 industries daily, 1926-07 to 2025-12. Repeat: the nine funds plus the twelve R2 funds, Yahoo adjusted closes.",
 "test": "Score every session of every held series-month. Outcome: the check at that month end turns the reading out. Yardstick: the flip rate in five fixed distance bands (0-1%, 1-2%, 2-4%, 4-8%, 8%+ above L) and three bands of sessions left, estimated on an expanding window of earlier months only, with no 60-month burn-in. Chances are held between 1% and 99%. Score: log loss of p minus log loss of the yardstick. SE from calendar-month sums, so all series and sessions in a month count as one unit. Calibration: one joint Spiegelhalter z per half and sample, with its power stated.",
 "passRule": "PASS: log-loss gain is 2 SE better than the yardstick in both halves of the industries, the funds point the same way, and the joint calibration test does not reject at 2 SE in any half. Otherwise: no chance is shown.",
 "mustAlsoReport": "The observed flip rate and count per band and half. The smallest detectable log-loss gain. Misses in the top band in Oct 2008 and Mar 2020. That L is exact in adjusted terms only, and that funds with monthly payouts (TLT, IEF, LQD, HYG) move by about one payout in quoted terms.",
 "kill": "Fail: the tracker shows the level, the distance and the raw historical band flip rate with its count, but no forecast chance."
}

--- #3 (pass odds about 0.45 for arm A, about 0.15 for arm B): repeat the volatility share, and stack it on the trend exit ---
{
 "id": "2026-12-xx-volshare-episodes",
 "registered": "2026-12-xx",
 "claim": "Arm A: the volatility-scaled share, unchanged from backtest-matched-risk.mjs, makes falls of 20%+ shallower than a matched-risk holding, averaged over every such fall, on 30 US industries and on Developed ex US, in both halves. Arm B: while the ten-month rule is in, holding the volatility share instead of 100% gives shallower falls than the ten-month rule alone at matched risk. The yardstick is the ten-month rule's own exit.",
 "why": "It is the only rule with a pass, which came on one series, on the worst fall only, and from about 1 to 3 crash episodes per half. Arm B is the only test that could let the tracker show 'keep about X%' on top of the trend reading. Harvey et al. 2018 find little benefit for bonds and commodities. Tests 43 (A) and 44 (B).",
 "data": "French 30_Industry_Portfolios monthly and daily, value-weighted, from 1926-07, with RF. French Developed ex US daily and monthly from 1990-07 as a separate out-of-sample arm (reported, not deciding).",
 "test": "Rule copied exactly: swing = sqrt(sum of squared daily excess returns in the month); target = median of all swings so far; next month's share = min(1, target/swing); cost 0.1% x |change in share|. For each industry and half, find every fall of 20%+ from a high in the yardstick's path. For each such fall, compare the rule's depth with the yardstick's over the same dates. Arm A yardstick: buy-and-hold scaled to the rule's realised swing in that half. Arm B yardstick: the ten-month rule scaled to arm B's realised swing. Deciding figure: the average depth gain over all episodes. SE clustered by the calendar year each episode started, plus a block bootstrap at 36 and 48 months. Placebo: the share pattern shifted 25 years. It must not pass.",
 "passRule": "PASS for each arm separately: average depth gain at 2 SE in both halves (1927-1975, 1976-2025), with at least 40 distinct episode-start years per half, and the placebo not passing. Fewer than 40 start years: 'too few to tell', which decides nothing.",
 "mustAlsoReport": "The episode count and distinct start years per half, before any return is read. The Ulcer index and worst-5% month figures (the earlier placebo reached t -3.09 on worst-5%, so it is reported, not deciding). Return per unit of risk. That a pass covers US stock industries only and cannot be shown on TLT, IEF, GLD or DBC.",
 "kill": "Arm A fails: the site says the one pass did not repeat, and the matched-risk page stops calling the volatility rule a pass. Arm B fails: the tracker never shows a share figure on top of the trend reading."
}

--- #4 (registered direction about 0.5 likely): selling at a +20% gain or after a year, against the ten-month exit and a same-length random sale ---
{
 "id": "2026-12-xx-cut-winners",
 "registered": "2026-12-xx",
 "claim": "For trades opened on a fresh ten-month buy, (P) selling at the first close 20% above the buy price or (T) selling at the first month end 12+ months after the buy, whichever comes before the ten-month exit, did WORSE than a sale at a random time with the same distribution of days before the ten-month exit, by 2 SE in both halves. Registered direction: worse.",
 "why": "The owner's natural question is 'take the profit?' Odean 1998 and Shefrin-Statman 1985 are about individual stocks, not baskets, and are cited as outside evidence only. Against a raw base, cash costs return by construction, so the random same-length sale is the fair yardstick. The ten-month exit is the base both share. This departs from the house rule 'beats its yardstick' and says so: the test exists to give the tracker a tested sentence instead of an opinion. Tests 45 (P) and 46 (T).",
 "data": "French 49 industries daily plus daily RF. Nine funds as reference.",
 "test": "Entry: the next day's close after a month end where the 10-month reading turns in. Base exit: the next day's close after the first later month end below the line. The candidate sells at the next day's close after its trigger, then earns RF until the base exit date. Placebo: 500 seeded random sale dates per trade from the candidate's distribution of 'days before base exit'. Score per trade: candidate log growth minus the placebo mean. SE: block bootstrap over calendar years, with trades assigned to their entry and exit years (two-way). Cost 0.1% per sale.",
 "passRule": "Confirmed 'cutting gains cost return': the candidate is below its placebo by 2 SE in both halves, for P and T separately. Above by 2 SE in both: the surprise is reported and must repeat on size deciles before any use. Otherwise: 'no difference seen'.",
 "mustAlsoReport": "Trade counts and distinct entry years per half. The candidate against the raw ten-month exit. Descriptive only: the share of the base rule's total gain from trades that would have hit +20% or 12 months. That tax is ignored. That baskets are not single stocks.",
 "kill": "No difference: the tracker says selling at +20% or after a year was tested and showed no difference from a random sale of the same length. It does not claim the rule's gains come from long trades."
}

--- #5 (pass odds about 0.07): deep break sells mid-month ---
{
 "id": "2026-12-xx-deep-break-exit",
 "registered": "2026-12-xx",
 "claim": "Run as a continuous strategy with every re-entry, the ten-month rule plus a mid-month sale at the next close after any daily close 5%+ below the current line made shallower falls than the plain ten-month rule at matched risk, in both halves, without a lower return per unit of risk.",
 "why": "It answers the owner's bad-day question ('sell now or wait for month end?'). It is not test B (daily in and out): it sells mid-month only on a deep break and re-buys only on a month-end signal. Priors are against it: Clare et al. 2013 found stop-loss rules on the S&P 500 added no value; fund tests B and C failed. Test 47.",
 "data": "French 49 industries daily plus RF. Size deciles daily as replication. Nine funds as reference.",
 "test": "Per industry, two continuous strategies with 0.1% per switch and RF when out: the base (month-end exit and entry) and the candidate (the base plus the 5% intramonth break). Monthly log-return difference averaged across industries. The candidate is rescaled to the base's realised swing in each half. Score: average depth gain over all 20%+ episodes, as in #3, plus the monthly return difference. SE: calendar-year block bootstrap. Placebo: the same number of mid-month sales on random days with the same time out of stocks. The 5% is fixed and is not tuned.",
 "passRule": "PASS: depth gain at 2 SE in both halves, return per unit of risk not lower by 2 SE, the placebo beaten at 2 SE, the size deciles pointing the same way, and at least 40 distinct market-wide break episodes per half (days where more than a third of industries break, merged within 60 days). Fewer: 'too few to tell'.",
 "mustAlsoReport": "The episode count, the share of trades ended by the break, and the smallest detectable gap. The nine-fund result.",
 "kill": "Fail: the tracker says selling mid-month on a 5% break was tested and did not beat waiting for the month-end check."
}

--- #6 (pass odds about 0.12): fresh buy or late buy ---
{
 "id": "2026-12-xx-trend-age",
 "registered": "2026-12-xx",
 "claim": "Next month's return over T-bills differs between series whose ten-month uptrend started at that month end (age 1) and those in uptrends aged 7+ month ends, in the same direction by 2 SE in both halves, on the 30 US industries.",
 "why": "The owner will usually log a purchase months into an uptrend. The site must say whether that late buy has a different record. A two-sided test, because short-term industry momentum and 12-month momentum point opposite ways. Test 48.",
 "data": "French 30 industries monthly plus RF. Nine funds as reference.",
 "test": "Each industry-month with the reading in is a case. Age = consecutive in month ends. Buckets fixed: 1, 2-6, 7+. Gap = mean(age 1) minus mean(age 7+). SE from calendar-month cross-industry sums. Placebo: 1,000 memoryless paths with each industry's drift and swing; the measure must reach 2 SE on fewer than 5 in 100.",
 "passRule": "PASS: gap 2 SE from zero, same sign, in both halves. Otherwise the wording allowed is 'no difference larger than X% a month was found', where X is the smallest detectable gap per half. Never 'about as well'.",
 "mustAlsoReport": "Reported only: the outcome to the rule's own exit by age; the 2-6 bucket; the agree/disagree split (6 and 12-month readings) for fresh buys; the cost and worst tenth of staging a fresh buy in thirds (0.1% on each purchase). None of these decides anything.",
 "kill": "Fail: a late log says 'buying X months into an uptrend showed no difference larger than Y% a month from buying at its start, and the same exit applies'."
}

Not registered (dropped or folded): the 2% band, the smoothed month-end check, the volatility-scaled trailing stop, confirmed buy, buying in thirds, daily early entry, the ten-month rule on industry and size baskets, and holding through earnings. See part 4.

======================================================================
3. THE TRACKER SPEC (final, buildable today, ten-month rule only)
======================================================================
Scope and rule
- A rule is attached only to the nine funds: SPY IWM EFA EEM VNQ TLT IEF GLD DBC. rule = "trend10" (the ten-month average, checked at month-end closes on adjusted closes, as in compare-fund-trend.mjs line 55). Everything else, including the twelve R2 funds, single stocks and coins, gets rule = "none".
- No test in part 1 changed the rule. Matched-risk added a required label, and turn-of-month removed any reason to time a trade within the month.

Storage
- Browser localStorage, key "pulse-desk-holdings", with a version field v:2. This keeps the page's promise: "kept in this browser only and never sent anywhere". Cap of 40. Each card has a Delete button.
- A server table (with sign-in, owner-only access and a Privacy note) is phase 2, only on the owner's explicit yes.

Fields (Holding v2)
id, symbol, name, kind, addedOn (the old "since", which keeps its meaning), boughtOn (new; YYYY-MM-DD; may be null), paid (the quoted price per share as typed), shares (optional), rule ("trend10" | "none"), ruleRef {script: "compare-fund-trend.mjs", generatedAt}, sold (optional {on, price}).
Migration: parseHoldings turns v1 rows into v2 with addedOn = since and boughtOn = null ("buy date unknown"). since is never reinterpreted.
Form rules: boughtOn cannot be in the future. A weekend or holiday maps to the previous close. A date older than the fetched data minus 10 months is refused with "too early for the data this page reads". To allow this, portfolio.functions.ts fetches with period1 back far enough to reach boughtOn, not range=2y.
stateAtBuy is computed from boughtOn (the reading at the last finished month end before it), not stored.
Entry points: a neutral "Log a purchase" button on every action-board row, and the existing "I hold this" button in market details.

Live numbers (all from portfolioNow() in src/lib/portfolio.functions.ts, Yahoo adjusted closes)
- line: the ten-month average at the last finished month end (as today).
- L (the next check's level): the average of the last nine finished month-end adjusted closes, from a new nextExitLevel() in src/lib/portfolio.ts with a random-path identity unit test. Shown in quoted terms as L x (last close / last adjusted close), always prefixed "about".
- checkOn: the last trading day of this month, plus the sessions left.
- distance: P_now / L - 1, in percent, using the existing RoomBar. No 2% "watch" flag (it was never tested).
- gain: last quoted price / paid - 1, plus dollars if shares is given, labelled "price only; dividends not included". Kept separate from the rule's adjusted figures.
- days held since boughtOn, and the number of month-end checks passed.

Exact sentences, rule = trend10 (each headline starts with the rule; none says "buy" or "sell")
 S1 Reading in, today above L: "The ten-month rule is in [SYM]. Its next check is the [date] close: it stays in if that close is above about [L] (today [x]% above)."
 S2 Reading in, today below L before month end: "The ten-month rule is in [SYM] until its [date] check. Today's close is [x]% below about [L], the level that check uses. If the month ends below it, the rule's reading turns out."
 S3 Reading out at a month end since the buy: "The ten-month rule's [date] check closed at [P], below its line of [line]. The rule's reading is out from that close. Its record assumes the switch at that close; a person can act only at the next session." (If the owner logs a purchase on a month-end day that is already out, S3 shows at once. The form says this.)
 S4 Bought while the reading was out: "Bought while the ten-month rule was out of [SYM]. The tested rule would be in cash now. At its [date] check it is in only if that close is above about [L]."
 S5 Buy date unknown (migrated row): "Buy date not recorded. The ten-month rule is [in/out] of [SYM]." Then S1, S2 or S3's detail lines, with no stateAtBuy.
 S6 Sold (logged): "Sold [date] at [price] (your log). The ten-month rule's reading that day was [in/out]." The card stays as a closed record.
 Always on the face of every trend10 card (not behind a fold):
 - "On 100 years of US data, this rule's smaller falls could not be told apart from simply holding less stock (2026-12-01-derisking-matched-risk)."
 - "The rule has no fixed holding period and cannot say in advance how long this hold will last." Then, once scripts/backtest-holding-spells.mjs exists, the history line: "In past holds on these funds (n = [N], mostly in a few years), [a]% ended within 3 months and [b]% lasted over a year." It is built only from the script output, including when long holds did not carry the gain. A conditional "holds that lasted k months..." line is shown only where n is 20 or more.
 - "The ten-month rule does not use the price you paid."
 - Footer: "This is what one tested rule says about this holding. It knows nothing about your taxes, other holdings, or what you can afford to lose, and it is not advice. The site places no trades."
 - Whole-record figure, only with its basis: "For all nine funds held together, 2008-2026, before trading costs: 5.3% a year against 6.4% for holding all nine." This is the fund-trend-results.ts ma10 row against "always". No worst-fall pair is shown on its own.

Sentences, rule = "none"
Headline: "No tested rule says when to sell [SYM]." The card shows paid, now, gain, days held and the "what was tried" list, which names the registers: momentum 12-1, 1-month reversal, pullback entry, daily 200-day exit, 10% trailing stop, earnings drift and the 8 + 8 OSAP signals, turn of month, matched risk and low variance. The winners-list reading stays only under the label "a lead, not a tested rule". The 5-session order levels stay as "price levels, not a sell rule". The mom12 "Caution" flag is removed for the nine funds and kept for others only as a labelled description. There is no Lo-Remorov sentence and no tax line.

Which script produces which number
- Live reading, line, L, distance, checkOn: portfolioNow() (src/lib/portfolio.functions.ts and portfolio.ts).
- Whole-record ten-month figures: scripts/compare-fund-trend.mjs, writing src/lib/fund-trend-results.ts.
- Failed faster exits (daily, 10% stop, pullback): scripts/backtest-fund-timing.mjs, writing src/lib/fund-timing-results.ts.
- Kill label: scripts/backtest-matched-risk.mjs, writing src/lib/matched-risk-results.ts.
- Turn-of-month "faded" line: scripts/backtest-turn-of-month.mjs, writing src/lib/turn-of-month-results.ts.
- Low-variance line: scripts/backtest-lowvar.mjs, writing src/lib/lowvar-results.ts.
- Hold lengths, survival, distinct exit months, gain share by length (per fund and pooled; adjusted closes, BIL when out, 0.1% per switch): NEW scripts/backtest-holding-spells.mjs, writing src/lib/holding-spells-results.ts. It is descriptive, and no table is shown until it exists. The scratch figures in the proposals (170 holds, 23/23/32/22%) must not go into any copy.
Also in the same change: action-board.tsx line 131 drops "the one rule here that passed its tests" and "cut the worst fall from about a third to about a tenth", and gains the matched-risk label. FundState drops the pullback "dip" use.

How each part-2 test changes the tracker if it passes
 #1 below-line swing: S3 gains "After past month ends below the line, the next month swung about [X] times as much; the average return that followed was [not clearly different / Y lower]."
 #2 flip chance: S1 and S2 gain "Chance this check turns the reading out: about [N]%." If it fails, show the band's raw past rate and count instead.
 #3 Arm A alone: only the matched-risk page wording changes, not the cards. Arm B passes: stock-fund cards (SPY IWM EFA EEM VNQ only) gain "while in, the tested share is about [X]%". The trend reading wins any disagreement.
 #4 confirmed: the cards gain "Selling at +20% or after a year was tested and did worse than a random sale of the same length."
 #5 deep break: S1 and S2 gain a daily line, "the reading also turns out at the next close if a close falls below about [line - 5%]".
 #6 trend age: S4 and late logs gain the age result. If it fails, the "no difference larger than X% a month" wording.

======================================================================
4. UNKNOWN AND REFUTED (one line each)
======================================================================
Unknown:
- Whether the ten-month rule adds anything beyond holding less stock: the gaps were positive but below the bar (t 1.63 and 1.84). Not resolvable on US data alone.
- Whether the volatility share's pass repeats: one series, about 1-3 crash episodes per half, failed on the Ulcer index.
- Any sell rule for single stocks or coins: there is no free daily history that includes failed companies.
- Bond, gold and commodity funds: no long free history, so industry results cannot be carried to TLT, IEF, GLD or DBC.
- How long a given hold will last: only a distribution exists, and the holding-spells script is not yet built.
Refuted or dropped:
- Turn of month: faded since 2006 (t -0.08).
- Low-variance tenth: no extra return (t 0.92 and 1.98; Sharpe t 0.49 and 0.60).
- Daily 200-day check (test B) and 10% trailing stop (test C): failed.
- Pullback or dip entry: withdrawn; not repeated.
- 2% band and smoothed month-end check: trend refinements (refuted list); the paired design could not measure whipsaw.
- Volatility-scaled trailing stop: a cousin of test C; Clare et al. 2013 found no value; too few episodes.
- Confirmed buy (6, 10 and 12-month agreement): a trend refinement; Goulding-Harvey-Mazzoleni points the other way.
- Buying in thirds: near-certain fail by arithmetic; kept only as a reported figure inside #6.
- Daily early entry: the gain is smaller than the noise; Zakamulin's forward tests favour monthly.
- Ten-month rule on 49 industries and size baskets against matched risk: its precondition failed; a forking-paths rescue.
- Holding through earnings: needs EDGAR with a contact address (barred); the US premium has probably faded.
- Still on the refuted list: dual momentum, Sell in May, Monday effect, overnight returns, credit and yield-curve switches, pre-FOMC drift, momentum-crash management, value and quality tilts, earnings drift, 12-1 momentum and 1-month reversal since 2001.
```
