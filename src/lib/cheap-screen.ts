// The "Under $10" rule, fixed by register entry 2026-12-02-cheap-stock-jump.
//
// One implementation shared by the history script (scripts/backtest-cheap-stocks.mjs),
// the nightly forward record (cheap-forward.server.ts) and the page. Nothing here
// reads a network or a database: it takes daily closes and volumes and returns
// flags, outcomes and scores.
//
// The cheap group on a day: close from $1.00 to under $10.00, and average daily
// dollar volume over the prior 20 sessions of at least $1 million.
// Arm A, breakout on volume: the close is the highest of the last 63 sessions and
//   the day's dollar volume is at least 3 times its prior 20-session average.
// Arm B, momentum: the 20-session return is in the top tenth of the cheap group that day.
// JUMP: any close in the next 20 sessions at least 30% above the flag-day close.
// DROP (reported with equal weight): any close in the next 20 sessions at least 30% below.
// A stock flagged on consecutive days counts once per 20 sessions (the first flag).

export const CHEAP_RULE = {
  registerId: "2026-12-02-cheap-stock-jump",
  minPrice: 1,
  maxPrice: 10,
  minDollarVolume: 1e6,
  volumeWindow: 20,
  highWindow: 63,
  volumeMultiple: 3,
  returnWindow: 20,
  topShare: 0.1,
  horizon: 20,
  jump: 0.3,
  drop: 0.3,
  /** Two arms are tried, so the bar is above 2. */
  seBar: 2.3,
  /** The arm's average 20-session return may trail the base's by at most this many standard errors. */
  returnSeSlack: 1,
  placeboDraws: 200,
  placeboBeat: 0.95,
  /** More random draws than this clearing the pass rule means the harness is broken: VOID. */
  placeboBroken: 0.1,
  /** Month-block bootstrap resamples. Fixed before any result was read. */
  bootDraws: 1000,
  /** The forward record writes at most this many stocks an arm per session. */
  perArm: 20,
  /** Forward decision: 300 flagged stock-days over at least 60 sessions, or this date; VOID under 100. */
  forwardTarget: 300,
  forwardMinSessions: 60,
  forwardVoidUnder: 100,
  forwardDeadline: "2027-06-30",
} as const;

export type ArmId = "A" | "B";

export const ARMS: Array<{ id: ArmId; label: string; blurb: string }> = [
  { id: "A", label: "Breakout on heavy volume", blurb: "Closed at its highest in 63 sessions on at least 3 times its usual dollar volume." },
  { id: "B", label: "Strongest 20-session run", blurb: "Its 20-session return is in the top tenth of all cheap stocks that day." },
];

/** Daily bars for one stock, oldest first. Volumes are shares. */
export type Bars = { days: string[]; closes: number[]; volumes: number[] };

export type DayStats = {
  day: string;
  close: number;
  /** Close over the close 20 sessions earlier, minus one. */
  ret20: number;
  /** The day's dollar volume over the average of the prior 20 sessions. */
  volumeMultiple: number;
  avgDollarVolume: number;
  high63: boolean;
  inGroup: boolean;
};

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** What a stock looks like at session `i`, or null when there is not enough clean history. */
export function dayStats(bars: Bars, i: number): DayStats | null {
  const { closes, volumes, days } = bars;
  const W = CHEAP_RULE.volumeWindow;
  if (i < W || i < CHEAP_RULE.returnWindow || i >= closes.length) return null;
  if (!ok(closes[i]) || !ok(closes[i - CHEAP_RULE.returnWindow]) || !(volumes[i] >= 0)) return null;
  let dv = 0;
  for (let k = i - W; k < i; k++) {
    if (!ok(closes[k]) || !(volumes[k] >= 0)) return null;
    dv += closes[k] * volumes[k];
  }
  const avgDollarVolume = dv / W;
  const close = closes[i];
  // The highest of the last 63 sessions, today included. With fewer than 63 sessions it cannot be.
  let high63 = i >= CHEAP_RULE.highWindow - 1;
  if (high63) {
    for (let k = i - CHEAP_RULE.highWindow + 1; k < i; k++) {
      if (ok(closes[k]) && closes[k] > close) {
        high63 = false;
        break;
      }
    }
  }
  return {
    day: days[i],
    close,
    ret20: close / closes[i - CHEAP_RULE.returnWindow] - 1,
    volumeMultiple: avgDollarVolume > 0 ? (close * volumes[i]) / avgDollarVolume : 0,
    avgDollarVolume,
    high63,
    inGroup: close >= CHEAP_RULE.minPrice && close < CHEAP_RULE.maxPrice && avgDollarVolume >= CHEAP_RULE.minDollarVolume,
  };
}

/** Arm A for a member of the cheap group. */
export const armA = (s: DayStats): boolean => s.inGroup && s.high63 && s.volumeMultiple >= CHEAP_RULE.volumeMultiple;

