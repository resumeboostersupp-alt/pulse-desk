// Stock-selection rules ("factors"): each ranks every stock in the universe
// once a month on one measurable thing, and the question is whether the top
// tenth then beats the average stock. These are the rules systematic funds
// have traded for decades. Each is scored here before it is allowed to name
// a single stock. Shared by the scoring script and the nightly job.

export type Factor = {
  id: string;
  label: string;
  blurb: string;
  /** A score from month-end closes up to and including index `i`. Higher is better. null when there is too little history. */
  score: (closes: number[], i: number) => number | null;
};

const ret = (c: number[], a: number, b: number) => (a >= 0 && c[a] > 0 ? c[b] / c[a] - 1 : null);

export const FACTORS: Factor[] = [
  {
    id: "momentum",
    label: "Twelve-month winners",
    blurb: "Biggest gain over the last twelve months, leaving out the most recent one.",
    score: (c, i) => (i < 12 ? null : ret(c, i - 12, i - 1)),
  },
  {
    id: "steadywinners",
    label: "Steady twelve-month winners",
    blurb: "Twelve-month gain divided by how bumpy the ride was, which favors smooth climbers over lottery tickets.",
    score: (c, i) => {
      if (i < 12) return null;
      const gain = ret(c, i - 12, i - 1);
      let sum = 0;
      let sumSq = 0;
      for (let k = i - 11; k <= i - 1; k++) {
        const r = Math.log(c[k] / c[k - 1]);
        if (!Number.isFinite(r)) return null;
        sum += r;
        sumSq += r * r;
      }
      const swing = Math.sqrt(Math.max(0, sumSq / 11 - (sum / 11) ** 2));
      return gain == null || swing <= 0 ? null : gain / swing;
    },
  },
  {
    id: "momentum6",
    label: "Six-month winners",
    blurb: "Biggest gain over the last six months, leaving out the most recent one.",
    score: (c, i) => (i < 6 ? null : ret(c, i - 6, i - 1)),
  },
  {
    id: "reversal",
    label: "Last month's losers",
    blurb: "Biggest fall over the last month, on the idea that sharp drops bounce.",
    score: (c, i) => {
      const r = i < 1 ? null : ret(c, i - 1, i);
      return r == null ? null : -r;
    },
  },
  {
    id: "lowvol",
    label: "Steadiest stocks",
    blurb: "Smallest month-to-month swings over the last year.",
    score: (c, i) => {
      if (i < 12) return null;
      let sum = 0;
      let sumSq = 0;
      for (let k = i - 11; k <= i; k++) {
        const r = Math.log(c[k] / c[k - 1]);
        if (!Number.isFinite(r)) return null;
        sum += r;
        sumSq += r * r;
      }
      return -Math.sqrt(Math.max(0, sumSq / 12 - (sum / 12) ** 2));
    },
  },
  {
    id: "nearhigh",
    label: "Closest to a one-year high",
    blurb: "Price as a share of its highest month-end close in the last year.",
    score: (c, i) => {
      if (i < 11) return null;
      let high = 0;
      for (let k = i - 11; k <= i; k++) high = Math.max(high, c[k]);
      return high > 0 ? c[i] / high : null;
    },
  },
];

/** The share of the universe a rule picks: its top tenth. */
export const TOP_SHARE = 0.1;

/** Symbols in the top tenth by `factor` at month `i`, best first. `series` maps symbol to aligned month-end closes (null where missing). */
export function topTenth(factor: Factor, series: Map<string, Array<number | null>>, i: number): Array<{ symbol: string; score: number }> {
  const scored: Array<{ symbol: string; score: number }> = [];
  for (const [symbol, closes] of series) {
    // A rule only reads a stock whose months up to `i` are all present.
    const from = Math.max(0, i - 12);
    let whole = true;
    for (let k = from; k <= i; k++) if (closes[k] == null) whole = false;
    if (!whole) continue;
    const score = factor.score(closes as number[], i);
    if (score != null && Number.isFinite(score)) scored.push({ symbol, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.floor(scored.length * TOP_SHARE)));
}

export type FactorHalf = { months: number; top: number; all: number; gap: number; t: number };
export type FactorResult = {
  id: string;
  months: number;
  first: FactorHalf;
  second: FactorHalf;
  /** Yearly return, swing and worst fall of the top tenth and of every stock held equally. */
  top: { yearly: number; swing: number; worstFall: number };
  all: { yearly: number; swing: number; worstFall: number };
  /** Share of months the top tenth beat the average stock. */
  winMonths: number;
  verdict: "holds in both halves" | "no edge" | "too few";
  /** The same edge over only the latest 60 and 36 months, where fewer failed companies are missing. */
  recent?: Array<FactorHalf & { span: number }>;
};

/** A rule counts only when its top tenth beat the average stock by two standard errors in both halves of history. */
export function factorVerdict(first: FactorHalf, second: FactorHalf): FactorResult["verdict"] {
  if (first.months < 24 || second.months < 24) return "too few";
  return first.t >= 2 && second.t >= 2 ? "holds in both halves" : "no edge";
}
