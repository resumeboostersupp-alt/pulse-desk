// algo6 (the learning engine, round 6 of 175): the store reads and writes of the second stock watch and the idea kinds.
// Routes (src/routes/api/jobs.ts, cron secret, database window only):
//   mode=algo6-dry     tonight's algo6 block computed in full and printed; writes nothing.
//   mode=algo6-check   nights carrying the block, and the watch as it stands.
// The nightly step (algo2/nightly.server.ts) writes the block into the night's algo_nightly row (summary->'algo6'). Reads:
//   stock records: slot, names written, whether graded_at is set, and the symbols named in the newest row of four records;
//   the kept copies of those companies' own filings (kv sec-fundamentals): revenue, cash from operations, net income;
//   algo_proposals and algo_track: counts. Never a return, hit, benchmark or grade. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { StockRow } from "../algo5/stocks.ts";
import { secKey } from "../sig7/one-class.ts";
import { kindTable } from "./kinds.ts";
import { algo6Params as A, watchTwo, propsShape, wxJoint } from "./params.ts";
import { selfNotes6, type Proposals } from "./self.ts";
import { checkInputs, watchList, type InputsLine, type Quarter } from "./watch.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readList(sql: Sql): Promise<StockRow[]> {
  const rows = await sql<{ kind: string; slot: string; names: number | null; graded: boolean }>`
    select kind, slot, quoted as names, graded_at is not null as graded from estimates where subject = 'stocks' and kind = ${watchTwo.list.kind} order by slot`;
  return rows.map((r) => ({ kind: r.kind, slot: String(r.slot).slice(0, 10), names: r.names == null ? null : Number(r.names), graded: r.graded === true }));
}

/** The companies in the newest row of each checked record, then their filed figures, then the lines. */
export async function readInputs(sql: Sql): Promise<InputsLine[]> {
  const named = [];
  for (const r of watchTwo.checked) {
    const [row] = await sql<{ slot: string; names: unknown }>`select slot, detail -> ${r.at}::text as names from estimates where subject = 'stocks' and kind = ${r.kind} order by slot desc limit 1`;
    // A row names a company as a symbol, or as a tuple that starts with one.
    const list = asJson<unknown[] | null>(row?.names ?? null) ?? [];
    named.push({ r, slot: row ? String(row.slot).slice(0, 10) : null, symbols: [...new Set(list.map((x) => String(Array.isArray(x) ? x[0] : x)))] });
  }
  const keys = [...new Set(named.flatMap((n) => n.symbols.map((s) => `sec-fundamentals:${secKey(s)}`)))];
  const figures = new Map<string, Quarter[]>();
  for (const r of keys.length
    ? await sql<{ key: string; q: unknown }>`
        select key, (select jsonb_agg(jsonb_build_array(x->'end', x->'revenue', x->'operatingCashFlow', x->'netIncome')) from jsonb_array_elements(value->'data'->'quarters') x) as q
        from kv where key = any(${keys}::text[]) and jsonb_typeof(value->'data'->'quarters') = 'array'`
    : []) figures.set(String(r.key), (asJson<Array<[string, number | null, number | null, number | null]> | null>(r.q) ?? []).map(([end, revenue, cash, profit]) => ({ end, revenue, cash, profit })));
  return named.map(({ r, slot, symbols }) => checkInputs(r, slot, symbols, { get: (s: string) => figures.get(`sec-fundamentals:${secKey(s)}`) } as ReadonlyMap<string, Quarter[]>));
}

async function readProposals(sql: Sql): Promise<Proposals> {
  const [p] = await sql<{ made: number; cleared: number; registered: number }>`
    select count(*)::int as made, count(*) filter (where to_jsonb(p) -> 'skeptic' ->> 'verdict' = 'clears the skeptic')::int as cleared, count(*) filter (where registered_as is not null)::int as registered from algo_proposals p`;
  const [t] = await sql<{ n: number }>`select count(distinct key)::int as n from algo_track where verdict is not null`;
  return { made: Number(p?.made ?? 0), cleared: Number(p?.cleared ?? 0), registered: Number(p?.registered ?? 0), judged: Number(t?.n ?? 0) };
}

/** Tonight's algo6 block, computed (no write). */
export async function algo6Block(sql: Sql, now: number) {
  const t0 = Date.now();
  const [list, inputs, proposals, kinds] = [watchList(await readList(sql), now), await readInputs(sql), await readProposals(sql), kindTable()];
  return { version: A.version, night: new Date(now).toISOString().slice(0, 10), at: new Date(now).toISOString(), registerId: watchTwo.registerId, list, inputs, kinds, proposals, self: selfNotes6({ kinds, proposals, list, inputs }), ms: Date.now() - t0 };
}

export const algo6Dry = async (sql: Sql, now: number = Date.now()) => ({ ok: true, dry: true, wrote: false, ...(await algo6Block(sql, now)) });

/** The night's write: the block into the night's algo_nightly row, once. */
export async function algo6Store(sql: Sql, now: number = Date.now()): Promise<{ wrote: boolean; note: string }> {
  const night = new Date(now).toISOString().slice(0, 10);
  const [row] = await sql<{ has: boolean }>`select (summary -> ${A.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`;
  if (!row) return { wrote: false, note: `no engine night ${night} stored yet` };
  if (row.has) return { wrote: false, note: `algo6 block already stored for ${night}` };
  const b = await algo6Block(sql, now);
  await sql`update algo_nightly set summary = summary || jsonb_build_object(${A.summaryKey}::text, ${JSON.stringify(b)}::jsonb) where night = ${night}::date`;
  return { wrote: true, note: `algo6: ${b.inputs.reduce((a, r) => a + r.checked, 0)} companies' figures checked, ${b.inputs.reduce((a, r) => a + r.flagged, 0)} look impossible` };
}

/** The two shadows' rows of the last ten days: written, spoken and why silent. Counts only. */
async function readShadows(sql: Sql) {
  const rows = await sql<{ v: string; why: string | null; n: number }>`
    select v, case when spoke then null else coalesce(why, 'no reason stored') end as why, count(*)::int as n from (
      select detail->>'jointV' as v, jsonb_typeof(detail->'oursJoint') = 'number' as spoke, detail->>'oursJointWhy' as why from estimates where kind = 'crowd' and detail->>'jointV' = ${wxJoint.version} and made_at >= now() - interval '10 days'
      union all
      select detail->>'shapeV', jsonb_typeof(detail->'oursShape') = 'number', detail->>'oursShapeWhy' from estimates where kind = 'crowd' and detail->>'shapeV' = ${propsShape.version} and made_at >= now() - interval '10 days'
    ) x group by 1, 2 order by 3 desc`;
  return [wxJoint.version, propsShape.version].map((version) => {
    const mine = rows.filter((r) => r.v === version);
    return { version, rows: mine.reduce((a, r) => a + Number(r.n), 0), spoke: mine.filter((r) => r.why == null).reduce((a, r) => a + Number(r.n), 0), silent: Object.fromEntries(mine.filter((r) => r.why != null).map((r) => [r.why, Number(r.n)])) };
  });
}

export async function algo6Check(sql: Sql, now: number = Date.now()) {
  const nights = await sql<{ night: string; self: unknown; inputs: unknown }>`select night::text as night, summary->'algo6'->'self' as self, summary->'algo6'->'inputs' as inputs from algo_nightly where (summary -> 'algo6') is not null order by night desc limit 7`;
  return { ok: true, version: A.version, nightsWithBlock: nights, list: watchList(await readList(sql), now), kinds: kindTable(), shadows: await readShadows(sql), note: "sessions, counts and symbols only: no return, hit or grade is selected" };
}
