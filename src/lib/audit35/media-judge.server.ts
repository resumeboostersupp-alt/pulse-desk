// audit35: the judge of nine tests of news about bets, each read once on 2027-06-30 by /api/jobs?mode=looks (media.ts names
// them). It counts until the day. On the day it reads the marks written by 2027-06-15 with the prices stored after them,
// works every cell out twice (media.ts, media-b.ts) and keeps nothing where the two part. Store only.
import type { OnceCell } from "../algo11/cells.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import type { Sql } from "../db.ts";
import { entryOf, leanCells, MEDIA_RULE as R, mediaCells, moodCells, type At, type CellRead, type Later, type LeanRead, type MediaRow, type MoodRow } from "./media.ts";
import { leanAgain, mediaAgain, moodAgain, parted, type Sum } from "./media-b.ts";

/** Each entry's own version of the matcher, as its marks name it. */
export const MEDIA_VERSIONS: ReadonlyArray<readonly [id: string, versions: string]> = [
  ["2026-12-08-bet-media-forward", "match 1 quality 1 tone 1"], ["2026-12-09-bet-media-forward-v2", "match 2 quality 2 tone 1"], ["2026-12-13-bet-media-forward-v3", "match 3 quality 2 tone 1"],
  ["2026-12-14-bet-media-forward-v4", "match 4 quality 2 tone 1"], ["2026-12-14-bet-media-forward-v5", "match 5 quality 2 tone 1"], ["2026-12-14-bet-media-forward-v6", "match 6 quality 2 tone 1"],
];
export const LEAD_ID = "2026-12-14-sentiment4-bet-leadlag", GAP_ID = "2026-12-14-sentiment4-bet-gap", LEAN_ID = "2026-12-14-sentiment4-mood-calibration";
const FIRST = "2026-12-08", STEP = 20;
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const obj = <T,>(x: unknown): T | null => (x == null ? null : ((typeof x === "string" ? JSON.parse(x) : x) as T));
const rd = (x: number | null, k: number) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** k) / 10 ** k);
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

type Raw = Record<string, unknown>;
const later = (b: unknown, a: unknown): Later => ({ bid: num(b), ask: num(a) });
/** One version's marks. A later price is the same outcome's, from the event's own mark of that day, else from the bet's daily mark. */
export async function mediaRows(sql: Sql, versions: string): Promise<MediaRow[]> {
  const rows = await sql.query<Raw>(
    `with v as (
       select m.*, (row_number() over w)::int - 1 as before, lag(m.price, 7) over w as p7, lag(m.outcome_id, 7) over w as o7
       from bet_media_marks m where m.versions = $1 and m.day <= $2::date window w as (partition by m.venue, m.event_id order by m.day))
     select v.venue, v.event_id as event, v.day::text as day, v.subject, v.outcome_id as id, v.price, v.bid, v.ask, v.fee_rate as fee, v.n1, v.usual, v.tone, v.tiers, v.before,
       case when v.o7 = v.outcome_id then v.p7 end as price7, w7.tone as tone7, r.yes,
       coalesce(a1.price, b1.price) as p1, case when a1.price is null then b1.bid else a1.bid end as b1, case when a1.price is null then b1.ask else a1.ask end as a1,
       coalesce(a7.price, b7.price) as pw, case when a7.price is null then b7.bid else a7.bid end as bw, case when a7.price is null then b7.ask else a7.ask end as aw
     from v
     left join bet_media_marks w7 on w7.venue = v.venue and w7.event_id = v.event_id and w7.day = v.day - 7 and w7.versions = $1 and w7.outcome_id = v.outcome_id
     left join bet_media_marks a1 on a1.venue = v.venue and a1.event_id = v.event_id and a1.day = v.day + 1 and a1.outcome_id = v.outcome_id
     left join bet_marks b1 on b1.venue = v.venue and b1.id = v.outcome_id and b1.day = v.day + 1
     left join bet_media_marks a7 on a7.venue = v.venue and a7.event_id = v.event_id and a7.day = v.day + 7 and a7.outcome_id = v.outcome_id
     left join bet_marks b7 on b7.venue = v.venue and b7.id = v.outcome_id and b7.day = v.day + 7
     left join bet_results r on r.venue = v.venue and r.id = v.outcome_id and r.checked_at < $3::date + 1
     order by v.venue, v.event_id, v.day`, [versions, R.writtenBy, R.on]);
  return rows.map((r) => ({
    venue: String(r.venue), event: String(r.event), day: String(r.day), subject: String(r.subject ?? ""), id: String(r.id), price: num(r.price), bid: num(r.bid), ask: num(r.ask), fee: num(r.fee),
    n1: num(r.n1) ?? 0, usual: num(r.usual), tone: num(r.tone), tiers: obj<Record<string, number>>(r.tiers), yes: typeof r.yes === "boolean" ? r.yes : null,
    later: { 1: num(r.p1) == null ? null : { price: num(r.p1)!, ...later(r.b1, r.a1) }, 7: num(r.pw) == null ? null : { price: num(r.pw)!, ...later(r.bw, r.aw) } },
    asked: { tone7: num(r.tone7), price7: num(r.price7), before: num(r.before) ?? 0 },
  }));
}

