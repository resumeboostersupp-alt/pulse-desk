// charts1 (owner 2026-12-22, a photo of CAL's 5D chart: "These charts not good and they are on each ticker. Please make
// the charts really good"): the price chart's trading-session axis, its bar-size rule and its indicator minimums. Pure,
// tested in session-axis.test.ts; nothing here reads the network or the clock.
//   barRule / BAR_RULE   which bar a span draws: the read's bars are added up into it (never invented, never smoothed)
//   aggregateBars        the read's bars added up into the drawn bar, inside one session and one session part only
//   sessionAxis          bar positions on a session axis: closed time (nights, weekends, holidays) takes no room, a hole
//                        inside a session keeps its empty slot, and lines are broken there instead of drawn across it
//   axisTicks            the time axis's labels: hours on 1D, session starts on 5D and 1M, weeks, months or years daily
//   NEEDS / needFor      the bars each indicator needs before it has a first value (proved against indicators.ts)
// The axis moves where a bar is drawn, never a bar's figures. The page's own figures (the summary line, the last price,
// the previous close) are read from the source's bars, not from the added-up ones, so the bar size changes none of them.

export type AxisBar = { t: number; c: number; o?: number; h?: number; l?: number; v?: number; s?: "pre" | "regular" | "post" | "overnight"; live?: boolean };
export type SpanKey = "1D" | "5D" | "1M" | "daily";
/** Stocks and funds trade in a day session (with pre-market and after hours on 1D); coins, currencies and futures trade around the clock. */
export type Hours = "day" | "clock";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * The bar each intraday span draws (charts1 item 3). Aimed at about 60 to 200 bars over the whole span, so candles are
 * wide enough to read on a computer and the indicators have bars to work on:
 *   1D  stocks and funds 5-minute (78 in regular hours, up to 192 with pre-market and after hours); around the clock 15-minute (96)
 *   5D  stocks and funds 30-minute (65);                                                              around the clock 1-hour (120)
 *   1M  stocks and funds 1-hour (about 147);                                                          around the clock 4-hour (about 180)
 * Daily spans draw daily bars (the register's indicator tests were run on daily bars, so a weekly bar would leave the
 * chips' test words meaning something else); from 2Y up they open as a close line, since 500 or more candles cannot be told apart.
 */
export const BAR_RULE: Readonly<Record<Exclude<SpanKey, "daily">, Readonly<Record<Hours, number>>>> = {
  "1D": { day: 5 * MIN, clock: 15 * MIN },
  "5D": { day: 30 * MIN, clock: HOUR },
  "1M": { day: HOUR, clock: 4 * HOUR },
};

export const hoursOf = (kind: string): Hours => (kind === "equity" ? "day" : "clock");

/** The drawn bar for a span: the rule's bar, or the read's own bar when that is already as long (never a shorter bar than was read). */
export function barRule(span: Exclude<SpanKey, "daily">, kind: string, readMs: number): number {
  const want = BAR_RULE[span][hoursOf(kind)];
  if (!(readMs > 0)) return want;
  // Only whole multiples of the read: a 5-minute read is never cut into 4-minute bars.
  return want >= readMs && want % readMs === 0 ? want : readMs;
}

/** "5-minute", "1-hour", "4-hour", "daily". */
export function barWord(ms: number | null): string {
  if (ms == null) return "daily";
  if (ms >= DAY) return "daily";
  return ms >= HOUR && ms % HOUR === 0 ? `${ms / HOUR}-hour` : `${Math.round(ms / MIN)}-minute`;
}

const dayFmt = new Map<string, Intl.DateTimeFormat>();
/** A bar's local trading day in a time zone ("2026-12-18"). */
export function localDay(t: number, tz: string): string {
  let f = dayFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFmt.set(tz, f);
  }
  return f.format(new Date(t));
}

export type AggBar = AxisBar & {
  /** How many of the read's bars this bar adds up. */
  n: number;
  /** The newest read bar inside it (its start, ms): the bar's as-of. */
  lastT: number;
};

