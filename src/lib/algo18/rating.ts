// algo18: a men's college basketball rating of our own, made only from who won. Register
// 2026-12-29-algo18-own-college-rating-history. Pure: no database, no network, no price. research/algo18/study.mjs reads the
// rows in Actions and calls this; nothing on the site does.
import { clustered } from "../bet-verdict.ts";
import { studentCdf } from "../bp7/sequential.ts";
import { easternDay, parseKalshiGame } from "../sports-slate.ts";

export const RATING = {
  registerId: "2026-12-29-algo18-own-college-rating-history", version: "own-elo-v1", league: "NCAAMB",
  firstDay: "2026-11-30", lastDay: "2026-12-28", start: 1500, scale: 400, cutHour: 10, setShare: 0.6,
  H: [0, 25, 50, 75, 100, 125, 150], K: [10, 20, 40, 60, 80, 120, 160],
  minKnown: 2, minGames: 150, minDays: 8, alpha: 0.05,
} as const;

export type ResultRow = { id: string; yes: boolean | null; checkedAt: number | null };
/** `known` is when both sides' results were stored. */
export type Game = { event: string; day: string; away: string; home: string; homeWon: boolean; known: number };
export type Left = { notTwoSides: number; notSettled: number; notOneWinner: number; codesDoNotFit: number; noTime: number };

/** Games with exactly two settled sides, one winner, and the two codes making up the ticker's pair: away first, then home. */
export function gamesOf(rows: readonly ResultRow[]): { games: Game[]; left: Left } {
  const by = new Map<string, Array<ResultRow & { day: string; pair: string; code: string }>>();
  for (const r of rows) {
    const g = parseKalshiGame(r.id);
    if (!g || g.league !== RATING.league || g.day < RATING.firstDay || g.day > RATING.lastDay) continue;
    const event = r.id.slice(0, r.id.lastIndexOf("-"));
    by.set(event, [...(by.get(event) ?? []), { ...r, ...g }]);
  }
  const left: Left = { notTwoSides: 0, notSettled: 0, notOneWinner: 0, codesDoNotFit: 0, noTime: 0 };
  const games: Game[] = [];
  for (const [event, s] of by) {
    if (s.length !== 2) { left.notTwoSides += 1; continue; }
    if (s.some((x) => x.yes == null)) { left.notSettled += 1; continue; }
    if (s[0].yes === s[1].yes) { left.notOneWinner += 1; continue; }
    const [a, b] = s;
    const away = a.pair === a.code + b.code ? a : a.pair === b.code + a.code ? b : null;
    if (!away || a.code === b.code) { left.codesDoNotFit += 1; continue; }
    if (a.checkedAt == null || b.checkedAt == null) { left.noTime += 1; continue; }
    const home = away === a ? b : a;
    games.push({ event, day: a.day, away: away.code, home: home.code, homeWon: home.yes === true, known: Math.max(a.checkedAt, b.checkedAt) });
  }
  games.sort((x, y) => (x.day === y.day ? (x.event < y.event ? -1 : 1) : x.day < y.day ? -1 : 1));
  return { games, left };
}

/** 10:00 US Eastern on a day. */
export function cutOf(day: string): number {
  const t = [4, 5].map((h) => Date.parse(`${day}T0${h}:00:00Z`)).find((x) => easternDay(x) === day && easternDay(x - 1) !== day);
  if (t == null) throw new Error(`no start for ${day}`);
  return t + RATING.cutHour * 3_600_000;
}

const chanceOf = (home: number, away: number, H: number) => 1 / (1 + 10 ** (-(home - away + H) / RATING.scale));

