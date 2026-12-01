# Tests worth registering next (research run of 2026-12-01)

Written by a nine-agent research run: four researchers, four skeptics, one judge. Entries marked 2026-12-xx are drafts, not registered, unless research/register.json holds them.

```
PULSE DESK: WHICH TESTS TO REGISTER NEXT (final judgement)

How I worked: I read research/register.json (12 entries; I copied their field shape) and checked the main code claims myself. These were confirmed in the repo, which I did not change:
- bets.server.ts:392 and :430. A pair whose dates differ gets no profit check in either direction.
- gap-math.ts:96-99. The date check compares the LAST date in each rules text.
- migrations/0005_bet_marks.sql. A mark stores only the day, with no time, no event id, no ask size and no fee.
- The 2026-12-01-cheap-yes-forward entry. It scores "the last mark at least one day before its close" and says "No exchange fee is taken off".
- bets.ts:103. kalshiFee has no round-up to the cent and no series fee multiplier. The cross-exchange pair check rounds up (gap-math.ts:17), but the ladder fee (bets.server.ts:568) and line 799 use the unrounded formula.

Ranking rule: (revised chance of passing) x (accuracy or money gained if it passes) / (effort). Two repairs come first. Both are cheap, and every later money claim depends on them.

=====================================================================
RANKED LIST (best first)
=====================================================================

1. REPAIR THE FORWARD LEDGER (it replaces 2026-12-01-cheap-yes-forward)
Chance it passes: about 12%. But it is the only design that can ever show money at prices you could really buy at, and it costs very little. Effort: small (one migration, a change to markBets, one scorer script).
{
 "id": "2026-12-xx-forward-ledger",
 "claim": "A rule fixed in advance, written down at the moment of decision with the real asking price, the size available at that price and the fee at that time, makes money after costs on settled bets.",
 "why": "The registered 2026-12-01-cheap-yes-forward cannot answer its own question. (1) Its choice of bets depends on the result: it scores 'the last mark at least one day before its close'. A 'by date X' bet that comes true early is scored at its price before the surprise, while the same bet resolving 'no' runs to its deadline and sinks below 2 cents, where it is excluded. That over-counts 'yes'. (2) bet_marks has no time of day, no ask size and no fee rate. Its event_id can be joined from the bets table only while that row survives. (3) No fee is taken off. (4) With a true 3-point edge at about 12-cent prices, the chance of reaching 3 standard errors at 300 bets is about 6%, so the test almost certainly ends 'inconclusive'. A running test that may be checked daily, without the usual penalty for peeking (an 'e-value' test: Waudby-Smith and Ramdas 2023), stops as soon as the evidence is enough either way.",
 "data": "The site's own collector, new rows only (old marks are never edited). Add these columns: mark time, event_id, series, best ask and the size within 1 cent of it, best bid and its size, the fee rate and series fee multiplier read at that moment, the scheduled close as it stood that day, and can_close_early. Results come from the existing gradeBets.",
 "test": "Entry rule, fixed in this entry: the FIRST mark at which a bet is priced 2-20 in 100 at the ask and its scheduled close (as recorded at that mark) is 1-7 days away. Buy 'yes' at the ask. Kalshi fee = ceil(100 x multiplier x 0.07 x p x (1-p) x contracts)/100 for a 20-contract order; Polymarket fee from the fee rate recorded. One entry per bet. Every bet of one series closing on the same day counts as ONE unit, because they move together. Result per unit = the summed profit or loss per $1 staked. Test wealth = the product over settled units of (1 + lambda_i x result_i), with lambda_i set from units that have already settled only (fixed formula: the running mean divided by the running variance, capped at 0.5). Each exchange is scored separately. Second score, decided now and never used as the pass rule: the price movement after entry, meaning the middle of the quote 1 hour before close minus the entry ask.",
 "passRule": "USABLE on an exchange: wealth reaches 100 AND has been above 10 in both calendar halves of the run so far. STOP for nothing found: the running upper 95% bound on the average result falls below zero after fees. Until then the tally is shown as 'filling in' and decides nothing. This is an amendment to the house rule of 2 standard errors in both halves; the amendment is stated here.",
 "mustAlsoReport": "Number of units and bets. Average ask, fee and ask size. How often bets came true against the ask. That old marks were scored under the superseded entry and why it was superseded.",
 "kill": "A stop for nothing found: the site says buying cheap 'yes' at real prices after fees did not pay."
}
Fold-in: if item 3 passes, its maker-side rule becomes a second entry rule in this same ledger ('would a resting no-bid at X have been filled, and what did it earn').

2. DIRECTION-AWARE CHECK OF PAIRS WITH DIFFERENT DATES (a correctness fix to the live "provably wrong" list)
Chance it passes the money bar: about 10%. Effort: small. Not a forecast. It removes a false gap in the list: safe pairs are thrown away today.
{
 "id": "2026-12-xx-dated-pairs",
 "claim": "Some matched Kalshi-Polymarket pairs differ only in their deadline, and the earlier-deadline question is priced higher than the later one by more than both fees. Buying 'yes' on the later date and 'no' on the earlier date then pays at least $1 in every outcome.",
 "why": "bets.server.ts:430 (`walk = gap > 0 && !pair.differs ? ...`) drops differing-date pairs in BOTH directions, but one direction cannot lose. Three things must change first. rulesDiffer (gap-math.ts:96) takes the LAST date anywhere in the rules, which on Kalshi is often an expiry date rather than the deadline. The 'ways' map (bets.server.ts ~402) keeps only one direction per pair. The ladder fee at bets.server.ts:568 does not round up and ignores the fee multiplier.",
 "data": "Live: the existing bets table, checkLive rules text and gap_log, with a new gap_log kind 'dated'.",
 "test": "Arithmetic, not a forecast. A pair qualifies only if both rules texts are identical apart from a 'by/before <date>' clause, read from that clause and not from the last date in the text. The safe direction is checked explicitly: 'yes' on the later date at its ask and 'no' on the earlier date at 1 minus its bid. Costs: Kalshi fee rounded up per order with the series multiplier, plus the Polymarket rate. Profit after fees is compared with T-bill interest (cashEarned) to the LATER close.",
 "passRule": "No pass or fail. The weekly report gives the number of qualifying pairs, how many pay after fees and how many beat cash, split into the first and second 4 weeks. A pair is shown as 'provably wrong' only if both texts match apart from the deadline.",
 "mustAlsoReport": "Pairs rejected because their texts differ in more than the date. That buying both sides needs two funded accounts. That US persons are restricted on Polymarket's international venue. That money is locked until the later date.",
 "kill": "If none beats cash in 8 weeks, the page says so and the check stays a correctness check only."
}
Dropped from it: 'wins the presidency must be below wins the nomination'. It is not a strict implication: a candidate can be replaced or run independently, and timing can differ.

3. KALSHI LONGSHOTS AT REAL FILL PRICES: accuracy (A) and resting-'no' maker returns (B)
Chance: about 30% for A, about 20% for B. This is the most informative test on the exchange side, and B is the only money path whose cost hurdle is near zero. Effort: medium. It NEEDS THE OWNER'S EXPLICIT YES to download Becker's 36 GB archive (s3.jbecker.dev/data.tar.zst; HEAD 200, 2026-02-05). Do not page the Kalshi API instead.
{
 "id": "2026-12-xx-kalshi-longshot-fills",
 "claim": "(A) On Kalshi, 'yes' contracts filled at 2-15 cents came true less often than their fill price. (B) A resting 'no' order filled at 85-98 cents, the other side of those fills, earned more than zero after the maker fee. Both are measured on fixed-schedule series.",
 "why": "Bürgi, Deng and Whelan (2021 to April 2025; 46,282 contracts in 12,403 events) find a favourite-longshot lean on Kalshi: cheap contracts come true less often than their price says. They also find a large transfer from takers (people who take a standing price) to makers (people who leave a resting order). The site's own Kalshi tests covered one day (bets-backtest.ts from/to 2026-11-30), so they say nothing about this. Recorded fills are prices someone actually paid, and their outcomes already include being filled at bad moments.",
 "data": "Becker archive, Kalshi trades (taker_side, yes_price, count, created_time) joined to markets (event_ticker, result, close_time); schema confirmed in docs/SCHEMAS.md. The archive has no scheduled-close field, so the test is limited to series whose close is fixed by their rules: daily weather highs, daily and weekly crypto closes, scheduled economic releases. Fees come from a dated table of Kalshi's published fee schedule, written into this entry before any data is read, using the higher fee wherever a date is uncertain.",
 "test": "Unit: a fill at least 24 hours before the fixed close. A: every 'yes' fill at 2-15 cents; score = outcome minus fill price. B: taker_side='yes' fills at 2-15 cents, scored as a resting 'no' at 100 minus that price. Return per $ = (payout - cost - maker fee)/cost. At most 5 fills per market, each event weighted equally. Standard error grouped by series and calendar day. Halves: up to 2025-04-30 (the paper's own sample) and 2025-05-01 to the archive's end (fresh data). Placebo: random side must not pass. Taker-'no' fills at 85-98 are reported separately as the taker version.",
 "passRule": "PASS for A or B: 2 SE in the right direction in both halves, AND the post-April-2025 half alone split in two passes at 2 SE in each, because it is the only data after publication. Otherwise: no usable lean.",
 "mustAlsoReport": "Results by category, for reference. Historical volume at these prices, as an upper bound on capacity, since the fill rate itself is never observed. That a newcomer's resting order sits at the back of the queue and gets worse fills than these. That one wrong 95-cent favourite wipes out about 19 wins. That the archive ends around January 2026.",
 "kill": "If B fails in the post-2025 half, the site stops implying that resting orders on favourites pay."
}
Polymarket version: do not register it with the site's old sign. If the owner wants it, use the Hugging Face SII-WANGZJ trades. Register the published direction (longshots priced too high), use a 3-SE bar, use only families whose end date is fixed by rule, take the close as the time of the last on-chain fill, and filter out self-trades. Chance about 10%.

4. KALSHI S&P 500 DAILY QUESTIONS AGAINST THE OPTIONS MARKET'S IMPLIED SWING (VIX1D / VIX9D)
Chance: about 10%. Of the ideas here, it most directly answers "beat the exchange price", and a pass has a path to money. Effort: medium. Before registering, read ONE settled S&P market's candles to confirm the field exists and how far back the daily questions go. Stop if any 429 or challenge appears.
{
 "id": "2026-12-xx-index-vs-options",
 "claim": "For Kalshi's daily S&P 500 above/below and range questions, a chance computed from the previous close and Cboe's VIX1D (VIX9D before 2022-05) beats Kalshi's mid-quote at the same moment, in both halves.",
 "why": "The options market is the deepest public forecast of the index's next-day swing. The exchange's retail ladder is where tails are most likely mispriced. Different from the failed price corrections: the input is an outside price for the same day, not a pattern fitted to past outcomes.",
 "data": "Cboe VIX1D (daily from 2022-05-13) and VIX9D (from 2011) CSVs, no key (one request each confirmed by the reviewer). Yahoo ^GSPC daily closes. Kalshi S&P daily markets with hourly candles: /historical endpoints for markets settled before 2026-10-02.",
 "test": "Forecast time: the market close the day before settlement, because the free VIX1D file has closes only. Width = VIX1D/100 x sqrt(1/252) x k. The shape is fat-tailed: past daily S&P log returns divided by the VIX1D (or VIX9D) of the day before, taken only from data before the first Kalshi question scored. k is fitted on that same earlier window. Kalshi price: the mid of the hourly candle ending at that close, with rungs wider than 10 cents dropped and counted. Score per settlement day: summed log loss over rungs, with every chance held between 0.5 and 99.5, model minus Kalshi. Brier score also reported. Standard error with a one-day lag allowance. Halves by date.",
 "passRule": "PASS: the model is better by 2 SE in both halves with at least 40 settlement days in each. Abort without scoring if either half has fewer than 40 days that have a two-sided quote.",
 "mustAlsoReport": "Where the model and Kalshi differ by more than Kalshi's fee (rounded up per order, with the series multiplier) plus half the spread, how those rungs paid. The reverse result if Kalshi wins. That market makers probably price off the same options.",
 "kill": "Fail: the site says the exchange price already contains what the options market knows."
}
The Bitcoin/Deribit idea is the same design. Run it second, only if this one passes, with the reviewer's fixes: a fat-tailed bootstrap, an hour-of-day scale, and a floor of 0.5%.

5. TURN OF THE MONTH, WITH THE HALVES SET BEFORE AND AFTER PUBLICATION
Chance: about 40%. Effort: half a day. Small value: an accuracy fact for the stock section, and a possible timing aid for the trend rule's month-end switches.
{
 "id": "2026-12-xx-turn-of-month",
 "claim": "US stocks earned more per day from the last trading day of a month through the third day of the next month than on the month's other days, before and after the effect was published, and again after the best-known study's sample ended.",
 "why": "Ariel 1987 and Lakonishok-Smidt 1988 published it. McConnell-Xu 2008 confirmed it for 1926-2005. Etula and others (RFS 2020) give a mechanism: institutions need cash for month-end payments. Nothing in the register tests a calendar effect.",
 "data": "Kenneth French daily Mkt-RF and RF from 1926-07 (HEAD 200 checked). SPY from 1993 for reference.",
 "test": "Window fixed now, counted in trading days: day -1 to day +3. Per month: average daily excess return inside the window minus the average on the month's other days. Months are the unit. Three periods: 1926-07 to 1987-12, 1988-01 to 2005-12, 2006-01 to 2025-12.",
 "passRule": "PASS: above zero by 2 SE in all three periods. Money version, also registered now: hold only in the window (T-bills otherwise), after 0.05% per round trip, against buy-and-hold on return per unit of risk; reported, not the pass rule.",
 "mustAlsoReport": "Etula's day -8 to -4 window. Saturday trading before 1952. That holding only in the window gives a lower total return and short-term tax.",
 "kill": "Fail in 2006-2025: the site says the effect has faded since it was published."
}

6. THE KEPT TREND RULE (AND VOLATILITY-MANAGED EXPOSURE) AGAINST A STOCK HOLDING OF THE SAME RISK, OVER 100 YEARS
Chance: about 30% for the trend rule, about 12% for volatility management. Effort: half a day to one day, in one script. Value: trust in the site's only 'passed' label.
{
 "id": "2026-12-xx-derisking-matched-risk",
 "claim": "Holding US stocks only while above their 10-month average (T-bills otherwise) made the worst fall from a high smaller than buy-and-hold scaled down to the same average swing, in both 1927-1975 and 1976-2025. A second rule (stock share = min(1, target swing / last month's swing)) is scored the same way.",
 "why": "compare-fund-trend.mjs line 127 marks the rule 'robust' by comparing single worst falls, with no standard error. The rule is invested only about 62% of the time, so part of its smaller fall comes from simply holding less. Its 'ratio' (line 95) does not subtract T-bills. Volatility management (Moreira-Muir 2017) has the same question to answer. Cederburg and others (2020) and Liu-Tang-Zhou find that much of its published gain needs borrowing and hindsight.",
 "data": "French monthly and daily Mkt-RF + RF from 1926 (a total-return index), no key.",
 "test": "Both rules exactly as fixed here, with a 0.1% switching cost. For volatility management, the target is the median of all past monthly swings up to that month (no hindsight), capped at 1. Deciding score: worst fall from a high (and the Ulcer index), rule against buy-and-hold scaled by a constant to the same realised swing in that half. Standard error from a bootstrap that resamples 24-month blocks. Reported: monthly worst-5% average, risk-adjusted return difference, each rule against the other, and the smallest gain each half could have detected.",
 "passRule": "PASS (risk only): a smaller worst fall by 2 SE in both halves. Otherwise: the rule's protection cannot be told apart from holding less stock.",
 "mustAlsoReport": "That this tests one US series, not the nine funds the page shows. That the 10-month rule was fully invested in October 1987. That there are only 5-10 bear markets per half.",
 "kill": "Fail: the page stops implying the trend rule adds anything beyond holding less stock, and shows 'same as a smaller stock holding'."
}

7. THE COST OF LOCKED MONEY ON LONG-DATED POLYMARKET POLITICS QUESTIONS (nothing fitted)
Chance: about 15%. Effort: medium. Accuracy only: the gap it would show is the cost of tied-up money, not a free edge.
{
 "id": "2026-12-xx-long-horizon-carry",
 "claim": "Thirty days before a Polymarket politics question's original end date, the price corrected for the T-bill interest lost by locking money until settlement predicts the outcome better than the raw price.",
 "why": "Every price correction in the register was made 24 hours before close. Gebele and Matthes argue that most of the long-horizon calibration gap is the cost of locked money, which gives a correction with nothing to fit. Le's horizon slopes are NOT borrowed: they are weighted by trade, and they conflict with this repo's own 24-hour fit (Le 1.48 against the repo's 0.775).",
 "data": "Polymarket gamma closed markets with a politics tag, and clob prices-history (interval=max, fidelity=1440), 2023 onward.",
 "test": "Each Monday, take every open politics question whose ORIGINAL end date (from the description or question text) is 25-35 days away. Drop questions whose end date was later changed. One market per event (the one with the most trading up to that Monday, from price history, not final volume), and at most 3 per resolution week. Forecast: the price discounted by cashRate over the days to the original end. Score: raw minus corrected log loss. Standard error grouped by resolution week. Halves by snapshot date.",
 "passRule": "PASS: 2 SE in both halves, both with and without every market that resolved on the November 2024 election.",
 "mustAlsoReport": "Brier score. A placebo with the correction reversed. That a pass is the cost of locked money, not money to be made.",
 "kill": "Fail: no horizon correction is shown."
}

8. LOW-VOLATILITY STOCKS SCORED ON RISK-ADJUSTED RETURN
Chance: about 20%. Effort: half a day. Value: it corrects a label that today reads backwards.
{
 "id": "2026-12-xx-lowvar-alpha",
 "claim": "The value-weighted lowest-variance tenth of US stocks earned a return above what its market exposure explains, and a better return per unit of risk than the market, in both 1963-07 to 1994-06 and 1994-07 to 2025-12.",
 "why": "backtest-french.mjs line 126 scores the low-variance tenth on raw return against the average of the ten tenths. The published claim is about the same return with less risk, so that test was built to reject it.",
 "data": "French Portfolios_Formed_on_VAR, RESVAR and BETA, and monthly F-F factors.",
 "test": "Per half, regress the tenth's excess return on Mkt-RF, with a standard error that allows for overlapping months. Co-primary: return per unit of risk against the value-weighted market, with Ledoit-Wolf standard error. State the smallest detectable gain per half (about 3.5% a year).",
 "passRule": "PASS: both measures 2 SE in both halves.",
 "mustAlsoReport": "2001-2025 alone. The RESVAR and BETA tenths, for reference.",
 "kill": "Either way, the label changes from 'no edge' to 'no extra return; risk [passed / not shown]'."
}

Held for later, not ranked: the other exchange's price as the outside forecast. Historical matching across exchanges does not exist; the site's match keys start in November 2026. It can only be a forward test in item 1's ledger once 40 or more settled matched questions exist per half. Expect many months.

Not a test, merge instead: the variance risk premium (VIX is above the swing that follows). It is a known fact. Show it as a reported statistic, with a standard error that allows for about 6 months of overlap. Fold the '0.8 x VIX' forecast into the planned price-drivers volatility test, scored only after 2010 or with a scale fitted on past data only.

=====================================================================
(1) FLAWS FOUND IN EXISTING TESTS (confirmed)
=====================================================================
- 2026-11-30-likelier-side: all Kalshi markets closed on 2026-11-30, and Polymarket's on 11-29 to 11-30 (src/lib/bets-backtest.ts). The two "halves" are hours apart, so it says nothing about calibration in general.
- 2026-12-01-bet-trend-attention: the window is 1-2 days, with 11 Kalshi questions in a half. Treat it as inconclusive. It is not worth re-running.
- 2026-12-01-better-than-price and -polymarket-cheap-yes: too small to detect the effect sought. better-than-price had about a 3% chance of passing even if the lean were real; cheap-yes about 23%. They should read "too few to tell", not "fail". Bet tests should state in advance the smallest effect they could detect, as the stock rows already do with 'needed'.
- 2026-12-01-cheap-yes-forward: the choice of mark depends on the outcome; there is no time, event id, ask size or fee on marks; no fee is taken off; and the power is about 6% at 300 bets. Fixed by item 1.
- Weather crowd and NFL props claims on the page (changelog.ts 225, 285-286): never registered. They cover one month (2026-11-02 to 11-29), treat contracts as independent (backtest-crowd.mjs 131-154), and choose the model source using the same data (line 189). The direction is surely right, but the standard error shown is too small; it should be grouped by city and day.
- compare-fund-trend.mjs: 'robust' (line 127) compares single worst falls with no standard error and no matched-risk yardstick, and 'ratio' (line 95) omits T-bills. Addressed by item 6.
- backtest-french.mjs line 126 and backtest-factors.mjs 'lowvol': the low-risk sorts are scored on raw return; factors also uses survivors only. Addressed by item 8.
- Live gap list: rulesDiffer uses the last date in the text, and both directions of a differing-date pair are dropped (item 2). kalshiFee (bets.ts:103) is used unrounded and without the series multiplier at bets.server.ts:568 and :799, which understates costs for small orders.
- Every Kalshi backtest can reach data from before 2026-10-02 through /historical/markets and /historical/markets/{ticker}/candlesticks. The 'newest four weeks' limit (backtest-crowd.mjs line 98) is avoidable.

=====================================================================
(2) REFUTED: do not propose again
=====================================================================
- Daily gas markets against wholesale prices: only about 36 continuous weeks (from 26MAR26), so it cannot reach 40 per half until about 2028. The weekly-only version gives the model a 7-day-old AAA reading, so its chance is about 3%.
- NFL sportsbook line against the exchange: nflverse fills the lines before kickoff and updates them, so their time is unknown, and no free line with a timestamp exists. Not testable on free data.
- Mortgage-rate ladders (FRM 2021-24): single-strike events, rungs that traded 0-100 contracts in their lifetime, and a series that is dead. Too few quoted events, and nothing to show or trade.
- Late-day weather at 15:00: the only safe forecast is 24-48 hours old, the official climate report differs from METAR readings, and there is almost no money. About 4%.
- Bitcoin/Deribit as a standalone test: thin-tailed design and an unconfirmed count. Run it only as the second arm of item 4 if item 4 passes.
- Lead-lag between exchanges at 15-minute polling: noise in the quotes alone produces the effect, so a pass cannot be read.
- Polymarket liquidity rewards: the score cannot be observed without a real account and real orders, it is not a forecast, and the site places no trades.
- Kalshi maker-versus-taker returns as a 'rule': already published three times on the same Kalshi data. It survives only as item 3B, restricted to fresh post-April-2025 data.
- Beta or category recalibration fitted on the later half and scored on the earlier half: that breaks time order. It is mostly a re-run of the 'stretched' and shrink corrections, and is subsumed by item 3A.
- Pooling and extremising the two exchanges' prices: far too few independent historical pairs, and the prices are nearly identical.
- Fed meetings, CPI/jobs/PCE nowcasts, elections, jobless claims, TSA counts: too few events per half, or halves by time cannot be formed.
- UMA disputes, scheduled-news behaviour, Polymarket maker rebates, Kalshi incentive programmes: too few events, or nothing open to a small account.
- Stock side: dual momentum, trend refinements, earnings drift, credit and yield-curve switches, pre-FOMC drift, Monday effect, Sell in May (weak), overnight returns, value/quality fund tilts, momentum-crash management, and a futures trend rerun (no free roll-adjusted data). Each was already failed, has decayed, or has under 10% odds.

=====================================================================
(3) HOW MUCH MONEY IS REALISTICALLY AT STAKE
=====================================================================
Plainly: little. Even if the best items pass, this is a side income of tens to low hundreds of dollars a month for one person trading their own account. It is not a business. The site itself places no trades, so for the site any pass is an accuracy and trust gain: a labelled "site's chance" beside the exchange price.

Why the ceiling is low:
- Kalshi's taker fee is about 1.75 cents at 50/50 and about 0.6 cents at 90/10. It is rounded up per order, so orders under about 20 contracts pay far more.
- Add half the bid-ask spread on top of the fee.
- Books at the best price on cheap contracts are a few hundred dollars deep.
- The live cross-exchange list found 35 of 59 pairs paying after fees, but only one beat T-bills, by $0.20.

Where money could come from:
- Item 3B (resting 'no' orders on favourites) is the only route whose cost hurdle is near zero. Even there, a newcomer at the back of the queue gets worse fills than the history shows, and one loss costs about 19 wins.
- Item 4 is the only accuracy test with a direct trading path. The likeliest result is a tie, because market makers price off the same options.

What stays unknown:
- Whether any lean survived after April 2025, which is where Kalshi's mix shifted toward sports.
- Real fill rates and queue position for resting orders.
- How far back Kalshi's daily S&P and Bitcoin ladders go.
- The Becker archive's quality: it has not been independently checked.
- Whether the owner can legally use Polymarket's international venue.
- Item 3 needs the owner's explicit yes to download 36 GB.
```
