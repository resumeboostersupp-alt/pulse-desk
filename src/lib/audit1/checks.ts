// audit1 (owner 2026-12-21: "Can we keep going thru our data and make sure there are no errors to make sure we're
// achieving maximum accuracy"): one read-only battery of row checks over every stored dataset a page shows or a test
// grades on. Pure: each check is SQL text (no parameters; every literal in it is built here from code, never from a
// request) that selects the bad rows, and SQL that counts the rows checked. audit1.server.ts runs them, one family a
// call, through the secret-guarded GET /api/collect?only=audit1&family=<family>, inside the database window. Nothing is
// written. The data-status registry's validity rules check the newest session every hour; these check the whole
// history, so a bad row kept from before a guard existed is counted too.
import { NYSE_HOLIDAYS, SPECIAL_CLOSURES } from "../nyse-calendar.ts";
import { REREAD_PAYER_DAYS } from "../dividends.ts";
/** audit12: days past a payer's due re-read before its profile counts as stale (a pass reads 16 listings, most traded first). */
export const PROFILE_SLACK_DAYS = 3;

/** The brief's kinds of check (research/audit1/results.md groups by these). */
export type CheckKind = "impossible" | "step" | "units" | "duplicates" | "gaps" | "stale" | "cross-store" | "share-basis" | "day-boundary";

export type Check = {
  id: string;
  family: Family;
  dataset: string;
  kind: CheckKind;
  text: string;
  /** Selects the bad rows; the first columns are shown as examples. A `cause` column, when present, is counted by value. */
  bad: string;
  /** One row with `n`: the rows checked. */
  scope: string;
  /** Rows a check lists but are not errors on their own (a real crash on heavy volume): read, then judged in results.md. */
  review?: boolean;
};

export const FAMILIES = ["prices", "listings", "marketstack", "dividends", "fundamentals", "bets", "ledger", "formulas"] as const;
export type Family = (typeof FAMILIES)[number];

/** NYSE full-day closures 2015..2030, the unplanned ones too, as a SQL date array literal (built from the calendar, not from input). */
export function holidayArray(from = 2015, to = 2030): string {
  const days = [...NYSE_HOLIDAYS, ...SPECIAL_CLOSURES].filter((d) => Number(d.slice(0, 4)) >= from && Number(d.slice(0, 4)) <= to).sort();
  return `'{${days.join(",")}}'::date[]`;
}
const HOL = holidayArray();
/** A date column that is no NYSE session: a weekend or a full-day closure. */
const notSession = (col: string) => `(extract(isodow from ${col}) in (6, 7) or ${col} = any(${HOL}))`;
/** The registered price screen's step (learn/price-screen.ts SCREEN.step): three times or a third, day on day. */
export const STEP = 3;
const stepped = (r: string) => `(${r} >= ${STEP} or ${r} <= ${1 / STEP})`;

const c = (x: Omit<Check, "family"> & { family: Family }): Check => x;

