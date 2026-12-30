// rise1 item c: the list of big rises, exactly as registered (2026-12-30-rise1-big-rises-list). Pure: closes in, rises
// out. Nothing after the day a rise is listed is used, except that a split or a hole within two sessions of it marks the
// window as unsafe. Rises that touch the held-back years (2026-12-30-rise1-held-back-years) leave here as one number a
// window and nothing else.
import { windowDoubt, type Doubt } from "./bars.ts";

export const WINDOWS = [1, 21, 63, 252, 756] as const;
export type Window = (typeof WINDOWS)[number];
export const LINE: Readonly<Record<Window, number>> = { 1: 0.15, 21: 0.4, 63: 0.75, 252: 1.5, 756: 3 };
export const HELD_BACK = { from: "2023-01-01", to: "2024-12-31" } as const;
export const START = { price: 5, dollars: 1e6, usual: 20, least: 15 } as const;
export const PRESENT = 0.9;
export const PEERS = 20;
const BANDS = { main: [10, 20, 50], small: [1, 5] } as const;

export type Stock = { s: string; sector: string | null; d: string[]; c: number[]; traded: number[]; vol: Array<number | null>; doubts: Doubt[] };
export type List = "main" | "small";
export type Rise = { s: string; w: Window; from: string; to: string; gain: number; spy: number; matched: number; overSpy: number; overMatched: number; peers: number; banded: boolean; price: number; dollars: number | null; sector: string | null };
export type Counts = { rises: number; overSpyLine: number; noMatch: number; suspect: Record<string, number>; heldBack: number };
export type Result = { rises: Record<List, Rise[]>; counts: Record<List, Record<string, Counts>>; suspects: Record<List, Array<{ s: string; w: Window; from: string; to: string; why: string }>> };

const bandOf = (list: List, price: number): number => { let k = 0; for (const x of BANDS[list]) if (price >= x) k++; return k; };
export const touchesHeldBack = (from: string, to: string): boolean => from <= HELD_BACK.to && to >= HELD_BACK.from;
/** The middle value; of an even count, the mean of the two in the middle. */
export function middle(sorted: ArrayLike<number>): number { const n = sorted.length, m = n >> 1; return n % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2; }

/** The middle dollar volume of the 20 sessions ending each session; NaN where fewer than 15 of them traded. */
export function usualDollars(c: Float64Array, v: Float64Array): Float64Array {
  const out = new Float64Array(c.length).fill(Number.NaN);
  for (let t = 0; t < c.length; t++) {
    const x: number[] = [];
    for (let i = Math.max(0, t - START.usual + 1); i <= t; i++) { const y = c[i] * v[i]; if (y > 0) x.push(y); }
    if (x.length >= START.least) out[t] = middle(x.sort((a, b) => a - b));
  }
  return out;
}

/** Stocks laid on one calendar, a row of numbers each, so the days' own text need not stay in memory. */
export type Laid = { days: string[]; C: Float64Array[]; P: Float64Array[]; D: Float64Array[]; have: Int32Array[]; who: Array<Pick<Stock, "s" | "sector" | "doubts">> };
export const laid = (days: string[]): Laid => ({ days, C: [], P: [], D: [], have: [], who: [] });
export function lay(x: Laid, at: ReadonlyMap<string, number>, s: Stock): void {
  const T = x.days.length;
  const c = new Float64Array(T).fill(Number.NaN), p = new Float64Array(T).fill(Number.NaN), v = new Float64Array(T).fill(Number.NaN), h = new Int32Array(T + 1);
  s.d.forEach((d, i) => { const t = at.get(d); if (t !== undefined) { c[t] = s.c[i]; p[t] = s.traded[i]; v[t] = s.vol[i] ?? Number.NaN; } });
  for (let t = 0; t < T; t++) h[t + 1] = h[t] + (c[t] > 0 ? 1 : 0);
  x.C.push(c); x.P.push(p); x.D.push(usualDollars(c, v)); x.have.push(h); x.who.push({ s: s.s, sector: s.sector, doubts: s.doubts });
}

export function findRises(spy: { d: string[]; c: number[] }, stocks: readonly Stock[], log: (m: string) => void = () => {}): Result {
  const at = new Map(spy.d.map((d, i) => [d, i])), x = laid(spy.d);
  for (const s of stocks) lay(x, at, s);
  return risesIn(spy, x, log);
}

