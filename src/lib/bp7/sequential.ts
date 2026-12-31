// bp7 (beat the price, round 7 of 40, 2026-12-26; owner lever 1 "faster proof"): the register's pre-registered
// SEQUENTIAL design. A new register entry may carry a `sequential` field, fixed at registration: its checkpoints (each
// an earliest read date, optionally a graded-row target), the planned rows at the final look, the one-sided level and
// an alpha-spending rule (Lan-DeMets O'Brien-Fleming-type or Pocock-type). At each checkpoint the judge reads the
// entry's statistic once; it PASSES at the first look whose z clears that look's boundary (and the entry's own other
// bars), and stops. The boundaries spend the level over the looks so the chance of ever passing a true null is the
// level, not the level times the number of looks.
//
// What this file guarantees (each has a test that fails when broken, src/lib/bp7/bp7.test.ts):
//   - a look before its checkpoint's date is refused (lookDue / judgeSequential throw), so nobody reads early;
//   - the design is hashed at registration (designHash); a judge run on a design whose hash differs is refused, so
//     the spending, the checkpoints, the planned rows and the level cannot move after registration;
//   - the design applies only to entries registered on or after SEQUENTIAL_FROM (existing entries keep their single
//     judge date and bars untouched);
//   - each judged look yields the stagewise-ordering p (sequentialP), which is uniform under the null and at most the
//     level exactly when the entry passed, so the whole-register Benjamini-Hochberg step takes it like any fixed p.
// Maths and the null simulation: research/bp7/sequential.md and scripts/bp7-sequential-sim.mjs.
// Pure; no imports; no clock (today is always passed in). Not advice.

/** The first registration day a sequential design may be attached to; an entry registered before it never takes one. */
export const SEQUENTIAL_FROM = "2026-12-27";

export type Spending = "obf" | "pocock";

export type Checkpoint = {
  /** The earliest UTC day (YYYY-MM-DD) this look may be read; the judge refuses before it. */
  date: string;
  /** Optional information target: the look waits (to a later judge run) until at least this many graded rows exist. */
  rows?: number;
};

export type SequentialDesign = {
  version: "seq-v1";
  /** One-sided overall level (the chance a true null ever passes), e.g. 0.025. */
  alpha: number;
  spending: Spending;
  /** Graded rows expected at the final look: the information fraction of a look is rows / plannedRows (capped at 1). */
  plannedRows: number;
  /** In date order, at least one; the last is the final look (it spends whatever level is left). */
  checkpoints: Checkpoint[];
  /** The fewest graded rows any look needs before it can pass (the entry's own minimum); under it the look is "too few". */
  minRows: number;
  /** How the look's z is made from the cell (stated, not computed here), e.g. "clustered t by due UTC day to z via Student t, G-1 df". */
  statistic: string;
};

/** `tooFewDays` (algo12): the entry's own words ask for a number of due days at the final look, and there are fewer. */
export type Look = { checkpoint: number; date: string; rows: number; z: number | null; otherBarsOk: boolean; tooFewDays?: true };

export type LookVerdict = "PASSES" | "CONTINUE" | "DID NOT PASS" | "TOO FEW TO TELL";

export type SequentialOutcome = {
  verdict: LookVerdict;
  /** The look the verdict was reached at (0-based), or the last look read. */
  at: number;
  /** z boundaries of the looks read so far. */
  bounds: number[];
  /** Stagewise-ordering p of the outcome (null while CONTINUE or when no z). */
  p: number | null;
  said: string;
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------- normal helpers

/** Standard normal CDF (erfc-based; absolute error under 1.2e-7). */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.5 * Math.abs(z) / Math.SQRT2);
  const x = Math.abs(z) / Math.SQRT2;
  const erfc = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return z >= 0 ? 1 - erfc / 2 : erfc / 2;
}

/** Inverse standard normal CDF (Acklam's rational approximation, refined by one Newton step). */
export function normInv(p: number): number {
  if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  let x: number;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - lo) {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = normCdf(x) - p;
  return x - e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
}

// ---------------------------------------------------------------- Student t (the register's clustered t has G-1 df)

function logGamma(x: number): number {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let s = 1.000000000190015;
  for (const k of g) s += k / ++y;
  return -t + Math.log((2.5066282746310005 * s) / x);
}

function betaCf(a: number, b: number, x: number): number {
  const tiny = 1e-30;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betaCf(a, b, x)) / a : 1 - (bt * betaCf(b, a, 1 - x)) / b;
}

