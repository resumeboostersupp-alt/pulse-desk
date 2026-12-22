// The long store of daily closes (closesfill, 2026-12-08). Pure: the rules; closes-daily.server.ts runs them.
//
// WHY. The nightly scan kept one row a stock a session in screen_days from the first night it ran (2026-11-04), so a
// reader that needs a year of closes (the swing ranking's 252, the 200-day and 12-month rules of the five families)
// had nothing to read until late 2027. The scan's own download (Yahoo's spark feed, 20 stocks a request) can carry
// two years of daily closes in the same request, so the scan now asks for range=2y in place of 6mo (the same number
// of requests) and the whole answer is kept in closes_daily.
//
// BASIS: A RAW CLOSE AND A FACTOR. `close` is the close as the source showed it the first time the row was read, never
// rewritten (the newest session's row alone is rewritten by a later read of the same night, as screen_days does, in
// case an unfinished bar was read first). Yahoo's history is split-adjusted as of the day it is read, so a row is on
// the share basis of its read day. `adj_factor` takes it to the newest read's basis: close * adj_factor. It is 1 when
// written. When a later scan's chart shows the stored days at a common multiple of what is stored (a split since),
// every stored row up to there has its factor multiplied by it (basisChange below). This is the same convention as
// feeds4's price_adjustments (a close before the split times the factor is on today's shares), found from the chart
// itself with no extra request. Dividends are not applied (Yahoo's "close" is a price, adjusted for splits only).
//
// VOLUME. The spark feed carries closes only, so `volume` is null for these rows. The column is there for a source
// that has it; the swing steps take volume from their own chart reads, as before.
//
// THE UNION a reader sees (unionSeries): stored scan closes (screen_days) and closes_daily by day. Where both have
// the day and agree (within AGREE), the scan's close is used. Where they disagree, the long store's adjusted close is
// used (ratings4, register 2026-12-22-ratings4-union-long-store-wins): it is kept on today's shares against each
// night's chart, and pipeline7 found it holds the official close where the scan kept an early read. Before 2026-12-22
// the scan's as-traded close won unless the disagreement was a clean change of share basis, so SITM's rows before its
// 3-for-1 read as a fall from 424 to 130. A day only the scan holds, older than a shared day the long store won at a
// split-sized multiple, is put on that basis too (no false split-sized step). Every disagreement is counted.

/** Sessions a stock gets in the first pass of a fill (enough for the 430-day windows the readers use). */
export const FIRST_PASS_SESSIONS = 300;
/** Two closes agree when they are within this share of each other (the same feed read twice differs by rounding). */
export const AGREE = 0.005;
/** A common multiple this far from 1 (in log terms) is a change of basis, not noise. */
export const BASIS_MIN = 0.02;
/** The readers' bar: a stock with this many stored sessions can be ranked (swing2's R2.minBars, unchanged). */
export const SESSIONS_NEEDED = 252;
/** The window the readers and the health count use, in calendar days back from the newest session. */
export const WINDOW_DAYS = 430;
export const SOURCE_SPARK = "yahoo-spark";

export type ChartSeries = { days: readonly string[]; closes: readonly number[] };
export type StoredRow = { day: string; close: number; factor: number };
export type Series = { d: string[]; c: number[] };

/** A chart's usable rows up to and including `through` (the session being stored): one a day, positive closes, oldest first. */
export function chartRows(chart: ChartSeries, through: string): Array<{ day: string; close: number }> {
  const out: Array<{ day: string; close: number }> = [];
  for (let i = 0; i < chart.days.length; i++) {
    const day = chart.days[i];
    const close = chart.closes[i];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > through || !(close > 0) || !Number.isFinite(close)) continue;
    // Two bars on one day (a late print): the later one is the close.
    if (out.length && out[out.length - 1].day === day) out[out.length - 1].close = close;
    else if (!out.length || out[out.length - 1].day < day) out.push({ day, close });
  }
  return out;
}

/**
 * What a stock still needs written, given what is stored (`lo`/`hi`: its oldest and newest stored day, `n` how many
 * rows; null when it has none). `first`: the newest FIRST_PASS_SESSIONS it lacks (written before anything else, for
 * every stock); `older`: the rest of the chart, newest first, so a write cut short leaves one unbroken run of days
 * (written with the time that is left, or by a later scan). Fewer stored rows than the chart has between `lo` and
 * `hi` means a hole (a batch that did not land): the whole chart is offered again, and the rows already there are
 * left as they are by the insert.
 */