const quoted = "(t.bid is not null or t.ask is not null)";
const firstAfter = (name: string, wait: string) => `
     left join lateral (select t.bid, t.ask, t.at from bet_ticks t where t.venue = m.venue and t.id = m.outcome_id and t.at >= m.at + interval '${wait}' and ${quoted} order by t.at limit 1) t${name} on true
     left join lateral (select d.bid, d.ask, d.marked_at as at from bet_marks d where d.venue = m.venue and d.id = m.outcome_id and d.day >= ((m.at + interval '${wait}') at time zone 'UTC')::date and d.marked_at >= m.at + interval '${wait}' order by d.day limit 1) d${name} on true`;
/** The mood marks of an outcome with a name, read twenty days at a time. `trades`: with the prices after them. */
export async function moodRows(sql: Sql, until: string, trades: boolean): Promise<MoodRow[]> {
  const out: MoodRow[] = [];
  for (let from = FIRST; from <= until; from = plus(from, STEP)) {
    const to = [plus(from, STEP - 1), until].sort()[0]!;
    const rows = await sql.query<Raw>(
      `select m.venue, m.event_id as event, m.outcome_id as id, m.day::text as day, extract(epoch from m.at) * 1000 as at, m.category, coalesce(m.mood->>'source', '') as source, (m.mood->>'n')::int as n, (m.mood->>'score')::float8 as score,
         m.mood->>'word' as word, (m.mood->'buzz'->>'ratio')::float8 as ratio, m.mood->'entry' as kept, r.yes,
         t0.bid as tb, t0.ask as ta, extract(epoch from t0.at) * 1000 as tt, d0.bid as db, d0.ask as da, extract(epoch from d0.marked_at) * 1000 as dt, d0.fee_rate as fee
         ${trades ? `, e1.b as b1, e1.a as a1, e7.b as b7, e7.a as a7, w.price as price7, case when (y.mood->>'n')::int >= ${R.lean} and y.mood->>'source' = m.mood->>'source' then (y.mood->>'score')::float8 end as score1` : ""}
       from bet_mood_marks m
       left join bet_results r on r.venue = m.venue and r.id = m.outcome_id and r.checked_at < $3::date + 1
       left join bet_marks d0 on d0.venue = m.venue and d0.id = m.outcome_id and d0.day = m.day and d0.marked_at <= m.at
       left join lateral (select t.bid, t.ask, t.at from bet_ticks t where t.venue = m.venue and t.id = m.outcome_id and t.at <= m.at and t.at >= m.at - interval '${R.entryHours} hours' and t.bid > 0 and t.ask < 1 and t.ask >= t.bid order by t.at desc limit 1) t0 on true
       ${trades ? `${firstAfter("1", "24 hours")}${firstAfter("7", "7 days")}
       left join lateral (select x.b, x.a from (values (t1.bid, t1.ask, t1.at), (d1.bid, d1.ask, d1.at)) as x(b, a, at) where x.at is not null order by x.at limit 1) e1 on true
       left join lateral (select x.b, x.a from (values (t7.bid, t7.ask, t7.at), (d7.bid, d7.ask, d7.at)) as x(b, a, at) where x.at is not null order by x.at limit 1) e7 on true
       left join bet_marks w on w.venue = m.venue and w.id = m.outcome_id and w.day = m.day - 7
       left join bet_mood_marks y on y.venue = m.venue and y.event_id = m.event_id and y.outcome_id = m.outcome_id and y.day = m.day - 1` : ""}
       where m.outcome_id <> '' and m.day between $1::date and $2::date${trades ? "" : " and m.mood->>'word' in ('leans yes', 'leans no')"}
       order by m.day, m.venue, m.event_id, m.outcome_id`, [from, to, R.on]);
    for (const r of rows) {
      const kept = obj<{ bid?: number; ask?: number; at?: string; fee?: number | null }>(r.kept);
      const quote = (b: unknown, a: unknown, at: number | null): At | null => { const [bid, ask] = [num(b), num(a)]; return bid == null || ask == null || at == null || !Number.isFinite(at) ? null : { at, bid, ask }; };
      const pair = (b: unknown, a: unknown): Later | null => (b == null && a == null ? null : later(b, a));
      out.push({
        venue: String(r.venue), event: String(r.event), id: String(r.id), day: String(r.day), at: num(r.at) ?? NaN, category: String(r.category ?? ""), source: String(r.source), n: num(r.n) ?? 0, score: num(r.score), word: String(r.word ?? ""), ratio: num(r.ratio),
        quotes: { tick: quote(r.tb, r.ta, num(r.tt)), kept: kept ? quote(kept.bid, kept.ask, Date.parse(kept.at ?? "")) : null, daily: quote(r.db, r.da, num(r.dt)) },
        later: { 1: pair(r.b1, r.a1), 7: pair(r.b7, r.a7) }, price7: num(r.price7), fee: num(kept?.fee) ?? num(r.fee), yes: typeof r.yes === "boolean" ? r.yes : null, asked: { score1: num(r.score1) },
      });
    }
  }
  return out;
}

