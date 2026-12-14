// The forward record of every range the site shows (models5 stage A, 2026-12-12). Pure rules; range-record.server.ts
// reads and writes. Register: 2026-12-12-m5-shown-ranges-forward (the ranges already on screen) and
// 2026-12-12-m5-conformal-stocks-forward (the conformal stock ranges, the challenger).
//
// Two kinds of `estimates` row:
//   "m5-range"             one range for one market and target period (cross-asset week or month, stock-fund week, a
//                          stock's 12-month range). Graded from the issuing reader's own series after the period ends.
//   "m5-stock-ranges-day"  one row a week (its last closed session) holding, for every stock with enough stored closes:
//                          the conformal 5- and 20-session ranges, and beside them the swing drawer's 20-session
//                          interval and expected swing where the swing step read the stock that session.
//                          Graded from closes_daily 20 sessions later.
// No row is ever rewritten. Nothing here changes what a page shows.
import { ewmaVariance, inside, intervalScore, liveRange, type FrozenTable } from "./conformal.ts";

export const RANGE_KIND = "m5-range";
export const STOCK_DAY_KIND = "m5-stock-ranges-day";
export const SHOWN_ID = "2026-12-12-m5-shown-ranges-forward";
export const CONFORMAL_FWD_ID = "2026-12-12-m5-conformal-stocks-forward";
export const HORIZONS_FWD_ID = "2026-12-13-m5-drawer-horizons-forward";
export const ASSETS_FWD_ID = "2026-12-13-m5-conformal-assets-forward";

export const RECORD_RULE = {
  /** Stored closes a stock needs through the session (the history test's 120 bars plus the close itself). */
  minCloses: 121,
  minPrice: 1,
  /** A one-session move beyond this, or under its inverse, drops the stock: the stored closes may hold a split. */
  splitFactor: 3,
  /** Sessions with at least this many stocks stored are written and graded. */
  minUniverse: 500,
  horizons: [5, 20] as const,
  /** The read bars of 2026-12-12-m5-shown-ranges-forward. */
  readAt: 60,
  readPeriods: 12,
  holding: [0.74, 0.86] as const,
} as const;

export type RangeModel = "xasset" | "stock-fund" | "price-12m" | "conformal-asset";
export const MODEL_WORDS: Record<Exclude<RangeModel, "conformal-asset"> | "conformal-asset-5" | "conformal-asset-20" | "drawer-interval" | "drawer-swing" | "conformal-5" | "conformal-20", { name: string; says: string; history: string; registerId: string }> = {
  xasset: { name: "Weekly and monthly ranges (funds, currencies)", says: "80 in 100", history: "passed in part on history: the shown classes held 79 to 81 in 100", registerId: "2026-12-02-range-calibration" },
  "stock-fund": { name: "Stock-fund weekly range", says: "80 in 100", history: "passed for foreign stock funds on history: held 81 in 100", registerId: "2026-12-02-stock-fund-range-repair" },
  "price-12m": { name: "12-month price range for a stock", says: "80 in 100", history: "passed on history: held 78 in 100 (76 and 80 in the halves; 40 to 48 for ranges set in 2007 and 2008)", registerId: "2026-12-02-price-target-12m" },
  "drawer-interval": { name: "Swing drawer: 20-session return interval", says: "8 in 10", history: "did not pass on history: held 77 in 100", registerId: "2026-12-08-sw2-horizons-history" },
  "drawer-swing": { name: "Swing drawer: expected 20-session swing", says: "one expected swing either way", history: "the size forecast passed on history; how often a move stays inside one swing was never measured", registerId: "2026-12-08-sw2-horizons-history" },
  "conformal-5": { name: "Stock range, 5 sessions (new version, conformal)", says: "80 in 100", history: "passed on history: held 79 in 100 of 519,749 (78 and 80 in the halves; 79 in earnings weeks, where the older table held 55); survivors only", registerId: "2026-12-12-m5-conformal-stocks-history" },
  "conformal-20": { name: "Stock range, 20 sessions (new version, conformal)", says: "80 in 100", history: "passed on history: held 79 in 100 of 501,449 (78 and 80 in the halves; 79 in windows holding a report, where the older table held 69); survivors only", registerId: "2026-12-12-m5-conformal-stocks-history" },
  "conformal-asset-5": { name: "Fund, coin and currency range, 5 bars (new version, conformal)", says: "80 in 100", history: "passed on history: held 80 in 100 of 35,339 (every class and swing third 76 to 84)", registerId: "2026-12-12-m5-conformal-assets-history" },
  "conformal-asset-20": { name: "Fund, coin and currency range, 20 bars (new version, conformal)", says: "80 in 100", history: "passed on history: held 79 in 100 of 35,094 (every class and swing third 76 to 84)", registerId: "2026-12-12-m5-conformal-assets-history" },
};

