// audit34: every written BUY as one row (kpm151's kinds), and the first price stored 1 to 60 minutes after it (bet_got).
// The price path is dropped after 30 hours, so the price one could get is kept when the hour is over. No ending is read here.
// Store only; no outside request.
import type { Sql } from "../db.ts";
import { BEST_KIND } from "../best-bets-record.ts";
import { src7Params } from "../src7/params.ts";
import { PICK_KIND } from "../top-picks.ts";

export const GOT = { fromMin: 1, toMin: 60, /** a missed run is made up for this long */ backHours: 6, mostRows: 300_000, /** history BUYs are never shown and come by the thousand: one event in eight, by its name alone */ historyShare: "('0', '1')" } as const;

/**
 * One row a BUY, first written between $1 and $2: kind, exchange, contract and side are one BUY, whenever it was written again.
 * Our own chance: the first row that carries the fee rule's side. Best bets and picks: the first day a row stood in the list.
 */
export const BUYS_SQL = `(
  select kind, null::text as part, venue, id, side, price, cost, other_venue, other_id, other_side, other_cost, case when kind in ('history', 'fair') then cost + edge end as chance,
    at, closes_at, case when other_id is null then quote_at else least(quote_at, other_quote_at) end as quote_at, event_id, subject, null::text as event, null::text as starts
    from bet_verdicts where kind in ('cross', 'history', 'fair', 'ladder') and at >= $1::timestamptz and at < $2::timestamptz
  union all
  select 'own', part, 'kalshi', subject, side, case when side = 'yes' then ask else 1 - bid end, cost, null, null, null, null, case when side = 'yes' then ours else 1 - ours end,
    made_at, due_at, price_at::timestamptz, null, case when part = 'props' then 'Sports' else 'Weather' end, null, starts
    from (select distinct on (subject) subject, case when detail->>'group' = 'Props' then 'props' else 'weather' end as part, detail->>'feesSide' as side, (detail->>'feesCost')::float8 as cost, (detail->>'bid')::float8 as bid, (detail->>'ask')::float8 as ask,
        (detail->>'ours')::float8 as ours, made_at, due_at, detail->>'priceAt' as price_at, detail->>'kickoffAt' as starts from estimates
      where (kind = '${src7Params.more.kind}' or (kind = 'crowd' and detail->>'group' in ('Props', 'Weather'))) and made_at >= $1::timestamptz and made_at < $2::timestamptz and made_at < due_at
        and detail->>'feesSide' in ('yes', 'no') and jsonb_typeof(detail->'feesCost') = 'number' order by subject, made_at) o
  union all
  select 'best-' || reason, null, a->>'venue', a->>'id', a->>'side', (a->>'price')::float8, (a->>'cost')::float8, b->>'venue', b->>'id', b->>'side', (b->>'cost')::float8, case when b is null then implied end,
    made_at, coalesce(closes, due_at), case when b is null then (a->>'quoteAt')::timestamptz else least((a->>'quoteAt')::timestamptz, (b->>'quoteAt')::timestamptz) end, null, null, name, null
    from (select distinct on (detail->>'reason', subject) detail->>'reason' as reason, detail->'legs'->0 as a, detail->'legs'->1 as b, (detail->>'implied')::float8 as implied, detail->>'name' as name, (detail->>'closesAt')::timestamptz as closes, made_at, due_at
      from estimates where kind = '${BEST_KIND}' and detail->>'gradable' = 'true' and made_at >= $1::timestamptz and made_at < $2::timestamptz order by detail->>'reason', subject, made_at) p
  union all
  select 'picks', null, venue, id, side, price, cost, null, null, null, null, chance, made_at, due_at, quote_at, event_id, case when family = 'sports' then 'Sports' when family = 'weather' then 'Weather' when family = 'crypto' then 'Crypto' end, title, starts
    from (select distinct on (subject) detail->>'venue' as venue, detail->>'id' as id, detail->>'side' as side, (detail->>'price')::float8 as price, (detail->>'cost')::float8 as cost, (detail->>'chance')::float8 as chance, made_at, due_at,
        (detail->>'quoteAt')::timestamptz as quote_at, detail->>'eventId' as event_id, detail->>'family' as family, detail->>'title' as title, detail->>'startsAt' as starts
      from estimates where kind = '${PICK_KIND}' and subject like 'bets:%' and made_at >= $1::timestamptz and made_at < $2::timestamptz order by subject, made_at) q
)`;

/** After each bets run, before old prices are dropped. The hour after the BUY is over, so the first price in it is final. */
export async function keepGot(sql: Sql, now: number = Date.now()): Promise<number> {
  const at = (min: number) => new Date(now - min * 60_000).toISOString();
  const rows = (await sql.query(
    `insert into bet_got (venue, id, buy_at, got_at, bid, ask)
     select l.venue, l.id, l.at, s.at, s.bid, s.ask from (
       select venue, id, at from ${BUYS_SQL} b where kind <> 'history' or left(md5(coalesce(event_id, id)), 1) in ${GOT.historyShare}
       union select other_venue, other_id, at from ${BUYS_SQL} b where other_id is not null) l
     cross join lateral (select at, bid, ask from bet_snaps s where s.venue = l.venue and s.id = l.id and s.at >= l.at + interval '${GOT.fromMin} minutes' and s.at <= l.at + interval '${GOT.toMin} minutes' and s.bid is not null and s.ask is not null order by s.at limit 1) s
     where (select count(*) from bet_got) < ${GOT.mostRows}
     on conflict do nothing returning id`, [at(GOT.backHours * 60), at(GOT.toMin)])) as unknown[];
  return rows.length;
}
