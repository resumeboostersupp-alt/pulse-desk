// fund1 (2026-12-30-fund1-what-funds-hold): which report counts, which unit its values are in, and which reports tell the
// same shares twice. The numbers are the register entry's. Pure.
import type { Pos, Report, Role } from "./tables.ts";

export const DOLLARS_FROM = "2023-01-03";
export const RULES = { refManagers: 3, unitStocks: 5, odd: 5, declaredShare: 0.8, declaredLeast: 3, silentShare: 0.9, silentLeast: 20 } as const;
export const middle = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const earlier = (a: Report, b: Report) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : a.acc < b.acc ? -1 : 1);

/** Gives every report its role. The first holdings report of a manager counts and is never replaced. */
export function giveRoles(reports: Iterable<Report>): { onlyCorrected: number } {
  const seen = new Set<string>(), managers = new Set<string>();
  for (const r of [...reports].sort(earlier)) {
    let role: Role = "again";
    if (r.form.startsWith("13F-NT")) role = "notice";
    else {
      managers.add(r.cik);
      if (r.form.endsWith("/A")) role = r.amend.startsWith("NEW") ? "added" : "corrected";
      else if (!seen.has(r.cik)) { role = "first"; seen.add(r.cik); }
    }
    r.role = role;
  }
  return { onlyCorrected: managers.size - seen.size };
}

const shares = (r: Report): Pos[] => [...r.pos.values()].filter((p) => p.pc === 0);
/** How many of b's stocks stand in a with the same number of shares, on a line or in total. */
export function sameIn(a: Report, b: Report): number {
  let n = 0;
  for (const p of shares(b)) { const o = a.pos.get(`${p.k}0`); if (o && (o.sh === p.sh || o.parts?.includes(p.sh))) n++; }
  return n;
}
/** Child report -> the report that already tells its shares. Only first reports are looked at. */
export function findTwice(reports: Iterable<Report>): Map<string, { of: string; how: "named" | "same list" }> {
  const first = [...reports].filter((r) => r.role === "first" && r.pos.size), out = new Map<string, { of: string; how: "named" | "same list" }>();
  const byCik = new Map(first.map((r) => [r.cik, r])), byFile = new Map(first.filter((r) => r.fileNo).map((r) => [r.fileNo, r]));
  for (const a of [...first].sort(earlier)) for (const o of a.others) {
    const b = (o.cik && byCik.get(o.cik)) || (o.fileNo && byFile.get(o.fileNo)) || null;
    if (!b || b === a || out.has(b.acc) || out.get(a.acc)?.of === b.acc) continue;
    const n = shares(b).length, same = sameIn(a, b);
    if (same >= RULES.declaredLeast && same >= RULES.declaredShare * n) out.set(b.acc, { of: a.acc, how: "named" });
  }
  // Without a name: reports that share many rare pairs of stock and number of shares are laid side by side.
  const big = first.filter((r) => shares(r).length >= RULES.silentLeast), ids = new Map<string, number>(), at = new Map<number, number[]>();
  big.forEach((r, i) => { for (const p of shares(r)) for (const sh of new Set([p.sh, ...(p.parts ?? [])])) {
    const id = ids.get(p.k) ?? ids.set(p.k, ids.size).get(p.k)!, key = id * 2 ** 31 + (sh % 2 ** 31), l = at.get(key);
    if (!l) at.set(key, [i]); else if (l.length <= 50 && l[l.length - 1] !== i) l.push(i);
  } });
  const pairs = new Map<number, number>();
  for (const l of at.values()) if (l.length > 1 && l.length <= 50) for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) { const k = l[x] * big.length + l[y]; pairs.set(k, (pairs.get(k) ?? 0) + 1); }
  for (const [k, n] of [...pairs].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    const x = big[Math.floor(k / big.length)], y = big[k % big.length], nx = shares(x).length, ny = shares(y).length;
    if (n < 0.5 * Math.min(nx, ny)) continue;
    // the smaller is the double; then the one filed later; then the higher number
    const child = nx !== ny ? (nx < ny ? x : y) : x.filed !== y.filed ? (x.filed > y.filed ? x : y) : Number(x.cik) > Number(y.cik) ? x : y, main = child === x ? y : x;
    if (out.has(child.acc) || out.has(main.acc)) continue;
    if (sameIn(main, child) >= RULES.silentShare * shares(child).length) out.set(child.acc, { of: main.acc, how: "same list" });
  }
  return out;
}

export type Unit = { factor: number | null; why: "as stated" | "not checked" | "thousands though stated in dollars" | "dollars though stated in thousands" | "unit not clear" };
export const statedFactor = (filed: string): number => (filed < DOLLARS_FROM ? 1000 : 1);
/** The unit from the middle ratio of a report's prices to the references. */
export function unitFrom(filed: string, ratio: number | null, n: number): Unit {
  const s = statedFactor(filed);
  if (n < RULES.unitStocks || ratio == null) return { factor: s, why: "not checked" };
  if (ratio >= 0.5 && ratio <= 2) return { factor: s, why: "as stated" };
  if (ratio >= 500 && ratio <= 2000) return { factor: s / 1000, why: "dollars though stated in thousands" };
  if (ratio >= 1 / 2000 && ratio <= 1 / 500) return { factor: s * 1000, why: "thousands though stated in dollars" };
  return { factor: null, why: "unit not clear" };
}
/** A stock's reference: the middle value over shares of the reports given, three or more. */
export function references(reports: Iterable<Report>, factor: (r: Report) => number | null): Map<string, number> {
  const by = new Map<string, number[]>(), out = new Map<string, number>();
  for (const r of reports) { const f = factor(r); if (f) for (const p of shares(r)) if (p.val > 0) (by.get(p.k) ?? by.set(p.k, []).get(p.k)!).push((p.val * f) / p.sh); }
  for (const [k, l] of by) if (l.length >= RULES.refManagers) out.set(k, middle(l));
  return out;
}
export type Cleaned = { units: Map<string, Unit>; refs: Map<string, number>; twice: ReturnType<typeof findTwice>; onlyCorrected: number };
/** Roles, doubles, then units and references, the second time after mending. Every report with holdings gets a unit, corrections too. */
export function clean(reports: ReadonlyMap<string, Report>): Cleaned {
  const all = [...reports.values()], { onlyCorrected } = giveRoles(all), twice = findTwice(all), counted = all.filter((r) => r.role === "first" && !twice.has(r.acc)), units = new Map<string, Unit>();
  const judge = (refs: Map<string, number>) => { for (const r of all) {
    if (!r.pos.size) continue;
    const s = statedFactor(r.filed), ratios = shares(r).filter((p) => p.val > 0 && refs.has(p.k)).map((p) => (p.val * s) / p.sh / refs.get(p.k)!);
    units.set(r.acc, unitFrom(r.filed, ratios.length ? middle(ratios) : null, ratios.length));
  } };
  judge(references(counted, (r) => statedFactor(r.filed)));
  const refs = references(counted, (r) => units.get(r.acc)?.factor ?? null);
  judge(refs);
  return { units, refs, twice, onlyCorrected };
}
/** Is a line's price more than five times, or under a fifth of, the stock's reference? Unknown without either. */
export function isOdd(p: { sh: number; val: number }, factor: number | null, ref: number | undefined): boolean {
  if (!factor || !ref || !(p.val > 0)) return false;
  const r = (p.val * factor) / p.sh / ref;
  return r > RULES.odd || r < 1 / RULES.odd;
}
