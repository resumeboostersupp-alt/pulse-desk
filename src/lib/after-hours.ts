// After hours, overnight and pre-market (owner 2026-12-06: "we need to also monitor after hours activity to help
// predict movements during market open"). Pure: the clock (which session is being read and which snapshot is due),
// Yahoo's spark answer with the extended sessions turned into one reading per stock, the movers rows and their chip
// words, the futures-implied open for SPY and QQQ, the alert events, and every definition of the registered tests
// 2026-12-07-after-hours-to-open-history and 2026-12-07-after-hours-forward (version ah-v1): bands, arms, the
// monthly-block t, the pass rule and the placebo. The history script (scripts/backtest-after-hours.mjs) and the forward
// grader (after-hours.server.ts) import these; nothing is copied.
//
// What the free feeds carry, said on the page: Yahoo's five-minute bars cover 04:00-09:30 and 16:00-20:00 New York time
// with prices only (its extended bars carry no volume); nothing free carries single stocks between 20:00 and 04:00;
// Alpaca's free feed is the IEX exchange only, which trades 08:00-17:00, so its volume and trade counts are a thin slice.
import { closeMinuteOf, isSession, newYorkNow, nextSession, OPEN_MINUTE, previousSession } from "./nyse-calendar.ts";
import { easternToUtc } from "./outside/release-calendar.ts";
import { fmtSignedPct as signedPct } from "../components/ui/format.ts";

export const AH_VERSION = "ah-v1";
export const HISTORY_ID = "2026-12-07-after-hours-to-open-history";
export const FORWARD_ID = "2026-12-07-after-hours-forward";
export const SNAP_KIND = "after-hours-snap";
export const VIEW_KEY = "after-hours-scan";
export const ALERTS_KEY = "after-hours-alerts";
export const TALLY_KEY = "after-hours-forward-tally";
export const RETENTION_DAYS = 400;
/** A move at least this many times the stock's usual daily move is an alert (the pre-market scan's size). */
export const ALERT_MULTIPLE = 2.5;
export const SEED = 20261207;

const PRE_START = 4 * 60;
const POST_END = 20 * 60;

// ------------------------------------------------------------------ the clock

export type Phase = "after" | "overnight" | "pre" | "regular" | "closed";
export type SlotId = "1800" | "2000" | "0400" | "0800" | "0925";
export const SLOTS: readonly SlotId[] = ["1800", "2000", "0400", "0800", "0925"];
export const SLOT_WORDS: Record<SlotId, string> = { "1800": "18:00", "2000": "20:00", "0400": "04:00", "0800": "08:00", "0925": "09:25" };

/**
 * At a moment: the session being predicted (d: today before the open on a session day, else the next session), the
 * session whose close the moves are measured from (p), the phase, and the snapshot slot that is due (null during the
 * regular session and from 16:00 to 18:00).
 */
export function clockAt(ms: number): { phase: Phase; day: string; minute: number; p: string; d: string; slot: SlotId | null } {
  const { day, minute } = newYorkNow(ms);
  const session = isSession(day);
  const close = closeMinuteOf(day);
  const d = session && minute < OPEN_MINUTE ? day : nextSession(day);
  const p = previousSession(d);
  let phase: Phase = "closed";
  if (session && close != null) phase = minute >= PRE_START && minute < OPEN_MINUTE ? "pre" : minute >= OPEN_MINUTE && minute < close ? "regular" : minute >= close && minute < POST_END ? "after" : "overnight";
  let slot: SlotId | null = null;
  if (day === p) slot = minute >= POST_END ? "2000" : minute >= 18 * 60 ? "1800" : null;
  else if (day > p && day < d) slot = "2000";
  else if (day === d) slot = minute < PRE_START ? "2000" : minute < 8 * 60 ? "0400" : minute < 9 * 60 ? "0800" : "0925";
  return { phase, day, minute, p, d, slot };
}

/** Whether the collector reads the extended sessions at this moment: from the close to 20:00 and 04:00 to the open. */
export const readsNow = (ms: number): boolean => {
  const c = clockAt(ms);
  return c.phase === "after" || c.phase === "pre" || c.slot === "2000";
};

/** The estimates slot of a snapshot: the session predicted and the time, e.g. "2026-12-08T2000". */
export const slotKey = (d: string, slot: SlotId) => `${d}T${slot}`;

// ------------------------------------------------------------------ Yahoo spark with the extended sessions

