// The price chart's rows: every indicator computed once on the whole history (so a short window still has its 200-day
// average), then cut to the window. Pure, so a node test checks the cut and the alignment.
import { newYorkNow } from "./nyse-calendar.ts";
import { sessionMissing } from "./prev-close.ts";
import { adx, anchoredVwap, atr, bollinger, bollingerWidthPercentile, donchian, ema, ichimoku, macd, obv, rsi, sma, stochRsi, type Series } from "./indicators.ts";

export type ChartBar = { t: number; c: number; h?: number; l?: number; o?: number; v?: number };

export type ChartRow = {
  t: number;
  c: number;
  o: number | null;
  h: number | null;
  l: number | null;
  v: number | null;
  /** Close against the previous bar's close (a fraction); null on the first bar. */
  chg: number | null;
  /** A US stock's daily bar with no bar for the session before: that session (the change is then empty, pipeline9). */
  noPrev?: string;
  up: boolean;
  [key: string]: number | null | boolean | string | [number, number] | undefined;
};

const barDay = (t: number): string => newYorkNow(t).day;

const MA = [20, 50, 100, 200] as const;
/** The squeeze: the Swing tab's tightest-Bollinger rule (bb-squeeze.ts BB): width in the narrowest 20% of its own past 250 bars. */
export const SQUEEZE = { window: 250, at: 0.2 } as const;
/** Relative volume: the bar's volume over the mean of the 20 bars before it. */
export const REL_VOL_BARS = 20;
const EMA = [9, 21, 50, 200] as const;

/**
 * Whether at least half of the bars carry an open, high and low with a real range (candles are then worth drawing).
 * A bar whose high equals its low draws as a flat dash: a currency's 1-minute bars are mostly that (charts-b).
 */
export const hasOhlc = (bars: readonly ChartBar[]): boolean => bars.length > 0 && bars.filter((b) => b.o != null && b.h != null && b.l != null && b.h > b.l).length * 2 >= bars.length;
/** Whether at least half of the bars carry a volume. */
export const hasVolume = (bars: readonly ChartBar[]): boolean => bars.length > 0 && bars.filter((b) => b.v != null && b.v > 0).length * 2 >= bars.length;

const range = (a: number | null | undefined, b: number | null | undefined): [number, number] | undefined => (a != null && b != null ? [Math.min(a, b), Math.max(a, b)] : undefined);