export const CHECKS: readonly Check[] = [
  // ------------------------------------------------------------------------------------------------ prices
  c({ family: "prices", dataset: "closes_daily", kind: "day-boundary", id: "closes-not-session", text: "daily closes dated on a weekend or an NYSE holiday (a UTC day read as the New York session)",
    bad: `select symbol, day::text as day, close, source, source as cause from closes_daily where ${notSession("day")}`, scope: "select count(*)::int as n from closes_daily" }),
  c({ family: "prices", dataset: "closes_daily", kind: "impossible", id: "closes-future", text: "daily closes dated after tomorrow",
    bad: "select symbol, day::text as day, close, source from closes_daily where day > current_date + 1", scope: "select count(*)::int as n from closes_daily" }),
  c({ family: "prices", dataset: "closes_daily", kind: "impossible", id: "closes-placeholder", text: "daily closes at or under $0.001 (a placeholder, not a price)",
    bad: "select symbol, day::text as day, close, source, source as cause from closes_daily where close <= 0.001", scope: "select count(*)::int as n from closes_daily" }),
  c({ family: "prices", dataset: "closes_daily", kind: "step", id: "closes-step-no-cause", text: "day-on-day steps of 3x or more (raw closes, split factor applied) with no split or basis change stored within 3 days and no second store showing the same move",
    bad: `with s as (select symbol, day, close * adj_factor as c, lag(close * adj_factor) over w as p, lag(day) over w as pday, volume from closes_daily window w as (partition by symbol order by day))
      select s.symbol, s.pday::text as prev_day, s.day::text as day, s.p as prev, s.c as close, s.volume,
        case when exists (select 1 from marketstack_splits m join marketstack_queue q on q.ms_symbol = m.symbol where q.symbol = s.symbol and m.factor <> 1 and m.day between s.pday - 3 and s.day + 3) then 'Marketstack lists a split'
          when (select percentile_cont(0.5) within group (order by x.v) from (select n.close * n.adj_factor as v from closes_daily n where n.symbol = s.symbol and n.day > s.day order by n.day limit 5) x) / s.c between 0.5 and 2 then 'the new level held for the next sessions'
          else 'came back within the next sessions' end as cause
      from s where s.p > 0 and ${stepped("s.c / s.p")} and not exists (select 1 from price_adjustments a where a.symbol = s.symbol and a.effective between s.pday - 3 and s.day + 3)
        -- datacheck2 item 5: a step a second store shows too (Marketstack's as-traded closes of the same two sessions
        -- move by the same size, within 2% in logs) is a real move, not a fault (ABVX +586% on 2025-07-23, trial data).
        and not exists (select 1 from marketstack_queue q join marketstack_eod e1 on e1.symbol = q.ms_symbol and e1.day = s.pday join marketstack_eod e2 on e2.symbol = q.ms_symbol and e2.day = s.day
          where q.symbol in (s.symbol, replace(s.symbol, '-', '.')) and e1.close > 0 and e2.close > 0 and abs(ln(e2.close / e1.close) - ln(s.c / s.p)) <= 0.02)`,
    scope: "select count(*)::int as n from closes_daily", review: true }),
  c({ family: "prices", dataset: "closes_daily", kind: "gaps", id: "closes-gaps", text: "sessions missing inside a stock's stored run of the last 60 sessions (a session every other stock has)",
    bad: `with sess as (select day from closes_daily where day > current_date - 90 group by day having count(*) > 500),
      runs as (select symbol, min(day) as a, max(day) as b, count(*) as n from closes_daily where day in (select day from sess) group by symbol)
      select r.symbol, r.a::text as first_day, r.b::text as last_day, r.n as held, (select count(*) from sess where sess.day between r.a and r.b) as sessions
      from runs r where (select count(*) from sess where sess.day between r.a and r.b) > r.n`,
    scope: "select count(distinct symbol)::int as n from closes_daily where day > current_date - 90" }),
  c({ family: "prices", dataset: "closes_daily", kind: "stale", id: "closes-stale", text: "kept stocks whose newest close is more than 5 sessions behind the table's newest (still listed in today's quotes)",
    bad: `with top as (select max(day) as d from closes_daily), last as (select symbol, max(day) as d from closes_daily group by symbol), q as (select value->'rows' as r from kv where key = 'day-quotes')
      select l.symbol, l.d::text as newest from last l, top, q where l.d < top.d - 7 and q.r ? l.symbol`,
    scope: "select count(distinct symbol)::int as n from closes_daily" }),
  c({ family: "prices", dataset: "closes_daily", kind: "cross-store", id: "closes-vs-screen", text: "closes_daily against screen_days on the same stock and session, both on today's share basis (screen_days_adj, what every reader uses), more than 0.5% apart (every session, not only the newest)",
    // pipeline8: the scan keeps a close as read, so SITM's six rows before its 3:1 split read three times closes_daily's
    // while the view every reader uses agreed. A row whose stored close agrees but whose adjusted one does not is wrong for them.
    bad: `select s.symbol, s.day::text as day, s.close as scan, s.close_adj as scan_today, c.close * c.adj_factor as kept, c.close as raw, c.adj_factor, case when abs(s.close / (c.close * c.adj_factor) - 1) <= 0.005 then 'already on the new basis, adjusted twice' when abs(s.close / c.close - 1) <= 0.005 then 'raw agrees, factor differs' else 'apart' end as cause
      from screen_days_adj s join closes_daily c on c.symbol = s.symbol and c.day = s.day where abs(s.close_adj / (c.close * c.adj_factor) - 1) > 0.005`,
    scope: "select count(*)::int as n from screen_days s join closes_daily c on c.symbol = s.symbol and c.day = s.day" }),
  c({ family: "prices", dataset: "screen_days", kind: "day-boundary", id: "screen-not-session", text: "nightly scan rows dated on a weekend or an NYSE holiday",
    bad: `select symbol, day::text as day, close from screen_days where ${notSession("day")}`, scope: "select count(*)::int as n from screen_days" }),
  c({ family: "prices", dataset: "screen_days", kind: "impossible", id: "screen-impossible", text: "scan rows with a close at or below zero, a return at or below -100%, or a NaN",
    bad: "select symbol, day::text as day, close, ret1, ret5, ret20, z from screen_days where not (close > 0) or ret1 <= -1 or ret5 <= -1 or ret20 <= -1 or ret1 = 'NaN'::float8 or z = 'NaN'::float8", scope: "select count(*)::int as n from screen_days" }),
  c({ family: "prices", dataset: "screen_days", kind: "cross-store", id: "screen-ret1", text: "the stored day return against the two stored closes it is made of (the previous session's row, both on today's share basis), more than 0.5 points apart",
    bad: `with s as (select symbol, day, close_adj as close, ret1, lag(close_adj) over w as p, lag(day) over w as pday from screen_days_adj window w as (partition by symbol order by day))
      select symbol, pday::text as prev_day, day::text as day, p as prev, close, ret1, close / p - 1 as from_closes from s where p > 0 and day - pday <= 4 and abs((close / p - 1) - ret1) > 0.005`,
    scope: "select count(*)::int as n from screen_days" }),
  c({ family: "prices", dataset: "screen_days", kind: "step", id: "screen-step-no-cause", text: "scan day moves of over 100% or under -66% with no split or basis change stored within 3 days (every session)",
    bad: "select s.symbol, s.day::text as day, s.close, s.ret1 from screen_days s where (s.ret1 > 1 or s.ret1 < -0.6667) and not exists (select 1 from price_adjustments a where a.symbol = s.symbol and a.effective between s.day - 3 and s.day + 3)",
    scope: "select count(*)::int as n from screen_days", review: true }),
  c({ family: "prices", dataset: "price_points", kind: "impossible", id: "points-impossible", text: "live prices at or below zero, NaN, or stamped more than 10 minutes in the future",
    bad: "select symbol, kind, at::text as at, price, kind as cause from price_points where not (price > 0) or price = 'NaN'::float8 or at > now() + interval '10 minutes'", scope: "select count(*)::int as n from price_points" }),
  c({ family: "prices", dataset: "price_points", kind: "step", id: "points-step", text: "two live prices of one market within 6 hours of each other, 2x or more apart",
    bad: `with s as (select symbol, kind, at, price, lag(price) over w as p, lag(at) over w as pat from price_points window w as (partition by symbol order by at))
      select symbol, kind, pat::text as prev_at, at::text as at, p as prev, price, kind as cause from s where p > 0 and at - pat < interval '6 hours' and (price / p >= 2 or price / p <= 0.5)`,
    scope: "select count(*)::int as n from price_points" }),
  c({ family: "prices", dataset: "price_adjustments", kind: "duplicates", id: "adjust-duplicate", text: "one split stored twice (two rows of one stock within 5 days with the same factor)",
    bad: "select a.symbol, a.effective::text as day, b.effective::text as other_day, a.factor, a.kind, b.kind as other_kind from price_adjustments a join price_adjustments b on a.symbol = b.symbol and (b.effective, b.kind) > (a.effective, a.kind) and b.effective - a.effective <= 5 and abs(a.factor / b.factor - 1) < 0.01",
    scope: "select count(*)::int as n from price_adjustments" }),
  // ------------------------------------------------------------------------------------------------ listings
  c({ family: "listings", dataset: "universe_names", kind: "day-boundary", id: "universe-not-session", text: "US listings' newest closes dated on a weekend or an NYSE holiday",
    bad: `select symbol, venue, price_day::text as day, price, price_source as cause from universe_names where venue in ('listed', 'otc') and price_day is not null and ${notSession("price_day")}`,
    scope: "select count(*)::int as n from universe_names where venue in ('listed', 'otc') and price_day is not null" }),
  c({ family: "listings", dataset: "universe_names", kind: "impossible", id: "universe-impossible", text: "stored closes at or under $0.001, or dated after tomorrow",
    bad: "select symbol, venue, price_day::text as day, price, price_source as cause from universe_names where price is not null and (price <= 0.001 or price_day > current_date + 1)", scope: "select count(*)::int as n from universe_names where price is not null" }),
  c({ family: "listings", dataset: "universe_names", kind: "step", id: "universe-step", text: "a listing's newest close 3x or more from its previous close, with no split stored within 3 days",
    bad: `select u.symbol, u.venue, u.price_day::text as day, u.prev_close as prev, u.price, u.price_source as cause from universe_names u where u.price > 0 and u.prev_close > 0 and ${stepped("u.price / u.prev_close")}
      and not exists (select 1 from price_adjustments a where a.symbol = u.symbol and a.effective between u.price_day - 3 and u.price_day + 3)`,
    scope: "select count(*)::int as n from universe_names where price > 0 and prev_close > 0", review: true }),
  c({ family: "listings", dataset: "universe_names", kind: "cross-store", id: "universe-vs-closes", text: "a listing's newest close against closes_daily on the same session, more than 0.5% apart",
    bad: "select u.symbol, u.price_day::text as day, u.price, c.close, u.price_source as cause from universe_names u join closes_daily c on c.symbol = u.symbol and c.day = u.price_day where abs(u.price / c.close - 1) > 0.005",
    scope: "select count(*)::int as n from universe_names u join closes_daily c on c.symbol = u.symbol and c.day = u.price_day" }),
  c({ family: "listings", dataset: "screener_rows", kind: "cross-store", id: "screener-vs-universe", text: "the Screener's close against the listing's stored close on the same session, more than 0.5% apart",
    bad: "select s.symbol, s.day::text as day, s.close, u.price, s.source as cause from screener_rows s join universe_names u on u.symbol = s.symbol and u.price_day = s.day where s.close > 0 and abs(s.close / u.price - 1) > 0.005",
    scope: "select count(*)::int as n from screener_rows s join universe_names u on u.symbol = s.symbol and u.price_day = s.day where s.close > 0" }),
  c({ family: "listings", dataset: "screener_rows", kind: "impossible", id: "screener-impossible", text: "Screener rows with a return at or below -100%, a size at or below zero, or a day on a weekend or after tomorrow",
    bad: `select symbol, day::text as day, close, ret1, ret5, ret20, cap from screener_rows where ret1 <= -1 or ret5 <= -1 or ret20 <= -1 or cap <= 0 or day > current_date + 1 or (day is not null and extract(isodow from day) in (6, 7))`,
    scope: "select count(*)::int as n from screener_rows" }),
  // ------------------------------------------------------------------------------------------------ marketstack
  c({ family: "marketstack", dataset: "marketstack_eod", kind: "day-boundary", id: "ms-eod-not-session", text: "Marketstack bars dated on a weekend or an NYSE holiday",
    bad: `select symbol, day::text as day, close from marketstack_eod where ${notSession("day")}`, scope: "select count(*)::int as n from marketstack_eod" }),
  c({ family: "marketstack", dataset: "marketstack_eod", kind: "impossible", id: "ms-eod-impossible", text: "Marketstack bars with a close outside the day's low and high, low over high, a placeholder close or a negative volume",
    bad: "select symbol, day::text as day, open, high, low, close, volume, case when close <= 0.001 then 'placeholder' when low > high then 'low over high' when volume < 0 then 'negative volume' else 'close outside range' end as cause from marketstack_eod where close <= 0.001 or low > high or volume < 0 or (low > 0 and high > 0 and (close < low * 0.999 or close > high * 1.001))",
    scope: "select count(*)::int as n from marketstack_eod" }),
  c({ family: "marketstack", dataset: "marketstack_eod", kind: "cross-store", id: "ms-eod-vs-closes", text: "Marketstack's close against closes_daily on the same stock and session, more than 2% apart (every session)",
    bad: "select q.symbol, e.day::text as day, e.close as marketstack, c.close as kept, c.adj_factor, case when abs(e.close * e.split_factor / c.close - 1) <= 0.02 or abs(e.close / (c.close * c.adj_factor) - 1) <= 0.02 then 'split basis' else 'apart' end as cause from marketstack_eod e join marketstack_queue q on q.ms_symbol = e.symbol join closes_daily c on c.symbol = q.symbol and c.day = e.day where abs(e.close / c.close - 1) > 0.02",
    scope: "select count(*)::int as n from marketstack_eod e join marketstack_queue q on q.ms_symbol = e.symbol join closes_daily c on c.symbol = q.symbol and c.day = e.day" }),
  c({ family: "marketstack", dataset: "marketstack_splits", kind: "share-basis", id: "ms-splits-vs-adjustments", text: "Marketstack splits of the last two years with no split stored by the site within 5 days (a price series not put on one basis)",
    bad: "select s.symbol, s.day::text as day, s.factor, s.ratio from marketstack_splits s join marketstack_queue q on q.ms_symbol = s.symbol and q.symbol in (select distinct symbol from closes_daily) where s.day > current_date - 730 and s.day <= current_date and s.factor <> 1 and not exists (select 1 from price_adjustments a where a.symbol = q.symbol and abs(a.effective - s.day) <= 5)",
    scope: "select count(*)::int as n from marketstack_splits s join marketstack_queue q on q.ms_symbol = s.symbol and q.symbol in (select distinct symbol from closes_daily) where s.day > current_date - 730 and s.day <= current_date and s.factor <> 1", review: true }),
  // ------------------------------------------------------------------------------------------------ dividends
  c({ family: "dividends", dataset: "dividend_profiles", kind: "units", id: "div-currency", text: "dividend listings Yahoo quotes in a currency other than US dollars (their amounts and yields are in that currency)",
    bad: "select symbol, currency, payer, currency as cause from dividend_profiles where ok and currency is not null and currency <> 'USD'", scope: "select count(*)::int as n from dividend_profiles where ok" }),
  c({ family: "dividends", dataset: "dividend_profiles", kind: "units", id: "div-event-yield", text: "single dividend payments over 25% of the month's close they were paid in (a unit, currency or share-basis error unless a real special)",
    // datacheck2 item 3: each one judged by Marketstack's stored list (a second source), within 10 days of its ex-day.
    // e2e9: Yahoo's payments are on TODAY's share basis and Marketstack's as paid (pipeline6, reconcile/wider.ts
    // onTodaysBasis), so Marketstack's amount is also compared after the splits Yahoo lists after the ex-day (the same
    // read's splits). On 2026-12-26, 13 of the 14 sampled "another amount" payments were one payment either side of a
    // reverse split (ORKA 19.356 against 1.61 before its 1-for-12, CBIO 143 against 1.43 before its 1-for-100).
    bad: `with x as (select p.symbol, e->>'day' as day, (e->>'amount')::float8 as amount, m.close, (e->>'amount')::float8 / m.close as share, p.currency,
        coalesce((select exp(sum(ln((s->>'ratio')::float8))) from jsonb_array_elements(case when jsonb_typeof(p.splits) = 'array' then p.splits else '[]'::jsonb end) s
          where (s->>'day') > (e->>'day') and (s->>'ratio') ~ '^[0-9]*[.]?[0-9]+([eE][-+]?[0-9]+)?$' and (s->>'ratio')::float8 > 0), 1) as basis
      from dividend_profiles p cross join lateral jsonb_array_elements(p.events) e
      join lateral (select (b->>'close')::float8 as close from jsonb_array_elements(p.months) b where b->>'m' = left(e->>'day', 7) limit 1) m on true where p.ok and m.close > 0 and (e->>'amount')::float8 / m.close > 0.25)
      select x.symbol, x.day, x.amount, x.close, x.share, x.currency, ms.amount as ms_amount, ms.ex_day as ms_day, x.basis as later_splits,
        case when coalesce(x.currency, 'USD') <> 'USD' then 'not US dollars'
          when ms.amount is not null and abs(ms.amount / x.amount - 1) <= 0.02 then 'Marketstack lists the same payment (a real special)'
          when ms.amount is not null and x.basis <> 1 and abs(ms.amount / x.basis / x.amount - 1) <= 0.02 then 'Marketstack lists the same payment before a later split (a real special)'
          when ms.amount is not null then 'Marketstack lists another amount'
          when exists (select 1 from marketstack_queue q join marketstack_dividends d on d.symbol = q.ms_symbol where q.symbol in (x.symbol, replace(x.symbol, '-', '.'))) then 'Marketstack lists no payment within 10 days'
          else 'no second source' end as cause
      from x left join lateral (select d.amount, d.ex_day::text as ex_day from marketstack_queue q join marketstack_dividends_once d on d.symbol = q.ms_symbol and d.repeat_of is null
          where q.symbol in (x.symbol, replace(x.symbol, '-', '.')) and abs(d.ex_day - x.day::date) <= 10 order by least(abs(d.amount / x.amount - 1), abs(d.amount / x.basis / x.amount - 1)) limit 1) ms on true`,
    scope: "select coalesce(sum(jsonb_array_length(events)), 0)::int as n from dividend_profiles where ok", review: true }),
  c({ family: "dividends", dataset: "dividend_profiles", kind: "duplicates", id: "div-event-duplicate", text: "two dividend events of one listing on the same day",
    bad: "select p.symbol, e->>'day' as day, count(*)::int as times from dividend_profiles p cross join lateral jsonb_array_elements(p.events) e where p.ok group by p.symbol, e->>'day' having count(*) > 1",
    scope: "select coalesce(sum(jsonb_array_length(events)), 0)::int as n from dividend_profiles where ok" }),
  c({ family: "dividends", dataset: "dividend_profiles", kind: "impossible", id: "div-event-impossible", text: "dividend events at or below zero, dated after 400 days from now, or not a date",
    bad: "select p.symbol, e->>'day' as day, e->>'amount' as amount from dividend_profiles p cross join lateral jsonb_array_elements(p.events) e where p.ok and (coalesce((e->>'amount')::float8, 0) <= 0 or (e->>'day') !~ '^\\d{4}-\\d{2}-\\d{2}$' or (e->>'day') > to_char(current_date + 400, 'YYYY-MM-DD'))",
    scope: "select coalesce(sum(jsonb_array_length(events)), 0)::int as n from dividend_profiles where ok" }),
  // audit12: the reader re-reads a payer REREAD_PAYER_DAYS (14) after its last read (dividends.ts readOrder), so a 10-day
  // bar counted every payer between day 10 and day 14 as stale by design: 59 at 02:30Z and 67 at 03:35Z on 2026-12-23
  // (TMUS and UNH read 12-13), rising each half hour and red on /api/health as "new". The bar is the reader's own
  // re-read time plus PROFILE_SLACK_DAYS, so a payer counts only when its due re-read has not happened.
  c({ family: "dividends", dataset: "dividend_profiles", kind: "stale", id: "div-profile-stale", text: `payers whose profile is past its ${REREAD_PAYER_DAYS}-day re-read by more than ${PROFILE_SLACK_DAYS} days`,
    bad: `select symbol, read_at::text as read_at from dividend_profiles where ok and payer and read_at < now() - interval '${REREAD_PAYER_DAYS + PROFILE_SLACK_DAYS} days'`, scope: "select count(*)::int as n from dividend_profiles where ok and payer" }),
  c({ family: "dividends", dataset: "marketstack_dividends", kind: "impossible", id: "ms-div-dates", text: "Marketstack dividends paid before their ex-day by more than 7 days, or declared after it",
    bad: "select symbol, ex_day::text as ex_day, amount, pay_day::text as pay_day, declared_day::text as declared_day, case when declared_day > ex_day then 'declared after ex-day' else 'paid before ex-day' end as cause from marketstack_dividends where pay_day < ex_day - 7 or declared_day > ex_day",
    scope: "select count(*)::int as n from marketstack_dividends" }),
  c({ family: "dividends", dataset: "marketstack_dividends", kind: "duplicates", id: "ms-div-near-duplicate", text: "one Marketstack payment a reader takes twice (two kept ex-days within 4 days with the same amount; a stored repeat is marked, never deleted)",
    // datacheck2 item 2: counted as a reader takes them (marketstack_dividends_once, migration 0350, keeps one copy and
    // marks the other with repeat_of); the stored rows stay. On main this counted the stored pairs: 496 on 2026-12-22.
    bad: "select a.symbol, a.ex_day::text as ex_day, b.ex_day::text as other_day, a.amount from marketstack_dividends_once a join marketstack_dividends_once b on a.symbol = b.symbol and b.ex_day > a.ex_day and b.ex_day - a.ex_day <= 4 and abs(a.amount / b.amount - 1) < 0.001 where a.repeat_of is null and b.repeat_of is null",
    scope: "select count(*)::int as n from marketstack_dividends" }),
  c({ family: "dividends", dataset: "dividend_marks", kind: "impossible", id: "marks-impossible", text: "dividend marks of every month with a close at or below zero or a yield below 0% or over 50% (read by two registered tests: reported, never rewritten)",
    bad: "select month, symbol, close, yield_t, yield_f, kind as cause from dividend_marks where close <= 0 or yield_t < 0 or yield_t > 0.5 or yield_f < 0 or yield_f > 0.5", scope: "select count(*)::int as n from dividend_marks" }),
  // ------------------------------------------------------------------------------------------------ fundamentals
  // audit12: the insider rows the data check's "negative" and "after-filing" rules count, each with its filing, so the
  // row the owner's photo names (CCL, 2026-12-22: "1 insider trades with a negative price or a share count at or below
  // zero") can be read and judged: a parser fault or a real filing. The Signal card leaves these rows out (feature-gate.ts).
  c({ family: "fundamentals", dataset: "insider_trades", kind: "impossible", id: "insider-bad-rows", text: "insider trades the card leaves out: a negative price, a share count at or below zero, or a trade dated after its filing or in the future",
    bad: "select symbol, accession, seq, filed::text as filed, trade_day::text as trade_day, code, shares, price, owned_after, first_seen::text as first_seen, case when price < 0 then 'negative price' when shares < 0 then 'negative shares' when shares = 0 then 'zero shares' else 'dated after its filing' end as cause from insider_trades where price < 0 or shares <= 0 or trade_day > coalesce(filed, current_date) + 1 or trade_day > current_date + 1 order by first_seen desc",
    scope: "select count(*)::int as n from insider_trades" }),
  c({ family: "fundamentals", dataset: "value_rows", kind: "impossible", id: "value-impossible", text: "Undervalued rows with a close or size at or below zero, a yield or short share outside 0 to 100%, or a quality score outside 0 to 9",
    bad: "select symbol, close, market_value, div_yield, short_pct, fscore, case when close <= 0 or market_value <= 0 then 'close or size' when div_yield < 0 or div_yield > 1 then 'yield' when short_pct < 0 or short_pct > 1 then 'short share' else 'fscore' end as cause from value_rows where close <= 0 or market_value <= 0 or div_yield < 0 or div_yield > 1 or short_pct < 0 or short_pct > 1 or fscore < 0 or fscore > 9",
    scope: "select count(*)::int as n from value_rows" }),
  c({ family: "fundamentals", dataset: "value_rows", kind: "units", id: "value-yield-high", text: "Undervalued dividend yields over 25% (a special counted as regular, a split or a currency)",
    bad: "select symbol, close, div_yield from value_rows where div_yield > 0.25", scope: "select count(*)::int as n from value_rows where div_yield is not null", review: true }),
  c({ family: "fundamentals", dataset: "value_rows", kind: "cross-store", id: "value-vs-closes", text: "Undervalued's close against closes_daily on the build's session, more than 0.5% apart",
    bad: "select v.symbol, v.day::text as day, v.close, c.close as kept from value_rows v join closes_daily c on c.symbol = v.symbol and c.day = v.day where abs(v.close / c.close - 1) > 0.005",
    scope: "select count(*)::int as n from value_rows v join closes_daily c on c.symbol = v.symbol and c.day = v.day" }),
  c({ family: "fundamentals", dataset: "short_interest_reports", kind: "cross-store", id: "short-previous", text: "a short interest report's previous figure against the same stock's report before it, more than 1% apart (FINRA corrected the earlier report; the site's change uses the newest report's own previous figure)",
    bad: `with s as (select symbol, settle_date, short_shares, previous_shares, lag(short_shares) over w as before, lag(settle_date) over w as bday from short_interest_reports window w as (partition by symbol order by settle_date))
      select symbol, bday::text as prior_day, settle_date::text as day, before, previous_shares from s where before > 0 and previous_shares is not null and settle_date - bday <= 20 and abs(previous_shares / before - 1) > 0.01`,
    scope: "select count(*)::int as n from short_interest_reports where previous_shares is not null", review: true }),
  // pipeline8: FINRA prints 1.00 whenever a day's volume covers the shorts; without the floor this flagged 41,270 right rows of 112,055.
  c({ family: "fundamentals", dataset: "short_interest_reports", kind: "impossible", id: "short-days-to-cover", text: "days to cover against shares short over average daily volume (at least 1, FINRA's floor), more than 5% apart, or a settle date on a weekend",
    bad: `select symbol, settle_date::text as day, short_shares, avg_daily_volume, days_to_cover, case when extract(isodow from settle_date) in (6, 7) then 'weekend' else 'days to cover' end as cause from short_interest_reports
      where extract(isodow from settle_date) in (6, 7) or (avg_daily_volume > 0 and short_shares > 0 and days_to_cover > 0 and abs(days_to_cover / greatest(1, short_shares / avg_daily_volume) - 1) > 0.05 and abs(days_to_cover - greatest(1, short_shares / avg_daily_volume)) > 0.05)`,
    scope: "select count(*)::int as n from short_interest_reports" }),
  // ------------------------------------------------------------------------------------------------ bets
  c({ family: "bets", dataset: "bets", kind: "impossible", id: "bets-impossible", text: "open bets with a price, bid or ask outside 0 to 1, or a bid over the ask",
    bad: "select venue, id, price, bid, ask, venue as cause from bets where (closes_at is null or closes_at > now()) and (price < 0 or price > 1 or bid < 0 or bid > 1 or ask < 0 or ask > 1 or bid > ask)",
    scope: "select count(*)::int as n from bets where closes_at is null or closes_at > now()" }),
  c({ family: "bets", dataset: "bet_marks", kind: "impossible", id: "marks-range", text: "daily bet marks with a price outside 0 to 1, or a bid over the ask",
    bad: "select venue, id, day::text as day, price, bid, ask, venue as cause from bet_marks where price < 0 or price > 1 or bid > ask", scope: "select count(*)::int as n from bet_marks" }),
  c({ family: "bets", dataset: "bet_marks", kind: "day-boundary", id: "marks-after-close", text: "daily bet marks dated after the market closed (a mark of a settled market)",
    bad: "select venue, id, day::text as day, closes_at::text as closes_at, venue as cause from bet_marks where day > (closes_at at time zone 'America/New_York')::date + 1", scope: "select count(*)::int as n from bet_marks" }),
  c({ family: "bets", dataset: "bet_results", kind: "impossible", id: "results-before-close", text: "bet results checked before the market's own close",
    bad: "select r.venue, r.id, r.checked_at::text as checked_at, b.closes_at::text as closes_at, r.venue as cause from bet_results r join bets b on b.venue = r.venue and b.id = r.id where r.yes is not null and r.checked_at < b.closes_at - interval '1 day'",
    scope: "select count(*)::int as n from bet_results where yes is not null", review: true }),
  // ------------------------------------------------------------------------------------------------ ledger
  c({ family: "ledger", dataset: "estimates", kind: "impossible", id: "estimates-order", text: "forward readings graded before they were made, or due before they were made",
    bad: "select id, kind, subject, slot, made_at::text as made_at, due_at::text as due_at, graded_at::text as graded_at, kind as cause from estimates where graded_at < made_at or due_at < made_at - interval '1 minute'", scope: "select count(*)::int as n from estimates" }),
  c({ family: "ledger", dataset: "estimates", kind: "impossible", id: "estimates-graded-early", text: "forward readings graded more than an hour before they were due",
    bad: "select id, kind, subject, slot, due_at::text as due_at, graded_at::text as graded_at, kind as cause from estimates where graded_at is not null and hit is not null and graded_at < due_at - interval '1 hour'", scope: "select count(*)::int as n from estimates where graded_at is not null", review: true }),
  c({ family: "ledger", dataset: "estimates", kind: "impossible", id: "estimates-quoted", text: "forward readings with a quoted price at or below zero or NaN",
    bad: "select id, kind, subject, slot, quoted, kind as cause from estimates where quoted is not null and (not (quoted > 0) or quoted = 'NaN'::float8)", scope: "select count(*)::int as n from estimates where quoted is not null" }),
  // audit13: c5-cal closed 34 of 142 events of a week as "date moved or no close around it" (daily check 2026-12-23).
  // The grader reads closes_daily by the calendar's spelling (BRK.B), the store keeps Yahoo's (BRK-B): fixed for new
  // gradings in catalysts5/calendar.server.ts. This lists each such row of the last 30 days with its cause, so the rest
  // can be told apart: the stock has no stored closes at all (outside the stored list), or a close is missing that day.
  c({ family: "ledger", dataset: "estimates", kind: "gaps", id: "c5-cal-voids", text: "catalyst calendar events of the last 30 days closed as not gradable (no close the session before or after), by cause",
    bad: `select e.id, e.subject, e.slot, split_part(e.slot, ':', 3) as event_kind,
        case when e.subject like '%.%' and exists (select 1 from closes_daily d where d.symbol = replace(e.subject, '.', '-') and d.day between split_part(e.slot, ':', 2)::date - 10 and split_part(e.slot, ':', 2)::date + 10) then 'stored under a dash (class share)'
             when not exists (select 1 from closes_daily d where d.symbol = e.subject and d.day between split_part(e.slot, ':', 2)::date - 10 and split_part(e.slot, ':', 2)::date + 10) then 'no stored closes for the stock'
             else 'a close missing beside the date' end as cause
      from estimates e where e.kind = 'c5-cal' and e.graded_at > now() - interval '30 days' and e.outcome->>'ungraded' = 'date moved or no close around it'`,
    scope: "select count(*)::int as n from estimates where kind = 'c5-cal' and graded_at > now() - interval '30 days'" }),
  // ------------------------------------------------------------------------------------------------ formulas (SQL recomputes; the rest in formulas.ts)
  // Counted in sessions, as sessionMetrics counts them (2026-12-21): the first version went back 5 and 20 stored rows, so
  // a stock with one session missing (AEG) read a session too far back and the check called right figures wrong. A
  // session is a day that at least a fifth as many stocks hold as the fullest day does.
  c({ family: "formulas", dataset: "screen_days", kind: "cross-store", id: "f-scan-returns", text: "the scan's 5- and 20-session returns of the last 10 sessions against the long daily closes 5 and 20 sessions before (the last close stored up to 2 sessions earlier when that one is missing; split factor applied), more than 0.5 points apart",
    bad: `with n as (select day, count(*) as k from closes_daily where day > current_date - 70 group by day),
        sess as (select day, row_number() over (order by day) as i from n where k * 5 >= (select max(k) from n)),
        c as (select d.symbol, d.day, q.i, d.close * d.adj_factor as c from closes_daily d join sess q on q.day = d.day),
        r as (select s.symbol, s.day, s.ret5, s.ret20, c.c, coalesce(a5.c, a6.c, a7.c) as c5, coalesce(b0.c, b1.c, b2.c) as c20
          from screen_days s join c on c.symbol = s.symbol and c.day = s.day
          left join c a5 on a5.symbol = c.symbol and a5.i = c.i - 5 left join c a6 on a6.symbol = c.symbol and a6.i = c.i - 6 left join c a7 on a7.symbol = c.symbol and a7.i = c.i - 7
          left join c b0 on b0.symbol = c.symbol and b0.i = c.i - 20 left join c b1 on b1.symbol = c.symbol and b1.i = c.i - 21 left join c b2 on b2.symbol = c.symbol and b2.i = c.i - 22
          where s.day > current_date - 16)
      select symbol, day::text as day, ret5, c / c5 - 1 as from5, ret20, c / c20 - 1 as from20, case when abs(ret5 - (c / c5 - 1)) > 0.005 then 'ret5' else 'ret20' end as cause
      from r where c5 > 0 and c20 > 0 and (abs(ret5 - (c / c5 - 1)) > 0.005 or abs(ret20 - (c / c20 - 1)) > 0.005)`,
    scope: "select count(*)::int as n from screen_days where day > current_date - 16" }),
  // pipeline8: counted in sessions like the scan (screens.ts sessionMetrics); 63 stored rows reach past the 63rd session when one is missing.
  c({ family: "formulas", dataset: "screen_days", kind: "cross-store", id: "f-breakout-63", text: "the scan's new 63-session high and low flags of the last 10 sessions against the long daily closes stored inside the 63 sessions ending that day",
    bad: `with n as (select day, count(*) as k from closes_daily where day > current_date - 130 group by day),
        sess as (select day, row_number() over (order by day) as i from n where k * 5 >= (select max(k) from n)),
        c as (select d.symbol, d.day, q.i, d.close * d.adj_factor as c, max(d.close * d.adj_factor) over w as hi, min(d.close * d.adj_factor) over w as lo, min(q.i) over (partition by d.symbol) as i0
          from closes_daily d join sess q on q.day = d.day window w as (partition by d.symbol order by q.i range between 62 preceding and current row))
      select s.symbol, s.day::text as day, s.high63, c.c >= c.hi as high_from_closes, s.low63, c.c <= c.lo as low_from_closes, case when s.high63 <> (c.c >= c.hi) then 'high' else 'low' end as cause
      from screen_days s join c on c.symbol = s.symbol and c.day = s.day where s.day > current_date - 16 and c.i - c.i0 >= 62 and (s.high63 <> (c.c >= c.hi) or s.low63 <> (c.c <= c.lo))`,
    scope: "select count(*)::int as n from screen_days where day > current_date - 16" }),
];

/** One check as one statement: the rows checked, the bad rows' count, their counts by cause and up to `keep` examples. */
export function checkSql(k: Check, keep = 8): string {
  return `with b as materialized (${k.bad})
    select (${k.scope}) as checked, (select count(*) from b)::int as bad,
      (select coalesce(json_agg(e), '[]'::json) from (select * from b limit ${Math.max(1, Math.min(50, Math.floor(keep)))}) e) as examples,
      (select coalesce(json_object_agg(coalesce(g.cause, ''), g.n), '{}'::json) from (select (to_jsonb(b) ->> 'cause') as cause, count(*)::int as n from b group by 1) g) as causes`;
}

export type CheckResult = { id: string; dataset: string; kind: CheckKind; text: string; review: boolean; checked: number | null; bad: number | null; causes: Record<string, number>; examples: unknown[]; ms: number; error?: string };

/** The family's checks, in list order. */
export const checksOf = (family: string): Check[] => CHECKS.filter((k) => k.family === family);
