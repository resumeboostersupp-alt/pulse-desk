// algo8 (the learning engine, round 8 of 175): the night's block. The nightly step (algo2/nightly.server.ts) reads a due
// look of 2027 on the first night it is due at its row target, so nobody picks the moment, and stores counts, never the
// figure. Beside it: how old the forecast behind each Weather write was, worked out again the night after, when no newer
// run can be missing from the list. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algo8Looks } from "./looks.server.ts";
import { paceTo } from "./looks.ts";
import { algo8Params as A, shadowLooks as L } from "./params.ts";
import { runFields, type RunFields, type RunsKept } from "./run-age.ts";
import { storedRuns } from "./run-read.server.ts";
import { runAge } from "./run-params.ts";
import { selfNotes8, type ShadowLine } from "./self.ts";

export type WriteRuns = { forecastAt: string; rows: number; runs: RunFields["runs"]; sure: boolean };
/** The last two days' Weather writes by the moment their forecast was read. No outcome is selected. */
async function weatherWrites(sql: Sql, kept: RunsKept, now: number): Promise<WriteRuns[]> {
  if (kept.off) return [];
  const rows = await sql<{ f: string; wrote: unknown; n: number }>`
    select detail->>'forecastAt' as f, min(made_at) as wrote, count(*)::int as n from estimates
    where kind = 'crowd' and detail->>'group' = 'Weather' and detail->>'runsV' = ${runAge.version} and detail->>'forecastAt' is not null and made_at >= ${new Date(now - 2 * 86_400_000).toISOString()}::timestamptz
    group by 1 order by 1`;
  return rows.map((r) => {
    const f = runFields(kept, r.f, new Date(r.wrote as string).getTime());
    return { forecastAt: r.f, rows: Number(r.n), runs: f.runs, sure: f.runsSure === true };
  });
}

export async function algo8Store(sql: Sql, now: number = Date.now()): Promise<{ wrote: boolean; note: string }> {
  const night = new Date(now).toISOString().slice(0, 10);
  const [row] = await sql<{ has: boolean }>`select (summary -> ${A.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`;
  if (!row) return { wrote: false, note: `no engine night ${night} stored yet` };
  if (row.has) return { wrote: false, note: `algo8 block already stored for ${night}` };
  const t0 = Date.now();
  const { entries, family } = await algo8Looks(sql, now);
  const names = new Map<string, string>([...L.weather, L.props].map((x) => [x.registerId, x.name]));
  const lines: ShadowLine[] = entries.map((e) => ({ registerId: e.registerId, name: names.get(e.registerId) ?? e.registerId, units: e.counts.units, graded: e.counts.graded, dueDays: e.counts.dueDays, otherReading: e.counts.otherReading, silent: e.counts.silent, gate: e.gate, pace: e.gate.date ? paceTo(e.counts.graded, e.counts.firstDue, night, e.gate.date) : null, kept: e.look ? { date: e.look.date, rows: e.look.cell.rows } : null }));
  const kept = await storedRuns(sql);
  const runs = { off: kept.off, writes: await weatherWrites(sql, kept, now) };
  const fam = { registerId: family.registerId, common: family.common, gate: family.gate, looks: family.looks };
  const block = { version: A.version, night, at: new Date(now).toISOString(), looks: lines, family: fam, runs, self: selfNotes8(lines, runs, night), ms: Date.now() - t0 };
  await sql`update algo_nightly set summary = summary || jsonb_build_object(${A.summaryKey}::text, ${JSON.stringify(block)}::jsonb) where night = ${night}::date`;
  return { wrote: true, note: `algo8: ${lines.map((l) => `${l.name} ${l.graded}${l.gate.target == null ? "" : ` of ${l.gate.target}`}${l.kept ? " (look kept)" : ""}`).join(", ")}` };
}

/** Counts only: nights with the block, and the last days' Weather rows with and without a run age. */
export async function algo8Check(sql: Sql) {
  const nights = await sql<{ night: string; looks: unknown; family: unknown; runs: unknown; self: unknown; ms: number }>`
    select night::text as night, summary->'algo8'->'looks' as looks, summary->'algo8'->'family' as family, summary->'algo8'->'runs' as runs, summary->'algo8'->'self' as self, (summary->'algo8'->>'ms')::int as ms
    from algo_nightly where (summary -> 'algo8') is not null order by night desc limit 5`;
  const rows = await sql<{ day: string; rows: number; aged: number; sure: number; centre: number; why: string | null }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows, count(*) filter (where jsonb_typeof(detail->'runs') = 'object')::int as aged,
      count(*) filter (where detail->>'runsSure' = 'true')::int as sure, count(*) filter (where jsonb_typeof(detail->'centre') = 'number')::int as centre, max(detail->>'runsWhy') as why
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and detail ? 'runsV' group by 1 order by 1 desc limit 7`;
  const kept = await storedRuns(sql);
  return { ok: true, version: A.version, nightsWithBlock: nights, weatherRows: rows, runTimes: { readAt: kept.readAt, off: kept.off, newest: kept.rows.map((r) => [r.model, r.runs[0], r.runs.length]) }, note: "counts and run times only: no outcome is selected" };
}
