# Edge ledger, 2026-12-08: does the site give the user an advantage in the market?

Owner, 2026-12-08: "audit our formulas and data feeds and make sure this platform really gives the end user an advantage
in the market." Builds on math audits 1 and 2 (formula correctness) and feeds rounds 1 and 2 (connections); it does not
redo them.

Generated figures: `src/lib/edge-ledger-results.ts`, written by `scripts/edge-ledger.mjs` (`npm run edge:ledger`) from the
results files the site already ships. Nothing in the table below is typed by hand; it is printed from that file. No
registered verdict, register entry or pass bar was changed. Four NEW tests were appended to `research/register.json`
before any of their figures existed (patch `edgeaudit-register.patch`).

## The short answer

**Nothing the site shows has yet shown a real edge after realistic trading costs.** Of 25 claims audited: 0 real edge
after costs, 3 edge before costs only, 10 not yet testable, 12 no edge.

> **Correction (math audit 3, 2026-12-08 night).** The commodity direction row below was labelled "edge before costs
> only", but its figure (+0.56% a month, Newey-West t 2.595) is already after the test's 0.10% cost; what it lacks is the
> register-wide false-discovery check (adjusted p 0.1185). Its edge verdict is now **not yet testable** (the forward
> record decides), so the counts read 0 / 2 / 11 / 12. Also corrected in the generated file: the futures breakout row no
> longer says it "marks bigger swings" (its collapses were 0.86% against 0.72% for its class) and now states the pooled
> +2.1% (z 2.15); the fund rule's smaller worst fall and the squeeze up-rate gaps are percentage points, not percent.
> No registered verdict changed. The table below is kept as first printed.

What the site's tests did establish is mostly about **risk and size, not direction**:

- The squeeze, explosive, high-tight-flag and Under $10 scores reliably find stocks that will **move a lot**, but they
  fall 25-30% more often too; no test found which way. They are a swing warning, not a pick.
- The fund uptrend rule **swings less** (worst fall -9% against -34%) but **earns less** (5.3% against 6.4% a year) and its
  registered matched-risk test could not tell its protection from simply holding less stock.
- The catalyst size score ranks earnings-move **size** well, but has never been compared with what options already
  charge for that move (new test registered).
- On Kalshi and Polymarket, the sports books and weather markets, **the market's own price was never beaten** after fees.

Across 214 return and direction cells from 13 registered tests, **one** survives a Benjamini-Hochberg 5% false-discovery
check (Under $10 arm B, and only on its jump-rate measure, not on return after costs). Holm: the same one.

## Method

For every place the site implies an advantage, the script reads the registered test's own figures and adds:

| Check | How |
|---|---|
| Realistic costs | Round trips: US stocks worth $1 billion+ 0.30% per name that changes; stocks $1-$10 1.0%; SPY 0.02%; futures 0.10%; coins 0.30%; Kalshi's fee schedule plus queue position (not modelled in H9). The test's own cost is always shown too. |
| Multiple testing | One family of every cell with a readable one-sided p across the register's return/direction tests (breakout 36 rules, rule sweep 34, options lean 4, sentiment 36, H9 4, Under $10 2, crypto dev 2, direction logit 15, market history held-out cells, explosive assets): 214 cells. A cell's p is its weakest needed z (intersection-union). BH and Holm at 5%. Deflated Sharpe (Bailey and Lopez de Prado) for the rule-sweep winners over 34 tries. |
| Baseline | The obvious one: the same-day average stock, SPY, the market's own price, always holding, a risk-matched mix. |
| Decay | Later half (or held-out stretch, or last 36 months) against the earlier. |
| Capacity | What the names are: liquid large caps, thin sub-$10 stocks, 30 futures markets, a queue on Kalshi. |
| Verdict | "real edge after costs" needs: after-cost effect 2 SE above zero in the later half, registered test passed, survives BH in the 214-cell family, and a return (direction) measure, not a hit rate of big moves either way. |

## The ledger