/**
 * Arm B: the top tenth of the day's cheap group by 20-session return.
 * floor(n / 10) names, so a group under ten flags nobody. Ties broken by symbol.
 */
export function armBTop(members: Array<{ symbol: string; ret20: number }>): Set<string> {
  const k = Math.floor(members.length * CHEAP_RULE.topShare);
  const sorted = [...members].sort((a, b) => b.ret20 - a.ret20 || (a.symbol < b.symbol ? -1 : 1));
  return new Set(sorted.slice(0, k).map((m) => m.symbol));
}

/** Keep the first flag, then skip any flag within the next 19 sessions. Input: session indices in order. */
export function firstFlags(indices: number[], gap: number = CHEAP_RULE.horizon): number[] {
  const kept: number[] = [];
  let next = -Infinity;
  for (const i of indices) {
    if (i >= next) {
      kept.push(i);
      next = i + gap;
    }
  }
  return kept;
}

export type Outcome = { jump: boolean; drop: boolean; ret: number };

/** What followed session `i` over the next 20 sessions, or null until all 20 exist. */
export function outcomeAt(closes: number[], i: number): Outcome | null {
  const H = CHEAP_RULE.horizon;
  if (i + H >= closes.length || !ok(closes[i])) return null;
  const c = closes[i];
  let jump = false;
  let drop = false;
  for (let k = i + 1; k <= i + H; k++) {
    if (!ok(closes[k])) return null;
    if (closes[k] >= c * (1 + CHEAP_RULE.jump)) jump = true;
    if (closes[k] <= c * (1 - CHEAP_RULE.drop)) drop = true;
  }
  return { jump, drop, ret: closes[i + H] / c - 1 };
}

/** Outcome from a close and the closes that followed it (forward grading). Null until 20 exist. */
export function outcomeFrom(close: number, after: number[]): Outcome | null {
  if (!ok(close) || after.length < CHEAP_RULE.horizon) return null;
  return outcomeAt([close, ...after.slice(0, CHEAP_RULE.horizon)], 0);
}

/** Today's list for an arm: A ranked by volume multiple, B by 20-session return, at most 20. */
export function rankArm<T extends { volumeMultiple: number; ret20: number; symbol: string }>(arm: ArmId, rows: T[], limit: number = CHEAP_RULE.perArm): T[] {
  const key = (r: T) => (arm === "A" ? r.volumeMultiple : r.ret20);
  return [...rows].sort((a, b) => key(b) - key(a) || (a.symbol < b.symbol ? -1 : 1)).slice(0, limit);
}

// ------------------------------------------------------------------ scoring

/** One stock-day with a known outcome. */
export type Obs = { symbol: string; day: string; jump: boolean; drop: boolean; ret: number };

export type Cell = { n: number; jumps: number; drops: number; sum: number };

const blank = (): Cell => ({ n: 0, jumps: 0, drops: 0, sum: 0 });

/** Observations summed by calendar month (YYYY-MM). */
export function monthCells(obs: Obs[]): Map<string, Cell> {
  const out = new Map<string, Cell>();
  for (const o of obs) {
    const m = o.day.slice(0, 7);
    const c = out.get(m) ?? blank();
    c.n += 1;
    if (o.jump) c.jumps += 1;
    if (o.drop) c.drops += 1;
    c.sum += o.ret;
    out.set(m, c);
  }
  return out;
}

/** A small seeded generator, so a re-run gives the same standard errors. */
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

const sd = (xs: number[]): number | null => {
  if (xs.length < 2) return null;
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1));
};

export type Comparison = {
  n: number;
  jumps: number;
  baseN: number;
  baseJumps: number;
  rate: number | null;
  baseRate: number | null;
  /** Arm jump rate minus base jump rate. */
  excess: number | null;
  /** Month-block bootstrap standard error of the excess. */
  se: number | null;
  /** excess / se. */
  z: number | null;
  avg: number | null;
  baseAvg: number | null;
  /** Month-block bootstrap standard error of (avg - baseAvg). */
  retSe: number | null;
  months: number;
};

/**
 * Arm against base over a set of months, with standard errors from resampling
 * whole calendar months (arm and base resampled together, month by month).
 */
