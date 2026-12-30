// fund1 (2026-12-30-fund1-what-funds-hold, "position" and "lists"): what managers bought and sold between two quarter
// ends, and the lists for round 2's tab. The second program is scripts/fund1-second.py, written apart. Pure.
import { isOdd, middle, type Cleaned } from "./clean.ts";
import type { Report } from "./tables.ts";

export const MOVES = { reportShares: 10_000, reportMoney: 200_000, splitHolders: 10, splitShare: 0.3, splitNear: 0.005, splitPrice: 1.5, numberHolders: 10, numberLeft: 0.1, numberNow: 0.6, numberSame: 0.3, betShare: 0.1, betTop: 3 } as const;
/** The usual splits, new shares for one old. */
export const USUAL = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 100, 3 / 2, 4 / 3, 5 / 4].flatMap((r) => [r, 1 / r]);
/** A manager's shares at one quarter end (no puts, no calls). `val` is its own value, in whatever unit: only shares of the whole are taken from it. */
export type Line = { sh: number; val: number | null; odd?: boolean };
/** Only first reports, no doubles. ref: a stock's reference price. */
export type Quarter = { funds: Map<string, Map<number, Line>>; ref: Map<number, number> };
/** A quarter out of the reports as read: the first ones, without doubles, shares only. */
export function quarterOf(reports: Iterable<Report>, c: Cleaned, no: (k: string) => number): Quarter {
  const funds: Quarter["funds"] = new Map();
  for (const r of reports) if (r.role === "first" && r.pos.size && !c.twice.has(r.acc)) {
    const f = c.units.get(r.acc)?.factor ?? null;
    funds.set(r.cik, new Map([...r.pos.values()].filter((p) => p.pc === 0).map((p) => [no(p.k), { sh: p.sh, val: p.val, odd: isOdd(p, f, c.refs.get(p.k)) }])));
  }
  return { funds, ref: new Map([...c.refs].map(([k, v]) => [no(k), v])) };
}
export type Told = "bought" | "sold" | "new" | "closed" | "same" | "not told";
export type Move = { fund: string; s: number; told: Told; before: number; now: number; money: number | null };

