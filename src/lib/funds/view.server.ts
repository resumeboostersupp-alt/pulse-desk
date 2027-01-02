// fund2: what the tab and a stock's page read. From the store only, never from the SEC, and never the packs of a whole quarter:
// the lists are one stored row, a stock's holders come with its line, a manager's page unpacks its own one or two reports.
// Nothing is there until the job has put the lists up (changes.server.ts). No answer holds a stock number (CUSIP).
import type { Sql } from "../db.ts";
import { basisFrom, type Group, type ListName } from "./changes.ts";
import { readLists, type Stored } from "./changes.server.ts";
import { onBasis } from "./basis.ts";
import { fundPage, movesOf, type Line, type Quarter } from "./moves.ts";
import { unpackHeld, unpackHolders } from "./pack.ts";
import { SEARCH_LEAST, type Found, type HolderRow, type Home, type ManagerRow, type ManagerView, type Position, type Row, type Stamp, type StockLineView, type StockName, type StockView } from "./view.ts";

/** The lists made on 1 January 2027 had wrong rows (wrong share counts in a few reports, new stock numbers and splits taken for trades).
 *  Nothing of them is shown until they are made by mended rules and read by eye: then `checked` becomes true here. */
export const LISTS_SHOWN = { checked: false };
const shownLists = async (sql: Sql): Promise<Stored | null> => (LISTS_SHOWN.checked ? readLists(sql) : null);

const HOLDS = 100, MOVES_SHOWN = 40, MANAGERS = 50, FOUND = 12;
const num = (v: number | null | undefined): number | null => (v == null ? null : Number(v));

async function namesOf(sql: Sql, ids: readonly number[]): Promise<Map<number, StockName>> {
  const rows = await sql.query<{ s: number; name: string; class: string; ticker: string | null }>(`select f.s, f.name, f.class, (select i.value from security_ids i where i.security_id = f.security_id and i.scheme = 'yahoo' and i.valid_to is null limit 1) as ticker from fund_stocks f where f.s = any($1::int[])`, [[...new Set(ids)]]);
  return new Map(rows.map((r) => [Number(r.s), { s: Number(r.s), name: r.name, cls: r.class, ticker: r.ticker }]));
}
const named = (m: ReadonlyMap<number, StockName>, s: number): StockName => m.get(s) ?? { s, name: "name not known", cls: "", ticker: null };
async function stampOf(sql: Sql, l: Stored): Promise<Stamp> {
  const [r] = await sql<{ a: string; b: string }>`select min(filed)::text as a, max(filed)::text as b from fund_reports where quarter = ${l.quarter}::date and role = 'first'`;
  return { quarter: l.quarter, before: l.before, filedFrom: r.a, filedTo: r.b };
}

export async function loadHome(sql: Sql): Promise<Home> {
  const l = await shownLists(sql);
  if (!l) return { ready: false };
  const all = (["stocks", "funds"] as Group[]).flatMap((g) => Object.values(l.lists[g]).flat()), names = await namesOf(sql, all.map((r) => r!.s)), lists: Record<Group, Partial<Record<ListName, Row[]>>> = { stocks: {}, funds: {} };
  for (const g of ["stocks", "funds"] as const) for (const [k, rows] of Object.entries(l.lists[g])) lists[g][k as ListName] = rows!.map((r) => ({ ...r, ...named(names, r.s) }));
  const managers = await sql<ManagerRow>`select r.cik, m.name, m.state, r.filed::text as filed, r.value, r.stocks, r.top10 from fund_reports r join fund_managers m on m.cik = r.cik where r.quarter = ${l.quarter}::date and r.role = 'first' and r.double_of is null and r.value is not null and r.cik <> all(${l.unfit.now}::text[]) order by r.value desc, r.cik limit ${MANAGERS}`;
  const [c] = await sql<{ doubles: number }>`select count(*) filter (where double_of is not null)::int as doubles from fund_reports where quarter = ${l.quarter}::date and role = 'first'`;
  const [v] = await sql<{ whole: number | null; none: number | null }>`select sum(q.ref * coalesce(q.counted_shares, q.shares)) as whole, sum(q.ref * coalesce(q.counted_shares, q.shares)) filter (where f.security_id is null) as none from fund_stock_quarters q join fund_stocks f on f.s = q.s where q.quarter = ${l.quarter}::date`, whole = num(v.whole);
  return { ready: true, stamp: await stampOf(sql, l), lists, managers: managers.map((m) => ({ ...m, value: num(m.value), stocks: Number(m.stocks), top10: num(m.top10) })), counts: { managers: l.managers, both: l.both, doubles: Number(c.doubles), unfit: l.unfit.now.length, oneManager: l.oneManager, noTicker: whole ? (num(v.none) ?? 0) / whole : null, unclear: l.unclear } };
}