/** The registered search. A day without a SPY close (NaN) starts and ends no window. */
export function risesIn(spy: { d: string[]; c: ArrayLike<number> }, x: Laid, log: (m: string) => void = () => {}): Result {
  const { C, P, D, have, who: stocks } = x, T = spy.d.length, N = stocks.length;
  const blank = (): Counts => ({ rises: 0, overSpyLine: 0, noMatch: 0, suspect: {}, heldBack: 0 });
  const per = () => Object.fromEntries(WINDOWS.map((w) => [w, blank()])) as Record<string, Counts>;
  const out: Result = { rises: { main: [], small: [] }, counts: { main: per(), small: per() }, suspects: { main: [], small: [] } };
  const third = new Int8Array(N), band = new Int8Array(N), g = new Float64Array(N);
  for (const w of WINDOWS) {
    const line = LINE[w], next = { main: new Int32Array(N), small: new Int32Array(N) }, nextSpy = { main: new Int32Array(N), small: new Int32Array(N) };
    for (let t = w; t < T; t++) {
      const a = t - w, sp = spy.c[t] / spy.c[a];
      if (!(sp > 0)) continue;
      const who: Record<List, number[]> = { main: [], small: [] };
      for (let i = 0; i < N; i++) {
        const c0 = C[i][a], c1 = C[i][t];
        if (!(c0 > 0) || !(c1 > 0)) continue;
        if (w > 1 && have[i][t] - have[i][a + 1] < PRESENT * (w - 1)) continue;
        g[i] = c1 / c0;
        who[P[i][a] >= START.price && D[i][a] >= START.dollars ? "main" : "small"].push(i);
      }
      for (const list of ["main", "small"] as const) {
        const ids = who[list], n = next[list], ns = nextSpy[list], hot = ids.filter((i) => g[i] / sp - 1 >= line);
        if (!hot.length) continue;
        const dv = (i: number) => (D[i][a] > 0 ? D[i][a] : 0);
        const sorted = ids.map(dv).sort((x, y) => x - y), lo = sorted[Math.floor(sorted.length / 3)], hi = sorted[Math.floor((2 * sorted.length) / 3)];
        for (const i of ids) { third[i] = dv(i) < lo ? 0 : dv(i) < hi ? 1 : 2; band[i] = bandOf(list, P[i][a]); }
        const cells = new Map<number, Float64Array>();
        const cell = (th: number, b: number) => {
          const k = th * 10 + b;
          let x = cells.get(k);
          if (!x) { x = Float64Array.from(ids.filter((i) => third[i] === th && (b === 9 || band[i] === b)), (i) => g[i]).sort(); cells.set(k, x); }
          return x;
        };
        for (const i of hot) {
          const from = spy.d[a], to = spy.d[t], ct = out.counts[list][w];
          if (t >= ns[i]) { ns[i] = t + w; if (!touchesHeldBack(from, to)) ct.overSpyLine++; }
          if (t < n[i]) continue;
          let banded = true, peers = cell(third[i], band[i]);
          if (peers.length - 1 < PEERS) { banded = false; peers = cell(third[i], 9); }
          if (peers.length - 1 < PEERS) { n[i] = t + w; if (!touchesHeldBack(from, to)) ct.noMatch++; continue; }
          // the middle of the others: this stock's own gain taken out once
          const k = peers.indexOf(g[i]), rest = new Float64Array(peers.length - 1);
          rest.set(peers.subarray(0, k)); rest.set(peers.subarray(k + 1), k);
          const m = middle(rest);
          if (g[i] / m - 1 < line) continue;
          n[i] = t + w;
          const why = windowDoubt(stocks[i], from, to);
          if (touchesHeldBack(from, to)) { if (!why) ct.heldBack++; continue; }
          if (why) { ct.suspect[why] = (ct.suspect[why] ?? 0) + 1; out.suspects[list].push({ s: stocks[i].s, w, from, to, why }); continue; }
          ct.rises++;
          out.rises[list].push({ s: stocks[i].s, w, from, to, gain: g[i] - 1, spy: sp - 1, matched: m - 1, overSpy: g[i] / sp - 1, overMatched: g[i] / m - 1, peers: rest.length, banded, price: P[i][a], dollars: D[i][a] > 0 ? D[i][a] : null, sector: stocks[i].sector });
        }
      }
    }
    log(`${w} sessions: ${out.counts.main[w].rises} rises, ${out.counts.small[w].rises} of smaller names`);
  }
  return out;
}

export const sizeOf = (dollars: number | null): string => (dollars == null || dollars < 1e6 ? "under $1M" : dollars < 1e7 ? "$1M-10M" : dollars < 1e8 ? "$10M-100M" : "over $100M");
/** Rises by window and one other thing. */
export function tableBy(rises: readonly Rise[], key: (r: Rise) => string): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const r of rises) { const row = (out[key(r)] ??= {}); row[r.w] = (row[r.w] ?? 0) + 1; }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}
