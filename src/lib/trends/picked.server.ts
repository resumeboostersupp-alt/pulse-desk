// earn12: the store side of the sentences picked from whole reports (picked.ts). One small row a company in the key store, its newest report
// only, while the switch report-said is on; at most 4 MB; a row goes 400 days after its report was filed. No request, no page.
import type { Sql } from "../db.ts";
import type { PickedRow } from "./picked.ts";

export const PICKED = "report-said:", CAP = 4_000_000, KEEP_DAYS = 400, PICKED_LOT = 1200;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const bytes = async (sql: Sql): Promise<number> => Number((await sql<{ b: number | null }>`select sum(pg_column_size(value) + pg_column_size(key))::float8 as b from kv where key like ${`${PICKED}%`}`)[0]?.b ?? 0);

/** How many rows were written: none while the switch is off or the cap is reached. */
export async function keepPicked(sql: Sql, rows: readonly PickedRow[], now = Date.now()): Promise<number> {
  const { readSwitch } = await import("../history/switches.ts");
  if (!rows.length || !(await readSwitch(sql, "report-said"))) return 0;
  const oldest = new Date(now - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  await sql`delete from kv where key like ${`${PICKED}%`} and value->>'filed' < ${oldest}`;
  if ((await bytes(sql)) >= CAP) return 0;
  const newest = new Map<string, PickedRow>();
  for (const r of rows) { const had = newest.get(r.cik); if (r.filed >= oldest && (!had || r.filed >= had.filed)) newest.set(r.cik, r); }
  let kept = 0;
  for (const { cik, ...r } of newest.values()) kept += (await sql<{ key: string }>`insert into kv (key, value, at) values (${PICKED + cik}, ${JSON.stringify(r)}::jsonb, now())
    on conflict (key) do update set value = excluded.value, at = excluded.at where kv.value->>'filed' <= excluded.value->>'filed' returning key`).length;
  return kept;
}
/** Counts only. */
export async function pickedHeld(sql: Sql) {
  const { readSwitch } = await import("../history/switches.ts");
  const [r] = await sql<{ n: number; gc: number; mw: number }>`select count(*)::int as n, count(value->>'gc')::int as gc, count(value->>'mw')::int as mw from kv where key like ${`${PICKED}%`}`;
  return { on: await readSwitch(sql, "report-said"), reports: Number(r?.n ?? 0), doubt: Number(r?.gc ?? 0), weak: Number(r?.mw ?? 0), bytes: await bytes(sql) };
}
/** For the readers of part two, in the entry's order. Companies read before are taken out where they are known, outside the site. */
export async function pickedLot(sql: Sql) {
  const rows = await sql<{ cik: string; value: unknown }>`select substr(key, ${PICKED.length + 1}::int) as cik, value from kv where key like ${`${PICKED}%`} and (value->>'gc' is not null or value->>'mw' is not null) order by md5('earn12 picked|' || (value->>'accession')) limit ${PICKED_LOT}`;
  return { registerId: "2026-12-31-earn12-weak-controls-ws2", sign: "picked", rows: rows.map((r) => { const v = asJson<Omit<PickedRow, "cik">>(r.value); return { cik: r.cik, paper: v.accession, form: v.form, filed: v.filed, doubt: v.gc, weak: v.mw }; }) };
}
