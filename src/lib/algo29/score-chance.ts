// algo29 (register 2026-12-30-algo29-score-chance-history): the chance of a winner, spread or total bet on a running NFL or
// NHL game, from the score, the minutes played and our own price-free view from before the game. 'score-v1'. Pure: no price,
// no bookmaker's line, no request. The numbers it uses are frozen in fit.ts, made by research/algo29/history.mjs.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
export type League = "NFL" | "NHL";
export type Kind = "winner" | "spread" | "total";
export const KINDS: readonly Kind[] = ["winner", "spread", "total"];
export const VERSION = "score-v1";
export const REGULATION = 60;

/** One way a game level after regulation ends: points added to each side, and its share. */
export type Extra = { home: number; away: number; share: number };
export type ScoreFit = {
  /** The league's mean points a team, and the minutes and leads of the table r. */
  avg: number;
  minutes: readonly number[];
  /** r[minute][lead]: points still to come over points expected before the game; all[minute]: over every lead. */
  r: readonly (readonly number[])[];
  all: readonly number[];
  mix: readonly (readonly [points: number, share: number])[];
  extra: readonly Extra[];
  g: number;
  /** null: tonight's points say nothing of the team. */
  K: number | null;
  s: number;
  stretch: Readonly<Record<Kind, number>>;
};

/** A bet on the game as the home side sees it: home wins by over `line`, away wins by over `line`, or the total is over it. */
export type Ask = { kind: Kind; side: "home" | "away" | "over"; line: number };
export type State = { played: number; home: number; away: number };
export type Before = { home: number; away: number };

const EDGES: Record<League, readonly number[]> = { NFL: [-14.5, -8.5, -3.5, -0.5, 0.5, 3.5, 8.5, 14.5], NHL: [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5] };
export const LEADS: Record<League, number> = { NFL: EDGES.NFL.length + 1, NHL: EDGES.NHL.length + 1 };
/** Which lead column a team's lead falls in. */
export const leadOf = (league: League, lead: number): number => EDGES[league].filter((e) => lead > e).length;

/** The table at any minute: straight lines between its minutes. */
export function at(minutes: readonly number[], column: (i: number) => number, played: number): number {
  const t = Math.min(REGULATION, Math.max(0, played));
  let i = 0;
  while (i < minutes.length - 2 && t > minutes[i + 1]) i++;
  const share = (t - minutes[i]) / (minutes[i + 1] - minutes[i]);
  return column(i) + share * (column(i + 1) - column(i));
}

/** Far enough out that what is cut off cannot be seen, also for a pace of 14 points in five minutes. */
const mostFor = (mean: number, mix: ScoreFit["mix"]): number => Math.ceil(2 * mean + 8 * mix[mix.length - 1][0] + 20);
/** The chance of each number of points from scores that come as a Poisson count with the league's mix (Panjer's recursion). */
export function pointsLeft(mean: number, mix: ScoreFit["mix"], most = mostFor(mean, mix)): number[] {
  const each = mix.reduce((a, [v, q]) => a + v * q, 0), rate = Math.max(0, mean) / each;
  const f = new Array<number>(most + 1).fill(0);
  f[0] = Math.exp(-rate);
  for (let n = 1; n <= most; n++) {
    let x = 0;
    for (const [v, q] of mix) if (v <= n) x += v * q * f[n - v];
    f[n] = (rate / n) * x;
    if (n > 2 * mean + 20 && f[n] < 1e-15) break;
  }
  return f;
}
const WEIGHTS = [1 / 6, 2 / 3, 1 / 6] as const;
function spreadOut(mean: number, s: number, mix: ScoreFit["mix"]): number[] {
  if (!(s > 0)) return pointsLeft(mean, mix);
  const most = mostFor(mean * (1 + s), mix);
  const parts = [1 - s, 1, 1 + s].map((x) => pointsLeft(mean * x, mix, most));
  return parts[0].map((_, i) => WEIGHTS[0] * parts[0][i] + WEIGHTS[1] * parts[1][i] + WEIGHTS[2] * parts[2][i]);
}

