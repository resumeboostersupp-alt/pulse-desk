// The database side of the door (ingest/door.ts; migration 0285_ingest_quarantine.sql): rows a collector received
// and did not store go to ingest_quarantine, grouped by reason, with the source and the collector's build; Data status
// reads the counts by source. A quarantine write never fails the collector (the live rows are the work; the
// quarantine is the record of what was turned away).
import { groupBad, sortAtDoor, type DoorContext, type Shape, type Sorted } from "./door.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** The deployed build that wrote a row (Vercel's commit), else "local": the collector version on every quarantine row. */
export function collectorVersion(env: Readonly<Record<string, string | undefined>> = typeof process !== "undefined" ? process.env : {}): string {
  const sha = env.VERCEL_GIT_COMMIT_SHA ?? env.GITHUB_SHA;
  return sha ? sha.slice(0, 12) : "local";
}

/** Keeps the bad rows of one write call, one ingest_quarantine row a reason. Returns how many rows were turned away. */
export async function quarantine<Row>(sql: Sql, dataset: string, source: string, bad: Sorted<Row>["bad"], at: number = Date.now()): Promise<number> {
  if (!bad.length) return 0;
  const groups = groupBad(bad);
  await sql
    .query(
      `insert into ingest_quarantine (dataset, source, reason, n, samples, collector, at)
       select $1, $2, g.reason, g.n, g.samples, $3, $4::timestamptz from jsonb_to_recordset($5::jsonb) as g(reason text, n int, samples jsonb)`,
      [dataset, source, collectorVersion(), new Date(at).toISOString(), JSON.stringify(groups)],
    )
    .catch(() => undefined);
  return bad.length;
}

/** Sorts rows at the door and keeps the bad ones; the caller writes `good` only. */
export async function admit<Row>(sql: Sql, shape: Shape, source: string, rows: readonly Row[], ctx: DoorContext, view?: (r: Row) => Readonly<Record<string, unknown>>): Promise<Row[]> {
  const sorted = sortAtDoor(shape, rows, ctx, view);
  await quarantine(sql, shape.dataset, source, sorted.bad, ctx.now);
  return sorted.good;
}

export type QuarantineLine = { dataset: string; source: string; n: number; calls: number; newest: string; reasons: string[] };

export type QuarantineSource = { source: string; n: number; newest: string; stores: QuarantineLine[] };

/** The same lines grouped by the source that sent them, the source with most rows turned away first. Pure. */
export function bySource(lines: readonly QuarantineLine[]): QuarantineSource[] {
  const by = new Map<string, QuarantineSource>();
  for (const l of lines) {
    const g = by.get(l.source) ?? { source: l.source, n: 0, newest: l.newest, stores: [] };
    g.n += l.n;
    if (l.newest > g.newest) g.newest = l.newest;
    g.stores.push(l);
    by.set(l.source, g);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.source.localeCompare(b.source));
}

/** Rows turned away in the last `days` days by dataset and source, most first (Data status). */
export async function quarantineCounts(sql: Sql, days = 7): Promise<QuarantineLine[]> {
  const rows = await sql.query<{ dataset: string; source: string; n: number; calls: number; newest: string; reasons: string[] }>(
    `select dataset, source, sum(n)::int as n, count(*)::int as calls, to_char(max(at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as newest,
       (array_agg(distinct reason order by reason))[1:4] as reasons
     from ingest_quarantine where at > now() - make_interval(days => $1::int) group by dataset, source order by sum(n) desc, dataset, source limit 40`,
    [days],
  );
  return rows.map((r) => ({ dataset: r.dataset, source: r.source, n: Number(r.n), calls: Number(r.calls), newest: r.newest, reasons: r.reasons ?? [] }));
}
