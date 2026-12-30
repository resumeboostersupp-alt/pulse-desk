-- algo23: counts only, no outcome. Two statements, read-only, in the database window.
-- 1. Names in the seven tests' records that rest on a price known to need care (src/lib/algo23/price-faults.ts).
with names as materialized (
  select e.kind, e.subject, e.slot, least(e.due_at::date, current_date) as due, n.sym
  from estimates e cross join lateral (
    select coalesce(r->>'s', r->>0) as sym from jsonb_array_elements(e.detail->'rows') r
    union select r->>0 from jsonb_array_elements(e.detail->'top') r
    union select jsonb_array_elements_text((e.detail->'model50') || (e.detail->'swings50') || (e.detail->'random10'))) n
  where e.kind = any(array['explosive4-day','drivers-day','drivers-readings-day','under10-setup-day','explosive-top-day','explosive-spark-day']) and (true)
), fixed as materialized (select distinct c->>'symbol' as sym, c->>'day' as day from kv, jsonb_array_elements(value->'changes') c where key = 'pipeline7-scan-repair')
select n.kind as record, n.subject as grp, count(distinct n.slot)::int as sessions, count(*)::int as names,
  (count(*) filter (where exists (select 1 from marketstack_splits s where s.symbol = n.sym and s.day > n.slot::date and s.day <= n.due)))::int as split,
  (count(*) filter (where f.sym is not null))::int as rewritten
from names n left join fixed f on f.sym = n.sym and f.day = n.slot
group by 1, 2 order by 1, 2;

-- 2. Under $10 names of the newest record whose stored closes lack a session of June 2026. Their 200-day average skips it.
with names as (select r->>0 as sym from (select detail from estimates where kind = 'under10-setup-day' order by slot desc limit 1) e, jsonb_array_elements(e.detail->'rows') r)
select d.day::text, count(*)::int as names, (count(*) filter (where not exists (select 1 from closes_daily c where c.symbol = n.sym and c.day = d.day)))::int as lacking
from names n cross join (values ('2026-06-03'::date), ('2026-06-04'), ('2026-06-09'), ('2026-06-10'), ('2026-06-15')) d(day) group by 1 order by 1;
