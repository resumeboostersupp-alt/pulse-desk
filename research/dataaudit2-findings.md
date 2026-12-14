# dataaudit2: numbers, formulas, insights, feeds (phase 1, read-only, 2026-12-13)

Owner, 2026-12-13: "lets continue auditing our data and formulas for any advantages we can get and make sure that
we're producing the right insights ..." and "keep upgrading every stock asset and commodities and kalshi and polymarket
tabs. make it enterprise grade and audit our data". Base: origin/main 47ee708 (the live build, `/api/version`).
Scope: whether every number is right. debug2 owns broken things, uiux7 layout, plainread wording.

## What was read

- Code: market page (ticker-header, desk market blocks, desk-figures, price-chart, indicators.ts, f1 feature
  definitions, conformal ranges, swing V3, dividends, short interest); Commodities (outside/commodities.ts,
  shortages.ts, shortage-grade.ts, commodity-companies*, commodity-overview.ts, CFTC, strategic.ts); Kalshi and
  Polymarket (bets.ts, bet-value.ts, bets-board.ts, bets-strategy.ts, odds.ts, odds.functions.ts, politics-stored.ts,
  best-bets*.ts, props-book-line.ts power de-vig); retention.ts, db-health.ts.
- Formulas recomputed in node/tsx on the repo's fixtures (src/lib/__fixtures__/commodities, spark 2026-12-04) and on
  synthetic series where no stored input reaches this machine (no database key here).
- Live, deployed site only (one tab of the built-in pane): Politics "On both exchanges", Kalshi Events board (fee
  columns), `/api/health?detail=1` (Database block). Kalshi was never contacted from this machine.
- One read of Polymarket's public Gamma API (`events?slug=republican-presidential-nominee-2028`) to settle the RFK pair.

Severity: W wrong number shown; M misleading / stale / claims more than its test; C cosmetic.

## W: wrong numbers

| # | Where | Shown | Should be | Inputs / cause | Stage |
|---|---|---|---|---|---|
| W1 | Politics › On both exchanges, the page's lead sentence "Widest gaps" | Robert F. Kennedy Jr. (2028 Republican nominee): Kalshi <1%, Polymarket **49%**, gap −49 pts, top of the page | Polymarket 0.35% (bid 0.003 / ask 0.004) | Polymarket lists TWO markets named "Robert F. Kennedy Jr." in that event: the live one (bid .003, ask .004, $17.2M traded) and an inactive placeholder (`active:false`, no bid, ask .98, outcomePrices ["0.49","0.51"]). `src/lib/odds.functions.ts` polyPolitics keeps inactive markets and, when the book is wider than 10¢, takes outcomePrices[0] unguarded; both rows go into the field and matchFields sorts the 49% one first. | a |
| W2 | Every index, Treasury-yield and board currency page opened without `k=` (/s/^GSPC, links from My desk, Dividends, Under $10 wide, Commodity companies) | ^GSPC, ^VIX, ^TNX, FTSEMIB.MI, 000001.SS open as kind "equity": stock lead ("When a stock rose 5% or more today…") on a ±5% VIX day, Next earnings, short interest, SEC growth, analysts, options blocks; a "Where prices are heading" stock range written to `estimates` for ^GSPC that can never grade; EURUSD (board id) asks Yahoo for "EURUSD" and 404s | kind "futures" (the site's own list files indexes and yields there, market.functions.ts:278-279) and "fx" for board pairs | `src/lib/market-address.ts:25-31` kindOfSymbol: only =F, =X, -USD recognised | a |
| W3 | Commodities › Who has moved with each commodity: fertiliser (MOS), uranium (URNM), lithium (LIT), rare earths (REMX), helium/neon (LIN) | The measuring series listed as its own link: "beta 1.00 ± 0.00, correlation 1.00", ranked first | not listed (it is the yardstick) | `src/lib/commodity-companies-data.ts` series symbol also in links; `sensRow(S,S,M)` = beta 1, se 0 | a |
| W4 | Commodities › curve line and tightness curve part when the ~12-month contract does not answer | NG "backwardated 173.2% a year" (fixture: Jan27 3.584 vs Feb27 3.132 × 12) | no annualised figure from one seasonal month-to-month spread | `src/lib/shortages.ts:178` rollYieldPct basis "next" × 12/gap. The figure is shown; the score part is a registered scorer input (not changed here: owner/register) | a (display) |
| W5 | Market page, chart YTD span and "Over this window" | closes Dec30 100, Dec31 110, Jan2 90 → chart +10.0% while the header's "This year" says −10.0% | −10.0% in both (base = last close of the prior year) | `src/lib/ticker-header.ts` ytdBars starts at the first bar of the year | a |
| W6 | Market page "Typical daily swing (ATR)" | simple mean of the last 14 true ranges incl. today's unfinished bar (60 bars TR 1 then 14 bars TR 3 → 3.00%) | Wilder ATR as the chart pane and f1 atr_14 draw it (2.29%) | `src/lib/desk-figures.ts:79-91` | a |
| W7 | Best bets record (`estimates.quoted`) | kept-set rows store the set's dollars (e.g. 25137.9) in the price column | null for a set row (its cost stays in detail.cost) | `src/lib/best-bets-record.ts:97` `quoted: r.leg.price` | a |
| W8 | Futures board, commodity cards after the session (open item W13, CT=F 92.23 "−0.17% vs prior close" while the bar says 92.39 +1.20%) | the change measured from the same session's settlement | the day's change vs the prior settlement while no new session has traded | `src/components/desk.tsx:1096-1108` takes Yahoo's stream change (session code is for stocks; futures' prior after settlement is the same day) ; `src/components/commodities.tsx:122-128` mixes a live price with the bar's change and date | b |