export function compareCells(arm: Map<string, Cell>, base: Map<string, Cell>, rng: () => number, draws: number = CHEAP_RULE.bootDraws): Comparison {
  const months = [...new Set([...arm.keys(), ...base.keys()])].sort();
  const sum = (cells: Map<string, Cell>, list: string[]) => {
    const t = blank();
    for (const m of list) {
      const c = cells.get(m);
      if (!c) continue;
      t.n += c.n;
      t.jumps += c.jumps;
      t.drops += c.drops;
      t.sum += c.sum;
    }
    return t;
  };
  const a = sum(arm, months);
  const b = sum(base, months);
  const rate = a.n ? a.jumps / a.n : null;
  const baseRate = b.n ? b.jumps / b.n : null;
  const avg = a.n ? a.sum / a.n : null;
  const baseAvg = b.n ? b.sum / b.n : null;
  const excess = rate != null && baseRate != null ? rate - baseRate : null;
  const ex: number[] = [];
  const rd: number[] = [];
  if (months.length >= 2 && a.n && b.n) {
    const pick: string[] = new Array(months.length);
    for (let d = 0; d < draws; d++) {
      for (let k = 0; k < months.length; k++) pick[k] = months[Math.floor(rng() * months.length)];
      const ra = sum(arm, pick);
      const rb = sum(base, pick);
      if (!ra.n || !rb.n) continue;
      ex.push(ra.jumps / ra.n - rb.jumps / rb.n);
      rd.push(ra.sum / ra.n - rb.sum / rb.n);
    }
  }
  const se = sd(ex);
  const retSe = sd(rd);
  return {
    n: a.n,
    jumps: a.jumps,
    baseN: b.n,
    baseJumps: b.jumps,
    rate,
    baseRate,
    excess,
    se,
    z: excess != null && se != null && se > 0 ? excess / se : null,
    avg,
    baseAvg,
    retSe,
    months: months.length,
  };
}

/** The first day of the later half: the middle of the distinct days, so each half has as many sessions. */
export function halfCut(days: Iterable<string>): string | null {
  const sorted = [...new Set(days)].sort();
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
}

export type Scored = { first: Comparison; second: Comparison; whole: Comparison; passes: boolean };

/**
 * The pass rule: in BOTH halves the jump rate beats the base by at least 2.3
 * standard errors, AND over the whole record the average 20-session return is
 * not below the base's by more than one standard error.
 */
export function passRule(first: Comparison, second: Comparison, whole: Comparison): boolean {
  const half = (c: Comparison) => c.z != null && c.z >= CHEAP_RULE.seBar;
  const returnOk = whole.avg != null && whole.baseAvg != null && whole.retSe != null && whole.avg - whole.baseAvg >= -CHEAP_RULE.returnSeSlack * whole.retSe;
  return half(first) && half(second) && returnOk;
}

export function scoreArm(arm: Obs[], base: Obs[], cut: string, rng: () => number, draws: number = CHEAP_RULE.bootDraws): Scored {
  const early = (o: Obs) => o.day < cut;
  const first = compareCells(monthCells(arm.filter(early)), monthCells(base.filter(early)), rng, draws);
  const second = compareCells(monthCells(arm.filter((o) => !early(o))), monthCells(base.filter((o) => !early(o))), rng, draws);
  const whole = compareCells(monthCells(arm), monthCells(base), rng, draws);
  return { first, second, whole, passes: passRule(first, second, whole) };
}

export type Summary = { n: number; stocks: number; jumpRate: number | null; dropRate: number | null; avg: number | null; median: number | null };

/** The must-also-report figures for a set of stock-days. */
export function summarize(obs: Obs[]): Summary {
  const n = obs.length;
  if (!n) return { n: 0, stocks: 0, jumpRate: null, dropRate: null, avg: null, median: null };
  const rets = obs.map((o) => o.ret).sort((x, y) => x - y);
  const mid = Math.floor(n / 2);
  return {
    n,
    stocks: new Set(obs.map((o) => o.symbol)).size,
    jumpRate: obs.filter((o) => o.jump).length / n,
    dropRate: obs.filter((o) => o.drop).length / n,
    avg: rets.reduce((s, x) => s + x, 0) / n,
    median: n % 2 ? rets[mid] : (rets[mid - 1] + rets[mid]) / 2,
  };
}

/** One placebo draw: on each day, as many stocks as the arm flagged, drawn at random from that day's group. */
export function placeboDraw(pools: Map<string, Obs[]>, counts: Map<string, number>, rng: () => number): Obs[] {
  const out: Obs[] = [];
  for (const [day, k] of counts) {
    const pool = pools.get(day) ?? [];
    const take = Math.min(k, pool.length);
    // Partial Fisher-Yates on a copy of the indices: no stock twice on one day.
    const idx = pool.map((_, j) => j);
    for (let j = 0; j < take; j++) {
      const r = j + Math.floor(rng() * (idx.length - j));
      [idx[j], idx[r]] = [idx[r], idx[j]];
      out.push(pool[idx[j]]);
    }
  }
  return out;
}

export type Placebo = {
  draws: number;
  /** The share of random draws whose excess jump rate the arm's beat. */
  beaten: number | null;
  /** The 95th percentile of the random draws' excess jump rate. */
  p95: number | null;
  /** The share of random draws that cleared the pass rule themselves. */
  cleared: number;
  broken: boolean;
};

