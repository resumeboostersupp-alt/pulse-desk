// The ages behind the per-tab freshness map (tab-freshness.ts), read from the store (fresh1, 2026-12-21). One reader for
// /api/health and the nightly check, so the staleness alarm says the same thing in both. Read-only, no outside request.
import { kvKeys, type AgeBook } from "./tab-freshness.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** What the caller already read (health reads the price age and the bets picture for its own blocks). */
export type AgeBookParts = { pricesAgeMin?: number | null; betsAgeMin?: Partial<Record<"kalshi" | "polymarket", number | null>> };

/** Every source's newest write (ms) and each kept feed's cadence, as of `nowMs`. */
export async function readAgeBook(sql: Sql, nowMs: number, parts: AgeBookParts = {}): Promise<AgeBook> {
  const { judgeFeeds } = await import("./feed-cadence.ts");
  const at = new Map<string, number | null>();
  const feedEveryMs = new Map<string, number | null>();
  for (const f of judgeFeeds(await (await import("./feed-rows.server.ts")).readFeedRows(sql, nowMs), nowMs).feeds) {
    at.set(`feed:${f.key}`, f.ageHours == null ? null : nowMs - f.ageHours * 3600_000);
    feedEveryMs.set(f.key, f.everyHours == null ? null : f.everyHours * 3600_000);
  }
  const rows = await sql<{ key: string; ms: number | null }>`select key, (extract(epoch from at) * 1000)::bigint as ms from kv where key = any(${kvKeys()}::text[])`;
  for (const r of rows) at.set(`kv:${r.key}`, r.ms == null ? null : Number(r.ms));
  let pricesAge = parts.pricesAgeMin;
  if (pricesAge === undefined) {
    const [p] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 60 as age from price_points where symbol not like '%@coinbase'`;
    pricesAge = p?.age == null ? null : Number(p.age);
  }
  if (pricesAge != null) at.set("prices", nowMs - pricesAge * 60_000);
  let bets = parts.betsAgeMin;
  if (bets === undefined) {
    const got = await sql<{ venue: string; age: number | null }>`select venue, extract(epoch from (now() - max(seen_at))) / 60 as age from bets group by venue`;
    bets = Object.fromEntries(got.map((r) => [r.venue, r.age == null ? null : Number(r.age)]));
  }
  for (const venue of ["kalshi", "polymarket"] as const) {
    const age = bets[venue];
    if (age != null) at.set(`bets:${venue}`, nowMs - age * 60_000);
  }
  // screen_days holds a day, not a time: its session's close stands for the write.
  const [scanDay] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  if (scanDay?.day) at.set("scan", (await import("./nyse-calendar.ts")).sessionCloseMs(scanDay.day));
  return { now: nowMs, at, feedEveryMs };
}
