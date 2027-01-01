// tests2: on which prices was each history result a page quotes measured? A page may not quote an average gain unless
// this file names it (price-basis.test.ts reads which results files the pages open). Read from each study's register
// entry and script on 2026-12-29. Registered results are never edited, so the name stands here.
//
// Why it matters: saved share prices are changed by every split that came later. A gain between two days does not mind.
// A price LEVEL does ("$5 or more", "$1 to $10", a cost by price band): a stock that traded at $0.40 and later merged its
// shares 1 for 20 stands in the file at $8. Such a study picks some stocks nobody could have picked that day.
export type Basis = "as traded" | "no price level" | "later splits" | "later splits, measured" | "cannot be run again" | "not a share price" | "not a gain";
export const BASIS_WORDS: Record<Basis, string> = {
  "as traded": "stocks were chosen on prices as they traded on the day",
  "no price level": "share or fund prices with later splits taken out, and no stock was chosen or charged by its price level, so later splits change nothing",
  "later splits": "stocks were chosen or charged by a price level read on prices later splits had moved; the size of the error has not been measured for this study",
  "later splits, measured": "stocks were chosen by a price level read on prices later splits had moved; the same rules were run again on prices as they traded, and the pages show both figures",
  "cannot be run again": "stocks were chosen or charged by a price level read on prices later splits had moved; the price file the study read was not kept, so it can not be run again as published and the size of the error will stay unknown",
  "not a share price": "bets, coins, futures, currencies or weather: there are no share splits",
  "not a gain": "its averages are errors, sizes or shares, not gains",
};
const of = (basis: Basis, why: string, files: string): Array<[string, { basis: Basis; why: string }]> => files.trim().split(/\s+/).map((f) => [`src/lib/${f}.ts`, { basis, why }]);
export const PRICE_BASIS: Record<string, { basis: Basis; why: string }> = Object.fromEntries([
  ...of("as traded", "the $1 to $10 group chosen on the day's own prices (2026-12-29-tests2-under-ten-band-on-traded-prices)", "tests2/under10-traded-results"),
  ...of("as traded", "its $5 rule undoes later splits", "picks-engine-results"),
  ...of("later splits, measured", "its $5 rule undoes later splits, but its combined chance stood on a $1 floor on split-adjusted closes; that part was run again in 2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices", "picks-models-results"),
  ...of("as traded", "its $5 floor is the traded close", "buys3/results buys5/results buys11/results sig25/results"),
  ...of("as traded", "its price floor and its cost by price read the close as it stood that day", "trends/turns-pay-results"),
  ...of("later splits, measured", "the $1 and $10 lines; the pages show the rerun in tests2/under10-traded.ts and read only the verdicts here", "cheap-stocks-results m6-next-open-results m7-vol-matched-results"),
  ...of("cannot be run again", "a $5 floor on the learn panel's closes, which stand on today's share count (2026-12-27-buys2-traded-close-addendum says why that is wrong). The shown BUY's test and the plain BUY were run again on traded prices by tests3 and stand beside it; its formula check too (tests3-c). Its 47 splits by kind were not, and can not be: the price file they read was not kept", "buys1/results"),
  ...of("later splits, measured", "a $5 floor on split-adjusted closes; run again in 2026-12-31-tests3-older-buy-and-swing-on-traded-prices", "swing-results"),
  ...of("as traded", "tests3's reruns: every price line read on prices as they traded", "tests3/traded-results tests3/round3c-results tests3/round3d-results tests3/round3e-results tests3/round3f-results"),
  ...of("later splits, measured", "a $1 floor, a 1% cost under $5 and a price input; run again in 2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices. The likely laggards were run again too, but on a list of stocks and funds that is not the older one, so their share cannot be compared", "learn/learn8-results learn/wl-model-results"),
  ...of("later splits, measured", "a $1 floor, and for the big-move chance a price input; run again in 2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices", "squeeze-v2-results explosive4-results explosive-closes-results explosive-contraction-results m9-explosive4-ablation-results"),
  ...of("cannot be run again", "a $1 floor and a 1% cost under $5, on closes on today's share count", "buys4/results learn/learn2-results learn/learn3-results learn/learn3-c-results learn/learn5-results learn/learn5-robust-results learn/learn6-results"),
  ...of("later splits", "a $1 floor and a 1% cost under $5, on closes on today's share count. Its first arm reads saved charts and can be run again; its second read a price file that was not kept and can not", "learn/wl-challenger-results"),
  ...of("later splits", "a $1 floor and a 1% cost under $5, on closes on today's share count", "models5-b-results"),
  ...of("cannot be run again", "a $1 or $5 floor on closes on today's share count", "ratings5/edge-results ratings6/results"),
  ...of("later splits", "a $5 floor on split-adjusted closes", "swing2-results"),
  ...of("later splits, measured", "a $5 floor on split-adjusted closes; run again in 2026-12-31-tests3d-bollinger-squeeze-tests-on-traded-prices", "bb-squeeze-results catboll/bb-break-results"),
  ...of("later splits, measured", "a $1 floor on split-adjusted closes, and for the sharp-rise score a price input; run again in 2026-12-31-tests3e-sharp-rise-tests-on-traded-prices", "explosive-results explosive-v2-results explosive-v3-results ticker-header-results exploder-exits-results"),
  ...of("later splits, measured", "a cost by price band on split-adjusted prices; run again in 2026-12-31-tests3e-sharp-rise-tests-on-traded-prices", "m8-squeeze-vol-matched-results"),
  ...of("later splits, measured", "a $1 floor on split-adjusted closes; run again in 2026-12-31-tests3f-drivers-tests-on-traded-prices", "drivers-readings-results"),
  ...of("later splits", "a $1 floor on split-adjusted closes", "drivers-results"),
  ...of("later splits, measured", "a $1 floor, two share-price groups and a cost by price on split-adjusted closes; run again in 2026-12-31-tests3f-catalyst-study-on-traded-prices", "catalyst-study-results"),
  ...of("later splits, measured", "a $1 floor on split-adjusted closes, and for the big-move chance a mark for a price under $10; run again in 2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices", "squeeze-results squeeze-v3-results model-upgrade-results"),
  ...of("later splits", "it collects other studies' figures, the Under $10 ones among them", "edge-ledger-results buys12/results"),
  ...of("no price level", "stocks chosen by a public list, a filing or a rule of past moves", "congress-lean-results congress-self-directed-results congress-signals-results congress-trades-results entry-earnings-results options-lean-results model-portfolio-results model-portfolio-monthly-results screen-results entry-results signal-results short-signal-results volume-results"),
  ...of("no price level", "funds, indexes or a fixed list of large companies", "french-results below-line-swing-results cut-winners-results deep-break-results flip-chance-results flip-recal-v2-results levels-wait-results matched-risk-results portfolio-comovement-results trend-age-results volshare-results swing-within-v2-results comovement-record-results comovement-search-results sentiment-gauges-results learn/learn3-assets-results"),
  ...of("not a share price", "bets, games or weather", "accuracy-results archive-discover-results archive-same-question-results bet-trend-results calibration-results cheap-yes-results h9-maker-taker-results kalshi-fills-results models8-results nfl-game-results outside3/edge-results pm-fair-value-results shrink-results weather-bias-results weather-pick-results models5-calibration-results"),
  ...of("not a share price", "coins, futures or currencies", "crypto-drivers-results explosive-direction-results explosive-direction-trend-results model-sources-results sentiment5/flows-results shortage-results strat3/results"),
  ...of("not a gain", "sizes of moves, ranges or errors of a forecast", "catalyst-size-results mathfix-a-results models5-ranges-results options-swing-results stock-ranges-results swing-size-results revgrowth-results"),
]);
/** The studies whose average gains still rest on a price level that later splits moved, for a round to measure. */
export const TO_MEASURE = Object.entries(PRICE_BASIS).filter(([, x]) => x.basis === "later splits").map(([f]) => f).sort();
