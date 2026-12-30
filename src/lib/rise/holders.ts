// rise2 item a (2026-12-30-rise2-big-rises-list-v3): where a stored history belongs to an earlier company, which trading
// days are missing and what kind of gap they make, and a split stored twice. Pure: stored facts in, cuts out. Nothing
// here looks at a gain over the market.
import { sessionNumber } from "./bars.ts";

export type Holder = "today" | "earlier" | "not settled";
/** One stored series: its days, their numbers on the exchange's calendar, closes. */
export type Series = { d: string[]; no: number[]; c: number[] };
/** What the kept Yahoo file of the ticker says: first trade day, and its closes by day where kept. */
export type Second = { first: string | null; close: ReadonlyMap<string, number> } | null;
export type Gap = { from: string; to: string; sessions: number; kind: "store outage" | "lost data" | "halt or lost data" };
export type Cut = { at: number; why: "first trade day" | "long gap" | "other prices"; before: Exclude<Holder, "today"> };
export type Stretch = { from: number; to: number; holder: Holder };

export const HOLD = {
  late: 5, longGap: 60, gap: 10, step: 1.25,
  /** the returns test */
  days: 60, least: 20, within: 0.005, cents: 0.015, same: 0.8, other: 0.5,
  /** closes further apart than this are not the same price; this many of them make a stretch; a second source's growth may differ by `growth` */
  level: 0.1, apart: 10, growth: 0.05,
  outage: 10, twiceWithin: 25, twiceSame: 0.01,
} as const;

/** Is a one-day move the same in both sources: within half a point, or within what rounding to a cent can do. */
export const sameMove = (a0: number, a1: number, b0: number, b1: number): boolean => Math.abs(a1 / a0 - b1 / b0) <= Math.max(HOLD.within, HOLD.cents / Math.min(a0, b0));
/** Share of days on which the two sources' one-day moves are the same, over the last `days` common days before index `end`. */
export function agreement(s: Series, y: ReadonlyMap<string, number>, end: number, from = 0, days: number = HOLD.days): { n: number; share: number } {
  let n = 0, ok = 0;
  for (let i = end - 1; i > from && n < days; i--) {
    if (s.no[i] - s.no[i - 1] !== 1) continue;
    const a = y.get(s.d[i - 1]), b = y.get(s.d[i]);
    if (!(a! > 0) || !(b! > 0)) continue;
    n++;
    if (sameMove(s.c[i - 1], s.c[i], a!, b!)) ok++;
  }
  return { n, share: n ? ok / n : Number.NaN };
}
const word = (r: { n: number; share: number }): "same" | "other" | null => (r.n < HOLD.least ? null : r.share >= HOLD.same ? "same" : r.share < HOLD.other ? "other" : null);

/** Gaps of `least` or more trading days inside a series, as index of the first day after. */
export function gapsOf(s: Series, least: number = HOLD.gap): Array<{ i: number; sessions: number }> {
  const out = [];
  for (let i = 1; i < s.no.length; i++) { const g = s.no[i] - s.no[i - 1] - 1; if (g >= least) out.push({ i, sessions: g }); }
  return out;
}
/** Gaps that many listings share to the day are the store's own. Key: last day before and first day after. */
export function outages(all: Iterable<Series>): Set<string> {
  const n = new Map<string, number>();
  for (const s of all) for (const g of gapsOf(s)) { const k = `${s.d[g.i - 1]}|${s.d[g.i]}`; n.set(k, (n.get(k) ?? 0) + 1); }
  return new Set([...n].filter(([, x]) => x >= HOLD.outage).map(([k]) => k));
}

/**
 * Days on which our close is not the second source's and does not move with it either: another company's prices, or
 * wrong ones. `between`: 20 common days before them agree, so they sit inside this company's own history.
 */
export function otherPrices(s: Series, y: ReadonlyMap<string, number>): { days: number[]; last: number; between: boolean } | null {
  const off: number[] = [];
  let agreed = 0, before = 0, n = 0, ok = 0;
  for (let i = 0; i < s.d.length; i++) {
    const b = y.get(s.d[i]);
    if (!(b! > 0)) continue;
    if (Math.abs(s.c[i] / b! - 1) <= HOLD.level) { agreed++; continue; }
    if (!off.length) before = agreed;
    off.push(i);
    const a = i ? y.get(s.d[i - 1]) : undefined;
    if (a! > 0 && s.no[i] - s.no[i - 1] === 1) { n++; if (sameMove(s.c[i - 1], s.c[i], a!, b!)) ok++; }
  }
  if (off.length < HOLD.apart || !n || ok / n >= HOLD.other) return null;
  return { days: off, last: off[off.length - 1], between: before >= HOLD.least };
}