/**
 * The read's bars added up into `ms` bars: open of the first, the highest high, the lowest low, close of the last, the
 * volumes summed (none when no read bar had one). A drawn bar never spans two trading days or two session parts
 * (pre-market, regular, after hours), and its buckets are anchored at the day's first regular bar (9:30 for a US stock,
 * so an hour bar is 9:30-10:30 like the exchange's own), or the day's first bar when it has no regular one. A bucket
 * with no read bar is not drawn (no bar is made up). `ms` equal to the read's bar returns the bars unchanged.
 */
export function aggregateBars(bars: readonly AxisBar[], ms: number, readMs: number, tz: string, extMs?: number): AggBar[] {
  // charts3: pre-market and after hours can be added up into a coarser bar (`extMs`, 30 minutes on a stock's 1D), so
  // their few prints take a few slots instead of 40% of the width; the regular session keeps `ms`.
  const msOf = (s: AxisBar["s"]) => (extMs != null && extMs > ms && s != null && s !== "regular" ? extMs : ms);
  if (!(ms > readMs) && !(extMs != null && extMs > readMs && bars.some((b) => b.s != null && b.s !== "regular"))) return bars.map((b) => ({ ...b, n: 1, lastT: b.t }));
  // Each day's anchor: its first regular bar, or its first bar when it has none.
  const anchor = new Map<string, number>();
  const firstAny = new Map<string, number>();
  for (const b of bars) {
    const d = localDay(b.t, tz);
    if (!firstAny.has(d)) firstAny.set(d, b.t);
    if ((b.s == null || b.s === "regular") && !anchor.has(d)) anchor.set(d, b.t);
  }
  const out: AggBar[] = [];
  let key = "";
  let part = "";
  let partStart = 0;
  for (const b of bars) {
    if (!(Number.isFinite(b.c) && b.c > 0)) continue;
    const d = localDay(b.t, tz);
    const a = anchor.get(d) ?? firstAny.get(d) ?? b.t;
    const m = msOf(b.s);
    const k = Math.floor((b.t - a) / m);
    const p = `${d}|${b.s ?? ""}`;
    if (p !== part) {
      part = p;
      partStart = b.t;
    }
    const kk = `${p}|${k}`;
    const prev = out[out.length - 1];
    if (prev && kk === key) {
      prev.h = Math.max(prev.h ?? prev.c, b.h ?? b.c);
      prev.l = Math.min(prev.l ?? prev.c, b.l ?? b.c);
      prev.c = b.c;
      if (b.v != null) prev.v = (prev.v ?? 0) + b.v;
      if (b.live) prev.live = true;
      prev.n += 1;
      prev.lastT = b.t;
      continue;
    }
    key = kk;
    // A part's first bucket can start before the part does (after hours from 16:00 on an hour anchored at 9:30): it
    // starts at the part's first read bar, so no bar is dated before any of its trades.
    const bar: AggBar = { t: Math.max(a + k * m, partStart), c: b.c, o: b.o ?? b.c, h: b.h ?? b.c, l: b.l ?? b.c, n: 1, lastT: b.t };
    if (b.v != null) bar.v = b.v;
    if (b.s) bar.s = b.s;
    if (b.live) bar.live = true;
    out.push(bar);
  }
  return out;
}

export type Axis = {
  /** Each bar's place on the axis (bar i is drawn at xs[i]). */
  xs: number[];
  /** Places inside a session with no bar (a hole in the read): lines break there. */
  holes: number[];
  /** Each trading day's first bar: its place and time (the separators and day labels). */
  sessions: Array<{ x: number; t: number; day: string }>;
  /** A time's place: exact on a bar, between bars by time inside a session, half a slot after the last bar of a closed stretch. */
  xOf: (t: number) => number;
  /** The bar at or nearest before a place (a time label for the crosshair). */
  tAt: (x: number) => number | null;
};

