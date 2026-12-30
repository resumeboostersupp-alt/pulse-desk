// sig25 (2026-12-30-sig25-faulty-ones-again): old tests that were not a fair test, asked once more. Pure: no file, no
// clock, no request. A rule reads rows up to the session it decides on; every buy and sale is priced by the shared bench
// (src/lib/buytest/bench.ts). Shares traded did not pass their check, so nothing here reads them.
import * as B from "../buytest/bench.ts";
import * as I from "../indicators.ts";
import { swingAt } from "../rise/like.ts";
import { lots } from "../buytest/worlds.ts";

export const BATCH_ID = "2026-12-30-sig25-faulty-ones-again";
export const SET = {
  /** The old tries' prices begin on 2021-12-02: every judged trade is over before them. */
  firstDecision: "2012-12-31", lastOut: "2021-11-30",
  look: 252, rows: 245, live: 18, price: 5,
  like: { ratio: Math.log(1.5), take: 5, least: 3 },
  vm: { days: 21, least: 24, cap: 1.5, settle: 12, half: 0.0025 },
  max: { days: 21, hold: 21, share: 0.1 },
  exit: { hold: 60, share: 0.1, stop15: 0.15, stop20: 0.2, target: 0.5 },
  bounce: { hold: 10, stop: 2, target: 3 },
  strong: { look: 63, hold: 20, sectors: 3, members: 10, share: 0.1, stop: 2, target: 3 },
  age: { months: 10, old: 7, hold: 21 },
  /** Of flagged wild stocks, the most a month taken to have gone to nothing and to be missing from the store: a guess. */
  lost: 0.0025,
  minDays: 60, minCallsHalf: 40, bar: 2, worthwhile: 0.01, goneCost: 0.01, draws: 100, seed: 20261230,
} as const;

export type CellId = "VM1" | "VML" | "VMM" | "VMS" | "MAX" | "STOP" | "BRACKET" | "BOUNCE" | "STRONG" | "AGE";
export const CELLS: readonly CellId[] = ["VM1", "VML", "VMM", "VMS", "MAX", "STOP", "BRACKET", "BOUNCE", "STRONG", "AGE"];

export type Ground = {
  w: B.World; syms: string[]; N: B.Name[]; T: number;
  /** Sessions with a decision: all of them, and the last of each month. */
  first: number; last: number; monthEnds: number[];
  ok: (i: number, t: number) => boolean; swing: (i: number, t: number) => number;
};

/** The names one could look at: a year of rows, $5 as traded, trading within each day, no doubt in the year. */
export function ground(w: B.World): Ground {
  const syms = [...w.names.keys()].filter((s) => s !== w.spy).sort(), N = syms.map((s) => w.names.get(s) as B.Name), T = w.asOf + 1, at = (d: string) => { const k = w.days.findIndex((x) => x >= d); return k < 0 ? T : k; };
  const rows: Int32Array[] = [], moved: Int32Array[] = [];
  for (const n of N) {
    const r = new Int32Array(T + 1), m = new Int32Array(T + 1);
    for (let t = 0; t < T; t++) { r[t + 1] = r[t] + (n.c[t] > 0 ? 1 : 0); m[t + 1] = m[t] + (n.h[t] > n.l[t] ? 1 : 0); }
    rows.push(r); moved.push(m);
  }
  const ok = (i: number, t: number): boolean => {
    const n = N[i];
    if (t < SET.look || !(n.c[t] > 0) || !(n.traded[t] >= SET.price) || !n.sector) return false;
    if (rows[i][t + 1] - rows[i][t + 1 - SET.look] < SET.rows || rows[i][t + 1] - rows[i][t - 19] < 20 || moved[i][t + 1] - moved[i][t - 19] < SET.live) return false;
    return !n.doubts.some(([d]) => d > t - SET.look && d <= t);
  };
  const seen = new Map<number, Float64Array>();
  const swing = (i: number, t: number): number => {
    let x = seen.get(t);
    if (!x) { if (seen.size > 8) seen.delete(seen.keys().next().value as number); x = new Float64Array(N.length).fill(-1); seen.set(t, x); }
    if (x[i] === -1) x[i] = swingAt(N[i].c, t);
    return x[i];
  };
  const monthEnds: number[] = [];
  for (let t = 0; t + 1 < w.days.length && t < T; t++) if (w.days[t].slice(0, 7) !== w.days[t + 1].slice(0, 7)) monthEnds.push(t);
  let last = T - 1; while (last >= 0 && w.days[last] > SET.lastOut) last--;
  return { w, syms, N, T, first: Math.max(SET.look, at(SET.firstDecision)), last, monthEnds, ok, swing };
}