## M: misleading, stale, or more than the test

| # | Where | Evidence | Fix | Stage |
|---|---|---|---|---|
| M1 | Bet cards: two partial-field rules (debug2 C1) | fieldCoverage 85% (cards) and partialField 50% (inside marketPick); the 50% one never decides anything live | one rule: marketPick uses fieldCoverage | a |
| M2 | Commodity curve "front" | can be a contract in delivery (ZC curve front Dec26 444.5 while ZC=F = Mar 460.25; GC Dec26 vs GC=F Feb) | start at the first month past first notice (commodity-overview frontContract) | b |
| M3 | Commodity companies beta/correlation and card Day/Week/Month changes, seasonality | unadjusted =F front-month series: roll gaps enter as returns (synthetic 6% roll every 21 sessions: beta 0.483→0.337, corr 0.613→0.516) | method note now; roll-day filter later | b (note) |
| M4 | Shortages history line `src/components/shortages.tsx:285` | "over 20 sessions they did worse" without the register's roll-bias caveat | add the caveat | b |
| M5 | Commodity companies heading "Which companies stand to benefit from a shortage" | producers test unjudged; module says "will benefit" appears nowhere | "Companies tied to each commodity" | b |
| M6 | Spot-vs-future basis (`commodities-round2.tsx:285-291`) | stale future bar vs live spot when the future's live price is missing | show only when both prices are within 30 minutes | b |
| M7 | Coins and futures "Volume vs usual" | an unfinished UTC day read as a full day (06:00 UTC → 0.25×, no "so far") | so-far rule for 24h markets | b |
| M8 | Coin chart spans | 1Y = 250 bars = 8.2 months for coins; 2Y/5Y/Max ~10 months (Coinbase 300 candles) | span by the kind's bars a year | b |
| M9 | Treasury yields | "+10.0%" for 4.0 → 4.4 | label as change in the yield level (and bp) | b |
| M10 | RSI: three definitions (chart 50 on flat, f1 100, signals.ts simple mean) | 20 flat closes: 50 vs 100 | owner decision (datafound B asked) | owner |
| M11 | Kalshi fee everywhere = 0.07 × p × (1−p) | Kalshi's schedule charges index series (INX, NASDAQ100) half (0.035) and waives some series; the site would overstate those fees | read series fee_type/fee_multiplier in the deployed lane (not checkable from here: Kalshi refused) | owner / later |
| M12 | Database "+29% a day" (debug2 C2) | linear growth since the only kept snapshot (12-08: the daily job did not run 12-09..12-12); 653.5 MB now, about 265 MB then, so ~76 MB a day, most of it one-off loads (closes_daily backfill 145 MB, revgrowth_store, new 0087-0090 tables). Real steady growers: bet_trades/bet_ticks (+~8 MB/day together), estimates, bet_marks, news_items (small) | state MB a day beside the %; keep rules below | c |
| M13 | kv families with no rule (health amber) | revgrowth-evidence: 994 keys (one per stock, overwritten: bounded); exchange-requests: 102 keys (already deleted after 2 days by exchange-pacer.ts:291) | add both to retention.ts so the amber clears | c |
| M14 | Strategic › market value "now" (`strategic.ts:68` capNow) | with no current price it shows the build-day value as now | null / dated | c |
| M15 | Commodity positioning label | "at p% of 3-year range" is a percentile rank, not a place in the min-max range | reword | b |

