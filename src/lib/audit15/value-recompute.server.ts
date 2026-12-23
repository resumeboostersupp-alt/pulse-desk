// audit15 (formulas, the bet panel numbers): the store half of value-recompute.ts. Reads the value board's record rows
// (bet-value.server.ts RECORD_SQL), the same "All" cells in plain SQL, the stored quotes' break-even both ways, and the
// kept record (kv bet-value-record). Store reads only; nothing written, no outside host. Reached through the
// secret-guarded GET /api/collect?only=audit1&family=value, in the database window.
import type { Sql } from "../db.ts";
import { feePerShare } from "../bet-value.ts";
import { marksOf, RECORD_SQL } from "../bet-value.server.ts";
import { compareValue, type QuoteCheck, type SqlValueCell, type ValueCheck } from "./value-recompute.ts";

/** Kalshi's published taker fee per share on a 100-contract order (the order's fee rounded up to the cent), and Polymarket's rate x c x (1 - c) to a thousandth of a cent, in SQL. `r` is the stored rate. */
const FEE = (venue: string, c: string, r: string) => `case when ${venue} = 'kalshi'
    then ceil(coalesce(case when ${r} >= 0 and ${r} <= 0.2 then ${r} end, 0.07) * 100 * ${c} * (1 - ${c}) * 100 - 1e-9) / 100.0 / 100
    else round((100 * (case when ${r} is null then 0.05 when ${r} > 0 and ${r} < 1 then ${r} else 0 end) * ${c} * (1 - ${c}) * 1e5)::numeric)::float8 / 1e5 / 100 end`;

/** The cards' price bands (bet-value.ts VALUE_BANDS) in SQL, written out apart from bandOf. */
const BAND = (p: string) => `case
    when ${p} >= 0.02 - 1e-9 and ${p} < 0.1 - 1e-9 then 0 when ${p} >= 0.1 - 1e-9 and ${p} < 0.25 - 1e-9 then 1
    when ${p} >= 0.25 - 1e-9 and ${p} < 0.5 - 1e-9 then 2 when ${p} >= 0.5 - 1e-9 and ${p} < 0.75 - 1e-9 then 3
    when ${p} >= 0.75 - 1e-9 and ${p} < 0.9 - 1e-9 then 4 when ${p} >= 0.9 - 1e-9 and ${p} <= 0.98 + 1e-9 then 5 end`;

/** The record's "All" cells in plain SQL: both sides of each settled bet, at the ask (Yes) or one less the bid (No). */
export const VALUE_SQL = `
  with r as (${RECORD_SQL}),
  k as (select venue, question, price::float8 as p, bid::float8 as bid, ask::float8 as ask, fee_rate::float8 as rate, yes from r
        where price is not null and bid is not null and ask is not null),
  s as (select venue, question, p as price, ask as cost, yes as won, rate from k
        union all select venue, question, 1 - p, 1 - bid, not yes, rate from k),
  f as (select venue, question, price, cost, won, ${FEE("venue", "cost", "rate")} as fee from s where cost > 0 and cost < 1),
  b as (select venue, question, cost, won, fee, ${BAND("price")} as band from f)
  select venue, band, count(*)::int as n, count(*) filter (where won)::int as won, count(distinct question)::int as q,
         avg(cost + fee)::float8 as paid, avg((case when won then 1 else 0 end) - cost - fee)::float8 as result
    from b where band is not null group by venue, band`;

/** How many of the most traded stored quotes have their break-even checked both ways. */
export const QUOTES_CHECKED = 2000;
export const QUOTES_SQL = `
  with q as (select venue, id, bid, ask, fee_rate as rate from bets where bid is not null and ask is not null order by volume_day desc limit ${QUOTES_CHECKED}),
  s as (select venue, id, 'yes' as side, ask as cost, rate from q union all select venue, id, 'no', 1 - bid, rate from q)
  select venue, id, side, cost, rate, cost + ${FEE("venue", "cost", "rate")} as be from s where cost > 0 and cost < 1`;

const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

export async function readValueCheck(sql: Sql): Promise<{ at: string; check: ValueCheck; note: string }> {
  const raw = (await sql.query(RECORD_SQL)) as unknown as Array<Record<string, unknown>>;
  const cells = ((await sql.query(VALUE_SQL)) as Array<Record<string, unknown>>).map((c): SqlValueCell => ({ venue: String(c.venue), band: Number(c.band), n: Number(c.n), won: Number(c.won), q: Number(c.q), paid: Number(c.paid), result: Number(c.result) }));
  const quotes = ((await sql.query(QUOTES_SQL)) as Array<Record<string, unknown>>).flatMap((r): QuoteCheck[] => {
    const cost = num(r.cost);
    const be = num(r.be);
    if (cost == null || be == null) return [];
    return [{ venue: String(r.venue), id: String(r.id), side: r.side === "no" ? "no" : "yes", cost, page: cost + feePerShare(String(r.venue), cost, num(r.rate)), recomputed: be }];
  });
  const [kv] = (await sql.query(`select value from kv where key = 'bet-value-record'`).catch(() => [])) as Array<{ value: unknown }>;
  let kept: { at?: string; settled?: number; cells?: [] } | null = null;
  try {
    kept = kv ? ((typeof kv.value === "string" ? JSON.parse(kv.value) : kv.value) as typeof kept) : null;
  } catch {
    kept = null;
  }
  return {
    at: new Date().toISOString(),
    check: compareValue(marksOf(raw), cells, quotes, kept),
    note: "The bet cards' record at each price (sides, won, paid with the fee, result after the fee) by the site's recordCells against plain SQL with the exchanges' published fees, per exchange and band; and the break-even (cost plus fee) of the most traded stored quotes both ways. Mismatches are formula faults; drift is the kept record's age.",
  };
}
