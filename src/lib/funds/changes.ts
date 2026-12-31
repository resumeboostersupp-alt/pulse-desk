// fund2 (rules: register 2026-12-30-fund1-what-funds-hold, "position" and "lists"): the changes between two quarter ends, made
// out of the stored packs instead of the SEC's raw tables. Run by scripts/fund-changes.mjs on the GitHub Actions runner; the
// second program (scripts/fund1-second.py packs) reads the same packs with its own reader and must agree before anything is
// posted. Works with one quarter as well: then there are holders and biggest bets, and no change is told. Pure.
import { basisOf, listsOf, movesOf, stockLines, turnover, type Basis, type Line, type Lists, type Move, type Quarter, type StockLine } from "./moves.ts";
import type { PaperKind } from "./names.ts";
import { packHolders, unpackHeld, type Holder } from "./pack.ts";

export const CHANGES_VERSION = 1;
/** A list on the page is at most this long; a stock's line names this many holders, buyers and sellers. */
export const KEEP = { list: 40, holders: 25, movers: 10, leastChanged: 3 } as const;
export type PackedReport = { accession: string; cik: string; role: string; double_of: string | null; held: string };
/** A stock's stored line. bets: counted by the reader from the full values; the packs hold thousands only. */
export type StockRef = { s: number; ref: number | null; holders: number; shares: number; bets: number; kind: PaperKind };

/** A quarter out of its packs: first reports, no doubles, shares only. Money is unknown where the report's unit is not clear. */
export function quarterFromPacks(reports: Iterable<PackedReport>, refs: readonly StockRef[]): Quarter {
  const funds: Quarter["funds"] = new Map();
  for (const r of reports) if (r.role === "first" && !r.double_of) {
    const m = new Map<number, Line>();
    for (const h of unpackHeld(Buffer.from(r.held, "base64"))) if (h.pc === 0) m.set(h.s, { sh: h.sh, val: h.val, odd: h.odd });
    funds.set(r.cik, m);
  }
  return { funds, ref: new Map(refs.flatMap((r) => (r.ref == null ? [] : [[r.s, r.ref] as [number, number]]))) };
}

/** For each stock: its largest holders, and who bought and who sold most, by shares; largest holding first. */
export function holdersOf(b: Quarter, moves: readonly Move[]): Map<number, Holder[]> {
  const all = new Map<number, Holder[]>(), out = new Map<number, Holder[]>(), told = new Map<string, Map<number, Move>>();
  for (const m of moves) (told.get(m.fund) ?? told.set(m.fund, new Map()).get(m.fund)!).set(m.s, m);
  const add = (s: number, h: Holder) => { const l = all.get(s); if (l) l.push(h); else all.set(s, [h]); };
  for (const [cik, book] of b.funds) for (const [s, p] of book) if (!p.odd) { const m = told.get(cik)?.get(s); add(s, { cik, now: p.sh, before: m?.before ?? 0, told: m?.told ?? null }); }
  for (const m of moves) if (m.told === "closed") add(m.s, { cik: m.fund, now: 0, before: m.before, told: "closed" });
  const byId = (x: Holder, y: Holder) => Number(x.cik) - Number(y.cik), d = (h: Holder) => (h.told === "bought" || h.told === "new" || h.told === "sold" || h.told === "closed" ? h.now - h.before : 0);
  for (const [s, l] of all) {
    const keep = new Set([
      ...l.filter((h) => h.now > 0).sort((x, y) => y.now - x.now || byId(x, y)).slice(0, KEEP.holders),
      ...l.filter((h) => d(h) > 0).sort((x, y) => d(y) - d(x) || byId(x, y)).slice(0, KEEP.movers),
      ...l.filter((h) => d(h) < 0).sort((x, y) => d(x) - d(y) || byId(x, y)).slice(0, KEEP.movers),
    ]);
    out.set(s, [...keep].sort((x, y) => y.now - x.now || byId(x, y)));
  }
  return out;
}

