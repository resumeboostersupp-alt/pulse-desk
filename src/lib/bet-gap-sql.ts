// The gap scanner's pair query: the same bet listed on Kalshi and Polymarket, matched by match_key. Shared by
// bets.server.ts (betGaps) and bets-strategy.server.ts (strictPairs) so both keep the same index-friendly shape.
//
// Database health round 2026-12-07: this query averaged 16.9 s (7 calls) and the bets table had been read end to end
// about 229,000 times, ~83,000 rows each. The only index on match_key is partial (bets_match_key ... where match_key
// <> ''), and Postgres uses a partial index for a join only when the query itself says match_key <> '' for THAT table:
// it does not carry the condition across k.match_key = p.match_key. So the Kalshi side (k) and the duplicate check (k2)
// re-read every Kalshi row for each pair. Saying it for k and k2 (it is already true, since p.match_key <> '') lets
// both use the index; the rows returned are the same.
const KEY_PAIRS = `with poly as (
      select * from bets
      where venue = 'polymarket' and match_key <> '' and bid is not null and ask is not null and ask >= bid and ask - bid <= 0.1
        and closes_at > now() + interval '1 day' and seen_at > now() - interval '12 hours'
    ), p as (
      -- A key held by two Polymarket bets cannot say which is meant, so it is not used.
      select * from poly where match_key in (select match_key from poly group by match_key having count(*) = 1)
    )`;
const KALSHI_SIDE = `join bets k on k.match_key = p.match_key and k.venue = 'kalshi' and k.match_key <> ''
    where k.bid is not null and k.ask is not null and k.ask >= k.bid and k.ask - k.bid <= 0.1
      and k.closes_at > now() + interval '1 day'`;
const ONE_KALSHI = `not exists (select 1 from bets k2 where k2.venue = 'kalshi' and k2.match_key <> '' and k2.match_key = k.match_key and k2.id <> k.id)`;

/** betGaps: both sides' quotes, for pairs read within two hours of each other. */
export const GAP_PAIRS_SQL = `${KEY_PAIRS}
    select k.id as k_id, p.id as p_id, k.event as k_event, k.outcome, k.bid as k_bid, k.ask as k_ask, k.volume_day as k_vol, k.url as k_url,
      k.fee_rate as k_rate, p.fee_rate as p_rate,
      to_char(k.closes_at at time zone 'UTC', 'YYYY-MM-DD') as k_closes,
      p.event as p_event, p.bid as p_bid, p.ask as p_ask, p.volume_day as p_vol, p.url as p_url,
      to_char(p.closes_at at time zone 'UTC', 'YYYY-MM-DD') as p_closes,
      extract(epoch from (greatest(k.closes_at, p.closes_at) - now())) / 31557600 as years
    from p
    ${KALSHI_SIDE} and abs(extract(epoch from (k.seen_at - p.seen_at))) < 7200
      and ${ONE_KALSHI}`;

/** strictPairs: the ids of the same pairs, most traded on Polymarket first. */
export function strictPairsSql(limit: number): string {
  return `${KEY_PAIRS}
    select k.id as k, p.id as p, p.match_key as key from p
    ${KALSHI_SIDE}
      and ${ONE_KALSHI}
    order by p.volume_day desc, p.id limit ${Math.max(1, Math.trunc(limit))}`;
}

/**
 * Two stored quotes may be set side by side only when both were read in the last 12 hours and within 2 hours of each
 * other (the gap scanner's rule, bet-gap-sql.ts). A row stays in the list two days after it was last read, so without
 * this the widest "gaps" are the stalest pairs (graderfix 2026-12-09).
 */
export const PAIR_FRESH_SQL = `k.seen_at > now() - interval '12 hours' and p.seen_at > now() - interval '12 hours' and abs(extract(epoch from (k.seen_at - p.seen_at))) < 7200`;
/** The same rule's figures, for prices that are not in the table (kpm156). */
export const PAIR_HOURS = 12;
export const PAIR_APART_SEC = 7200;
