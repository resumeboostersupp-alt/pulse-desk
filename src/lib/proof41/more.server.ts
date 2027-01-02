// proof41 (GET /api/jobs?mode=open-tests-counts, cron secret, database window only): for every open test whose rows are in the
// store, how many it has written, how many of them have their answer in, its different days, first and last day, and rows a week.
// COUNTS AND DAYS ONLY. No statement reads how a case ended, a side, a price or a profit, and no count is split by them
// (more.server.test.ts). Read only; asks nobody anything; each statement is given up after a few seconds.
import { countedTallies } from "../algo21/counted.server.ts";
import { COUNTED_LOOKS, type Counted } from "../algo21/counted.ts";
import type { Sql } from "../db.ts";
import { MORE_COUNTED, MORE_KEPT, type Kept } from "./more.ts";

export type OpenCount = { id: string; part?: string; unit: string; units: number; ready: number | null; days: number; first: string | null; last: string | null; perWeek: number | null };
const DAY = 86_400_000, BUDGET_MS = 20_000;
/** Rows a week over the record so far; null before three days have gone by. */
export function perWeek(units: number, first: string | null, today: string): number | null {
  const seen = first ? (Date.parse(today) - Date.parse(first)) / DAY : 0;
  return seen >= 3 ? Math.round((units / seen) * 70) / 10 : null;
}
/** One statement for one table of its own. Every name in it is written in more.ts; the entry's first day is its only value. */
const dayOf = (k: Kept) => (/(_date|\.day)$/.test(k.at) ? k.at : `(${k.at} at time zone 'UTC')::date`);
export const keptSql = (k: Kept): string => `select count(distinct ${k.one})::int as units, ${k.done ? `(count(distinct ${k.one}) filter (where ${k.done}))::int` : "null::int"} as ready, count(distinct ${dayOf(k)})::int as days,
  min(${dayOf(k)})::text as first, max(${dayOf(k)})::text as last from ${k.table} t where ${k.at} >= $1${k.where ? ` and ${k.where}` : ""}`;

export async function openTestsCounts(sql: Sql, now = Date.now(), clock: () => number = Date.now): Promise<{ ok: boolean; today: string; note: string; entries: OpenCount[]; failed: Array<{ id: string; why: string }> }> {
  const today = new Date(now).toISOString().slice(0, 10), from = clock(), entries: OpenCount[] = [], failed: Array<{ id: string; why: string }> = [];
  const late = () => clock() - from > BUDGET_MS;
  const why = (e: unknown) => (e instanceof Error ? e.message.slice(0, 120) : "could not be read");
  for (const list of [MORE_COUNTED, COUNTED_LOOKS.filter((c) => c.rows && !MORE_COUNTED.some((m) => m.id === c.id))] as Array<readonly Counted[]>) {
    if (late()) { failed.push(...list.map((c) => ({ id: c.id, why: "no time left" }))); continue; }
    try {
      const t = await countedTallies(sql, list);
      for (const c of list) {
        const x = t.get(c.id);
        if (x) entries.push({ id: c.id, unit: c.unit, units: x.written, ready: x.graded, days: x.slots, first: x.first, last: x.last, perWeek: perWeek(x.written, x.first, today) });
      }
    } catch (e) { failed.push(...list.map((c) => ({ id: c.id, why: why(e) }))); }
  }
  for (const k of MORE_KEPT) {
    if (late()) { failed.push({ id: k.id, why: "no time left" }); continue; }
    try {
      const [r] = await sql.query<Record<string, unknown>>(keptSql(k), [`${k.id.slice(0, 10)}T00:00:00Z`]);
      const units = Number(r?.units ?? 0), first = r?.first == null ? null : String(r.first);
      entries.push({ id: k.id, ...(k.part ? { part: k.part } : {}), unit: k.unit, units, ready: r?.ready == null ? null : Number(r.ready), days: Number(r?.days ?? 0), first, last: r?.last == null ? null : String(r.last), perWeek: perWeek(units, first, today) });
    } catch (e) { failed.push({ id: k.id, why: why(e) }); }
  }
  return { ok: entries.length > 0, today, note: "Counts and days only. 'ready' says that the answer of a case is in, never which; null where its table does not say. 'units' is the most the test can have: its own rule may leave cases out.", entries, failed };
}
