// buytest2 (2026-12-30-buytest2-bench-check): THE ONE BENCH for stocks and funds. A strategy says what it would buy and
// when that could be seen; the bench buys at the next price one could get, takes the cost by size, keeps halts and names
// that stopped, and sets the result beside SPY, like names and cash. The rules, step by step: research/buytest/bench-rules.md.
// A second program written from that page alone (research/buytest/second/bench.py) must agree with this one. Pure.
import { costRT } from "../learn/learn2.ts";
import * as L from "../rise/like.ts";
import { usualDollars } from "../rise/rises.ts";

export const BENCH = { leadMinutes: 30, waitSessions: 5, priceOnly: 63, order: 10_000, orderShare: 0.01, tiny: 250_000, tinyCost: 0.02, doubtPad: 2, delayHours: 7 } as const;

export type Kind = "stock" | "fund" | "fund-other";
/** One name on the world's calendar: a number a session, NaN where it did not trade or the figure is not held. */
export type Name = {
  kind: Kind; basis: "price" | "dividends in"; sector: string | null;
  o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array; traded: Float64Array; vol: Float64Array;
  doubts: ReadonlyArray<readonly [number, string]>; divs: ReadonlyArray<readonly [number, number]> | null; ended: boolean; takeover: number | null;
  /** The usual dollars a day at each close, where a history holds them ready made; else worked out from `vol`. */
  dollars?: ArrayLike<number>;
};
export type World = { days: string[]; open: Float64Array; close: Float64Array; asOf: number; spy: string; cash: number | null; names: Map<string, Name>; /** False where shares traded are not held or not relied on: costs go by price alone, and every call says "size not known". */ sizesHeld?: boolean };
export type Call = {
  id: string; name: string; seenAt: number; hold: number; stop?: number | null; target?: number | null;
  writtenAt?: number | null; asks?: { t: number; at: "open" | "close" } | null; likeAsOf?: number | null;
};
export type State = "bought" | "could not be bought" | "refused" | "open";
export type Exit = "time" | "stop at the open" | "target at the open" | "stop" | "target" | "sold late" | "ended";
export type Priced = {
  id: string; state: State; why: string | null; a: number | null; e: number | null; entryKind: "open" | "close" | null; last: number | null; exit: Exit | null;
  p: number | null; q: number | null; k: number | null; thin: boolean; sizeKnown: boolean | null; before: number | null; after: number | null; afterNothing: number | null; afterTakeover: number | null;
  spy: number | null; like: number | null; likeIds: string[] | null; cash: number | null;
  /** The dividends counted on one share: for the cost at which the lead is gone. */
  v: number;
};

const has = (x: number | undefined): x is number => x !== undefined && x > 0;
/** The newest place at or before t with a close; -1 for none. */
function lastRow(n: Name, t: number): number { for (let i = Math.min(t, n.c.length - 1); i >= 0; i--) if (has(n.c[i])) return i; return -1; }
function nextRow(n: Name, t: number, to: number): number { for (let i = t; i <= to && i < n.c.length; i++) if (has(n.c[i])) return i; return -1; }
/** Places of the sorted times at or before ms, less one: the newest; -1 for none. */
function atOrBefore(x: Float64Array, ms: number): number { let lo = 0, hi = x.length; while (lo < hi) { const m = (lo + hi) >> 1; if (x[m] <= ms) lo = m + 1; else hi = m; } return lo - 1; }
const doubtIn = (n: Name, from: number, to: number): string | null => { let best: readonly [number, string] | null = null; for (const d of n.doubts) if (d[0] >= from && d[0] <= to && (!best || d[0] < best[0])) best = d; return best ? best[1] : null; };
const paid = (n: Name, e: number, to: number): number => (n.divs ?? []).reduce((s, [t, x]) => (t > e && t <= to ? s + x : s), 0);

const boards = new WeakMap<World, L.Board & { at: Map<string, number> }>();
/** The world laid out as rise/like.ts reads it, worked out once. */
export function boardOf(w: World): L.Board & { at: Map<string, number> } {
  let b = boards.get(w);
  if (!b) {
    const syms = [...w.names.keys()], N = syms.map((s) => w.names.get(s) as Name);
    b = { days: w.days, syms, sector: N.map((n) => n.sector), C: N.map((n) => n.c), P: N.map((n) => n.traded), D: N.map((n) => n.dollars ?? usualDollars(n.c, n.vol)), have: [], at: new Map(syms.map((s, i) => [s, i])) };
    boards.set(w, b);
  }
  return b;
}