export type ExtReading = {
  symbol: string;
  /** The official close the moves are measured from (session p). */
  ref: number;
  refDay: string;
  /** Last five-minute close in p's post-market (16:00-20:00), when there was one. */
  post: number | null;
  postAt: number | null;
  postBars: number;
  /** Last five-minute close in d's pre-market (04:00-09:30), when there was one. */
  pre: number | null;
  preAt: number | null;
  preBars: number;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * One symbol's spark answer (range 1d or 2d, interval 5m, includePrePost=true) to its extended readings for sessions
 * p and d. The reference close is the official close of p: regularMarketPrice when Yahoo's regular-market time is on
 * p, else Yahoo's previous close when its regular-market day is d, else the chart's previous close when the series
 * holds only d (never on a two-day series, where it is the close before p). Null when none can be told.
 */
export function readExtended(symbol: string, r: { timestamp?: unknown; meta?: Record<string, unknown>; indicators?: { quote?: Array<{ close?: unknown }> } } | null | undefined, p: string, d: string, nowMs: number): ExtReading | null {
  if (!r || !Array.isArray(r.timestamp)) return null;
  const meta = r.meta ?? {};
  const closes = Array.isArray(r.indicators?.quote?.[0]?.close) ? (r.indicators!.quote![0].close as unknown[]) : [];
  const rmt = num(meta.regularMarketTime);
  const rmDay = rmt != null ? newYorkNow(rmt * 1000).day : null;
  let ref: number | null = null;
  const regular = num(meta.regularMarketPrice);
  if (rmDay === p && regular != null && regular > 0) ref = regular;
  const pClose = closeMinuteOf(p) ?? 16 * 60;
  let post: number | null = null;
  let postAt: number | null = null;
  let postBars = 0;
  let pre: number | null = null;
  let preAt: number | null = null;
  let preBars = 0;
  let sawD = false;
  let sawP = false;
  for (let i = 0; i < r.timestamp.length; i++) {
    const t = num(r.timestamp[i]);
    const c = num(closes[i]);
    if (t == null) continue;
    const ms = t * 1000;
    if (ms > nowMs) continue;
    const at = newYorkNow(ms);
    if (at.day === d) sawD = true;
    if (at.day === p) sawP = true;
    if (c == null || !(c > 0)) continue;
    if (at.day === p && at.minute >= pClose && at.minute < POST_END) {
      post = c;
      postAt = ms;
      postBars++;
    } else if (at.day === d && at.minute >= PRE_START && at.minute < OPEN_MINUTE) {
      pre = c;
      preAt = ms;
      preBars++;
    }
  }
  if (ref == null && sawD) {
    // p's official close when Yahoo's regular price is not on p. `previousClose` is the close of the session before
    // Yahoo's regular-market day, so it is p's close when that day is d. `chartPreviousClose` is the close before the
    // FIRST day of the series: p's close only for a d-only series (range=1d); on a range=2d series that also holds p
    // (SPY and QQQ are read that way) it is the close two sessions back, so it is not used then.
    const prevClose = num(meta.previousClose);
    const chartPrev = num(meta.chartPreviousClose);
    if (rmDay === d && prevClose != null && prevClose > 0) ref = prevClose;
    else if (!sawP && chartPrev != null && chartPrev > 0) ref = chartPrev;
  }
  if (ref == null) return null;
  return { symbol, ref, refDay: p, post, postAt, postBars, pre, preAt, preBars };
}

/** The spark answer's per-symbol results: { spark: { result: [{ symbol, response: [r] }] } }. */
export function sparkResults(json: unknown): Map<string, Parameters<typeof readExtended>[1]> {
  const out = new Map<string, Parameters<typeof readExtended>[1]>();
  const res = (json as { spark?: { result?: unknown } } | null)?.spark?.result;
  if (!Array.isArray(res)) return out;
  for (const x of res) {
    const sym = typeof x?.symbol === "string" ? x.symbol : null;
    const r = Array.isArray(x?.response) ? x.response[0] : null;
    if (sym && r) out.set(sym, r);
  }
  return out;
}

// ------------------------------------------------------------------ rows

export type Iex = { v: number; n: number };
export type Reason = "earnings after close" | "earnings before open" | "halted" | null;

export type AhRow = {
  s: string;
  ref: number;
  /** The newest extended price (pre-market when there is one, else after hours) and when. */
  last: number;
  lastAt: number;
  /** Which session that price is from. */
  leg: "post" | "pre";
  /** last / ref - 1. */
  move: number;
  /** The after-hours move alone (p's 16:00-20:00), when read. */
  postMove: number | null;
  /** ln(last / ref) over the usual daily move; null when the usual move is not stored. */
  mult: number | null;
  usual: number | null;
  /** Yahoo five-minute bars with a trade in the post-market and the pre-market. */
  bars: number;
  /** IEX volume and trades in the same window (08:00-17:00 only), when read. */
  iex: Iex | null;
  /** The usual IEX volume for this slot from stored snapshots (median of up to 20), and how many were stored. */
  usualIexV: number | null;
  reason: Reason;
  news: string | null;
};

/** One stock's row from its reading; null when it has no extended trade since p's close. */
export function rowOf(x: ExtReading, usual: number | null, iex: Iex | null, usualIexV: number | null, reason: Reason, news: string | null = null): AhRow | null {
  const pre = x.pre != null && x.preAt != null;
  const last = pre ? x.pre! : x.post;
  const lastAt = pre ? x.preAt! : x.postAt;
  if (last == null || lastAt == null || !(x.ref > 0)) return null;
  const lr = Math.log(last / x.ref);
  return {
    s: x.symbol,
    ref: x.ref,
    last,
    lastAt,
    leg: pre ? "pre" : "post",
    move: last / x.ref - 1,
    postMove: x.post != null ? x.post / x.ref - 1 : null,
    mult: usual != null && usual > 0 ? lr / usual : null,
    usual: usual != null && usual > 0 ? usual : null,
    bars: x.postBars + x.preBars,
    iex,
    usualIexV,
    reason,
    news,
  };
}

/** Rows by the size of the move in usual moves (rows without a usual move after, by the move itself). */
export function sortRows(rows: readonly AhRow[], key: "mult" | "move" | "volume" | "symbol" = "mult", dir: 1 | -1 = -1): AhRow[] {
  const v = (r: AhRow): number | null => (key === "mult" ? (r.mult == null ? null : Math.abs(r.mult)) : key === "move" ? Math.abs(r.move) : key === "volume" ? volumeMultiple(r) : null);
  return [...rows].sort((a, b) => {
    if (key === "symbol") return dir * (a.s < b.s ? 1 : a.s > b.s ? -1 : 0) * -1;
    const x = v(a);
    const y = v(b);
    if (x == null && y == null) return a.s < b.s ? -1 : 1;
    if (x == null) return 1;
    if (y == null) return -1;
    return dir === -1 ? y - x : x - y;
  });
}

export const volumeMultiple = (r: Pick<AhRow, "iex" | "usualIexV">): number | null => (r.iex && r.usualIexV != null && r.usualIexV > 0 ? r.iex.v / r.usualIexV : null);

/** "12x", "3.1x", "<0.1x". */
export const multipleText = (x: number): string => (x >= 10 ? `${Math.round(x)}x` : x < 0.1 ? "<0.1x" : `${x.toFixed(1)}x`);

// Signed percent: true minus, no sign on a move that rounds to zero (it read "−0.0%").
const signed = (x: number, d = 1) => signedPct(x, d);

/** "After hours +6.2% (3.1x usual move, 12x usual volume) · earnings after close". */
export function chipText(r: AhRow): string {
  const parts: string[] = [];
  if (r.mult != null) parts.push(`${Math.abs(r.mult).toFixed(1)}x usual move`);
  const vm = volumeMultiple(r);
  if (vm != null) parts.push(`${multipleText(vm)} usual IEX volume`);
  const head = `${r.leg === "pre" ? "Pre-market" : "After hours"} ${signed(r.move)}${parts.length ? ` (${parts.join(", ")})` : ""}`;
  return r.reason ? `${head} · ${r.reason}` : head;
}

/** "3 trades on IEX", "12 five-minute bars with a trade (Yahoo)": how thin the reading is. */
export function thinText(r: Pick<AhRow, "iex" | "bars">): string {
  const y = `${r.bars} five-minute bar${r.bars === 1 ? "" : "s"} with a trade (Yahoo)`;
  if (!r.iex) return y;
  return `${r.iex.n.toLocaleString("en-US")} trade${r.iex.n === 1 ? "" : "s"} on IEX · ${y}`;
}

/** Whether the reading is thin enough to say so on the row: under 6 five-minute bars, or under 10 IEX trades. */
export const isThin = (r: Pick<AhRow, "iex" | "bars">): boolean => r.bars < 6 || (r.iex != null && r.iex.n < 10);

/** Median of up to the last 20 values; null when none. */
export function usualOf(values: readonly number[]): number | null {
  const xs = values.filter((v) => Number.isFinite(v) && v >= 0).slice(-20).sort((a, b) => a - b);
  if (!xs.length) return null;
  const m = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
}

// ------------------------------------------------------------------ the overnight backdrop and the implied open

export type Backdrop = { id: string; label: string; ref: number | null; last: number | null; lastAt: number | null; move: number | null; basis: "since 16:00" | "day change" };

export const BACKDROP: ReadonlyArray<{ id: string; label: string; basis: Backdrop["basis"] }> = [
  { id: "ES=F", label: "S&P 500 futures", basis: "since 16:00" },
  { id: "NQ=F", label: "Nasdaq 100 futures", basis: "since 16:00" },
  { id: "RTY=F", label: "Russell 2000 futures", basis: "since 16:00" },
  { id: "YM=F", label: "Dow futures", basis: "since 16:00" },
  { id: "BTC-USD", label: "Bitcoin", basis: "since 16:00" },
  { id: "ETH-USD", label: "Ether", basis: "since 16:00" },
  { id: "^N225", label: "Nikkei 225", basis: "day change" },
  { id: "^HSI", label: "Hang Seng", basis: "day change" },
  { id: "^KS11", label: "KOSPI", basis: "day change" },
  { id: "^STOXX50E", label: "Euro Stoxx 50", basis: "day change" },
  { id: "^GDAXI", label: "DAX", basis: "day change" },
  { id: "^FTSE", label: "FTSE 100", basis: "day change" },
];

/** The close of the session before the newest one in a spark answer, or null when the answer holds one session. */
function priorSessionClose(r: Parameters<typeof readExtended>[1]): number | null {
  if (!r || !Array.isArray(r.timestamp)) return null;
  const closes = Array.isArray(r.indicators?.quote?.[0]?.close) ? (r.indicators!.quote![0].close as unknown[]) : [];
  let later: number | null = null;
  for (let i = r.timestamp.length - 1; i >= 0; i--) {
    const t = num(r.timestamp[i]);
    const c = num(closes[i]);
    if (t == null || c == null || !(c > 0)) continue;
    if (later != null && later - t >= 4 * 3600) return c;
    later = t;
  }
  return null;
}

/**
 * A backdrop line from its spark answer (range 2d, interval 5m). "Since 16:00": the last close at or before p's close
 * (16:00 New York, 13:00 on a half day) against the newest. "Day change": Yahoo's regular price against its previous
 * close, for markets whose day falls inside the US night.
 */
export function backdropOf(id: string, label: string, basis: Backdrop["basis"], r: Parameters<typeof readExtended>[1], p: string, nowMs: number, day: Parameters<typeof readExtended>[1] = null): Backdrop {
  const empty: Backdrop = { id, label, ref: null, last: null, lastAt: null, move: null, basis };
  if (basis === "day change") {
    // pipeline4: the one-session read (range 1d) first, the board's own base. Its chartPreviousClose is the previous
    // session's official close: on 2026-12-18 the board's +0.61% (HSI), +1.15% (DAX) and +1.15% (Euro Stoxx 50) are
    // exactly Friday's close over Thursday's stored close (21,872.67, 25,175.51, 6,051.28 on the 2026-12-17 live check),
    // while the two-day bars' last close before the session gave +0.23%, +0.48% and +0.40% (issue #5, recurring).
    const dm = day?.meta ?? null;
    const dLast = num(dm?.regularMarketPrice);
    const dRef = num(dm?.chartPreviousClose) ?? num(dm?.previousClose);
    if (dLast != null && dRef != null && dRef > 0) {
      const t = num(dm?.regularMarketTime);
      return { ...empty, ref: dRef, last: dLast, lastAt: t != null ? t * 1000 : null, move: dLast / dRef - 1 };
    }
  }
  if (!r) return empty;
  const meta = r.meta ?? {};
  if (basis === "day change") {
    const last = num(meta.regularMarketPrice);
    // previousClose when Yahoo gives it. On this range=2d spark it usually does not, and chartPreviousClose is the
    // close before the FIRST session of the window (two sessions back when both are in it: dataaudit4 M1), so the
    // previous session's close is read from the bars: the last close before the newest session (a gap of 4 hours or
    // more; a lunch break is shorter). Only a one-session window falls back to chartPreviousClose.
    const ref = num(meta.previousClose) ?? priorSessionClose(r) ?? num(meta.chartPreviousClose);
    const t = num(meta.regularMarketTime);
    return { ...empty, ref, last, lastAt: t != null ? t * 1000 : null, move: last != null && ref != null && ref > 0 ? last / ref - 1 : null };
  }
  if (!Array.isArray(r.timestamp)) return empty;
  const closes = Array.isArray(r.indicators?.quote?.[0]?.close) ? (r.indicators!.quote![0].close as unknown[]) : [];
  const cm = closeMinuteOf(p) ?? 16 * 60;
  const cut = easternToUtc(p, Math.floor(cm / 60), cm % 60);
  let ref: number | null = null;
  let last: number | null = null;
  let lastAt: number | null = null;
  for (let i = 0; i < r.timestamp.length; i++) {
    const t = num(r.timestamp[i]);
    const c = num(closes[i]);
    if (t == null || c == null || !(c > 0)) continue;
    const ms = t * 1000;
    if (ms > nowMs) continue;
    // A five-minute bar is stamped at its start: the bar that ends at the close starts five minutes before it.
    if (ms + 5 * 60_000 <= cut) ref = c;
    last = c;
    lastAt = ms;
  }
  return { ...empty, ref, last, lastAt, move: ref != null && last != null && lastAt != null && lastAt >= cut ? last / ref - 1 : null };
}

/** SPY (or QQQ) at p's close moved by the futures' move since then: arithmetic, not a forecast. */
export function impliedOpen(fundClose: number | null, futuresRef: number | null, futuresNow: number | null): { price: number; move: number } | null {
  if (fundClose == null || futuresRef == null || futuresNow == null || !(fundClose > 0) || !(futuresRef > 0) || !(futuresNow > 0)) return null;
  const move = futuresNow / futuresRef - 1;
  return { price: fundClose * (1 + move), move };
}

// ------------------------------------------------------------------ alerts

/** One "after-hours mover" event per stock per session predicted, for moves of ALERT_MULTIPLE usual moves or more. */
export function moverEvents(d: string, rows: readonly AhRow[]): Array<{ id: string; day: string; kind: "after-hours-mover"; symbol: string; title: string; body: string }> {
  const out: Array<{ id: string; day: string; kind: "after-hours-mover"; symbol: string; title: string; body: string }> = [];
  for (const r of rows) {
    if (r.mult == null || Math.abs(r.mult) < ALERT_MULTIPLE) continue;
    out.push({
      id: `${d}|after-hours|${r.s}`,
      day: d,
      kind: "after-hours-mover",
      symbol: r.s,
      title: `${r.s} ${r.leg === "pre" ? "pre-market" : "after hours"} ${signed(r.move)}`,
      body: `${chipText(r)}. ${thinText(r)}. A list of what moved, not a forecast: no tested edge.`,
    });
  }
  return out;
}

// ------------------------------------------------------------------ the registered tests (ah-v1)

export type Band = "quiet" | "small" | "mid" | "large";
export const BAND_WORDS: Record<Band, string> = { quiet: "under 1x", small: "1x to 2x", mid: "2x to 4x", large: "4x and over" };

export function bandOf(m: number | null | undefined): Band | null {
  if (m == null || !Number.isFinite(m)) return null;
  const a = Math.abs(m);
  return a < 1 ? "quiet" : a < 2 ? "small" : a < 4 ? "mid" : "large";
}

export type Signal = "ah" | "ext";
export type ArmId = `${Signal}-${"small" | "mid" | "large" | "earnings" | "no-earnings"}`;
export const ARMS: ReadonlyArray<{ id: ArmId; signal: Signal; band?: Exclude<Band, "quiet">; earnings?: boolean; label: string }> = [
  { id: "ah-small", signal: "ah", band: "small", label: "After hours (to 20:00), 1x-2x usual move" },
  { id: "ah-mid", signal: "ah", band: "mid", label: "After hours (to 20:00), 2x-4x usual move" },
  { id: "ah-large", signal: "ah", band: "large", label: "After hours (to 20:00), 4x usual move and over" },
  { id: "ext-small", signal: "ext", band: "small", label: "By 09:25, 1x-2x usual move" },
  { id: "ext-mid", signal: "ext", band: "mid", label: "By 09:25, 2x-4x usual move" },
  { id: "ext-large", signal: "ext", band: "large", label: "By 09:25, 4x usual move and over" },
  { id: "ah-earnings", signal: "ah", earnings: true, label: "After hours, earnings after the close or before the open" },
  { id: "ah-no-earnings", signal: "ah", earnings: false, label: "After hours, no earnings" },
  { id: "ext-earnings", signal: "ext", earnings: true, label: "By 09:25, earnings after the close or before the open" },
  { id: "ext-no-earnings", signal: "ext", earnings: false, label: "By 09:25, no earnings" },
];

/** One eligible stock-day of the test. */
export type StockDay = {
  s: string;
  /** Session predicted. */
  d: string;
  /** ln(P20 / C_p) and ln(P0925 / C_p); null when not read. */
  ah: number | null;
  ext: number | null;
  u: number;
  gap: number;
  session: number;
  /** Round-trip cost (fraction). */
  cost: number;
  earnings: boolean;
};

export const signalOf = (r: Pick<StockDay, "ah" | "ext">, s: Signal): number | null => (s === "ah" ? r.ah : r.ext);

export function isMember(r: StockDay, arm: (typeof ARMS)[number]): boolean {
  const x = signalOf(r, arm.signal);
  if (x == null || x === 0) return false;
  const b = bandOf(x / r.u);
  if (b == null || b === "quiet") return false;
  if (arm.band) return b === arm.band;
  return arm.earnings === r.earnings;
}

/** Bars in New York time for building the history: hourly bars with the extended sessions. */
export type HourBar = { t: number; o: number | null; c: number | null };

/**
 * Per New York day of an hourly series: P20 (close of the last bar that starts at or after the day's close minute and
 * before 20:00), P0400 (open of the first bar starting 04:00 to before 09:30) and P0925 (close of the last such bar).
 */
export function extendedByDay(bars: readonly HourBar[]): Map<string, { p20: number | null; p0400: number | null; p0925: number | null }> {
  const out = new Map<string, { p20: number | null; p0400: number | null; p0925: number | null }>();
  for (const b of bars) {
    const { day, minute } = newYorkNow(b.t);
    const close = closeMinuteOf(day);
    if (close == null) continue;
    let e = out.get(day);
    if (!e) out.set(day, (e = { p20: null, p0400: null, p0925: null }));
    if (minute >= close && minute < POST_END && b.c != null && b.c > 0) e.p20 = b.c;
    if (minute >= PRE_START && minute < OPEN_MINUTE) {
      if (e.p0400 == null && b.o != null && b.o > 0) e.p0400 = b.o;
      if (b.c != null && b.c > 0) e.p0925 = b.c;
    }
  }
  return out;
}

/** The sample standard deviation of the 60 daily log returns ending at each index (at least 40 needed), else null. */
export function usualMoves(closes: readonly number[], window = 60, least = 40): Array<number | null> {
  const r: Array<number | null> = closes.map((c, i) => (i > 0 && c > 0 && closes[i - 1] > 0 ? Math.log(c / closes[i - 1]) : null));
  return closes.map((_, i) => {
    const xs: number[] = [];
    for (let k = Math.max(1, i - window + 1); k <= i; k++) if (r[k] != null) xs.push(r[k]!);
    if (xs.length < least) return null;
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1);
    return v > 0 ? Math.sqrt(v) : null;
  });
}

