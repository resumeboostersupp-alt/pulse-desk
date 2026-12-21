// ratings2 (2026-12-21): the Screener's columns worked out a second time from the stored closes, for the ratings audits
// (/api/collect?only=audit1&family=screener). Pure, and written without the site's own figure code (screener-every.ts,
// indicators.ts, asset-signal.ts): a mistake there cannot hide here. Only the NYSE calendar is shared.
import { previousSession } from "../nyse-calendar.ts";

export type Bar = { day: string; close: number; volume: number | null };
export type Shown = {
  symbol: string; day: string | null; close: number | null; ret1: number | null; ret5: number | null; ret20: number | null; z: number | null; range52: number | null;
  high52: boolean | null; high63: boolean | null; low63: boolean | null; reading: string | null; dollarVol: number | null; relVol: number | null; why: string | null; inScan: boolean;
};
export type Expected = { close: number | null; ret1: number | null; ret5: number | null; ret20: number | null; z: number | null; range52: number | null; high52: boolean | null; high63: boolean | null; low63: boolean | null; reading: string | null; relVol: number | null };
/** same; differs; blank (nothing shown, and the closes give none either); unread (nothing shown though the closes give one). */
export type Cell = "same" | "differs" | "blank" | "unread" | "unchecked";

const DAY = 86_400_000;
const back = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10);
const avg = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** An average that starts at the mean of the first n values and then moves by `alpha` of each step. */
function running(xs: readonly number[], n: number, alpha: number): number[] {
  if (xs.length < n) return [];
  const out = [avg(xs.slice(0, n))];
  for (const x of xs.slice(n)) out.push(out[out.length - 1] + alpha * (x - out[out.length - 1]));
  return out;
}

/** The close as of a calendar day: the last one on or before it. */
const asOf = (bars: readonly Bar[], day: string) => {
  let got: number | null = null;
  for (const b of bars) if (b.day <= day) got = b.close;
  return got;
};
const over = (bars: readonly Bar[], end: string, days: number): number | null => {
  const from = back(end, days);
  if (!bars.length || bars[0].day > from) return null;
  const a = asOf(bars, from);
  const b = asOf(bars, end);
  return a && b ? b / a - 1 : null;
};

/** buy, sell or other, by the registered rule's words (null: under 210 closes or no 3 months of SPY). */
export function readingOf(bars: readonly Bar[], spy: readonly Bar[]): "buy" | "sell" | "other" | null {
  const c = bars.map((b) => b.close);
  const end = bars[bars.length - 1]?.day;
  if (!end || c.length < 210) return null;
  const mine = over(bars, end, 91);
  const its = over(spy, end, 91);
  if (mine == null || its == null) return null;
  const close = c[c.length - 1];
  const s50 = avg(c.slice(-50));
  const s200 = avg(c.slice(-200));
  const step = c.slice(1).map((x, i) => x - c[i]);
  const g = running(step.map((x) => Math.max(0, x)), 14, 1 / 14).pop()!;
  const l = running(step.map((x) => Math.max(0, -x)), 14, 1 / 14).pop()!;
  const rsi = g + l === 0 ? 50 : (100 * g) / (g + l);
  const fast = running(c, 12, 2 / 13);
  const slow = running(c, 26, 2 / 27);
  const line = slow.map((x, i) => fast[i + 14] - x);
  const signal = running(line, 9, 0.2).pop()!;
  const up = line[line.length - 1] > signal;
  if (close > s50 && s50 > s200 && up && rsi >= 40 && rsi <= 70 && mine > its) return "buy";
  if (close < s50 && s50 < s200 && !up && rsi >= 30 && rsi <= 60 && mine < its) return "sell";
  return "other";
}

