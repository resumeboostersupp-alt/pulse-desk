// buys12: the arithmetic of the league table, as registered in 2026-12-28-buys12-stock-idea-league-table before any of it
// was worked out. Pure: no file, no clock. Every size is a share of money (0.01 = 1%) over the cell's own holding time.
import { normCdf, normInv } from "../harness.ts";

/** ln of the gamma function (Lanczos, g = 7), for x above 0. */
function lnGamma(x: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  const y = x - 1, t = y + 7.5;
  let a = c[0];
  for (let i = 1; i < 9; i++) a += c[i] / (y + i);
  return 0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(a);
}
/** The regularised incomplete beta function (Lentz's continued fraction). */
function incBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incBeta(b, a, 1 - x);
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  const tiny = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < tiny ? tiny : d);
  let f = d;
  for (let m = 1; m <= 500; m++) {
    for (const k of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 + k * d; d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + k / c; if (Math.abs(c) < tiny) c = tiny;
      f *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-13) break;
  }
  return front * f;
}
/** The chance of a t this large or larger with `df` degrees of freedom when nothing is there (one-sided). */
export function tTail(t: number, df: number): number {
  const half = 0.5 * incBeta(df / 2, 0.5, df / (df + t * t));
  return t >= 0 ? half : 1 - half;
}
/** A t on `stretches` independent stretches as a z: the same tail chance on the normal curve. */
export function zOfT(t: number, stretches: number): number {
  const df = Math.max(1, stretches - 1), p = tTail(Math.abs(t), df);
  return Math.sign(t) * Math.min(8, -normInv(Math.max(p, 1e-15)));
}

/** Independent stretches: at most the holding periods that fit in the span of sessions. */
export const stretchesOf = (observations: number, spanSessions: number, h: number): number => Math.min(observations, Math.max(1, Math.floor(spanSessions / h)));

export type Prior = { centre: number; spread2: number; ideas: number; cells: number };
/** One vote an idea: the weights of an idea's cells add to 1. */
export function weightsOf(ideas: readonly string[]): number[] {
  const n = new Map<string, number>();
  for (const i of ideas) n.set(i, (n.get(i) ?? 0) + 1);
  return ideas.map((i) => 1 / n.get(i)!);
}
/** Centre and spread of the true sizes, by weighted marginal likelihood: z ~ Normal(m, 1 + A). `centre` 0 holds m at 0. */
export function fitPrior(z: readonly number[], ideas: readonly string[], centre: "fitted" | "zero"): Prior {
  const w = weightsOf(ideas), W = w.reduce((a, b) => a + b, 0);
  const m = centre === "zero" ? 0 : z.reduce((a, x, i) => a + w[i] * x, 0) / W;
  const v = z.reduce((a, x, i) => a + w[i] * (x - m) ** 2, 0) / W;
  return { centre: m, spread2: Math.max(0, v - 1), ideas: new Set(ideas).size, cells: z.length };
}
/** The pulled-back size in standard errors, its own uncertainty, and the chance the true size is above zero. */
export function shrink(z: number, p: Prior): { z: number; sd: number; above: number } {
  const k = p.spread2 / (p.spread2 + 1), m = p.centre + k * (z - p.centre), sd = Math.sqrt(k);
  return { z: m, sd, above: sd > 0 ? normCdf(m / sd) : m > 0 ? 1 : 0 };
}

const Z975 = 1.959964, Z80 = 0.841621;
/** Smallest true gain found four times in five at one-sided 2.5%. */
export const smallestFound = (se: number): number => (Z975 + Z80) * se;
/** Chance of finding a true gain of half a point every 20 sessions, for a cell held `h` sessions. */
export const chanceOfHalfPoint = (se: number, h: number): number => normCdf((0.005 * h) / 20 / se - Z975);
/** Benjamini-Hochberg adjusted p over a family of `m`, the ones not given counted at p = 1. */
export function adjusted(ps: readonly number[], m: number): number[] {
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(ps.length);
  let best = 1;
  for (let k = order.length - 1; k >= 0; k--) { best = Math.min(best, (order[k][0] * Math.max(m, ps.length)) / (k + 1)); out[order[k][1]] = best; }
  return out;
}

export type Sure = "clearly ahead" | "probably ahead" | "cannot tell" | "probably behind" | "clearly behind" | "too few to tell" | "not known";
/** The registered words. The Student tail is used by turning t into z first, so 2 means the same on few stretches as on many. */
export function sureness(t: number | null, stretches: number | null): Sure {
  if (t == null || stretches == null) return "not known";
  if (stretches < 8) return "too few to tell";
  const z = zOfT(t, stretches), a = Math.abs(z);
  return a < 1 ? "cannot tell" : a < 2 ? (z > 0 ? "probably ahead" : "probably behind") : z > 0 ? "clearly ahead" : "clearly behind";
}
