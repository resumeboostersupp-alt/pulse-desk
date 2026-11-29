// Screens: plain, measurable conditions that flag a market today.
//
// A screen is a question, not an answer: "this happened; what tends to come
// next?" Each one is scored on history (scripts/backtest-screens.mjs) and then
// graded forward from the nightly scan, so the Screener tab can say whether a
// flag has meant anything. Scanning thousands of markets always turns up
// something that looks special, which is why a screen is shown with its record.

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
