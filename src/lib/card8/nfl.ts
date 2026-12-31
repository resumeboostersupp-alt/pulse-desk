// card8 (register 2026-12-31-card8-nfl-v2-fit): our own chance for an NFL game before it starts, 'nfl-v2', from past final scores and
// the home side only. Pure: no price, no bookmaker's line, no request, nothing of the older game model. All games of a week are answered
// from what was known before that week (look), then taken in together (takeWeek). A margin or a total has the chance that games
// really ended with it, leaned toward what is expected here, not a bell curve. The numbers are in fit.ts, made by
// research/card8/freeze.mjs.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Ask, Kind } from "../card7/nba.ts";
export type { Ask, Kind };
export const VERSION = "nfl-v2";
export type Rates = { K: number; S: number; C: number; J: number; T: number; A: number };
/** a, b: how much of the ratings' view is kept; ga, gb: how much narrower than all games together. */
export type Fit = Rates & { a: number; ga: number; b: number; gb: number };
/** Games of 2012 to 2019 by margin (either way) and by total: how many ended so. */
export type Counts = { margin: readonly number[]; total: readonly number[] };
export type Meeting = { season: number; week: number; home: string; away: string; neutral: boolean };
export type Played = Meeting & { homePts: number; awayPts: number };
export type Team = { r: number; d: number; season: number };
export type Walk = { season: number; week: number; H: number; L: number; teams: Record<string, Team>; /** the last games not on a neutral floor: margin, and total less L of its week */ past: Array<readonly [number, number]> };
export const RULE = { share: 800, homeStep: 0.002, centre: 45, start: { H: 2.5, L: 45 } } as const;

const MOVED: Record<string, string> = { STL: "LA", SD: "LAC", OAK: "LV" };
export const teamKey = (t: string): string => MOVED[t] ?? t;
export const emptyWalk = (): Walk => ({ season: 0, week: 0, ...RULE.start, teams: {}, past: [] });
export const copyWalk = (w: Walk): Walk => ({ ...w, teams: { ...w.teams }, past: [...w.past] });
function teamOn(w: Walk, team: string, season: number, f: Rates): Team {
  const t = w.teams[teamKey(team)];
  if (!t) return { r: 0, d: 0, season };
  const by = Math.max(0, season - t.season);
  return { r: t.r * f.S ** by, d: t.d * f.T ** by, season };
}

/** What the ratings say of a game: the home edge and level it stands on, and the two sides' part in it before any pull. */
export type Raw = { H: number; L: number; gap: number; sum: number };
export function raw(w: Walk, g: Meeting, f: Rates): Raw {
  const h = teamOn(w, g.home, g.season, f), a = teamOn(w, g.away, g.season, f);
  return { H: g.neutral ? 0 : w.H, L: w.L, gap: h.r - a.r, sum: h.d + a.d };
}
/** Takes the finished games of one week in, all from what stood before it. */
export function takeWeek(w: Walk, games: readonly Played[], f: Rates): void {
  if (!games.length) return;
  const seen = games.map((g) => ({ g, x: raw(w, g, f), h: teamOn(w, g.home, g.season, f), a: teamOn(w, g.away, g.season, f) })), L = w.L;
  for (const { g, x, h, a } of seen) {
    const margin = g.homePts - g.awayPts, total = g.homePts + g.awayPts, e = margin - x.H - x.gap, c = Math.max(-f.C, Math.min(f.C, e)), m = total - x.L - x.sum;
    w.teams[teamKey(g.home)] = { r: h.r + f.K * c, d: h.d + f.J * m, season: g.season };
    w.teams[teamKey(g.away)] = { r: a.r - f.K * c, d: a.d + f.J * m, season: g.season };
    if (!g.neutral) { w.H += RULE.homeStep * e; w.past.push([margin, total - L]); }
    w.L += f.A * m;
  }
  if (w.past.length > RULE.share) w.past.splice(0, w.past.length - RULE.share);
  w.season = games[0].season;
  w.week = games[0].week;
}

