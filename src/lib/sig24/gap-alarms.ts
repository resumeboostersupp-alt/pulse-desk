// sig24: the two rules by which the health page names a session the stored price history lacks (data-status/registry.ts).
// On their own, so the registry takes in no price code.
/** Sessions missing from 1% or more of the histories checked. */
export const GAP_ALARM_SQL = `with span as (select count(*)::int as n from history_gaps), m as (select d::date as day, count(*)::int as n from history_gaps g, unnest(g.missing) as d group by d)
  select count(*)::int as bad, string_agg(m.day::text || ' (' || m.n || ' listings)', ', ' order by m.n desc, m.day) as which from m, span where span.n >= 200 and m.n >= 0.01 * span.n`;
/** Recent sessions that 25 or more of the 500 most traded names lack between two daily rows they hold. */
export const EOD_ALARM_SQL = `with r as (select e.symbol, e.day, lead(e.day) over (partition by e.symbol order by e.day) as nxt from marketstack_eod e join marketstack_queue q on q.symbol = e.symbol and q.scope = 'us' and q.rank between 1 and 500 where e.day > current_date - 30),
  s as (select day from r group by day having count(*) >= 200),
  h as (select s.day, count(*)::int as n from s join r on r.day < s.day and r.nxt > s.day group by s.day)
  select count(*)::int as bad, string_agg(h.day::text || ' (' || h.n || ' listings)', ', ' order by h.day) as which from h where h.n >= 25`;
