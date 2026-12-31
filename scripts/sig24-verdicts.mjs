// sig24: writes research/sig24/verdicts.json: for every strategy entry with an answer, how far that answer can be
// trusted. The four words are the brief's, plus "holds" for a pass that is about a forecast and not about money.
// The calls were read by hand from the entries, their results and buys12's figures on how small a gain each test could
// have seen; they are typed here and never change a verdict in the test ledger. "needs" is worked out where buys12 holds
// the figures: how many separate stretches would show half a point per 20 sessions four times in five.
//   node --experimental-strip-types scripts/sig24-verdicts.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { verdictFor } from "../src/lib/test-ledger.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const json = (p) => JSON.parse(readFileSync(root + p, "utf8"));
export const WORDS = { F: "fair test and failed", U: "not a fair test", G: "fragile pass", H: "pass that holds, not about profit" };

// id without its date | call | why (and, for U, what a fair test needs)
const HAND = `
published-signals|F|Complete lists with failed companies, 25 years, costs taken
likelier-side|F|Thousands of settled bets, at a price with the gap taken
fund-entry-exit|U|112 separate stretches on nine funds. pullback-corrected then answered the dip part
pullback-repeat|U|Withdrawn for a fault in how it was measured. pullback-corrected replaced it
pullback-corrected|F|339 stretches on fresh funds, before costs. Close to its bar (t 1.9), and not repeated
short-horizon-signals|F|Complete lists with failed companies, 25 years, costs taken
bet-trend-attention|F|Thousands of settled bets
better-than-price|F|Thousands of settled bets
polymarket-shrink|F|Bets the amount was not learned from
polymarket-cheap-yes|F|Thousands of settled bets
field-coherence|F|Every question where one outcome wins
turn-of-month|F|240 months of the whole market
derisking-matched-risk|F|Nearly a century, against owning less stock
lowvar-alpha|F|378 months with failed companies. Positive (0.25% a month before costs), not in both halves
accuracy-audit|F|Later bets than the ones it was fitted on
volshare-episodes|U|Too few large falls. Needs more markets with their own falls, not more years of one
cut-winners|F|The part on selling at +20% is clear; the 12-month part saw no difference
deep-break-exit|U|One large break in a half. Needs daily history of many markets
trend-age|U|Could only have seen about 1% a month. Needs more independent series
ten-month-fresh-markets|U|Two of three parts were stopped by their false-pass check; the third could only see 1.5% to 2.3% a year
century-trend-yearly|U|Its false-pass check fired in up to 42 of 100 made-up histories. Needs a measure that survives yearly data
walkforward-family|F|Decades of data the rules were not chosen on
kalshi-longshot-fills|F|Real fills, four periods
archive-discover-confirm|F|Kalshi: nine cells, none repeated. Polymarket was never scored
archive-same-question|F|3,182 games. The one-day part had too few
polymarket-onchain-atlas|U|Its source stopped answering after 500 of 57,527 questions
weather-corrected-pick-hit|F|Same days as the crowd's price
model-stock-portfolio|U|Today's listings only, and 13% chance to see half a point. Needs lists as they stood, with failed companies
entry-open-or-close|F|Many markets, before costs
entry-after-earnings-gap|U|31 stretches of large companies. Needs all companies' reports with the ones that failed
exploder-exit-rules|U|Seven separate stretches
picks-engine|F|Read with its rerun after costs (250 stretches): nothing there
picks-engine-harness|F|250 stretches after costs, -0.03%
picks-boosted-trees-holdout|F|Behind by 1% a month (t -2.0)
nfl-game-model-history|F|2,219 games against the betting price
explosive-h1-days-to-cover|U|28 stretches, today's listings, no cost of borrowing. Failed companies are the ones that matter most here
explosive-h5-gap-rvol-daily|U|29 stretches, and today's listings only
explosive-h6-max-effect|U|28 stretches, and today's listings only
indicator-direction-baselines|F|Seven common indicators, 20 years, no better than always saying up
after-hours-to-open-history|U|23 stretches for the large moves
drivers-ensemble-history|F|Large sample, held-out months
drivers-readings-history|F|13 of 14 readings had a fair chance to show
drivers-weighted-history|F|84% chance to see half a point
outlook-5d-harness|F|178 stretches, behind
ticker-header-readings-history|F|20 readings. The best one (the year's weakest, t 3.5) is what today's listings would show by themselves
congress-trades-history|F|Counted from the disclosure, 99% chance to see half a point
congress-clusters-history|U|Seven stretches at the horizon where it looked best
congress-fast-filers-history|U|13% chance to see half a point at 20 sessions
congress-sells-history|F|Counted from the disclosure
congress-member-persistence-history|U|Six stretches
congress-self-directed-history|F|Behind at every span
congress-lean-history|F|Ranked lists a month apart, no lead after costs
pm-price-ladder-history|F|Five kinds of ladder against Kalshi's price after fees
sources-worldbank-fx|U|19 yearly tries. Pointed the wrong way
sources-owid-commodities|U|18 yearly tries
pead-history|U|Two separate stretches. The long record with failed companies (published-signals) did fail
explosive-direction-vote-history|F|Held-out months in five markets
explosive-direction-trend-agree-history|U|Few cases where both agree after an unusual move
history-lead-lag|F|Ten pairs, more than a thousand stretches each
history-crypto-weekend|U|Two coins. Needs more coins, the dead ones too
swing-setups-history|F|The pullback and the leader were clearly behind SPY. The tight-range break and the gap had too few to say
sig-12-finra-short-volume|F|Stopped by a faulty false-pass check, but it earned 0.01% a week before costs
sig-02-industry-momentum|U|Met every other part of its own bar and was thrown out by a false-pass check now known to be faulty
sig-03-coin-xs-momentum|U|Dead coins missing, and fewer than 12 coins in most early weeks
sig-09-pre2001-osap-composite|F|Stopped by a faulty false-pass check, but it was behind the market in both halves
sig-15-vol-managed-exposure|F|Stopped by a faulty false-pass check, but its own figures show no lead (t 0.9 and 0.0)
sig-17-fx-carry|U|Nine currencies. Needs real interest paid overnight and more currencies
sig-19-cot-hedging-pressure|F|Stopped by its false-pass check, but it lost in both halves
sig-25-country-etf-value-momentum|F|Stopped by a faulty false-pass check, but it had no lead in either half
m4-direction-once-history|F|20 years of weeks, worse than always saying up
sw2-families-history|U|24 stretches or fewer, today's listings only
sw2-flagship-history|U|18 stretches
sw2-checklist-history|U|11 stretches
sw2-ensemble-history|U|11 stretches, 30% chance to see half a point
shortage-tightness-history|F|465 weeks. It pointed the wrong way (t -3.0)
m5-ranker-history|F|Four tries, all behind after costs
catalysts4-after-the-news|U|Too few in its cells
bb-squeeze-direction-history|F|Behind SPY by 0.83% a trade (t -2.5)
catboll-squeeze-volume-break-history|U|8% chance to see half a point
m8-squeeze-rebuilt-vol-matched|F|Against equally jumpy stocks the lead was gone
sources2-onchain-history|U|94 coin-months held out, two coins
learn1-wl-model-history|U|17 stretches, 5% chance to see half a point
learn1-wl-challenger-a1-history|U|17 stretches, 5% chance to see half a point
learn1-wl-challenger-a2-history|U|19% chance to see half a point
learn2-a2-rerun-fixed-export|U|10% chance to see half a point
learn2-wl-trade-less-history|F|Its buy list had no lead after its own trading costs
learn3-second-source-rerun|F|The same on a second source of prices
learn3-laggard-where|F|13 cells, none after the correction
learn3-asset-trend|U|Three small classes. The published rule spreads over about 60 futures, and we hold no price free of contract changes
learn3-event-family|F|Four events, none ahead after costs
learn3-combined-score|F|94 stretches, no lead
learn5-wl-refit-repaired-history|U|Wrong prices still in the panel: its 20-session gap reads -41%
learn6-signal-inputs-challenger|U|17 stretches, 6% chance to see half a point
learn7-quality-value-challenger|U|17 stretches, 11% chance to see half a point
learn8-edge-scan|U|Few cases a cell, today's listings only
ratings5-edge-family|U|Nine stretches behind the best cell (likely laggards, t 3.5), no fair cost of borrowing, today's listings
ratings6-dividend-family|F|99% chance to see half a point, no lead
sentiment5-btc-fund-flows-history|U|33 separate windows. The funds are two years old
outside1-ladder-history|F|81,428 settled bets
outside2-class-history|F|Later half of the settled bets
outside3-edge-check|F|66,828 bet-days after fees
bets14-stance-first-seen-history|F|Kalshi: 1,151 trades, -4.7 cents. Polymarket had too few
weak1-stance-fast-entry-history|U|Nine events
models8-bet-pick-pooled-held-out|U|Eight days
models8-bet-pick-recalibrated-held-out|U|Eight days
models8-btc15-recalibrated-held-out|U|Eight days
bets7-history-v2-backtest|U|Too few trades at every span
bets7-time-decay-backtest|F|46 kinds had enough, none paid after the fee
bets8-history-v3-backtest|U|Too few trades at every span
buys1-signal-buy-why|F|47 ways of splitting it, none helped
buys1-strict-buy-history|F|Behind SPY by 0.26%. Ahead of equally tradable stocks (t 2.0), which is not its bar
buys2-revenue-acceleration-buy|F|32 stretches at 60 sessions gave it an 84% chance to show. Behind SPY at every span; ahead of similar stocks at 60 sessions (t 2.1)
buys4-laggard-veto-history|F|Seen clearly and too small to matter: 0.19% over 120 sessions
buys4-no-call-history|U|10% chance to see half a point
buys3-long-hold-liquid|F|Seven of eight cells had a fair chance
buys5-filing-day-shift|U|The early filers failed fairly. The late filers (t 2.5 at 120 sessions) had 16 stretches
models11-previous-season-2024-read|U|Beat its own bar (t 3.7), then fell to the correction. One season
models11-props-role-change-history|U|Seven weeks
bp13-own-chance-after-fees-history|U|27 and 17 days. Weather was behind by 4.3 cents
algo15-which-contracts-mispriced-history|U|No kind had enough contracts, and nothing was read
algo18-own-college-rating-history|U|Ten days
sig21-empty-cells-batch|F|16 of 20 cells. Four had too few cases
weather-bias-correction|G|Passed on a source of readings the site no longer uses, and never beat the crowd
swing-size-forecast|H|How big a move
range-calibration|H|Ranges, in the classes named
xasset-comovement-discover-confirm|H|Two known patterns seen again
xasset-swing-within-v2|H|23 fresh markets
levels-wait-or-now|G|One clear cell of 36
stock-fund-range-repair|H|Ranges
devig-method|H|154,370 matches, a very small gain
cheap-stock-jump|G|Against equally jumpy stocks its lead of about 8 points falls to 2, and falls are as common
entry-all-at-once-or-spread|G|Only single stocks cleared both halves, and today's listings flatter them
exploder-anatomy|G|13 related signs of a jumpy stock, against any stock
price-target-12m|H|The range holds. The middle of it is not tested
rule-sweep|G|Four of 34 rules, today's listings only; three buy fallen or wild stocks, where missing failures flatter most
options-lean-history|G|Two years, one of four cells, gone after the correction
breakout-rules-history|G|Two of 36 rules, gone after the correction, and none beat the average return
h9-maker-taker-split|G|One of four cells, gone after the correction
catalyst-range-coverage|H|Earnings weeks break the range. The repair did not work
squeeze-setup-history|G|Against any stock, not equally jumpy ones
crypto-drivers-history|G|Only the size of the 1-day move
catalyst-size-history|H|Mostly how much the stock swings anyway
squeeze-v2-history|G|Against any stock. Its parts added nothing to recent swings and price alone (big-move-either-way, t 0.2), and it finds falls as well as rises
sentiment-gauges-history|G|One of 36 cells, gone after the correction
combined-passed-signals-history|G|A tiny gain over squeeze-v2 (t 2.2)
crypto-dev-history|G|One of two spans, gone after the correction, today's coins only
explosive-v3-history|G|Against any stock. No direction
explosive-assets-history|G|Gone after the correction
squeeze-rebuilt-history|G|The lead was gone against equally jumpy stocks (m8)
explosive-direction-logit-history|G|One cell, right 54 in 100, gone after the correction
history-extremes|G|Three of 30 checks. A few dozen separate episodes
history-seasonality|G|Holiday eve and small stocks in January. Both much smaller since 2006, and costs eat a one-day trade
squeeze-rebuilt-placebo-v2|G|Beats random groups, not equally jumpy ones
squeeze-v3-direction-history|G|The direction part failed. The size part passed
explosive4-stocks-history|H|Beats recent swings alone too, though they give most of it, and part rests on report dates read afterwards
sw2-horizons-history|H|Forecasts after an entry, today's listings only
m5-conformal-stocks-history|H|Ranges, held in every group
m5-conformal-assets-history|H|Ranges, held in every group
m5-vol-panel-history|H|How big a move
m5-regime-history|H|Ranges
m5-commodity-hp-history|G|The same months as the first look, and the added input did nothing
catalysts4-event-study|H|How big the move on a report is
bb-squeeze-expansion-history|H|A quiet spell ends. In plain size no larger than other stocks
m6-next-open-rescore|G|See cheap-stock-jump
m7-cheap-arms-vol-matched|G|About 2 points more jumps than equally jumpy stocks, about as many more falls, no better return
m9-explosive4-earnings-short-ablation|H|Which inputs matter
learn5-best-buy-formula|G|45 overlapping dates, 5% chance to see half a point, 3 of 11 attacks broke it
learn8-formula-fair-ties|G|The same dates again
algo5-input-census-history|H|Forecast score only
algo6-weather-joint-history|G|Inputs chosen on later days
algo6-weather-ranges-history|G|Versions chosen on the same days
algo6-props-shape-history|H|Forecast score only
algo7-weather-run-age-history|H|True, and it gained nothing on our own rows
algo7-props-line-refresh-history|G|No better than one refit, and worse on listed contracts
below-line-swing|F|No clear difference
check-flip-chance|F|No chance is shown
options-implied-swing|F|No clear difference in most cells
portfolio-comovement|F|Weekly and monthly
xasset-swing-within|U|Stopped by its own false-pass check. Version 2 then passed on fresh markets
xasset-flip-recal|U|Stopped by its own false-pass check. Version 2 was run instead
xasset-flip-recal-v2|F|No chance is shown
levels-fill-odds|U|Too few in seven classes
stock-weekly-ranges|F|Ranges held 83 in 100, wider than they said
earnings-week-swing|U|Its list of report days failed its own check, so nothing was tried
fomc-week-swing|F|Two bond funds, 29 years
bet-price-range|U|Its scramble check would have fired whatever was true
explosive-h8-crypto-flush-history|U|22 cases
explosive-v2-history|F|279,377 stock-dates, nothing added
explosive-downside-history|F|The lists cannot tell a rise from a fall
big-move-either-way-history|F|Recent swings and price alone do as well (t 0.2)
combined-regime-history|U|7 to 14 dates of fear or falling markets
catalyst-size-partb-net|F|The gain is about how much a stock swings, not about its report
sig-04-crypto-carry-crash|U|Two coins, and its false-pass check fired
m4-vol-forecast-history|U|Its false-pass check fired for a reason that is part of the measure
explosive4-assets-history|F|Coins and futures, no better than the usual rate
explosive4-coins-vs-implied-history|U|Two coins
m5-conformal-price-12m-history|F|Held 28 in 100 in 2008
m5-calibration-weather-history|F|13,779 contracts, no gain
explosive4-contraction-ablation|F|Tight ranges add nothing
algo8-weather-morning-write-history|H|Later is better informed. Read on another forecast than ours
sig22-pages-buy-coins-history|U|In on 7% of days. Only a lead of about 177 points a year would have shown. Coins that died are missing
sig22-pages-buy-commodities-history|U|Eight markets. Only a lead of about 27 points a year on days in would have shown
sig22-pages-buy-currencies-history|F|23 pairs over 19 years. A lead of 8 points a year on days in, about 0.6 a month, had an even chance to show
sig22-coin-cells-batch|U|28 coins still listed today. Gains of a point or two a month would often be missed
`;

