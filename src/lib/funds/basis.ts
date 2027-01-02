// fund2b (rules: register 2027-01-02-fund2b-changes-read-right): what must be known before a change between two quarter ends
// can be told: which reports are fit for it, which stocks were split, and which carry a new number or went into another stock
// for shares. This is the first of two programs; the second (scripts/fund1-second.py see) looks another way, and settle() lets
// stand only what both saw. The first lists, of 2027-01-01, were wrong because both programs followed one rule that real
// reports do not meet. Pure.
import type { Line, Quarter } from "./moves.ts";

export const FIT = { odd: 0.1 } as const;
export const SEEN = { holders: 10, window: 0.002, off: 0.005, least: 5, share: 0.05, middle: 0.1, small: 1.2, price: 2, gone: 0.1, free: 0.25, rest: 0.002, had: 0.1, left: 0.5, sure: 0.25, priceNow: 0.05 } as const;
/** A first report is fit when its unit is clear and at most 10 in 100 of its stocks are far off the reference price. */
export const isFit = (unitClear: boolean, stocks: readonly { odd?: boolean }[]): boolean => unitClear && stocks.filter((p) => p.odd).length <= FIT.odd * stocks.length;

export type Link = { to: number; f: number };
/** factor: new shares for one old. renamed: a stock that went, and the one its shares count as. */
export type Basis = { factor: Map<number, number>; unclear: Set<number>; renamed: Map<number, Link> };
/** both: managers that hold a stock at both ends. */
export type Seen = { split: Map<number, number>; link: Map<number, Link>; both: Map<number, number> };