export const seenAt = (g: Ground, t: number): number => g.w.close[t] + B.BENCH.delayHours * 3_600_000;
const kept = new WeakMap<Ground, Map<string, B.Priced>>();
/** One buy on the bench; the same buy is priced once. */
export function buy(g: Ground, i: number, t: number, hold: number, stop: number | null = null, target: number | null = null): B.Priced {
  let m = kept.get(g);
  if (!m) kept.set(g, (m = new Map()));
  const key = `${i} ${t} ${hold} ${stop ?? ""} ${target ?? ""}`;
  let r = m.get(key);
  if (!r) { r = B.priceCall(g.w, { id: key, name: g.syms[i], seenAt: seenAt(g, t), hold, stop, target }); if (stop == null && target == null) m.set(key, r); }
  return r;
}
/** Up to five names of the same sector with the nearest swing, none of them picked that day. */
export function likeOf(g: Ground, i: number, t: number, picked: ReadonlySet<number>, all: readonly number[]): number[] {
  const v = Math.log(g.swing(i, t)), near: Array<[number, number]> = [];
  for (const j of all) {
    if (j === i || picked.has(j) || g.N[j].sector !== g.N[i].sector) continue;
    const x = Math.abs(Math.log(g.swing(j, t)) - v);
    if (x <= SET.like.ratio) near.push([j, x]);
  }
  near.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  return near.length < SET.like.least ? [] : near.slice(0, SET.like.take).map((z) => z[0]);
}
/** What the like names made over the same sessions, before costs; null with fewer than three. */
export function likeGain(g: Ground, r: B.Priced, t: number, ids: readonly number[]): number | null {
  const out: number[] = [];
  for (const j of ids) { const z = buy(g, j, t, (r.last as number) - (r.e as number) + 1); if (z.state === "bought" && z.e === r.e && z.last === r.last && z.entryKind === "open") out.push(z.before as number); }
  return out.length < SET.like.least ? null : out.reduce((s, x) => s + x, 0) / out.length;
}

// ---- the picks. Each reads rows up to t only.
export type Pick = { i: number; t: number; stop?: number; target?: number };
const topOf = (rows: Array<[number, number]>, share: number): number[] => rows.sort((p, q) => q[1] - p[1] || p[0] - q[0]).slice(0, Math.floor(rows.length * share)).map((z) => z[0]);
export const eligible = (g: Ground, t: number): number[] => g.N.flatMap((_, i) => (g.ok(i, t) && Number.isFinite(g.swing(i, t)) ? [i] : []));
const back = (c: Float64Array, t: number, n: number): number => { for (let s = t - n; s >= Math.max(0, t - n - 5); s--) if (c[s] > 0) return c[s]; return Number.NaN; };

export function biggestDay(c: Float64Array, t: number, n: number): number {
  let m = -Infinity;
  for (let s = t - n + 1; s <= t; s++) if (c[s] > 0 && c[s - 1] > 0) m = Math.max(m, c[s] / c[s - 1] - 1);
  return m;
}
export const maxPicks = (g: Ground, t: number, all: readonly number[]): number[] => topOf(all.flatMap((i) => { const x = biggestDay(g.N[i].c, t, SET.max.days); return Number.isFinite(x) ? [[i, x] as [number, number]] : []; }), SET.max.share);
export const wildest = (g: Ground, t: number, all: readonly number[]): number[] => topOf(all.map((i) => [i, g.swing(i, t)]), SET.exit.share);

