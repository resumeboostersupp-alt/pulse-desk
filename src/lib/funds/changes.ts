// fund2 (rules: register 2026-12-30-fund1-what-funds-hold, "position" and "lists"): the changes between two quarter ends, made
// out of the stored packs instead of the SEC's raw tables. Run by scripts/fund-changes.mjs on the GitHub Actions runner; the
// second program (scripts/fund1-second.py packs) reads the same packs with its own reader and must agree before anything is
// posted. Works with one quarter as well: then there are holders and biggest bets, and no change is told. Pure.
import { isFit, onBasis, see, settle, type Basis, type Seen, type SeenTwo } from "./basis.ts";
import { listsOf, movesOf, restsOnOne, stockLines, turnover, type Line, type Lists, type Move, type Quarter, type StockLine } from "./moves.ts";
import type { PaperKind } from "./names.ts";
import { packHolders, unpackHeld, type Holder } from "./pack.ts";

/** 2: the rules of 2027-01-02-fund2b-changes-read-right. Lists of another version are not read. */
export const CHANGES_VERSION = 2;
/** A list on the page is at most this long; a stock's line names this many holders, buyers and sellers. */
export const KEEP = { list: 40, holders: 25, movers: 10, leastChanged: 3 } as const;
export type PackedReport = { accession: string; cik: string; role: string; double_of: string | null; unit: number; held: string };
/** A stock's stored line. bets: counted by the reader from the full values; the packs hold thousands only. */
export type StockRef = { s: number; ref: number | null; holders: number; shares: number; bets: number; kind: PaperKind };