/** Rows for the last `span` bars with every overlay and pane value; VWAP is anchored at the window's first bar. */
export function chartRows(bars: readonly ChartBar[], span: number, opts: { usSessions?: boolean } = {}): ChartRow[] {
  const n = bars.length;
  if (!n) return [];
  const from = Math.max(0, n - span);
  const c = bars.map((b) => (Number.isFinite(b.c) && b.c > 0 ? b.c : null));
  const h = bars.map((b, i) => b.h ?? c[i]);
  const l = bars.map((b, i) => b.l ?? c[i]);
  const v = bars.map((b) => (b.v != null && Number.isFinite(b.v) ? b.v : null));
  const lines: Record<string, Series> = {};
  for (const k of MA) lines[`sma${k}`] = sma(c, k);
  for (const k of EMA) lines[`ema${k}`] = ema(c, k);
  const bb = bollinger(c, 20, 2);
  lines.bbUpper = bb.upper;
  lines.bbLower = bb.lower;
  lines.bbMid = bb.mid;
  const dc = donchian(h, l, 20);
  lines.dcUpper = dc.upper;
  lines.dcLower = dc.lower;
  lines.vwap = anchoredVwap(h, l, c, v, from);
  const ich = ichimoku(h, l, c);
  lines.tenkan = ich.tenkan;
  lines.kijun = ich.kijun;
  lines.spanA = ich.spanA;
  lines.spanB = ich.spanB;
  lines.rsi = rsi(c, 14);
  const st = stochRsi(c);
  lines.stochK = st.k;
  lines.stochD = st.d;
  const m = macd(c, 12, 26, 9);
  lines.macd = m.macd;
  lines.macdSignal = m.signal;
  lines.macdHist = m.hist;
  lines.atr = atr(h, l, c, 14);
  const a = adx(h, l, c, 14);
  lines.adx = a.adx;
  lines.plusDI = a.plusDI;
  lines.minusDI = a.minusDI;
  lines.obv = obv(c, v);
  lines.bbPct = bollingerWidthPercentile(c, 20, 2, SQUEEZE.window, SQUEEZE.window);
  // catboll: %B and bandwidth for the Bollinger pane, and the registered break (the first close outside a band with a
  // squeeze on one of the 5 bars before; bb-squeeze.ts lastBreak), +1 up, -1 down, on the bar it happens.
  lines.bbPctB = bb.pctB;
  lines.bbWidth = bb.width;
  const brk: Series = new Array(n).fill(null);
  for (let i = 1; i < n; i++) {
    const ci = c[i], cp = c[i - 1], u = bb.upper[i], up = bb.upper[i - 1], lo = bb.lower[i], lp = bb.lower[i - 1];
    if (ci == null || cp == null || u == null || up == null || lo == null || lp == null) continue;
    const dir = ci > u && cp <= up ? 1 : ci < lo && cp >= lp ? -1 : 0;
    if (!dir) continue;
    let was = false;
    for (let k = Math.max(0, i - 5); k < i; k++) if (lines.bbPct[k] != null && (lines.bbPct[k] as number) <= SQUEEZE.at) was = true;
    if (was) brk[i] = dir;
  }
  lines.bbBreak = brk;
  const relVol: Series = new Array(n).fill(null);
  let sum = 0;
  let have = 0;
  for (let i = 0; i < n; i++) {
    if (i >= REL_VOL_BARS) {
      const mean = sum / REL_VOL_BARS;
      if (have === REL_VOL_BARS && v[i] != null && mean > 0) relVol[i] = (v[i] as number) / mean;
      const out = v[i - REL_VOL_BARS];
      if (out != null) {
        sum -= out;
        have--;
      }
    }
    if (v[i] != null) {
      sum += v[i] as number;
      have++;
    }
  }
  lines.relVol = relVol;
  const out: ChartRow[] = [];
  let dayBefore = opts.usSessions && from > 0 ? barDay(bars[from - 1].t) : "";
  for (let i = from; i < n; i++) {
    const b = bars[i];
    const today = opts.usSessions ? barDay(b.t) : "";
    // pipeline9: a bar's change is a day's change, so on a US stock's daily chart it needs the session before.
    const noPrev = dayBefore ? sessionMissing(dayBefore, today) : null;
    dayBefore = today;
    const prev = i > 0 ? c[i - 1] : null;
    const row: ChartRow = {
      t: b.t,
      c: b.c,
      o: b.o ?? null,
      h: b.h ?? null,
      l: b.l ?? null,
      v: v[i],
      chg: prev != null && prev > 0 && !noPrev ? b.c / prev - 1 : null,
      ...(noPrev ? { noPrev } : {}),
      up: prev == null ? (b.o != null ? b.c >= b.o : true) : b.c >= prev,
    };
    for (const [k, s] of Object.entries(lines)) row[k] = s[i];
    row.bbBand = range(lines.bbLower[i], lines.bbUpper[i]);
    row.cloud = range(lines.spanA[i], lines.spanB[i]);
    row.bbSqueeze = lines.bbPct[i] == null ? null : (lines.bbPct[i] as number) <= SQUEEZE.at;
    out.push(row);
  }
  return out;
}

/** The highest high and lowest low (closes where a bar lacks them) of the last `n` bars. */
export function windowHighLow(bars: readonly ChartBar[], n = 252): { high: number; low: number } | null {
  const rows = bars.slice(-n);
  let high = -Infinity;
  let low = Infinity;
  for (const b of rows) {
    const hi = b.h ?? b.c;
    const lo = b.l ?? b.c;
    if (Number.isFinite(hi) && hi > high) high = hi;
    if (Number.isFinite(lo) && lo > 0 && lo < low) low = lo;
  }
  return Number.isFinite(high) && Number.isFinite(low) ? { high, low } : null;
}