/** Chances of every ask from the two sides' points still to come. */
export function chances(asks: readonly Ask[], st: Pick<State, "home" | "away">, left: { home: readonly number[]; away: readonly number[] }, extra: ScoreFit["extra"]): number[] {
  const size = 2 * (left.home.length + left.away.length) + st.home + st.away + 40, zero = size >> 1;
  const margin = new Float64Array(size), total = new Float64Array(size);
  for (let h = 0; h < left.home.length; h++) {
    if (left.home[h] < 1e-12) continue;
    for (let a = 0; a < left.away.length; a++) {
      const p = left.home[h] * left.away[a];
      if (p < 1e-14) continue;
      const H = st.home + h, A = st.away + a;
      if (H !== A) {
        margin[zero + H - A] += p;
        total[H + A] += p;
      } else for (const x of extra) {
        margin[zero + x.home - x.away] += p * x.share;
        total[H + A + x.home + x.away] += p * x.share;
      }
    }
  }
  const sum = (m: Float64Array, f: (k: number) => boolean, from: number) => { let s = 0; for (let i = 0; i < m.length; i++) if (m[i] > 0 && f(i - from)) s += m[i]; return s; };
  return asks.map((q) => (q.kind === "total" ? sum(total, (k) => k > q.line, 0) : q.side === "home" ? sum(margin, (k) => k > q.line, zero) : sum(margin, (k) => k < -q.line, zero)));
}

const stretched = (p: number, c: number) => {
  const x = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return 1 / (1 + Math.exp(-c * Math.log(x / (1 - x))));
};

/** Points each side is still expected to score (model 2 and 3). */
export function expectedLeft(league: League, fit: ScoreFit, before: Before, st: State): Before {
  const R = at(fit.minutes, (i) => fit.all[i], st.played);
  const one = (expected: number, own: number, other: number) => {
    const b = leadOf(league, own - other), r = at(fit.minutes, (i) => fit.r[i][b], st.played);
    const m = fit.avg * (expected / fit.avg) ** fit.g;
    const u = fit.K == null ? 1 : (own + fit.K) / (m * (1 - R) + fit.K);
    return r * m * u;
  };
  return { home: one(before.home, st.home, st.away), away: one(before.away, st.away, st.home) };
}

/** 'score-v1': the chance of each ask with the game as it stands. `raw` leaves the stretch out. */
export function scoreChances(league: League, fit: ScoreFit, before: Before, st: State, asks: readonly Ask[], raw = false): number[] {
  const mean = expectedLeft(league, fit, before, st);
  const p = chances(asks, st, { home: spreadOut(mean.home, fit.s, fit.mix), away: spreadOut(mean.away, fit.s, fit.mix) }, fit.extra);
  return raw ? p : p.map((x, i) => stretched(x, fit.stretch[asks[i].kind]));
}
/** Opponent one: the same view at the start of the game, left as it was. */
export const beforeChances = (league: League, fit: ScoreFit, before: Before, asks: readonly Ask[]): number[] => scoreChances(league, fit, before, { played: 0, home: 0, away: 0 }, asks, true);
/** Opponent two: the pace so far carried on for the minutes left. */
export function paceChances(league: League, fit: ScoreFit, before: Before, st: State, asks: readonly Ask[]): number[] {
  const floor = expectedLeft(league, { ...fit, K: null }, before, st), left = REGULATION - st.played;
  const mean = (own: number, least: number) => Math.max(st.played > 0 ? (own / st.played) * left : 0, 0.1 * least);
  return chances(asks, st, { home: pointsLeft(mean(st.home, floor.home), fit.mix), away: pointsLeft(mean(st.away, floor.away), fit.mix) }, fit.extra);
}

/** What came true: true, false, or null for a winner bet on a tied game. */
export function cameTrue(q: Ask, final: { home: number; away: number }): boolean | null {
  const m = final.home - final.away;
  if (q.kind === "total") return final.home + final.away > q.line;
  if (q.kind === "winner" && m === 0) return null;
  return q.side === "home" ? m > q.line : -m > q.line;
}
/** Whether the bet is already decided by the score: only a total can be. */
export const alreadyPast = (q: Ask, st: Pick<State, "home" | "away">): boolean => q.kind === "total" && st.home + st.away > q.line;
export const clip = (p: number): number => Math.min(0.99, Math.max(0.01, p));
export const logLoss = (p: number, y: boolean): number => -Math.log(y ? clip(p) : 1 - clip(p));