| Claim (where on the site) | Registered test (ledger verdict) | Effect, 95% CI | Independent events | Out of sample; decay | After realistic costs | Multiple testing | Baseline | Capacity | Edge verdict |
|---|---|---|---|---|---|---|---|---|---|
| **Heaviest call buying (top fifth by call share), next 20 sessions** (Today's board; Buying windows (context only since tier rule v2); Options) | 2026-12-05-options-lean-history (passed in part) | 0.66% [0.35%, 0.98%] return over 20 sessions against the same-day average stock | 477 sessions, 2024-12-04 to 2026-10-30 (heavily overlapping 20-session windows; about 24 independent) | split 2025-11-19: +0.84% then +0.48%; decay: later half 0.57 of the earlier | test's own 0.5% round trip: +0.34% (t 1.37) then −0.02% (t -0.09) | BH does not survive (adjusted p 0.1329) across 214 cells | against the same-day average listed stock; ranked against each stock's own usual call share it was −0.10% (t -0.34) | liquid optioned stocks; capacity is not the limit, cost is | **edge before costs only** |
| **Kalshi contracts at 91-99¢, bought as the resting (maker) side** (Today's board; Bets) | 2026-12-06-h9-maker-taker-split (passed in part) | 1.42% [0.61%, 2.23%] return per dollar after Kalshi's fee, May to November 2025 | 1521 events in 1520 series-day clusters after May 2025; 4244 over the whole archive | before May 2025 −1.6% (t -3.58); after +1.4% (t 3.43); whole archive −0.5% (t -1.6); decay: the sign flipped: it lost before May 2025 and earned after | Kalshi's maker fee is in the figure; a newcomer's place in the queue (filled later, more often just before the price moves against it) is not | BH does not survive (adjusted p 0.2253) across 214 cells | the market's own price (a fill at the price is break-even before fees) | $99M traded in the cell after May 2025, but a newcomer joins the back of each queue | **no edge** |
| **High tight flag (stocks), next 60 sessions** (Today's board; Buying windows (tier 2, bigger swings); Chart patterns) | 2026-12-05-breakout-rules-history (passed in part) | 1.03% [-4.97%, 7.03%] excess return over 60 bars after the test's 0.4% cost | 1480 flags on 318 and 481 distinct stocks in the two halves | halves: +1.8% (z 0.42) then +0.5% (z 0.12); median excess −9.5%; decay: later-half excess 0.28 of the earlier | the test's own 0.4% round trip is in the figure | BH does not survive (adjusted p 0.1461) across 214 cells (on its hit-rate measure) | sharp-rise rate 27% against 8% for its class, but collapses 21% against 4%: it marks bigger swings, not a higher return | mostly small, volatile stocks | **no edge** |
| **Trend template (futures), next 60 bars** (Today's board; Buying windows (tier 2, bigger swings); Chart patterns) | 2026-12-05-breakout-rules-history (passed in part) | 2.07% [0.18%, 3.96%] excess return over 60 bars after the test's 0.1% cost | 2262 flags on 30 and 32 distinct futures in the two halves | halves: +1.9% (z 1.4) then +2.3% (z 1.67); median excess +0.0%; decay: later-half excess 1.24 of the earlier | the test's own 0.1% round trip is in the figure | BH does not survive (adjusted p 0.1185) across 214 cells (on its hit-rate measure) | sharp-rise rate 11% against 5% for its class, but collapses 1% against 1%: it marks bigger swings, not a higher return | only 32 futures markets | **not yet testable** |
| **Under $10: breakout on heavy volume, next 20 sessions** (Today's board; Buying windows (tier 2); Under $10) | 2026-12-02-cheap-stock-jump (passed in part) | 2.97% [0.01%, 5.92%] 20-session return against any cheap stock, later half, before costs | 2685 flags over 60 months (874 stocks) | before costs −0.6% (t -0.61) then +3.0% (t 1.97); decay: later half +3.0% against −0.6% earlier | at a 1.0% round trip (stocks $1 to $10): −1.6% (t -1.68) then +2.0% (t 1.3); the test charged no cost on returns | BH does not survive (adjusted p 0.0532) across 214 cells (on its jump-rate measure) | any cheap stock averaged +2.1% per 20 sessions on this list of survivors (about 30% a year), a sign of how much the missing failed companies flatter it | stocks from $1 to under $10, often thinly traded: spreads and impact are the binding cost | **no edge** |
| **Under $10: strongest 20-session run, next 20 sessions** (Today's board; Buying windows (tier 2); Under $10) | 2026-12-02-cheap-stock-jump (passed in part) | 2.19% [0.57%, 3.82%] 20-session return against any cheap stock, later half, before costs | 7763 flags over 60 months (1243 stocks) | before costs +1.3% (t 3.07) then +2.2% (t 2.64); decay: later half +2.2% against +1.3% earlier | at a 1.0% round trip (stocks $1 to $10): +0.3% (t 0.79) then +1.2% (t 1.44); the test charged no cost on returns | BH survives (adjusted p 0) across 214 cells (on its jump-rate measure) | any cheap stock averaged +2.1% per 20 sessions on this list of survivors (about 30% a year), a sign of how much the missing failed companies flatter it | stocks from $1 to under $10, often thinly traded: spreads and impact are the binding cost | **edge before costs only** |
| **Monthly buy rules that passed the rule sweep (B12, B14, B17, B20)** (Today's board; Buying windows (tier 1, leans up); stock pages) | 2026-12-02-rule-sweep (passed) | – | 274 months, 2004-02 to 2026-11; 1075 to 2269 stocks a month | B12 +1.20% then +3.11% a month; B14 +1.52% then +3.62% a month; B17 +0.80% then +2.88% a month; B20 +0.64% then +0.84% a month; decay: B12 last five years +2.00%, last 36 months +2.82% (t 2.73); B14 last five years +1.88%, last 36 months +3.00% (t 2.89); B17 last five years +2.25%, last 36 months +2.66% (t 4.34); B20 last five years +0.98%, last 36 months +1.30% (t 1.52) | B12 at 0.30% per changed name: +1.17% (t 3.04) then +3.09% (t 2.34); B14 at 0.30% per changed name: +1.47% (t 2.46) then +3.57% (t 2.14); B17 at 0.30% per changed name: +0.76% (t 1.99) then +2.84% (t 2.25); B20 at 0.30% per changed name: +0.49% (t 1.55) then +0.69% (t 1.75) | B12 BH 0.1545, deflated Sharpe 0.9615; B14 BH 0.2108, deflated Sharpe 0.8977; B17 BH 0.2253, deflated Sharpe 0.9149; B20 BH 0.2253, deflated Sharpe 0.5803 (family of 214; the test's own shuffle bar covers its 34 rules) | the equal-weight average of the same $1 billion+ survivors (+1.45% a month, itself flattered) | US stocks worth $1 billion or more: liquid | **not yet testable** |
| **Beat analysts' forecast in each of the last three reports** (Today's board; stock pages (Catalysts)) | 2026-12-02-earnings-beat (passed) | 41.35% [29.98%, 52.72%] chance of beating the forecast, three-beat record minus 0-1 beats | 550 companies, one quarter of outcomes (one cross-section, not independent over time) | split by alternating symbol, not by date: there was one quarter of outcomes; decay: one quarter: cannot be read | not a price test; the price drift after a report (2026-12-07-pead-history) found no edge | not a return claim | every company beat 79% of the time; three-beat companies 91% | – | **no edge** |
| **Walk-forward direction model, commodities, 10 sessions after an unusual move** (Explosive (assets list: commodity rows show Up or Down)) | 2026-12-07-explosive-direction-logit-history (passed in part) | 0.56% monthly mean return of following the call, after the test's 0.10% cost | 2273 events over 29 months (overlapping 10-session windows; Newey-West t 2.595) | held-out judge stretch from 2024-07; halves +0.84% then +0.26%; decay: later half 0.31 of the earlier | the test's 0.10% futures round trip is in the figure | BH does not survive (adjusted p 0.1185) across 214 cells | right 54% of the time against 53% for 'always up' and 50% for a coin flip | liquid front-month futures | **edge before costs only** |
| **The session before a market holiday** (What works: Market history) | 2026-12-07-history-seasonality (passed in part) | 0.13% [0.00%, 0.26%] one-session return over other sessions, 2006 on | 189 pre-holiday sessions since 2006 (about 9 a year) | +0.34%, +0.18%, then +0.13% held out (t 2.012); recomputed on SPY 2006-01-01 to 2026-12-01: +0.098% (t 1.48, 190 sessions); decay: held-out 0.39 of the first half | SPY round trip 0.02%: +0.078% a session (t 1.18) | BH does not survive (adjusted p 0.2253) across 214 cells | the average session (buy-and-hold earns the average session every day) | SPY: unlimited; but about 9 sessions a year, so roughly 1% a year at most | **not yet testable** |
| **Small stocks against large stocks in January** (What works: Market history) | 2026-12-07-history-seasonality (passed in part) | 1.49% [-0.67%, 3.65%] January small-minus-large over other months, 2006 on | 21 Januaries since 2006 | +8.8%, +6.0%, then +1.5% held out (t 1.354); decay: held-out 0.17 of the first half | smallest tenth of stocks: costs of 1% or more a round trip take most of a 1.5% gap | BH does not survive (adjusted p 0.4142) across 214 cells | small minus large in other months | the smallest tenth of US stocks: thin | **no edge** |
| **After the market's most extreme weeks and months** (What works: Market history) | 2026-12-07-history-extremes (passed in part) | – | W5-5 40 episodes since 2006; B20-5 25 episodes since 2006; B20-20 20 episodes since 2006 | W5-5 held out +0.41% (t 0.561); B20-5 held out +0.40% (t 1.252); B20-20 held out +1.54% (t 1.326); decay: every held-out figure under 2 standard errors | SPY cost is negligible | W5-5 BH does not survive (adjusted p 0.7885) across 214 cells; B20-5 BH does not survive (adjusted p 0.4251) across 214 cells; B20-20 BH does not survive (adjusted p 0.4142) across 214 cells | other sessions | SPY | **not yet testable** |
| **Short-end fear (VIX9D ÷ VIX) at an extreme, next 60 sessions** (Sentiment; Model picks score (input of the combined model)) | 2026-12-07-sentiment-gauges-history (passed in part) | 2.18% SPY 60-session return after extreme fear over all days | 357 extreme days but only 14 separate episodes since 2012-01-04 | halves +1.0% then +3.6%; decay: – | SPY cost is negligible | 1 of 36 cells passed (0.36 expected by chance); BH does not survive (adjusted p 0.1545) across 214 cells | all days (+3.5% over 60 sessions) | SPY | **not yet testable** |
| **Hold each broad fund only while it is above its 10-month average** (What works (headline); the model portfolio; $1K challenge yardstick) | 2026-12-01-derisking-matched-risk (did not pass) | -1.10% yearly return against always holding the same nine funds | 220 months of nine funds (2008-07 to 2026-10); the registered test: two halves of one US market series, 5 bear markets each | registered matched-risk test: worst fall smaller than a stock-and-cash mix with the same swing by 22% (t 1.63) and 16% (t 1.84), under the 2-standard-error bar; decay: Sharpe gain over the matched mix 0.15 then 0.01 | 0.10% a switch in the registered test (1.48 switches a year on its one series); about 17.29 fund switches a year across the nine funds on the page | one registered test | always holding: +6.4% a year (worst fall −34%) against the rule's +5.3% (−9%); a mix holding less stock gives most of the same protection | broad funds: unlimited | **no edge** |
| **Squeeze and explosive scores (+25% within 10 sessions)** (Explosive stocks; Squeeze; Model picks score) | 2026-12-07-squeeze-rebuilt-history (passed) | 4.89% extra chance of +25% within 10 sessions | 89 prediction dates, about 53 stocks a date | up 25%: 7.5% against 2.6%; down 25%: 4.5% against 1.7%; decay: up-rate gap 3.6% then 6.2% | no return test: the score is not judged on average return | hit-rate claims, not in the return family | all stocks on the same dates: the score finds bigger moves in BOTH directions (2026-12-07-explosive-downside-history: no candidate told up from down) | mostly small, heavily shorted stocks | **no edge** |
| **Top-ranked stocks and Model picks score (the stock-picking models)** (Top-ranked stocks (monthly); Model picks score; the model portfolio) | 2026-12-07-picks-engine-harness (did not pass) | – | – | Picks engine at a 0.5% round-trip cost, 250 months (2006-02 to 2026-11): the 20-stock list was behind the average stock by 0.03% a month (Newey-West t -0.12). Verdict: did not pass.; decay: – | – | – | the average stock and SPY | – | **no edge** |
| **Likeliest winners and the site's chance on Kalshi and Polymarket** (Bets: likeliest winners, fair value, price ladder) | 2026-11-30-likelier-side (did not pass) | – | – | –; decay: – | Kalshi and Polymarket fees | – | the exchange's own price | – | **no edge** |
| **Cross-venue spreads (the same question on Kalshi and Polymarket)** (Bets: both exchanges) | 2026-12-06-h10-gap-sightings (running) | – | – | A descriptive forward record in the database from 2026-12-06: every spell of a gap that locked in money at live prices after fees, with how long it stayed open. No pass or fail; one reading ('lasting' or 'fleeting') is written on 2027-03-06.; decay: – | both exchanges' fees and the time to fill two legs | – | a gap that closes before both legs fill | – | **not yet testable** |
| **Sports: NFL game chances, props and lines** (Sports; NFL; props) | 2026-12-05-nfl-game-model-history (did not pass) | – | – | On 2,219 games from 2018 to 2025 the betting market's win chances were better than the model's (log loss 0.6089 against the model's 0.6335; lower is better). The model is shown as 'being tested', never as an edge.; decay: – | – | – | the betting market's own price | – | **no edge** |
| **Weather questions (corrected forecast against the market)** (Bets: weather) | 2026-12-02-weather-corrected-pick-hit (did not pass) | – | – | The corrected model's likeliest range was right less often than the market's favourite range, or too uncertain to call it even; it ties at best and does not beat the market.; decay: – | – | – | the market's favourite range | – | **no edge** |
| **Politicians' trades** (Politicians' trades) | 2026-12-07-congress-trades-history (did not pass) | – | – | No edge: 6,418 disclosed House stock buys (2022-2026), bought at the first close after disclosure, averaged -0.76% against SPY over 60 sessions after costs (t -2.02); no horizon, benchmark or sub-test passed.; decay: – | – | – | SPY over the same sessions | – | **no edge** |
| **Catalysts: size of the earnings move** (Catalysts; stock pages) | 2026-12-07-catalyst-size-history (passed) | – | – | PASSED: over 68 quarters and 61,005 earnings reports, the size score's rank correlation with the report move averaged 0.323, against 0.237 for 20-day volatility alone and 0.299 for the median past report move alone (gain 0.086, t 11.4; gain 0.025, t 5.2). Top-tenth hit rate 33.6% for the score (chance about 10%). In a ; decay: – | – | – | the options market's own implied move (not yet compared) | – | **not yet testable** |
| **Unusual options flow, skew, IV rank, dealer gamma** (Options) | 2026-12-07-unusual-clusters-forward (running) | – | – | A forward record that fills over time in the database: from the 2026-12-07 session the day's top 20 call clusters with a bought-side unusual print (ranked by the unusual score, a ranking from free chain snapshots) are written down after the close and graded 22 sessions later against SPY and each stock's own base rate; ; decay: – | – | – | the same-day average stock | – | **not yet testable** |
| **Coins with fast-growing developer activity** (Coins: developer activity) | 2026-12-07-crypto-dev-history (passed in part) | – | – | Passed in part: 30 days no edge; 90 days passed.; decay: – | – | – | Bitcoin after a 1% round trip | – | **not yet testable** |
| **Commodity supply shocks from headlines** (Commodities) | 2026-12-07-commodity-shock-headlines-forward (running) | – | – | A forward record that fills over time in the database: from the 2026-12-08 New York day each commodity's count of distinct supply-shock headlines is written down after the day ends, with its z against the commodity's own previous days, before any later close is stored, and graded 5 and 20 sessions later from the Commod; decay: – | – | – | the commodity's own drift | – | **not yet testable** |

### The rule sweep's four passed buy rules, in detail

| Rule | Registered gap (first / second half, a month) | Recomputed here (independent code) | At 0.30% per changed name | Last 36 months | BH (214) | Deflated Sharpe (34 tries) | Verdict |
|---|---|---|---|---|---|---|---|
| B12 wildest tenth | +1.20% / +3.11% (t 3.10 / 2.35) | +1.20% / +3.11% (t 3.10 / 2.35) | +1.17% / +3.09% (t 3.04 / 2.34) | +2.82% (t 2.73) | 0.15 | 0.96 | not yet testable (survivors) |
| B14 down 50% from high | +1.52% / +3.62% (t 2.55 / 2.17) | +1.52% / +3.62% (t 2.55 / 2.17) | +1.47% / +3.57% (t 2.46 / 2.14) | +3.00% (t 2.89) | 0.21 | 0.90 | not yet testable (survivors) |
| B17 long-run losers | +0.80% / +2.88% (t 2.09 / 2.27) | +0.80% / +2.88% (t 2.09 / 2.27) | +0.76% / +2.84% (t 1.99 / 2.25) | +2.66% (t 4.34) | 0.23 | 0.91 | not yet testable (survivors) |
| B20 12-month winners after a down month | +0.64% / +0.84% (t 2.02 / 2.11) | +0.64% / +0.84% (t 2.02 / 2.11) | +0.49% / +0.69% (t 1.55 / 1.75) | +1.30% (t 1.52) | 0.23 | 0.58 | edge before costs only |

B12, B14 and B17 keep their gap after realistic costs (they change little of their list each month) and show no decay,
but they buy wild or fallen stocks, which is exactly what a list of today's $1 billion+ survivors flatters most: the
average survivor on that list earned 1.45% a month (about 19% a year, roughly twice the market). They cannot be judged
until failed and acquired companies are included (new test 2026-12-08-survivor-free-rules-history; its power is low, so
it can mostly refute). B20 changes three quarters of its list each month and falls under 2 SE at 0.30%.

## Part 2: where the edge figures come from

| Check | Signal | Finding |
|---|---|---|
| Independent recompute | Rule sweep B12/B14/B17/B20 | Recomputed from `data/cache/monthly-full.json` with this script's own code (not rule-sweep-lib): every half's gap and t matches the results file to 4 decimals. Bug-free. |
| Independent recompute | Session before a holiday | On SPY's own adjusted closes with the site's NYSE calendar (not the history study's holiday list or index), 2006-01 to 2026-12: +0.098% a session (t 1.48, 190 sessions), +0.078% after a 0.02% cost (t 1.18). The study's held-out +0.134% (t 2.01) was on a broader US index; on the fund a user can buy it is under 2 SE. Not an error, but the site's "held up" reads stronger than SPY supports. |
| Look-ahead | Rule sweep | The universe is today's stocks worth $1 billion or more, applied back to 2004: a stock that is large today was chosen with knowledge of its later growth. Stated in the register; it is a look-ahead in universe selection, not only survivorship. |
| Look-ahead | Options lean | Entry at the close of the session AFTER OCC's volume day (the file comes out after the close): no look-ahead. The at-close check (not tradable) is reported only. |
| Look-ahead | Squeeze rebuilt | History reads the 20 short-volume files before the date; live reads the newest 20 stored, which can include the session itself: the live score can see one more day than the tested one. Stated in its caveats; descriptive. |
| Survivorship | Under $10, breakout, squeeze, options lean, rule sweep | All on today's listings. Any cheap stock averaged +2.1% per 20 sessions on the Under $10 list (about 30% a year): a direct measure of how much the missing failures flatter it. Tiingo (now on the host, research only) can supply delisted names: test registered. |
| Timestamps | Kalshi maker | Fills at least 24 hours before the close, New York calendar days: aligned. The archive's last trade is 2025-11-25, so the figure is a year old: a stale input to a live board signal. |
| Timestamps | Commodity direction | Readings at bar t, returns t to t+h, costs in: aligned. Futures are Yahoo continuous front-month series; a roll can look like a move (stated). |
| Stale feeds | Board lists | The board reads stored lists with their own as-of stamps (options day, breakout radar, cheap flags, rule-sweep month). No stale-feed fault found in the edge figures; the Kalshi archive end is the one stale input. |
| Descriptive error | Fund rule headline | "Passed" trust on the What works lead is the rule's parameter robustness, not its registered test; the registered matched-risk test did not pass. Wording fixed (one sentence added); the trust badge is an owner decision. |

## Part 3: what changed on screen

- **What works**: new section "What actually works after costs" (`src/components/edge-summary.tsx`), one line per claim with
  its registered verdict and after-cost result, grouped: real edge (none), before costs only, not yet shown, no edge
  (folded: "things to ignore for trading").
- **Today's board**: every signal card carries one plain line "After costs: ..." from the ledger. Only a signal whose edge
  verdict is "real edge after costs" is shown as a pick; today that is none, so all eight move into a folded
  "Context, not picks" panel with their lists and lines intact. Context signals no longer raise "on today's board" alerts
  (`board.server.ts`, via the ledger). Registered verdicts unchanged.
- **What works lead**: the fund rule's line now says its registered test could not tell its smaller falls from holding less
  stock.
- Demoted (from pick to context): heaviest call buying; Kalshi 91-99c maker; high tight flag; trend template (futures);
  Under $10 A and B; the rule-sweep buy rules; the three-beat earnings record. Promoted: none.
- Not edited (other builders' files), proposed instead: Buying windows already ranks only tier 1 = the rule-sweep rules
  (since tier rule v2) — it should add the edge line from `edgeForSignal` (stocks5); Explosive/Squeeze should say
  "finds big moves both ways" beside the score (stocks5); Kalshi/Polymarket likeliest-winner pages should say "the market's
  own favourite, not an edge" (betsconn/betsvalue).

## Part 3: new tests, registered before any outcome

| Id | Question | Data (already stored or on the host) | Judged at | Power |
|---|---|---|---|---|
| 2026-12-08-catalyst-size-vs-implied-forward | Does SCORE / implied move rank realised move / implied move? (the only way a size forecast is an edge) | Rows the catalyst-size forward record already writes (score + options straddle before each report) | 1,500 rows, 12+ weeks, or 2027-12-31 | SE of a rank correlation at 1,500 rows is 0.026: a true rho of 0.073+ found with 80% power |
| 2026-12-08-survivor-free-rules-history | Do B12/B14/B17/B20 and Under $10 arm B hold with failed and acquired companies included? | Tiingo with delisted tickers, server only (research licence) | Run once | Half-level floor about 3.7% a month (sd of B12's gap ~15%/month): mostly able to refute, not confirm |
| 2026-12-08-kalshi-dear-maker-tapes-forward | Does the 91-99c maker side pay when filled only by a trade THROUGH the price (a newcomer's bound)? | Stored Kalshi tapes and quotes (betstrades adds more) | 1,000 fills or 2027-12-31 | H9's +1.4c (SE 0.41 on 1,521) is seen at 2 SE with 80% power at about 1,000 fills |
| 2026-12-08-swing-scores-vs-implied-forward | Do the squeeze score's stocks move more than their own 30-day implied volatility said, compared with other stocks that day? | squeeze-v2 forward rows + stored IV (options-ivrank forward) | 120 sessions or 2027-12-31 | A 0.25 difference in ln(realised/implied) (28% more swing) found with about 80% power at 120 sessions |

Each turns a real finding (a size or swing forecast, a maker side, a stock rule) into the question that decides whether a
user could profit from it after costs.

## Owner decisions

1. **The What works headline.** The page leads with the fund uptrend rule under a "passed" badge; its registered test
   (2026-12-01-derisking-matched-risk) did not pass and it earned less than always holding. Keep it as the lead (as a
   way to swing less) or lead with "What actually works after costs" (which today says: nothing yet)?
2. **Survivor-free re-run** needs the Tiingo key used on the server for a one-off research run (no display). Yes/no.
3. **The board's purpose.** With no signal clearing the after-cost bar, Today's board shows no picks. Keep the honest
   empty state, or rename the board "Signals that passed a test (context)"?
4. **Costs assumed** (0.30% large caps, 1.0% under $10, Kalshi queue not modelled): accept, or set different numbers
   (the script takes them in one place, `COSTS`).
5. **Market history "held up" wording**: on SPY the pre-holiday effect since 2006 is t 1.48, not 2.0. The history study's
   verdict stands; should the What works line say "on the whole US market; on SPY under 2 standard errors"?
