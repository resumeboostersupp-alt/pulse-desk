// algo29: our own view of a game before it starts, with no price (register 2026-12-30-algo29-score-chance-history, model 1).
// Walked in the order games were played; each figure uses only games finished before. The NFL margin comes from the frozen
// game model and is handed in; the NHL margin and both totals are made here. Pure.
import type { Before, League } from "./score-chance.ts";

export type Played = { id: string; season: number; day: string; home: string; away: string; homePts: number | null; awayPts: number | null };
export const BEFORE = { decay: 0.9, window: 16, prior: 8, last: { NFL: 500, NHL: 1300 }, elo: { start: 1500, k: 8, home: 33, carry: 0.7 }, floor: 0.3 } as const;
export type BeforeFit = { /** weight of the two teams' totals */ w: number; /** NHL: margin = home + gap x Elo gap / 100 */ home?: number; gap?: number };
export type Walked = { id: string; season: number; L: number; dev: number; eloGap: number };
/** What the walk knows after its last game: enough to go on from. */
export type Walk = { season: number; totals: number[]; teams: Record<string, number[]>; elo: Record<string, number> };
export const emptyWalk = (): Walk => ({ season: -1, totals: [], teams: {}, elo: {} });

/** A team that moved keeps its games and rating. */
const MOVED: Record<string, string> = { ATL: "WPG", PHX: "UTA", ARI: "UTA", STL: "LA", SD: "LAC", OAK: "LV" };
export const teamKey = (league: League, t: string): string => (league === "NHL" ? (t === "STL" ? t : (MOVED[t] ?? t)) : t === "ARI" || t === "ATL" ? t : (MOVED[t] ?? t));

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function teamTotal(list: readonly number[] | undefined, L: number): number {
  let top = BEFORE.prior * L, under: number = BEFORE.prior;
  const xs = list ?? [];
  for (let i = 0; i < xs.length; i++) {
    const weight = BEFORE.decay ** i;
    top += weight * xs[xs.length - 1 - i];
    under += weight;
  }
  return top / under;
}

/** The figures before one game, from what the walk knows; null until the league has 100 games. */
export function look(league: League, w: Walk, g: Pick<Played, "id" | "season" | "home" | "away">): Walked | null {
  if (w.totals.length < 100) return null;
  const L = mean(w.totals), H = teamKey(league, g.home), A = teamKey(league, g.away);
  const rating = (t: string) => {
    const r = w.elo[t] ?? BEFORE.elo.start;
    return w.season !== -1 && g.season !== w.season ? BEFORE.elo.start + BEFORE.elo.carry * (r - BEFORE.elo.start) : r;
  };
  return { id: g.id, season: g.season, L, dev: teamTotal(w.teams[H], L) - L + teamTotal(w.teams[A], L) - L, eloGap: rating(H) - rating(A) };
}

/** Takes one finished game into the walk. */
export function take(league: League, w: Walk, g: Played): void {
  if (g.homePts == null || g.awayPts == null) return;
  if (g.season !== w.season) {
    if (w.season !== -1) for (const t of Object.keys(w.elo)) w.elo[t] = BEFORE.elo.start + BEFORE.elo.carry * (w.elo[t] - BEFORE.elo.start);
    w.season = g.season;
  }
  const H = teamKey(league, g.home), A = teamKey(league, g.away), total = g.homePts + g.awayPts, E = BEFORE.elo;
  const rh = w.elo[H] ?? E.start, ra = w.elo[A] ?? E.start;
  const won = g.homePts > g.awayPts ? 1 : g.homePts < g.awayPts ? 0 : 0.5, shift = E.k * (won - 1 / (1 + 10 ** (-(rh - ra + E.home) / 400)));
  w.elo[H] = rh + shift;
  w.elo[A] = ra - shift;
  w.totals.push(total);
  if (w.totals.length > BEFORE.last[league]) w.totals.shift();
  for (const t of [H, A]) w.teams[t] = [...(w.teams[t] ?? []), total].slice(-BEFORE.window);
}

/** Each side's expected points. `margin`: the NFL model's; the NHL's own when left out. */
export function expected(x: Walked, fit: BeforeFit, margin?: number): Before {
  const total = x.L + fit.w * x.dev, m = margin ?? (fit.home ?? 0) + (fit.gap ?? 0) * (x.eloGap / 100), least = (BEFORE.floor * x.L) / 2;
  return { home: Math.max(least, (total + m) / 2), away: Math.max(least, (total - m) / 2) };
}
