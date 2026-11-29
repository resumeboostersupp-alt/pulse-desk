// Macro indicators and the states read from them. Pure arithmetic: the test
// script and the live page both import this file, so a state means the same
// thing when it is scored as when it is shown.
//
// Every state was written down before it was scored. Do not tune a threshold
// to make a row pass: add a new state instead and let it be scored cold.

export type Point = { d: string; v: number };

export type MacroSeries = {
  id: string;
  source: "fred" | "yahoo";
  name: string;
  unit: string;
  /** Calendar days between an observation's date and the day it can be acted on. */
  lagDays: number;
  note: string;
};

export const MACRO_SERIES: MacroSeries[] = [
  { id: "T10Y2Y", source: "fred", name: "10-year minus 2-year Treasury yield", unit: "pts", lagDays: 1, note: "Daily, published the next day." },
  { id: "T10Y3M", source: "fred", name: "10-year minus 3-month Treasury yield", unit: "pts", lagDays: 1, note: "Daily, published the next day." },
  { id: "DGS10", source: "fred", name: "10-year Treasury yield", unit: "%", lagDays: 1, note: "Daily, published the next day." },
  { id: "BAA10Y", source: "fred", name: "Baa corporate yield over the 10-year Treasury", unit: "pts", lagDays: 1, note: "Daily credit spread, published the next day." },
  { id: "VIXCLS", source: "fred", name: "VIX", unit: "", lagDays: 1, note: "Daily close." },
  { id: "ICSA", source: "fred", name: "Initial jobless claims", unit: "", lagDays: 6, note: "Week ending Saturday, published the following Thursday. Later revisions are small but are in this history." },
  { id: "DTWEXBGS", source: "fred", name: "Broad trade-weighted dollar", unit: "", lagDays: 4, note: "Daily value, published weekly." },
  { id: "CL=F", source: "yahoo", name: "Crude oil, front contract", unit: "$", lagDays: 1, note: "Daily close." },
];

export type MacroState = {
  id: string;
  series: string;
  label: string;
  /** null when there is not enough history to say. `i` is the newest usable observation. */
  on: (v: number[], i: number) => boolean | null;
};

const mean = (v: number[], i: number, n: number) => {
  if (i + 1 < n) return null;
  let sum = 0;
  for (let k = i - n + 1; k <= i; k++) sum += v[k];
  return sum / n;
};
const change = (v: number[], i: number, n: number) => (i < n ? null : v[i] - v[i - n]);
const ratio = (v: number[], i: number, n: number) => (i < n || v[i - n] <= 0 ? null : v[i] / v[i - n] - 1);
const test = (x: number | null, pass: (x: number) => boolean) => (x == null ? null : pass(x));

export const MACRO_STATES: MacroState[] = [
  { id: "curve2-inverted", series: "T10Y2Y", label: "Yield curve inverted (10-year under 2-year)", on: (v, i) => v[i] < 0 },
  { id: "curve3m-inverted", series: "T10Y3M", label: "Yield curve inverted (10-year under 3-month)", on: (v, i) => v[i] < 0 },
  { id: "curve-steepening", series: "T10Y2Y", label: "Curve steeper by half a point in 60 sessions", on: (v, i) => test(change(v, i, 60), (x) => x >= 0.5) },
  { id: "yield-surge", series: "DGS10", label: "10-year yield up half a point in 60 sessions", on: (v, i) => test(change(v, i, 60), (x) => x >= 0.5) },
  { id: "yield-drop", series: "DGS10", label: "10-year yield down half a point in 60 sessions", on: (v, i) => test(change(v, i, 60), (x) => x <= -0.5) },
  { id: "credit-wide", series: "BAA10Y", label: "Credit spread above its one-year average", on: (v, i) => test(mean(v, i, 250), (x) => v[i] > x) },
  { id: "credit-widening", series: "BAA10Y", label: "Credit spread wider by a quarter point in 20 sessions", on: (v, i) => test(change(v, i, 20), (x) => x >= 0.25) },
  { id: "vix-high", series: "VIXCLS", label: "VIX at 25 or more", on: (v, i) => v[i] >= 25 },
  { id: "vix-low", series: "VIXCLS", label: "VIX at 14 or less", on: (v, i) => v[i] <= 14 },
  {
    id: "claims-rising",
    series: "ICSA",
    label: "Jobless claims: 4-week average 5% over the 26-week average",
    on: (v, i) => {
      const short = mean(v, i, 4);
      const long = mean(v, i, 26);
      return short == null || long == null ? null : short > long * 1.05;
    },
  },
  { id: "dollar-strong", series: "DTWEXBGS", label: "Dollar above its 200-session average", on: (v, i) => test(mean(v, i, 200), (x) => v[i] > x) },
  { id: "oil-spike", series: "CL=F", label: "Oil up 20% in 60 sessions", on: (v, i) => test(ratio(v, i, 60), (x) => x >= 0.2) },
  { id: "oil-slump", series: "CL=F", label: "Oil down 20% in 60 sessions", on: (v, i) => test(ratio(v, i, 60), (x) => x <= -0.2) },
];

export const MACRO_TARGETS: Array<[string, string]> = [
  ["SPY", "S&P 500"], ["IWM", "Small caps"], ["XLK", "Technology"], ["XLF", "Financials"], ["XLE", "Energy"],
  ["XLV", "Health care"], ["XLY", "Discretionary"], ["XLP", "Staples"], ["XLU", "Utilities"], ["XLI", "Industrials"],
  ["XLB", "Materials"], ["XLRE", "Real estate"], ["XLC", "Communication"], ["TLT", "Long Treasuries"], ["GLD", "Gold"],
];

/** Sessions ahead that every macro test looks. */
export const MACRO_HORIZON = 20;

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

/**
 * Index of the newest observation that was public on `day`, or -1.
 * `points` must be sorted by date. Nothing dated after `day - lagDays` is used.
 */
export function usableIndex(points: Point[], day: string, lagDays: number): number {
  const limit = addDays(day, -lagDays);
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].d <= limit) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Whether a state was on, using only what was public on `day`. */
export function stateOn(state: MacroState, points: Point[], values: number[], day: string): boolean | null {
  const series = MACRO_SERIES.find((s) => s.id === state.series);
  if (!series) return null;
  const i = usableIndex(points, day, series.lagDays);
  return i < 0 ? null : state.on(values, i);
}

/** Bottom and top of a 95% Wilson interval. */
export function interval(hits: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  const z = 1.96;
  const p = hits / n;
  const den = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const marg = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [(centre - marg) / den, (centre + marg) / den];
}

export type Half = { hits: number; n: number; baseHits: number; baseN: number };

/**
 * A state counts only if it shows in both halves of history, in the same
 * direction, with the 95% range clear of that half's any-day rate. One half
 * alone is what chance looks like when many states are tried on many markets.
 */
export function macroVerdict(first: Half, second: Half): "higher in both halves" | "lower in both halves" | "too few" | "no edge" {
  if (first.n < 20 || second.n < 20 || !first.baseN || !second.baseN) return "too few";
  const sides = [first, second].map((half) => {
    const [low, high] = interval(half.hits, half.n);
    const base = half.baseHits / half.baseN;
    return low > base ? 1 : high < base ? -1 : 0;
  });
  if (sides[0] === 1 && sides[1] === 1) return "higher in both halves";
  if (sides[0] === -1 && sides[1] === -1) return "lower in both halves";
  return "no edge";
}