/** Student t CDF with df degrees of freedom. */
export function studentCdf(t: number, df: number): number {
  if (!Number.isFinite(t)) return t > 0 ? 1 : 0;
  const x = df / (df + t * t);
  const tail = 0.5 * betaInc(x, df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

/** A clustered t on G clusters, put on the z scale through its Student tail (G - 1 df), so the boundaries apply. */
export function tToZ(t: number, clusters: number): number | null {
  if (!Number.isFinite(t) || !(clusters >= 3)) return null;
  const p = studentCdf(t, clusters - 1);
  if (p >= 1 - 1e-15) return 8;
  if (p <= 1e-15) return -8;
  return normInv(p);
}

// ---------------------------------------------------------------- spending and boundaries

/** Cumulative one-sided level spent by information fraction t (Lan-DeMets), alpha(0) = 0, alpha(1) = alpha. */
export function spent(t: number, alpha: number, kind: Spending): number {
  const u = Math.min(1, Math.max(0, t));
  if (u <= 0) return 0;
  if (kind === "pocock") return alpha * Math.log(1 + (Math.E - 1) * u);
  // O'Brien-Fleming type: 2 - 2 Phi(z_{1 - alpha/2} / sqrt(t)); exactly alpha at t = 1.
  return Math.min(alpha, 2 - 2 * normCdf(normInv(1 - alpha / 2) / Math.sqrt(u)));
}

const H = 0.02; // grid step on the score scale B(t) = Z(t) sqrt(t)
const SPAN = 9; // grid half-width in units of sqrt(t)

type Grid = { x: number[]; f: number[] };

function phi(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Density of the score at the next look given the continuing density at the last (Armitage-McPherson-Rowe). */
function step(prev: Grid | null, tPrev: number, t: number): Grid {
  const dt = t - tPrev;
  const sd = Math.sqrt(dt);
  const half = SPAN * Math.sqrt(t);
  const n = Math.ceil((2 * half) / H) + 1;
  const x = Array.from({ length: n }, (_, i) => -half + i * H);
  if (!prev) return { x, f: x.map((b) => phi(b / sd) / sd) };
  const f = x.map((b) => {
    let s = 0;
    for (let j = 0; j < prev.x.length; j++) {
      const w = prev.f[j];
      if (w > 1e-300) s += w * phi((b - prev.x[j]) / sd);
    }
    return (s * H) / sd;
  });
  return { x, f };
}

/** Mass of the grid at or above a score (trapezoid-free: cell sums with a fractional first cell). */
function tail(g: Grid, at: number): number {
  let s = 0;
  for (let i = 0; i < g.x.length; i++) {
    const lo = g.x[i] - H / 2;
    const hi = g.x[i] + H / 2;
    if (hi <= at) continue;
    s += g.f[i] * (lo >= at ? H : hi - at);
  }
  return s;
}

function cut(g: Grid, at: number): Grid {
  return { x: g.x, f: g.f.map((v, i) => (g.x[i] + H / 2 <= at ? v : g.x[i] - H / 2 >= at ? 0 : v * ((at - (g.x[i] - H / 2)) / H))) };
}

export type Plan = { t: number[]; spentAt: number[]; bounds: number[] };

/**
 * The z boundary of each look given the information fractions read so far (strictly increasing, the last may be 1):
 * look k's boundary c_k solves P(no earlier crossing, Z_k >= c_k) = alpha(t_k) - alpha(t_{k-1}) under the null.
 */
export function boundaries(ts: number[], alpha: number, kind: Spending): Plan {
  const bounds: number[] = [];
  const spentAt: number[] = [];
  let cont: Grid | null = null;
  let tPrev = 0;
  let before = 0;
  for (const t of ts) {
    if (!(t > tPrev && t <= 1 + 1e-12)) throw new Error("information fractions must increase and stay within (0, 1]");
    const g = step(cont, tPrev, t);
    const target = Math.max(1e-12, spent(t, alpha, kind) - before);
    const st = Math.sqrt(t);
    let lo = -2;
    let hi = 9;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (tail(g, mid * st) > target) lo = mid; else hi = mid;
    }
    const c = (lo + hi) / 2;
    bounds.push(c);
    before = spent(t, alpha, kind);
    spentAt.push(before);
    cont = cut(g, c * st);
    tPrev = t;
  }
  return { t: ts.slice(), spentAt, bounds };
}

/**
 * Stagewise-ordering p of stopping at look k (0-based) with statistic z: the null chance of crossing at an earlier look
 * plus the chance of reaching look k and seeing at least z there. Equals at most alpha exactly when z clears c_k (or a
 * crossing happened earlier), so a sequential verdict enters the whole-register correction like any fixed p.
 */
export function sequentialP(ts: number[], bounds: number[], k: number, z: number): number {
  let cont: Grid | null = null;
  let tPrev = 0;
  let p = 0;
  for (let j = 0; j <= k; j++) {
    const g = step(cont, tPrev, ts[j]);
    const st = Math.sqrt(ts[j]);
    if (j < k) {
      p += tail(g, bounds[j] * st);
      cont = cut(g, bounds[j] * st);
    } else p += tail(g, z * st);
    tPrev = ts[j];
  }
  return Math.min(1, Math.max(0, p));
}

// ---------------------------------------------------------------- the design's own checks and its hash

/** Every reason a design is not a usable registration (empty when it is). */
export function designProblems(d: SequentialDesign): string[] {
  const out: string[] = [];
  if (d.version !== "seq-v1") out.push("version must be seq-v1");
  if (!(d.alpha > 0 && d.alpha <= 0.05)) out.push("alpha must be in (0, 0.05]");
  if (d.spending !== "obf" && d.spending !== "pocock") out.push("spending must be obf or pocock");
  if (!(Number.isInteger(d.plannedRows) && d.plannedRows > 0)) out.push("plannedRows must be a positive whole number");
  if (!(Number.isInteger(d.minRows) && d.minRows > 0)) out.push("minRows must be a positive whole number");
  if (!Array.isArray(d.checkpoints) || !d.checkpoints.length) out.push("at least one checkpoint");
  else {
    if (d.checkpoints.length > 12) out.push("at most 12 checkpoints");
    let last = "";
    let lastRows = 0;
    for (const c of d.checkpoints) {
      if (!DAY_RE.test(c.date)) out.push(`checkpoint date ${String(c.date)} is not YYYY-MM-DD`);
      if (c.date <= last) out.push("checkpoint dates must strictly increase");
      if (c.rows != null && !(Number.isInteger(c.rows) && c.rows > lastRows)) out.push("checkpoint rows must be whole and increase");
      last = c.date;
      if (c.rows != null) lastRows = c.rows;
    }
  }
  if (typeof d.statistic !== "string" || d.statistic.length < 10) out.push("statistic must be stated");
  return out;
}

/** Canonical JSON of the design (keys sorted), so the hash does not depend on how it was typed. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined && k !== "hash").sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/** FNV-1a 64-bit of the canonical design, as 16 hex digits (stable, no crypto import, enough to see a change). */
export function designHash(d: SequentialDesign): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (const ch of new TextEncoder().encode(canonical(d))) {
    h ^= BigInt(ch);
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/** A register entry's design, checked: it must carry the hash written at registration and be registered in time. */
export function designOf(entry: { id: string; registered?: unknown; sequential?: unknown }): SequentialDesign {
  const s = entry.sequential as (SequentialDesign & { hash?: string }) | undefined;
  if (!s) throw new Error(`${entry.id}: no sequential design`);
  const registered = typeof entry.registered === "string" ? entry.registered : "";
  if (!(registered >= SEQUENTIAL_FROM)) throw new Error(`${entry.id}: registered ${registered || "?"}, before ${SEQUENTIAL_FROM}; a sequential design never applies to an existing entry`);
  const problems = designProblems(s);
  if (problems.length) throw new Error(`${entry.id}: ${problems.join("; ")}`);
  if (s.hash !== designHash(s)) throw new Error(`${entry.id}: the design's hash ${String(s.hash)} is not ${designHash(s)}: the design changed after registration`);
  if (!(s.checkpoints[0].date > registered)) throw new Error(`${entry.id}: the first checkpoint must come after the registration day`);
  return s;
}

// ---------------------------------------------------------------- reading at the checkpoints only

/** The look due on `today` (0-based index of the next unread checkpoint whose date has come), or null (counts only). */
export function lookDue(d: SequentialDesign, readSoFar: number, today: string): number | null {
  if (!DAY_RE.test(today)) throw new Error("today must be YYYY-MM-DD");
  if (readSoFar >= d.checkpoints.length) return null;
  return d.checkpoints[readSoFar].date <= today ? readSoFar : null;
}

const over = (l: Look, bound: number) => l.z != null && l.z >= bound;
/** kpm180: why a look that was read is no pass. One over its boundary fell on another bar, and "below its boundary" would be false. */
const short = (l: Look, bound: number) => (over(l, bound) ? `z ${l.z!.toFixed(2)} is over its boundary ${bound.toFixed(2)}, but not every other bar of the entry is met` : `below its boundary ${bound.toFixed(2)}`);

/** Information fraction of a look: rows over the planned rows, capped at 1; the final look is always 1. */
export function fractionOf(d: SequentialDesign, look: number, rows: number): number {
  if (look === d.checkpoints.length - 1) return 1;
  return Math.min(1, Math.max(1e-6, rows / d.plannedRows));
}

/**
 * The verdict after the looks read so far. Refuses (throws) when a look is read before its checkpoint date, out of
 * order, after the entry already stopped, or on a fraction that does not increase. A look whose checkpoint has a row
 * target and is short of it is not a look (the caller waits for a later judge run; the final look never waits).
 */
export function judgeSequential(d: SequentialDesign, looks: Look[], today: string): SequentialOutcome {
  const problems = designProblems(d);
  if (problems.length) throw new Error(problems.join("; "));
  if (!DAY_RE.test(today)) throw new Error("today must be YYYY-MM-DD");
  const ts: number[] = [];
  let prevT = 0;
  for (let i = 0; i < looks.length; i++) {
    const l = looks[i];
    if (l.checkpoint !== i) throw new Error(`look ${i} is for checkpoint ${l.checkpoint}: looks are read in order, once each`);
    const cp = d.checkpoints[i];
    if (!cp) throw new Error(`look ${i} has no checkpoint`);
    if (l.date < cp.date || l.date > today) throw new Error(`look ${i} read on ${l.date}, before its checkpoint ${cp.date} (or after today)`);
    if (cp.rows != null && l.rows < cp.rows && i < d.checkpoints.length - 1) throw new Error(`look ${i} has ${l.rows} rows, short of its target ${cp.rows}: not a look yet`);
    let t = fractionOf(d, i, l.rows);
    if (t <= prevT) {
      if (i === d.checkpoints.length - 1) t = 1;
      else throw new Error(`look ${i}'s information (${l.rows} rows) does not exceed the last look's`);
    }
    ts.push(t);
    prevT = t;
  }
  if (!looks.length) return { verdict: "CONTINUE", at: -1, bounds: [], p: null, said: "No checkpoint read yet: counts only." };
  const plan = boundaries(ts, d.alpha, d.spending);
  for (let i = 0; i < looks.length; i++) {
    const l = looks[i];
    const last = i === d.checkpoints.length - 1;
    const enough = l.rows >= d.minRows && l.tooFewDays !== true;
    const crossed = enough && l.z != null && l.z >= plan.bounds[i] && l.otherBarsOk;
    if (crossed) {
      if (i < looks.length - 1) throw new Error(`look ${i} already passed; look ${i + 1} must not have been read`);
      return { verdict: "PASSES", at: i, bounds: plan.bounds, p: sequentialP(ts, plan.bounds, i, l.z!), said: `PASSES at checkpoint ${i + 1} of ${d.checkpoints.length} (${l.date}): z ${l.z!.toFixed(2)} at or over its boundary ${plan.bounds[i].toFixed(2)} (${d.spending}, one-sided ${d.alpha}).` };
    }
    if (last) {
      if (!enough) return { verdict: "TOO FEW TO TELL", at: i, bounds: plan.bounds, p: null, said: `TOO FEW TO TELL at the final checkpoint (${l.rows} rows, ${d.minRows} needed${l.tooFewDays ? "; too few due days for the entry's own words" : ""}).` };
      const p = l.z == null ? null : sequentialP(ts, plan.bounds, i, l.z);
      return { verdict: "DID NOT PASS", at: i, bounds: plan.bounds, p, said: over(l, plan.bounds[i]) ? `DID NOT PASS: at the final checkpoint ${short(l, plan.bounds[i])}.` : `DID NOT PASS: no checkpoint's z reached its boundary (final z ${l.z == null ? "unreadable" : l.z.toFixed(2)}, boundary ${plan.bounds[i].toFixed(2)}).` };
    }
  }
  const i = looks.length - 1;
  return { verdict: "CONTINUE", at: i, bounds: plan.bounds, p: null, said: `Checkpoint ${i + 1} of ${d.checkpoints.length} read (${looks[i].date}): ${short(looks[i], plan.bounds[i])}; the next is not before ${d.checkpoints[i + 1].date}.` };
}

/**
 * The whole-register correction's cells from sequential outcomes: one cell per entry that reached a final verdict
 * (PASSES or DID NOT PASS with a readable p); a CONTINUE entry is not yet a tried-and-judged idea, like any unjudged
 * fixed entry. TOO FEW TO TELL counts as a tried idea at p = 1.
 */
export function sequentialCells(outcomes: Array<{ registerId: string; outcome: SequentialOutcome }>): Array<{ registerId: string; label: string; p: number }> {
  const cells: Array<{ registerId: string; label: string; p: number }> = [];
  for (const { registerId, outcome } of outcomes) {
    if (outcome.verdict === "CONTINUE") continue;
    cells.push({ registerId, label: `sequential stagewise p (look ${outcome.at + 1})`, p: outcome.p ?? 1 });
  }
  return cells;
}
