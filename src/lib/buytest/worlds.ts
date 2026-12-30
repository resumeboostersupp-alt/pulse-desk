// buytest2: made-up worlds for the bench's own check, and the form in which a world is handed to the second program. Pure.
import { addDays, isSession, sessionCloseMs } from "../nyse-calendar.ts";
import type { Call, Kind, Name, Note, Strategy, World } from "./bench.ts";

/** A small generator with a stated seed, so every run can be made again. */
export function lots(seed: number) {
  let a = seed >>> 0, spare: number | null = null;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = (): number => { if (spare != null) { const s = spare; spare = null; return s; } const r = Math.sqrt(-2 * Math.log(1 - u())), z = 2 * Math.PI * u(); spare = r * Math.sin(z); return r * Math.cos(z); };
  /** Student's t with 4 degrees, scaled to a spread of 1. */
  const wild = (): number => { const s = normal() ** 2 + normal() ** 2 + normal() ** 2 + normal() ** 2; return normal() / Math.sqrt(s / 4) / Math.SQRT2; };
  return { u, normal, wild, int: (n: number) => Math.floor(u() * n) };
}

const calendars = new Map<string, { days: string[]; open: Float64Array; close: Float64Array }>();
/** `n` sessions of the real calendar from a day on, with the moments of each open and close. */
export function calendar(from: string, n: number) {
  const key = `${from} ${n}`;
  let c = calendars.get(key);
  if (!c) {
    const days: string[] = [];
    for (let d = from; days.length < n; d = addDays(d, 1)) if (isSession(d)) days.push(d);
    calendars.set(key, (c = stamps(days)));
  }
  return c;
}
/** The open is six and a half hours before a full close and three and a half before an early one. */
export function stamps(days: string[]) {
  const close = Float64Array.from(days, (d) => sessionCloseMs(d) ?? Date.parse(`${d}T21:00:00Z`)), early = (d: string, z: number) => z - Date.parse(`${d}T00:00:00Z`) < 19 * 3_600_000;
  return { days, close, open: Float64Array.from(days, (d, i) => close[i] - (early(d, close[i]) ? 3.5 : 6.5) * 3_600_000) };
}
export const blank = (n: number, kind: Kind = "stock", sector: string | null = "Tech"): Name => {
  const f = () => new Float64Array(n).fill(Number.NaN);
  return { kind, basis: "price", sector, o: f(), h: f(), l: f(), c: f(), traded: f(), vol: f(), doubts: [], divs: null, ended: false, takeover: null };
};
/** A name from plain opens and closes; high and low lie on them, a million shares a day unless told. */
export function made(o: readonly number[], c: readonly number[], x: Partial<Name> & { shares?: number } = {}): Name {
  const n = blank(c.length), { shares = 1e6, ...rest } = x;
  c.forEach((z, i) => { if (!(z > 0)) return; n.o[i] = o[i]; n.c[i] = z; n.h[i] = Math.max(o[i] || z, z); n.l[i] = Math.min(o[i] || z, z); n.traded[i] = z; n.vol[i] = shares; });
  return { ...n, ...rest };
}

export type Plan = { seed: number; sessions: number; lead: number; free?: boolean };
export const MARKED = { stocks: 80, take: 10, every: 5, hold: 20, before: 25 } as const;
/** The registered world (2026-12-30-buytest2-bench-check): returns the world, the marks and the sessions decided on. */
export function markedWorld(x: Plan): { world: World; notes: Note[]; sessions: number[] } {
  const r = lots(x.seed), T = MARKED.before + x.sessions + MARKED.hold + 2, cal = calendar("2015-01-02", T), N = MARKED.stocks;
  const add = new Float64Array(N * T), free = new Int32Array(N), notes: Note[] = [], sessions: number[] = [];
  const extra = x.free ? 0 : (x.lead + 0.005) / MARKED.hold;
  for (let t = MARKED.before; t < MARKED.before + x.sessions; t += MARKED.every) {
    sessions.push(t);
    const can = Array.from({ length: N }, (_, i) => i).filter((i) => free[i] <= t);
    for (let k = 0; k < MARKED.take; k++) {
      const i = can.splice(r.int(can.length), 1)[0];
      free[i] = t + MARKED.hold + 1;
      notes.push({ at: cal.close[t], name: `S${i}`, what: "marked" });
      for (let s = t + 1; s <= t + MARKED.hold; s++) add[i * T + s] = extra;
    }
  }
  const night = new Float64Array(T), day = new Float64Array(T);
  for (let t = 0; t < T; t++) { night[t] = 0.005 * r.normal(); day[t] = 0.0003 + Math.sqrt(0.01 ** 2 - 0.005 ** 2) * r.normal(); }
  const shared = Float64Array.from({ length: T }, () => 0.005 * r.normal()), names = new Map<string, Name>(), own = 0.02 / Math.SQRT2;
  const lay = (s: string, up: (t: number) => number, on: (t: number) => number) => {
    const n = blank(T, "stock", null); let p = 50;
    for (let t = 0; t < T; t++) { n.o[t] = p * (1 + up(t)); p = n.c[t] = n.o[t] * (1 + on(t)); n.h[t] = Math.max(n.o[t], p); n.l[t] = Math.min(n.o[t], p); n.vol[t] = 5e7 / p; }
    // the price of the day is held at $50, as registered: it decides the cost and nothing else here
    n.traded.fill(50);
    names.set(s, n);
  };
  lay("SPY", (t) => night[t], (t) => day[t]);
  for (let i = 0; i < N; i++) lay(`S${i}`, (t) => night[t] + own * r.wild(), (t) => day[t] + shared[t] + own * r.wild() + add[i * T + t]);
  return { world: { ...cal, asOf: T - 1, spy: "SPY", cash: null, names }, notes, sessions };
}
/** Buys what is marked today and nothing else. */
export const buyMarked: Strategy = (v) => v.notes.slice(-MARKED.take).filter((q) => q.what === "marked").map((q) => ({ name: q.name, hold: MARKED.hold }));