/**
 * The session axis (charts1 items 1 and 2). Intraday (`barMs` set): inside one trading day a bar sits `(t - prev) / barMs`
 * slots after the one before, so a missing bar leaves its slot empty; a new trading day starts one slot after the last
 * bar of the day before, so a night, a weekend or a holiday takes no room. Daily (`barMs` null): one slot a session;
 * a session the read is missing (`missing[i]`, a US stock's daily bar with no bar for the session before) leaves one
 * empty slot. Times past the last bar (the next 30 days of catalysts, the 12-month range's end) are placed one slot a
 * weekday for markets that close at weekends, one a day for coins.
 */
export function sessionAxis(bars: readonly { t: number; s?: AxisBar["s"] | null }[], o: { barMs: number | null; tz: string; weekdays: boolean; missing?: readonly boolean[]; extMs?: number | null }): Axis {
  // charts3: a coarser pre-market or after-hours bar (aggregateBars' extMs) is one slot long, so the step after it is
  // counted in its own length.
  const msAt = (i: number): number | null => (o.barMs && o.extMs && bars[i].s != null && bars[i].s !== "regular" ? Math.max(o.barMs, o.extMs) : o.barMs);
  const xs: number[] = [];
  const holes: number[] = [];
  const sessions: Axis["sessions"] = [];
  const days: string[] = [];
  let x = 0;
  for (let i = 0; i < bars.length; i++) {
    const t = bars[i].t;
    const day = o.barMs ? localDay(t, o.tz) : utcDay(t);
    if (i > 0) {
      const sameDay = day === days[i - 1];
      let step = 1;
      if (o.barMs && sameDay) step = Math.max(1, Math.round((t - bars[i - 1].t) / (msAt(i - 1) as number)));
      if (!o.barMs && o.missing?.[i]) step = 2;
      for (let k = 1; k < step; k++) holes.push(x + k);
      x += step;
    }
    xs.push(x);
    days.push(day);
    if (i === 0 || day !== days[i - 1]) sessions.push({ x, t, day });
  }
  const n = bars.length;
  const tOfIdx = (i: number) => bars[i].t;
  const dayIdx = new Map<string, number>();
  if (!o.barMs) days.forEach((d, i) => dayIdx.set(d, i));
  const stepDays = (from: number, to: number): number => {
    // Weekdays (or days) after `from`'s day up to and including `to`'s day; negative when `to` is earlier.
    const a = Date.parse(`${utcDay(from)}T00:00:00Z`);
    const b = Date.parse(`${utcDay(to)}T00:00:00Z`);
    const sign = b >= a ? 1 : -1;
    let count = 0;
    for (let d = a + sign * DAY; sign > 0 ? d <= b : d >= b; d += sign * DAY) {
      const wd = new Date(d).getUTCDay();
      if (!o.weekdays || (wd !== 0 && wd !== 6)) count += 1;
    }
    return sign * count;
  };
  const xOf = (t: number): number => {
    if (!n) return 0;
    if (!o.barMs) {
      const i = dayIdx.get(utcDay(t));
      if (i != null) return xs[i];
      if (t > tOfIdx(n - 1)) return xs[n - 1] + Math.max(0.5, stepDays(tOfIdx(n - 1), t));
      if (t < tOfIdx(0)) return xs[0] + Math.min(-0.5, stepDays(tOfIdx(0), t));
      // A day with no bar inside the window (a weekend, a holiday): half a slot before the next session.
      const j = upper(bars, t);
      return xs[j] - 0.5;
    }
    if (t <= tOfIdx(0)) return xs[0] - Math.max(0, (tOfIdx(0) - t) / o.barMs);
    if (t >= tOfIdx(n - 1)) return xs[n - 1] + Math.min(1, (t - tOfIdx(n - 1)) / o.barMs);
    const j = upper(bars, t);
    const i = j - 1;
    if (bars[j].t === t) return xs[j];
    if (days[i] === days[j]) return xs[i] + (t - tOfIdx(i)) / o.barMs;
    // Closed time between two trading days: at the separator, or inside the last bar if it still runs.
    return xs[i] + Math.min(0.5, (t - tOfIdx(i)) / o.barMs);
  };
  const tAt = (px: number): number | null => {
    if (!n) return null;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (xs[mid] <= px) lo = mid;
      else hi = mid - 1;
    }
    return xs[lo] <= px || lo === 0 ? bars[lo].t : null;
  };
  return { xs, holes, sessions, xOf, tAt };
}

