// card10 (register 2026-12-31-card10-mlb-before-start-history): our own chance for a baseball (MLB) game before it starts, 'mlb-v1',
// from past final scores, home, park and who played the day before. It does not know who pitches. Pure: no price, no bookmaker's line,
// no request. All games of a day are answered from what was known before that day (look), then taken in together (takeDay), so the
// second game of a double header does not know the first. A margin or a total has the chance that games really ended with it, leaned
// toward what is expected here, not a bell curve. The numbers are in fit.ts, made by research/card10/freeze.mjs.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { logLoss, type Ask, type Kind } from "../card7/nba.ts";
export { logLoss, type Ask, type Kind };
export const VERSION = "mlb-v1";
export type Rates = { K: number; S: number; C: number; B: number; J: number; T: number; Q: number; A: number };
/** a, b: how much of the ratings' view is kept. */
export type Fit = Rates & { a: number; b: number };
/** How many games ended so: home margins from -MOST to MOST, totals from 0 to 2 x MOST; what lies beyond stands at the end. */
export type Counts = { margin: number[]; total: number[] };
export type Meeting = { day: string; season: number; home: string; away: string; park: string };
export type Played = Meeting & { homeRuns: number; awayRuns: number };
/** One team: margin rating, total rating, season and day of its last game, games since the last hole. */
export type Team = { r: number; d: number; season: number; last: string; n: number };
export type Walk = { day: string; H: number; L: number; teams: Record<string, Team>; parks: Record<string, number>; /** the last counted games: margin, and total less L of its day */ past: Array<readonly [number, number]> };
export const RULE = { games: 10, holeDays: 200, share: 2430, homeStep: 0.0005, start: { H: 0.15, L: 9 }, /** a season that moves the ratings and is in no count */ ratingsOnly: 2020 } as const;
export const MOST = 30;

const dayNo = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export const emptyWalk = (): Walk => ({ day: "", ...RULE.start, teams: {}, parks: {}, past: [] });
export const copyWalk = (w: Walk): Walk => ({ ...w, teams: Object.fromEntries(Object.entries(w.teams).map(([k, t]) => [k, { ...t }])), parks: { ...w.parks }, past: [...w.past] });
export const isHole = (w: Walk, day: string) => w.day !== "" && dayNo(day) - dayNo(w.day) > RULE.holeDays;
function teamOn(w: Walk, team: string, g: Meeting, f: Rates, hole: boolean): Team {
  const t = w.teams[team];
  if (!t) return { r: 0, d: 0, season: g.season, last: "", n: 0 };
  const by = Math.max(0, g.season - t.season);
  return { r: t.r * f.S ** by, d: t.d * f.T ** by, season: g.season, last: t.last, n: hole ? 0 : t.n };
}

/** What the ratings say of a game: home edge and level, the sides' (and the park's) part before any pull, and the fewer games behind a team. */
export type Raw = { H: number; L: number; gap: number; sum: number; games: number };
/** `played`: who played the day before, where the list of games says so and the result is not in yet. */
export function raw(w: Walk, g: Meeting, f: Rates, played?: { home: boolean; away: boolean }): Raw {
  const hole = isHole(w, g.day), h = teamOn(w, g.home, g, f, hole), a = teamOn(w, g.away, g, f, hole), day = dayNo(g.day), tired = (t: Team, said?: boolean) => (said || (t.last && day - dayNo(t.last) === 1) ? 1 : 0);
  return { H: w.H, L: w.L, gap: h.r - a.r + f.B * (tired(a, played?.away) - tired(h, played?.home)), sum: h.d + a.d + (w.parks[g.park] ?? 0), games: Math.min(h.n, a.n) };
}
/** Takes the finished games of one day in, all from what stood before it. A team that played twice gets both. */
export function takeDay(w: Walk, games: readonly Played[], f: Rates): void {
  if (!games.length) return;
  const { day } = games[0], hole = isHole(w, day), L = w.L, seen = games.map((g) => ({ g, x: raw(w, g, f) })), next: Record<string, Team> = {};
  for (const { g } of seen) for (const t of [g.home, g.away]) next[t] ??= teamOn(w, t, g, f, hole);
  if (hole) for (const t of Object.values(w.teams)) t.n = 0;
  for (const { g, x } of seen) {
    const margin = g.homeRuns - g.awayRuns, total = g.homeRuns + g.awayRuns, e = margin - x.H - x.gap, c = Math.max(-f.C, Math.min(f.C, e)), m = total - x.L - x.sum;
    for (const [t, s] of [[next[g.home], 1], [next[g.away], -1]] as const) { t.r += s * f.K * c; t.d += f.J * m; t.n++; t.last = day; }
    w.parks[g.park] = (w.parks[g.park] ?? 0) + f.Q * m;
    w.H += RULE.homeStep * e;
    w.L += f.A * m;
    if (x.games >= RULE.games && g.season !== RULE.ratingsOnly) w.past.push([margin, total - L]);
  }
  Object.assign(w.teams, next);
  if (w.past.length > RULE.share) w.past.splice(0, w.past.length - RULE.share);
  w.day = day;
}