/** Every column the closes can give, measured at the last bar. */
export function expectedOf(bars: readonly Bar[], spy: readonly Bar[]): Expected {
  const none: Expected = { close: null, ret1: null, ret5: null, ret20: null, z: null, range52: null, high52: null, high63: null, low63: null, reading: null, relVol: null };
  const last = bars[bars.length - 1];
  if (!last) return none;
  const c = bars.map((b) => b.close);
  const sessions: string[] = [last.day];
  while (sessions.length < 24) sessions.push(previousSession(sessions[sessions.length - 1]));
  const move = (k: number, slack: number) => {
    const from = sessions.slice(k, k + slack + 1).map((d) => bars.find((b) => b.day === d)).find(Boolean);
    return from ? last.close / from.close - 1 : null;
  };
  const ret1 = move(1, 0);
  let z: number | null = null;
  let high63: boolean | null = null;
  let low63: boolean | null = null;
  if (c.length >= 64) {
    const logs = c.slice(-22, -1).map((x, i, a) => (i ? Math.log(x / a[i - 1]) : 0)).slice(1);
    const m = avg(logs);
    const sd = Math.sqrt(avg(logs.map((x) => (x - m) ** 2)));
    z = ret1 != null && sd > 1e-9 ? Math.log(last.close / c[c.length - 2]) / sd : null;
    high63 = last.close >= Math.max(...c.slice(-63));
    low63 = last.close <= Math.min(...c.slice(-63));
  }
  let range52: number | null = null;
  let high52: boolean | null = null;
  if (bars[0].day <= back(last.day, 357)) {
    const year = bars.filter((b) => b.day > back(last.day, 364)).map((b) => b.close);
    const [lo, hi] = [Math.min(...year), Math.max(...year)];
    range52 = hi > lo ? (last.close - lo) / (hi - lo) : null;
    high52 = hi > lo ? last.close >= hi : null;
  }
  const vols = bars.slice(-21, -1).map((b) => b.volume).filter((v): v is number => v != null && v > 0);
  return { close: last.close, ret1, ret5: move(5, 2), ret20: move(20, 2), z, range52, high52, high63, low63, reading: readingOf(bars, spy), relVol: last.volume && vols.length >= 15 ? last.volume / avg(vols) : null };
}

const TOLERANCE: Partial<Record<keyof Expected, number>> = { close: 0.005, ret1: 0.002, ret5: 0.003, ret20: 0.004, z: 0.15, range52: 0.01, relVol: 0.05 };
export const COLUMNS = ["close", "ret1", "ret5", "ret20", "z", "range52", "high52", "high63", "low63", "reading", "relVol"] as const;
export type Column = (typeof COLUMNS)[number];

/** One shown cell against the recomputed one. A close and a volume multiple are judged relatively, the rest in points. */
export function cellOf(col: Column, shown: number | boolean | string | null, want: number | boolean | string | null): Cell {
  if (shown == null) return want == null ? "blank" : "unread";
  if (want == null) return "unchecked";
  if (typeof shown === "number" && typeof want === "number") {
    const gap = col === "close" || col === "relVol" ? Math.abs(shown / want - 1) : Math.abs(shown - want);
    return gap <= TOLERANCE[col]! ? "same" : "differs";
  }
  if (col === "reading") return (shown === "watch" || shown === "none" ? "other" : shown) === want ? "same" : "differs";
  return shown === want ? "same" : "differs";
}

export type Audited = { symbol: string; inScan: boolean; day: string | null; bars: number; from: string; cells: Record<Column, Cell>; off: Array<[Column, unknown, unknown]> };
export function auditRow(r: Shown, bars: readonly Bar[], spy: readonly Bar[], from: string): Audited {
  const upTo = bars.filter((b) => r.day != null && b.day <= r.day);
  const measured = upTo[upTo.length - 1]?.day === r.day;
  const want = expectedOf(measured ? upTo : [], spy.filter((b) => r.day != null && b.day <= r.day));
  const cells = {} as Record<Column, Cell>;
  const off: Audited["off"] = [];
  const short = (x: unknown) => (typeof x === "number" ? Math.round(x * 1e4) / 1e4 : x);
  for (const k of COLUMNS) {
    cells[k] = cellOf(k, r[k], want[k]);
    if (cells[k] === "differs" || cells[k] === "unread") off.push([k, short(r[k]), short(want[k])]);
  }
  return { symbol: r.symbol, inScan: r.inScan, day: r.day, bars: upTo.length, from, cells, off };
}

/** Per column: how many cells are the same, differ, are blank, unread or unchecked. */
export function tally(rows: readonly Audited[]): Record<Column, Record<Cell, number>> {
  const out = {} as Record<Column, Record<Cell, number>>;
  for (const k of COLUMNS) {
    out[k] = { same: 0, differs: 0, blank: 0, unread: 0, unchecked: 0 };
    for (const r of rows) out[k][r.cells[k]]++;
  }
  return out;
}
