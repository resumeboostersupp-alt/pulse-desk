// fund2: the words and small sums of the tab "Hedge funds and other big investors" and of the one line on a stock's page.
// Everything a reader is told about what these figures are, and are not, stands here once and is tested (view.test.ts). Pure.
import type { Group, ListName, ListRow } from "./changes.ts";
import type { Code } from "./pack.ts";

export const TAB_NAME = "Hedge funds and other big investors";
export type Stamp = { quarter: string; before: string | null; filedFrom: string; filedTo: string };
export type StockName = { s: number; name: string; cls: string; ticker: string | null };
export type Row = ListRow & StockName;
export type ManagerRow = { cik: string; name: string; state: string; filed: string; value: number | null; stocks: number; top10: number | null };
export type Counts = { managers: number; both: number | null; doubles: number; unfit: number; oneManager: number | null; noTicker: number | null; unclear: number };
export type Home = { ready: false } | { ready: true; stamp: Stamp; lists: Record<Group, Partial<Record<ListName, Row[]>>>; managers: ManagerRow[]; counts: Counts };
export type Position = StockName & { shares: number; value: number | null; part: number | null; told: Code | null; change: number | null; money: number | null };
export type ManagerView = { cik: string; name: string; state: string; stamp: Stamp; filed: string; filedBefore: string | null; value: number | null; stocks: number; top10: number | null; turnover: number | null; options: number; unfit: "now" | "before" | null; secret: boolean; doubleOf: string | null; corrections: Array<{ filed: string; added: boolean }>; holds: Position[]; moves: Record<"bought" | "sold" | "new" | "closed", { n: number; rows: Position[] }> | null };
export type HolderRow = { cik: string; name: string; now: number; before: number; told: Code | null };
export type StockView = StockName & { stamp: Stamp; holders: number; was: number | null; shares: number; value: number | null; buyers: number | null; sellers: number | null; opened: number | null; closed: number | null; holds: HolderRow[]; bought: HolderRow[]; sold: HolderRow[] };
export type StockLineView = { s: number; holders: number; buyers: number | null; sellers: number | null; stamp: Stamp };
export type Found = { managers: Array<{ cik: string; name: string; state: string }>; stocks: StockName[] };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "30 Sep 2026" */
export const dayWords = (d: string): string => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const endOf = (d: string): string => `the end of ${MONTH[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** The sentences at the top of the tab, always there. */
export const topWords = (s: Stamp): string => `What large managers of US stocks held at ${endOf(s.quarter)}, as they told the SEC up to 45 days later. No short positions, no price paid, no day of purchase. They may have sold since.`;
export const NOBODY = "We call nobody here a hedge fund yet. Everyone who manages $100 million or more of US stocks must report, so banks, index houses and pension funds are in these lists too. Our rule for telling them apart has not been judged.";
export const NOTHING_YET = "We took the lists on this page down on January 2, 2027, because some figures were wrong. They come back once we have mended and checked them.";
export const ONE_QUARTER = "Only one quarter has been read so far. What was bought and sold shows once the quarter before it is in.";
export const MONEY_NOTE = "Money is the change in shares at the quarter-end price, not what was paid.";
/** Beside every figure of a list or a stock. */
export const asOf = (s: Stamp): string => `As of ${dayWords(s.quarter)}, filed ${dayWords(s.filedFrom)} to ${dayWords(s.filedTo)}`;
/** Beside every figure of one manager. */
export const asOfOne = (quarter: string, filed: string): string => `As of ${dayWords(quarter)}, filed ${dayWords(filed)}`;
export const since = (s: Stamp): string => (s.before ? `Changes since ${dayWords(s.before)}` : "");

export const LISTS: ReadonlyArray<{ k: ListName; label: string; what: string; pair: boolean }> = [
  { k: "mostBought", label: "Most bought", what: "Where all managers together added the most.", pair: true },
  { k: "mostSold", label: "Most sold", what: "Where all managers together cut the most.", pair: true },
  { k: "newPositions", label: "New positions", what: "Held now by managers who held none a quarter earlier. Shares handed out when a company was split off count too.", pair: true },
  { k: "closedPositions", label: "Closed positions", what: "Held a quarter earlier by managers who hold none now.", pair: true },
  { k: "widelyHeld", label: "Most widely held", what: "Held by the most managers.", pair: false },
  { k: "biggestBets", label: "Biggest bets", what: "One of a manager's three largest positions, and at least a tenth of its list.", pair: false },
];
/** The lists there are with one quarter, or with two. */
export const listsFor = (s: Stamp) => LISTS.filter((l) => s.before || !l.pair);

const n0 = (x: number) => Math.round(x).toLocaleString("en-US");
export const count = (n: number, one: string, many: string): string => `${n0(n)} ${n === 1 ? one : many}`;
/** Dollars, short: "$2.1 billion". */
export function dollars(x: number | null): string {
  if (x == null || !Number.isFinite(x)) return "not known";
  const a = Math.abs(x);
  for (const [size, word] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]] as const) if (a >= size * 0.9995) return `$${(a / size).toFixed(a >= 99.95 * size ? 0 : 1)} ${word}`;
  return `$${n0(a)}`;
}
export const share = (x: number | null): string => (x == null ? "not known" : x > 0 && x < 0.001 ? "under 0.1%" : `${(x * 100).toFixed(1)}%`);
const sides = (r: Pick<ListRow, "buyers" | "sellers">): string => (r.buyers == null || r.sellers == null ? "" : `${n0(r.buyers)} bought, ${n0(r.sellers)} sold`);
/** A row's figure and the line under the name. */
export function rowWords(k: ListName, r: ListRow): { figure: string; under: string } {
  const hold = `${count(r.holders, "manager holds it", "managers hold it")}`, both = sides(r);
  if (k === "mostBought" || k === "mostSold") return { figure: `${dollars(r.net)} ${(r.net ?? 0) < 0 ? "less" : "more"}`, under: both };
  if (k === "newPositions") return { figure: `new for ${n0(r.opened ?? 0)}`, under: both };
  if (k === "closedPositions") return { figure: `closed by ${n0(r.closed ?? 0)}`, under: r.holders ? `${n0(r.holders)} still hold it` : "nobody counted holds it now" };
  if (k === "biggestBets") return { figure: `big for ${n0(r.bets)}`, under: hold };
  return { figure: `held by ${n0(r.holders)}`, under: r.was == null ? (r.value == null ? "" : `worth ${dollars(r.value)} together`) : `${n0(r.was)} a quarter earlier${both ? `; ${both}` : ""}` };
}
/** What one manager did with one stock. pair: the store holds the quarter before. */
export function toldWords(t: Code | null, pair: boolean): string {
  if (t == null) return pair ? "first report" : "";
  return { bought: "bought more", sold: "sold some", new: "new", closed: "closed", same: "no change", "not told": "too small to tell" }[t];
}
/** The same with its size: "bought 1,200 more", "sold 300", "new", "closed, had 5,000". change in shares. */
export function didWords(t: Code | null, change: number | null, pair: boolean): string {
  if (change == null || (t !== "bought" && t !== "sold" && t !== "closed")) return toldWords(t, pair);
  const n = n0(Math.abs(change));
  return t === "bought" ? `bought ${n} more` : t === "sold" ? `sold ${n}` : `closed, had ${n}`;
}

/** The one line on a stock's page. */
export function stockLineWords(l: StockLineView): string {
  const held = `${count(l.holders, "large manager", "large managers")} held it on ${dayWords(l.stamp.quarter)}`;
  return `${held}${l.buyers == null || l.sellers == null || !l.stamp.before ? "" : `; since ${dayWords(l.stamp.before)}, ${n0(l.buyers)} bought and ${n0(l.sellers)} sold`}. Filed up to 45 days later.`;
}
/** What was left out of the lists and why, for the foot of the tab. */
export function leftOut(c: Counts): string[] {
  return [
    `${count(c.managers, "manager is", "managers are")} counted${c.both == null ? "" : `; ${n0(c.both)} of them reported in both quarters, and only those can be said to have bought or sold`}.`,
    ...(c.doubles ? [`${count(c.doubles, "report repeats", "reports repeat")} shares another manager already reports, so ${c.doubles === 1 ? "it is" : "they are"} left out of the lists.`] : []),
    ...(c.unfit ? [`${count(c.unfit, "report has", "reports have")} share counts or amounts that cannot be right, so ${c.unfit === 1 ? "it is" : "they are"} left out of every figure here.`] : []),
    ...(c.unclear ? [`For ${count(c.unclear, "stock", "stocks")} we could not settle a split or a new stock number, so no change is told.`] : []),
    ...(c.oneManager ? [`${count(c.oneManager, "stock is", "stocks are")} left out of most bought and most sold because one manager made at least half of the change.`] : []),
    ...(c.noTicker == null ? [] : [`${share(c.noTicker)} of the money is in names we have not matched to a ticker; they show under the name in the report.`]),
    "Only the first report of a quarter counts. Managers with less than $100 million, positions kept secret for a time, short positions and bonds are missing.",
  ];
}
/** On a manager's page when its figures are not fit to tell a change. */
export const unfitWords = (which: "now" | "before", s: Stamp): string => which === "now" ? "We do not trust the figures in this report: share counts or amounts in it cannot be right. They are shown as filed, count in no list, and no change is told." : `We do not trust the figures in its report for ${dayWords(s.before!)}, so no change since then is told.`;
/** Shortest text the search answers. */
export const SEARCH_LEAST = 2;