export function runPlacebo(
  armExcess: number | null,
  base: Obs[],
  pools: Map<string, Obs[]>,
  counts: Map<string, number>,
  cut: string,
  rng: () => number,
  draws: number = CHEAP_RULE.placeboDraws,
  bootDraws: number = CHEAP_RULE.bootDraws,
): Placebo {
  const excesses: number[] = [];
  let cleared = 0;
  for (let d = 0; d < draws; d++) {
    const sample = placeboDraw(pools, counts, rng);
    const s = scoreArm(sample, base, cut, rng, bootDraws);
    if (s.whole.excess != null) excesses.push(s.whole.excess);
    if (s.passes) cleared += 1;
  }
  excesses.sort((a, b) => a - b);
  const p95 = excesses.length ? excesses[Math.min(excesses.length - 1, Math.ceil(CHEAP_RULE.placeboBeat * excesses.length) - 1)] : null;
  const beaten = armExcess != null && excesses.length ? excesses.filter((x) => armExcess > x).length / excesses.length : null;
  const clearedShare = draws ? cleared / draws : 0;
  return { draws, beaten, p95, cleared: clearedShare, broken: clearedShare > CHEAP_RULE.placeboBroken };
}

export type Verdict = "PASS ON HISTORY" | "NO EDGE" | "VOID";

export function historyVerdict(scored: Scored, placebo: Placebo): Verdict {
  if (placebo.broken || !scored.whole.n) return "VOID";
  // The register: the arm's excess "must exceed 95% of the draws", so beating 95% of them is enough.
  return scored.passes && placebo.beaten != null && placebo.beaten >= CHEAP_RULE.placeboBeat ? "PASS ON HISTORY" : "NO EDGE";
}

// ------------------------------------------------------- flags across many stocks

export type FlagRow = DayStats & { symbol: string; armA: boolean; armB: boolean };

/**
 * Every stock's stats on every day, the cheap group per day, and both arms'
 * flags after the first-flag-per-20-sessions rule. The script and the nightly
 * record both go through here.
 */
export function flagHistory(series: Map<string, Bars>): {
  /** Per day, every group member's stats and index into its own bars. */
  groupByDay: Map<string, Array<{ symbol: string; i: number; stats: DayStats }>>;
  /** Per arm, the counted (first-in-20) flags as [symbol, session index]. */
  flags: Record<ArmId, Array<{ symbol: string; i: number; day: string }>>;
  /** Raw arm hits before the 20-session rule, per symbol. */
  raw: Record<ArmId, Map<string, number[]>>;
} {
  const groupByDay = new Map<string, Array<{ symbol: string; i: number; stats: DayStats }>>();
  const rawA = new Map<string, number[]>();
  for (const [symbol, bars] of series) {
    for (let i = 0; i < bars.closes.length; i++) {
      const s = dayStats(bars, i);
      if (!s || !s.inGroup) continue;
      const list = groupByDay.get(s.day) ?? [];
      list.push({ symbol, i, stats: s });
      groupByDay.set(s.day, list);
      if (armA(s)) {
        const hits = rawA.get(symbol) ?? [];
        hits.push(i);
        rawA.set(symbol, hits);
      }
    }
  }
  const rawB = new Map<string, number[]>();
  for (const day of [...groupByDay.keys()].sort()) {
    const members = groupByDay.get(day)!;
    const top = armBTop(members.map((m) => ({ symbol: m.symbol, ret20: m.stats.ret20 })));
    for (const m of members) {
      if (!top.has(m.symbol)) continue;
      const hits = rawB.get(m.symbol) ?? [];
      hits.push(m.i);
      rawB.set(m.symbol, hits);
    }
  }
  const counted = (raw: Map<string, number[]>) => {
    const out: Array<{ symbol: string; i: number; day: string }> = [];
    for (const [symbol, hits] of raw) {
      const days = series.get(symbol)!.days;
      for (const i of firstFlags([...hits].sort((x, y) => x - y))) out.push({ symbol, i, day: days[i] });
    }
    return out;
  };
  return { groupByDay, flags: { A: counted(rawA), B: counted(rawB) }, raw: { A: rawA, B: rawB } };
}

/**
 * The history test's price band runs on split-adjusted closes (dataaudit10 B1): a stock that traded at $0.40 and later
 * did a 1-for-20 reverse split shows $8 then, so it sits in the $1-$10 group although it traded under $1. The saved
 * responses carry no split dates, so the test cannot undo it; said beside its figures until a re-run on printed prices.
 */
export const ADJUSTED_BAND_CAVEAT = "Prices are adjusted for splits, so a reverse split makes an old price look higher than it traded: some stocks that traded under $1 (or above $10 before a forward split) are counted in the $1 to $10 group. The saved prices carry no split dates, so the registered test could not undo this; the figures on the page do (src/lib/tests2/under10-traded.ts).";
