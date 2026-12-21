// pipeline7 (owner 2026-12-21: "upgrade all data from end to end ... debug everything in our data and formulas"): the
// scan store's three ingest faults audit1 found, as pure rules (the database side is scan-repair.server.ts).
//
//   backfillRewrite  the nightly scan's nine earlier sessions replace their stored rows (the official close wins over a
//                    read taken before it: BRK-A 2026-11-30 867,565 kept against the official 860,800), unless the
//                    stock's share basis moved between the two reads (a split inside the window).
//   gapFills         a session missing inside a stock's stored run of closes_daily (Yahoo's answer lacked it: 232
//                    stocks) is filled from Marketstack's stored bar for that session, only where the same listing's
//                    stored bars agree with closes_daily on the nearest stored sessions before and after it (a wrong
//                    listing, AMX in pesos, or another share basis never fills a gap).
//   remeasure        each stored scan row measured again from closes_daily by NYSE session (screens.ts sessionMetrics);
//                    a row whose figures differ is rewritten, on the row's own share basis.
// Registered tests read screen_days and closes_daily: amendment 2026-12-21-pipeline7-scan-store-by-session came first.
import { addDays, isSession, previousSession } from "../nyse-calendar.ts";
import { sessionMetrics, SCREENS, type DayMetrics, type ScreenId } from "../screens.ts";

/** A stored close's share basis is the same when tonight's close is within this of it on the median earlier day. */
export const SAME_BASIS = 0.002;
/** A single earlier session more than this apart is not a pre-close read but something else: it is kept as stored. */
export const REWRITE_MAX_APART = 0.1;

export type DayClose = { symbol: string; day: string; close: number };

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 1;
};

/** Which of tonight's earlier-session rows replace their stored rows. Rows with no stored row are not listed (they are new). */
export function backfillRewrite(fresh: readonly DayClose[], stored: readonly DayClose[]): { rewrite: DayClose[]; basisMoved: number; apart: number } {
  const old = new Map(stored.map((r) => [`${r.symbol}|${r.day}`, r.close]));
  const by = new Map<string, Array<{ row: DayClose; ratio: number }>>();
  for (const r of fresh) {
    const o = old.get(`${r.symbol}|${r.day}`);
    if (!(o != null && o > 0 && r.close > 0)) continue;
    const list = by.get(r.symbol) ?? [];
    list.push({ row: r, ratio: r.close / o });
    by.set(r.symbol, list);
  }
  const rewrite: DayClose[] = [];
  let basisMoved = 0;
  let apart = 0;
  for (const list of by.values()) {
    const m = median(list.map((x) => x.ratio));
    if (Math.abs(m - 1) > SAME_BASIS) {
      basisMoved += list.length;
      continue;
    }
    for (const x of list) {
      if (Math.abs(x.ratio - 1) > REWRITE_MAX_APART) apart++;
      else rewrite.push(x.row);
    }
  }
  return { rewrite, basisMoved, apart };
}

// ------------------------------------------------------------------ gaps in closes_daily

/** A one-session move this large (either way, as a ratio) is a split or a bad bar until shown otherwise. */
export const STEP_GUARD = 1.45;
/** Marketstack's stored close agrees with closes_daily on a neighbouring session within this. */
export const NEIGHBOUR_AGREE = 0.005;
/** Stored sessions looked at on each side of a gap, and the fewest of them Marketstack must hold and agree on. */
export const NEIGHBOURS_EACH_SIDE = 5;
export const NEIGHBOURS_AGREEING = 2;

export type StoredClose = { day: string; close: number; factor: number };
export type GapFill = { day: string; close: number; factor: number; checked: string[] };
export type GapLeft = { day: string; why: string };

/**
 * The sessions missing inside one stock's stored run (`kept`, ascending) that Marketstack's stored bars (`ms`, raw
 * closes by day, the listing the queue maps it to) can fill. `common`: the sessions the store holds for most stocks (a
 * day nobody has is not this stock's gap). The listing and its share basis are checked on the stored sessions beside
 * the gap: of the NEIGHBOURS_EACH_SIDE on each side, every one Marketstack also holds must agree raw to raw within
 * NEIGHBOUR_AGREE, and at least NEIGHBOURS_AGREEING must be compared. Marketstack's close is then on the raw basis of
 * those rows, so it is written with the nearest agreeing row's adj_factor and close * adj_factor stays one series.
 * Real case: AHCO lacked 2026-12-07; Marketstack holds 7.71 and agrees exactly on 12-08 to 12-11 (7.65, 7.70, 7.52, 7.34).
 */
