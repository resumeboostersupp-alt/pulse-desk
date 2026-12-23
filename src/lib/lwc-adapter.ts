// charts2 (owner 2026-12-22, the photo of CAL's chart: "Please make the charts really good"): the pure half of the move
// to a financial chart engine (TradingView's lightweight-charts, src/components/lwc-plot.tsx). Nothing here imports the
// library, reads the network, the clock or the page: it turns the rows the price chart already works out (chart-rows.ts,
// on charts1's session axis, session-axis.ts) into the engine's series data, and is tested in lwc-adapter.test.ts.
//   chartTime      a bar's time for the engine: its wall clock in the market's zone, so day and hour marks fall on the
//                  market's own days and hours
//   slotsOf        one engine slot per place on the session axis: a bar, a hole inside a session (an empty slot, so the
//                  hole keeps its room) or a day ahead (the next 30 days of catalysts, the tested range's end)
//   lineData       a line's points; the point before a hole or a missing value starts an invisible stretch, so no line
//                  is drawn across time with no value (charts1 item 2), unless the line asks to be joined
//   candleData     the drawn bars as candles (a bar's figures unchanged); volumeData the volume bars, coloured by bar
//   tickLabel      the time axis's words for each mark the engine picks (hours, "Wed 17", "Oct 6", "Nov", "2026")
// Every figure is a bar's own figure or an indicator chart-rows.ts already worked out; this file only places them.

export type PlotRow = { t: number; x: number; gap?: boolean; [k: string]: unknown };

const MIN = 60_000;
const DAY = 86_400_000;

const offsetFmt = new Map<string, Intl.DateTimeFormat>();
/** The zone's clock minus UTC at an instant, in ms (New York in winter: -5 h). */
export function zoneOffsetMs(t: number, tz: string): number {
  if (tz === "UTC") return 0;
  let f = offsetFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    offsetFmt.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(t))) if (part.type !== "literal") p[part.type] = Number(part.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return asUtc - Math.floor(t / 1000) * 1000;
}

/**
 * A bar's time for the engine, in whole seconds: an intraday bar's wall-clock time in `tz` written as if it were UTC
 * (the engine marks days and hours in UTC, so a New York 9:30 bar reads 9:30 and its day starts at New York's midnight);
 * a daily bar (`tz` null) its UTC day at 00:00.
 */
export function chartTime(t: number, tz: string | null): number {
  if (tz == null) return Math.floor(t / DAY) * 86_400;
  return Math.floor((t + zoneOffsetMs(t, tz)) / 1000);
}

/** One place on the time axis: a drawn bar (`row`, its index among the drawn bars) or an empty slot (`row` null). */
export type Slot = { time: number; row: number | null; ahead?: boolean };

const isWeekend = (sec: number) => {
  const d = new Date(sec * 1000).getUTCDay();
  return d === 0 || d === 6;
};

/**
 * The engine's slots for the plotted rows (session-axis.ts withBreaks output: the drawn bars with their place `x`, and
 * one `gap` row at the start of each hole). Every whole place from the first bar to the last gets a slot, so a hole of
 * three bars keeps three empty slots, and a night or a weekend (no place on the session axis) gets none. A hole's slots
 * are timed one bar apart after the bar before it (a missed daily session: the next weekday). `ahead` slots follow the
 * last bar, one a weekday (one a day for markets open every day), for flags and ranges drawn past the newest bar.
 * Times are strictly increasing (the engine refuses anything else); a clock change that would repeat a wall-clock time
 * moves the later bar on by a second.
 */
export function slotsOf(data: readonly PlotRow[], o: { barMs: number | null; tz: string | null; weekdays: boolean; ahead?: number }): Slot[] {
  const bars = data.filter((r) => !r.gap);
  const out: Slot[] = [];
  if (!bars.length) return out;
  const step = o.barMs ? Math.max(1, Math.round(o.barMs / 1000)) : 86_400;
  const tz = o.barMs ? o.tz ?? "UTC" : null;
  let last = -Infinity;
  const push = (time: number, row: number | null, ahead?: boolean) => {
    const t = time > last ? time : last + 1;
    last = t;
    out.push(ahead ? { time: t, row, ahead } : { time: t, row });
  };
  const nextDay = (sec: number) => {
    let s = sec + 86_400;
    while (o.weekdays && isWeekend(s)) s += 86_400;
    return s;
  };
  bars.forEach((r, i) => {
    const time = chartTime(r.t, tz);
    if (i > 0) {
      const holes = Math.round(r.x - bars[i - 1].x) - 1;
      let prev = out[out.length - 1].time;
      for (let k = 0; k < holes; k++) {
        let t = o.barMs ? prev + step : nextDay(prev);
        // Never at or past the bar after the hole: squeeze the empty slots in before it.
        if (t >= time) t = prev + 1;
        push(t, null);
        prev = out[out.length - 1].time;
      }
    }
    push(time, i);
  });
  for (let k = 0; k < Math.max(0, Math.ceil(o.ahead ?? 0)); k++) {
    const prev = out[out.length - 1].time;
    push(o.barMs ? prev + step : nextDay(prev), null, true);
  }
  return out;
}

