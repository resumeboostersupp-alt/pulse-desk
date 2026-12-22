// bets13: the grader of 2026-12-08-coverage-spike-forward (do companies with a news coverage spike move more, either way,
// over the next 1 and 5 sessions than the other companies judged that day?), with the readings fixed before any record
// was graded by 2026-12-22-bets13-coverage-spike-grader-readings. Pure: the server part (coverage-grade.server.ts) reads
// the records, SPY's sessions and the closes. Nothing here changes COVERAGE_RULE or a written record.
/** The standard normal distribution function (Abramowitz-Stegun 7.1.26 erf, error under 1.5e-7). */
export function normalCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

export const COVERAGE_ID = "2026-12-08-coverage-spike-forward";
export const COVERAGE_READINGS_ID = "2026-12-22-bets13-coverage-spike-grader-readings";
export const ACCEL_ID = "2026-12-07-attention-accel-forward";

export const COVERAGE_GRADE = Object.freeze({
  horizons: [1, 5] as const,
  minFlagged: 3,
  minJudged: 30,
  passT: 2,
  q: 0.1,
  judgeDays: 120,
  judgeOn: "2027-12-31",
  placeboDraws: 200,
  placeboSeed: 20261208,
  placeboVoidAbove: 20,
  lateDays: 2,
});

export type CoverageRec = { day: string; madeAt: number; spikes: string[]; judged: string[] };
export type CoverageOutcome = { entry: string; exit1: string; exit5: string; r1: Record<string, number>; r5: Record<string, number>; missing1: number; missing5: number };

const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" });

/** The instant a session closes: 16:00 New York on that day. */
export function sessionClose(day: string): number {
  const est = Date.parse(`${day}T21:00:00Z`);
  return Number(NY.format(new Date(est))) === 17 ? est - 3600_000 : est;
}

/** The entry session (the first whose 16:00 New York close is after the write) and the sessions 1 and 5 later; null when not stored yet. */
export function sessionsFor(madeAt: number, sessions: readonly string[]): { entry: string; exit1: string | null; exit5: string | null } | null {
  const i = sessions.findIndex((d) => sessionClose(d) > madeAt);
  if (i < 0) return null;
  return { entry: sessions[i], exit1: sessions[i + 1] ?? null, exit5: sessions[i + 5] ?? null };
}

/** One record's outcome: the signed r1 and r5 of every judged company with both closes (the cells read |r|); the rest counted as missing. */
export function gradeRecord(rec: CoverageRec, s: { entry: string; exit1: string; exit5: string }, closes: ReadonlyMap<string, ReadonlyMap<string, number>>): CoverageOutcome {
  const r1: Record<string, number> = {};
  const r5: Record<string, number> = {};
  let missing1 = 0;
  let missing5 = 0;
  const r = (c: ReadonlyMap<string, number> | undefined, a: string, b: string) => {
    const x = c?.get(a);
    const y = c?.get(b);
    return x != null && y != null && x > 0 && y > 0 ? Math.round((y / x - 1) * 1e6) / 1e6 : null;
  };
  for (const sym of rec.judged) {
    const c = closes.get(sym);
    const a = r(c, s.entry, s.exit1);
    const b = r(c, s.entry, s.exit5);
    if (a == null) missing1 += 1;
    else r1[sym] = a;
    if (b == null) missing5 += 1;
    else r5[sym] = b;
  }
  return { entry: s.entry, exit1: s.exit1, exit5: s.exit5, r1, r5, missing1, missing5 };
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** A record's value for a horizon: mean |r| of the flagged minus mean |r| of all judged (flagged included), or null when the day does not count. */
export function dayValue(judged: readonly string[], flagged: ReadonlySet<string>, r: Readonly<Record<string, number>>, signed = false): number | null {
  const all = judged.filter((s) => typeof r[s] === "number");
  const hit = all.filter((s) => flagged.has(s));
  if (hit.length < COVERAGE_GRADE.minFlagged || all.length < COVERAGE_GRADE.minJudged) return null;
  const v = (s: string) => (signed ? r[s] : Math.abs(r[s]));
  return (mean(hit.map(v)) as number) - (mean(all.map(v)) as number);
}

/** Newey-West (Bartlett, `lags` lags) mean and t over the counted days, in order. */
export function nwT(xs: readonly number[], lags: number): { mean: number | null; t: number | null } {
  const n = xs.length;
  if (n < 2) return { mean: n ? xs[0] : null, t: null };
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - m);
  const g = (k: number) => {
    let s = 0;
    for (let i = k; i < n; i++) s += d[i] * d[i - k];
    return s / n;
  };
  let v = g(0);
  for (let k = 1; k <= Math.min(lags, n - 1); k++) v += 2 * (1 - k / (lags + 1)) * g(k);
  return { mean: m, t: v > 0 ? m / Math.sqrt(v / n) : null };
}