const agreed = <T extends CellRead | LeanRead>(cells: T[], again: readonly Sum[]): T[] => {
  const differ = parted(cells, again);
  if (differ.length) throw new Error(`the two programs do not agree: ${differ.join("; ").slice(0, 100)}`);
  return cells;
};
function cellOf(cells: ReadonlyArray<CellRead | LeanRead>, rows: number, days: number): OnceCell {
  return { rows, dueDays: days, meanD: null, t: null, z: null, halves: [null, null], p: null, enough: cells.some((c) => c.verdict !== "too few to tell"), barsOk: cells.some((c) => c.verdict === "passes"), own: Object.fromEntries(cells.map((c) => [c.id, c.verdict])) };
}
const round = (c: CellRead) => ({ ...c, mean: rd(c.mean, 6), t: rd(c.t, 3), p: rd(c.p, 6), halves: c.halves.map((h) => ({ ...h, mean: rd(h.mean, 6), t: rd(h.t, 3) })) });
const share = (xs: readonly string[]) => { const m: Record<string, number> = {}; for (const x of xs) m[x] = (m[x] ?? 0) + 1; return m; };
const once = <T,>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()); };

type Second = { media?: typeof mediaAgain; mood?: typeof moodAgain; lean?: typeof leanAgain };
export function mediaJudges(sql: Sql, second: /** a second program with a planted mistake, for the test */ Second = {}): OnceEntry[] {
  const media = MEDIA_VERSIONS.map(([id, versions]): OnceEntry => {
    const read = once(async () => { const rows = await mediaRows(sql, versions); return { rows, cells: agreed(mediaCells(rows), (second.media ?? mediaAgain)(rows)) }; });
    return {
      id, date: R.on, bar: "own",
      counts: async () => {
        const [c] = await sql.query<Raw>(`select count(*)::int as marks, count(tone)::int as toned, count(distinct day)::int as days, count(distinct (venue, event_id))::int as events from bet_media_marks where versions = $1 and day <= $2::date`, [versions, R.writtenBy]);
        return { units: num(c?.marks) ?? 0, graded: num(c?.toned) ?? 0, dueDays: num(c?.days) ?? 0, note: `units are marks of ${num(c?.events) ?? 0} events; graded: those with a tone, three stories or more` };
      },
      cell: async () => { const { rows, cells } = await read(); return cellOf(cells, rows.length, new Set(rows.map((r) => r.day)).size); },
      also: async () => {
        const { rows, cells } = await read(), tiers: Record<string, number> = {};
        for (const r of rows) for (const [k, n] of Object.entries(r.tiers ?? {})) if (Number(n) > 0) tiers[k] = (tiers[k] ?? 0) + 1;
        return {
          note: "The usual is the reading's own: stories a day over the 13 days before the last. The share of open events with a story was not kept day by day. The matcher's hit rate was measured on a few hundred pairs, so some marks carry a wrong story. A Kalshi quote can be hours old, and an exit is the daily mark, not a live quote.",
          marks: rows.length, events: new Set(rows.map((r) => `${r.venue}|${r.event}`)).size, withTone: rows.filter((r) => r.tone != null).length, withPriceNextDay: rows.filter((r) => r.later[1]).length, withPriceNextWeek: rows.filter((r) => r.later[7]).length, ended: rows.filter((r) => r.yes != null).length,
          byPlace: share(rows.map((r) => `${r.venue}, ${r.subject || "no subject"}`)), marksWithAStoryOfTier: tiers, cells: cells.map(round),
        };
      },
    };
  });
  const mood = once(async () => { const rows = await moodRows(sql, R.writtenBy, true); return { rows, cells: agreed(moodCells(rows), (second.mood ?? moodAgain)(rows)) }; });
  const lean = once(async () => { const rows = await moodRows(sql, R.on, false); return { rows, cells: agreed(leanCells(rows), (second.lean ?? leanAgain)(rows)) }; });
  const entries = (rows: readonly MoodRow[]) => {
    const got = rows.map((r) => ({ r, q: entryOf(r) })), ages = got.flatMap((x) => (x.q ? [(x.r.at - x.q.at) / 3_600_000] : [])).sort((a, b) => a - b);
    return { from: share(got.map((x) => x.q?.from ?? "none in the day before")), medianAgeHours: rd(ages[Math.floor(ages.length / 2)] ?? null, 2) };
  };
  // One read for all three: the marks are a large table, and this is asked every night.
  const tally = once(async () => sql.query<Raw>(
    `select m.day <= $1::date as early, count(*)::int as marks, count(*) filter (where m.mood->>'word' in ('leans yes', 'leans no'))::int as leans, count(*) filter (where (m.mood->>'n')::int >= ${R.lean})::int as three, count(distinct m.day)::int as days, count(distinct (m.venue, m.event_id))::int as events
     from bet_mood_marks m where m.outcome_id <> '' and m.day <= $2::date group by grouping sets ((m.day <= $1::date), ())`, [R.writtenBy, R.on]));
  /** `leaning`: the calibration, whose marks run to the day itself. */
  const counts = (leaning: boolean) => async () => {
    const c = (await tally()).find((r) => r.early === (leaning ? null : true));
    return { units: num(c?.marks) ?? 0, graded: num(leaning ? c?.leans : c?.three) ?? 0, dueDays: num(c?.days) ?? 0, note: `units are marks of ${num(c?.events) ?? 0} events; graded: ${leaning ? "those that lean either way" : "those with three stories or more"}` };
  };
  const moodEntry = (id: string, mine: RegExp): OnceEntry => ({
    id, date: R.on, bar: "own", counts: counts(false),
    cell: async () => { const { rows, cells } = await mood(); return cellOf(cells.filter((c) => mine.test(c.id)), rows.length, new Set(rows.map((r) => r.day)).size); },
    also: async () => {
      const { rows, cells } = await mood();
      return { note: "All seven cells of the two entries share one correction. The headline matcher is right about nine times in ten. A bet that ended before the exit has no later quote and is in no trade of that length.", marks: rows.length, events: new Set(rows.map((r) => `${r.venue}|${r.event}`)).size, readers: share(rows.map((r) => r.source)), byPlace: share(rows.map((r) => `${r.venue}, ${r.category || "no category"}`)), entries: entries(rows), withAQuoteAfterADay: rows.filter((r) => r.later[1]).length, withAQuoteAfterAWeek: rows.filter((r) => r.later[7]).length, cells: cells.map(round) };
    },
  });
  return [
    ...media, moodEntry(LEAD_ID, /^L/), moodEntry(GAP_ID, /^G/),
    {
      id: LEAN_ID, date: R.on, bar: "own", counts: counts(true),
      cell: async () => { const { rows, cells } = await lean(); return cellOf(cells, rows.length, new Set(rows.map((r) => r.day)).size); },
      also: async () => { const { rows, cells } = await lean(); return { note: "One mark an outcome: its first that leaned.", readers: share(rows.map((r) => r.source)), entries: entries(rows), cells: cells.map((c) => ({ ...c, mean: rd(c.mean, 6), t: rd(c.t, 3) })) }; },
    },
  ];
}
