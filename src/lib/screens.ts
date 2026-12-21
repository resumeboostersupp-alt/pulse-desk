// Screens: plain, measurable conditions that flag a market today.
//
// A screen is a question, not an answer: "this happened; what tends to come
// next?" Each one is scored on history (scripts/backtest-screens.mjs) and then
// graded forward from the nightly scan, so the Screener tab can say whether a
// flag has meant anything. Scanning thousands of markets always turns up
// something that looks special, which is why a screen is shown with its record.
import { isSession, previousSession } from "./nyse-calendar.ts";

export type DayMetrics = {
  close: number;
  /** Today's return, and the return over the last 5 and 20 sessions. */
  ret1: number;
  ret5: number;
  ret20: number;
  /** Today's return in units of the market's own usual daily move (the 20 sessions before today). */
  z: number | null;
  high63: boolean;
  low63: boolean;
};

/** What a market looks like at close `i`. Needs 63 earlier closes. */
export function metricsAt(closes: number[], i: number): DayMetrics | null {
  if (i < 63 || !(closes[i] > 0) || !(closes[i - 1] > 0)) return null;
  const ret1 = closes[i] / closes[i - 1] - 1;
  let sum = 0;
  let sumSq = 0;
  // Today is left out, so a huge day is measured against the calm before it.
  for (let k = i - 20; k < i; k++) {
    const r = Math.log(closes[k] / closes[k - 1]);
    sum += r;
    sumSq += r * r;
  }
  const variance = sumSq / 20 - (sum / 20) ** 2;
  let high = -Infinity;
  let low = Infinity;
  for (let k = i - 62; k <= i; k++) {
    high = Math.max(high, closes[k]);
    low = Math.min(low, closes[k]);
  }
  return {
    close: closes[i],
    ret1,
    ret5: closes[i] / closes[i - 5] - 1,
    ret20: closes[i] / closes[i - 20] - 1,
    z: variance > 0 ? Math.log(closes[i] / closes[i - 1]) / Math.sqrt(variance) : null,
    high63: closes[i] >= high,
    low63: closes[i] <= low,
  };
}

/** How much older than the 5th or 20th session back the anchor close may be (signals1's sessionMoves uses the same). */
export const ANCHOR_SLACK = 2;
/** The fewest one-session moves among the 20 before today that the usual move (z) is read from. */
export const Z_MIN_MOVES = 15;

/**
 * pipeline7 (audit1 screen-ret1: 115 day returns spanned a session missing from Yahoo's answer): what a market looks
 * like at bar `i`, counted in NYSE SESSIONS by date, never by array index. `days` ascending, as `closes`.
 * - ret1 needs the close of exactly the session before; when it is missing there is no reading (`why` names it),
 *   never a two-session move read as a day.
 * - ret5 and ret20 take the last stored close on or before the 5th and 20th session back, at most ANCHOR_SLACK
 *   sessions older (signals1's sessionMoves rule, so the Screener and the scan count alike).
 * - z reads the one-session moves among the 20 sessions before today whose two ends are both stored (at least
 *   Z_MIN_MOVES of them), high63/low63 the closes stored inside the 63 sessions ending today.
 * With no session missing every figure equals metricsAt's (tested), so a complete series reads exactly as before.
 */
export function sessionMetrics(closes: readonly number[], days: readonly string[], i: number): { m: DayMetrics | null; why: string | null } {
  const day = days[i];
  if (!(closes[i] > 0) || !day) return { m: null, why: "no close" };
  if (!isSession(day)) return { m: null, why: `${day} is not an NYSE session` };
  const back: string[] = [day];
  for (let k = 1; k <= 63 + ANCHOR_SLACK; k++) back.push(previousSession(back[k - 1]));
  if (!(days[0] <= back[63])) return { m: null, why: "fewer than 63 sessions stored before it" };
  const at = new Map<string, number>();
  for (let k = i; k >= 0 && days[k] >= back[63 + ANCHOR_SLACK]; k--) if (closes[k] > 0) at.set(days[k], closes[k]);
  const prev = at.get(back[1]);
  if (prev == null) return { m: null, why: `the session before (${back[1]}) is missing from the answer` };
  const anchor = (n: number): number | null => {
    for (let k = n; k <= n + ANCHOR_SLACK; k++) {
      const c = at.get(back[k]);
      if (c != null) return c;
    }
    return null;
  };
  const c5 = anchor(5);
  const c20 = anchor(20);
  if (c5 == null) return { m: null, why: `no close stored from ${back[5 + ANCHOR_SLACK]} to ${back[5]} (5 sessions back)` };
  if (c20 == null) return { m: null, why: `no close stored from ${back[20 + ANCHOR_SLACK]} to ${back[20]} (20 sessions back)` };
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  // Oldest first, the order metricsAt sums in, so a complete series gives the same float to the last bit.
  for (let k = 20; k >= 1; k--) {
    const a = at.get(back[k]);
    const b = at.get(back[k + 1]);
    if (a == null || b == null) continue;
    const r = Math.log(a / b);
    n++;
    sum += r;
    sumSq += r * r;
  }
  const variance = n >= Z_MIN_MOVES ? sumSq / n - (sum / n) ** 2 : 0;
  let high = -Infinity;
  let low = Infinity;
  for (let k = 0; k <= 62; k++) {
    const c = at.get(back[k]);
    if (c == null) continue;
    high = Math.max(high, c);
    low = Math.min(low, c);
  }
  const close = closes[i];
  return {
    m: {
      close,
      ret1: close / prev - 1,
      ret5: close / c5 - 1,
      ret20: close / c20 - 1,
      z: variance > 0 ? Math.log(close / prev) / Math.sqrt(variance) : null,
      high63: close >= high,
      low63: close <= low,
    },
    why: null,
  };
}

export type ScreenId = "surge" | "plunge" | "high" | "low";

export type Screen = { id: ScreenId; label: string; blurb: string; flag: (m: DayMetrics) => boolean };

export const SCREENS: Screen[] = [
  { id: "surge", label: "Unusually large up day", blurb: "Rose more than 2.5 times its usual daily move.", flag: (m) => m.z != null && m.z >= 2.5 },
  { id: "plunge", label: "Unusually large down day", blurb: "Fell more than 2.5 times its usual daily move.", flag: (m) => m.z != null && m.z <= -2.5 },
  { id: "high", label: "New 3-month high", blurb: "Closed at its highest in 63 sessions.", flag: (m) => m.high63 },
  { id: "low", label: "New 3-month low", blurb: "Closed at its lowest in 63 sessions.", flag: (m) => m.low63 },
];

/** Sessions ahead that every screen is judged on. */
export const SCREEN_HORIZON = 5;
