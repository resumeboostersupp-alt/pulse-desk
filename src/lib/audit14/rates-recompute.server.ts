// audit14 item 2: the store half of rates-recompute.ts. Reads the value board's record rows (bet-value.server.ts
// RECORD_SQL, as the kept table is built from), the same cells in plain SQL, and the kept table (kv bet-base-rates:v1).
// Store reads only; nothing written, no outside host. Reached through the secret-guarded
// GET /api/collect?only=audit1&family=rates, in the database window.
import type { Sql } from "../db.ts";
import { RECORD_SQL } from "../bet-value.server.ts";
import { keptRates, marksFromRecord } from "../outside1/ladder.server.ts";
import { compareRates, type RatesCheck, type SqlCell } from "./rates-recompute.ts";

/** The base-rate cells in plain SQL. Written apart from buildBaseRates on purpose: it must not share its code. */
export const RATES_SQL = `
  with r as (${RECORD_SQL}),
  s as (
    select venue, id, question, price as p, yes as won from r
    union all select venue, id, question, 1 - price, not yes from r),
  b as (
    select venue, id, question, won, least(9, floor(p * 10 + 1e-9))::int as band from s
    where p >= 0.02 - 1e-9 and p <= 0.98 + 1e-9)
  select venue || '|a|' || band as key, count(*)::int as n, count(*) filter (where won)::int as won, count(distinct question)::int as q
    from b group by venue, band
  union all
  select 'kalshi|s|' || upper(split_part(id, '-', 1)) || '|' || band, count(*)::int, count(*) filter (where won)::int, count(distinct question)::int
    from b where venue = 'kalshi' and position('-' in id) > 1 group by upper(split_part(id, '-', 1)), band`;

export async function readRatesCheck(sql: Sql): Promise<{ at: string; check: RatesCheck; note: string }> {
  const raw = (await sql.query(RECORD_SQL)) as unknown as Array<Record<string, unknown>>;
  const cells = ((await sql.query(RATES_SQL)) as Array<{ key: string; n: unknown; won: unknown; q: unknown }>).map((c): SqlCell => ({ key: c.key, n: Number(c.n), won: Number(c.won), q: Number(c.q) }));
  const kept = await keptRates(sql);
  return {
    at: new Date().toISOString(),
    check: compareRates(marksFromRecord(raw), cells, kept),
    note: "The bet cards' base-rate rung: the site's own table (buildBaseRates) on the value board's record rows against the same cells in plain SQL (per exchange and band, per Kalshi series and band). Mismatches are formula faults; drift is the kept table's age.",
  };
}
