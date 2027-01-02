// fund2: the store's side of the changes between the two newest quarters (rules: changes.ts and moves.ts; the job:
// scripts/fund-changes.mjs, after the reader in fund-holdings.yml). It asks nobody outside: both quarters are in the store.
// It works only while the reader's own switch is on, on quarters the reader called usable, and is due again when a quarter is
// added or when a split the site knows of turns up for a stock with a ticker. No answer holds a stock number (CUSIP).
import type { Sql } from "../db.ts";
import { CHANGES_VERSION, type Blob, type ChangeRow, type StockRef } from "./changes.ts";
import { paperKind } from "./names.ts";
import { addQuarters, isOpen } from "./quarters.ts";
import { ROOM_BYTES, ownBytes, readState } from "./store.server.ts";

/** The lists and what they rest on: one row, replaced whole; one made by older rules is as good as none. The tab reads this and nothing before it is there. */
export const LISTS_KEY = "fund-lists";
export type Stored = Blob & { at: string; print: string };
export async function readLists(sql: Sql): Promise<Stored | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${LISTS_KEY}`, v = typeof r?.value === "string" ? JSON.parse(r.value) : r?.value;
  return v && typeof v === "object" && (v as Stored).v === CHANGES_VERSION && isOpen((v as Stored).quarter) ? (v as Stored) : null;
}

/** The site's own splits between two quarter ends for stocks that have a ticker: [stock, new shares for one old]. */
export async function splitsBetween(sql: Sql, before: string, quarter: string): Promise<Array<[number, number]>> {
  const rows = await sql<{ s: number; factor: number }>`select f.s, x.factor from fund_stocks f join security_ids i on i.security_id = f.security_id and i.scheme = 'yahoo' and i.valid_to is null
    join marketstack_splits x on x.symbol = replace(i.value, '-', '.') and x.day > ${before}::date and x.day <= ${quarter}::date where f.security_id is not null order by f.s, x.day`, by = new Map<number, number>();
  for (const r of rows) by.set(Number(r.s), (by.get(Number(r.s)) ?? 1) * Number(r.factor));
  return [...by].filter(([, f]) => Math.abs(f - 1) > 1e-9);
}

export type Due = { ok: true; go: true; quarter: string; before: string | null; print: string } | { ok: true; go: false; why: string };
/** The newest usable quarter and, when that is usable too, the one before it. */
export async function due(sql: Sql): Promise<Due> {
  const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "fund-holdings"))) return { ok: true, go: false, why: `${OFF_WORDS} (/api/jobs?mode=fund-holdings-on)` };
  const s = await readState(sql), usable = (q: string) => isOpen(q) && s.done?.[q]?.usable === true, quarter = Object.keys(s.done ?? {}).filter(usable).sort().at(-1);
  if (!quarter) return { ok: true, go: false, why: "no quarter is stored and usable yet" };
  if ((await ownBytes(sql)) > ROOM_BYTES) return { ok: true, go: false, why: `its tables are past ${ROOM_BYTES / 1048576} MB; it stops` };
  const prior = addQuarters(quarter, -1), before = usable(prior) ? prior : null, splits = before ? await splitsBetween(sql, before, quarter) : [], print = [CHANGES_VERSION, quarter, before ?? "alone", ...splits.map(([k, f]) => `${k}:${f}`)].join("|");
  return (await readLists(sql))?.print === print ? { ok: true, go: false, why: `the lists for ${quarter} are made` } : { ok: true, go: true, quarter, before, print };
}
/** What the job needs beside the packs: every stock line of a quarter with its kind of paper. */
export async function refs(sql: Sql, quarter: string): Promise<StockRef[]> {
  if (!isOpen(quarter)) return [];
  const rows = await sql<{ s: number; ref: number | null; holders: number; shares: number; bets: number | null; name: string; class: string }>`select q.s, q.ref, q.holders, q.shares, q.bets, f.name, f.class from fund_stock_quarters q join fund_stocks f on f.s = q.s where q.quarter = ${quarter}::date and q.bets is not null order by q.s`;
  return rows.map((r) => ({ s: Number(r.s), ref: r.ref == null ? null : Number(r.ref), holders: Number(r.holders), shares: Number(r.shares), bets: Number(r.bets), kind: paperKind(r.name, r.class) }));
}
async function may(sql: Sql, quarter: string): Promise<Extract<Due, { go: true }>> {
  const d = await due(sql);
  if (!d.go || d.quarter !== quarter) throw new Error("not the quarter whose changes are due");
  return d;
}
/** One line a stock. What the reader counted (holders, shares) stays; what the lists count stands beside it. A stock too few hold now but several sold gets a line of its own, marked by an empty `bets`. */
export async function storeChanges(sql: Sql, quarter: string, rows: readonly ChangeRow[]): Promise<number> {
  await may(sql, quarter);
  const got = await sql.query<{ s: number }>(`insert into fund_stock_quarters as t (quarter, s, holders, shares, counted_holders, counted_shares, counted_before, buyers, sellers, opened, closed, bought, sold, top)
    select $2::date, x.s, x.holders, x.shares, x.holders, x.shares, x.was, x.buyers, x.sellers, x.opened, x.closed, x.bought, x.sold, decode(x.top, 'base64') from jsonb_to_recordset($1::jsonb) as x(s int, holders int, shares float8, was int, buyers int, sellers int, opened int, closed int, bought float8, sold float8, top text) join fund_stocks f on f.s = x.s
    on conflict (quarter, s) do update set counted_holders = excluded.counted_holders, counted_shares = excluded.counted_shares, counted_before = excluded.counted_before, buyers = excluded.buyers, sellers = excluded.sellers, opened = excluded.opened, closed = excluded.closed, bought = excluded.bought, sold = excluded.sold, top = excluded.top returning t.s`, [JSON.stringify(rows), quarter]);
  return got.length;
}
/** How much of a manager's list turned over, on its first report of the quarter. */
export async function storeTurned(sql: Sql, quarter: string, rows: ReadonlyArray<{ c: string; t: number }>): Promise<number> {
  await may(sql, quarter);
  return (await sql.query<{ cik: string }>(`update fund_reports r set turnover = x.t from jsonb_to_recordset($1::jsonb) as x(c text, t real) where r.cik = x.c and r.quarter = $2::date and r.role = 'first' returning r.cik`, [JSON.stringify(rows), quarter])).length;
}
/** Puts the lists up, last of all, and takes the names of holders off older quarters. */
export async function storeLists(sql: Sql, quarter: string, sent: { print: string; rows: number; blob: Blob }, now = Date.now()) {
  const d = await may(sql, quarter), { blob } = sent;
  if (sent.print !== d.print || blob?.quarter !== quarter || blob.before !== d.before || blob.v !== CHANGES_VERSION) return { ok: false, why: "the store has moved on since the job began; it starts again next time" };
  const [n] = await sql<{ n: number }>`select count(*)::int as n from fund_stock_quarters where quarter = ${quarter}::date and top is not null`;
  if (Number(n.n) < sent.rows) return { ok: false, why: `the store holds ${n.n} stock lines, the job sent ${sent.rows}` };
  await sql`insert into kv (key, value, at) values (${LISTS_KEY}, ${JSON.stringify({ ...blob, at: new Date(now).toISOString(), print: d.print })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  await sql`update fund_stock_quarters set top = null where quarter < ${quarter}::date and top is not null`;
  return { ok: true, quarter, before: blob.before };
}
/** The stored lists with names beside them, for the eye that must read them before the page shows them (fund=lists); also every split and new number used. Changes nothing. */
export async function listsByEye(sql: Sql, rows = 25) {
  const l = await readLists(sql);
  if (!l) return { ok: false, why: "no lists made by the rules in use" };
  const cut = (["stocks", "funds"] as const).flatMap((g) => Object.entries(l.lists[g]).map(([k, x]) => ({ list: `${g} ${k}`, rows: x!.slice(0, rows) }))), ids = [...new Set([...cut.flatMap((c) => c.rows.map((r) => r.s)), ...l.basis.factor.map(([s]) => s), ...l.basis.renamed.flatMap(([s, to]) => [s, to])])];
  const names = new Map((await sql.query<{ s: number; name: string; class: string }>(`select s, name, class from fund_stocks where s = any($1::int[])`, [ids])).map((r) => [Number(r.s), `${r.name} / ${r.class}`])), name = (s: number) => names.get(s) ?? "name not known", price = new Map((await sql.query<{ q: string; s: number; ref: number }>(`select quarter::text as q, s, ref from fund_stock_quarters where quarter = any($1::date[]) and s = any($2::int[]) and ref is not null`, [[l.quarter, l.before ?? l.quarter], ids])).map((r) => [`${r.q}|${r.s}`, Number(r.ref)]));
  return { ok: true, quarter: l.quarter, before: l.before, at: l.at, lists: cut.map((c) => ({ list: c.list, rows: c.rows.map((r) => ({ ...r, name: name(r.s), price: price.get(`${l.quarter}|${r.s}`) ?? null, priceBefore: price.get(`${l.before}|${r.s}`) ?? null })) })), splits: l.basis.factor.map(([s, f]) => ({ name: name(s), f })), numbers: l.basis.renamed.map(([s, to, f]) => ({ from: name(s), to: name(to), f })), unclear: l.basis.unclear.length, unfit: l.unfit };
}
/** Counts only, for fund=status. */
export async function changesStatus(sql: Sql) {
  const l = await readLists(sql), d = await due(sql), [t] = await sql<{ b: number }>`select coalesce(sum(octet_length(top)), 0)::float8 as b from fund_stock_quarters`;
  return { due: d.go ? `${d.quarter}${d.before ? ` against ${d.before}` : ", on its own"}` : d.why, made: l ? { at: l.at, quarter: l.quarter, before: l.before, managers: l.managers, both: l.both, changes: l.changes, splits: l.splits, splitsStored: l.splitsStored, renamed: l.renamed, unclear: l.unclear, oneManager: l.oneManager, unfit: l.unfit.now.length, unfitBefore: l.unfit.before.length } : null, topBytes: Number(t.b) };
}