export const emptyCounts = (): Counts => ({ margin: new Array<number>(2 * MOST + 1).fill(0), total: new Array<number>(2 * MOST + 1).fill(0) });
export function addScore(n: Counts, home: number, away: number): void {
  n.margin[Math.max(-MOST, Math.min(MOST, home - away)) + MOST]++;
  n.total[Math.min(2 * MOST, home + away)]++;
}
/** Shares of real games, leaned until `aim` of them is `want`: chance k = n(k) x exp(u x k), adding up to 1. `aim` must rise with u. */
export function leanTo(n: readonly number[], want: number, aim: (p: readonly number[]) => number): number[] {
  const p = new Array<number>(n.length);
  let lo = -1, hi = 1;
  for (let k = 0; k < 50; k++) {
    const step = Math.exp((lo + hi) / 2);
    let sum = 0, by = step ** -MOST;
    for (let i = 0; i < n.length; i++, by *= step) { p[i] = n[i] * by; sum += p[i]; }
    for (let i = 0; i < n.length; i++) p[i] /= sum;
    if (aim(p) < want) lo = (lo + hi) / 2; else hi = (lo + hi) / 2;
  }
  return p;
}
const meanFrom = (first: number) => (p: readonly number[]) => { let s = 0; for (let i = 0; i < p.length; i++) s += p[i] * (i + first); return s; };
export const margins = (n: Counts, mean: number) => leanTo(n.margin, mean, meanFrom(-MOST));
export const totals = (n: Counts, mean: number) => leanTo(n.total, mean, meanFrom(0));
/** The home side's chance of winning a game that does not end level. */
export function homeWins(p: readonly number[]): number {
  let up = 0, down = 0;
  for (let i = 0; i < MOST; i++) { down += p[i]; up += p[MOST + 1 + i]; }
  return up / (up + down);
}

/** What is expected of a game, with the pull, and the chance of every margin and total. */
export type Seen = { L: number; margin: number; total: number; games: number; margins: number[]; totals: number[] };
export function look(w: Walk, g: Meeting, f: Fit, n: Counts, played?: { home: boolean; away: boolean }): Seen {
  const x = raw(w, g, f, played), margin = x.H + f.a * x.gap, total = x.L + f.b * x.sum;
  return { L: x.L, margin, total, games: x.games, margins: margins(n, margin), totals: totals(n, total) };
}
/** Our chance that a bet comes true; for the winner, of the games that do not end level. */
export function chance(s: Pick<Seen, "margins" | "totals">, q: Ask): number {
  let p = 0;
  if (q.kind === "total") { for (let i = 0; i < s.totals.length; i++) if (i > q.line) p += s.totals[i]; return p; }
  if (q.kind === "winner") { const h = homeWins(s.margins); return q.side === "home" ? h : 1 - h; }
  for (let i = 0; i < s.margins.length; i++) if ((q.side === "home" ? i - MOST : MOST - i) > q.line) p += s.margins[i];
  return p;
}
/** The share of the last counted games in which the same thing happened; for a total, at the same distance from the level of its day. */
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
/** The six questions asked of every game: the test's rows. */
export const QUESTIONS: readonly Ask[] = [
  { kind: "winner", side: "home", line: 0 }, { kind: "spread", side: "home", line: 1.5 }, { kind: "spread", side: "away", line: 1.5 },
  ...[7.5, 8.5, 9.5].map((line): Ask => ({ kind: "total", side: "over", line })),
];