/** The first index whose time is above `t` (bars ascending), clamped to the last. */
function upper(bars: readonly { t: number }[], t: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].t > t) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export type Tick = { x: number; label: string };

/**
 * The time axis's labels (charts1 item 5), at most `max` of them, each on a bar's own place:
 *   1D: round hours (every 1, 2, 3 or 4 hours, whichever fits), and the date where a new day starts
 *   5D and 1M: each trading day's first bar ("Wed 17"), every other or every fifth when they do not fit ("Dec 8")
 *   daily: the first session of each week, month, quarter or year, whichever is the finest that fits ("Oct 6", "Nov", "2026")
 */
export function axisTicks(bars: readonly { t: number }[], axis: Pick<Axis, "xs" | "sessions">, o: { span: SpanKey; tz: string; max: number }): Tick[] {
  const max = Math.max(2, o.max);
  if (!bars.length) return [];
  const fmt = (t: number, opt: Intl.DateTimeFormatOptions) => new Date(t).toLocaleString("en-US", { timeZone: o.tz, ...opt });
  const thin = (list: Tick[]): Tick[] => {
    if (list.length <= max) return list;
    const k = Math.ceil(list.length / max);
    return list.filter((_, i) => i % k === 0);
  };
  if (o.span === "1D") {
    for (const every of [1, 2, 3, 4, 6]) {
      const out: Tick[] = [];
      let lastHour = "";
      bars.forEach((b, i) => {
        const hour = fmt(b.t, { hour: "numeric", hour12: false });
        const mins = Number(fmt(b.t, { minute: "numeric" }));
        const key = `${localDay(b.t, o.tz)} ${hour}`;
        if (key === lastHour) return;
        lastHour = key;
        const newDay = i > 0 && localDay(b.t, o.tz) !== localDay(bars[i - 1].t, o.tz);
        if (newDay) out.push({ x: axis.xs[i], label: fmt(b.t, { month: "short", day: "numeric" }) });
        else if (mins === 0 && Number(hour) % every === 0) out.push({ x: axis.xs[i], label: fmt(b.t, { hour: "numeric" }) });
      });
      if (out.length <= max) return out;
    }
    return thin(axis.sessions.map((s) => ({ x: s.x, label: fmt(s.t, { month: "short", day: "numeric" }) })));
  }
  if (o.span === "5D" || o.span === "1M") {
    const list = axis.sessions.map((s) => ({ x: s.x, t: s.t }));
    if (list.length <= max) return list.map((s) => ({ x: s.x, label: fmt(s.t, { weekday: "short", day: "numeric" }) }));
    return thin(list.map((s) => ({ x: s.x, label: fmt(s.t, { month: "short", day: "numeric" }) })));
  }
  // Daily bars carry their UTC day.
  const day = (t: number) => utcDay(t);
  const week = (t: number) => {
    const d = new Date(`${day(t)}T00:00:00Z`);
    const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
    return mon.toISOString().slice(0, 10);
  };
  const levels: Array<{ key: (t: number) => string; label: (t: number) => string }> = [
    { key: week, label: (t) => new Date(t).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) },
    { key: (t) => day(t).slice(0, 7), label: (t) => (day(t).slice(5, 7) === "01" ? day(t).slice(0, 4) : new Date(t).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })) },
    { key: (t) => `${day(t).slice(0, 4)}Q${Math.floor((Number(day(t).slice(5, 7)) - 1) / 3)}`, label: (t) => (day(t).slice(5, 7) <= "03" ? day(t).slice(0, 4) : new Date(t).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })) },
    { key: (t) => day(t).slice(0, 4), label: (t) => day(t).slice(0, 4) },
  ];
  for (const lv of levels) {
    const out: Tick[] = [];
    bars.forEach((b, i) => {
      // The first bar starts a period only if the bar before the window was in another one; it is left out (a label
      // on the very first bar reads as the window's start, not a period's).
      if (i > 0 && lv.key(b.t) !== lv.key(bars[i - 1].t)) out.push({ x: axis.xs[i], label: lv.label(b.t) });
    });
    if (out.length <= max && out.length >= 2) return out;
  }
  const years: Tick[] = [];
  bars.forEach((b, i) => {
    if (i > 0 && day(b.t).slice(0, 4) !== day(bars[i - 1].t).slice(0, 4)) years.push({ x: axis.xs[i], label: day(b.t).slice(0, 4) });
  });
  return thin(years);
}

