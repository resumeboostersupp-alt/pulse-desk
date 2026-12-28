// sig20: owner-only counts of the company figures set aside or mended, by figure and reason (register
// 2026-12-28-sig20-worked-out-figures-not-known-when-wrong, "mustAlsoReport"), through
// GET /api/collect?only=audit1&family=sig20 (cron secret; run by a person inside the database window). Store only, and
// no company is named.
import type { Sql } from "../db.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";
import { notKnown, type Figure, type Wrong } from "./figures.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const PREFIX = "sec-fundamentals:";
/** The entry's one switch: sales set aside by the restated rule in over this share of the copies means it is switched off. */
export const SWITCH_OFF_AT = 0.1;

export async function wrongCounts(sql: Sql) {
  const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  const [n] = await sql<{ copies: number; mixed: number; mixed_sales: number; current: number }>`select count(*)::int as copies, count(*) filter (where value->'data'->'mixed' is not null)::int as mixed,
      count(*) filter (where value->'data'->'mixed'->'revenue' is not null)::int as mixed_sales, count(*) filter (where value->'value'->>'v' = '3')::int as current
    from kv where key like ${`${PREFIX}%`} and jsonb_typeof(value->'data'->'quarters') = 'array'`;
  const rows = await sql<{ s: string; w: unknown }>`select substr(key, ${PREFIX.length + 1}::int) as s, value->'data'->'wrong' as w from kv where key like ${`${PREFIX}%`} and jsonb_typeof(value->'data'->'wrong') = 'object'`;
  const buys = new Set((await sql<{ s: string }>`select symbol as s from value_rows where not_buy = 0`.catch(() => [])).map((r) => r.s.replace(/\./g, "-")));
  const byReason: Record<string, number> = {}, mended: Record<string, number> = {}, newestNotKnown: Record<string, number> = {};
  let behindBuy = 0;
  for (const r of rows) {
    const wrong = asJson<Wrong>(r.w), d = { wrong } as Pick<Fundamentals, "wrong">;
    for (const [k, why] of Object.entries(wrong.why)) { bump(byReason, `${k}: ${why}`); if (notKnown(d, k as Figure)) bump(newestNotKnown, k); }
    for (const k of wrong.mended) bump(mended, k);
    if (buys.has(r.s)) behindBuy++;
  }
  return {
    ok: true, copies: Number(n.copies), readSinceThisRound: Number(n.current), withAFigureSetAsideOrMended: rows.length, byReason, mended, newestNotKnown, undervaluedBuysAmongThem: behindBuy,
    restated: { copies: Number(n.mixed), sales: Number(n.mixed_sales), switchOff: Number(n.current) > 0 && Number(n.mixed_sales) > SWITCH_OFF_AT * Number(n.current) },
  };
}
