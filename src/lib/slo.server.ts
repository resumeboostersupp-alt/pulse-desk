// The service-level store (src/lib/slo.ts; table slo_samples, migration 0290). Every function here swallows its own
// failure: a sample that could not be written or read never breaks the answer it rides on.
import type { Sql } from "./db.ts";
import { FRESH_SAMPLE_EVERY_MS, WINDOW_DAYS, judgeSlos, type SloId, type SloSample } from "./slo.ts";

/** Writes samples (from the live check's store, or the hourly freshness sample). */
export async function writeSamples(sql: Sql, samples: readonly SloSample[], source: string): Promise<number> {
  let n = 0;
  for (const s of samples) {
    try {
      await sql`insert into slo_samples (at, sli, good, total, source) values (${new Date(s.at).toISOString()}, ${s.sli}, ${s.good}, ${s.total}, ${source})`;
      n++;
    } catch {
      /* the next sample, or the next run */
    }
  }
  return n;
}

/** Writes the freshness sample unless one was written in the last FRESH_SAMPLE_EVERY_MS. */
export async function writeFreshSampleIfDue(sql: Sql, sample: SloSample | null, now: number): Promise<boolean> {
  if (!sample) return false;
  try {
    const since = new Date(now - FRESH_SAMPLE_EVERY_MS).toISOString();
    const [row] = await sql<{ n: number }>`select count(*)::int as n from slo_samples where sli = 'fresh' and at > ${since}`;
    if (Number(row?.n ?? 0) > 0) return false;
    return (await writeSamples(sql, [sample], "health")) === 1;
  } catch {
    return false;
  }
}

/** The last WINDOW_DAYS of samples, judged. Null when the store could not be read. */
export async function sloBlock(sql: Sql, now: number): Promise<(ReturnType<typeof judgeSlos> & { at: string | null }) | null> {
  try {
    const since = new Date(now - WINDOW_DAYS * 86_400_000).toISOString();
    const rows = await sql<{ ms: number; sli: string; good: number; total: number }>`select (extract(epoch from at) * 1000)::bigint as ms, sli, good, total from slo_samples where at > ${since} order by at`;
    const samples: SloSample[] = rows.map((r) => ({ at: Number(r.ms), sli: r.sli as SloId, good: Number(r.good), total: Number(r.total) }));
    // polish1: the newest sample's time, so the panel shows its as-of from the stored rows.
    return { ...judgeSlos(samples, now), at: rows.length ? new Date(Number(rows[rows.length - 1].ms)).toISOString() : null };
  } catch {
    return null;
  }
}