/** The slot index of each drawn bar (bar i is in slot rowSlot[i]). */
export function rowSlots(slots: readonly Slot[]): number[] {
  const out: number[] = [];
  slots.forEach((s, i) => {
    if (s.row != null) out[s.row] = i;
  });
  return out;
}

/** The drawn bar in a slot near a logical place (the crosshair's bar): the nearest slot with a bar, or -1. */
export function rowAtLogical(slots: readonly Slot[], logical: number | null | undefined): number {
  if (logical == null || !Number.isFinite(logical) || !slots.length) return -1;
  const i = Math.max(0, Math.min(slots.length - 1, Math.round(logical)));
  if (slots[i].row != null) return slots[i].row as number;
  // An empty slot (a hole, or the days ahead): no bar there, so no read-out.
  return -1;
}

export type Whitespace = { time: number };
export type LinePoint = { time: number; value: number; color?: string };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The colour that hides a stretch of line (the stretch from a point to the next is drawn in the point's colour). */
export const HIDDEN = "transparent";

/**
 * A line's points, one per slot (a slot with no value is whitespace). Unless `join`, a point followed by a slot with no
 * value and then another value is coloured HIDDEN: the engine draws the stretch to the next point in that point's
 * colour, so the line stops at a hole or a missing value and starts again after it, never drawn across it. `join`
 * (the compare-with line, the relative line) draws across, as charts1 did with connectNulls.
 */
export function lineData(slots: readonly Slot[], rows: readonly Record<string, unknown>[], value: (r: Record<string, unknown>) => unknown, o: { join?: boolean; color?: (r: Record<string, unknown>, i: number) => string | undefined } = {}): Array<LinePoint | Whitespace> {
  const out: Array<LinePoint | Whitespace> = [];
  const vals = slots.map((s) => (s.row == null ? null : num(value(rows[s.row]))));
  let lastValued = -1;
  for (let i = vals.length - 1; i >= 0; i--) if (vals[i] != null) {
    lastValued = i;
    break;
  }
  slots.forEach((s, i) => {
    const v = vals[i];
    if (v == null) {
      out.push({ time: s.time });
      return;
    }
    const p: LinePoint = { time: s.time, value: v };
    const own = o.color && s.row != null ? o.color(rows[s.row], s.row) : undefined;
    if (own) p.color = own;
    if (!o.join && i < lastValued && vals[i + 1] == null) p.color = HIDDEN;
    out.push(p);
  });
  return out;
}

export type CandlePoint = { time: number; open: number; high: number; low: number; close: number; color?: string; borderColor?: string; wickColor?: string };

/**
 * The drawn bars as candles: a bar's own open, high, low and close (a bar with no open, high or low is drawn flat at its
 * close, as charts1's line did). `dim(row)` gives a bar its own colour (the "only days with a catalyst" filter).
 */
export function candleData(slots: readonly Slot[], rows: readonly Record<string, unknown>[], o: { dim?: (r: Record<string, unknown>) => { color: string; wick: string } | null } = {}): Array<CandlePoint | Whitespace> {
  return slots.map((s) => {
    if (s.row == null) return { time: s.time };
    const r = rows[s.row];
    const c = num(r.c);
    if (c == null) return { time: s.time };
    const open = num(r.o) ?? c;
    const p: CandlePoint = { time: s.time, open, high: Math.max(num(r.h) ?? c, open, c), low: Math.min(num(r.l) ?? c, open, c), close: c };
    const d = o.dim?.(r);
    if (d) {
      // An up candle is hollow: its body keeps no fill when dimmed either.
      p.color = c >= open ? HIDDEN : d.color;
      p.borderColor = d.color;
      p.wickColor = d.wick;
    }
    return p;
  });
}

export type HistPoint = { time: number; value: number; color?: string };

/** Histogram points (volume, the MACD histogram, ETF flows): `pick` gives a slot's value and colour, or null for none. */
export function histData(slots: readonly Slot[], rows: readonly Record<string, unknown>[], pick: (r: Record<string, unknown>) => { value: number; color: string } | null): Array<HistPoint | Whitespace> {
  return slots.map((s) => {
    const p = s.row == null ? null : pick(rows[s.row]);
    return p && Number.isFinite(p.value) ? { time: s.time, value: p.value, color: p.color } : { time: s.time };
  });
}

/** A #rgb or #rrggbb token colour at an alpha, as rgba(r, g, b, a); any other colour is returned unchanged. */
export function withAlpha(color: string, a: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color;
  const h = m[1].length === 3 ? m[1].split("").map((x) => x + x).join("") : m[1];
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a))})`;
}

/** The engine's kinds of time-axis mark (its TickMarkType: Year 0, Month 1, DayOfMonth 2, Time 3, TimeWithSeconds 4). */
export type MarkKind = 0 | 1 | 2 | 3 | 4;

/**
 * The time axis's words for a mark the engine picked (charts1's axisTicks wording): "2026" at a year, "Nov" at a month,
 * a day as "Wed 17" on 5D and 1M, "Dec 17" on 1D, "Oct 6" on daily bars, and a time as "10 AM" or "10:30 AM". `time`
 * is a chartTime (the zone's clock as UTC), so it is formatted in UTC.
 */
export function tickLabel(time: number, kind: MarkKind, span: "1D" | "5D" | "1M" | "daily"): string {
  const d = new Date(time * 1000);
  const f = (opt: Intl.DateTimeFormatOptions) => d.toLocaleString("en-US", { timeZone: "UTC", ...opt });
  if (kind === 0) return f({ year: "numeric" });
  if (kind === 1) return d.getUTCMonth() === 0 ? f({ year: "numeric" }) : f({ month: "short" });
  // "Thu 17" (Intl writes "17 Thu" for a weekday with a day, so the two are joined here).
  if (kind === 2) return span === "5D" || span === "1M" ? `${f({ weekday: "short" })} ${d.getUTCDate()}` : f({ month: "short", day: "numeric" });
  return d.getUTCMinutes() === 0 ? f({ hour: "numeric" }) : f({ hour: "numeric", minute: "2-digit" });
}

/** The crosshair's time label for a slot's time: "Wed, Dec 17, 10:30 AM ET" intraday, "Dec 17, 2026" on daily bars. */
export function crosshairTime(time: number, intraday: boolean, zoneLabel: string): string {
  const d = new Date(time * 1000);
  return intraday
    ? `${d.toLocaleString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${zoneLabel}`
    : d.toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
}

/** A place on the session axis (fractional between slots) as a pixel, from the engine's pixel of each whole slot. */
export function placePx(logical: number, px: (slot: number) => number | null): number | null {
  const a = Math.floor(logical);
  const pa = px(a);
  if (pa == null) return null;
  const frac = logical - a;
  if (frac === 0) return pa;
  const pb = px(a + 1);
  return pb == null ? pa : pa + (pb - pa) * frac;
}

/**
 * The canvas's spoken summary (charts2 item 5): "CAL price chart, 5 sessions on 30-minute bars: Up 3.1% over 5
 * sessions ...". The summary sentence is chart-kit.ts chartSummary's, unchanged.
 */
export function plotLabel(symbol: string, o: { bars: number; barWord: string; sessions?: number | null; summary?: string | null }): string {
  const what = o.sessions ? `${o.sessions} session${o.sessions === 1 ? "" : "s"} on ${o.barWord} bars` : `${o.bars} ${o.barWord} bar${o.bars === 1 ? "" : "s"}`;
  return `${symbol} price chart, ${what}${o.summary ? `: ${o.summary}` : "."}`;
}

/** How many slots ahead of the newest bar to keep (the flags ahead and the tested range's end), from its axis place. */
export function aheadSlots(lastX: number, wantX: number | null | undefined): number {
  return wantX != null && Number.isFinite(wantX) && wantX > lastX ? Math.ceil(wantX - lastX) : 0;
}

export const _test = { MIN, DAY };
