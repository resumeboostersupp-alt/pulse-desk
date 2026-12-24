// audit16: the store half of gap-recompute.ts. Reads the gap scanner's stored pairs (bet-gap-sql.ts GAP_PAIRS_SQL) with
// their figures after fees in plain SQL, and the one-winner fields (betGaps' own selection) with the published fee and
// the pre-audit16 fee in SQL. Store reads only; nothing written, no outside host. Reached through the secret-guarded
// GET /api/collect?only=audit1&family=gap, in the database window.
import type { Sql } from "../db.ts";
import { GAP_PAIRS_SQL } from "../bet-gap-sql.ts";
import { compareGaps, type FieldRow, type GapCheck, type GapPairRow } from "./gap-recompute.ts";

/** One leg's published fee per share for an order of `n` contracts at price `c` and stored rate `r`, in SQL (bets-strategy.ts legFee, written apart). */
export const LEG_FEE_SQL = (venue: string, cost: string, r: string, n: number) => legFeeSql(venue, `(${cost})`, r, n);
const legFeeSql = (venue: string, c: string, r: string, n: number) => `(case when not (${c} > 0 and ${c} < 1) then 0 when ${venue} = 'kalshi'
    then ceil(coalesce(case when ${r} >= 0 and ${r} <= 0.2 then ${r} end, 0.07) * ${n} * ${c} * (1 - ${c}) * 100 - 1e-9) / 100.0 / ${n}
    else round((${n} * (case when ${r} is null then 0.05 when ${r} > 0 and ${r} < 1 then ${r} else 0 end) * ${c} * (1 - ${c}) * 1e5)::numeric)::float8 / 1e5 / ${n} end)`;

const K = (c: string, n: number) => LEG_FEE_SQL("'kalshi'", c, "x.k_rate", n);
const P = (c: string, n: number) => LEG_FEE_SQL("'polymarket'", c, "x.p_rate", n);

/** The list's net (the way with the bigger gap, one contract a leg) and the board's best pays (100 contracts), in SQL. */
export const GAP_CHECK_SQL = `select x.k_id, x.p_id, x.k_bid::float8 as k_bid, x.k_ask::float8 as k_ask, x.k_rate::float8 as k_rate, x.p_bid::float8 as p_bid, x.p_ask::float8 as p_ask, x.p_rate::float8 as p_rate,
    case when x.p_bid - x.k_ask >= x.k_bid - x.p_ask then (x.p_bid - x.k_ask) - ${K("x.k_ask", 1)} - ${P("1 - x.p_bid", 1)}
         else (x.k_bid - x.p_ask) - ${K("1 - x.k_bid", 1)} - ${P("x.p_ask", 1)} end as sql_net1,
    greatest(1 - (x.k_ask + ${K("x.k_ask", 100)} + (1 - x.p_bid) + ${P("1 - x.p_bid", 100)}),
             1 - ((1 - x.k_bid) + ${K("1 - x.k_bid", 100)} + x.p_ask + ${P("x.p_ask", 100)})) as sql_pays100
  from (${GAP_PAIRS_SQL}) x`;

/** betGaps' one-winner fields (the same selection), with each leg's published No fee (audit21: on 100 sets, the list's figure; sql_net1 on one) and the fee the list charged before audit16. */
export const FIELD_CHECK_SQL = `select venue, max(event) as event,
    array_agg(bid::float8 order by id) filter (where bid is not null) as bids, array_agg(fee_rate::float8 order by id) filter (where bid is not null) as rates,
    sum(coalesce(bid, 0)) - 1 - sum(case when bid is not null then ${LEG_FEE_SQL("venue", "1 - bid", "fee_rate", 100)} else 0 end) as sql_net,
    sum(coalesce(bid, 0)) - 1 - sum(case when bid is not null then ${LEG_FEE_SQL("venue", "1 - bid", "fee_rate", 1)} else 0 end) as sql_net1,
    sum(coalesce(bid, 0)) - 1 - sum(case when venue = 'kalshi' and bid is not null then coalesce(fee_rate, 0.07) * bid * (1 - bid) else 0 end) as old_net
  from bets
  where exclusive and seen_at > now() - interval '12 hours' and closes_at > now() + interval '1 day' and event !~* '\\mvs\\.?\\M'
  group by venue, event_id
  having count(*) >= 2 and max(seen_at) - min(seen_at) < interval '10 minutes' and sum(coalesce(bid, 0)) - 1 > 0.005`;

const n = (x: unknown) => Number(x);
const nn = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

export async function readGapCheck(sql: Sql): Promise<{ at: string; check: GapCheck; note: string }> {
  const pairs = ((await sql.query(GAP_CHECK_SQL)) as Array<Record<string, unknown>>).map((r): GapPairRow => ({ kId: String(r.k_id), pId: String(r.p_id), kBid: n(r.k_bid), kAsk: n(r.k_ask), kRate: nn(r.k_rate), pBid: n(r.p_bid), pAsk: n(r.p_ask), pRate: nn(r.p_rate), sqlNet1: n(r.sql_net1), sqlPays100: n(r.sql_pays100) }));
  const fields = ((await sql.query(FIELD_CHECK_SQL)) as Array<Record<string, unknown>>).map((r): FieldRow => ({ venue: String(r.venue), event: String(r.event ?? ""), bids: (Array.isArray(r.bids) ? r.bids : []).map(n), rates: (Array.isArray(r.rates) ? r.rates : []).map(nn), sqlNet: n(r.sql_net), sqlNet1: n(r.sql_net1), oldNet: n(r.old_net) }));
  return {
    at: new Date().toISOString(),
    check: compareGaps(pairs, fields),
    note: "The gap list's cross pairs (since audit20 the board's figure, one order a side of 100 contracts; oneFigure counts any pair where the two differ) and the board's pairs (pays after 100-contract fees) by the site's functions against plain SQL with the exchanges' published fees; the one-winner fields by fieldFee against SQL, with how many showed money left over under the fee charged before audit16 and how many do now. Mismatches are formula faults.",
  };
}