/** What is posted for one stock. Without an earlier quarter every change is null: not known, never zero. bought and sold are null too when the money of any change is not known. */
export type ChangeRow = { s: number; holders: number; shares: number; buyers: number | null; sellers: number | null; opened: number | null; closed: number | null; bought: number | null; sold: number | null; top: string };
/** A row of a list on the page. was: holders a quarter earlier. */
export type ListRow = { s: number; holders: number; was: number | null; value: number | null; buyers: number | null; sellers: number | null; opened: number | null; closed: number | null; net: number | null; bets: number };
export type ListName = keyof Lists;
export type Group = "stocks" | "funds";
export type Told = { v: number; quarter: string; before: string | null; managers: number; both: number | null; splits: number; splitsStored: number; renamed: number; unclear: number; changes: number | null };
export type Blob = Told & { lists: Record<Group, Partial<Record<ListName, ListRow[]>>>; basis: { factor: Array<[number, number]>; unclear: number[]; renamed: Array<[number, number, number]> } };
export const groupOf = (k: PaperKind | undefined): Group | null => (k === "fund" ? "funds" : k === "other" ? null : "stocks");

export type Changes = { basis: Basis; moves: Move[]; lines: Map<number, StockLine>; turned: Array<{ c: string; t: number }> };
export function changesOf(a: Quarter | null, b: Quarter, stored: ReadonlyMap<number, number>, refs: readonly StockRef[]): Changes {
  const basis: Basis = a ? basisOf(a, b, stored) : { factor: new Map(), unclear: new Set(), renamed: new Map() }, moves = a ? movesOf(a, b, basis) : [], lines = stockLines(b, moves), bets = new Map(refs.map((r) => [r.s, r.bets])), turned: Changes["turned"] = [];
  for (const l of lines.values()) l.bets = bets.get(l.s) ?? 0;
  // movesOf tells one manager after the other, so each one's changes stand together
  if (a) for (let i = 0; i < moves.length;) { let n = i; while (n < moves.length && moves[n].fund === moves[i].fund) n++; const t = turnover(moves[i].fund, a, b, moves.slice(i, n)); if (t != null) turned.push({ c: moves[i].fund, t }); i = n; }
  return { basis, moves, lines, turned };
}
/** The packs must give back the holders the reader counted when it stored the quarter. */
export const apartFrom = (lines: ReadonlyMap<number, StockLine>, refs: readonly StockRef[]): number => refs.filter((r) => { const l = lines.get(r.s); return !l || l.holders !== r.holders || Math.abs(l.shares - r.shares) > 1e-6 * Math.max(1, r.shares); }).length;

export function shapeChanges(quarter: string, before: string | null, a: Quarter | null, b: Quarter, c: Changes, refs: readonly StockRef[], refsBefore: readonly StockRef[], splitsStored: number): { rows: ChangeRow[]; blob: Blob } {
  const known = new Set(refs.map((r) => r.s)), kind = new Map([...refsBefore, ...refs].map((r) => [r.s, r.kind])), was = new Map(refsBefore.map((r) => [r.s, r.holders])), who = holdersOf(b, c.moves), pair = a != null;
  for (const [from, r] of c.basis.renamed) { if (!kind.has(r.to) && kind.has(from)) kind.set(r.to, kind.get(from)!); was.set(r.to, was.get(from) ?? 0); }
  const n = (x: number) => (pair ? x : null);
  const rows = [...c.lines.values()].filter((l) => known.has(l.s) || l.buyers + l.sellers >= KEEP.leastChanged).sort((x, y) => x.s - y.s).map((l): ChangeRow => ({ s: l.s, holders: l.holders, shares: l.shares, buyers: n(l.buyers), sellers: n(l.sellers), opened: n(l.opened), closed: n(l.closed), bought: pair && !l.noMoney ? l.bought : null, sold: pair && !l.noMoney ? l.sold : null, top: packHolders(who.get(l.s) ?? []).toString("base64") }));
  const lists: Blob["lists"] = { stocks: {}, funds: {} };
  for (const g of ["stocks", "funds"] as const) {
    const l = listsOf(new Map([...c.lines].filter(([s]) => groupOf(kind.get(s)) === g)), KEEP.list);
    for (const k of Object.keys(l) as ListName[]) if (pair || k === "widelyHeld" || k === "biggestBets") lists[g][k] = l[k].map((s) => { const x = c.lines.get(s)!; return { s, holders: x.holders, was: pair ? was.get(s) ?? null : null, value: x.value, buyers: n(x.buyers), sellers: n(x.sellers), opened: n(x.opened), closed: n(x.closed), net: pair && !x.noMoney ? x.bought - x.sold : null, bets: x.bets }; });
  }
  const both = a ? [...a.funds.keys()].filter((f) => b.funds.has(f)).length : null;
  return { rows, blob: { v: CHANGES_VERSION, quarter, before, managers: b.funds.size, both, splits: c.basis.factor.size, splitsStored, renamed: c.basis.renamed.size, unclear: c.basis.unclear.size, changes: a ? c.moves.filter((m) => m.told !== "same" && m.told !== "not told").length : null, lists, basis: { factor: [...c.basis.factor], unclear: [...c.basis.unclear], renamed: [...c.basis.renamed].map(([s, r]) => [s, r.to, r.f]) } } };
}
export const basisFrom = (b: Blob["basis"]): Basis => ({ factor: new Map(b.factor), unclear: new Set(b.unclear), renamed: new Map(b.renamed.map(([s, to, f]) => [s, { to, f }])) });