export function gapFills(kept: readonly StoredClose[], ms: ReadonlyMap<string, number>, common: ReadonlySet<string>): { fill: GapFill[]; left: GapLeft[] } {
  const fill: GapFill[] = [];
  const left: GapLeft[] = [];
  if (kept.length < 2) return { fill, left };
  const have = new Set(kept.map((r) => r.day));
  const last = kept[kept.length - 1].day;
  const held = [...ms].filter(([, c]) => c > 0).map(([d]) => d).sort();
  for (let d = addDays(kept[0].day, 1); d < last; d = addDays(d, 1)) {
    if (!isSession(d) || have.has(d) || !common.has(d)) continue;
    const c = ms.get(d);
    if (!(c != null && c > 0)) {
      // pipeline8: 529 sessions had this one cause; whether a later read can fill them depends on which it is.
      left.push({ day: d, why: !held.length ? "Marketstack holds no bar for this stock yet" : d < held[0] ? "before Marketstack's first stored bar for this stock" : d > held[held.length - 1] ? "after Marketstack's newest stored bar for this stock" : "Marketstack's stored bars skip this session" });
      continue;
    }
    const before = kept.filter((r) => r.day < d).slice(-NEIGHBOURS_EACH_SIDE).reverse();
    const after = kept.filter((r) => r.day > d).slice(0, NEIGHBOURS_EACH_SIDE);
    // Nearest first, alternating sides, so the factor comes from the closest agreeing row.
    const sides: StoredClose[] = [];
    for (let k = 0; k < NEIGHBOURS_EACH_SIDE; k++) {
      if (after[k]) sides.push(after[k]);
      if (before[k]) sides.push(before[k]);
    }
    const compared = sides.filter((r) => (ms.get(r.day) ?? 0) > 0);
    const bad = compared.find((r) => Math.abs(ms.get(r.day)! / r.close - 1) > NEIGHBOUR_AGREE);
    if (bad) {
      left.push({ day: d, why: `Marketstack's ${bad.day} close ${ms.get(bad.day)} is more than 0.5% from the stored ${bad.close} (another listing or share basis)` });
      continue;
    }
    if (compared.length < NEIGHBOURS_AGREEING) {
      left.push({ day: d, why: `Marketstack holds ${compared.length} of the stored sessions beside it, too few to check the listing` });
      continue;
    }
    // The bar itself: Marketstack held one bad bar on 2026-11-30 for RCI, WEX and AMX (8.6, 29.8 and 44.6 times the
    // stored close) while its other days agreed, so a bar a large step from the row beside it never fills.
    const beside = after[0] ?? before[0];
    if (beside && Math.abs(Math.log(c / beside.close)) > Math.log(STEP_GUARD)) {
      left.push({ day: d, why: `Marketstack's bar for it is ${(c / beside.close).toFixed(2)} times the stored ${beside.day} close (a bad bar)` });
      continue;
    }
    fill.push({ day: d, close: c, factor: compared[0].factor, checked: compared.map((r) => r.day).sort() });
  }
  return { fill, left };
}

// ------------------------------------------------------------------ the scan rows measured again

export type ScanRow = { day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; surge: boolean; plunge: boolean; high63: boolean; low63: boolean };
export type Remeasured = { day: string; old: ScanRow; now: ScanRow; why: string };

/** Figures equal within this are the same reading (float noise between two runs of one formula). */
const SAME = 1e-9;
const differs = (a: number | null, b: number | null) => (a == null || b == null ? a !== b : Math.abs(a - b) > SAME * Math.max(1, Math.abs(a), Math.abs(b)));
export const BASIS_MAX_APART = 0.02;
const sessionBack = (day: string, n: number): string => {
  let d = day;
  for (let k = 0; k < n; k++) d = previousSession(d);
  return d;
};

/**
 * One stock's stored scan rows against its closes_daily series (`series`, ascending: day, raw close, factor).
 * The series is read on today's basis (close * factor) for every ratio; the rewritten close is the stored raw close of
 * that day (the scan stores the close as read). With `second`, a row 2% to 10% apart is an early read, not another
 * basis, when Marketstack's bar for the day equals the stored close and two of the stock's other rows agree. A scan row whose close is more than BASIS_MAX_APART from the stored
 * raw close is on another share basis or is another listing: it is not rewritten here (`apart`). A row that cannot
 * be measured by session (a session still missing) is left as stored (`unmeasured`).
 */
