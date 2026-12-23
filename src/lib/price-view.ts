// charts3 (owner 2026-12-22, a photo of CCL's 1D chart: "These charts have to look better upgrade them"): the pure steps
// between the read's bars and the price chart's rows on an intraday span, tested in price-view.test.ts on fixture bars.
//   EXT_MS / extendedMs   pre-market and after hours are added up into 30-minute bars on a stock's 1D (a few sparse
//                         prints per 5 minutes drew as dashes with holes over 40% of the width)
//   regularOnly           the regular session's bars (1D opens on these; "Extended hours" adds the rest)
//   warmBars              the bars before the first shown one, from the next span's read (5D's 5-minute bars before a
//                         1D, 1M's 30-minute bars before a 5D), added up into the drawn bar: the averages' warm-up, so
//                         SMA 20 is drawn from the first bar instead of from the 20th
//   intradayRows          chart-rows.ts chartRows on the warm-up plus the shown bars, cut to the shown bars; with
//                         extended hours shown the indicators run on the regular session only and are blank outside it
//   volumeAverage         each bar's 20-bar average volume (the bars before it), on the same bars as the rows
//   volumeCap             the volume pane's top: the 95th-percentile bar with room, so the closing auction and the
//                         opening bars no longer flatten the rest; a taller bar is drawn cut and marked
//   sessionRuns           one shaded stretch per pre-market or after-hours run of a day (never a stripe per bar)
// No figure changes: every drawn bar is still the read's bars added up, every indicator chart-rows.ts's maths; only
// which bars the indicators see before the window (the warm-up) and which bars are drawn (regular by default).
import { aggregateBars, localDay, type AggBar, type AxisBar } from "./session-axis.ts";
import { REL_VOL_BARS, chartRows, type ChartBar, type ChartRow } from "./chart-rows.ts";

const MIN = 60_000;
/** The bar pre-market and after hours are added up into on a stock's 1D. */
export const EXT_MS = 30 * MIN;
/** How many warm-up bars are kept: enough for SMA 200 and the slowest pane (Ichimoku's 52, MACD's 34). */
export const WARM_MAX = 260;

export const isRegular = (b: { s?: string | null }): boolean => b.s == null || b.s === "regular";
export const hasExtended = (bars: ReadonlyArray<{ s?: string | null }>): boolean => bars.some((b) => !isRegular(b));

/** The coarser bar for pre-market and after hours on a span, or undefined where the span has none (only a stock's 1D reads them). */
export function extendedMs(span: "1D" | "5D" | "1M", sessions: boolean): number | undefined {
  return span === "1D" && sessions ? EXT_MS : undefined;
}

export function regularOnly<T extends { s?: string | null }>(bars: readonly T[]): T[] {
  return bars.filter(isRegular);
}

/** The span whose read warms up a span's averages (its bars are the drawn bar or shorter). */
export const WARM_SPAN: Readonly<Record<"1D" | "5D", "5D" | "1M">> = { "1D": "5D", "5D": "1M" };

/**
 * The warm-up bars: the next span's read before the first shown bar, regular session only, added up into
 * the drawn bar (`ms`) as the shown bars are, the newest WARM_MAX of them. A read with a bar longer than the drawn one
 * (it cannot be cut) gives none.
 */
export function warmBars(read: readonly AxisBar[] | null | undefined, o: { firstT: number | null; ms: number; readMs: number; tz: string }): AggBar[] {
  if (!read?.length || o.firstT == null || !(o.readMs > 0) || o.readMs > o.ms || o.ms % o.readMs !== 0) return [];
  const before = read.filter((b) => isRegular(b) && b.t < o.firstT! && Number.isFinite(b.c) && b.c > 0);
  return aggregateBars(before, o.ms, o.readMs, o.tz).slice(-WARM_MAX);
}

const BAR_KEYS = new Set(["t", "c", "o", "h", "l", "v", "chg", "noPrev", "up"]);