const middleOf = (sorted: readonly number[]): number => { const m = sorted.length >> 1; return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2; };
/** The commonest ratio, counted in a window of a fifth of one percent, with how many show it; and the middle one. */
export function commonest(ratios: readonly number[]): { f: number; n: number; middle: number } {
  const l = [...ratios].sort((a, b) => a - b);
  let from = 0, best = { f: NaN, n: 0 };
  for (let to = 0; to < l.length; to++) {
    while (l[to] > l[from] * (1 + SEEN.window)) from++;
    if (to - from + 1 > best.n) best = { f: middleOf(l.slice(from, to + 1)), n: to - from + 1 };
  }
  return { ...best, middle: middleOf(l) };
}
/** A ratio within half the window of a plain fraction (halves to fifths, or one for a whole number) is told as that fraction, so that an unchanged position comes out unchanged. */
export function tidy(f: number): number {
  const close = (x: number) => Math.abs(x / f - 1) <= SEEN.window / 2;
  for (let d = 1; d <= 5; d++) { const x = Math.round(f * d) / d; if (x > 0 && close(x)) return x; }
  const one = 1 / Math.round(1 / f); return Number.isFinite(one) && close(one) ? one : f;
}
const nearTo = (x: number, y: number, by: number): boolean => Math.abs(x / y - 1) <= by;
const push = <T,>(m: Map<number, T[]>, k: number, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

/** What the first program sees between two quarters of fit reports. */
export function see(a: Quarter, b: Quarter): Seen {
  const ratios = new Map<number, number[]>(), had = new Map<number, string[]>(), out: Seen = { split: new Map(), link: new Map(), both: new Map() };
  for (const [f, x] of a.funds) {
    const y = b.funds.get(f);
    if (!y) continue;
    for (const [s, p] of x) { push(had, s, f); const q = y.get(s); if (!q) continue; out.both.set(s, (out.both.get(s) ?? 0) + 1); if (!p.odd && !q.odd) push(ratios, s, q.sh / p.sh); }
  }
  for (const [s, l] of ratios) {
    if (l.length < SEEN.holders) continue;
    const c = commonest(l), same = l.filter((r) => nearTo(r, 1, SEEN.window / 2)).length;
    if (Math.abs(c.f - 1) > SEEN.off && c.n >= SEEN.least && c.n >= SEEN.share * l.length && c.n > same && nearTo(c.middle, c.f, SEEN.middle)) out.split.set(s, tidy(c.f));
  }
  for (const [s, who] of had) {
    if (who.length < SEEN.holders || (out.both.get(s) ?? 0) > SEEN.gone * who.length) continue;
    const next = new Map<number, number[]>();
    for (const f of who) { const x = a.funds.get(f)!, p = x.get(s)!; if (!p.odd) for (const [t, q] of b.funds.get(f)!) if (!q.odd && !x.has(t)) push(next, t, q.sh / p.sh); }
    let best: (Link & { n: number }) | null = null;
    for (const [t, l] of next) {
      if (l.length < SEEN.least || (best && l.length < best.n)) continue;
      const c = commonest(l);
      if (c.n < SEEN.least || c.n < SEEN.share * l.length || !nearTo(c.middle, c.f, SEEN.middle) || (best && (c.n < best.n || (c.n === best.n && t > best.to)))) continue;
      if (l.length >= SEEN.free * who.filter((f) => !a.funds.get(f)!.has(t)).length) best = { to: t, f: tidy(c.f), n: c.n };
    }
    if (best) out.link.set(s, { to: best.to, f: best.f });
  }
  changingOver(a, b, had, out);
  return out;
}
/** A new number that only some use yet (2027-01-02-fund2b-number-changing-over): counted as the old one, which most still use. */
function changingOver(a: Quarter, b: Quarter, had: ReadonlyMap<number, string[]>, out: Seen): void {
  const opened = new Map<number, string[]>(), taken = new Set([...out.link.values()].map((l) => l.to));
  for (const [f, x] of a.funds) for (const [t, q] of b.funds.get(f) ?? []) if (!q.odd && !x.has(t)) push(opened, t, f);
  for (const [t, who] of opened) {
    if (who.length < SEEN.holders || (had.get(t)?.length ?? 0) > SEEN.had * who.length || taken.has(t)) continue;
    const left = new Map<number, number[]>();
    for (const f of who) { const y = b.funds.get(f)!; for (const [s, p] of a.funds.get(f)!) if (!p.odd && !y.has(s) && !out.link.has(s)) push(left, s, y.get(t)!.sh / p.sh); }
    let best: (Link & { n: number }) | null = null;
    for (const [s, l] of left) {
      if (l.length < SEEN.holders || l.length < SEEN.left * who.length) continue;
      const c = commonest(l), p = b.ref.get(s), q = b.ref.get(t);
      if (c.n < SEEN.least || c.n < SEEN.sure * l.length || !nearTo(c.middle, c.f, SEEN.middle) || p == null || q == null || !nearTo(q * c.f, p, SEEN.priceNow)) continue;
      if (!best || c.n > best.n || (c.n === best.n && s < best.to)) best = { to: s, f: 1 / tidy(c.f), n: c.n };
    }
    if (best) out.link.set(t, { to: best.to, f: best.f });
  }
}

/** What the second program says, as it comes out of its JSON. */
export type SeenTwo = { split: Record<string, number>; link: Record<string, [number, number]> };
/** Only what both saw stands; the rest is unclear and no change is told of it. stored: the site's own splits. */
export function settle(one: Seen, two: SeenTwo, stored: ReadonlyMap<number, number>, a: Quarter, b: Quarter): Basis {
  const out: Basis = { factor: new Map(), unclear: new Set(), renamed: new Map() }, other = new Map(Object.entries(two.split).map(([s, f]) => [Number(s), f])), link = new Map(Object.entries(two.link).map(([s, [to, f]]) => [Number(s), { to, f }])), into = new Map<number, number[]>();
  const agreed = new Map<number, Link>(), quarrel = new Set<number>();
  for (const s of new Set([...one.link.keys(), ...link.keys()])) {
    const x = one.link.get(s), y = link.get(s);
    if (x && y && x.to === y.to && nearTo(x.f, y.f, SEEN.middle)) { agreed.set(s, x); push(into, x.to, x.f); } else for (const k of [s, x?.to, y?.to]) if (k != null) quarrel.add(k);
  }
  const small = (f: number) => f < SEEN.small && f > 1 / SEEN.small;
  for (const s of new Set([...one.split.keys(), ...other.keys(), ...stored.keys()])) {
    if (agreed.has(s)) continue; // the ratio of the following number has any split in it
    const x = one.split.get(s), y = other.get(s), own = stored.get(s), early = into.get(s)?.find((f) => [y, own].some((g) => g != null && nearTo(f, g, SEEN.middle)));
    const p = a.ref.get(s), q = b.ref.get(s), fits = (f: number) => p != null && q != null && (q / p) * f <= SEEN.price && (q / p) * f >= 1 / SEEN.price;
    let f: number | null = null, clear = true;
    if (x != null && (y == null ? small(x) : nearTo(x, y, SEEN.middle) && fits(x))) f = x;
    else if (x == null && early != null) f = early;
    else if (x != null || y != null) clear = false;
    if (clear && own != null && own !== 1) { if (f != null) clear = nearTo(f, own, SEEN.middle); else if ((one.both.get(s) ?? 0) < SEEN.holders) f = own; else clear = false; }
    if (!clear) out.unclear.add(s); else if (f != null) out.factor.set(s, f);
  }
  for (const s of quarrel) out.unclear.add(s);
  // one that goes into a stock that went itself, or into one not settled, is not settled either
  for (let more = true; more;) { more = false; for (const [s, l] of agreed) if (out.unclear.has(s) || out.unclear.has(l.to) || agreed.has(l.to)) { agreed.delete(s); out.unclear.add(s).add(l.to); more = true; } }
  for (const [s, l] of agreed) out.renamed.set(s, l);
  for (const s of out.unclear) out.factor.delete(s);
  return out;
}

/** A quarter's shares on the later quarter's basis: splits taken out (of the earlier one), a stock that went counted as the one that follows it (at both ends). */
export function onBasis(q: Quarter, basis: Basis, end: "before" | "now"): Quarter {
  const funds: Quarter["funds"] = new Map();
  for (const [fund, book] of q.funds) {
    const out = new Map<number, Line>();
    for (const [s, p] of book) {
      const r = basis.renamed.get(s), t = r?.to ?? s, f = r?.f ?? (end === "before" ? basis.factor.get(s) ?? 1 : 1), had = out.get(t);
      out.set(t, !had ? (f === 1 ? p : { ...p, sh: p.sh * f }) : { sh: had.sh + p.sh * f, val: had.val == null || p.val == null ? null : had.val + p.val, odd: !!had.odd || !!p.odd });
    }
    funds.set(fund, out);
  }
  return { funds, ref: q.ref };
}