/** Does the second source hold both ends and show another growth? */
export function growthApart(y: ReadonlyMap<string, number>, from: string, to: string, gain: number): boolean {
  const a = y.get(from), b = y.get(to);
  return a! > 0 && b! > 0 && Math.abs((1 + gain) / (b! / a!) - 1) > HOLD.growth;
}

/** Where the history is cut, first to last, by the registered rules. */
export function cutsOf(s: Series, second: Second, outage: ReadonlySet<string>): Cut[] {
  const cuts: Cut[] = [], F = second?.first ?? null, y = second?.close ?? new Map<string, number>();
  const long = gapsOf(s, HOLD.longGap), used = new Set<number>();
  if (F && sessionNumber(F) - s.no[0] > HOLD.late) {
    const at = s.d.findIndex((d) => d >= F);
    if (at > 0) {
      const r = word(agreement(s, y, at)), missing = s.no[at] - s.no[at - 1] - 1, step = s.c[at] / s.c[at - 1];
      if (r !== "same") cuts.push({ at, why: "first trade day", before: missing >= HOLD.longGap || r === "other" || Math.max(step, 1 / step) >= HOLD.step ? "earlier" : "not settled" });
      used.add(at);
    }
  }
  for (const g of long) {
    if (used.has(g.i) || outage.has(`${s.d[g.i - 1]}|${s.d[g.i]}`)) continue;
    const r = word(agreement(s, y, g.i));
    if (r !== "same") cuts.push({ at: g.i, why: "long gap", before: r === "other" ? "earlier" : "not settled" });
  }
  const o = otherPrices(s, y);
  if (o && !o.between && o.last + 1 < s.d.length && !cuts.some((c) => c.at > o.last)) cuts.push({ at: o.last + 1, why: "other prices", before: "earlier" });
  return cuts.sort((a, b) => a.at - b.at);
}

/** The stretches between the cuts, newest company last. */
export function stretchesOf(n: number, cuts: readonly Cut[]): Stretch[] {
  const out: Stretch[] = [];
  let to = n, holder: Holder = "today";
  for (const c of [...cuts].reverse()) {
    out.push({ from: c.at, to, holder });
    holder = holder === "earlier" ? "earlier" : c.before;
    to = c.at;
  }
  out.push({ from: 0, to, holder });
  return out.reverse();
}

/** What kind of gap each one is that stays inside a stretch. */
export function gapKinds(s: Series, second: Second, outage: ReadonlySet<string>, cuts: readonly Cut[], days: readonly string[], least: number = HOLD.gap): Gap[] {
  const cutAt = new Set(cuts.map((c) => c.at));
  return gapsOf(s, least).filter((g) => !cutAt.has(g.i)).map((g) => {
    const from = s.d[g.i - 1], to = s.d[g.i];
    if (outage.has(`${from}|${to}`)) return { from, to, sessions: g.sessions, kind: "store outage" as const };
    let there = 0;
    if (second) for (let k = s.no[g.i - 1] + 1; k < s.no[g.i]; k++) if (second.close.has(days[k - sessionNumber(days[0])])) there++;
    return { from, to, sessions: g.sessions, kind: there * 2 >= g.sessions ? "lost data" as const : "halt or lost data" as const };
  });
}

/** The stored split factors with a split that was stored twice counted once (the later one kept). */
export function splitsOnce(no: readonly number[], sf: readonly number[]): number[] {
  const out = [...sf];
  let last = -1;
  for (let i = 0; i < out.length; i++) {
    if (!(out[i] > 0) || out[i] === 1) continue;
    if (last >= 0 && Math.abs(out[i] / out[last] - 1) <= HOLD.twiceSame && no[i] - no[last] <= HOLD.twiceWithin) out[last] = 1;
    last = i;
  }
  return out;
}

/** Every trading day from one day to another, both counted. */
export function tradingDays(from: string, to: string): string[] {
  const out: string[] = [];
  let last = sessionNumber(new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10), n = sessionNumber(d);
    if (n !== last) { out.push(d); last = n; }
  }
  return out;
}

/** SPY on every trading day: the store's close, else the second source's where the two agree around it, else none. */
export function spyOn(days: readonly string[], store: ReadonlyMap<string, number>, second: ReadonlyMap<string, number>): { c: number[]; filled: string[]; empty: string[] } {
  const filled: string[] = [], empty: string[] = [];
  const c = days.map((d, i) => {
    const own = store.get(d);
    if (own! > 0) return own!;
    const near = (step: number) => { const o: string[] = []; for (let k = i + step; k >= 0 && k < days.length && o.length < 5; k += step) if (store.has(days[k])) o.push(days[k]); return o; };
    const around = [...near(-1), ...near(1)], y = second.get(d);
    if (y! > 0 && around.length === 10 && around.every((x) => second.has(x) && Math.abs(store.get(x)! / second.get(x)! - 1) <= 0.001)) { filled.push(d); return y!; }
    empty.push(d);
    return Number.NaN;
  });
  return { c, filled, empty };
}