/** What the second program says of the same packs. bets there come from rounded money, so a few may differ. */
export type Second = { stocks: Record<string, { holders: number; shares: number; buyers: number; sellers: number; opened: number; closed: number; bought: number; sold: number; noMoney: number; bets: number }>; lists: Lists; funds: Record<string, [number, number, number, number]>; split: Record<string, number>; renamed: Record<string, [number, number]>; unclear: number[] };
export const BETS_APART = 0.05;
/** Where the two programs differ, in words without a stock's name; empty when they agree. */
export function differences(c: Changes, two: Second): string[] {
  const out: string[] = [], near = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x), Math.abs(y));
  if (c.lines.size !== Object.keys(two.stocks).length) out.push(`${c.lines.size} stocks against ${Object.keys(two.stocks).length}`);
  const bad = new Map<string, number>(), note = (f: string) => bad.set(f, (bad.get(f) ?? 0) + 1);
  let bets = 0, betsApart = 0;
  for (const l of c.lines.values()) {
    const o = two.stocks[l.s];
    if (!o) { note("missing"); continue; }
    for (const f of ["holders", "buyers", "sellers", "opened", "closed", "noMoney"] as const) if (l[f] !== o[f]) note(f);
    for (const f of ["shares", "bought", "sold"] as const) if (!near(l[f], o[f])) note(f);
    bets += l.bets; betsApart += Math.abs(l.bets - o.bets);
  }
  for (const [f, n] of bad) out.push(`${f} of ${n} stocks`);
  if (betsApart > BETS_APART * Math.max(20, bets)) out.push(`biggest bets: ${betsApart} of ${bets}`);
  const mine = new Map<string, [number, number, number, number]>(), at = { bought: 0, sold: 1, new: 2, closed: 3 } as const;
  for (const m of c.moves) if (m.told !== "same" && m.told !== "not told") (mine.get(m.fund) ?? mine.set(m.fund, [0, 0, 0, 0]).get(m.fund)!)[at[m.told]]++;
  const people = new Set([...mine.keys(), ...Object.keys(two.funds)]);
  let who = 0;
  for (const f of people) if (String(mine.get(f)) !== String(two.funds[f])) who++;
  if (who) out.push(`changes of ${who} managers`);
  const lists = listsOf(c.lines);
  for (const k of Object.keys(lists) as ListName[]) if (k !== "biggestBets" && String(lists[k]) !== String(two.lists[k])) out.push(`the list ${k}`);
  const sorted = (l: Array<Array<number>>) => JSON.stringify(l.map((x) => x.map((v) => Math.round(v * 1e6) / 1e6)).sort((x, y) => x[0] - y[0]));
  if (sorted([...c.basis.factor]) !== sorted(Object.entries(two.split).map(([s, f]) => [Number(s), f]))) out.push("splits");
  if (sorted([...c.basis.renamed].map(([s, r]) => [s, r.to, r.f])) !== sorted(Object.entries(two.renamed).map(([s, r]) => [Number(s), ...r]))) out.push("new numbers");
  if (sorted([...c.basis.unclear].map((s) => [s])) !== sorted(two.unclear.map((s) => [s]))) out.push("unclear splits");
  return out;
}