export async function build() {
  const all = json("research/register.json").entries.filter((e) => typeof e.id === "string");
  const { upTo } = json("research/sig24/strategies.json");
  const entries = all; // each is matched by name below, so the order branches merged in changes nothing
  const strategy = new Map(json("research/sig24/strategies.json").strategies.flatMap((s) => s.entries.map((e) => [e.id, s.id])));
  const hand = new Map(HAND.trim().split("\n").map((l) => l.split("|")).map(([id, call, why]) => [id, { call, why }]));
  const cells = json("research/buys12/league-cells.json");
  const list = Array.isArray(cells) ? cells : cells.cells;
  const out = [], missing = [], used = new Set();
  for (const e of entries) {
    if (!strategy.has(e.id)) continue;
    const v = (await verdictFor(e.id, all)).verdict, short = e.id.slice(11), h = hand.get(short);
    if (["running", "not yet run", "will not be run", "descriptive record", "see results file"].includes(v)) { out.push({ id: e.id, strategy: strategy.get(e.id), ledger: v, call: "untested", why: v === "running" ? "Its test is running" : v === "not yet run" ? "Written down, not run" : "A record without a pass or fail" }); continue; }
    if (!h) { missing.push(`${e.id} (${v})`); continue; }
    used.add(short);
    const row = { id: e.id, strategy: strategy.get(e.id), ledger: v, call: WORDS[h.call], why: h.why };
    const best = list.filter((c) => c.entry === e.id && c.finds > 0 && c.h >= 5 && c.eff / c.h < 0.01).sort((a, b) => b.t - a.t)[0];
    if (best) {
      const need = Math.ceil(best.stretches * (best.finds / (0.005 * (best.h / 20))) ** 2);
      row.best = { what: best.label, side: best.side, against: best.cmp === "spy" ? "SPY" : "similar stocks or days", sessions: best.h, gain: best.eff, t: best.t, stretches: best.stretches, smallestSeen: best.finds };
      if (h.call === "U" || h.call === "G") row.needs = { stretches: need, years: Math.round((need * best.h) / 252) };
    }
    out.push(row);
  }
  return { upTo, words: WORDS, rows: out, missing, unused: [...hand.keys()].filter((k) => !used.has(k)) };
}

const r = await build();
if (r.missing.length || r.unused.length) { console.error("no call for", r.missing, "no entry for", r.unused); process.exit(1); }
delete r.missing; delete r.unused;
writeFileSync(root + "research/sig24/verdicts.json", JSON.stringify(r, null, 1) + "\n");
const n = {}; for (const x of r.rows) n[x.call] = (n[x.call] ?? 0) + 1;
console.log(r.rows.length, JSON.stringify(n));