/** One round trip for a stock of this price then and this many usual dollars a day. */
export const costFor = (price: number, dollars: number): number => Math.max(costRT(price, dollars), dollars >= BENCH.tiny ? 0 : BENCH.tinyCost);
const net = (p: number, q: number, v: number, k: number, sale = 1): number => (q * (1 - (sale * k) / 2) + v) / (p * (1 + k / 2)) - 1;

export function priceCall(w: World, x: Call): Priced {
  const r: Priced = { id: x.id, state: "refused", why: null, a: null, e: null, entryKind: null, last: null, exit: null, p: null, q: null, k: null, thin: false, sizeKnown: null, before: null, after: null, afterNothing: null, afterTakeover: null, spy: null, like: null, likeIds: null, cash: null, v: 0 };
  const end = (state: State, why: string | null): Priced => { r.state = state; r.why = why; return r; };
  // 1 and 2: what was known, and what may not be asked
  const a = atOrBefore(w.close, x.seenAt);
  if (a < 0) return end("refused", "before the calendar starts");
  r.a = a;
  const n = w.names.get(x.name), spy = w.names.get(w.spy) as Name;
  if (!n) return end("refused", "no such name");
  if (x.writtenAt != null && x.writtenAt > x.seenAt) return end("refused", "written after it says it was seen");
  if (x.asks && (x.asks.at === "open" ? w.open : w.close)[x.asks.t] < x.seenAt) return end("refused", "asks for a price from before it was seen");
  if (x.likeAsOf != null && x.likeAsOf > a) return end("refused", "like names chosen with later prices");
  if (n.basis !== spy.basis) return end("refused", "dividends on one side only");
  const known = lastRow(n, a);
  if (known < 0) return end("refused", "no price before it");
  if (known < a - BENCH.waitSessions) return end("refused", "not trading when it was seen");
  // 3: dividends on both sides or on neither
  const withDivs = (x.hold > BENCH.priceOnly || n.kind === "fund-other") && n.basis === "price";
  if (withDivs && (!n.divs || !spy.divs)) return end("refused", "dividends not held");
  // 4 and 5: the first price one could get
  const f = atOrBefore(w.open, x.seenAt + BENCH.leadMinutes * 60_000 - 1) + 1;
  if (f >= w.days.length || f > w.asOf) return end("open", "not started");
  const e = nextRow(n, f, Math.min(f + BENCH.waitSessions, w.asOf));
  if (e < 0) {
    if (f + BENCH.waitSessions > w.asOf && !n.ended) return end("open", "not started");
    r.before = r.after = r.afterNothing = 0;
    return end("could not be bought", null);
  }
  const atOpen = has(n.o[e]), p = atOpen ? n.o[e] : n.c[e];
  r.e = e; r.entryKind = atOpen ? "open" : "close"; r.p = p;
  // 6: the planned last session
  const plan = Math.max(e + x.hold - 1, atOpen ? e : e + 1);
  if (plan > w.asOf || plan >= w.days.length) return end("open", "not over");
  // 7: stop and target
  let last = -1, q = Number.NaN, exit: Exit = "time", soldAtOpen = false, held = plan;
  const low = x.stop != null ? p * (1 - x.stop) : -Infinity, high = x.target != null ? p * (1 + x.target) : Infinity;
  if (x.stop != null || x.target != null) for (let s = atOpen ? e : e + 1; s <= plan && last < 0; s++) {
    if (!has(n.c[s])) continue;
    const o = n.o[s], l = has(n.l[s]) ? n.l[s] : n.c[s], h = has(n.h[s]) ? n.h[s] : n.c[s];
    if (s > e && has(o) && o <= low) { last = s; q = o; exit = "stop at the open"; soldAtOpen = true; }
    else if (s > e && has(o) && o >= high) { last = s; q = o; exit = "target at the open"; soldAtOpen = true; }
    else if (l <= low) { last = s; q = low; exit = "stop"; }
    else if (h >= high) { last = s; q = high; exit = "target"; }
  }
  // 8: out on the day, late, or with the last trade there ever was
  if (last < 0) {
    if (has(n.c[plan])) { last = plan; q = n.c[plan]; }
    else {
      const late = nextRow(n, plan + 1, w.asOf);
      if (late >= 0) { last = late; exit = "sold late"; soldAtOpen = has(n.o[late]); q = soldAtOpen ? n.o[late] : n.c[late]; }
      else {
        const g = lastRow(n, plan);
        if (!n.ended && (w.asOf < g + BENCH.waitSessions || w.asOf < plan + BENCH.waitSessions)) return end("open", "no price yet");
        last = plan; held = g; q = n.c[g]; exit = "ended";
      }
    }
  }
  if (exit !== "ended") held = last;
  r.last = last; r.q = q; r.exit = exit;
  // 9: doubtful prices
  const bad = doubtIn(n, a - BENCH.doubtPad, last + BENCH.doubtPad), badSpy = doubtIn(spy, a - BENCH.doubtPad, last + BENCH.doubtPad);
  if (bad) return end("refused", `doubt: ${bad}`);
  if (badSpy) return end("refused", `SPY doubt: ${badSpy}`);
  // 10 and 11: the cost by size, from what was known
  const b = boardOf(w), D = b.D[b.at.get(x.name) as number][a], sizes = w.sizesHeld !== false, k = sizes ? costFor(n.traded[known], D) : costRT(n.traded[known], Infinity);
  r.k = k; r.sizeKnown = sizes; r.thin = sizes && !(BENCH.order <= BENCH.orderShare * D);
  // 13: SPY over the same prices
  const from = (z: Name) => (atOpen ? z.o[e] : z.c[e]), s0 = from(spy), s1 = soldAtOpen ? spy.o[last] : spy.c[last];
  if (!has(s0) || !has(s1)) return end("refused", "no SPY price");
  r.spy = (s1 + (withDivs ? paid(spy, e, last) : 0)) / s0 - 1;
  // 12: the result
  const v = withDivs ? paid(n, e, held) : 0;
  r.v = v; r.before = (q + v) / p - 1; r.after = net(p, q, v, k); r.afterNothing = exit === "ended" ? -1 : r.after;
  r.afterTakeover = exit === "ended" && n.takeover != null ? net(p, n.takeover, v, k) : null;
  // 13: like names chosen by the bench itself, and cash
  const m = !sizes ? null : L.likeAt(b, b.at.get(x.name) as number, a, (j) => (w.names.get(b.syms[j]) as Name).basis === n.basis);
  if (m) {
    r.likeIds = m.ids.map((j) => b.syms[j]);
    const g: number[] = [];
    for (const s of r.likeIds) {
      const z = w.names.get(s) as Name, y0 = from(z);
      if (!has(y0) || doubtIn(z, a - BENCH.doubtPad, last + BENCH.doubtPad) || (withDivs && !z.divs)) continue;
      const to = has(z.c[last]) ? last : lastRow(z, last), y1 = to === last && soldAtOpen ? z.o[last] : to > e || to === last ? z.c[to] : Number.NaN;
      if (has(y1)) g.push((y1 + (withDivs ? paid(z, e, to) : 0)) / y0 - 1);
    }
    if (g.length >= L.LIKE.least) r.like = g.reduce((s, z) => s + z, 0) / g.length;
  }
  r.cash = w.cash == null ? null : (1 + w.cash) ** ((Date.parse(w.days[last]) - Date.parse(w.days[e])) / 86_400_000 / 365) - 1;
  return end("bought", null);
}

