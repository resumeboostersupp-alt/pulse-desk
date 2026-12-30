// sig23 (2026-12-29, owner: "We need tests on coin commodities and currencies"): what the three descriptive records of
// the page's BUY reading are fixed to. Register 2026-12-29-sig23-{coins,commodities,currencies}-page-reading-record,
// written before this file. Nothing here can give a verdict, and no word on a page follows it.
export type Market = "coins" | "commodities" | "currencies";
export const MARKETS: readonly Market[] = ["coins", "commodities", "currencies"];

export const sig23Params = {
  modeKey: "sig23-readings-mode",
  stageKey: "sig23-readings-stage",
  /** The kept description, one key per year end; written once. */
  describedPrefix: "sig23-described:",
  firstLook: "2027-12-31",
  /** Chart reads a run, and the pause between two of them (the breakout collector's own). */
  perRun: 30,
  pauseMs: 400,
  maxTries: 3,
  /** A day is written before 20:00 UTC on the next day (coins) or next weekday (currencies); from 18:00 with what is there. */
  shutHour: 20,
  settleHour: 18,
  /** Coins are first asked for from 10:00 UTC: Yahoo left a finished day blank at 06:30 and had it at 09:30 (dry reads, 2026-12-30). */
  coinsFromHour: 10,
  cashAYear: 0.04,
  hold: 20,
  lags: 10,
  bigMove: 3,
  coins: { id: "2026-12-29-sig23-coins-page-reading-record", kind: "sig23-coins-day", cost: 0.01, otherCost: 0.02, floor: 300, year: 365, minNames: 14 },
  commodities: { id: "2026-12-29-sig23-commodities-page-reading-record", kind: "sig23-futures-day", cost: 0.001, otherCost: 0.001, floor: 200, year: 252, minNames: 20 },
  currencies: { id: "2026-12-29-sig23-currencies-page-reading-record", kind: "sig23-fx-day", cost: 0.0005, otherCost: 0.005, floor: 200, year: 260, minNames: 23 },
} as const;

/** The 0.05% pairs: the board's 7 majors and its first 16 crosses. */
export const FX_CHEAP: readonly string[] = "EURUSD USDJPY GBPUSD AUDUSD USDCHF USDCAD NZDUSD EURGBP EURJPY GBPJPY EURCHF AUDJPY EURAUD EURCAD GBPCHF CADJPY CHFJPY AUDNZD NZDJPY GBPAUD EURNZD AUDCAD GBPCAD".split(" ");
/** The 0.2% pairs: the dollar against 23 other widely traded currencies. */
export const FX_DOLLAR: readonly string[] = "USDMXN USDBRL USDZAR USDINR USDCNH USDCNY USDKRW USDSGD USDHKD USDTWD USDTRY USDPLN USDSEK USDNOK USDDKK USDCZK USDHUF USDILS USDTHB USDIDR USDPHP USDCLP USDCOP".split(" ");
export const FX_MAIN: readonly string[] = [...FX_CHEAP, ...FX_DOLLAR];
export const FX_DOLLAR_COST = 0.002;

/** One name's round trip in its market. */
export function roundTrip(m: Market, id: string, main: ReadonlySet<string>): number {
  if (m === "currencies" && FX_DOLLAR.includes(id)) return FX_DOLLAR_COST;
  return main.has(id) ? sig23Params[m].cost : sig23Params[m].otherCost;
}