/** A quarter out of its packs: first reports that are fit, no doubles, shares only. Who was left out as not fit stands beside it, and what all of them hold, to be laid beside the store's own count. */
export type FromPacks = Quarter & { unfit: string[]; all: Map<number, { holders: number; shares: number }> };
export function quarterFromPacks(reports: Iterable<PackedReport>, refs: readonly StockRef[]): FromPacks {
  const funds: Quarter["funds"] = new Map(), unfit: string[] = [], all: FromPacks["all"] = new Map();
  for (const r of reports) if (r.role === "first" && !r.double_of) {
    const m = new Map<number, Line>();
    for (const h of unpackHeld(Buffer.from(r.held, "base64"))) if (h.pc === 0) {
      m.set(h.s, { sh: h.sh, val: h.val, odd: h.odd });
      if (!h.odd) { const x = all.get(h.s); if (x) { x.holders++; x.shares += h.sh; } else all.set(h.s, { holders: 1, shares: h.sh }); }
    }
    if (isFit(Number(r.unit) !== 0, [...m.values()])) funds.set(r.cik, m); else unfit.push(r.cik);
  }
  return { funds, ref: new Map(refs.flatMap((r) => (r.ref == null ? [] : [[r.s, r.ref] as [number, number]]))), unfit, all };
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

/** What is posted for one stock. holders, shares: of fit reports, a stock's followers counted in; was: holders a quarter earlier, counted the same way. Without an earlier quarter, or where the stock is not settled, every change is null: not known, never zero. bought and sold are null too when the money of any change is not known. */
export type ChangeRow = { s: number; holders: number; shares: number; was: number | null; buyers: number | null; sellers: number | null; opened: number | null; closed: number | null; bought: number | null; sold: number | null; top: string };
/** A row of a list on the page. was: holders a quarter earlier. */
export type ListRow = { s: number; holders: number; was: number | null; value: number | null; buyers: number | null; sellers: number | null; opened: number | null; closed: number | null; net: number | null; bets: number };
export type ListName = keyof Lists;
export type Group = "stocks" | "funds";
export type Told = { v: number; quarter: string; before: string | null; managers: number; both: number | null; splits: number; splitsStored: number; renamed: number; unclear: number; /** money rows that rest on one manager, left out */ oneManager: number | null; changes: number | null };
export type Blob = Told & { lists: Record<Group, Partial<Record<ListName, ListRow[]>>>; basis: { factor: Array<[number, number]>; unclear: number[]; renamed: Array<[number, number, number]> }; /** managers whose first report is not fit to tell a change, by end */ unfit: { now: string[]; before: string[] } };
export const groupOf = (k: PaperKind | undefined): Group | null => (k === "fund" ? "funds" : k === "other" ? null : "stocks");

/** a, b: both quarters on one basis. */
export type Changes = { basis: Basis; a: Quarter | null; b: Quarter; moves: Move[]; lines: Map<number, StockLine>; turned: Array<{ c: string; t: number }> };
/** The changes on a settled basis (basisBetween); without an earlier quarter there are none. */
export function changesOf(a: Quarter | null, b: Quarter, basis: Basis): Changes {
  const a1 = a && onBasis(a, basis, "before"), b1 = onBasis(b, basis, "now"), moves = a1 ? movesOf(a1, b1, basis) : [], lines = stockLines(b1, moves), turned: Changes["turned"] = [];
  // movesOf tells one manager after the other, so each one's changes stand together
  if (a) for (let i = 0; i < moves.length;) { let n = i; while (n < moves.length && moves[n].fund === moves[i].fund) n++; const t = turnover(moves[i].fund, a, b, moves.slice(i, n)); if (t != null) turned.push({ c: moves[i].fund, t }); i = n; }
  return { basis, a: a1, b: b1, moves, lines, turned };
}
export const noBasis = (): Basis => ({ factor: new Map(), unclear: new Set(), renamed: new Map() });
/** What both programs see between two quarters, settled. */
export const basisBetween = (a: Quarter, b: Quarter, two: SeenTwo, stored: ReadonlyMap<number, number>, one: Seen = see(a, b)): Basis => settle(one, two, stored, a, b);
/** The packs must give back the holders the reader counted when it stored the quarter. */
export const apartFrom = (q: FromPacks, refs: readonly StockRef[]): number => refs.filter((r) => { const l = q.all.get(r.s); return !l || l.holders !== r.holders || Math.abs(l.shares - r.shares) > 1e-6 * Math.max(1, r.shares); }).length;

export function shapeChanges(quarter: string, before: string | null, c: Changes, refs: readonly StockRef[], refsBefore: readonly StockRef[], splitsStored: number, unfit: Blob["unfit"]): { rows: ChangeRow[]; blob: Blob } {
  const known = new Set(refs.map((r) => r.s)), kind = new Map([...refsBefore, ...refs].map((r) => [r.s, r.kind])), was = new Map<number, number>(), who = holdersOf(c.b, c.moves), pair = c.a != null;
  for (const book of c.a?.funds.values() ?? []) for (const [s, p] of book) if (!p.odd) was.set(s, (was.get(s) ?? 0) + 1);
  for (const [from, r] of c.basis.renamed) if (!kind.has(r.to) && kind.has(from)) kind.set(r.to, kind.get(from)!);
  const told = (s: number) => pair && !c.basis.unclear.has(s) && !c.basis.renamed.has(s), n = (s: number, x: number) => (told(s) ? x : null), none = { holders: 0, shares: 0, buyers: 0, sellers: 0, opened: 0, closed: 0, bought: 0, sold: 0, noMoney: 0 };
  // every stock the reader knows gets its line anew, also one nobody counted holds or that now counts as another
  const mine = new Set([...known, ...[...c.lines.values()].filter((l) => l.buyers + l.sellers >= KEEP.leastChanged).map((l) => l.s)]);
  const rows = [...mine].sort((x, y) => x - y).map((s): ChangeRow => { const l = c.lines.get(s) ?? none, money = told(s) && !l.noMoney; return { s, holders: l.holders, shares: l.shares, was: n(s, was.get(s) ?? 0), buyers: n(s, l.buyers), sellers: n(s, l.sellers), opened: n(s, l.opened), closed: n(s, l.closed), bought: money ? l.bought : null, sold: money ? l.sold : null, top: packHolders(who.get(s) ?? []).toString("base64") }; });
  const lists: Blob["lists"] = { stocks: {}, funds: {} };
  for (const g of ["stocks", "funds"] as const) {
    const l = listsOf(new Map([...c.lines].filter(([s]) => groupOf(kind.get(s)) === g)), KEEP.list);
    for (const k of Object.keys(l) as ListName[]) if (pair || k === "widelyHeld" || k === "biggestBets") lists[g][k] = l[k].map((s) => { const x = c.lines.get(s)!; return { s, holders: x.holders, was: n(s, was.get(s) ?? 0), value: x.value, buyers: n(s, x.buyers), sellers: n(s, x.sellers), opened: n(s, x.opened), closed: n(s, x.closed), net: told(s) && !x.noMoney ? x.bought - x.sold : null, bets: x.bets }; });
  }
  const both = c.a ? [...c.a.funds.keys()].filter((f) => c.b.funds.has(f)).length : null;
  return { rows, blob: { v: CHANGES_VERSION, quarter, before, managers: c.b.funds.size, both, splits: c.basis.factor.size, splitsStored, renamed: c.basis.renamed.size, unclear: c.basis.unclear.size, oneManager: pair ? [...c.lines.values()].filter((l) => !l.noMoney && restsOnOne(l)).length : null, changes: pair ? c.moves.filter((m) => m.told !== "same" && m.told !== "not told").length : null, lists, basis: packBasis(c.basis), unfit } };
}
export const packBasis = (b: Basis): Blob["basis"] => ({ factor: [...b.factor], unclear: [...b.unclear], renamed: [...b.renamed].map(([s, r]) => [s, r.to, r.f]) });
export const basisFrom = (b: Blob["basis"]): Basis => ({ factor: new Map(b.factor), unclear: new Set(b.unclear), renamed: new Map(b.renamed.map(([s, to, f]) => [s, { to, f }])) });

/** What the second program says of the same packs. bets there come from rounded money, so a few may differ. */
export type Second = { stocks: Record<string, { holders: number; shares: number; buyers: number; sellers: number; opened: number; closed: number; bought: number; sold: number; noMoney: number; bets: number }>; lists: Lists; funds: Record<string, [number, number, number, number]>; unfit: Blob["unfit"] };
export const BETS_APART = 0.05;
/** Where the two programs differ, in words without a stock's name; empty when they agree. */
export function differences(c: Changes, two: Second, unfit: Blob["unfit"]): string[] {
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
  for (const k of ["now", "before"] as const) if (String([...unfit[k]].sort()) !== String([...two.unfit[k]].sort())) out.push(`which reports are fit (${k})`);
  return out;
}
