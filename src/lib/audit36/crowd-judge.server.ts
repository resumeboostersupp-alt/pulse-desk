// audit36: the judges of five chances written beside an exchange's price (crowd.ts), read once by /api/jobs?mode=looks on
// 2027-06-30 (gas, two of rain) and 2029-03-31 (two of the yearly temperature). Before the day only counts are read:
// whether a contract is graded, never how. Two programs; where they part nothing is kept. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { num, obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { CROWD, crowdAgain, crowdAlso, crowdCell, crowdRead, unitsOf, type CrowdRow, type CrowdRule } from "./crowd.ts";
import { same } from "./sums.ts";

const iso = (v: unknown) => new Date(v as string).toISOString();
async function gradedRows(sql: Sql, rule: CrowdRule): Promise<CrowdRow[]> {
  const rows = await sql<Record<string, unknown>>`select subject, made_at, due_at, graded_at, quoted::float8 as price, hit, outcome->>'value' as value, detail from estimates
    where kind = 'crowd' and detail->>'group' = ${rule.group} and jsonb_typeof(detail -> ${rule.said}) = 'number' and made_at < due_at and hit is not null order by subject, made_at`;
  return rows.map((r) => {
    const d = obj(r.detail), value = r.value == null || r.value === "" ? NaN : Number(String(r.value).replace(/[$,]/g, ""));
    return { q: String(r.subject), made: iso(r.made_at), due: iso(r.due_at), graded: iso(r.graded_at ?? r.due_at), price: num(r.price), d: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, num(v)])), y: r.hit === true ? 1 : 0, value: Number.isFinite(value) ? value : null };
  });
}
export const crowdJudges = (sql: Sql, second = crowdAgain): OnceEntry[] => CROWD.map((rule) => {
  const read = once(() => gradedRows(sql, rule));
  return {
    id: rule.id, date: rule.on, bar: "register",
    counts: async (): Promise<Counts> => {
      const more = rule.moreDaysThan ?? -1;
      const [c] = await sql<{ rows: number; units: number; graded: number; clusters: number }>`
        with mine as (select subject, due_at, hit is not null as done from estimates where kind = 'crowd' and detail->>'group' = ${rule.group} and jsonb_typeof(detail -> ${rule.said}) = 'number' and made_at < due_at
          and (${more}::float8 < 0 or (jsonb_typeof(detail->'rainDaysLeft') = 'number' and (detail->>'rainDaysLeft')::float8 > ${more}::float8)) and (${rule.by} <> 'day' or due_at < ${`${rule.before}T00:00:00Z`}::timestamptz))
        select count(*)::int as rows, count(distinct subject)::int as units, (case when ${rule.lastOnly} then count(distinct subject) filter (where done) else count(*) filter (where done) end)::int as graded,
          (case when ${rule.by} = 'day' then count(distinct (due_at at time zone 'UTC')::date) filter (where done) else count(distinct subject) filter (where done) end)::int as clusters from mine`;
      return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.clusters ?? 0), note: `${Number(c?.rows ?? 0)} rows; needs ${rule.rows} graded on ${rule.clusters} ${rule.by === "day" ? "due days" : "questions (dueDays counts questions here)"}` };
    },
    cell: async () => { const rows = await read(), a = crowdRead(unitsOf(rule, rows)); same(a, second(rule, rows)); return crowdCell(rule, a); },
    also: async () => crowdAlso(rule, await read()),
  };
});