export function rowsToWrite(rows: ReadonlyArray<{ day: string; close: number }>, stored: { lo: string | null; hi: string | null; n?: number }, firstPass = FIRST_PASS_SESSIONS): { first: Array<{ day: string; close: number }>; older: Array<{ day: string; close: number }> } {
  const cut = rows.length > firstPass ? rows[rows.length - firstPass].day : (rows[0]?.day ?? "");
  const none = stored.lo == null || stored.hi == null;
  const inside = none ? 0 : rows.filter((r) => r.day >= stored.lo! && r.day <= stored.hi!).length;
  const hole = !none && stored.n != null && stored.n < inside;
  const first: Array<{ day: string; close: number }> = [];
  const older: Array<{ day: string; close: number }> = [];
  for (const r of rows) {
    const missing = none || hole || r.day < stored.lo! || r.day > stored.hi!;
    if (!missing) continue;
    (r.day >= cut ? first : older).push(r);
  }
  older.reverse();
  return { first, older };
}

export type Basis = { kind: "same" } | { kind: "changed"; multiple: number; through: string } | { kind: "unclear"; why: string };

/**
 * Has the share basis changed since these rows were stored? `stored`: a stock's newest few stored rows; `chart`: the
 * same stock's chart tonight. Each stored day's multiple is chart close / (stored close * factor). All 1: the same.
 * One common multiple on the oldest rows and 1 on the rest (or on all of them): a split took effect after the last
 * of those rows, and every stored row up to it is to be multiplied by it. Anything else is left alone and counted.
 */