// ------------------------------------------------------------------ "m5-range" rows

export type RangeDetail = {
  test: string;
  model: RangeModel;
  market: string;
  horizon: string;
  origin: string;
  target: string;
  /** Low and high LOG moves from the origin, by level. */
  edges: Array<{ level: number; lo: number; hi: number }>;
  originValue: number;
  writtenAt: string;
  /** Conformal rows only: the group read and the frozen table's last outcome date. */
  group?: string;
  tableThrough?: string;
};
export type RangeOutcome = { move: number; inside: Record<string, boolean>; side: "inside" | "below" | "above"; through: string; gradedOn: string } | { dropped: string; gradedOn: string };

/** The row for one issued range ([level, low log move, high log move, ...] as ranges.ts and stock-ranges-live.ts print them). */
export function rangeRow(args: { model: RangeModel; market: string; horizon: string; origin: string; target: string; period: string; originValue: number; ranges: ReadonlyArray<readonly number[]>; now: string; group?: string; tableThrough?: string }): { subject: string; slot: string; dueAt: string; quoted: number; detail: RangeDetail } | null {
  const edges = args.ranges.map((r) => ({ level: r[0], lo: r[1], hi: r[2] })).filter((e) => Number.isFinite(e.lo) && Number.isFinite(e.hi) && e.hi > e.lo);
  if (!edges.some((e) => Math.abs(e.level - 0.8) < 1e-9) || !(args.originValue > 0)) return null;
  // Written only while the target period is still open.
  if (args.target < args.now.slice(0, 10)) return null;
  return {
    subject: `${args.model}:${args.market}:${args.horizon}`,
    slot: args.period,
    dueAt: new Date(Date.parse(`${args.target}T22:00:00Z`) + 86400_000).toISOString(),
    quoted: 0.8,
    detail: { test: args.model === "conformal-asset" ? ASSETS_FWD_ID : SHOWN_ID, model: args.model, market: args.market, horizon: args.horizon, origin: args.origin, target: args.target, edges, originValue: args.originValue, writtenAt: args.now, ...(args.group ? { group: args.group } : {}), ...(args.tableThrough ? { tableThrough: args.tableThrough } : {}) },
  };
}

/**
 * Grades one range from the issuing reader's series: the sum of its log returns dated after the origin and on or
 * before the target, both sides from the same read. Null while the period's last row is not in yet.
 */
export function gradeRange(detail: RangeDetail, series: { dates: readonly string[]; ret: ArrayLike<number> }, today: string): RangeOutcome | null {
  const n = series.dates.length;
  if (!n) return null;
  const newest = series.dates[n - 1];
  // The period is over once a row after the target exists, or the target day itself is in and two days have passed.
  if (!(newest > detail.target || (newest === detail.target && today > detail.target))) return null;
  const i0 = series.dates.indexOf(detail.origin);
  if (i0 < 0) return { dropped: "the origin row is no longer in the series", gradedOn: today };
  let move = 0, through = detail.origin;
  for (let k = i0 + 1; k < n && series.dates[k] <= detail.target; k++) { move += series.ret[k]; through = series.dates[k]; }
  if (through === detail.origin) return { dropped: "no row inside the target period", gradedOn: today };
  const ins: Record<string, boolean> = {};
  for (const e of detail.edges) ins[String(e.level)] = move >= e.lo && move <= e.hi;
  const e80 = detail.edges.find((e) => Math.abs(e.level - 0.8) < 1e-9)!;
  return { move, inside: ins, side: move < e80.lo ? "below" : move > e80.hi ? "above" : "inside", through, gradedOn: today };
}

// ------------------------------------------------------------------ "m5-stock-ranges-day" rows

/**
 * [symbol, close, group5, lo5, hi5, group20, lo20, hi20, drawerLo, drawerHi, drawerSwing, hit5, dd5]: conformal edges
 * are prices; the drawer's interval is returns; hit5 and dd5 are the drawer's chances of a close 5% higher or lower
 * within 20 sessions (2026-12-13-m5-drawer-horizons-forward). Null where not issued.
 */
export type StockRow = [string, number, string | null, number | null, number | null, string | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null];
export type StockDayDetail = { tests: string[]; day: string; tableThrough: { h5: string | null; h20: string | null }; conformal: boolean; rows: StockRow[]; universe: number; dropped: number; note: string | null; writtenAt: string };

