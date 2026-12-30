// rise8: the stocks that have moved like one stock, found from daily closes alone, and whether they rose with it on a day.
// No list of themes is written by hand and none gets a name: the answer is "these stocks moved with it", never why.
// Pure: rows of closes in, row numbers out. Only sessions before the day choose the stocks.
//
// Three things make stocks look like a theme when they are not one, and each is taken out before two stocks are set
// beside each other:
//   the market            a stock's move is read over SPY's;
//   wild small stocks     then over the middle move, that day, of the fifth of stocks that swing as much as it does;
//   one wild day          a move counts for at most three times the stock's own usual swing.
// The industry is not taken out: how many of the like movers share it is counted, and the study asks again without them.
import { middle } from "./rises.ts";

export const THEME = { near: 20, window: 250, least: 100, line: 0.03, clip: 3, fifths: 5, swing: 60, swingLeast: 40, priced: 15, shown: 6, seed: 20261231 } as const;

export type Room = {
  /** Closes, a row a stock, NaN or 0 where there is none; and SPY's. */
  C: ReadonlyArray<ArrayLike<number>>; spy: ArrayLike<number>;
  /** May this stock stand among the like movers, by what was known at the close of a? */
  may: (j: number, a: number) => boolean;
  /** A session whose move may not be read (it touches the held-back years). */
  shut: (t: number) => boolean;
  /** Two rows of one company (share classes) are not two stocks. */
  company: readonly string[]; industry: ReadonlyArray<string | null>;
};
export type Moves = Room & { T: number; /** Moves over SPY and over like swing, in usual swings, cut at three. NaN: not known. A row a stock. */ Z: Float32Array; /** The fifth by swing at the close before; 255: not known. */ fifth: Uint8Array; /** Middle move over SPY of each fifth, a row a session. */ mid: Float64Array };

/** The usual daily swing to each session, from the open sessions among the last 60. */
export function swingsTo(c: ArrayLike<number>, T: number, shut: (t: number) => boolean): Float32Array {
  const out = new Float32Array(T).fill(Number.NaN), r = new Float64Array(T);
  let n = 0, s = 0, q = 0;
  for (let t = 0; t < T; t++) {
    r[t] = t > 0 && c[t] > 0 && c[t - 1] > 0 && !shut(t) ? Math.log(c[t] / c[t - 1]) : Number.NaN;
    if (r[t] === r[t]) { n++; s += r[t]; q += r[t] * r[t]; }
    const o = t - THEME.swing;
    if (o >= 0 && r[o] === r[o]) { n--; s -= r[o]; q -= r[o] * r[o]; }
    if (n >= THEME.swingLeast) out[t] = Math.sqrt(Math.max(0, (q - (s * s) / n) / (n - 1)));
  }
  return out;
}

/** Every stock's moves, made ready once. */
export function movesOf(room: Room): Moves {
  const { C, spy, shut, may } = room, N = C.length, T = spy.length, K = THEME.fifths, swing = C.map((c) => swingsTo(c, T, shut));
  const Z = new Float32Array(N * T).fill(Number.NaN), fifth = new Uint8Array(N * T).fill(255), mid = new Float64Array(T * K).fill(Number.NaN), g = new Float64Array(N);
  for (let t = 1; t < T; t++) {
    const m = spy[t] / spy[t - 1];
    if (shut(t) || !(m > 0)) continue;
    const sw: number[] = [];
    for (let i = 0; i < N; i++) { const v = swing[i][t - 1]; if (v > 0 && may(i, t - 1)) sw.push(v); }
    if (sw.length < K * 10) continue;
    sw.sort((p, q) => p - q);
    const cut = Array.from({ length: K - 1 }, (_, k) => sw[Math.floor(((k + 1) * sw.length) / K)]), of: number[][] = Array.from({ length: K }, () => []);
    for (let i = 0; i < N; i++) {
      const v = swing[i][t - 1], c = C[i];
      g[i] = c[t] > 0 && c[t - 1] > 0 ? c[t] / c[t - 1] / m - 1 : Number.NaN;
      if (!(v > 0)) continue;
      let k = 0; while (k < K - 1 && v >= cut[k]) k++;
      fifth[i * T + t] = k;
      if (g[i] === g[i] && may(i, t - 1)) of[k].push(g[i]);
    }
    for (let k = 0; k < K; k++) if (of[k].length) mid[t * K + k] = middle(of[k].sort((p, q) => p - q));
    for (let i = 0; i < N; i++) { const k = fifth[i * T + t]; if (k < K && g[i] === g[i]) Z[i * T + t] = Math.max(-THEME.clip, Math.min(THEME.clip, (g[i] - mid[t * K + k]) / swing[i][t - 1])); }
  }
  return { ...room, T, Z, fifth, mid };
}