/** The month ends one stock has stood above the mean of its last ten month-end closes, counted back; null where not held. */
export function trendAge(g: Ground, i: number, m: number): number | null {
  const c = g.N[i].c, need = SET.age.months + SET.age.old, k = g.monthEnds;
  if (m + 1 < need) return null;
  for (let j = m - need + 1; j <= m; j++) if (!(c[k[j]] > 0)) return null;
  let age = 0;
  for (let j = m; j > m - SET.age.old; j--) { let s = 0; for (let q = 0; q < SET.age.months; q++) s += c[k[j - q]]; /* a tie is not above, whatever the last digit of the sum says */ if (!(c[k[j]] > (s / SET.age.months) * (1 + 1e-9))) break; age++; }
  return age;
}
/** The strongest stocks of the strongest sectors by 63 sessions; a sector's strength is the mean of its own stocks. */
export function strongPicks(g: Ground, t: number, all: readonly number[]): number[] {
  const S = SET.strong, spy = g.w.names.get(g.w.spy) as B.Name, mine = spy.c[t] / back(spy.c, t, S.look) - 1, by = new Map<string, Array<[number, number]>>();
  for (const i of all) { const c = g.N[i].c, x = c[t] / back(c, t, S.look) - 1; if (!Number.isFinite(x)) continue; const s = g.N[i].sector as string; const b = by.get(s); if (b) b.push([i, x]); else by.set(s, [[i, x]]); }
  const rank = [...by].filter(([, x]) => x.length >= S.members).map(([s, x]) => ({ s, x, m: x.reduce((a, z) => a + z[1], 0) / x.length })).sort((p, q) => q.m - p.m || (p.s < q.s ? -1 : 1)).slice(0, S.sectors).filter((z) => z.m > mine);
  return rank.flatMap(({ x }) => topOf(x, S.share)).filter((i) => { const c = g.N[i].c; let s = 0, n = 0; for (let k = t - 49; k <= t; k++) if (c[k] > 0) { s += c[k]; n++; } return c[t] > s / n; }).sort((p, q) => p - q);
}
/** Oversold, then a reversal bar (family F4 of 2026-12-08-sw2-families-history, unchanged): every day one stock says it. */
export function bounceDays(n: B.Name, T: number): Array<{ t: number; atr: number }> {
  const at: number[] = [];
  for (let t = 0; t < T; t++) if (n.c[t] > 0) at.push(t);
  const c = at.map((t) => n.c[t]), h = at.map((t) => (n.h[t] > 0 ? n.h[t] : null)), l = at.map((t) => (n.l[t] > 0 ? n.l[t] : null)), o = at.map((t) => n.o[t]);
  const rsi = I.rsi(c, 14), low = I.bollinger(c, 20, 2).lower, mid = I.sma(c, 20), atr = I.atr(h, l, c, 14), out: Array<{ t: number; atr: number }> = [];
  for (let k = 21; k < c.length; k++) {
    const hi = h[k], lo = l[k], a = atr[k], r0 = rsi[k], r1 = rsi[k - 1], b = low[k - 1], m = mid[k - 1];
    if (hi == null || lo == null || a == null || r0 == null || r1 == null || b == null || m == null || !(hi > lo)) continue;
    if (!(o[k] > 0 && c[k] > o[k] && c[k] > c[k - 1] && c[k - 1] < c[k - 2] && (c[k] - lo) / (hi - lo) >= 0.6)) continue;
    if (Math.min(r0, r1) < 30 && (c[k - 1] < b || c[k - 1] / m - 1 <= -0.1)) out.push({ t: at[k], atr: a / c[k] });
  }
  return out;
}
export const atrAt = (n: B.Name, t: number): number => {
  const from = Math.max(0, t - 249), at: number[] = [];
  for (let s = from; s <= t; s++) if (n.c[s] > 0) at.push(s);
  const x = I.atr(at.map((s) => (n.h[s] > 0 ? n.h[s] : null)), at.map((s) => (n.l[s] > 0 ? n.l[s] : null)), at.map((s) => n.c[s]), 14).at(-1);
  return x == null ? Number.NaN : x / n.c[t];
};