/** The home chance of every game from the games known before its day's cut, and how many of those each team had (the fewer). */
export function walkRatings(games: readonly Game[], K: number, H: number): Array<{ p: number; known: number }> {
  const cache = new Map<string, { r: Map<string, number>; n: Map<string, number> }>();
  const at = (day: string) => {
    const was = cache.get(day);
    if (was) return was;
    const cut = cutOf(day), r = new Map<string, number>(), n = new Map<string, number>();
    for (const g of games) {
      if (g.day >= day || g.known >= cut) continue;
      const h = r.get(g.home) ?? RATING.start, a = r.get(g.away) ?? RATING.start;
      const move = K * ((g.homeWon ? 1 : 0) - chanceOf(h, a, H));
      r.set(g.home, h + move); r.set(g.away, a - move);
      n.set(g.home, (n.get(g.home) ?? 0) + 1); n.set(g.away, (n.get(g.away) ?? 0) + 1);
    }
    cache.set(day, { r, n });
    return { r, n };
  };
  return games.map((g) => {
    const { r, n } = at(g.day);
    return { p: chanceOf(r.get(g.home) ?? RATING.start, r.get(g.away) ?? RATING.start, H), known: Math.min(n.get(g.home) ?? 0, n.get(g.away) ?? 0) };
  });
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
export const logLoss = (p: number, won: boolean) => -Math.log(won ? p : 1 - p);
const brier = (p: number, won: boolean) => (p - (won ? 1 : 0)) ** 2;

/** Ours against the flat chance on the same games. */
function compare(games: readonly Game[], ours: readonly number[], flat: number) {
  const x = games.map((g, i) => ({ cluster: g.day, x: logLoss(flat, g.homeWon) - logLoss(ours[i], g.homeWon) }));
  const c = clustered(x);
  return {
    games: games.length, days: c.clusters,
    logLoss: { ours: mean(games.map((g, i) => logLoss(ours[i], g.homeWon))), flat: mean(games.map((g) => logLoss(flat, g.homeWon))) },
    brier: { ours: mean(games.map((g, i) => brier(ours[i], g.homeWon))), flat: mean(games.map((g) => brier(flat, g.homeWon))) },
    namedWinner: { ours: mean(games.map((g, i) => (ours[i] >= 0.5 === g.homeWon ? 1 : 0))), flat: mean(games.map((g) => (flat >= 0.5 === g.homeWon ? 1 : 0))) },
    gain: c.mean, se: c.se, t: c.t, p: c.t == null ? 1 : 1 - studentCdf(c.t, c.clusters - 1),
  };
}

/** SET and CHECK by day, and the CHECK games that count. No winner is looked at here. */
export function splitOf(games: readonly Game[]) {
  const days = [...new Set(games.map((g) => g.day))].sort();
  const setDays = new Set(days.slice(0, Math.floor(days.length * RATING.setShare)));
  const known = walkRatings(games, RATING.K[0], RATING.H[0]).map((w) => w.known); // the count does not depend on K or H
  const inSet = games.map((g) => setDays.has(g.day));
  const counts = games.map((_, i) => !inSet[i] && known[i] >= RATING.minKnown);
  const checkDays = new Set(games.filter((_, i) => counts[i]).map((g) => g.day)).size;
  const n = counts.filter(Boolean).length;
  return { days, setDays: setDays.size, inSet, counts, checkGames: n, checkDays, open: n >= RATING.minGames && checkDays >= RATING.minDays };
}

/** The one reading of part B. */
export function readRating(games: readonly Game[]) {
  const s = splitOf(games);
  const shape = { games: games.length, days: s.days.length, firstDay: s.days[0] ?? null, lastDay: s.days.at(-1) ?? null, setGames: s.inSet.filter(Boolean).length, setDays: s.setDays, checkGamesAll: s.inSet.filter((x) => !x).length, checkGames: s.checkGames, checkDays: s.checkDays };
  if (!s.open) return { word: "TOO FEW TO TELL" as const, ...shape };
  const set = games.filter((_, i) => s.inSet[i]);
  const flat = mean(set.map((g) => (g.homeWon ? 1 : 0)))!;
  let best: { K: number; H: number; loss: number } | null = null;
  for (const K of RATING.K) for (const H of RATING.H) {
    const w = walkRatings(set, K, H);
    const loss = mean(set.map((g, i) => logLoss(w[i].p, g.homeWon)))!;
    if (!best || loss < best.loss - 1e-12) best = { K, H, loss };
  }
  const { K, H } = best!;
  const p = walkRatings(games, K, H).map((w) => w.p);
  const on = (keep: (i: number) => boolean) => compare(games.filter((_, i) => keep(i)), p.filter((_, i) => keep(i)), flat);
  const check = on((i) => s.counts[i]);
  return {
    word: (check.gain ?? 0) > 0 && check.p < RATING.alpha ? ("HOLDS" as const) : ("DOES NOT HOLD" as const), ...shape,
    K, H, atEndOfList: { K: K === RATING.K[0] || K === RATING.K.at(-1), H: H === RATING.H[0] || H === RATING.H.at(-1) }, flat,
    check, set: on((i) => s.inSet[i]), everyCheckGame: on((i) => !s.inSet[i]),
  };
}