export type Near = { ids: number[]; /** How alike the moves were, -1 to 1, most alike first. */ alike: number[] };
/** The 20 stocks whose moves were most like i's over the 250 sessions to the close of a. Null: too short a history. */
export function nearest(x: Moves, i: number, a: number, leave: (j: number) => boolean = () => false): Near | null {
  const { Z, T } = x, from = Math.max(1, a - THEME.window + 1), at: number[] = [];
  for (let t = from; t <= a; t++) if (Z[i * T + t] === Z[i * T + t]) at.push(t);
  if (at.length < THEME.least) return null;
  const mine = Float64Array.from(at, (t) => Z[i * T + t]), L = at.length, best: Array<[number, number]> = [];
  for (let j = 0; j < x.C.length; j++) {
    if (j === i || x.company[j] === x.company[i] || !x.may(j, a) || leave(j)) continue;
    let n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
    const o = j * T;
    for (let k = 0; k < L; k++) { const q = Z[o + at[k]]; if (q !== q) continue; const p = mine[k]; n++; sx += p; sy += q; xx += p * p; yy += q * q; xy += p * q; }
    if (n < THEME.least) continue;
    const r = (xy - (sx * sy) / n) / Math.sqrt((xx - (sx * sx) / n) * (yy - (sy * sy) / n));
    if (!Number.isFinite(r) || (best.length === THEME.near && r <= best[THEME.near - 1][1])) continue;
    let k = best.length; while (k > 0 && best[k - 1][1] < r) k--;
    best.splice(k, 0, [j, r]); if (best.length > THEME.near) best.pop();
  }
  return best.length < THEME.near ? null : { ids: best.map((b) => b[0]), alike: best.map((b) => b[1]) };
}

export type Rose = { /** Middle move over SPY of those with a price. */ over: number; /** The same, over stocks that swing as much. */ clear: number; priced: number; up: boolean };
/** Did these stocks rise together on session t? Their middle one up 3% over SPY, and 3% over stocks that swing as much. */
export function rose(x: Moves, ids: readonly number[], t: number): Rose | null {
  const K = THEME.fifths, m = x.spy[t] / x.spy[t - 1], g: number[] = [], h: number[] = [];
  for (const j of ids) { const c = x.C[j], k = x.fifth[j * x.T + t]; if (!(c[t] > 0) || !(c[t - 1] > 0) || k >= K) continue; const v = c[t] / c[t - 1] / m - 1; g.push(v); h.push(v - x.mid[t * K + k]); }
  if (g.length < THEME.priced) return null;
  const over = middle(g.sort((p, q) => p - q)), clear = middle(h.sort((p, q) => p - q));
  return { over, clear, priced: g.length, up: over >= THEME.line && clear >= THEME.line };
}

/** 20 stocks by lot that swing as much as i, none of its like movers, its industry or its company: what a lively day alone gives. */
export function byLot(x: Moves, i: number, a: number, not: ReadonlySet<number>, lot: () => number): number[] | null {
  const k = x.fifth[i * x.T + a + 1], pool: number[] = [];
  if (k >= THEME.fifths) return null;
  for (let j = 0; j < x.C.length; j++) if (j !== i && !not.has(j) && x.fifth[j * x.T + a + 1] === k && x.company[j] !== x.company[i] && (x.industry[i] == null || x.industry[j] !== x.industry[i]) && x.may(j, a)) pool.push(j);
  if (pool.length < THEME.near) return null;
  for (let n = 0; n < THEME.near; n++) { const p = n + Math.floor(lot() * (pool.length - n)); [pool[n], pool[p]] = [pool[p], pool[n]]; }
  return pool.slice(0, THEME.near);
}

/** One name for all share classes of a company. */
export const companyOf = (name: string): string => name.replace(/\b(class|common|capital|ordinary|american deposit\w*|depositar\w*|series|ads|adr)\b.*$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type Look = { theme: boolean; over: number; clear: number; /** Like movers of its own industry, of 20. */ kin: number; /** The like movers' middle likeness. */ alike: number; /** The same with its own industry left out; null where that gives no 20. */ outside: boolean | null; /** By lot among stocks that swing as much. */ lot: boolean | null; ids: number[] };
/** Everything the study asks of one stock and one session. Null: cannot be measured. */
export function look(x: Moves, i: number, t: number, lot: () => number): Look | null {
  const n = nearest(x, i, t - 1), r = n && rose(x, n.ids, t);
  if (!n || !r) return null;
  const ind = x.industry[i], out = ind == null ? n : nearest(x, i, t - 1, (j) => x.industry[j] === ind), o = out && rose(x, out.ids, t), by = byLot(x, i, t - 1, new Set(n.ids), lot), b = by && rose(x, by, t);
  return { theme: r.up, over: r.over, clear: r.clear, kin: ind == null ? 0 : n.ids.filter((j) => x.industry[j] === ind).length, alike: middle([...n.alike].sort((p, q) => p - q)), outside: o ? o.up : null, lot: b ? b.up : null, ids: n.ids };
}

/** The registered line: a point or more beyond the other days even at the low end of the range, and twice as common. */
export const clears = (r: { x: number; y: number; from: number }): boolean => r.from >= 0.01 && r.x >= 2 * r.y;