type ReportRow = { quarter: string; role: string; filed: string; value: number | null; stocks: number; top10: number | null; turnover: number | null; confidential: boolean; double_of: string | null; held: string | null };
/** One manager: its own first reports of the newest two quarters, by the same rules as the lists. */
export async function loadManager(sql: Sql, cik: string): Promise<ManagerView | null> {
  if (!/^\d{1,10}$/.test(cik)) return null;
  const l = await shownLists(sql);
  if (!l) return null;
  const rows = await sql<ReportRow>`select quarter::text as quarter, role, filed::text as filed, value, stocks, top10, turnover, confidential, double_of, case when role = 'first' then encode(held, 'base64') end as held from fund_reports where cik = ${cik} and quarter = any(${[l.quarter, l.before ?? l.quarter]}::date[]) order by filed, accession`;
  const now = rows.find((r) => r.quarter === l.quarter && r.role === "first"), was = l.before ? rows.find((r) => r.quarter === l.before && r.role === "first") : undefined, [who] = await sql<{ name: string; state: string }>`select name, state from fund_managers where cik = ${cik}`;
  if (!now || !who) return null;
  const held = now.held ? unpackHeld(Buffer.from(now.held, "base64")) : [], book = (h: typeof held) => new Map(h.filter((x) => x.pc === 0).map((x): [number, Line] => [x.s, { sh: x.sh, val: x.odd ? null : x.val, odd: x.odd }])), mine = book(held), old = was ? book(was.held ? unpackHeld(Buffer.from(was.held, "base64")) : []) : null;
  // a double tells another manager's shares, and figures not fit to be trusted tell no change: the list is shown, its changes are not worked out
  const unfit = l.unfit.now.includes(cik) ? "now" as const : l.unfit.before.includes(cik) ? "before" as const : null, pair = old && !now.double_of && !was!.double_of && !unfit, ids = [...new Set([...mine.keys(), ...(old?.keys() ?? []), ...l.basis.renamed.map(([, to]) => to)])], refs = pair ? await sql.query<{ q: string; s: number; ref: number }>(`select quarter::text as q, s, ref from fund_stock_quarters where quarter = any($1::date[]) and s = any($2::int[]) and ref is not null`, [[l.quarter, l.before], ids]) : [];
  const quarter = (q: string, m: Map<number, Line>): Quarter => ({ funds: new Map([[cik, m]]), ref: new Map(refs.filter((r) => r.q === q).map((r) => [Number(r.s), Number(r.ref)])) }), basis = basisFrom(l.basis), b = pair ? onBasis(quarter(l.quarter, mine), basis, "now") : quarter(l.quarter, mine), moves = pair ? movesOf(onBasis(quarter(l.before!, old), basis, "before"), b, basis) : null, money = new Map((moves ?? []).map((m) => [m.s, m.money]));
  const page = fundPage(cik, b, moves), shown = page.rows.map((r): Omit<Position, keyof StockName> & { s: number } => ({ ...r, money: money.get(r.s) ?? null })), by = (t: string) => shown.filter((r) => r.told === t).sort((x, y) => Math.abs(y.money ?? 0) - Math.abs(x.money ?? 0) || x.s - y.s), closed = page.closed.map((c) => ({ s: c.s, shares: 0, value: null, part: null, told: "closed" as const, change: -c.before, money: c.money }));
  const top = shown.slice(0, HOLDS), lists = pair ? { bought: by("bought"), sold: by("sold"), new: by("new"), closed } : null, cut = lists ? Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.slice(0, MOVES_SHOWN)])) as typeof lists : null;
  const names = await namesOf(sql, [...top, ...(cut ? Object.values(cut).flat() : [])].map((r) => r.s)), full = (r: (typeof shown)[number]): Position => ({ ...r, ...named(names, r.s) });
  const [other] = now.double_of ? await sql<{ name: string }>`select m.name from fund_reports r join fund_managers m on m.cik = r.cik where r.accession = ${now.double_of}` : [];
  return {
    cik, name: who.name, state: who.state, stamp: { quarter: l.quarter, before: l.before, filedFrom: now.filed, filedTo: now.filed }, filed: now.filed, filedBefore: was?.filed ?? null, value: num(now.value), stocks: Number(now.stocks), top10: num(now.top10), turnover: pair ? num(now.turnover) : null, options: held.filter((h) => h.pc > 0).length, unfit, secret: now.confidential, doubleOf: now.double_of ? other?.name ?? "another manager" : null,
    corrections: rows.filter((r) => r.quarter === l.quarter && (r.role === "corrected" || r.role === "added")).map((r) => ({ filed: r.filed, added: r.role === "added" })), holds: top.map(full),
    moves: lists && cut ? { bought: { n: lists.bought.length, rows: cut.bought.map(full) }, sold: { n: lists.sold.length, rows: cut.sold.map(full) }, new: { n: lists.new.length, rows: cut.new.map(full) }, closed: { n: lists.closed.length, rows: cut.closed.map(full) } } : null,
  };
}

