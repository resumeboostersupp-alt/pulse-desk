// algo23: how many names in the records of round 23's tests rest on a price known to need care. Counts only, no outcome.
// $1: the kinds of record; $2: the sessions, or null for all of them. The judges print it beside a verdict, and
// research/algo23/counts.sql is the same statement to run by hand (judges.test.ts holds the two together).
//   split      a stored split lies between the session and the day its grade was due
//   rewritten  the site's own close of that stock and session was later rewritten or added (kv pipeline7-scan-repair)
export const PRICE_FAULTS = `with names as materialized (
  select e.kind, e.subject, e.slot, least(e.due_at::date, current_date) as due, n.sym
  from estimates e cross join lateral (
    select coalesce(r->>'s', r->>0) as sym from jsonb_array_elements(e.detail->'rows') r
    union select r->>0 from jsonb_array_elements(e.detail->'top') r
    union select jsonb_array_elements_text((e.detail->'model50') || (e.detail->'swings50') || (e.detail->'random10'))) n
  where e.kind = any($1::text[]) and ($2::text[] is null or e.slot = any($2::text[]))
), fixed as materialized (select distinct c->>'symbol' as sym, c->>'day' as day from kv, jsonb_array_elements(value->'changes') c where key = 'pipeline7-scan-repair')
select n.kind as record, n.subject as grp, count(distinct n.slot)::int as sessions, count(*)::int as names,
  (count(*) filter (where exists (select 1 from marketstack_splits s where s.symbol = n.sym and s.day > n.slot::date and s.day <= n.due)))::int as split,
  (count(*) filter (where f.sym is not null))::int as rewritten
from names n left join fixed f on f.sym = n.sym and f.day = n.slot
group by 1, 2 order by 1, 2`;
