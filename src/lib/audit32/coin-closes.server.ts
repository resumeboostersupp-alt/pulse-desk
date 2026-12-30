// audit32: a coin's close by the UTC day it closed, for graders whose words ask for "the close at D" (register
// 2026-12-30-audit32-coin-close-of-its-day). The breakout row of session D is written from 21:30 UTC, and before midnight
// its coin bars are the day before's; the date stored with each close says which. Store only.
import type { Sql } from "../db.ts";
import { nextSession } from "../nyse-calendar.ts";
import { sig23Params } from "../sig23/params.ts";

const list = <T,>(v: unknown): T[] => { const x: unknown = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(x) ? (x as T[]) : []; };

/** The coins of the breakout rows, so a grader does not take their closes by the row's session. */
export const isCoinId = (id: string): boolean => /-USD$/.test(id);

/** coin|day -> close, for the days asked. The breakout rows first, then the coin reading record of the same source. */
export async function coinClosesByDay(sql: Sql, days: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(), want = new Set(days);
  if (!want.size) return out;
  const put = (id: string, day: string | undefined, c: number) => { if (day && want.has(day) && c > 0 && isCoinId(id) && !out.has(`${id}|${day}`)) out.set(`${id}|${day}`, c); };
  const slots = [...new Set([...want].flatMap((d) => [d, nextSession(d)]))].sort();
  for (const r of await sql<{ ids: unknown; days: unknown; closes: unknown }>`select detail->'ids' as ids, detail->'barDays' as days, detail->'closes' as closes from estimates where kind = 'breakout-day' and subject = 'day' and slot = any(${slots}::text[]) order by slot`) {
    const at = list<string>(r.days), cs = list<number>(r.closes);
    list<string>(r.ids).forEach((id, i) => put(id, at[i], Number(cs[i])));
  }
  for (const r of await sql<{ slot: string; rows: unknown }>`select slot, detail->'rows' as rows from estimates where kind = ${sig23Params.coins.kind} and subject = 'day' and slot = any(${[...want]}::text[])`)
    for (const [id, , c] of list<[string, number | null, number]>(r.rows)) put(id, r.slot, Number(c));
  return out;
}