/**
 * The shown bars' rows: chartRows on the warm-up and the shown bars, cut to the shown ones (so every indicator, the
 * change and the relative volume have their bars before the window). With pre-market or after-hours bars among the
 * shown ones, the indicators are those of the regular session alone (warm-up included) and are blank on the extended
 * bars, so an average neither starts in the pre-market nor is drawn across it; those bars keep their own figures.
 */
export function intradayRows(shown: ReadonlyArray<ChartBar & { s?: string | null }>, warm: readonly ChartBar[]): ChartRow[] {
  const reg = shown.filter(isRegular);
  if (reg.length === shown.length) return chartRows([...warm, ...shown], shown.length);
  const regRows = chartRows([...warm, ...reg], reg.length);
  const all = chartRows([...warm, ...shown], shown.length);
  const byT = new Map(regRows.map((r) => [r.t, r]));
  return all.map((r) => {
    const own = byT.get(r.t);
    const out: ChartRow = { ...r };
    for (const k of Object.keys(out)) if (!BAR_KEYS.has(k)) out[k] = own ? own[k] : null;
    if (own) for (const k of Object.keys(own)) if (!BAR_KEYS.has(k)) out[k] = own[k];
    return out;
  });
}

/** Each bar's mean volume over the REL_VOL_BARS bars before it (null until it has them all), for the last `n` bars. */
export function volumeAverage(bars: ReadonlyArray<{ v?: number | null }>, n: number): Array<number | null> {
  const v = bars.map((b) => (b.v != null && Number.isFinite(b.v) ? b.v : null));
  const out: Array<number | null> = new Array(v.length).fill(null);
  let sum = 0;
  let have = 0;
  for (let i = 0; i < v.length; i++) {
    if (i >= REL_VOL_BARS) {
      if (have === REL_VOL_BARS) out[i] = sum / REL_VOL_BARS;
      const old = v[i - REL_VOL_BARS];
      if (old != null) {
        sum -= old;
        have--;
      }
    }
    if (v[i] != null) {
      sum += v[i] as number;
      have++;
    }
  }
  return out.slice(-n);
}

/**
 * The volume pane's top: the 95th-percentile bar with a quarter more room, never under its own average line's top,
 * never over the tallest bar. On a stock's day the closing auction and the first minutes are the few bars above it;
 * they are drawn cut at the top and marked (the read-out and the legend keep their volume).
 */
export function volumeCap(vols: ReadonlyArray<number | null | undefined>, avgs: ReadonlyArray<number | null | undefined> = []): number | null {
  const vs = vols.filter((x): x is number => x != null && Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!vs.length) return null;
  const p95 = vs[Math.min(vs.length - 1, Math.floor((vs.length - 1) * 0.95))];
  const avgMax = Math.max(0, ...avgs.map((x) => (x != null && Number.isFinite(x) ? x : 0)));
  return Math.min(vs[vs.length - 1], Math.max(p95 * 1.25, avgMax * 1.1));
}

export type SessionRun = { x1: number; x2: number; s: "pre" | "post" | "overnight" };

/**
 * One shaded stretch per run of pre-market, after-hours or overnight bars in a trading day, from the first bar's left
 * edge to the last bar's right edge whatever holes lie between (charts2 drew one band per bar group, so a sparse
 * pre-market read became vertical stripes). A regular bar or a new day ends a run.
 */
export function sessionRuns(data: ReadonlyArray<{ x: number; t: number; gap?: boolean; s?: unknown }>, tz: string): SessionRun[] {
  const out: SessionRun[] = [];
  let day = "";
  let open = false;
  for (const r of data) {
    if (r.gap) continue;
    const d = localDay(r.t, tz);
    const s = typeof r.s === "string" ? r.s : null;
    if (!s || s === "regular") {
      open = false;
      day = d;
      continue;
    }
    const cur = out[out.length - 1];
    if (open && cur && cur.s === s && d === day) cur.x2 = r.x + 0.5;
    else out.push({ x1: r.x - 0.5, x2: r.x + 0.5, s: s as SessionRun["s"] });
    open = true;
    day = d;
  }
  return out;
}

/** The chart's extended-hours choice, kept in the browser between visits. */
export const EXT_STORE_KEY = "pd-chart-extended-hours";
