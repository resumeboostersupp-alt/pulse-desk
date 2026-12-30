// rise5 item 24 (2026-12-30-rise5-sector-waves): one stock of an industry jumps or drops on its results or company news:
// do the others follow after the next price one could get? Pure: sessions and closes in, waves and followers out. Nothing
// after the close of session z is read to choose a wave, a follower, a like stock or a group. Prices: buytest/bench.ts.
import type { Results } from "./after.ts";
import * as L from "./like.ts";

export const WAVE = { jump: 0.1, big: 0.2, heavier: 3, still: 0.01, moved: 0.03, few: 15, again: 5, least: 3, horizons: [1, 5, 20], half: "2019-01-01", calls: 500, days: 100, q: 0.05 } as const;
export type Way = 1 | -1;
/** One stock's jump: `base` the last close before its news, `z` the close by which everybody had seen what the news did. */
export type Leader = { i: number; base: number; z: number; move: number; cause: "results" | "news" };
export type Wave = { z: number; base: number; industry: string; way: Way; leaders: Leader[]; size: number; again: boolean };

/** Session by whose close the market had answered: one later where only the calendar day is held, not the hour. */
export const answered = (x: Results): number => x.base + (x.from === "calendar" ? 2 : 1);
/** Growth of a stock over SPY's between two closes, less one. */
export const overSpy = (c: ArrayLike<number>, spy: ArrayLike<number>, a: number, t: number): number => c[t] / c[a] / (spy[t] / spy[a]) - 1;

/** The jumps of one stock: results first; news within a session of results is the results' own. */
export function leadersOf(b: L.Board, spy: ArrayLike<number>, i: number, results: readonly Results[], news: readonly number[]): Leader[] {
  const out: Leader[] = [], add = (base: number, z: number, cause: Leader["cause"]) => {
    if (base < 0 || z >= b.days.length || !L.tradeable(b, i, base) || out.some((x) => x.z === z)) return;
    const move = overSpy(b.C[i], spy, base, z);
    if (Math.abs(move) >= WAVE.jump) out.push({ i, base, z, move, cause });
  };
  for (const r of results) add(r.base, answered(r), "results");
  for (const e of new Set(news)) if (!results.some((r) => Math.abs(answered(r) - e) <= 1)) add(e - 1, e, "news");
  return out;
}

/** Leaders of one industry on one session are one wave; an industry with a jump and a drop that session is in none. */
export function wavesOf(b: L.Board, industry: ReadonlyArray<string | null>, leaders: readonly Leader[], count: (why: string) => void = () => {}): Wave[] {
  const cell = new Map<string, Leader[]>();
  for (const x of leaders) { const s = industry[x.i]; if (!s) { count("industry not known"); continue; } const k = `${x.z}|${s}`; cell.set(k, [...(cell.get(k) ?? []), x]); }
  const byIndustry = new Map<string, number[]>();
  industry.forEach((s, i) => { if (s) byIndustry.set(s, [...(byIndustry.get(s) ?? []), i]); });
  const out: Wave[] = [];
  for (const [k, x] of cell) {
    const cut = k.indexOf("|"), z = Number(k.slice(0, cut)), s = k.slice(cut + 1), way: Way = x[0].move > 0 ? 1 : -1;
    if (x.some((y) => y.move * way < 0)) { count("a jump and a drop the same day"); continue; }
    const all = byIndustry.get(s) as number[], ids = new Set(x.map((y) => y.i));
    const again = leaders.some((y) => !ids.has(y.i) && industry[y.i] === s && y.move * way > 0 && y.z < z && y.z >= z - WAVE.again);
    out.push({ z, base: Math.min(...x.map((y) => y.base)), industry: s, way, leaders: x, size: all.filter((j) => L.tradeable(b, j, z)).length, again });
  }
  return out.sort((p, q) => p.z - q.z || (p.industry < q.industry ? -1 : 1));
}

export type Follower = { j: number; own: number; heavier: number };
/** The others of the industry one could trade at the close of z with no news of their own by then. `quiet(j, from, to)`. */
export function followersOf(b: L.Board, spy: ArrayLike<number>, industry: ReadonlyArray<string | null>, w: Wave, quiet: (j: number, from: number, to: number) => boolean): Follower[] {
  const ids = new Set(w.leaders.map((y) => y.i)), top = Math.max(...w.leaders.map((y) => b.D[y.i][y.base])), out: Follower[] = [];
  for (let j = 0; j < b.C.length; j++) {
    if (industry[j] !== w.industry || ids.has(j) || !L.tradeable(b, j, w.z) || !quiet(j, w.base, w.z)) continue;
    const own = overSpy(b.C[j], spy, w.base, w.z);
    if (Number.isFinite(own)) out.push({ j, own, heavier: top / b.D[j][w.z] });
  }
  return out;
}

export type Facts = { way: Way; jump: number; own: number; heavier: number; size: number; again: boolean };
/** The groups named in the entry, and no other. */
export const GROUPS: ReadonlyArray<{ id: string; what: string; in: (f: Facts) => boolean }> = [
  { id: "all", what: "All others of the industry", in: () => true },
  { id: "big", what: "After a move of 20% or more", in: (f) => Math.abs(f.jump) >= WAVE.big },
  { id: "heavier", what: "The first stock trades three times as much or more", in: (f) => f.heavier >= WAVE.heavier },
  { id: "still", what: "Had not moved with it (less than 1%)", in: (f) => Math.abs(f.own) < WAVE.still },
  { id: "moved", what: "Had already moved 3% or more the same way", in: (f) => f.own * f.way >= WAVE.moved },
  { id: "few", what: "Small industry (15 stocks or fewer)", in: (f) => f.size <= WAVE.few },
  { id: "again", what: "A second stock moved the same way within five sessions", in: (f) => f.again },
];

export type Half = { calls: number; days: number; overLike: number; overSpy: number };
export type Word = "holds up as a rise" | "holds up as a fall" | "too few to tell" | "did not hold up";
/** The registered line. `buy` means are after costs, `stay` before them. */
export function wordOf(buy: { p: number; halves: Half[] }, stay: { p: number; halves: Half[] }): Word {
  if (buy.halves.some((h) => h.calls < WAVE.calls || h.days < WAVE.days)) return "too few to tell";
  if (buy.p <= WAVE.q && buy.halves.every((h) => h.overLike > 0 && h.overSpy > 0)) return "holds up as a rise";
  if (stay.p <= WAVE.q && stay.halves.every((h) => h.overLike < 0 && h.overSpy < 0)) return "holds up as a fall";
  return "did not hold up";
}