/** A small world full of trouble: halts, ended names, stored splits, dividends, stops, doubts and calls that must be refused. */
export function roughWorld(seed: number): { world: World; calls: Call[] } {
  const r = lots(seed), T = 170, cal = calendar(["2019-10-01", "2021-05-03", "2025-02-03"][seed % 3], T), names = new Map<string, Name>(), asOf = T - 1 - r.int(8);
  const basis = seed % 7 === 0 ? "dividends in" : "price";
  for (let i = 0; i < 26; i++) {
    const spy = i === 0, n = blank(T, spy ? "fund" : i === 24 ? "fund-other" : i === 25 ? "fund" : "stock", spy ? null : ["Tech", "Health", "Oil"][i % 3]);
    n.basis = !spy && r.u() < 0.04 ? "dividends in" : basis;
    const from = !spy && r.u() < 0.1 ? 40 + r.int(60) : 0, to = !spy && r.u() < 0.15 ? 70 + r.int(80) : T, splitAt = !spy && r.u() < 0.2 ? 30 + r.int(120) : 0, f = r.u() < 0.5 ? 4 : 0.1;
    let p = spy ? 300 : 3 + 60 * r.u() ** 2, halt = 0;
    const shares = spy ? 1e8 : 10 ** (3.5 + 4 * r.u()), swing = spy ? 0.01 : 0.01 + 0.03 * r.u();
    for (let t = 0; t < T; t++) {
      const o = p * (1 + swing * 0.7 * r.wild()), c = Math.max(0.05, o * (1 + swing * r.wild()));
      p = c;
      if (halt === 0 && !spy && r.u() < 0.01) halt = 1 + r.int(9);
      if (halt > 0) { halt--; continue; }
      if (t < from || t >= to || (spy && r.u() < 0.004)) continue;
      n.c[t] = c; n.o[t] = r.u() < 0.03 ? Number.NaN : o; n.h[t] = r.u() < 0.03 ? Number.NaN : Math.max(o, c) * (1 + 0.5 * swing * r.u()); n.l[t] = r.u() < 0.03 ? Number.NaN : Math.min(o, c) * (1 - 0.5 * swing * r.u());
      n.traded[t] = t < splitAt ? c * f : c;
      n.vol[t] = r.u() < 0.02 ? Number.NaN : shares * (0.5 + r.u());
    }
    if (r.u() < 0.08) n.doubts = [[20 + r.int(140), ["hole", "split-size step", "step without trading"][r.int(3)]]];
    if (spy || r.u() < 0.6) { const d: Array<[number, number]> = []; for (let t = 10 + r.int(40); t < T; t += 21 + r.int(42)) d.push([t, p * 0.01 * r.u()]); n.divs = d; }
    if (to < T) { n.ended = r.u() < 0.7; if (r.u() < 0.4) n.takeover = p * (0.5 + r.u()); }
    names.set(spy ? "SPY" : `N${String(i).padStart(2, "0")}`, n);
  }
  const calls: Call[] = [];
  for (let i = 0; i < 60; i++) {
    const a = Math.min(8 + 5 * r.int(31), T - 1), late = [0, 2, 7, 17.4, 17.9, 40][r.int(6)] * 3_600_000, seenAt = cal.close[a] + late;
    const x: Call = { id: `c${i}`, name: r.u() < 0.02 ? "GONE" : `N${String(1 + r.int(25)).padStart(2, "0")}`, seenAt, hold: [1, 2, 5, 20, 20, 60, 70][r.int(7)] };
    if (r.u() < 0.4) x.stop = [0.05, 0.1][r.int(2)];
    if (r.u() < 0.3) x.target = [0.08, 0.2][r.int(2)];
    if (r.u() < 0.03) x.writtenAt = seenAt + 60_000;
    if (r.u() < 0.05) x.asks = { t: Math.min(T - 1, a + r.int(3)), at: r.u() < 0.5 ? "open" : "close" };
    if (r.u() < 0.03) x.likeAsOf = a + r.int(3);
    calls.push(x);
  }
  return { world: { ...cal, asOf, spy: "SPY", cash: seed % 5 === 0 ? null : 0.04, names, sizesHeld: seed % 11 !== 0 }, calls };
}

const num = (x: number) => (Number.isFinite(x) ? x : null);
/** The world as bench-rules.md writes it down, for the second program. */
export function asJson(w: World, calls: readonly Call[]): object {
  return {
    days: w.days.map((d, i) => [d, w.open[i], w.close[i]]), asOf: w.asOf, spy: w.spy, cash: w.cash, sizesHeld: w.sizesHeld !== false,
    names: Object.fromEntries([...w.names].map(([s, n]) => [s, {
      kind: n.kind, basis: n.basis, sector: n.sector, doubts: n.doubts, divs: n.divs, ended: n.ended, takeover: n.takeover,
      rows: w.days.flatMap((_, t) => (n.c[t] > 0 ? [[t, num(n.o[t]), num(n.h[t]), num(n.l[t]), n.c[t], n.traded[t], num(n.vol[t])]] : [])),
    }])),
    calls,
  };
}