// ------------------------------------------------------------------ statistics

const meanOf = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function normCdf(z: number): number {
  // Abramowitz and Stegun 7.1.26.
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
export const pTwo = (t: number | null): number | null => (t == null || !Number.isFinite(t) ? null : 2 * (1 - normCdf(Math.abs(t))));

/** Benjamini-Hochberg adjusted p values (nulls stay null and do not count). */
export function bh(ps: ReadonlyArray<number | null>): Array<number | null> {
  const idx = ps.map((p, i) => ({ p, i })).filter((x): x is { p: number; i: number } => x.p != null).sort((a, b) => a.p - b.p);
  const m = idx.length;
  const out: Array<number | null> = ps.map(() => null);
  let min = 1;
  for (let k = m - 1; k >= 0; k--) {
    min = Math.min(min, (idx[k].p * m) / (k + 1));
    out[idx[k].i] = min;
  }
  return out;
}

/** Mean over months, its standard error over months and t. */
export function monthlyT(byMonth: ReadonlyArray<number>): { months: number; mean: number | null; se: number | null; t: number | null } {
  const n = byMonth.length;
  const m = meanOf(byMonth);
  if (m == null || n < 2) return { months: n, mean: m, se: null, t: null };
  const v = byMonth.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  const se = Math.sqrt(v / n);
  return { months: n, mean: m, se, t: se > 0 ? m / se : null };
}

const halves = (xs: ReadonlyArray<{ x: number }>): [number | null, number | null] => {
  const h = Math.floor(xs.length / 2);
  return [meanOf(xs.slice(0, h).map((v) => v.x)), meanOf(xs.slice(h).map((v) => v.x))];
};

/** The mean SESSION of all eligible stock-days on each session: the no-signal baseline. */
export function sessionMeans(rows: readonly StockDay[]): Map<string, number> {
  const acc = new Map<string, { s: number; n: number }>();
  for (const r of rows) {
    const e = acc.get(r.d) ?? { s: 0, n: 0 };
    e.s += r.session;
    e.n++;
    acc.set(r.d, e);
  }
  return new Map([...acc].map(([d, e]) => [d, e.s / e.n]));
}

export type ArmStat = {
  id: ArmId;
  label: string;
  members: number;
  sessions: number;
  months: number;
  /** Means over months of the per-session means, as fractions. */
  g: number | null;
  base: number | null;
  e: number | null;
  cost: number | null;
  gNet: number | null;
  revNet: number | null;
  se: number | null;
  t: number | null;
  p: number | null;
  firstHalf: number | null;
  secondHalf: number | null;
  /** Share of members whose session went the signal's way. */
  continued: number | null;
};

type Acc = { e: number; g: number; b: number; c: number; net: number; rev: number; n: number };

export function armStats(rows: readonly StockDay[], means: ReadonlyMap<string, number> = sessionMeans(rows)): ArmStat[] {
  const days = ARMS.map(() => new Map<string, Acc>());
  const members = ARMS.map(() => 0);
  const same = ARMS.map(() => 0);
  const moved = ARMS.map(() => 0);
  const bandIdx = { small: [0, 3], mid: [1, 4], large: [2, 5] } as const;
  for (const r of rows) {
    for (const signal of ["ah", "ext"] as const) {
      const x = signalOf(r, signal);
      if (x == null || x === 0) continue;
      const band = bandOf(x / r.u);
      if (band == null || band === "quiet") continue;
      const off = signal === "ah" ? 0 : 1;
      const arms = [bandIdx[band][off], 6 + off * 2 + (r.earnings ? 0 : 1)];
      const s = Math.sign(x);
      const g = s * r.session;
      const b = s * (means.get(r.d) ?? 0);
      for (const i of arms) {
        let a = days[i].get(r.d);
        if (!a) days[i].set(r.d, (a = { e: 0, g: 0, b: 0, c: 0, net: 0, rev: 0, n: 0 }));
        a.e += g - b;
        a.g += g;
        a.b += b;
        a.c += r.cost;
        a.net += g - r.cost;
        a.rev += -g - r.cost;
        a.n++;
        members[i]++;
        if (r.session !== 0) { moved[i]++; if (g > 0) same[i]++; }
      }
    }
  }
  return ARMS.map((arm, i) => {
    const months = new Map<string, { acc: Omit<Acc, "n">; n: number }>();
    for (const [d, a] of days[i]) {
      const m = d.slice(0, 7);
      const x = months.get(m) ?? { acc: { e: 0, g: 0, b: 0, c: 0, net: 0, rev: 0 }, n: 0 };
      for (const k of ["e", "g", "b", "c", "net", "rev"] as const) x.acc[k] += a[k] / a.n;
      x.n++;
      months.set(m, x);
    }
    const ordered = [...months.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, x]) => x);
    const series = (k: keyof Omit<Acc, "n">) => ordered.map((x) => ({ x: x.acc[k] / x.n }));
    const eS = series("e");
    const t = monthlyT(eS.map((v) => v.x));
    const [h1, h2] = halves(eS);
    const mm = (k: keyof Omit<Acc, "n">) => meanOf(series(k).map((v) => v.x));
    return {
      id: arm.id,
      label: arm.label,
      members: members[i],
      sessions: days[i].size,
      months: eS.length,
      g: mm("g"),
      base: mm("b"),
      e: t.mean,
      cost: mm("c"),
      gNet: mm("net"),
      revNet: mm("rev"),
      se: t.se,
      t: t.t,
      p: pTwo(t.t),
      firstHalf: h1,
      secondHalf: h2,
      continued: moved[i] ? same[i] / moved[i] : null,
    };
  });
}

