// The database side of the freshness chain (pipeline3, freshness-chain.ts; migration 0287 freshness_hops).
import type { HopSample, HopSource, HopStat } from "./freshness-chain.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** One measured source → store lag, written beside the collector's own write. Never throws. */
export async function noteHop(sql: Sql, source: HopSource, sample: HopSample | null): Promise<void> {
  if (!sample) return;
  await sql
    .query(`insert into freshness_hops (source, lag_ms, max_ms, n) values ($1, $2, $3, $4)`, [source, Math.round(sample.lagMs), Math.round(sample.maxMs), sample.n])
    .catch(() => undefined);
}

/** The last day's lag per source: the median of each write's median, the largest, the number of writes. */
export async function hopStats(sql: Sql): Promise<HopStat[]> {
  const rows = await sql.query<{ source: string; lag: number | null; max: number | null; samples: number; newest: string | null }>(
    `select source, percentile_cont(0.5) within group (order by lag_ms)::float8 as lag, max(max_ms)::float8 as max, count(*)::int as samples, max(at)::text as newest
       from freshness_hops where at > now() - interval '24 hours' group by source order by source`,
  );
  return rows.map((r) => ({ source: r.source as HopSource, lagMs: r.lag == null ? null : Number(r.lag), maxMs: r.max == null ? null : Number(r.max), samples: Number(r.samples), newest: r.newest }));
}

/** Store ages now for the measured sources (each read on its own index or a kept picture). */
export async function storeAges(sql: Sql, now: number = Date.now()): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  const [price] = await sql.query<{ ms: number | null }>(`select (extract(epoch from max(at)) * 1000)::float8 as ms from price_points where at > now() - interval '14 days'`).catch(() => [{ ms: null }]);
  out["Stored prices"] = price?.ms == null ? null : now - Number(price.ms);
  const [scan] = await sql.query<{ day: string | null }>(`select max(day)::text as day from screen_days where day > current_date - 30`).catch(() => [{ day: null }]);
  const close = scan?.day ? (await import("./nyse-calendar.ts")).sessionCloseMs(scan.day) : null;
  out["Nightly stock scan"] = close == null ? null : now - close;
  try {
    const [{ cachedBetsPicture }, { betsPicture }] = await Promise.all([import("./bets-picture-cache.server.ts"), import("./bets-health.server.ts")]);
    const picture = await cachedBetsPicture(sql, betsPicture);
    const k = picture.venues.kalshi?.newestAgeMin;
    const p = picture.venues.polymarket?.newestAgeMin;
    out["Kalshi list"] = k == null ? null : k * 60_000;
    out["Polymarket list"] = p == null ? null : p * 60_000;
  } catch {
    // Unknown, never a guess.
  }
  return out;
}

export async function chainView(sql: Sql, now: number = Date.now()) {
  const { tabChains } = await import("./freshness-chain.ts");
  const [hops, ages] = await Promise.all([hopStats(sql), storeAges(sql, now)]);
  return { hops, tabs: tabChains(hops, ages) };
}