// ---- the whole
/** Upper tail of Student's t (regularised incomplete beta by Lentz's continued fraction). */
export function studentTail(t: number, v: number): number {
  const x = v / (v + t * t), a = v / 2, b = 0.5;
  const lg = (z: number): number => { const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lg(1 - z); let s = 0.99999999999980993; g.forEach((c, i) => { s += c / (z + i); }); const u = z + 6.5; return 0.5 * Math.log(2 * Math.PI) + (z - 0.5) * Math.log(u) - u + Math.log(s); };
  const cf = (p: number, q: number, y: number): number => {
    const tiny = 1e-300; let c = 1, d = 1 - ((p + q) * y) / (p + 1); d = 1 / (Math.abs(d) < tiny ? tiny : d); let h = d;
    for (let m = 1; m <= 500; m++) {
      for (const n of [(m * (q - m) * y) / ((p + 2 * m - 1) * (p + 2 * m)), (-(p + m) * (p + q + m) * y) / ((p + 2 * m) * (p + 2 * m + 1))]) { d = 1 + n * d; d = 1 / (Math.abs(d) < tiny ? tiny : d); c = 1 + n / c; if (Math.abs(c) < tiny) c = tiny; h *= d * c; }
      if (Math.abs(d * c - 1) < 1e-14) break;
    }
    return h;
  };
  const front = Math.exp(lg(a + b) - lg(a) - lg(b) + a * Math.log(x) + b * Math.log1p(-x));
  const I = x <= 0 ? 0 : x >= 1 ? 1 : x < (a + 1) / (a + b + 2) ? (front * cf(a, b, x)) / a : 1 - (front * cf(b, a, 1 - x)) / b;
  return t >= 0 ? I / 2 : 1 - I / 2;
}

