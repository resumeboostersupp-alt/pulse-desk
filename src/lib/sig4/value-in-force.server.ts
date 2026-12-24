// sig4 (register 2026-12-24-sig4-value-list-in-force): keeping each session's Undervalued BUY names, and reading the
// list in force for a session. Store only. The kept row is closed when written (outcome.notGraded): it is evidence for
// the records, not a forecast, so no health count calls it overdue.
import type { Sql } from "../db.ts";
import { keepAllowed, valueListInForce, VALUE_BUYS_KIND, type KeptValueList } from "./value-in-force.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day10 = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));

/** One build's BUY names for its session; a later build for the same session replaces it only before the next close. */
export async function keepValueBuys(sql: Sql, day: string, builtAt: string, buys: readonly string[], nowMs: number): Promise<boolean> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !keepAllowed(day, nowMs)) return false;
  const detail: KeptValueList & { registerId: string } = { registerId: "2026-12-24-sig4-value-list-in-force", day, builtAt, buys: [...buys].sort() };
  const out = { notGraded: "a kept Undervalued list, not a forecast" };
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, graded_at, quoted, detail, outcome)
    values (${VALUE_BUYS_KIND}, 'stocks', ${day}, now(), now(), now(), ${buys.length}::float8, ${JSON.stringify(detail)}::jsonb, ${JSON.stringify(out)}::jsonb)
    on conflict (kind, subject, slot) do update set detail = excluded.detail, quoted = excluded.quoted, made_at = excluded.made_at, graded_at = excluded.graded_at`;
  return true;
}

/**
 * The Undervalued BUY names in force for session `session` and the list's session: the newest kept list for an earlier
 * session built by the session's close; before any is kept, value_rows under the same rule; else none.
 */
export async function readValueInForce(sql: Sql, session: string): Promise<{ buys: Set<string>; asOf: string | null }> {
  const kept = await sql<{ detail: unknown }>`select detail from estimates where kind = ${VALUE_BUYS_KIND} and subject = 'stocks' and slot < ${session} order by slot desc limit 3`.catch(() => []);
  const lists: KeptValueList[] = kept.map((r) => asJson<KeptValueList>(r.detail)).filter((d) => d && typeof d.day === "string" && Array.isArray(d.buys));
  if (!lists.length) {
    // Before the first kept list: the current build, only if it is for an earlier session and was built by the close.
    const v = await sql<{ symbol: string; day: unknown; built_at: unknown }>`select symbol, day, built_at from value_rows where not_buy = 0`.catch(() => []);
    if (v.length) {
      const builtAt = v[0].built_at instanceof Date ? v[0].built_at.toISOString() : String(v[0].built_at);
      lists.push({ day: day10(v[0].day), builtAt, buys: v.map((r) => String(r.symbol)) });
    }
  }
  const l = valueListInForce(lists, session);
  return l ? { buys: new Set(l.buys), asOf: l.day } : { buys: new Set(), asOf: null };
}

/** Read-only, for the integrator: the kept lists, the current build, and the list sessions the newest records read. */
export async function valueListsCheck(sql: Sql) {
  const kept = (await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${VALUE_BUYS_KIND} and subject = 'stocks' order by slot desc limit 15`).map((r) => {
    const d = asJson<KeptValueList>(r.detail);
    return { day: String(r.slot), builtAt: d.builtAt, buys: d.buys?.length ?? 0 };
  });
  const [cur] = await sql<{ day: unknown; built_at: unknown; buys: number }>`select min(day) as day, min(built_at) as built_at, count(*) filter (where not_buy = 0)::int as buys from value_rows`.catch(() => []);
  const recs = await sql<{ kind: string; slot: string; value_as_of: string | null; laggard_as_of: string | null }>`
    select kind, slot, detail->>'valueAsOf' as value_as_of, detail->>'laggardAsOf' as laggard_as_of from estimates
    where kind in ('screener3-opps-day', 'screener4-best-day') and subject = 'stocks' order by slot desc limit 10`;
  return {
    ok: true as const, registerId: "2026-12-24-sig4-value-list-in-force", kept,
    current: cur ? { day: day10(cur.day), builtAt: cur.built_at instanceof Date ? cur.built_at.toISOString() : String(cur.built_at ?? ""), buys: Number(cur.buys) } : null,
    records: recs.map((r) => ({ kind: r.kind, day: String(r.slot).slice(0, 10), valueAsOf: r.value_as_of, laggardAsOf: r.laggard_as_of, named: r.value_as_of != null || r.laggard_as_of != null })),
    note: `${kept.length} kept lists shown. Each record from the deploy on names the Undervalued list's session it read (valueAsOf), which should be the session before its own.`,
  };
}
