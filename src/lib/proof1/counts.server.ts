// proof1 (register 2027-01-01-proof1-what-happened-to-our-picks): GET /api/jobs?mode=pick-counts. How many stocks the site suggested, by
// list and by day. Counts only. It reads the names of each written list and never what came after: no statement here takes the columns a
// judge fills in, nor any price of a later day (counts.server.test.ts). Reads only.
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { readKeep } from "./keep.server.ts";
import { LISTS, PROOF_ID, page, wasShown, WINDOWS, type Detail, type List } from "./lists.ts";
import { picksOf, spread, type Pick, type Spread, type Written } from "./picks.ts";

const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const day10 = (x: unknown) => String(x).slice(0, 10);
const iso = (x: unknown) => new Date(x as string).toISOString();

/** What was written, and nothing that was filled in later. */
export const ROWS_SQL = `select subject, slot, made_at, quoted, detail from estimates where kind = $1 and ($2::text is null or subject = $2) order by slot, subject`;
export const COPIES_SQL = `select list, day::text as day, seen_at, late, names from pick_days order by list, day`;
export const WINDOWS_SQL = `select subject, split_part(slot, '|', 1) as day, count(*)::int as n from estimates where kind = $1 group by 1, 2 order by 2, 1`;
/** Is a ticker still on the exchanges' list? By the listing files, not by a price. */
export const GONE_SQL = `select page_symbol as page, left_on::text as left_on from stopped_listings where back_on is null and page_symbol = any($1::text[])`;

async function writtenOf(sql: Sql, l: List, copies: ReadonlyMap<string, Written[]>): Promise<Written[]> {
  if ("copy" in l.from) return copies.get(l.id) ?? [];
  const got = (await sql.query(ROWS_SQL, [l.from.kind, l.from.subject ?? null])) as Array<{ subject: string; slot: string; made_at: unknown; quoted: unknown; detail: unknown }>;
  const by = new Map<string, { at: string; names: Array<readonly [string, number | null]> }>();
  for (const r of got) {
    const detail = json<Detail>(r.detail);
    if (l.notThis?.(detail)) continue;
    const day = l.every === "month" ? String(r.slot).slice(0, 7) : day10(r.slot), at = iso(r.made_at), w = by.get(day) ?? { at, names: [] };
    if (at > w.at) w.at = at;
    w.names.push(...l.names(detail, String(r.subject), r.quoted == null ? null : Number(r.quoted)));
    by.set(day, w);
  }
  return [...by].map(([day, w]) => ({ day, ...w }));
}

export type ListCount = {
  id: string; name: string; seen: string; tests: readonly string[];
  /** Written lists, the first and the newest. */ lists: number; first: string | null; newest: string | null;
  names: Spread | null; picks: number; stocks: number; /** Picks standing on the first list kept. */ alreadyThere: number; /** New ones a list, the first left out. */ newPerList: Spread | null;
  again: number; stillOn: number; leftTheExchanges: number; withPrice: number;
  /** Picks that began while the list was on a page. */ shownPicks: number;
  /** [day, names, new picks] */ days: Array<[string, number, number]>;
};
export function countOf(l: List, written: readonly Written[], gone: ReadonlyMap<string, string>): ListCount {
  const ps = picksOf(l.id, l.every, written), days = [...written].sort((a, b) => (a.day < b.day ? -1 : 1)), fresh = new Map<string, number>(), ended = (p: Pick) => (gone.get(p.symbol) ?? "") > p.day;
  for (const p of ps) fresh.set(p.day, (fresh.get(p.day) ?? 0) + 1);
  const each = days.map((w): [string, number, number] => [w.day, new Set(w.names.map((x) => x[0])).size, fresh.get(w.day) ?? 0]);
  return {
    id: l.id, name: l.name, seen: l.shownTo ? `shown to ${l.shownTo}, background since` : l.seen, tests: l.tests, lists: days.length, first: days[0]?.day ?? null, newest: days[days.length - 1]?.day ?? null,
    names: spread(each.map((x) => x[1])), picks: ps.length, stocks: new Set(ps.map((p) => p.symbol)).size, alreadyThere: ps.filter((p) => p.alreadyThere).length, newPerList: spread(each.slice(1).map((x) => x[2])),
    again: ps.filter((p) => p.stay > 1).length, stillOn: ps.filter((p) => p.open).length, leftTheExchanges: ps.filter(ended).length, withPrice: ps.filter((p) => p.price != null).length,
    shownPicks: ps.filter((p) => wasShown(l, p.day)).length, days: each,
  };
}

export type Read = { has: boolean; copies: number; late: string[]; read: Array<[List, Written[]]>; failed: string[] };
/** Every list as it was written, and the copies. Names, prices on the page and times of writing: nothing later. */
export async function readLists(sql: Sql): Promise<Read> {
  const has = await hasColumn(sql, "pick_days", "late").catch(() => false), copies = new Map<string, Written[]>(), late: string[] = [];
  if (has) for (const r of (await sql.query(COPIES_SQL)) as Array<{ list: string; day: string; seen_at: unknown; late: boolean; names: unknown }>) {
    copies.set(r.list, [...(copies.get(r.list) ?? []), { day: day10(r.day), at: iso(r.seen_at), names: json<Array<[string, number | null, string]>>(r.names).map(([s, p]) => [s, p] as const) }]);
    if (r.late) late.push(`${r.list} ${day10(r.day)}`);
  }
  const read: Array<[List, Written[]]> = [], failed: string[] = [];
  for (const l of LISTS) {
    try { read.push([l, await writtenOf(sql, l, copies)]); } catch (e) { failed.push(`${l.id}: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`); }
  }
  return { has, copies: [...copies.values()].reduce((s, x) => s + x.length, 0), late, read, failed };
}

export async function pickCounts(sql: Sql) {
  const { has, copies, late, read, failed } = await readLists(sql);
  const every = new Set<string>(), shown = new Set<string>();
  for (const [l, w] of read) for (const x of w) for (const [s] of x.names) { every.add(s); if (wasShown(l, x.day)) shown.add(s); }
  const gone = new Map(((await sql.query(GONE_SQL, [[...every]]).catch(() => { failed.push("who left the exchanges"); return []; })) as Array<{ page: string; left_on: string }>).map((r) => [page(r.page), day10(r.left_on)]));
  const windows = (await sql.query(WINDOWS_SQL, [WINDOWS.kind])) as Array<{ subject: string; day: string; n: number }>;
  return {
    ok: true as const, register: PROOF_ID, note: "Counts of picks only. No price after a pick and no result of any is read, here or in what this calls.",
    keeping: (await readKeep(sql)).on, copies: { table: has, rows: copies, late },
    stocks: { onAnyList: every.size, onAShownList: shown.size, leftTheExchanges: gone.size },
    windows: { openings: windows.reduce((s, r) => s + Number(r.n), 0), names: new Set(windows.map((r) => r.subject)).size, first: windows[0]?.day ?? null, newest: windows[windows.length - 1]?.day ?? null, tests: WINDOWS.tests },
    lists: read.map(([l, w]) => countOf(l, w, gone)), failed,
  };
}