const usual = (r: number): number | null => USUAL.find((u) => Math.abs(r / u - 1) <= MOVES.splitNear) ?? null;
/** The commonest usual ratio among the ratios given with how many have it; ties by the smaller ratio. */
function commonRatio(ratios: readonly number[], withOne: boolean): { f: number; n: number } | null {
  const n = new Map<number, number>();
  for (const r of ratios) { const u = withOne && Math.abs(r - 1) <= 1e-9 ? 1 : usual(r); if (u) n.set(u, (n.get(u) ?? 0) + 1); }
  const [b] = [...n].sort((a, z) => z[1] - a[1] || a[0] - z[0]);
  return b ? { f: b[0], n: b[1] } : null;
}
export type Basis = { factor: Map<number, number>; unclear: Set<number>; renamed: Map<number, { to: number; f: number }> };
/** Splits and new numbers between two quarter ends. `stored`: the site's own splits, new shares for one old. */
export function basisOf(a: Quarter, b: Quarter, stored: ReadonlyMap<number, number> = new Map()): Basis {
  const both = [...a.funds.keys()].filter((f) => b.funds.has(f)), ratios = new Map<number, number[]>(), before = new Map<number, string[]>(), now = new Map<number, string[]>();
  const push = <T,>(m: Map<number, T[]>, k: number, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  for (const f of both) {
    const x = a.funds.get(f)!, y = b.funds.get(f)!;
    for (const [s, p] of x) { push(before, s, f); const q = y.get(s); if (q) push(ratios, s, q.sh / p.sh); }
    for (const s of y.keys()) push(now, s, f);
  }
  const out: Basis = { factor: new Map(), unclear: new Set(), renamed: new Map() };
  const told = new Map<number, number>();
  for (const [s, l] of ratios) {
    if (l.length < MOVES.splitHolders) continue;
    const c = commonRatio(l, false), p = a.ref.get(s), q = b.ref.get(s);
    if (!c || c.n < MOVES.splitShare * l.length || !p || !q) continue;
    const off = (q / p) * c.f;
    if (off <= MOVES.splitPrice && off >= 1 / MOVES.splitPrice) told.set(s, c.f);
  }
  for (const [s, f] of stored) if (f !== 1) { const t = told.get(s); if (t && Math.abs(t / f - 1) > MOVES.splitNear) out.unclear.add(s); else out.factor.set(s, f); }
  for (const [s, f] of told) if (!out.factor.has(s) && !out.unclear.has(s)) out.factor.set(s, f);
  for (const [s, had] of [...before].sort((x, y) => x[0] - y[0])) {
    if (had.length < MOVES.numberHolders || (ratios.get(s)?.length ?? 0) > MOVES.numberLeft * had.length) continue;
    const next = new Map<number, number[]>();
    for (const f of had) for (const [t, q] of b.funds.get(f)!) if (!a.funds.get(f)!.has(t)) push(next, t, q.sh / a.funds.get(f)!.get(s)!.sh);
    const best = [...next].filter(([t, l]) => l.length >= MOVES.numberNow * had.length && (ratios.get(t)?.length ?? 0) <= MOVES.numberLeft * now.get(t)!.length).sort((x, y) => y[1].length - x[1].length || x[0] - y[0])[0];
    const c = best && commonRatio(best[1], true);
    if (c && c.n >= MOVES.numberSame * best[1].length) out.renamed.set(s, { to: best[0], f: c.f });
  }
  return out;
}

/** Every change of every manager with a report at both ends. */
export function movesOf(a: Quarter, b: Quarter, basis: Basis): Move[] {
  const out: Move[] = [];
  for (const [fund, x] of a.funds) {
    const y = b.funds.get(fund);
    if (!y) continue;
    const old = new Map<number, { sh: number; odd: boolean }>();
    for (const [s, p] of x) {
      const r = basis.renamed.get(s), t = r?.to ?? s, f = r?.f ?? basis.factor.get(s) ?? 1, had = old.get(t);
      old.set(t, { sh: (had?.sh ?? 0) + p.sh * f, odd: !!p.odd || !!had?.odd });
    }
    for (const s of new Set([...old.keys(), ...y.keys()])) {
      if (basis.unclear.has(s)) continue;
      const p = old.get(s), q = y.get(s), was = p?.sh ?? 0, is = q?.sh ?? 0, price = b.ref.get(s) ?? (a.ref.has(s) ? a.ref.get(s)! / (basis.factor.get(s) ?? 1) : null), d = is - was;
      const small = (n: number) => n < MOVES.reportShares && price != null && n * price < MOVES.reportMoney;
      let told: Told;
      if (p?.odd || q?.odd) told = "not told";
      else if (!p) told = small(is) ? "not told" : "new";
      else if (!q) told = small(was) ? "not told" : "closed";
      else told = Math.abs(d) <= 1e-6 * Math.max(was, is) ? "same" : d > 0 ? "bought" : "sold";
      out.push({ fund, s, told, before: was, now: is, money: price == null ? null : d * price });
    }
  }
  return out;
}

export type StockLine = { s: number; holders: number; shares: number; value: number | null; buyers: number; sellers: number; opened: number; closed: number; bought: number; sold: number; noMoney: number; bets: number };
/** One line a stock: who holds it at the later end, who bought and who sold since the earlier one. Without an earlier quarter the changes are null in the lists. */
export function stockLines(b: Quarter, moves: readonly Move[]): Map<number, StockLine> {
  const out = new Map<number, StockLine>(), of = (s: number) => out.get(s) ?? out.set(s, { s, holders: 0, shares: 0, value: null, buyers: 0, sellers: 0, opened: 0, closed: 0, bought: 0, sold: 0, noMoney: 0, bets: 0 }).get(s)!;
  for (const m of b.funds.values()) {
    const own = [...m].filter(([, p]) => p.val != null && !p.odd), all = own.reduce((n, [, p]) => n + p.val!, 0);
    for (const [s, p] of m) if (!p.odd) { const l = of(s); l.holders++; l.shares += p.sh; }
    if (all > 0) for (const [s, p] of own.sort((x, y) => y[1].val! - x[1].val! || x[0] - y[0]).slice(0, MOVES.betTop)) if (p.val! >= MOVES.betShare * all) of(s).bets++;
  }
  for (const l of out.values()) { const p = b.ref.get(l.s); l.value = p == null ? null : l.shares * p; }
  for (const m of moves) {
    if (m.told === "same" || m.told === "not told") continue;
    const l = of(m.s), buys = m.told === "bought" || m.told === "new";
    if (buys) l.buyers++; else l.sellers++;
    if (m.told === "new") l.opened++;
    if (m.told === "closed") l.closed++;
    if (m.money == null) l.noMoney++; else if (buys) l.bought += m.money; else l.sold -= m.money;
  }
  return out;
}
export type Lists = Record<"mostBought" | "mostSold" | "newPositions" | "closedPositions" | "widelyHeld" | "biggestBets", number[]>;
/** The six lists, stock numbers in order. A stock with a change whose money is not known is left out of the two money lists. */
export function listsOf(lines: ReadonlyMap<number, StockLine>, most = 100): Lists {
  const all = [...lines.values()], cents = (n: number) => Math.round(n * 100), net = (l: StockLine) => cents(l.bought) - cents(l.sold), money = all.filter((l) => !l.noMoney);
  const pick = (from: StockLine[], score: (l: StockLine) => number, many: (l: StockLine) => number) => from.filter((l) => score(l) > 0).sort((x, y) => score(y) - score(x) || many(y) - many(x) || x.s - y.s).slice(0, most).map((l) => l.s);
  return { mostBought: pick(money, net, (l) => l.buyers), mostSold: pick(money, (l) => -net(l), (l) => l.sellers), newPositions: pick(all, (l) => l.opened, (l) => l.holders), closedPositions: pick(all, (l) => l.closed, (l) => l.holders), widelyHeld: pick(all, (l) => l.holders, (l) => l.holders), biggestBets: pick(all, (l) => l.bets, (l) => l.holders) };
}
/** A manager's page: its positions with what changed, largest first, those closed last; and how much of its list turned over. */
export function fundPage(fund: string, b: Quarter, moves: readonly Move[] | null) {
  const own = b.funds.get(fund) ?? new Map<number, Line>(), mine = new Map((moves ?? []).filter((m) => m.fund === fund).map((m) => [m.s, m])), all = [...own.values()].reduce((n, p) => n + (p.val ?? 0), 0);
  const rows = [...own].map(([s, p]) => ({ s, shares: p.sh, value: p.val, part: p.val != null && all > 0 ? p.val / all : null, told: mine.get(s)?.told ?? null, change: mine.has(s) ? mine.get(s)!.now - mine.get(s)!.before : null })).sort((x, y) => (y.value ?? -1) - (x.value ?? -1) || x.s - y.s);
  return { rows, closed: [...mine.values()].filter((m) => m.told === "closed").map((m) => ({ s: m.s, before: m.before, money: m.money })).sort((x, y) => (x.money ?? 0) - (y.money ?? 0) || x.s - y.s) };
}
/** A stock's holders at the later end, most shares first, with each one's change. */
export function stockPage(s: number, b: Quarter, moves: readonly Move[] | null) {
  const mine = new Map((moves ?? []).filter((m) => m.s === s).map((m) => [m.fund, m]));
  const holders = [...b.funds].filter(([, m]) => m.has(s)).map(([fund, m]) => ({ fund, shares: m.get(s)!.sh, told: mine.get(fund)?.told ?? null })).sort((x, y) => y.shares - x.shares || (x.fund < y.fund ? -1 : 1));
  return { holders, closed: [...mine.values()].filter((m) => m.told === "closed").map((m) => m.fund).sort() };
}
/** The smaller of bought and sold money over the middle of the two lists' worth. Null when either end is not known. */
export function turnover(fund: string, a: Quarter, b: Quarter, moves: readonly Move[]): number | null {
  const worth = (q: Quarter) => { let n = 0; for (const [s, p] of q.funds.get(fund) ?? []) { const r = q.ref.get(s); if (r) n += r * p.sh; } return n; }, x = worth(a), y = worth(b);
  if (!(x > 0) || !(y > 0)) return null;
  let buy = 0, sell = 0;
  for (const m of moves) if (m.fund === fund && m.money != null && m.told !== "not told") { if (m.money > 0) buy += m.money; else sell -= m.money; }
  return Math.min(buy, sell) / middle([x, y]);
}
