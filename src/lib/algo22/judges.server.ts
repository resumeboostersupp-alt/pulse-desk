// algo22: three judges on the one looks route (algo11/looks.server.ts), each off until switched on (algo21/switch.server.ts):
// cheap "yes" bets, the live scorecard's thin quotes, the Catalysts calendar. Until a look is open only counts are read:
// whether a bet or an event has its answer, never what it was. The answers are selected in the functions named
// `settled…`, called only by an open look. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { rd } from "../algo11/cells.ts";
import { obj, num, once } from "../algo11/eight.server.ts";
import { NO_LAST_DAY, type OnceEntry } from "../algo11/once.server.ts";
import { judgesOn } from "../algo21/switch.server.ts";
import { calendarCell, calendarRule as C, calibration, companion, inOrder, ranking, type CalendarEvent, type Written } from "./calendar.ts";
import { cheapCell, cheapFigures, cheapRule as Y, type CheapBet } from "./cheap-yes.ts";
import { ids } from "./ids.ts";
import { tierAlso, tierCell, tierPower, tierReads, tierRule as T, type TierUnit } from "./scorecard.ts";

const on = (sql: Sql, id: string) => async () => (await judgesOn(sql)).has(id);
const ms = (v: unknown) => new Date(v as string).getTime();
/** The order results came in, ties by a hash that says nothing about the bet. */
const ORDER = "stored, md5(venue || '|' || id)";

// ---------------------------------------------------------------- cheap "yes" bets
/** The scored bets of an exchange: the last mark 24 hours or more before its own close, when that mark is at 2 to 20 in 100. */
const SCORED = `last_mark as (
    select distinct on (m.id) m.venue, m.id, m.day, m.price, m.ask, m.closes_at from bet_marks m
    where m.venue = $1 and m.day >= '${Y.since}'::date
      and case when m.marked_at is not null then m.marked_at <= m.closes_at - interval '${Y.hoursBefore} hours' else ((m.day + 1)::timestamp at time zone 'UTC') <= m.closes_at - interval '${Y.hoursBefore} hours' end
    order by m.id, m.day desc
  ), scored as (select * from last_mark where round(price::numeric, 6) between ${Y.from} and ${Y.to})`;
async function cheapCounts(sql: Sql, venue: string): Promise<Counts> {
  const [r] = await sql.query<{ units: number; graded: number; voids: number; days: number }>(`with ${SCORED}
    select count(*)::int as units, (count(*) filter (where r.yes is not null))::int as graded, (count(*) filter (where r.id is not null and r.yes is null))::int as voids, (count(distinct s.day) filter (where r.yes is not null))::int as days
    from scored s left join bet_results r on r.venue = s.venue and r.id = s.id`, [venue]);
  return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: Number(r?.days ?? 0), note: `${Number(r?.voids ?? 0)} void` };
}
type CheapRow = { day: string; price: number; ask: number; yes: boolean; closes: unknown; stored: unknown };
async function settledCheap(sql: Sql, venue: string, by: "stored" | "closes_at"): Promise<Array<CheapBet & { early: boolean; stored: number }>> {
  const rows = await sql.query<CheapRow>(`with ${SCORED}, x as (select s.*, r.yes, r.checked_at as stored from scored s join bet_results r on r.venue = s.venue and r.id = s.id where r.yes is not null)
    select day::text as day, price, ask, yes, closes_at as closes, stored from x order by ${by === "stored" ? ORDER : ORDER.replace("stored", "closes_at")} limit ${Y.needs}`, [venue]);
  return rows.map((r) => ({ day: r.day, price: Number(r.price), ask: Number(r.ask), yes: r.yes === true, stored: ms(r.stored), early: ms(r.stored) < ms(r.closes) }));
}
function cheapYes(sql: Sql, venue: "kalshi" | "polymarket"): OnceEntry {
  const read = once(() => settledCheap(sql, venue, "stored"));
  return {
    id: ids.cheapYes, part: venue, date: NO_LAST_DAY, bar: "own", count: { needs: Y.needs, unit: "settled bets" },
    counts: () => cheapCounts(sql, venue), early: (c) => c.graded >= Y.needs, on: on(sql, ids.cheapYes),
    cell: async () => {
      const cell = cheapCell(await read());
      if (!cell.enough) throw new Error(`${cell.rows} bets where ${Y.needs} were counted: not read`);
      return cell;
    },
    also: async () => {
      const bets = await read(), show = (xs: readonly CheapBet[]) => { const f = cheapFigures(xs); return { bets: f.n, mean: rd(f.mean), t: rd(f.t, 3), priced: rd(f.priced, 4), asked: rd(f.asked, 4), cameTrue: rd(f.cameTrue, 4) }; };
      const days = bets.map((b) => b.day).sort(), stored = bets.map((b) => b.stored);
      return {
        note: "no fee is taken off, and bets on one question are not grouped, so the true uncertainty is wider than shown. Only the first line decides",
        read: show(bets), marksFrom: days[0], marksTo: days.at(-1), settledFrom: new Date(Math.min(...stored)).toISOString(), settledTo: new Date(Math.max(...stored)).toISOString(),
        storedBeforeTheirClose: bets.filter((b) => b.early).length, firstByScheduledClose: show(await settledCheap(sql, venue, "closes_at")),
      };
    },
  };
}