type StockDb = { s: number; holders: number; was: number | null; shares: number; ref: number | null; buyers: number | null; sellers: number | null; opened: number | null; closed: number | null; top: string | null };
const stockRow = async (sql: Sql, l: Stored, s: number): Promise<StockDb | undefined> => (await sql<StockDb>`select q.s, coalesce(q.counted_holders, q.holders) as holders, q.counted_before as was, coalesce(q.counted_shares, q.shares) as shares, q.ref, q.buyers, q.sellers, q.opened, q.closed, encode(q.top, 'base64') as top from fund_stock_quarters q where q.quarter = ${l.quarter}::date and q.s = ${s}`)[0];
/** The store's number of the stock line a ticker stands for: the one with the most holders when an old and a new number share it. */
async function stockOf(sql: Sql, l: Stored, symbol: string): Promise<number | null> {
  const [r] = await sql<{ s: number }>`select q.s from security_ids i join fund_stocks f on f.security_id = i.security_id join fund_stock_quarters q on q.s = f.s and q.quarter = ${l.quarter}::date where i.scheme = 'yahoo' and i.valid_to is null and i.value = ${symbol} order by coalesce(q.counted_holders, q.holders) desc, q.s limit 1`;
  return r ? followed(l, Number(r.s)) : null;
}
/** A stock number that went is shown as the one that follows it. */
const followed = (l: Stored, s: number): number => l.basis.renamed.find(([from]) => from === s)?.[1] ?? s;
/** One stock: who holds it, and who bought and sold most. `key`: the store's number, or a ticker. */
export async function loadStock(sql: Sql, key: string): Promise<StockView | null> {
  const l = await shownLists(sql);
  if (!l) return null;
  const s = /^\d{1,9}$/.test(key) ? followed(l, Number(key)) : await stockOf(sql, l, key.toUpperCase()), r = s == null ? undefined : await stockRow(sql, l, s);
  if (s == null || !r) return null;
  const people = r.top ? unpackHolders(Buffer.from(r.top, "base64")) : [], who = new Map((await sql.query<{ cik: string; name: string }>(`select cik, name from fund_managers where cik = any($1::text[])`, [people.map((p) => p.cik)])).map((m) => [m.cik, m.name])), rows = people.map((p): HolderRow => ({ ...p, name: who.get(p.cik) ?? "name not known" })), d = (h: HolderRow) => h.now - h.before, ref = num(r.ref);
  return { ...named(await namesOf(sql, [s]), s), stamp: await stampOf(sql, l), holders: Number(r.holders), was: num(r.was), shares: Number(r.shares), value: ref == null ? null : ref * Number(r.shares), buyers: num(r.buyers), sellers: num(r.sellers), opened: num(r.opened), closed: num(r.closed),
    holds: rows.filter((h) => h.now > 0).slice(0, 25), bought: rows.filter((h) => h.told === "bought" || h.told === "new").sort((x, y) => d(y) - d(x)).slice(0, 10), sold: rows.filter((h) => h.told === "sold" || h.told === "closed").sort((x, y) => d(x) - d(y)).slice(0, 10) };
}
/** The one line on a stock's own page; null when nothing is read, or nothing is held under that ticker. */
export async function loadStockLine(sql: Sql, symbol: string): Promise<StockLineView | null> {
  const l = await shownLists(sql), s = l && symbol ? await stockOf(sql, l, symbol) : null, r = l && s != null ? await stockRow(sql, l, s) : undefined;
  return l && r ? { s: s!, holders: Number(r.holders), buyers: num(r.buyers), sellers: num(r.sellers), stamp: await stampOf(sql, l) } : null;
}
/** Managers with a report in the newest quarter and stocks in its lines, by name or ticker. */
export async function search(sql: Sql, text: string): Promise<Found> {
  const l = await shownLists(sql), q = text.trim().slice(0, 60);
  if (!l || q.length < SEARCH_LEAST) return { managers: [], stocks: [] };
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\s+/g, "%")}%`;
  const managers = await sql<{ cik: string; name: string; state: string }>`select m.cik, m.name, m.state from fund_managers m join fund_reports r on r.cik = m.cik and r.quarter = ${l.quarter}::date and r.role = 'first' where m.name ilike ${like} order by r.value desc nulls last, m.cik limit ${FOUND}`;
  const stocks = await sql<{ s: number }>`select q.s from fund_stock_quarters q join fund_stocks f on f.s = q.s left join security_ids i on i.security_id = f.security_id and i.scheme = 'yahoo' and i.valid_to is null where q.quarter = ${l.quarter}::date and (f.name ilike ${like} or i.value = ${q.toUpperCase()}) order by (i.value = ${q.toUpperCase()}) desc nulls last, q.holders desc, q.s limit ${FOUND}`, names = await namesOf(sql, stocks.map((r) => r.s));
  return { managers, stocks: [...new Set(stocks.map((r) => Number(r.s)))].map((s) => named(names, s)) };
}