export function basisChange(stored: readonly StoredRow[], chart: ReadonlyMap<string, number>): Basis {
  const rows = [...stored].filter((r) => r.close > 0 && r.factor > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  const seen: Array<{ day: string; m: number }> = [];
  for (const r of rows) {
    const c = chart.get(r.day);
    if (c != null && c > 0) seen.push({ day: r.day, m: c / (r.close * r.factor) });
  }
  if (!seen.length) return { kind: "same" };
  const off = (m: number, of: number) => Math.abs(Math.log(m / of));
  if (seen.every((x) => off(x.m, 1) <= AGREE)) return { kind: "same" };
  const g = seen[0].m;
  if (off(g, 1) < BASIS_MIN) return { kind: "unclear", why: "small differences, not a common multiple" };
  let k = 0;
  while (k < seen.length && off(seen[k].m, g) <= AGREE) k++;
  if (k < 2 && seen.length >= 2) return { kind: "unclear", why: "one stored day differs alone" };
  if (seen.length < 2) return { kind: "unclear", why: "one stored day to compare" };
  for (let i = k; i < seen.length; i++) if (off(seen[i].m, 1) > AGREE) return { kind: "unclear", why: "no single day where the multiple ends" };
  return { kind: "changed", multiple: g, through: seen[k - 1].day };
}

export type UnionCount = { overlap: number; agree: number; rebased: number; disagree: number; multiple: number | null };

/**
 * One stock's closes for a reader: the scan's stored closes and the long store's adjusted closes, by day (see the
 * file note for which wins). `scan` and `long` are each sorted by day.
 */
export function unionSeries(scan: Series | null | undefined, long: Series | null | undefined): { series: Series; count: UnionCount } {
  const count: UnionCount = { overlap: 0, agree: 0, rebased: 0, disagree: 0, multiple: null };
  const s = scan ?? { d: [], c: [] };
  const l = long ?? { d: [], c: [] };
  if (!l.d.length) return { series: { d: [...s.d], c: [...s.c] }, count };
  const longAt = new Map<string, number>();
  l.d.forEach((d, i) => {
    if (l.c[i] > 0) longAt.set(d, l.c[i]);
  });
  // The shared days, oldest first, with the long store's multiple of the scan's close.
  const shared: Array<{ i: number; m: number }> = [];
  s.d.forEach((d, i) => {
    const v = longAt.get(d);
    if (v != null && s.c[i] > 0) shared.push({ i, m: v / s.c[i] });
  });
  count.overlap = shared.length;
  const off = (m: number, of: number) => Math.abs(Math.log(m / of));
  // A change of basis: the oldest shared days at one common multiple, every later shared day agreeing.
  const useLong = new Set<number>();
  if (shared.length >= 2 && off(shared[0].m, 1) >= BASIS_MIN) {
    const g = shared[0].m;
    let k = 0;
    while (k < shared.length && off(shared[k].m, g) <= AGREE) k++;
    if (k >= 2 && shared.slice(k).every((x) => off(x.m, 1) <= AGREE)) {
      for (let j = 0; j < k; j++) useLong.add(shared[j].i);
      count.multiple = g;
    }
  }
  // The multiple each scan day was put on: a clean change's common one, or a disagreeing day's own (the long store wins).
  const putOn = new Map<number, number>();
  for (const x of shared) {
    if (useLong.has(x.i)) {
      count.rebased++;
      putOn.set(x.i, count.multiple!);
    } else if (off(x.m, 1) <= AGREE) count.agree++;
    else {
      count.disagree++;
      putOn.set(x.i, x.m);
    }
  }
  const out = new Map<string, number>(longAt);
  // A scan-only day takes the multiple of the next later shared day when the long store won there at a split-sized one.
  const nextShared: number[] = new Array(s.d.length).fill(-1);
  let next = -1;
  const sharedAt = new Set(shared.map((x) => x.i));
  for (let i = s.d.length - 1; i >= 0; i--) {
    nextShared[i] = next;
    if (sharedAt.has(i)) next = i;
  }
  s.d.forEach((d, i) => {
    if (putOn.has(i) || !(s.c[i] > 0)) return;
    if (longAt.has(d)) {
      out.set(d, s.c[i]);
      return;
    }
    const j = nextShared[i];
    const m = j >= 0 ? putOn.get(j) : undefined;
    out.set(d, m != null && off(m, 1) >= BASIS_MIN ? s.c[i] * m : s.c[i]);
  });
  const days = [...out.keys()].sort();
  return { series: { d: days, c: days.map((d) => out.get(d)!) }, count };
}

export type UnionReport = { stocks: number; fromLong: number; overlap: number; agree: number; rebasedStocks: number; rebasedDays: number; disagreeStocks: number; disagreeDays: number; examples: string[] };

export const emptyReport = (): UnionReport => ({ stocks: 0, fromLong: 0, overlap: 0, agree: 0, rebasedStocks: 0, rebasedDays: 0, disagreeStocks: 0, disagreeDays: 0, examples: [] });

export function addToReport(report: UnionReport, symbol: string, count: UnionCount, hadLong: boolean): void {
  report.stocks++;
  if (hadLong) report.fromLong++;
  report.overlap += count.overlap;
  report.agree += count.agree;
  if (count.rebased) {
    report.rebasedStocks++;
    report.rebasedDays += count.rebased;
    if (report.examples.length < 8) report.examples.push(`${symbol}: ${count.rebased} scan days on an older share basis (x${(count.multiple ?? 1).toFixed(4)})`);
  }
  if (count.disagree) {
    report.disagreeStocks++;
    report.disagreeDays += count.disagree;
    if (report.examples.length < 8) report.examples.push(`${symbol}: ${count.disagree} of ${count.overlap} shared days differ; the long store's close was used`);
  }
}

/** A short clause for a step note; empty when every shared day agreed. */
export function unionNote(r: UnionReport | null): string {
  if (!r || (!r.rebasedStocks && !r.disagreeStocks)) return "";
  const parts: string[] = [];
  if (r.rebasedStocks) parts.push(`${r.rebasedStocks} put on today's share basis`);
  if (r.disagreeStocks) parts.push(`${r.disagreeStocks} with a stored close that differs from the long store (long store's close used)`);
  return `; stored closes: ${parts.join(", ")}`;
}

export type ClosesStats = { day: string; at: string; rows: number; stocks: number; ready: number; universe: number; added: number; waiting: number; basisChanged: number; basisUnclear: number };

/** The health line. */
export function closesLine(s: Pick<ClosesStats, "ready" | "stocks" | "day"> | null): string {
  if (!s) return "daily closes: none stored yet (the next nightly scan fills them)";
  return `daily closes: ${s.ready} stocks with ${SESSIONS_NEEDED}+ sessions stored (${s.stocks} stocks kept, through ${s.day})`;
}

/** The scan note's clause. Words chosen so a partial fill reads as waiting, never as a fault. */
export function storeNote(s: { added: number; ready: number; waiting: number; basisChanged: number; basisUnclear: number }): string {
  const bits = [`daily closes: ${s.added} rows written, ${s.ready} stocks with ${SESSIONS_NEEDED}+ sessions`];
  if (s.waiting) bits.push(`older history for ${s.waiting} stocks waits for the next scan`);
  if (s.basisChanged) bits.push(`${s.basisChanged} put on a new share basis`);
  if (s.basisUnclear) bits.push(`${s.basisUnclear} with closes that differ from the chart, left as stored`);
  return bits.join(", ");
}
