// Trend rules, read on month-end closes. Shared by the scoring script and the
// chart page so "trend up" means the same thing in both.
//
// Every rule was written down before it was scored. A rule is read at a
// month's last close and judged on the following month only.

export type MonthClose = { m: string; c: number };

/** The last close of each calendar month, oldest first. `d` is an ISO date. */
export function monthEnds(points: Array<{ d: string; c: number }>): MonthClose[] {
  const out: MonthClose[] = [];
  for (const point of points) {
    const m = point.d.slice(0, 7);
    if (out.length && out[out.length - 1].m === m) out[out.length - 1].c = point.c;
    else out.push({ m, c: point.c });
  }
  return out;
}

export type TrendRule = {
  id: string;
  label: string;
  /** true when the trend is up at month `i`, null when there is too little history. */
  up: (closes: number[], i: number) => boolean | null;
};

const over = (months: number) => (c: number[], i: number) => (i < months ? null : c[i] > c[i - months]);

export const TREND_RULES: TrendRule[] = [
  { id: "mom12", label: "Higher than 12 months ago", up: over(12) },
  { id: "mom6", label: "Higher than 6 months ago", up: over(6) },
  { id: "mom3", label: "Higher than 3 months ago", up: over(3) },
  { id: "mom1", label: "Higher than 1 month ago", up: over(1) },
  {
    id: "avg10",
    label: "Above its 10-month average",
    up: (c, i) => {
      if (i < 9) return null;
      let sum = 0;
      for (let k = i - 9; k <= i; k++) sum += c[k];
      return c[i] > sum / 10;
    },
  },
];

export type Stretch = {
  months: number;
  /** Average next-month return after an up reading and after a down reading, as fractions. */
  afterUp: number;
  afterDown: number;
  /** The gap between them and how many standard errors it is from zero. */
  gap: number;
  t: number;
};

export type Curve = {
  /** Average yearly return, yearly swing, return per unit of swing, and the worst peak-to-trough fall. */
  yearly: number;
  swing: number;
  ratio: number;
  worstFall: number;
};

export type TrendRow = {
  kind: string;
  rule: string;
  names: number;
  from: string;
  to: string;
  first: Stretch;
  second: Stretch;
  /** Holding every market all the time, against holding each only while its trend is up (cash earns nothing). */
  always: Curve;
  trend: Curve;
  verdict: "holds in both halves" | "no edge" | "too few";
};

/** A rule counts only when up-months beat down-months by two standard errors in both halves of history. */
export function trendVerdict(first: Stretch, second: Stretch): TrendRow["verdict"] {
  if (first.months < 24 || second.months < 24) return "too few";
  return first.t >= 2 && second.t >= 2 ? "holds in both halves" : "no edge";
}

/** Summary of a run of monthly returns. */
export function curveOf(returns: number[]): Curve {
  if (!returns.length) return { yearly: 0, swing: 0, ratio: 0, worstFall: 0 };
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  const swing = Math.sqrt(variance * 12);
  let level = 1;
  let peak = 1;
  let worst = 0;
  for (const r of returns) {
    level *= 1 + r;
    peak = Math.max(peak, level);
    worst = Math.min(worst, level / peak - 1);
  }
  return { yearly: mean * 12, swing, ratio: swing > 0 ? (mean * 12) / swing : 0, worstFall: worst };
}
