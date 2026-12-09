// feed_latency (migration 0074): the browsers' tick-to-screen summaries, one row per source and hour. Rules: stream-delay.ts.
import { cleanReport, type DelaySummary } from "./stream-delay.ts";

type Q = { query: <T = unknown>(text: string, params?: unknown[]) => Promise<T[]> };

/** Adds one browser's summary to this hour's rows: sample-weighted mean of medians, the largest 95th percentile. */
export async function storeDelays(sql: Q, rows: readonly DelaySummary[], now: number = Date.now()): Promise<number> {
  const hour = new Date(Math.floor(now / 3600_000) * 3600_000).toISOString();
  for (const r of rows) {
    await sql.query(
      `insert into feed_latency (hour, source, samples, p50_ms, p95_ms, max_ms, gaps) values ($1::timestamptz, $2, $3, $4, $5, $6, $7)
       on conflict (hour, source) do update set
         p50_ms = round((coalesce(feed_latency.p50_ms, 0)::numeric * feed_latency.samples + excluded.p50_ms::numeric * excluded.samples) / greatest(1, feed_latency.samples + excluded.samples))::int,
         p95_ms = greatest(coalesce(feed_latency.p95_ms, 0), excluded.p95_ms), max_ms = greatest(coalesce(feed_latency.max_ms, 0), excluded.max_ms),
         samples = feed_latency.samples + excluded.samples, gaps = feed_latency.gaps + excluded.gaps`,
      [hour, r.source, r.samples, r.p50, r.p95, r.maxMs, r.gaps],
    );
  }
  return rows.length;
}

/** The last 24 hours per source. [] before any report or without the table. */
export async function readDelays(sql: Q): Promise<DelaySummary[]> {
  try {
    const rows = await sql.query<{ source: string; samples: number; p50: number | null; p95: number | null; max_ms: number | null; gaps: number }>(
      `select source, sum(samples)::int as samples, round(sum(p50_ms::numeric * samples) / greatest(1, sum(samples)))::int as p50, max(p95_ms)::int as p95, max(max_ms)::int as max_ms, sum(gaps)::int as gaps
       from feed_latency where hour > now() - interval '24 hours' group by source order by source`,
    );
    return cleanReport(rows.map((r) => ({ source: r.source, samples: r.samples, p50: r.p50, p95: r.p95, maxMs: r.max_ms, gaps: r.gaps })));
  } catch {
    return [];
  }
}