export type Stat = { days: number; mean: number; error: number | null; degrees: number; t: number | null; p: number | null; calls: number; middle: number; shareAhead: number; worstTenth: number };
/** Rows of one decision day are one case; days whose holds overlap move together (bench-rules.md, "The error"). */
export function statOf(rows: ReadonlyArray<{ a: number; x: number }>, H: number): Stat | null {
  if (!rows.length) return null;
  const by = new Map<number, [number, number]>();
  for (const r of rows) { const z = by.get(r.a); if (z) { z[0] += r.x; z[1]++; } else by.set(r.a, [r.x, 1]); }
  const d = [...by].map(([a, [s, c]]) => ({ a, m: s / c })).sort((p, q) => p.a - q.a), n = d.length, mean = d.reduce((s, z) => s + z.m, 0) / n;
  let M = 0, V = 0, sq = 0;
  for (let i = 0; i < n; i++) {
    const e = d[i].m - mean; sq += e * e; M++; V += e * e;
    for (let j = i - 1; j >= 0 && d[i].a - d[j].a < H; j--) { M += 2; V += 2 * e * (d[j].m - mean); }
  }
  const s = rows.map((r) => r.x).sort((p, q) => p - q), c = s.length, share = M / (n * n), degrees = Math.max(1, 1 / share - 1);
  const error = n < 2 || share >= 0.5 ? null : Math.sqrt(Math.max(V / (1 - share), (n / (n - 1)) * sq)) / n, t = error ? mean / error : null;
  return { days: n, mean, error, degrees, t, p: t == null ? null : studentTail(t, degrees), calls: c, middle: c % 2 ? s[c >> 1] : (s[c / 2 - 1] + s[c / 2]) / 2, shareAhead: s.filter((z) => z > 0).length / c, worstTenth: s[Math.floor(c / 10)] };
}
export type Against = { before: Stat | null; after: Stat | null };
export type Whole = { counts: Record<State, number>; refused: Record<string, number>; open: Record<string, number>; exits: Record<string, number>; thin: number; sizeNotKnown: number; spy: Against; like: Against; cash: Against; spyIfEndedAreWorthNothing: Stat | null; goneCost: number | null };

export function wholeOf(calls: readonly Call[], priced: readonly Priced[]): Whole {
  const counts: Record<State, number> = { bought: 0, "could not be bought": 0, refused: 0, open: 0 }, refused: Record<string, number> = {}, open: Record<string, number> = {}, exits: Record<string, number> = {};
  let thin = 0, sizeNotKnown = 0;
  const add = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  for (const r of priced) { counts[r.state]++; if (r.state === "refused") add(refused, r.why as string); if (r.state === "open") add(open, r.why as string); if (r.exit && r.state === "bought") add(exits, r.exit); if (r.thin && r.state === "bought") thin++; if (r.sizeKnown === false && r.state === "bought") sizeNotKnown++; }
  const scored = priced.flatMap((r, i) => (r.state === "bought" || r.state === "could not be bought" ? [{ r, hold: calls[i].hold }] : []));
  const lead = (of: (r: Priced) => number | null, over: (r: Priced) => number | null): Stat | null => {
    const rows: Array<{ a: number; x: number }> = [];
    let H = 0;
    for (const { r, hold } of scored) { const x = r.state === "bought" ? of(r) : 0, y = r.state === "bought" ? over(r) : 0; if (x == null || y == null) continue; rows.push({ a: r.a as number, x: x - y }); H = Math.max(H, hold); }
    return statOf(rows, H);
  };
  const against = (over: (r: Priced) => number | null): Against => ({ before: lead((r) => r.before, over), after: lead((r) => r.after, over) });
  const spy = against((r) => r.spy);
  let goneCost: number | null = null;
  if (spy.before && spy.before.mean > 0) {
    const at = (k: number) => (lead((r) => ((r.q as number) * (1 - k / 2) + r.v) / ((r.p as number) * (1 + k / 2)) - 1, (r) => r.spy) as Stat).mean;
    let lo = 0, hi = 2;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (at(m) > 0) lo = m; else hi = m; }
    goneCost = (lo + hi) / 2;
  }
  return { counts, refused, open, exits, thin, sizeNotKnown, spy, like: against((r) => r.like), cash: against((r) => r.cash), spyIfEndedAreWorthNothing: lead((r) => r.afterNothing, (r) => r.spy), goneCost };
}
export function runBench(w: World, calls: readonly Call[]): { calls: Priced[]; whole: Whole } {
  const priced = calls.map((c) => priceCall(w, c));
  return { calls: priced, whole: wholeOf(calls, priced) };
}

