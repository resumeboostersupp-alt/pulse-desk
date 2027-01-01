// kpm193 (register 2027-01-01-kpm193-own-chance-share-real): keeps, for every question with a chance of ours, picked or not, the first
// price stored after that chance. A last step of each bets run, before old prices are dropped. OFF until switched on
// (/api/jobs?mode=share-real-on). Store only: nobody is asked, and nothing a visitor sees reads these rows.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { SOURCES } from "../card13/ids.ts";
import { VERSION as NBA } from "../card7/nba.ts";
import { hasColumn } from "../game-start.server.ts";
import { VERSION as COINS } from "../kpm158/chance.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { src7Params } from "../src7/params.ts";
import { KEEP, PARTS, SHARE_ID, SWITCH } from "./ids.ts";
import { BAR } from "./share.ts";

const table = (sql: Sql) => hasColumn(sql, "share_rows", "late_at").catch(() => false);
export async function setShare(sql: Sql, on: boolean) {
  if (on && !(await table(sql))) return { ok: false, on: false, note: "migration 0422 has not run" };
  return { ok: true, ...(await setSwitch(sql, SWITCH, on)) };
}

const n = (f: string, d = "detail") => `case when jsonb_typeof(${d}->'${f}') = 'number' then (${d}->>'${f}')::real end`;
/** 'KXHIGHNY-27JAN05-B40.5': its question is all but the last part, its day the middle one. */
const event = "regexp_replace(subject, '-[^-]*$', '')", tickerDay = "case when split_part(subject, '-', 2) ~ '^\\d\\d(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\\d\\d$' then to_date(split_part(subject, '-', 2), 'YYMONDD') else (due_at at time zone 'UTC')::date end";
const time = (f: string, d = "detail") => `case when ${d}->>'${f}' ~ '^\\d{4}-\\d\\d-\\d\\dT' then (${d}->>'${f}')::timestamptz end`, NY = "at time zone 'America/New_York'";
/** Every written chance of ours from $1 to $2, one shape for all. No ending is named here. `before`: a later price must be from before it. */
const CHANCES = `(
  select case when detail->>'group' = 'Props' then 'props' else 'weather-board' end as kind, 'kalshi' as venue, subject as id,
      case when detail->>'group' = 'Props' then coalesce(detail->>'title', ${event}) || '|' || coalesce((${time("kickoffAt")} ${NY})::date, (due_at at time zone 'UTC')::date)::text else ${event} end as unit,
      case when detail->>'group' = 'Props' then coalesce((${time("kickoffAt")} ${NY})::date, (due_at at time zone 'UTC')::date) else ${tickerDay} end as day,
      made_at as at, ${n("ours")} as p, null::real as plain, ${n("bid")} as bid, ${n("ask")} as ask, ${time("priceAt")} as price_at, coalesce(${time("kickoffAt")}, due_at) as before, null::jsonb as asks
    from estimates where (kind = '${src7Params.more.kind}' or (kind = 'crowd' and detail->>'group' in ('Props', 'Weather'))) and made_at >= $1::timestamptz and made_at < $2::timestamptz
  union all
  select 'weather-morning', 'kalshi', subject, ${event}, ${tickerDay}, made_at, ${n("oursMorning")}, null, ${n("bid")}, ${n("ask")}, ${time("priceAt")}, due_at, null
    from estimates where kind = 'wx-morning' and made_at >= $1::timestamptz and made_at < $2::timestamptz
  union all
  select case when c.version = '${SOURCES.twc.version}' then 'weather-evening-twc' else 'weather-evening' end, 'kalshi', g->>'id', c.station || '|' || c.day::text, c.day, c.at, ${n("p", "g")}, ${n("q", "g")}, ${n("bid", "g")}, ${n("ask", "g")}, ${time("at", "g")}, c.at + interval '1 day', null
    from weather_chances c cross join lateral jsonb_array_elements(c.ranges) g where c.version in ('${SOURCES.nws.version}', '${SOURCES.twc.version}') and c.at >= $1::timestamptz and c.at < $2::timestamptz
  union all
  select 'coins', venue, id, coin || '|' || to_char(settles_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI'), (settles_at at time zone 'UTC')::date, at, p::real, null, bid::real, ask::real, quote_at, settles_at, null
    from coin_chances where version = '${COINS}' and at >= $1::timestamptz and at < $2::timestamptz
  union all
  select 'hockey', venue, id, game, split_part(game, '|', 2)::date, at, p, p_plain, bid, ask, price_at, starts_at, jsonb_build_object('kind', kind, 'side', side, 'line', line, 'game', game)
    from score_chances where league = 'NHL' and phase = 'before' and at >= $1::timestamptz and at < $2::timestamptz
  union all
  select 'nba', venue, id, game, game_day, at, p, p_plain, bid, ask, price_at, starts_at, jsonb_build_object('kind', kind, 'side', side, 'line', line, 'game', game)
    from own_game_chances where version = '${NBA}' and at >= $1::timestamptz and at < $2::timestamptz
)`;
/** midOf of share.ts in the database's words: a price we may use. */
const fine = (b: string, a: string) => `coalesce(${b} > 0 and ${a} < 1 and ${a} >= ${b} and ${a} - ${b} <= ${BAR.maxGap} + 1e-6 and (${b} + ${a}) / 2 between ${BAR.minMid} - 1e-6 and ${BAR.maxMid} + 1e-6, false)`;
/** The tables it reads besides the ledger's: without one of them nothing can be read at all. */
const NEEDS = [["weather_chances", "ranges"], ["coin_chances", "quote_at"], ["score_chances", "p_plain"], ["own_game_chances", "p_plain"]] as const;