## Checked and found right (N in brackets where counted)

- Power de-vig (props-book-line.ts powerTwoWay): k solves Σ(1/o)^k = 1; recomputed on 5 two-way lines, sums 1.000000.
- Kalshi order fee ceil(0.07·C·p·(1−p)) per order; Events board "Round trip, fees in" = spread + 1-contract fee each
  way, labelled so: recomputed 12 live rows (e.g. 72/73¢ → 1 + 2 + 2 = 5¢; 96/97¢ → 1 + 1 + 1 = 3¢), all match.
- Polymarket fee rate × p(1−p) only when the schedule's exponent is 1, else "no fee could be worked out".
- Pair gap after fees (pairAfterFees) uses 100-contract Kalshi fee + Polymarket listed rate or 5% ceiling; held
  back on one-sided books, past close, idle listings and gaps over 25¢.
- Kalshi Events lead line: 9 + 2 + 3 + 0 + 9 = 23 outside views (adds up).
- Commodity companies: beta = cov/var on same-date log returns, gaps drop the day (no zero fill), slope SE,
  partial correlation, minimum pairs 120/40; units for every grain/soft/livestock contract; crush and 3-2-1 crack
  spreads; roll yield 12/gap with a 9-15 month guard; basis annualised by 365/days to last trade; COMEX first notice
  and last trade; 25 CFTC codes; CFTC percentile below/(n−1) with ≥20 weeks; tightness tests' arithmetic.
- indicators.ts: SMA, EMA, Wilder RSI/ATR, ADX, Bollinger, MFI, OBV, realised vol (n−1, √252/√365/√260 by kind).
- Header YTD base, 52-week windows (252/365/260), stale live-print guard, volVsAvg excludes today, conformal ranks
  floor((n+1)α/2)/ceil((n+1)(1−α/2)), swing size e^√F − 1, trailing dividend yield = 365-day ex-dividends ÷ close,
  days to cover = FINRA short ÷ ADV of its period (999.99 → null).
- `bets` keep rule: rows deleted 2 days after last seen (bets.server.ts:260), so `bets` does not grow; its 2,582 full
  reads a day are aggregate queries over ~83k open rows (counts by venue, group by event) on each page answer.

## Open items from the first audit (W13, M16, M21, M22, M24 day change, M32)

- W13: traced (W8 above): the board takes the stream's change; for futures after settlement that is last trade vs
  the same day's settlement. Stage b.
- M16 (scan universe 2,488 / 2,479 / 2,469 / 2,463): each surface reads a different store at a different time; not
  re-read live this round. Proposal: label each with its date (stage b if time).
