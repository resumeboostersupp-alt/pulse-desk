// sig24: the two rules by which the health page names a session the stored price history lacks (data-status/registry.ts).
// On their own, so the registry takes in no price code.
/** Sessions missing from 1% or more of the histories checked. */
export const GAP_ALARM_SQL = `select count(*)::int as bad, string_agg(m.day::text || ' (' || m.n || ' listings)', ', ' order by m.n desc, m.day) as which
  from (select d::date as day, count(*)::int as n from history_gaps g, unnest(g.missing) as d group by d) m, (select count(*)::int as n from history_gaps) span where span.n >= 200 and m.n >= 0.01 * span.n`;
/** Recent sessions that 25 or more of the 500 most traded names lack between two daily rows they hold. */
export const EOD_ALARM_SQL = `select h.bad, h.which from (with r as (select e.symbol, e.day, lead(e.day) over (partition by e.symbol order by e.day) as nxt from marketstack_eod e join marketstack_queue q on q.symbol = e.symbol and q.scope = 'us' and q.rank between 1 and 500 where e.day > current_date - 30),
  s as (select day from r group by day having count(*) >= 200),
  h as (select s.day, count(*)::int as n from s join r on r.day < s.day and r.nxt > s.day group by s.day)
  select count(*)::int as bad, string_agg(h.day::text || ' (' || h.n || ' listings)', ', ' order by h.day) as which from h where h.n >= 25) h`;
/** Listings whose latest history answer carried another currency's or another exchange's rows (left out as it was stored). */
export const MIXED_ALARM_SQL = `select count(*)::int as bad, string_agg(symbol || ' (' || refused || ' rows)', ', ' order by refused desc, symbol) filter (where rn <= 20) as which
  from (select symbol, refused, row_number() over (order by refused desc, symbol) as rn from history_gaps where refused > 0 and checked_at > now() - interval '45 days') q`;
/** Listings with 5 or more stored closes over 2% off the site's own closes for those days, and no stand-in. */
export const WRONG_ALARM_SQL = `select count(*)::int as bad, string_agg(symbol || ' (' || wrong || ' days, ' || wrong_first || ' to ' || wrong_last || ')', ', ' order by wrong desc, symbol) filter (where rn <= 20) as which
  from (select symbol, wrong, wrong_first, wrong_last, row_number() over (order by wrong desc, symbol) as rn from history_gaps where wrong >= 5) q`;