// ---------------------------------------------------------------- the live scorecard: thin quotes
/** One unit an event: its earliest mark 24 hours or more before that bet's scheduled close (the close on the bet's first mark). */
const UNITS = `first_mark as (select distinct on (venue, id) venue, id, closes_at as closes from bet_marks order by venue, id, day),
  units as (
    select distinct on (m.venue, coalesce(e.event_id, case when m.venue = 'kalshi' and position('-' in m.id) > 0 then regexp_replace(m.id, '-[^-]*$', '') end, m.id))
      m.venue, m.id, m.category, m.price, round((m.ask - m.bid)::numeric, 6)::float8 as spread, round((m.ask - m.bid)::numeric, 6) > ${T.spread} as thin, f.closes
    from bet_marks m join first_mark f on f.venue = m.venue and f.id = m.id left join bet_mark_events e on e.venue = m.venue and e.id = m.id
    where m.day >= '${T.since}'::date and m.marked_at is not null and m.marked_at <= f.closes - interval '24 hours'
    order by m.venue, coalesce(e.event_id, case when m.venue = 'kalshi' and position('-' in m.id) > 0 then regexp_replace(m.id, '-[^-]*$', '') end, m.id), m.marked_at, md5(m.venue || '|' || m.id)
  )`;
async function tierCounts(sql: Sql): Promise<Counts & { thin: number }> {
  const [r] = await sql.query<Record<"units" | "graded" | "thin" | "voids" | "days", number>>(`with ${UNITS}
    select count(*)::int as units, (count(*) filter (where r.yes is not null))::int as graded, (count(*) filter (where r.yes is not null and u.thin))::int as thin,
      (count(*) filter (where r.id is not null and r.yes is null))::int as voids, (count(distinct (u.closes at time zone 'UTC')::date) filter (where r.yes is not null))::int as days
    from units u left join bet_results r on r.venue = u.venue and r.id = u.id`);
  const thin = Number(r?.thin ?? 0);
  return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: Number(r?.days ?? 0), thin, note: `${thin} of the ${T.thin} thin ones it also needs; ${Number(r?.voids ?? 0)} void` };
}
async function settledTiers(sql: Sql): Promise<TierUnit[]> {
  const rows = await sql.query<{ venue: string; category: string; price: number; spread: number; thin: boolean; closes: unknown; stored: unknown; yes: boolean }>(`with ${UNITS},
    x as (select u.*, r.yes, r.checked_at as stored from units u join bet_results r on r.venue = u.venue and r.id = u.id where r.yes is not null),
    n as (select x.*, row_number() over w as n, sum(thin::int) over w as thins from x window w as (order by ${ORDER} rows unbounded preceding))
    select venue, category, price, spread, thin, closes, stored, yes from n where n.n <= coalesce((select min(k.n) from n k where k.n >= ${T.events} and k.thins >= ${T.thin}), 1000000000) order by n.n`);
  return rows.map((r) => ({ venue: r.venue, category: r.category, price: Number(r.price), spread: Number(r.spread), thin: r.thin === true, closes: ms(r.closes), stored: ms(r.stored), yes: r.yes === true }));
}
function tiers(sql: Sql, now: number): OnceEntry {
  const counts = once(() => tierCounts(sql)), units = once(() => settledTiers(sql)), reads = once(async () => tierReads(await units()));
  return {
    id: ids.scorecard, date: T.endsOn, bar: "own", count: { needs: T.events, unit: `events, ${T.thin} of them thin,` },
    counts, early: async (c) => c.graded >= T.events && (await counts()).thin >= T.thin, on: on(sql, ids.scorecard),
    cell: async () => {
      const u = await units();
      if (new Date(now).toISOString().slice(0, 10) < T.endsOn && (u.length < T.events || u.filter((x) => x.thin).length < T.thin)) throw new Error(`${u.length} events where ${T.events} were counted: not read`);
      return tierCell(u, await reads());
    },
    also: async () => ({ power: tierPower(await units()), ...tierAlso(await units(), await reads()) }),
  };
}

