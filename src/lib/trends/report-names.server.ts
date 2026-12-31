// earn13: the store side of the sentences that name another listed company (report-names.ts; table report_names, migration 0421): a
// company's newest yearly and newest quarterly report, while the switch report-names is on; at most 20 MB; a row goes 400 days after its
// report was filed, also while the switch is off. No request of its own, no page.
import type { Sql } from "../db.ts";
import { kindOf, type NamedSentence, type NamesRow } from "./report-names.ts";

export const CAP = 20_000_000, /** a batch never passes the cap: nothing is added within this of it */ MARGIN = 500_000, KEEP_DAYS = 400, LOT_ROWS = 6000;
const bytes = async (sql: Sql): Promise<number> => Number((await sql<{ b: number }>`select pg_total_relation_size('report_names')::float8 as b`)[0]?.b ?? 0);
const isOn = async (sql: Sql) => (await import("../history/switches.ts")).readSwitch(sql, "report-names");

/** How many rows were written: none while the switch is off or the room is used. */
export async function keepNames(sql: Sql, rows: readonly NamesRow[], now = Date.now(), cap = CAP): Promise<number> {
  if (!rows.length) return 0;
  const oldest = new Date(now - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  await sql`delete from report_names where filed < ${oldest}::date`;
  if (!(await isOn(sql)) || (await bytes(sql)) >= cap - MARGIN) return 0;
  const newest = new Map<string, NamesRow & { kind: string }>();
  for (const r of rows) { const kind = kindOf(r.form), k = `${r.cik} ${kind}`, had = newest.get(k); if (r.filed >= oldest && (!had || r.filed > had.filed)) newest.set(k, { ...r, kind }); }
  if (!newest.size) return 0;
  // the same report read a second time writes nothing
  return (await sql.query<{ cik: string }>(
    `insert into report_names (cik, kind, accession, form, filed, found, said) select cik, kind, accession, form, filed, found, said from jsonb_to_recordset($1::jsonb) as x(cik text, kind text, accession text, form text, filed date, found int, said jsonb)
     on conflict (cik, kind) do update set accession = excluded.accession, form = excluded.form, filed = excluded.filed, found = excluded.found, said = excluded.said, at = now() where report_names.filed < excluded.filed returning cik`, [JSON.stringify([...newest.values()])])).length;
}
/** Counts only: no sentence and no name. */
export async function namesKept(sql: Sql) {
  const rows = await sql<{ kind: string; reports: number; found: number; kept: number; newest: string | null }>`select kind, count(*)::int as reports, sum(found)::int as found, sum(jsonb_array_length(said))::int as kept, max(filed)::text as newest from report_names group by kind order by kind`;
  const [c] = await sql<{ n: number }>`select count(distinct cik)::int as n from report_names`;
  return { on: await isOn(sql), companies: Number(c?.n ?? 0), byKind: rows.map((r) => ({ ...r, kind: r.kind === "K" ? "yearly" : "quarterly" })), bytes: await bytes(sql), cap: CAP, keepDays: KEEP_DAYS };
}
/** For the readers of part two. The script draws the lot; companies read before are taken out there. */
export async function keptLot(sql: Sql) {
  const rows = await sql<{ cik: string; accession: string; form: string; filed: string; said: unknown }>`select cik, accession, form, filed::text as filed, said from report_names order by md5('earn13 whole|' || accession) limit ${LOT_ROWS}`;
  return { registerId: "2026-12-31-earn13-who-names-whom", lot: "whole", rows: rows.flatMap((r) => ((typeof r.said === "string" ? JSON.parse(r.said) : r.said) as NamedSentence[]).map(([name, , text], place) => ({ cik: r.cik, paper: r.accession, form: r.form, filed: r.filed, place, name, text }))) };
}