// ---- a strategy sees only what was public
export type Past = { o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array; vol: Float64Array };
export type View = {
  t: number; day: string; seenAt: number; names: readonly string[];
  /** The newest `n` sessions to today, on the share basis of today: a later split cannot be read from it. Copies. */
  past: (name: string, n: number) => Past | null;
  /** Whatever else the test hands over, each with the moment it was public; later ones are held back. */
  notes: ReadonlyArray<{ at: number; name: string; what: string; value?: number }>;
};
export type Ask = Pick<Call, "name" | "hold" | "stop" | "target">;
export type Strategy = (v: View) => Ask[];
export type Note = View["notes"][number];

/** Runs a strategy on each given session. The bench stamps the time: `delayHours` after that session's close. */
export function callsOf(w: World, strategy: Strategy, sessions: readonly number[], notes: readonly Note[] = [], delayHours: number = BENCH.delayHours): Call[] {
  const out: Call[] = [], sorted = notes.slice().sort((p, q) => p.at - q.at);
  for (const t of sessions) {
    const seenAt = w.close[t] + delayHours * 3_600_000, z = w.close[t];
    let hi = sorted.length; while (hi > 0 && sorted[hi - 1].at > z) hi--;
    const past = (name: string, n: number): Past | null => {
      const x = w.names.get(name), g = x ? lastRow(x, t) : -1;
      if (!x || g < 0) return null;
      const f = x.traded[g] / x.c[g], from = Math.max(0, t + 1 - n), cut = (y: Float64Array, m: number) => Float64Array.from(y.slice(from, t + 1), (u) => u * m);
      return { o: cut(x.o, f), h: cut(x.h, f), l: cut(x.l, f), c: cut(x.c, f), vol: cut(x.vol, 1 / f) };
    };
    // names that had traded by then: a listing still to come is not given away
    const names = [...w.names.keys()].filter((s) => s !== w.spy && lastRow(w.names.get(s) as Name, t) >= 0);
    strategy({ t, day: w.days[t], seenAt, names, past, notes: sorted.slice(0, hi).map((q) => ({ ...q })) }).forEach((q, i) => out.push({ ...q, id: `${w.days[t]} ${q.name} ${i}`, seenAt, writtenAt: seenAt }));
  }
  return out;
}

/**
 * Does the strategy look ahead some other way, by holding the world itself? It is built again on a world whose sessions
 * after t are something else; what it says on t must not change. Returns the first session on which it does.
 */
export function looksAhead(w: World, build: (w: World) => Strategy, sessions: readonly number[], notes: readonly Note[] = []): number | null {
  const say = (x: World, t: number) => JSON.stringify(callsOf(x, build(x), [t], notes).map(({ name, hold, stop, target }) => [name, hold, stop, target]));
  for (const t of sessions) {
    const names = new Map([...w.names].map(([s, x], i) => {
      const bend = (y: Float64Array) => y.map((u, j) => (j > t ? u * (1 + 0.3 * Math.sin(j * 7.13 + i * 3.7)) : u));
      return [s, { ...x, o: bend(x.o), h: bend(x.h), l: bend(x.l), c: bend(x.c), traded: bend(x.traded), vol: bend(x.vol) }] as const;
    }));
    if (say(w, t) !== say({ ...w, names }, t)) return t;
  }
  return null;
}