export type ArmVerdict = "continuation" | "reversal" | "no edge" | "too few to tell" | "void";
export const MIN_MONTHS = 12;
export const MIN_MEMBERS = 200;
export const PLACEBO_DRAWS = 200;
export const PLACEBO_VOID_SHARE = 0.1;

/** The direction an arm's rule reads, before the cost line and with the p given (adjusted or not). */
export function direction(a: Pick<ArmStat, "e" | "firstHalf" | "secondHalf" | "members" | "months">, p: number | null): "continuation" | "reversal" | null {
  if (a.months < MIN_MONTHS || a.members < MIN_MEMBERS || a.e == null || p == null || !(p < 0.05)) return null;
  if (a.e > 0 && (a.firstHalf ?? 0) > 0 && (a.secondHalf ?? 0) > 0) return "continuation";
  if (a.e < 0 && (a.firstHalf ?? 0) < 0 && (a.secondHalf ?? 0) < 0) return "reversal";
  return null;
}

/** The registered pass rule over the ten arms; placeboShare[i] is the share of placebo draws arm i passed. */
export function verdicts(stats: readonly ArmStat[], placeboShare: ReadonlyArray<number | null>): Array<ArmStat & { bhP: number | null; verdict: ArmVerdict; placeboShare: number | null }> {
  // algo12: the correction is across all ten arms; one with no p yet counts as 1 (it was left out, a softer bar).
  const across = bh(stats.map((a) => a.p ?? 1)), adj = across.map((p, i) => (stats[i].p == null ? null : p));
  return stats.map((a, i) => {
    let verdict: ArmVerdict;
    if (a.months < MIN_MONTHS || a.members < MIN_MEMBERS) verdict = "too few to tell";
    else {
      const dir = direction(a, adj[i]);
      verdict = dir === "continuation" && (a.gNet ?? 0) > 0 ? "continuation" : dir === "reversal" && (a.revNet ?? 0) > 0 ? "reversal" : "no edge";
      if ((placeboShare[i] ?? 0) > PLACEBO_VOID_SHARE) verdict = "void";
    }
    return { ...a, bhP: adj[i], verdict, placeboShare: placeboShare[i] ?? null };
  });
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The placebo: within each stock, its signals (ah, ext and the earnings flag together) are shuffled across its own
 * stock-days while every outcome stays on its date; the share of draws in which each arm meets its direction rule
 * (unadjusted p, no cost line).
 */
export function placebo(rows: readonly StockDay[], draws = PLACEBO_DRAWS, seed = SEED): number[] {
  const rnd = mulberry32(seed);
  const means = sessionMeans(rows);
  const byStock = new Map<string, number[]>();
  rows.forEach((r, i) => {
    const l = byStock.get(r.s) ?? [];
    l.push(i);
    byStock.set(r.s, l);
  });
  const passes = ARMS.map(() => 0);
  const shuffled: StockDay[] = rows.map((r) => ({ ...r }));
  for (let k = 0; k < draws; k++) {
    for (const idx of byStock.values()) {
      const perm = [...idx];
      for (let i = perm.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      for (let i = 0; i < idx.length; i++) {
        const from = rows[perm[i]];
        const to = shuffled[idx[i]];
        // The signals move in units of their own day's usual move, so a band means the same size on the new date.
        to.ah = from.ah == null ? null : (from.ah / from.u) * to.u;
        to.ext = from.ext == null ? null : (from.ext / from.u) * to.u;
        to.earnings = from.earnings;
      }
    }
    armStats(shuffled, means).forEach((a, i) => {
      if (direction(a, a.p)) passes[i]++;
    });
  }
  return passes.map((n) => n / draws);
}

export type GapStat = { signal: Signal; n: number; months: number; b: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; carried: boolean; bands: Array<{ band: Band; n: number; b: number | null; hit: number | null }> };

/** Part (i): the share of the signal carried into the opening gap, per month, and the direction hit rate per band. */
export function gapStats(rows: readonly StockDay[], signal: Signal): GapStat {
  const per = new Map<string, { xy: number; xx: number }>();
  const bandAcc = new Map<Band, { xy: number; xx: number; n: number; hit: number; nz: number }>();
  let n = 0;
  for (const r of rows) {
    const x = signalOf(r, signal);
    if (x == null || x === 0) continue;
    const band = bandOf(x / r.u)!;
    const ba = bandAcc.get(band) ?? { xy: 0, xx: 0, n: 0, hit: 0, nz: 0 };
    ba.xy += x * r.gap;
    ba.xx += x * x;
    ba.n++;
    if (r.gap !== 0) { ba.nz++; if (Math.sign(r.gap) === Math.sign(x)) ba.hit++; }
    bandAcc.set(band, ba);
    if (band === "quiet") continue;
    n++;
    const m = r.d.slice(0, 7);
    const e = per.get(m) ?? { xy: 0, xx: 0 };
    e.xy += x * r.gap;
    e.xx += x * x;
    per.set(m, e);
  }
  const series = [...per.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).filter(([, e]) => e.xx > 0).map(([, e]) => ({ x: e.xy / e.xx }));
  const t = monthlyT(series.map((v) => v.x));
  const [h1, h2] = halves(series);
  const bands = (["quiet", "small", "mid", "large"] as const).map((band) => {
    const e = bandAcc.get(band);
    return { band, n: e?.n ?? 0, b: e && e.xx > 0 ? e.xy / e.xx : null, hit: e && e.nz ? e.hit / e.nz : null };
  });
  return { signal, n, months: t.months, b: t.mean, t: t.t, firstHalf: h1, secondHalf: h2, carried: t.mean != null && t.mean > 0 && (t.t ?? 0) >= 2 && (h1 ?? 0) > 0 && (h2 ?? 0) > 0, bands };
}

export type Descriptive = { signal: Signal; band: Exclude<Band, "quiet">; side: "up" | "down"; n: number; gapSame: number | null; sessionSame: number | null; gap: number | null; session: number | null; e: number | null };

/** Per signal, band and side: how often the open gapped the same way and the session went on the same way (N in 100). */
export function descriptive(rows: readonly StockDay[], means: ReadonlyMap<string, number> = sessionMeans(rows)): Descriptive[] {
  const out: Descriptive[] = [];
  for (const signal of ["ah", "ext"] as const)
    for (const band of ["small", "mid", "large"] as const)
      for (const side of ["up", "down"] as const) {
        let n = 0;
        let gs = 0;
        let gn = 0;
        let ss = 0;
        let sn = 0;
        let gap = 0;
        let ses = 0;
        let e = 0;
        for (const r of rows) {
          const x = signalOf(r, signal);
          if (x == null || x === 0 || bandOf(x / r.u) !== band || (side === "up") !== x > 0) continue;
          const s = Math.sign(x);
          n++;
          gap += r.gap;
          ses += r.session;
          e += s * (r.session - (means.get(r.d) ?? 0));
          if (r.gap !== 0) { gn++; if (Math.sign(r.gap) === s) gs++; }
          if (r.session !== 0) { sn++; if (Math.sign(r.session) === s) ss++; }
        }
        out.push({ signal, band, side, n, gapSame: gn ? gs / gn : null, sessionSame: sn ? ss / sn : null, gap: n ? gap / n : null, session: n ? ses / n : null, e: n ? e / n : null });
      }
  return out;
}

/** "62 in 100": the descriptive share as words; "–" when there were fewer than 30 cases. */
export const nIn100 = (share: number | null, n: number): string => (share == null || n < 30 ? "–" : `${Math.round(share * 100)} in 100`);
