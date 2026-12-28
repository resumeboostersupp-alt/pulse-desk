// algo6 (the learning engine, round 6 of 175): props-shape-v1 (register 2026-12-28-algo6-props-shape-forward), written
// beside our own Props chance and shown nowhere, pure. The site's formula with its bell curve replaced by a skewed one
// that leaves room for a short night (oursShape), beside the same formula with only its line refitted (oursLine).
// Figures frozen in params.ts. The exchange price, sportsbook lines and game lines are never read.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { historyOf, matchPid } from "../bp3/props-book.ts";
import { phi } from "../events.ts";
import { PROP_INFO, propChance, recalibrate, type Calibration, type PropStat } from "../props.ts";
import { propsShape as P } from "./params.ts";

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];
function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lnGamma(1 - x);
  const z = x - 1;
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(LANCZOS.reduce((a, c, i) => a + c / (z + i + 1), 0.9999999999998099));
}

/** The chance a gamma with shape `a` and scale 1 is above x (series below a + 1, continued fraction above). */
export function gammaAbove(a: number, x: number): number {
  if (!(x > 0)) return 1;
  const front = Math.exp(a * Math.log(x) - x - lnGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 5000 && term > sum * 1e-14; n++) sum += term *= x / (a + n);
    return Math.min(1, Math.max(0, 1 - front * sum));
  }
  let b = x + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 5000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-14) break;
  }
  return Math.min(1, Math.max(0, front * h));
}

/** The chance of at least t catches: negative binomial with this mean and variance, Poisson when the variance is not above the mean. */
export function countAtLeast(mean: number, variance: number, t: number): number {
  const wide = variance > mean * 1.0001;
  const r = wide ? mean ** 2 / (variance - mean) : 0;
  let p = wide ? Math.exp(r * Math.log(r / (r + mean))) : Math.exp(-mean);
  let below = 0;
  for (let k = 0; k < t; k++) {
    below += p;
    p *= wide ? ((k + r) / (k + 1)) * (mean / (r + mean)) : mean / (k + 1);
  }
  return Math.min(1, Math.max(0, 1 - below));
}

function curve(mean: number, sigma: number, t: number, stat: PropStat): number {
  if (!(mean > 0) || !(sigma > 0)) return sigma > 0 ? 1 - phi((t - 0.5 - mean) / sigma) : mean >= t ? 1 : 0;
  return stat === "rec" ? countAtLeast(mean, sigma ** 2, t) : gammaAbove((mean / sigma) ** 2, (Math.max(t - 0.5, 0) * mean) / sigma ** 2);
}

/** The raw chance (before the line) of reaching t; null under three games. The mean, spread and counted share are propChance's. */
export function shapeChance(h: readonly number[], t: number, stat: PropStat): number | null {
  const n = h.length;
  if (n < 3) return null;
  const mean = h.reduce((a, b) => a + b, 0) / n;
  const variance = h.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  const sigma = Math.sqrt((n * variance + 4 * (PROP_INFO[stat].cv * mean) ** 2) / (n + 4));
  const { share: q, times } = P.short;
  const f = 1 / (1 - q + times * q);
  const k = (1 - q) * curve(mean * f, sigma * f, t, stat) + q * curve(mean * f * times, sigma * f * times, t, stat);
  const counted = (h.filter((x) => x >= t).length + 1) / (n + 2);
  return Math.min(0.99, Math.max(0.01, (n * counted + 8 * k) / (n + 8)));
}

type Game = { key: string; rows: Array<{ player: string; stat: PropStat; threshold: number; ours: number | null; ticker: string }> };
type Said = { oursShape: number; oursLine: number } | { oursShape: null; oursLine: null; oursShapeWhy: string };

export function shapeChallenger(games: Game[], season: Parameters<typeof matchPid>[0], cal: Calibration): Map<string, Said> {
  const out = new Map<string, Said>();
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
  for (const g of games) for (const row of g.rows) {
    const none = (oursShapeWhy: string) => out.set(row.ticker, { oursShape: null, oursLine: null, oursShapeWhy });
    if (row.ours == null) { none("no own chance"); continue; }
    const pid = matchPid(season, row.player, g.key.split("|")[1] ?? "");
    const h = pid ? historyOf(season, pid, row.stat) : [];
    const [site, shape] = [propChance(h, row.threshold, PROP_INFO[row.stat].cv), shapeChance(h, row.threshold, row.stat)];
    // The same games must give the stored chance back: else the season record moved between the board's read and this one.
    if (site == null || shape == null || Math.abs(recalibrate(site, cal) - row.ours) > 1e-6) { none("the season record no longer gives the stored chance"); continue; }
    out.set(row.ticker, { oursShape: r6(recalibrate(shape, P.line)), oursLine: r6(recalibrate(site, P.plain)) });
  }
  return out;
}

export const shapeFields = (m: ReadonlyMap<string, Said>, ticker: string): Record<string, unknown> => ({ ...(m.get(ticker) ?? { oursShape: null, oursLine: null, oursShapeWhy: "the shape step failed this run" }), shapeV: P.version });