/** After a bets run. A question's first chance with two usable prices stands; until there is one, its first chance with any later price.
 * Returns a few words for the run's note, empty while off. */
export async function keepShare(sql: Sql, now: number = Date.now()): Promise<string> {
  if (!(await readSwitch(sql, SWITCH)).on || !(await table(sql))) return "";
  for (const [t, c] of NEEDS) if (!(await hasColumn(sql, t, c))) return `, our chances and the price after them: ${t} is not there yet`;
  const at = (min: number) => new Date(Math.max(Date.parse(KEEP.fromDay), now - min * 60_000)).toISOString();
  const wrote = (await sql.query(
    `insert into share_rows (kind, venue, id, unit, day, at, p, plain, bid, ask, price_at, late_bid, late_ask, late_at, asks)
     select distinct on (c.kind, c.venue, c.id) c.kind, c.venue, c.id, c.unit, c.day, c.at, c.p, c.plain, c.bid, c.ask, c.price_at, s.bid, s.ask, s.at, c.asks from ${CHANCES} c
     cross join lateral (select at, bid, ask from bet_snaps s where s.venue = c.venue and s.id = c.id and s.at >= c.at + interval '${BAR.lateFromMin} minutes' and s.at <= c.at + interval '${BAR.lateToMin} minutes' and s.at < c.before and s.bid is not null and s.ask is not null order by ${fine("s.bid", "s.ask")} desc, s.at limit 1) s
     where c.p is not null and c.day >= '${KEEP.fromDay}'::date and (select count(*) from share_rows) < ${KEEP.mostRows}
     order by c.kind, c.venue, c.id, (${fine("c.bid", "c.ask")} and ${fine("s.bid", "s.ask")}) desc, c.at
     on conflict (kind, venue, id) do update set unit = excluded.unit, day = excluded.day, at = excluded.at, p = excluded.p, plain = excluded.plain, bid = excluded.bid, ask = excluded.ask, price_at = excluded.price_at, late_bid = excluded.late_bid, late_ask = excluded.late_ask, late_at = excluded.late_at, asks = excluded.asks
     where not (${fine("share_rows.bid", "share_rows.ask")} and ${fine("share_rows.late_bid", "share_rows.late_ask")}) and ${fine("excluded.bid", "excluded.ask")} and ${fine("excluded.late_bid", "excluded.late_ask")} returning id`, [at(KEEP.backHours * 60), at(KEEP.settledMin)])) as unknown[];
  // A game's record deletes its rows before this one may be read, so the final score is kept here too. Nobody is shown it.
  for (const [kind, from] of [["hockey", "score_chances"], ["nba", "own_game_chances"]] as const)
    await sql.query(`update share_rows r set final_home = f.h, final_away = f.a from (select game, max(final_home) as h, max(final_away) as a from ${from} where final_home is not null and final_away is not null and game in (select unit from share_rows where kind = $1 and final_home is null) group by game having count(distinct (final_home, final_away)) = 1) f where r.kind = $1 and r.unit = f.game and r.final_home is null`, [kind]);
  return wrote.length ? `, ${wrote.length} prices after a chance of ours` : "";
}

/** Counts only: rows, units and days by part, how far apart we and the price are, and how many chances of the last day got a later price. */
export async function shareStatus(sql: Sql, now: number = Date.now()) {
  const sw = await readSwitch(sql, SWITCH);
  if (!(await table(sql))) return { ok: true, register: SHARE_ID, switch: sw, note: "migration 0422 has not run" };
  const rows = (await sql.query(`select kind, count(*)::int as rows, count(distinct unit)::int as units, count(distinct day)::int as days, max(at) as last,
      round((100 * avg(abs(p - (bid + ask) / 2)))::numeric, 1)::float8 as cents_apart, round((10000 * avg((p - (bid + ask) / 2) * (p - (late_bid + late_ask) / 2)))::numeric, 1)::float8 as square_apart,
      round((100 * avg(abs((late_bid + late_ask - bid - ask) / 2)))::numeric, 1)::float8 as price_moved, round((extract(epoch from percentile_cont(0.5) within group (order by late_at - at)) / 60)::numeric)::int as late_minutes,
      count(*) filter (where bid is null or ask is null)::int as no_early_price, count(*) filter (where final_home is not null)::int as final_known from share_rows group by kind order by kind`)) as unknown[];
  const seen: unknown[] = [];
  for (const [t, c] of NEEDS) if (!(await hasColumn(sql, t, c))) return { ok: true, register: SHARE_ID, switch: sw, rows, note: `${t} is not there yet` };
  seen.push(...((await sql.query(`select c.kind, count(distinct (c.venue, c.id))::int as chances, count(distinct (c.venue, c.id)) filter (where r.id is not null)::int as with_a_later_price from ${CHANCES} c left join share_rows r on r.kind = c.kind and r.venue = c.venue and r.id = c.id where c.p is not null group by c.kind order by c.kind`,
    [new Date(now - 30 * 3_600_000).toISOString(), new Date(now - 6 * 3_600_000).toISOString()])) as unknown[]));
  return { ok: true, register: SHARE_ID, switch: sw, rows, lastDay: seen, readOn: Object.fromEntries(PARTS.map((p) => [p.part, p.on])), note: "Counts only. square_apart is what the plan needs to say when an answer can come. How a question ended is read by the judge alone, on its day." };
}