/** Shares `n` over the points `at`, leaned until their mean is `mean` and narrowed by `g`. */
function leaned(at: readonly number[], n: readonly number[], mean: number, g: number): number[] {
  const base = n.map((x, i) => x * Math.exp(-g * at[i] * at[i])), out = new Array<number>(at.length);
  let lo = -1, hi = 1;
  for (let k = 0; k < 60; k++) {
    const u = (lo + hi) / 2;
    let sum = 0, by = 0;
    for (let i = 0; i < at.length; i++) { out[i] = base[i] ? base[i] * Math.exp(u * at[i]) : 0; sum += out[i]; by += out[i] * at[i]; }
    for (let i = 0; i < at.length; i++) out[i] /= sum;
    if (by / sum < mean) lo = u; else hi = u;
  }
  return out;
}
/** The chance of each home margin, from -(most) to most, as [margin, chance]. */
export function margins(n: Counts, mean: number, g: number): Array<readonly [number, number]> {
  const most = n.margin.length - 1, at = Array.from({ length: 2 * most + 1 }, (_, i) => i - most);
  return leaned(at, at.map((k) => (k ? n.margin[Math.abs(k)] / 2 : n.margin[0])), mean, g).map((p, i) => [at[i], p]);
}
/** The chance of each total, as [total, chance]. */
export function totals(n: Counts, mean: number, g: number): Array<readonly [number, number]> {
  const at = n.total.map((_, i) => i - RULE.centre);
  return leaned(at, n.total, mean - RULE.centre, g).map((p, i) => [i, p]);
}

/** What is expected of a game, with the pull, and the chance of every margin and total. */
export type Seen = { H: number; L: number; margin: number; total: number; margins: ReturnType<typeof margins>; totals: ReturnType<typeof totals> };
export function look(w: Walk, g: Meeting, f: Fit, n: Counts): Seen {
  const x = raw(w, g, f), margin = x.H + f.a * x.gap, total = x.L + f.b * x.sum;
  return { H: x.H, L: x.L, margin, total, margins: margins(n, margin, f.ga), totals: totals(n, total, f.gb) };
}
/** Our chance that a bet comes true; for the winner, of the games that do not end level. */
export function chance(s: Seen, q: Ask): number {
  const over = (list: Seen["margins"], line: number, sign = 1) => { let p = 0; for (const [k, x] of list) if (sign * k > line) p += x; return p; };
  if (q.kind === "total") return over(s.totals, q.line);
  const sign = q.side === "home" ? 1 : -1;
  if (q.kind === "spread") return over(s.margins, q.line, sign);
  const won = over(s.margins, 0, sign);
  return won / (won + over(s.margins, 0, -sign));
}
/** The share of the last games in which the same thing happened; for a total, at the same distance from the level of its week. */
export function plainShare(w: Walk, q: Ask): number {
  let n = 0, of = 0;
  const off = q.line - w.L;
  for (const [m, t] of w.past) {
    if (q.kind === "winner" && m === 0) continue;
    of++;
    if (q.kind === "total" ? t > off : (q.side === "home" ? m : -m) > (q.kind === "winner" ? 0 : q.line)) n++;
  }
  return of ? n / of : 0.5;
}
/** What came true; null for the winner of a game that ended level. */
export function cameTrue(q: Ask, s: { home: number; away: number }): boolean | null {
  const m = s.home - s.away;
  if (q.kind === "total") return s.home + s.away > q.line;
  if (q.kind === "winner") return m === 0 ? null : (q.side === "home" ? m : -m) > 0;
  return (q.side === "home" ? m : -m) > q.line;
}
/** The 14 questions asked of every game: the test's rows. */
export const QUESTIONS: readonly Ask[] = [
  { kind: "winner", side: "home", line: 0 },
  ...[3.5, 6.5, 9.5, 13.5].flatMap((line): Ask[] => [{ kind: "spread", side: "home", line }, { kind: "spread", side: "away", line }]),
  ...[37.5, 41.5, 44.5, 47.5, 51.5].map((line): Ask => ({ kind: "total", side: "over", line })),
];