export function remeasure(series: readonly StoredClose[], rows: readonly ScanRow[], second?: ReadonlyMap<string, number>): { changed: Remeasured[]; added: ScanRow[]; same: number; apart: number; unmeasured: Array<{ day: string; why: string }> } {
  const days = series.map((r) => r.day);
  const adj = series.map((r) => r.close * r.factor);
  const idx = new Map(days.map((d, i) => [d, i]));
  const changed: Remeasured[] = [];
  const unmeasured: Array<{ day: string; why: string }> = [];
  let same = 0;
  let apart = 0;
  // Amendment 2026-12-21-pipeline8-early-read-second-source: `second` is Marketstack's stored bar by day.
  const agreeing = second ? rows.filter((r) => { const k = idx.get(r.day); return k != null && Math.abs(r.close / series[k].close - 1) <= SAME_BASIS; }).length : 0;
  const earlyRead = (row: ScanRow, raw: number) => {
    const s = second?.get(row.day);
    return s != null && raw > 0 && agreeing >= NEIGHBOURS_AGREEING && Math.abs(s / raw - 1) <= SAME_BASIS && Math.abs(row.close / raw - 1) <= REWRITE_MAX_APART;
  };
  for (const row of rows) {
    const i = idx.get(row.day);
    if (i == null) {
      unmeasured.push({ day: row.day, why: "no stored close for the day" });
      continue;
    }
    const raw = series[i].close;
    if (!(raw > 0) || (Math.abs(row.close / raw - 1) > BASIS_MAX_APART && !earlyRead(row, raw))) {
      apart++;
      continue;
    }
    // A one-session move past STEP_GUARD inside the window the figures read is a split the store may not have applied
    // (EMBJ 78.73 to 18.90 on 2026-11-17, adj_factor 1): the stored row is left as it is rather than measured over it.
    const lo = sessionBack(row.day, 64);
    let stepped: string | null = null;
    for (let k = i; k >= 1 && days[k - 1] >= lo; k--) if (Math.abs(Math.log(adj[k] / adj[k - 1])) > Math.log(STEP_GUARD)) stepped = days[k];
    if (stepped) {
      unmeasured.push({ day: row.day, why: `a one-session move of more than ${Math.round((STEP_GUARD - 1) * 100)}% on ${stepped} in the stored closes (a split not applied?)` });
      continue;
    }
    const { m, why } = sessionMetrics(adj, days, i);
    if (!m) {
      unmeasured.push({ day: row.day, why: why ?? "not measured" });
      continue;
    }
    const now = scanRowOf(row.day, m, raw);
    const diff = differs(row.close, now.close) || differs(row.ret1, now.ret1) || differs(row.ret5, now.ret5) || differs(row.ret20, now.ret20) || differs(row.z, now.z)
      || row.surge !== now.surge || row.plunge !== now.plunge || row.high63 !== now.high63 || row.low63 !== now.low63;
    if (!diff) {
      same++;
      continue;
    }
    changed.push({ day: row.day, old: row, now, why: differs(row.close, now.close) ? "the stored official close replaces an earlier read" : "measured by NYSE session" });
  }
  // A session closes_daily now holds (a gap filled) inside the stock's run of scan rows, with no scan row: measured
  // and added, so the scan store holds the session too (rows already there are never touched by this part).
  const added: ScanRow[] = [];
  if (rows.length) {
    const have = new Set(rows.map((r) => r.day));
    const first = rows[0].day;
    const last = rows[rows.length - 1].day;
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      if (d <= first || d >= last || have.has(d) || !isSession(d)) continue;
      const lo = sessionBack(d, 64);
      let stepped = false;
      for (let k = i; k >= 1 && days[k - 1] >= lo; k--) if (Math.abs(Math.log(adj[k] / adj[k - 1])) > Math.log(STEP_GUARD)) stepped = true;
      if (stepped) continue;
      const { m } = sessionMetrics(adj, days, i);
      if (m) added.push(scanRowOf(d, m, series[i].close));
    }
  }
  return { changed, added, same, apart, unmeasured };
}

export function scanRowOf(day: string, m: DayMetrics, close: number): ScanRow {
  const flags = Object.fromEntries(SCREENS.map((s) => [s.id, s.flag(m)])) as Record<ScreenId, boolean>;
  return { day, close, ret1: m.ret1, ret5: m.ret5, ret20: m.ret20, z: m.z, surge: flags.surge, plunge: flags.plunge, high63: flags.high, low63: flags.low };
}
