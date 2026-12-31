// algo30: the chances we wrote down before a result, set beside what came out. Read by hand from the register's `expected`
// fields (each number is held to its entry by the test) and from each entry's stored result. A chance under 50 is written as
// the other side of it ("passes: 4%" is 96 that it does not). A guess about k things alike counts k times. Left out: open
// tests, and guesses whose outcome the result does not settle. Guesses about one study lean on each other: a rough check only.
export type Area = "Stocks" | "Commodities, currencies and bonds" | "Coins" | "Sports";
type Told = readonly [sure: number, right: 0 | 1];
export const GUESSES: ReadonlyArray<readonly [id: string, area: Area, told: readonly Told[]]> = [
  ["2026-12-30-rise3-after-results", "Stocks", [[90, 1], [85, 1]]],
  ["2026-12-30-rise4-after-company-news", "Stocks", [[88, 1], [75, 1], [65, 1], [90, 1]]],
  ["2026-12-30-sig25-faulty-ones-again", "Stocks", [[85, 1]]],
  ["2026-12-30-rise5-sector-waves", "Stocks", [[93, 1], [90, 1]]],
  ["2026-12-30-rise5-crash-rebounds", "Stocks", [[75, 1], [90, 1], [98, 1], [60, 0]]],
  ["2026-12-30-earn3-company-news-right-clock", "Stocks", [[90, 1], [80, 1], [85, 1]]],
  ["2026-12-30-earn3-sector-waves-right-clock", "Stocks", [[92, 1], [90, 1], [85, 1]]],
  ["2026-12-30-rise7-after-rises-with-no-cause", "Stocks", [[95, 1], [85, 1]]],
  ["2026-12-30-cause6-drug-and-device-news", "Stocks", [[90, 1]]],
  ["2026-12-30-cause9-state-when-news-lands", "Stocks", [[75, 1]]],
  ["2026-12-30-cause5-what-the-results-said", "Stocks", [[90, 1]]],
  ["2026-12-30-rise9-before-the-rise", "Stocks", [[75, 1]]],
  ["2026-12-30-strat2-bond-batch", "Commodities, currencies and bonds", [[95, 1]]],
  ["2026-12-30-sig22-pages-buy-commodities-history", "Commodities, currencies and bonds", [[90, 1], [85, 1], [92, 1], [98, 1]]],
  ["2026-12-30-sig22-pages-buy-currencies-history", "Commodities, currencies and bonds", [[75, 1], [80, 1], [90, 1], [93, 1], [99, 1]]],
  ["2026-12-30-sig22-pages-buy-coins-history", "Coins", [[75, 1], [65, 1], [75, 1], [80, 1], [96, 1]]],
  ["2026-12-30-sig22-coin-cells-batch", "Coins", [[95, 1], [80, 1], [80, 0]]],
  ["2026-12-30-kpm158-coins-own-chance-history", "Coins", [[80, 1], [55, 1], [75, 1], [75, 1], [50, 1], [65, 0]]],
  ["2026-12-30-algo29-score-chance-history", "Sports", [[97, 1], [90, 1], [75, 1], [75, 0], [75, 1], [70, 1], [55, 1], [50, 0]]],
  ["2026-12-30-algo29-before-start-history", "Sports", [[90, 1], [90, 1], [90, 1], [90, 1], [65, 1], [65, 1], [75, 0], [75, 0], [75, 0], [75, 0], [50, 0], [50, 1]]],
  ["2026-12-31-card7-nba-before-start-history", "Sports", [[99, 1], [75, 1], [75, 1], [99, 1], [80, 1], [80, 1], [85, 1], [90, 1], [65, 1], [50, 1]]],
];
export type GuessRow = { name: string; guesses: number; right: number; /** in 100 */ said: number; came: number };
const row = (name: string, xs: readonly Told[]): GuessRow => ({ name, guesses: xs.length, right: xs.filter((x) => x[1]).length, said: Math.round(xs.reduce((s, x) => s + x[0], 0) / xs.length), came: Math.round((100 * xs.filter((x) => x[1]).length) / xs.length) });
export function guessTable(all = GUESSES): { total: GuessRow; tens: GuessRow[]; areas: GuessRow[] } {
  const every = all.flatMap(([, , t]) => t);
  const tens = [50, 60, 70, 80, 90].map((lo) => ({ lo, xs: every.filter(([s]) => s >= lo && (s < lo + 10 || (lo === 90 && s <= 100))) })).filter((t) => t.xs.length);
  return {
    total: row("All", every), tens: tens.map((t) => row(t.lo === 90 ? "90 or more" : `${t.lo} to ${t.lo + 9}`, t.xs)),
    areas: [...new Set(all.map(([, a]) => a))].map((a) => row(a, all.filter(([, x]) => x === a).flatMap(([, , t]) => t))),
  };
}