/**
 * Bars an indicator needs before its first value (charts1 item 4), each the index of its first value plus one in
 * src/lib/indicators.ts on a full series (session-axis.test.ts proves every number against the maths). A chart with
 * fewer bars says "needs N bars" instead of drawing nothing or a stub.
 */
export const NEEDS = {
  sma20: 20, sma50: 50, sma100: 100, sma200: 200,
  ema9: 9, ema21: 21, ema50: 50, ema200: 200,
  bollinger: 20, donchian: 20, vwap: 1, ichimoku: 52,
  rsi: 15, stochRsi: 32, macd: 34, atr: 14, adx: 28, obv: 1, bbands: 20,
} as const;
export type NeedId = keyof typeof NEEDS;

/** An indicator's need, or null for one with no lookback worth stating (levels, pivots, the coin panes). */
export function needFor(id: string): number | null {
  return Object.prototype.hasOwnProperty.call(NEEDS, id) ? NEEDS[id as NeedId] : null;
}

/**
 * The plotted rows on the session axis: each row with its place `x`, and one empty row (`gap: true`, no price, no
 * indicator value) in the first slot of each hole, so a line stops at the hole and starts again after it instead of
 * being drawn across it (charts1 item 2). A closed stretch between two trading days is not a hole: its bars sit side
 * by side, and the line goes from one bar to the next as the indicator itself does.
 */
export function withBreaks<R extends { t: number }>(rows: readonly R[], axis: Pick<Axis, "xs" | "holes">): Array<(R & { x: number }) | { x: number; t: number; gap: true }> {
  const out: Array<(R & { x: number }) | { x: number; t: number; gap: true }> = [];
  const holes = new Set(axis.holes);
  rows.forEach((r, i) => {
    const x = axis.xs[i];
    if (i > 0 && holes.has(axis.xs[i - 1] + 1)) out.push({ x: axis.xs[i - 1] + 1, t: (rows[i - 1].t + r.t) / 2, gap: true });
    out.push({ ...r, x });
  });
  return out;
}

/** The number of trading days the bars cover (the summary says "over 5 sessions" on a multi-day intraday chart). */
export function sessionCount(bars: readonly { t: number }[], tz: string): number {
  return new Set(bars.map((b) => localDay(b.t, tz))).size;
}

/** The drawn bar nearest a place on the axis (xs ascending); -1 with no bars. The crosshair's bar under the pointer. */
export function nearestIndex(xs: readonly number[], v: number): number {
  if (!xs.length) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && Math.abs(xs[lo - 1] - v) <= Math.abs(xs[lo] - v) ? lo - 1 : lo;
}

/** Which upper corner the crosshair's read-out takes: the half of the plot away from the pointer, so it never covers the bar it describes. */
export function tipSide(px: number, left: number, width: number): "left" | "right" {
  return px < left + width / 2 ? "right" : "left";
}