export type Drawer = { lo: number | null; hi: number | null; swing: number | null; hit5?: number | null; dd5?: number | null };
export type Closes = { d: readonly string[]; c: readonly number[] };

const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * The week's row for session `day`.
 *   series     stored closes per stock (close x adj_factor), ascending, through `day` or later
 *   earnings   the next stored report date per stock
 *   windowEnd  the session 5 and 20 sessions after `day` (the calendar's dates)
 *   tables     the frozen conformal tables, or null when the history test did not pass (then only the drawer's
 *              figures are recorded)
 */
export function stockDay(args: { day: string; series: ReadonlyMap<string, Closes>; earnings: ReadonlyMap<string, string>; windowEnd: { h5: string; h20: string }; tables: { h5: FrozenTable; h20: FrozenTable } | null; drawer: ReadonlyMap<string, Drawer>; now: string }): StockDayDetail {
  const R = RECORD_RULE;
  type Pre = { symbol: string; close: number; sigma: number; rv: number };
  const pre: Pre[] = [];
  let dropped = 0;
  for (const [symbol, s] of args.series) {
    const iD = s.d.indexOf(args.day);
    if (iD < 0) continue;
    const c = s.c.slice(Math.max(0, iD - 399), iD + 1);
    if (c.length < R.minCloses || !(c[c.length - 1] >= R.minPrice)) { dropped++; continue; }
    const ret = new Float64Array(c.length - 1);
    let bad = false;
    for (let i = 1; i < c.length; i++) {
      const q = c[i] / c[i - 1];
      if (!(q > 0) || (i >= c.length - 60 && (q > R.splitFactor || q < 1 / R.splitFactor))) { bad = true; break; }
      ret[i - 1] = Math.log(q);
    }
    if (bad) { dropped++; continue; }
    const v = ewmaVariance(ret);
    const sigma = Math.sqrt(v[v.length - 1]);
    let sq = 0;
    for (let i = ret.length - 60; i < ret.length; i++) sq += ret[i] * ret[i];
    if (!(sigma > 0)) { dropped++; continue; }
    pre.push({ symbol, close: c[c.length - 1], sigma, rv: Math.sqrt(sq / 60) });
  }
  // Thirds of the 60-session swing among the session's universe, cut as the history test cuts them.
  const sorted = pre.map((p) => p.rv).sort((a, b) => a - b);
  const a = sorted[Math.floor(sorted.length / 3)], b = sorted[Math.floor((2 * sorted.length) / 3)];
  const third = (rv: number) => (rv < a ? "calm" : rv < b ? "middling" : "wild");
  const rows: StockRow[] = [];
  const useTables = args.tables != null && pre.length >= R.minUniverse;
  for (const p of pre) {
    const e = args.earnings.get(p.symbol);
    const dr = args.drawer.get(p.symbol) ?? null;
    let g5: string | null = null, g20: string | null = null, r5 = null, r20 = null;
    if (useTables) {
      g5 = `${e && e > args.day && e <= args.windowEnd.h5 ? "report" : "plain"}|${third(p.rv)}`;
      g20 = `${e && e > args.day && e <= args.windowEnd.h20 ? "report" : "plain"}|${third(p.rv)}`;
      r5 = liveRange(args.tables!.h5, g5, p.close, p.sigma, 0.8);
      r20 = liveRange(args.tables!.h20, g20, p.close, p.sigma, 0.8);
    }
    if (!r5 && !r20 && !dr) continue;
    const chance = (x: number | null | undefined) => (x != null && x >= 0 && x <= 1 ? round(x) : null);
    rows.push([p.symbol, round(p.close), r5 ? g5 : null, r5 ? round(r5.low) : null, r5 ? round(r5.high) : null, r20 ? g20 : null, r20 ? round(r20.low) : null, r20 ? round(r20.high) : null, dr?.lo != null ? round(dr.lo, 5) : null, dr?.hi != null ? round(dr.hi, 5) : null, dr?.swing != null ? round(dr.swing, 5) : null, chance(dr?.hit5), chance(dr?.dd5)]);
  }
  const through = (t: FrozenTable | undefined) => (useTables && t ? t.through : null);
  return {
    tests: [SHOWN_ID, HORIZONS_FWD_ID, ...(useTables ? [CONFORMAL_FWD_ID] : [])],
    day: args.day,
    tableThrough: { h5: through(args.tables?.h5), h20: through(args.tables?.h20) },
    conformal: useTables,
    rows,
    universe: pre.length,
    dropped,
    note: args.tables == null ? "conformal ranges not written: their history test has not passed" : pre.length < R.minUniverse ? `conformal ranges not written: only ${pre.length} stocks stored` : "the history test's $1M dollar-volume floor is not applied: the store holds no volume",
    writtenAt: args.now,
  };
}

export type Tally = { n: number; held: number; below: number; above: number };
const tally0 = (): Tally => ({ n: 0, held: 0, below: 0, above: 0 });
function add(t: Tally, low: number, high: number, x: number): void {
  t.n++;
  if (x < low) t.below++;
  else if (x > high) t.above++;
  else t.held++;
}

export type StockDayOutcome = {
  day: string;
  out5: string;
  out20: string;
  graded: number;
  dropped: number;
  conformal5: Tally;
  conformal20: Tally;
  byGroup5: Record<string, Tally>;
  byGroup20: Record<string, Tally>;
  drawer: Tally;
  /** Moves inside one expected swing either way. */
  swing: { n: number; within: number };
  /** Stocks with both a conformal 20-session range and the drawer's interval: held counts and summed interval scores (log-move units). */
  both: { n: number; conformalHeld: number; drawerHeld: number; conformalScore: number; drawerScore: number };
  width: { conformal5: number; conformal20: number; drawer: number };
  /** The drawer's chances and their outcomes, one entry per stock that had either: [symbol, hit5, closed 5% higher, dd5, closed 5% lower] (1/0). */
  chances?: Array<[string, number | null, 0 | 1, number | null, 0 | 1]>;
};

/** Grades a week's row from stored closes. `out5`/`out20` are the sessions 5 and 20 after the row's day. */
export function gradeStockDay(detail: StockDayDetail, series: ReadonlyMap<string, Closes>, out5: string, out20: string): StockDayOutcome {
  const R = RECORD_RULE;
  const o: StockDayOutcome = { day: detail.day, out5, out20, graded: 0, dropped: 0, conformal5: tally0(), conformal20: tally0(), byGroup5: {}, byGroup20: {}, drawer: tally0(), swing: { n: 0, within: 0 }, both: { n: 0, conformalHeld: 0, drawerHeld: 0, conformalScore: 0, drawerScore: 0 }, width: { conformal5: 0, conformal20: 0, drawer: 0 }, chances: [] };
  for (const [symbol, close, g5, lo5, hi5, g20, lo20, hi20, dLo, dHi, dSwing, hit5, dd5] of detail.rows) {
    const s = series.get(symbol);
    const i0 = s ? s.d.indexOf(detail.day) : -1;
    const i5 = s ? s.d.indexOf(out5) : -1;
    const i20 = s ? s.d.indexOf(out20) : -1;
    if (!s || i0 < 0 || i5 !== i0 + 5 || i20 !== i0 + 20) { o.dropped++; continue; }
    const path = s.c.slice(i0, i20 + 1);
    if (path.some((c, i) => !(c > 0) || (i > 0 && (c / path[i - 1] > R.splitFactor || c / path[i - 1] < 1 / R.splitFactor)))) { o.dropped++; continue; }
    // The stored closes may since have been put on a new share basis: outcomes are scaled to the basis the row was written on.
    const k = close / path[0];
    const c5 = path[5] * k, c20 = path[20] * k;
    o.graded++;
    if (lo5 != null && hi5 != null) {
      add(o.conformal5, lo5, hi5, c5);
      add((o.byGroup5[g5 ?? "pooled"] ??= tally0()), lo5, hi5, c5);
      o.width.conformal5 += Math.log(hi5 / lo5);
    }
    const y = Math.log(c20 / close);
    if (lo20 != null && hi20 != null) {
      add(o.conformal20, lo20, hi20, c20);
      add((o.byGroup20[g20 ?? "pooled"] ??= tally0()), lo20, hi20, c20);
      o.width.conformal20 += Math.log(hi20 / lo20);
    }
    if (dLo != null && dHi != null && 1 + dLo > 0) {
      const ret = c20 / close - 1;
      add(o.drawer, dLo, dHi, ret);
      o.width.drawer += Math.log((1 + dHi) / (1 + dLo));
      if (lo20 != null && hi20 != null) {
        o.both.n++;
        o.both.conformalHeld += inside(lo20, hi20, c20) ? 1 : 0;
        o.both.drawerHeld += ret >= dLo && ret <= dHi ? 1 : 0;
        o.both.conformalScore += intervalScore(Math.log(lo20 / close), Math.log(hi20 / close), y, 0.2);
        o.both.drawerScore += intervalScore(Math.log(1 + dLo), Math.log(1 + dHi), y, 0.2);
      }
    }
    if (dSwing != null && dSwing > 0) {
      o.swing.n++;
      if (Math.abs(y) <= dSwing) o.swing.within++;
    }
    if (hit5 != null || dd5 != null) {
      // The history test's close-based definition: some close in the 20 sessions after at least 5% above (below) the session's close.
      const after = path.slice(1);
      const up = after.some((c) => c / path[0] >= 1.05) ? 1 : 0;
      const down = after.some((c) => c / path[0] <= 0.95) ? 1 : 0;
      o.chances!.push([symbol, hit5 ?? null, up, dd5 ?? null, down]);
    }
  }
  return o;
}

// ------------------------------------------------------------------ the running record, for the page

export type ModelRecord = {
  id: keyof typeof MODEL_WORDS;
  name: string;
  says: string;
  history: string;
  registerId: string;
  written: number;
  graded: number;
  periods: number;
  held: number | null;
  below: number | null;
  above: number | null;
  first: string | null;
  last: string | null;
  state: "too few to read" | "holding" | "not holding" | "recording";
  line: string;
};

/**
 * dataaudit9 G1: the read rule of 2026-12-12-m5-conformal-stocks-forward, which the conformal stock ranges were read
 * under the shown-ranges rule (60 ranges, 74 to 86) instead of: READ at 12 graded weeks with at least 5,000 graded
 * ranges per horizon; PASS (shown "holding") when held 77 to 83 in 100 overall, and 74 to 86 for windows with a stored
 * report and for each swing third, each of those holding 500 or more. The register is unchanged; this is its rule.
 */
export const CONFORMAL_STOCK_RULE = { readAt: 5000, readPeriods: 12, holding: [0.77, 0.83] as const, groupHolding: [0.74, 0.86] as const, groupMin: 500 } as const;

/** The groups the conformal entry checks, summed from the "report|calm"-style keys: windows with a report, and each swing third. */
export function conformalGroups(byGroup: Readonly<Record<string, Tally>>): Array<{ label: string; n: number; held: number }> {
  const sum = (keep: (k: string) => boolean) => Object.entries(byGroup).filter(([k]) => keep(k)).reduce((t, [, x]) => ({ n: t.n + x.n, held: t.held + x.held }), { n: 0, held: 0 });
  return [
    { label: "windows with a report", ...sum((k) => k.startsWith("report|")) },
    ...(["calm", "middling", "wild"] as const).map((third) => ({ label: `the ${third} third`, ...sum((k) => k.endsWith(`|${third}`)) })),
  ];
}

export function modelRecord(id: keyof typeof MODEL_WORDS, t: Tally, written: number, periods: number, first: string | null, last: string | null, opts: { level?: boolean; readAt?: number; readPeriods?: number; holding?: readonly [number, number]; groups?: ReadonlyArray<{ label: string; n: number; held: number }>; groupHolding?: readonly [number, number]; groupMin?: number } = {}): ModelRecord {
  const R = RECORD_RULE;
  const w = MODEL_WORDS[id];
  const held = t.n ? t.held / t.n : null;
  const readAt = opts.readAt ?? R.readAt;
  const readPeriods = opts.readPeriods ?? R.readPeriods;
  const band = opts.holding ?? R.holding;
  const ready = t.n >= readAt && periods >= readPeriods;
  const leveled = opts.level !== false;
  const gBand = opts.groupHolding ?? R.holding;
  const outside = (opts.groups ?? []).filter((g) => g.n >= (opts.groupMin ?? 0) && g.n > 0 && (g.held / g.n < gBand[0] || g.held / g.n > gBand[1]));
  const state: ModelRecord["state"] = !ready ? "too few to read" : !leveled ? "recording" : held! >= band[0] && held! <= band[1] && !outside.length ? "holding" : "not holding";
  const pc = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)} in 100`);
  const line = !t.n
    ? `${written.toLocaleString("en-US")} written, none graded yet.`
    : !ready
      ? `Live: ${t.held.toLocaleString("en-US")} of ${t.n.toLocaleString("en-US")} held so far (${periods} period${periods === 1 ? "" : "s"}): too few to read (it needs ${readAt.toLocaleString("en-US")} over ${readPeriods} periods).`
      : `Live: said ${w.says}; held ${pc(held)} of ${t.n.toLocaleString("en-US")} over ${periods} periods${leveled ? ` (${state}${outside.length ? `: ${outside.map((g) => `${g.label} held ${pc(g.held / g.n)}`).join(", ")}` : ""})` : ""}.`;
  return { id, name: w.name, says: w.says, history: w.history, registerId: w.registerId, written, graded: t.n, periods, held, below: t.n ? t.below / t.n : null, above: t.n ? t.above / t.n : null, first, last, state, line };
}
