// kpm158 (register 2026-12-30-kpm158-coins-own-chance-history): our own chance that Bitcoin or Ether ends above a level, from
// the coin's own hourly prices of the last 30 days and nothing else: no price of a bet, no bookmaker's line, no option price.
// The same functions made the test on past prices and make the chance on the site. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { normCdf, studentCdf } from "../bp7/sequential.ts";

export const HOUR = 3_600_000;
export const VERSION = "coins-own-v1";
export const GROUPS = [{ name: "1 to 6", from: 1, to: 6 }, { name: "8 to 24", from: 6, to: 24 }, { name: "36 to 72", from: 24, to: 72 }, { name: "96 to 168", from: 72, to: 168 }] as const;
/** Which group of hours left; -1 under one hour or over a week. */
export const groupOf = (hours: number): number => (hours < 1 ? -1 : GROUPS.findIndex((g) => hours <= g.to));

/** What the fit part gave: weights of the 168 hours of the UTC week, the swing's four numbers and the ends' two, by group. */
export type Fitted = { week: readonly number[]; har: ReadonlyArray<readonly number[]>; ends: ReadonlyArray<readonly [df: number, scale: number]> };
export type Candidate = 1 | 2 | 3 | 4 | 5;

/** Hours of the UTC week from Monday 00:00. */
const hourOfWeek = (t: number) => ((Math.floor(t / HOUR) - 96) % 168 + 168) % 168;
/** The hours from a to b, each weighted by how much coins move in it (1 on average). */
export function weighted(a: number, b: number, week: readonly number[]): number {
  let sum = 0;
  for (let t = a; t < b - 1e-6; ) {
    const next = Math.min(b, (Math.floor(t / HOUR) + 1) * HOUR);
    sum += ((next - t) / HOUR) * week[hourOfWeek(t)];
    t = next;
  }
  return sum;
}

/** `hourly[k]`: the log price k hours before `at` (null where none is held). `n` moves back; null when too few are held. */
export type Past = { at: number; hourly: ReadonlyArray<number | null> };
export const NEED = { moves: 720, month: 500, day: 18 } as const;
type Swing = { squares: number; moves: number; sum: number; weight: number };
function look(p: Past, n: number, week: readonly number[] | null): Swing {
  const out: Swing = { squares: 0, moves: 0, sum: 0, weight: 0 };
  for (let k = 0; k < n; k++) {
    const a = p.hourly[k + 1], b = p.hourly[k];
    if (a == null || b == null) continue;
    const r = b - a;
    out.squares += r * r; out.sum += r; out.moves++;
    out.weight += week ? weighted(p.at - (k + 1) * HOUR, p.at - k * HOUR, week) : 1;
  }
  return out;
}
/** Mean square of an hour's move over the last 24, 168 and 720 hours; null where too few hours hold a price. */
export function swings(p: Past, week: readonly number[] | null): { v24: number; v168: number; v720: number } | null {
  const [d, w, m] = [24, 168, 720].map((n) => look(p, n, week));
  if (d.moves < NEED.day || m.moves < NEED.month || !(d.squares > 0) || !(w.squares > 0)) return null;
  return { v24: d.squares / d.weight, v168: w.squares / w.weight, v720: m.squares / m.weight };
}
/** The control's swing: the standard deviation of the hourly moves of the last 720 hours. */
export function plainSwing(p: Past): number | null {
  const m = look(p, NEED.moves, null);
  if (m.moves < NEED.month) return null;
  const v = (m.squares - (m.sum * m.sum) / m.moves) / (m.moves - 1);
  return v > 0 ? Math.sqrt(v) : null;
}

/** The spread (one standard deviation of the log price) over the time to `end`, by candidate. */
export function spread(c: Candidate, p: Past, end: number, f: Fitted): number | null {
  const hours = (end - p.at) / HOUR, g = groupOf(hours);
  if (g < 0) return null;
  if (c === 3 || c === 5) {
    const v = swings(p, c === 5 ? f.week : null), b = f.har[g];
    if (!v) return null;
    const an = Math.exp(b[0] + b[1] * Math.log(v.v24) + b[2] * Math.log(v.v168) + b[3] * Math.log(v.v720));
    return Math.sqrt(an * (c === 5 ? weighted(p.at, end, f.week) : hours));
  }
  const s = plainSwing(p);
  return s == null ? null : s * Math.sqrt(c === 2 ? weighted(p.at, end, f.week) : hours);
}
/** The chance of ending above a level, `up` = log(level / price), from the spread. */
export function above(c: Candidate, up: number, s: number, g: number, f: Fitted): number {
  if (c >= 4) return 1 - studentCdf(up / (f.ends[g][1] * s), f.ends[g][0]);
  return 1 - normCdf((up + (s * s) / 2) / s);
}

/** What "yes" needs: the price ends above `lo` and not above `hi` (either may be open). */
export type Band = { lo: number | null; hi: number | null };
export type Own = { p: number; low: number; high: number; group: number; hours: number };
/** Added to the range on each side at least, and what it is made from: the price's source and age, and the swing. */
export const RANGE = { price: 0.0015, swing: 0.15, atLeast: 0.03 } as const;
const hold = (x: number) => Math.min(1, Math.max(0, x));

/** Our chance of the band with its range; null when the past is too thin or the time left is outside the tested groups. */
export function ownChance(c: Candidate, band: Band, p: Past, end: number, f: Fitted): Own | null {
  const now = p.hourly[0], hours = (end - p.at) / HOUR, g = groupOf(hours), s = spread(c, p, end, f);
  if (now == null || s == null || !(s > 0) || (band.lo == null && band.hi == null)) return null;
  if ((band.lo != null && !(band.lo > 0)) || (band.hi != null && !(band.hi > (band.lo ?? 0)))) return null;
  const of = (shift: number, wide: number) => {
    const at = (k: number | null, open: number) => (k == null ? open : above(c, Math.log(k) - now - shift, s * wide, g, f));
    return hold(at(band.lo, 1) - at(band.hi, 0));
  };
  const mid = of(0, 1), all = [mid];
  for (const shift of [-RANGE.price, 0, RANGE.price]) for (const wide of [1 - RANGE.swing, 1, 1 + RANGE.swing]) all.push(of(shift, wide));
  return { p: mid, low: hold(Math.min(...all, mid - RANGE.atLeast)), high: hold(Math.max(...all, mid + RANGE.atLeast)), group: g, hours };
}

/** Prices as stored (any minutes, any order) to the hourly past of the newest one: each hour takes the last price at or up to 40 minutes before it. */
export const OLD_MIN = 40;
export function pastOf(points: ReadonlyArray<{ at: number; price: number }>): Past | null {
  const xs = points.filter((x) => x.price > 0 && Number.isFinite(x.at)).sort((a, b) => b.at - a.at);
  if (!xs.length) return null;
  const at = xs[0].at, hourly: Array<number | null> = [];
  for (let k = 0, i = 0; k <= NEED.moves; k++) {
    const t = at - k * HOUR;
    while (i < xs.length && xs[i].at > t) i++;
    hourly.push(i < xs.length && t - xs[i].at <= OLD_MIN * 60_000 ? Math.log(xs[i].price) : null);
  }
  return { at, hourly };
}