/** The cell's own conditions (BH aside): mean above 0 with t >= 2 and both halves (first floor(n/2) days, then the rest) above 0. */
export function cellPasses(xs: readonly number[], lags: number): boolean {
  const { mean: m, t } = nwT(xs, lags);
  const h = Math.floor(xs.length / 2);
  const a = mean(xs.slice(0, h));
  const b = mean(xs.slice(h));
  return m != null && m > 0 && t != null && t >= COVERAGE_GRADE.passT && (a ?? 0) > 0 && (b ?? 0) > 0;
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

/** Benjamini-Hochberg adjusted p values. */
export function bhAdjust(ps: readonly number[]): number[] {
  const n = ps.length;
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(n).fill(1);
  let run = 1;
  for (let k = n - 1; k >= 0; k--) {
    run = Math.min(run, (order[k][0] * n) / (k + 1));
    out[order[k][1]] = Math.min(1, run);
  }
  return out;
}

export type CellVerdict = "collecting" | "PASS" | "NO EDGE" | "TOO FEW TO TELL" | "VOID";
export type CoverageCell = { h: 1 | 5; counted: number; mean: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; p: number | null; bhP: number | null; ownPass: boolean; placeboPasses: number | null; signedFlagged: number | null; verdict: CellVerdict };
export type CoverageTally = {
  registerId: string;
  readingsId: string;
  status: "collecting" | "judged";
  written: number;
  graded: number;
  missedDays: number;
  flaggedPerDay: number | null;
  missingCloses: number;
  cells: CoverageCell[];
  accelP: number | null;
  note: string;
};

type Graded = { rec: CoverageRec; out: CoverageOutcome };

function series(days: readonly Graded[], h: 1 | 5, flagsOf: (g: Graded) => ReadonlySet<string>): number[] {
  const xs: number[] = [];
  for (const g of days) {
    const v = dayValue(g.rec.judged, flagsOf(g), h === 1 ? g.out.r1 : g.out.r5);
    if (v != null) xs.push(v);
  }
  return xs;
}

/** How many of the placebo's draws pass each cell (flags shuffled among each record's judged companies with closes). */
export function placeboPasses(days: readonly Graded[], draws: number = COVERAGE_GRADE.placeboDraws, seed: number = COVERAGE_GRADE.placeboSeed): [number, number] {
  const rng = mulberry32(seed);
  const passes: [number, number] = [0, 0];
  for (let d = 0; d < draws; d++) {
    COVERAGE_GRADE.horizons.forEach((h, k) => {
      const xs: number[] = [];
      for (const g of days) {
        const r = h === 1 ? g.out.r1 : g.out.r5;
        const pool = g.rec.judged.filter((s) => typeof r[s] === "number");
        const nFlag = pool.filter((s) => g.rec.spikes.includes(s)).length;
        const a = [...pool];
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        const v = dayValue(pool, new Set(a.slice(0, nFlag)), r);
        if (v != null) xs.push(v);
      }
      if (cellPasses(xs, h)) passes[k] += 1;
    });
  }
  return passes;
}

/** The tally over every graded record; judged once (the caller keeps the first judged tally). `accelT`: the attention test's primary t. */
export function coverageTally(written: readonly CoverageRec[], days: readonly Graded[], now: number, accelT: number | null): CoverageTally {
  const sorted = [...days].sort((a, b) => (a.rec.day < b.rec.day ? -1 : 1));
  const cells: CoverageCell[] = COVERAGE_GRADE.horizons.map((h) => {
    const xs = series(sorted, h, (g) => new Set(g.rec.spikes));
    const { mean: m, t } = nwT(xs, h);
    const half = Math.floor(xs.length / 2);
    const signed = sorted.map((g) => dayValue(g.rec.judged, new Set(g.rec.spikes), h === 1 ? g.out.r1 : g.out.r5, true)).filter((x): x is number => x != null);
    return { h, counted: xs.length, mean: m, t, firstHalf: mean(xs.slice(0, half)), secondHalf: mean(xs.slice(half)), p: t == null ? null : 1 - normalCdf(t), bhP: null, ownPass: cellPasses(xs, h), placeboPasses: null, signedFlagged: mean(signed), verdict: "collecting" as CellVerdict };
  });
  const judgeDay = Date.parse(`${COVERAGE_GRADE.judgeOn}T00:00:00Z`);
  const due = cells.some((c) => c.counted >= COVERAGE_GRADE.judgeDays) || now >= judgeDay;
  const accelP = accelT == null ? null : 1 - normalCdf(accelT);
  if (due) {
    const [p1, p5] = placeboPasses(sorted);
    const adj = bhAdjust([cells[0].p ?? 1, cells[1].p ?? 1, accelP ?? 1]);
    cells.forEach((c, i) => {
      c.placeboPasses = i === 0 ? p1 : p5;
      c.bhP = adj[i];
      if (c.counted < COVERAGE_GRADE.judgeDays && now >= judgeDay) c.verdict = "TOO FEW TO TELL";
      else if (c.placeboPasses > COVERAGE_GRADE.placeboVoidAbove) c.verdict = "VOID";
      else c.verdict = c.ownPass && adj[i] <= COVERAGE_GRADE.q ? "PASS" : "NO EDGE";
    });
  }
  const graded = days.length;
  const flagged = days.map((g) => g.rec.spikes.length);
  const status = due ? "judged" : "collecting";
  const words = cells.map((c) => `${c.h}-session cell ${c.counted} counted day${c.counted === 1 ? "" : "s"}${c.mean != null ? `, gap ${(c.mean * 100).toFixed(2)} points` : ""}${c.verdict !== "collecting" ? `: ${c.verdict}` : ""}`).join("; ");
  return {
    registerId: COVERAGE_ID,
    readingsId: COVERAGE_READINGS_ID,
    status,
    written: written.length,
    graded,
    missedDays: missedDays(written.map((w) => w.day)),
    flaggedPerDay: mean(flagged),
    missingCloses: days.reduce((a, g) => a + g.out.missing5, 0),
    cells,
    accelP,
    note: `coverage spikes: ${written.length} written, ${graded} graded; ${words}. ${status === "judged" ? "Judged once." : `Judged at ${COVERAGE_GRADE.judgeDays} counted days or on ${COVERAGE_GRADE.judgeOn}.`}`,
  };
}

/** Days with no record between the first and the last written day (records are never back-filled). */
export function missedDays(days: readonly string[]): number {
  if (days.length < 2) return 0;
  const s = [...days].sort();
  const span = Math.round((Date.parse(`${s[s.length - 1]}T00:00:00Z`) - Date.parse(`${s[0]}T00:00:00Z`)) / 86400_000) + 1;
  return span - new Set(s).size;
}