/** The weight by calmness: the mean of the earlier months' spreads over the last month's, at most 1.5. */
export function calmWeight(past: readonly number[]): number | null {
  const n = past.length - 1, now = past[n];
  if (n < SET.vm.least || !(now > 0)) return null;
  let s = 0; for (let k = 0; k < n; k++) s += past[k];
  return Math.min(SET.vm.cap, s / n / now);
}
export function monthSpread(c: Float64Array, t: number): number | null {
  const r: number[] = [];
  for (let s = t - SET.vm.days + 1; s <= t; s++) if (s > 0 && c[s] > 0 && c[s - 1] > 0) r.push(c[s] / c[s - 1] - 1);
  if (r.length < 15) return null;
  const m = r.reduce((a, z) => a + z, 0) / r.length;
  return r.reduce((a, z) => a + (z - m) ** 2, 0) / (r.length - 1);
}

// ---- the readings
export type Row = { a: number; x: number };
export type Reading = {
  id: CellId; hold: number; calls: number; notPriced: Record<string, number>; judged: B.Stat | null; early: B.Stat | null; late: B.Stat | null; halfAt: number | null; callsHalf: [number, number];
  twoSided: boolean; besides: Record<string, B.Stat | null>; goneCost: number | null; more: Record<string, number | null>;
};
const count = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const middle = (a: number[]): number | null => { if (!a.length) return null; const s = a.slice().sort((p, q) => p - q), n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const mean = (a: number[]): number | null => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);

/** The judged lead with its two halves, cut at the middle decision day. */
export function reading(id: CellId, hold: number, rows: Row[], calls: number, notPriced: Record<string, number>, besides: Record<string, Row[]> = {}, x: Partial<Reading> = {}, perDay: ReadonlyMap<number, number> | null = null): Reading {
  const days = [...new Set(rows.map((r) => r.a))].sort((p, q) => p - q), cut = days.length ? days[days.length >> 1] : null, one = rows.filter((r) => cut != null && r.a < cut), two = rows.filter((r) => cut != null && r.a >= cut);
  const n = (z: Row[]) => (perDay ? [...new Set(z.map((r) => r.a))].reduce((s, a) => s + (perDay.get(a) ?? 0), 0) : z.length);
  return { id, hold, calls, notPriced, judged: B.statOf(rows, hold), early: B.statOf(one, hold), late: B.statOf(two, hold), halfAt: cut, callsHalf: [n(one), n(two)], twoSided: false, besides: Object.fromEntries(Object.entries(besides).map(([k, v]) => [k, B.statOf(v, hold)])), goneCost: null, more: {}, ...x };
}
const months = (g: Ground, hold: number): number[] => g.monthEnds.filter((t) => t >= g.first && t + hold <= g.last);
/** Draws names in place of the rule's, for the noise reading made before the entry. */
export type Swap = ((t: number, all: readonly number[], n: number) => number[]) | null;