- M21 (BIP/CNQ/ING short interest +625%/+244%/+177%): not reproducible without the database; the FINRA join is by
  symbol, and these are dual-listed foreign issuers whose FINRA short figure covers one venue: proposal, mark non-US
  primary listings "US venues only". Unverified.
- M22 (MU EPS estimate 38.29): unverified (Yahoo calendar column 5); left open.
- M24 day change: the growth card's "$9.29 0.0%" is the stored close with no prior; covered by M6 of models-free
  fixes in uiux7? Not re-checked live. Open.
- M32: not re-checked page by page this round. Open.

## Robustness (read)

- Politics: a venue whose read fails shows the other's lists and pairs from the store with "stale: last read N" (good).
- Market page: a failed series reads "No market called …" (dataaudit C); a stale live print is guarded (W8 of round 1).
- Strategic capNow (M14) and the commodity basis (M6) are the two places found where a failure reads as a current figure.
- Database growth amber is partly a false alarm (M12, M13).

## Advantages (proposed tests; nothing scored)

Ranked by expected benefit; each needs a register entry before any outcome is computed (stage d).

1. Cross-venue consensus as a forecast: for one-winner fields paired on both venues, the volume-weighted mean of the
   two mids vs either venue alone, Brier on settled outcomes. Data: bet_marks daily marks + bet_results (both
   stored since 11-29). Bar: Brier skill ≥ 2% vs the busier venue's own mid, t > 2 clustered by event, N ≥ 300
   settled outcomes. Expected: small but real (two books' noise averages).
2. Favourite-longshot bias on Kalshi after fees: outcomes priced ≤ 10¢ settle below their price (the calibration
   table on the Kalshi page: 0-10¢ band). Selling longshots (buying No) after fees and the 1-contract round-trip.
   Data: bet_marks + bet_results by price band. Bar: mean after-fee return > 0 with t > 3 (found by search), BH 0.10.
3. Commodity companies' lag: does a producer's next-day return follow the commodity's move today (grains close
   ~2 h before equities, so a same-day link is attenuated: F13)? Data: closes_daily + commodity bars. Bar: rank IC of
   commodity day move vs next-day producer move ≥ 0.03, t > 3, after 10 bp costs. Expected to FAIL for energy
   (same close time), possible for grains/softs.
4. Index pages' kind fix (W2) undersold nothing; but the conformal ranges that PASSED are shown only on stocks and
   assets with ≥121 closes: indexes and yields could carry the passed asset range (a display widening, needs its own
   coverage check on index closes: registered as a coverage test, pass bar 80% ± 2 on 2 years of ^GSPC/^TNX closes).
5. Oversold: "Shortage signals" level name (M5) and the shortages line missing the roll caveat (M4).

## debug2 additions

- RFK Jr. pair: W1 (an inactive placeholder market at outcomePrices 0.49).
- best-bets-record.ts:97: W7.
- Two partial-list rules: M1 (keep 85%, drop the 50% rule).
- Database growth / keep rules: M12, M13; proposals: bet_ticks and bet_trades roll up to one row per market per hour
  after 30 days (compaction, nothing lost at hourly grain; owner decision before any row goes); news_items is 6 MB
  (no action); the `bets` full reads: cache the per-venue counts and the event grouping in the page answer (already
  stored-answer cached at 10 min) or add a partial index `bets (venue, event_id) where closes_at > now()` cannot be
  written (now() is not immutable): instead an index on (venue, closes_at) for the open-rows filter. Not built here.

## Owner decisions

1. Tightness curve part from a one-month spread (W4): drop the "next" basis from the score (a registered scorer
   input: would be a new version), or keep it in the score and show only the raw spread.
2. RSI on flat closes: 50 (chart) or 100 (f1).
3. Database: roll bet_ticks/bet_trades to hourly after 30 days?
4. Kalshi series fee rates (M11): let the deployed lane read each series' fee multiplier.
