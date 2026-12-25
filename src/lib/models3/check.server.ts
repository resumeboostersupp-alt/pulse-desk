// models3: the round's one read-only check for the integrator (GET /api/jobs?mode=models3-check, cron secret, database
// window). Store only: nothing is written, no outside host is asked. It prints, after the deploy:
//   tieVoid    the tie row's void as the dry route would plan it (item A);
//   propsLate  the late Props injury rows (item B) by game day: written, differing from ours, graded;
//   wxEns      the Weather crowd rows since the deploy that name wx-ens-v1, with a chance or silent by reason;
//   buys       when each Best buys session's 5-session grade and each Opportunities session's 20-session grade comes
//              due, whether its close is stored and whether it is graded (G2);
//   misses     the swing ranking and spark records' sessions against the big-move record's, with the board's size, and
//              the collector's own notes for "swing candidates" by session from the runs it still keeps.
// Counts only: no registered challenger's outcome is selected (graded counts, never hits or scores).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { sessionAfter } from "../signals/forward.ts";
import { tieVoidRun } from "./tie-void.server.ts";
import { LATE_KIND } from "./props-late.server.ts";
import { models3Params } from "./params.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The newest "swing candidates <day>: ..." note per session in a run's note text. Pure. */
export function swingNotes(runs: ReadonlyArray<{ at: string; note: string | null }>): Record<string, { at: string; note: string }> {
  const out: Record<string, { at: string; note: string }> = {};
  for (const r of runs) {
    for (const m of String(r.note ?? "").matchAll(/swing candidates (\d{4}-\d{2}-\d{2})[^·]*/g)) out[m[1]] = { at: r.at, note: m[0].trim().slice(0, 240) };
  }
  return out;
}

export async function models3Check(sql: Sql, now: number = Date.now()) {
  const tieVoid = await tieVoidRun(sql, { write: false, now });
  const late = await sql<{ slot: string; rows: number; changed: number; graded: number }>`
    select slot, count(*)::int as rows, count(*) filter (where (detail->>'changed')::boolean)::int as changed, count(*) filter (where graded_at is not null)::int as graded
    from estimates where kind = ${LATE_KIND} group by slot order by slot`;
  const ens = await sql<{ day: string; rows: number; speaks: number; why: string | null }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows, count(*) filter (where detail->>'oursEns' is not null)::int as speaks, min(detail->>'oursEnsWhy') as why
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and detail->>'ensV' = ${models3Params.weather.version} group by 1 order by 1`;
  const whys = await sql<{ why: string; n: number }>`
    select detail->>'oursEnsWhy' as why, count(*)::int as n from estimates
    where kind = 'crowd' and detail->>'ensV' = ${models3Params.weather.version} and detail->>'oursEns' is null group by 1 order by 2 desc`;
  const [spy] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = spy?.day ? String(spy.day).slice(0, 10) : null;
  const buyRows = async (kind: string, h: number) =>
    (await sql<{ slot: string; made_at: string; graded: boolean }>`select slot::text as slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as made_at, graded_at is not null as graded from estimates where kind = ${kind} and subject = 'stocks' order by slot desc limit 10`)
      .reverse()
      .map((r) => {
        const day = String(r.slot).slice(0, 10);
        const due = sessionAfter(day, h);
        return { day, writtenAt: r.made_at, gradeSession: due, closeStored: !!stored && due <= stored, graded: r.graded };
      });
  const graded5 = new Set((await sql<{ slot: string }>`select slot::text as slot from estimates where kind = 'screener4-best-5' and subject = 'stocks' and outcome is not null`).map((r) => String(r.slot).slice(0, 10)));
  const best = (await buyRows("screener4-best-day", 5)).map((r) => ({ ...r, graded: graded5.has(r.day) }));
  const opps = await buyRows("screener3-opps-day", 20);
  const slots = async (kind: string) => (await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = ${kind} and slot >= ${new Date(now - 21 * 86400_000).toISOString().slice(0, 10)} order by slot`).map((r) => ({ day: String(r.slot).slice(0, 10), n: Number(asJson<{ n?: number }>(r.detail)?.n ?? NaN) }));
  const top = await slots("explosive-top-day");
  const spark = new Set((await slots("explosive-spark-day")).map((r) => r.day));
  const swingSetups = (await slots("swing-setups-day")).map((r) => r.day);
  const swing2 = new Set((await slots("swing2-top20-day")).map((r) => r.day));
  const runs = await sql<{ at: string; note: string | null }>`select to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as at, note from collector_runs where at > now() - interval '14 days' and note like '%swing candidates%' order by id`;
  const notes = swingNotes(runs);
  return {
    at: new Date(now).toISOString(),
    tieVoid: { ok: tieVoid.ok, found: tieVoid.found, alreadyVoid: tieVoid.alreadyVoid, rows: tieVoid.rows.map((r) => ({ id: r.id, subject: r.subject, before: r.before.hit, after: r.after.hit })), note: tieVoid.note },
    propsLate: late,
    wxEns: { byDay: ens, silent: whys },
    buys: { spyStored: stored, bestBuys5: best, opportunities20: opps },
    misses: {
      sparkMissing: top.filter((t) => !spark.has(t.day)).map((t) => ({ day: t.day, boardNames: Number.isFinite(t.n) ? t.n : null })),
      swing2Missing: swingSetups.filter((d) => !swing2.has(d)).map((d) => ({ day: d, lastNote: notes[d] ?? null })),
    },
  };
}