/** The one cost, the same for every call, at which the mean lead over SPY is nothing. */
function goneAt(z: Array<{ a: number; before: number; spy: number }>, hold: number): number | null {
  const at = (k: number) => (B.statOf(z.map((r) => ({ a: r.a, x: (1 + r.before) * ((1 - k / 2) / (1 + k / 2)) - 1 - r.spy })), hold) as B.Stat).mean;
  if (!z.length || at(0) <= 0) return null;
  let lo = 0, hi = 2; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (at(m) > 0) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
/** A buying rule: the lead over SPY after costs is judged, the lead over like names stands beside it. */
function buying(g: Ground, id: CellId, hold: number, picks: readonly Pick[], allAt: (t: number) => readonly number[]): Reading {
  const spy: Row[] = [], like: Row[] = [], before: Row[] = [], no: Record<string, number> = {}, gone: Array<{ a: number; before: number; spy: number }> = [], on = new Map<number, Set<number>>(), cost: number[] = [];
  for (const p of picks) { const s = on.get(p.t); if (s) s.add(p.i); else on.set(p.t, new Set([p.i])); }
  for (const p of picks) {
    const r = buy(g, p.i, p.t, hold, p.stop ?? null, p.target ?? null);
    if (r.state !== "bought") { count(no, r.why ?? r.state); if (r.state === "could not be bought") { spy.push({ a: p.t, x: 0 }); before.push({ a: p.t, x: 0 }); } continue; }
    const o = r.spy as number;
    spy.push({ a: p.t, x: (r.after as number) - o }); before.push({ a: p.t, x: (r.before as number) - o }); gone.push({ a: p.t, before: r.before as number, spy: o }); cost.push(r.k as number);
    const y = likeGain(g, r, p.t, likeOf(g, p.i, p.t, on.get(p.t) as Set<number>, allAt(p.t)));
    if (y == null) count(no, "no like names"); else like.push({ a: p.t, x: (r.after as number) - y });
  }
  return reading(id, hold, spy, picks.length, no, { "over SPY before costs": before, "over like names after costs": like }, { goneCost: goneAt(gone, hold), more: { "mean cost of a round trip": mean(cost), "share ahead of SPY": spy.length ? spy.filter((z) => z.x > 0).length / spy.length : null } });
}

export function readMax(g: Ground, swap: Swap = null): Reading {
  const H = SET.max.hold, like: Row[] = [], spy: Row[] = [], no: Record<string, number> = {}, own: number[] = []; let calls = 0;
  for (const t of months(g, H)) {
    const all = eligible(g, t), rule = maxPicks(g, t, all), ids = swap ? swap(t, all, rule.length) : rule, set = new Set(ids); calls += ids.length;
    for (const i of ids) {
      const r = buy(g, i, t, H);
      if (r.state !== "bought") { count(no, r.why ?? r.state); continue; }
      spy.push({ a: t, x: (r.spy as number) - (r.before as number) }); own.push(r.before as number);
      const y = likeGain(g, r, t, likeOf(g, i, t, set, all));
      if (y == null) count(no, "no like names"); else like.push({ a: t, x: y - (r.before as number) });
    }
  }
  return reading("MAX", H, like, calls, no, { "SPY over the flagged": spy }, { more: { "mean gain of the flagged": mean(own) } });
}
/** Selling at a loss or a gain fixed beforehand, against keeping the same stock to the end. */
export function readExit(g: Ground, id: "STOP" | "BRACKET", swap: Swap = null): Reading {
  const E = SET.exit, stop = id === "STOP" ? E.stop15 : E.stop20, target = id === "STOP" ? null : E.target, rows: Row[] = [], over: Row[] = [], no: Record<string, number> = {}, withIt: number[] = [], keeping: number[] = [], held: number[] = [], priced: Array<[number, number, number]> = []; let calls = 0, out = 0;
  for (const t of months(g, E.hold)) {
    const all = eligible(g, t), rule = wildest(g, t, all), ids = swap ? swap(t, all, rule.length) : rule; calls += ids.length;
    for (const i of ids) {
      const a = buy(g, i, t, E.hold), b = buy(g, i, t, E.hold, stop, target);
      if (a.state !== "bought" || b.state !== "bought") { count(no, a.state !== "bought" ? (a.why ?? a.state) : (b.why ?? b.state)); continue; }
      rows.push({ a: t, x: (b.after as number) - (a.after as number) }); over.push({ a: t, x: (a.after as number) - (a.spy as number) });
      withIt.push(b.after as number); keeping.push(a.after as number); held.push((b.last as number) - (b.e as number) + 1); if (b.exit !== "time") out++;
      priced.push([i, t, a.after as number]);
    }
  }
  // the same stocks sold on days drawn by lot from the rule's own holding times: does the rule's timing add anything?
  let asGood: number | null = null;
  if (!swap && rows.length) {
    const d = lots(SET.seed), own = (B.statOf(rows, E.hold) as B.Stat).mean; asGood = 0;
    for (let k = 0; k < SET.draws; k++) {
      const h = held.slice(); for (let q = h.length - 1; q > 0; q--) { const z = d.int(q + 1); [h[q], h[z]] = [h[z], h[q]]; }
      const x = priced.flatMap(([i, t, after], q) => { const r = B.priceCall(g.w, { id: "", name: g.syms[i], seenAt: seenAt(g, t), hold: h[q] }); return r.state === "bought" ? [{ a: t, x: (r.after as number) - after }] : []; });
      if ((B.statOf(x, E.hold) as B.Stat).mean >= own) asGood++;
    }
  }
  return reading(id, E.hold, rows, calls, no, { "the same stocks kept, over SPY after costs": over }, { more: { "mean with it": mean(withIt), "mean without": mean(keeping), "middle with it": middle(withIt), "middle without": middle(keeping), "share sold early": rows.length ? out / rows.length : null, "mean sessions held": mean(held), "random days as good, of 100": asGood } });
}
export function bouncePicks(g: Ground): Pick[] {
  const out: Pick[] = [], X = SET.bounce;
  g.N.forEach((n, i) => { let free = 0; for (const { t, atr } of bounceDays(n, g.last + 1)) if (t >= g.first && t + X.hold <= g.last && t >= free && g.ok(i, t) && Number.isFinite(g.swing(i, t))) { out.push({ i, t, stop: X.stop * atr, target: X.target * atr }); free = t + X.hold + 1; } });
  return out.sort((p, q) => p.t - q.t || p.i - q.i);
}
const lastFew = (g: Ground) => { const m = new Map<number, number[]>(); return (t: number) => { let x = m.get(t); if (!x) { if (m.size > 4) m.delete(m.keys().next().value as number); m.set(t, (x = eligible(g, t))); } return x; }; };
const byDay = (picks: readonly Pick[]) => { const m = new Map<number, Pick[]>(); for (const p of picks) { const b = m.get(p.t); if (b) b.push(p); else m.set(p.t, [p]); } return m; };
const swapped = (picks: readonly Pick[], allAt: (t: number) => readonly number[], swap: Exclude<Swap, null>): Pick[] => [...byDay(picks)].flatMap(([t, ps]) => swap(t, allAt(t), ps.length).map((i, k) => ({ i, t, stop: ps[k].stop, target: ps[k].target })));
export function readBounce(g: Ground, swap: Swap = null): Reading { const all = lastFew(g), p = bouncePicks(g); return buying(g, "BOUNCE", SET.bounce.hold, swap ? swapped(p, all, swap) : p, all); }
export function strongAll(g: Ground, all: (t: number) => readonly number[]): Pick[] {
  const S = SET.strong;
  return months(g, S.hold).flatMap((t) => strongPicks(g, t, all(t)).flatMap((i) => { const a = atrAt(g.N[i], t); return a > 0 ? [{ i, t, stop: S.stop * a, target: S.target * a }] : []; }));
}
export function readStrong(g: Ground, swap: Swap = null): Reading { const all = lastFew(g), p = strongAll(g, all); return buying(g, "STRONG", SET.strong.hold, swap ? swapped(p, all, swap) : p, all); }

/** A trend that began this month against one seven months old or older: the gap between the two groups each month. */
export function readAge(g: Ground, swap: Swap = null): Reading {
  const H = SET.age.hold, rows: Row[] = [], young: Row[] = [], old: Row[] = [], no: Record<string, number> = {}, per = new Map<number, number>(); let calls = 0;
  g.monthEnds.forEach((t, m) => {
    if (t < g.first || t + H > g.last) return;
    const age = eligible(g, t).map((i) => [i, trendAge(g, i, m)] as const).filter((z): z is readonly [number, number] => z[1] === 1 || z[1] === SET.age.old);
    const y = age.filter((z) => z[1] === 1).map((z) => z[0]), pick = swap ? new Set(swap(t, age.map((z) => z[0]), y.length)) : new Set(y), sum = [0, 0], n = [0, 0], spy: [number, number] = [0, 0];
    calls += age.length;
    for (const [i] of age) { const r = buy(g, i, t, H); if (r.state !== "bought") { count(no, r.why ?? r.state); continue; } const k = pick.has(i) ? 0 : 1; sum[k] += r.before as number; spy[k] += (r.before as number) - (r.spy as number); n[k]++; }
    if (n[0] < 5 || n[1] < 5) { count(no, "a month with under five in a group"); return; }
    rows.push({ a: t, x: sum[0] / n[0] - sum[1] / n[1] }); young.push({ a: t, x: spy[0] / n[0] }); old.push({ a: t, x: spy[1] / n[1] }); per.set(t, n[0]);
  });
  return reading("AGE", H, rows, calls, no, { "new trends over SPY before costs": young, "old trends over SPY before costs": old }, { twoSided: true }, per);
}

/** Each stock by itself: bought every month end and held to the next, at the rule's weight against its own usual weight. */
export function readOwnCalm(g: Ground, stir: ((past: number[]) => number[]) | null = null): Reading {
  const rows: Row[] = [], before: Row[] = [], no: Record<string, number> = {}, weights: number[] = [], paid: number[] = []; let calls = 0;
  const k = g.monthEnds.filter((t) => t <= g.last);
  g.N.forEach((n, i) => {
    const past: number[] = [], used: number[] = []; let was: number | null = null;
    for (let m = 0; m + 1 < k.length; m++) {
      const t = k[m], v = monthSpread(n.c, t);
      if (v == null) { was = null; continue; }
      past.push(v);
      const w = calmWeight(stir ? stir(past) : past);
      if (w == null) continue;
      const usual = used.length >= SET.vm.settle ? used.reduce((s, x) => s + x, 0) / used.length : null;
      used.push(w);
      if (usual == null || t < g.first || !g.ok(i, t)) { was = w; continue; }
      calls++;
      const r = buy(g, i, t, k[m + 1] - t);
      if (r.state !== "bought") { count(no, r.why ?? r.state); was = null; continue; }
      const cost = ((r.k as number) / 2) * Math.abs(w - (was ?? usual)), x = (w - usual) * (r.before as number);
      rows.push({ a: t, x: x - cost }); before.push({ a: t, x }); weights.push(w); paid.push(cost); was = w;
    }
  });
  return reading("VM1", 21, rows, calls, no, { "before costs": before }, { more: { "mean weight": mean(weights), "mean cost a month": mean(paid) } });
}
export type Group = { month: string[]; spread: number[]; gain: number[]; cash: number[] };
/** Daily returns of a size group, failed companies in, by calendar month. */
export function groupOf(days: readonly string[], r: readonly number[], rf: readonly number[]): Group {
  const out: Group = { month: [], spread: [], gain: [], cash: [] }; let from = 0;
  for (let i = 1; i <= days.length; i++) {
    if (i < days.length && days[i].slice(0, 6) === days[from].slice(0, 6)) continue;
    const x = r.slice(from, i), m = x.reduce((s, z) => s + z, 0) / x.length;
    if (x.length >= 15) { out.month.push(days[from].slice(0, 6)); out.spread.push(x.reduce((s, z) => s + (z - m) ** 2, 0) / (x.length - 1)); out.gain.push(x.reduce((g, z) => g * (1 + z), 1) - 1); out.cash.push(rf.slice(from, i).reduce((g, z) => g * (1 + z), 1) - 1); }
    from = i;
  }
  return out;
}
export const GROUP_COST = { VML: 0.001, VMM: 0.002, VMS: 0.005 } as const;
export function readGroupCalm(id: "VML" | "VMM" | "VMS", G: Group, stir: ((past: number[]) => number[]) | null = null): Reading {
  const rows: Row[] = [], before: Row[] = [], used: number[] = [], paid: number[] = []; let was: number | null = null;
  for (let m = 0; m + 1 < G.month.length; m++) {
    const past = G.spread.slice(0, m + 1), w = calmWeight(stir ? stir(past) : past);
    if (w == null) continue;
    const usual = used.length >= SET.vm.settle ? used.reduce((s, x) => s + x, 0) / used.length : null;
    used.push(w);
    if (usual != null) { const cost = (GROUP_COST[id] / 2) * Math.abs(w - (was ?? usual)), x = (w - usual) * (G.gain[m + 1] - G.cash[m + 1]); rows.push({ a: m, x: x - cost }); before.push({ a: m, x }); paid.push(cost); }
    was = w;
  }
  // months are the steps here: three months that touch count as near
  return reading(id, 3, rows, rows.length, {}, { "before costs": before }, { more: { "mean weight": mean(used), "mean cost a month": mean(paid) } });
}

// ---- the answer
export type Verdict = "passed" | "did not pass" | "cannot tell";
export type Judged = Reading & { p: number | null; adjusted: number; low: number | null; high: number | null; worthwhile: number; verdict: Verdict; fails: string[]; /** The share of picks that would have to have gone to nothing, unseen, for the lead to be twice its error. */ lostShare: number | null };
const calm = (id: CellId) => id.startsWith("VM");
/** Student's t point with 5% above it. */
export function tenth(degrees: number): number { let lo = 0, hi = 700; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (B.studentTail(m, degrees) > 0.05) lo = m; else hi = m; } return (lo + hi) / 2; }
export function pOf(r: Reading): number | null { const s = r.judged; if (!s || s.t == null || s.p == null) return null; return r.twoSided ? 2 * B.studentTail(Math.abs(s.t), s.degrees) : s.p; }
/** The registered lines, asked in the registered order. `adjusted` is the p after the whole register is counted. */
export function judge(r: Reading, adjusted: number): Judged {
  const s = r.judged, p = pOf(r), worthwhile = calm(r.id) ? SET.vm.half : SET.worthwhile, fails: string[] = [], beside = Object.values(r.besides);
  const few = !s || s.error == null || s.t == null || s.days < SET.minDays || Math.min(...r.callsHalf) < SET.minCallsHalf;
  const wide = few || !s || s.error == null ? null : tenth(s.degrees) * s.error, low = wide == null || !s ? null : s.mean - wide, high = wide == null || !s ? null : s.mean + wide;
  if (few || !s || s.t == null) return { ...r, p, adjusted, low, high, worthwhile, verdict: "cannot tell", fails: ["too few cases"], lostShare: null };
  const sign = r.twoSided ? Math.sign(s.mean) : 1;
  if (!(sign * s.t >= SET.bar)) fails.push("not twice its error");
  if (!(sign * (r.early?.mean ?? 0) > 0 && sign * (r.late?.mean ?? 0) > 0)) fails.push("not ahead in both halves");
  if (r.id === "MAX" && !((beside[0]?.mean ?? 0) > 0)) fails.push("not behind SPY as well");
  if ((r.id === "BOUNCE" || r.id === "STRONG") && !((r.besides["over like names after costs"]?.mean ?? 0) > 0)) fails.push("not ahead of like names");
  if ((r.id === "BOUNCE" || r.id === "STRONG") && !((r.goneCost ?? 0) >= SET.goneCost)) fails.push("gone at a cost of 1%");
  if ((r.id === "STOP" || r.id === "BRACKET") && !((r.more["middle with it"] ?? -1) >= (r.more["middle without"] ?? 0))) fails.push("the middle trade does worse");
  if ((r.id === "STOP" || r.id === "BRACKET") && !((r.more["random days as good, of 100"] ?? 100) <= 5)) fails.push("a sale on a day drawn by lot does as well");
  if (!(adjusted <= 0.05)) fails.push("does not survive the correction");
  const could = r.twoSided ? Math.max(high as number, -(low as number)) : (high as number);
  // a warning about wild stocks, and a way out of them, would look better with the failed companies in: how many would it take?
  const each = r.id === "MAX" ? 1 : r.id === "STOP" ? 1 - SET.exit.stop15 : r.id === "BRACKET" ? 1 - SET.exit.stop20 : null, lostShare = each == null ? null : Math.max(0, (SET.bar * (s.error as number) - s.mean) / each), turned = lostShare != null && lostShare <= (SET.lost * r.hold) / 21;
  return { ...r, p, adjusted, low, high, worthwhile, verdict: !fails.length ? "passed" : could >= worthwhile || turned ? "cannot tell" : "did not pass", fails, lostShare };
}
