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
  // audit31: these are the Undervalued value check, which the pages do not call a BUY, and a mark on ANY period counts
  // (3 became 23 on 2026-12-29 as the sweep went through the alphabet). So: how many have a NEWEST figure not known, and
  // how many of the stock BUYs the pages do show have a mark (that rule reads price and trading, no company figure).
  const { readStrictDays } = await import("../buys6/shown.server.ts"), { finishedDay, shownNames } = await import("../buys6/shown.ts");
  const days = await readStrictDays(sql).catch(() => []), shown = new Set(shownNames(days, finishedDay(days)?.day ?? null).map((x) => x.symbol.replace(/\./g, "-")));
  let behindBuy = 0, newest = 0, behindShown = 0;
  for (const r of rows) {
    const wrong = asJson<Wrong>(r.w), d = { wrong } as Pick<Fundamentals, "wrong">;
    for (const [k, why] of Object.entries(wrong.why)) { bump(byReason, `${k}: ${why}`); if (notKnown(d, k as Figure)) bump(newestNotKnown, k); }
    for (const k of wrong.mended) bump(mended, k);
    if (shown.has(r.s)) behindShown++;
    if (!buys.has(r.s)) continue;
    behindBuy++;
    if (Object.keys(wrong.why).some((k) => notKnown(d, k as Figure))) newest++;
  }
  return {
    ok: true, copies: Number(n.copies), readSinceThisRound: Number(n.current), withAFigureSetAsideOrMended: rows.length, byReason, mended, newestNotKnown, undervaluedBuysAmongThem: behindBuy,
    valueCheckMet: { notABuyCall: true, withAMarkInAnyPeriod: behindBuy, withANewestFigureNotKnown: newest }, stockBuysShown: { names: shown.size, withAMarkInAnyPeriod: behindShown },
    restated: { copies: Number(n.mixed), sales: Number(n.mixed_sales), switchOff: Number(n.current) > 0 && Number(n.mixed_sales) > SWITCH_OFF_AT * Number(n.current) },
  };
}