// ---------------------------------------------------------------- the Catalysts calendar
const KIND = "c5-cal";
const listDays = async (sql: Sql) => (await sql<{ d: string }>`select distinct split_part(slot, ':', 1) as d from estimates where kind = ${KIND} order by 1`).map((r) => r.d);
/** The graded events, without how they ended. A row closed as superseded has a grading time and no answer. */
const gradedEvents = async (sql: Sql): Promise<Written[]> => (await sql<{ subject: string; slot: string; at: unknown }>`select subject, slot, graded_at as at from estimates where kind = ${KIND} and hit is not null`).map((r) => ({ subject: r.subject, slot: r.slot, gradedAt: ms(r.at) }));
async function settledCalendar(sql: Sql): Promise<CalendarEvent[]> {
  const rows = await sql<{ subject: string; slot: string; at: unknown; detail: unknown; move: string | null }>`select subject, slot, graded_at as at, detail, outcome->>'move' as move from estimates where kind = ${KIND} and hit is not null`;
  const all = rows.map((r): CalendarEvent => {
    const d = obj(r.detail), i = Array.isArray(d.interval) ? d.interval.map(num) : [], [, eventDate, kind] = r.slot.split(":"), move = r.move == null ? NaN : Number(r.move);
    if (!Number.isFinite(move)) throw new Error(`${r.subject} ${r.slot}: graded without a move`);
    return { subject: r.subject, slot: r.slot, gradedAt: ms(r.at), kind, eventDate, move, price: num(d.price), share: num(d.share), interval: i.length === 2 && i[0] != null && i[1] != null ? [i[0], i[1]] : null, topFifth: typeof d.topFifth === "boolean" ? d.topFifth : null };
  });
  return inOrder(all, await listDays(sql)).events.slice(0, C.needs);
}
/** Each stock's volatility third on an event's day: the 20 daily moves ending at the close before it, among stocks at $0.50 or more with 60 closes. */
async function volTerciles(sql: Sql, days: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const day of days) {
    const rows = await sql<{ symbol: string; vol: number }>`
      with c as (select symbol, day, close * adj_factor as p from closes_daily where day < ${day}::date and day >= ${day}::date - 100 and close * adj_factor > 0),
        r as (select symbol, p, ln(p / lag(p) over (partition by symbol order by day)) as r, row_number() over (partition by symbol order by day desc) as k, count(*) over (partition by symbol) as n from c)
      select symbol, stddev_samp(r)::float8 as vol from r where k <= 20 and n >= 60 group by symbol having count(r) = 20 and max(p) filter (where k = 1) >= 0.5 order by vol`;
    rows.forEach((r, i) => out.set(`${r.symbol}|${day}`, i < Math.floor(rows.length / 3) ? 1 : i < Math.floor((2 * rows.length) / 3) ? 2 : 3));
  }
  return out;
}
function calendar(sql: Sql, now: number): OnceEntry {
  const events = once(() => settledCalendar(sql));
  const counted = once(async () => inOrder(await gradedEvents(sql), await listDays(sql)));
  return {
    id: ids.calendar, date: C.endsOn, bar: "own", count: { needs: C.needs, unit: "graded events" },
    counts: async () => { const c = await counted(); return { units: c.events.length + c.left.length, graded: c.events.length, dueDays: new Set(c.events.map((e) => e.slot.split(":")[1])).size, note: `${c.left.length} more had left the calendar before their day` }; },
    early: (c) => c.graded >= C.needs, on: on(sql, ids.calendar),
    cell: async () => {
      const cell = calendarCell(await events());
      if (!cell.enough && new Date(now).toISOString().slice(0, 10) < C.endsOn) throw new Error(`${cell.rows} events where ${C.needs} were counted: not read`);
      return cell;
    },
    also: async () => {
      const e = await events(), r = ranking(e), c = await counted();
      const [w] = await sql<{ rows: number; events: number; first: string | null; ungraded: number }>`select count(*)::int as rows, count(distinct subject || '|' || split_part(slot, ':', 2) || '|' || split_part(slot, ':', 3))::int as events, min(split_part(slot, ':', 1)) as first, (count(*) filter (where outcome->>'ungraded' like 'date moved%'))::int as ungraded from estimates where kind = ${KIND}`;
      // The companion changes no verdict, so a failure of it is said and never holds the answer back.
      const beside = await volTerciles(sql, [...new Set(e.filter((x) => x.kind === "earnings" && x.topFifth != null).map((x) => x.eventDate))].sort()).then((v) => companion(e, (x) => v.get(`${x.subject}|${x.eventDate}`) ?? v.get(`${x.subject.replace(/\./g, "-")}|${x.eventDate}`) ?? 0), (x) => ({ note: `could not be worked out: ${x instanceof Error ? x.message.slice(0, 120) : "unknown"}` }));
      return {
        history: calibration(e).map((k) => ({ ...k, observed: rd(k.observed), shown: rd(k.shown), lo: rd(k.lo), hi: rd(k.hi) })), topFifth: { ...r, shareTop: rd(r.shareTop), shareRest: rd(r.shareRest), z: rd(r.z, 3) },
        written: { rows: Number(w.rows), events: Number(w.events), firstDay: w.first, dateMoved: Number(w.ungraded) + c.left.length }, equallyVolatile: beside,
      };
    },
  };
}

export const algo22Judges = (sql: Sql, now: number): OnceEntry[] => [cheapYes(sql, "kalshi"), cheapYes(sql, "polymarket"), tiers(sql, now), calendar(sql, now)];
