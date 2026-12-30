// algo12: the judges due 2027-03-01 to 04-07 that no code gave: bp4's settlement day, the reading of the gap sightings,
// models2's shifted voices, media5's lean, the two further-forecast entries and the station correction. All are judged once
// on the one looks route (algo11/looks.server.ts), so before the day only counts are read: whether a row has its answer,
// never what it was. The answers are selected in the functions named `settled…`, called only by an open look. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { rd, type OnceCell } from "../algo11/cells.ts";
import { groupBy, num, obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { coinClosesByDay, isCoinId } from "../audit32/coin-closes.server.ts";
import { eraTable, type Spell } from "../audit23/gap-eras.ts";
import { h10Table } from "../bets-strategy.ts";
import { bp4Params } from "../bp4/params.ts";
import { nextSession } from "../nyse-calendar.ts";
import { FORWARD_STATIONS } from "../weather-forward.ts";
import { correctionAlso, correctionCell, EXTRA, extraCell, leanCell, sdayAlso, sdayCell, stoppedAfter, voiceAlso, voiceCell, word, type CorrectionRow, type ExtraDay, type LeanCells, type LeanRow, type SdayRange, type SdayUnit, type VoiceRow } from "./cells.ts";

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDay = (d: string, n: number) => isoDay(Date.parse(`${d}T00:00:00Z`) + n * DAY);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const inside = (p: number | null): p is number => p != null && p > 0 && p < 1;
const yes = (v: unknown): 0 | 1 | null => (typeof v === "boolean" ? (v ? 1 : 0) : null);
const EMPTY: OnceCell = { rows: 0, dueDays: 0, meanD: null, t: null, z: null, halves: [null, null], p: null, enough: false, barsOk: false };

export const ids = {
  sday: bp4Params.sday.registerId, gaps: "2026-12-06-h10-gap-sightings", voices: "2026-12-24-models2-weather-voices-station-shift-forward",
  lean: "2026-12-14-media5-lean-next-move", extra: "2026-12-08-s4-extra-forecasts", tomorrow: "2026-12-09-unlock-tomorrow-forecast", correction: "2026-12-14-weather-correction-cli-forward",
} as const;

// ---------------------------------------------------------------- 03-01: the settlement day
const SDAY_LAST = "2027-02-28";
type SdayRow = { ticker: string; day: string; hour: number; d: Record<string, unknown> };
async function sdayRows(sql: Sql): Promise<SdayRow[]> {
  const rows = await sql<{ subject: string; slot: string; detail: unknown }>`select subject, slot, detail from estimates where kind = ${bp4Params.sday.kind} and subject not like 'silent:%' and left(slot, 10) <= ${SDAY_LAST} order by slot, subject`;
  return rows.map((r) => ({ ticker: r.subject, day: r.slot.slice(0, 10), hour: Number(r.slot.slice(11, 13)), d: obj(r.detail) }));
}
/** The contracts with an answer: a graded crowd row, else the exchange's stored result. */
async function sdayAnswered(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ t: string }>`
    select subject as t from estimates where kind = 'crowd' and hit is not null and subject in (select subject from estimates where kind = ${bp4Params.sday.kind})
    union select id as t from bet_results where venue = 'kalshi' and yes is not null and id in (select subject from estimates where kind = ${bp4Params.sday.kind})`;
  return new Set(rows.map((r) => r.t));
}
async function settledSday(sql: Sql): Promise<Map<string, 0 | 1>> {
  const rows = await sql<{ t: string; y: boolean; src: number }>`
    select id as t, yes as y, 0 as src from bet_results where venue = 'kalshi' and yes is not null and id in (select subject from estimates where kind = ${bp4Params.sday.kind})
    union all select subject as t, bool_or(hit) as y, 1 as src from estimates where kind = 'crowd' and hit is not null and subject in (select subject from estimates where kind = ${bp4Params.sday.kind}) group by subject order by src`;
  return new Map(rows.map((r) => [r.t, r.y ? 1 : 0]));
}
export function sdayUnits(rows: readonly SdayRow[], answer: ReadonlyMap<string, 0 | 1>): SdayUnit[] {
  const by = new Map<string, SdayRow[]>();
  for (const r of rows) { const k = `${str(r.d.station)}|${r.day}|${r.hour}`; by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by.values()].flatMap((rs) => {
    const a = rs[0], [obsHigh, centre, spread] = [num(a.d.obsHigh), num(a.d.centre), num(a.d.spread)];
    if (obsHigh == null || centre == null || spread == null) return [];
    const ranges = rs.flatMap((r): SdayRange[] => {
      const [said, ref] = [num(r.d.oursSday), num(r.d.oursRef)], k = obj(r.d.strike);
      return said == null || ref == null ? [] : [{ ticker: r.ticker, said, ref, crowd: num(r.d.crowd), loose: r.d.loose === true, strike: { type: str(k.type), floor: num(k.floor), cap: num(k.cap) }, y: answer.get(r.ticker) ?? null }];
    });
    return ranges.length === rs.length ? [{ station: String(a.d.station), day: a.day, hour: a.hour, obsHigh, centre, spread, ranges }] : [];
  });
}
function sday(sql: Sql): OnceEntry {
  const rows = once(() => sdayRows(sql)), units = once(async () => sdayUnits(await rows(), await settledSday(sql))), read = once(async () => sdayCell(await units()));
  return {
    id: ids.sday, date: "2027-03-01", bar: "register",
    counts: async (): Promise<Counts> => {
      const done = await sdayAnswered(sql), main = (await rows()).filter((r) => r.hour === 13), by = groupBy(main, (r) => `${str(r.d.station)}|${r.day}`, (rs) => rs.every((r) => done.has(r.ticker)));
      const whole = Object.entries(by).filter(([, ok]) => ok).map(([k]) => k);
      return { units: Object.keys(by).length, graded: whole.length, dueDays: new Set(whole.map((k) => k.split("|")[1])).size };
    },
    cell: async () => (await read()).cell,
    also: async () => ({ ...sdayAlso(await units(), (await read()).placebo), silent: Object.fromEntries((await sql<{ why: string; n: number }>`select coalesce(detail->>'why', 'none') as why, count(*)::int as n from estimates where kind = ${bp4Params.sday.kind} and subject like 'silent:%' and left(slot, 10) <= ${SDAY_LAST} group by 1 order by 1`).map((r) => [r.why, Number(r.n)])) }),
  };
}

// ---------------------------------------------------------------- 03-06: how long the gaps lasted
const GAPS_BEFORE = "2027-03-07T00:00:00Z";
function gaps(sql: Sql): OnceEntry {
  const spells = once(async (): Promise<Array<Spell & { outlay: number }>> => (await sql<Record<string, unknown>>`select source, kind, extract(epoch from first_seen)::float8 * 1000 as f, extract(epoch from last_seen)::float8 * 1000 as l, checks, best_profit, outlay from arb_sightings where first_seen < ${GAPS_BEFORE}::timestamptz order by first_seen, key`).map((r) => ({ source: String(r.source), kind: String(r.kind), firstSeen: Number(r.f), lastSeen: Number(r.l), checks: Number(r.checks), bestProfit: Number(r.best_profit), outlay: Number(r.outlay) })));
  const checks = async () => {
    const [r] = await sql<{ n: number; found: number; since: string | null }>`select count(*)::int as n, (count(*) filter (where found > 0))::int as found, to_char(min(at) at time zone 'UTC', 'YYYY-MM-DD') as since from (
      select at, found from arb_checks where at < ${GAPS_BEFORE}::timestamptz union all select at, found from gap_checks where at < ${GAPS_BEFORE}::timestamptz and at >= (select least((select min(at) from arb_checks), (select min(first_seen) from arb_sightings)))) x`;
    return { total: Number(r?.n ?? 0), withAny: Number(r?.found ?? 0), since: r?.since ?? null };
  };
  const days = (xs: readonly Spell[]) => new Set(xs.map((s) => isoDay(s.firstSeen))).size;
  return {
    id: ids.gaps, date: "2027-03-06", bar: "own",
    counts: async () => { const xs = await spells(); return { units: xs.length, graded: xs.length, dueDays: days(xs) }; },
    cell: async () => { const xs = await spells(); return { ...EMPTY, rows: xs.length, dueDays: days(xs), enough: xs.length > 0, own: Object.fromEntries(eraTable(xs).pooled.map((k) => [k.kind, k.word])) }; },
    also: async () => {
      const xs = await spells(), c = await checks(), eras = eraTable(xs);
      return { note: "no pass or fail. A sighting may be gone when read: legs are read seconds apart, and a gap between two checks is never seen. Nothing is placed or sized", table: h10Table(xs, c), shareOfChecksWithAGap: c.total ? rd(c.withAny / c.total, 4) : null, tooFewForAWord: eras.pooled.filter((k) => k.tooFew).map((k) => k.kind), byRule: eras.byRule };
    },
  };
}

// ---------------------------------------------------------------- 03-31: the two voices moved by their recent miss
const VOICE_LAST = "2027-03-30";
const bound = (v: unknown, open: number) => num(v) ?? open;
async function settledVoices(sql: Sql, voice: string): Promise<VoiceRow[]> {
  const rows = await sql<{ subject: string; slot: string; detail: unknown; settled: string | null; crowd: unknown }>`
    select e.subject, e.slot, e.detail, e.outcome->>'settled' as settled, c.detail as crowd from estimates e left join estimates c on c.kind = e.kind and c.slot = e.slot and c.subject = split_part(e.subject, '|', 1) || '|crowd'
    where e.kind = 'weather-fwd' and e.subject like ${`%|${voice}`} and e.slot <= ${VOICE_LAST} and jsonb_typeof(e.detail->'shifted') = 'object' and e.graded_at is not null and coalesce(e.outcome->>'missing', 'false') <> 'true' order by e.slot, e.subject`;
  return rows.flatMap((r): VoiceRow[] => {
    const d = obj(r.detail), s = obj(d.shifted), [center, spread] = [num(d.center), num(d.spread)];
    if (center == null || spread == null || !Array.isArray(d.ranges)) return [];
    const ranges = (d.ranges as Array<Record<string, unknown>>).map((x) => ({ label: String(x.label), lo: bound(x.lo, -Infinity), hi: bound(x.hi, Infinity) }));
    return [{ station: r.subject.split("|")[0], day: r.slot, kind: String(d.kind ?? ""), ranges, center, spread, pick: str(d.pick), shifted: { chances: (Array.isArray(s.chances) ? s.chances : []).map(Number), pick: str(s.pick) }, settled: r.settled, crowdPick: str(obj(r.crowd).pick) }];
  });
}
const voice = (sql: Sql, name: "nbm" | "hrrr"): OnceEntry => {
  const rows = once(() => settledVoices(sql, name));
  return {
    id: ids.voices, part: name, date: "2027-03-31", bar: "register",
    counts: async () => {
      const [r] = await sql<{ units: number; graded: number; days: number }>`select count(*)::int as units, (count(*) filter (where graded_at is not null))::int as graded, (count(distinct slot) filter (where graded_at is not null))::int as days
        from estimates where kind = 'weather-fwd' and subject like ${`%|${name}`} and slot <= ${VOICE_LAST} and jsonb_typeof(detail->'shifted') = 'object'`;
      return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: Number(r?.days ?? 0) };
    },
    cell: async () => voiceCell(await rows()), also: async () => voiceAlso(await rows()),
  };
};

// ---------------------------------------------------------------- 03-31: does the lean match the next move
export const LEAN_CUT = { known: "2027-03-24", sessions: 10, days: 7, firstMark: "2026-12-15", quoteHours: 24 } as const;
const CLASSES = ["e", "c", "f", "x"] as const;
const dir = (score: number | null, bar: number): 1 | -1 | 0 => (score == null ? 0 : score >= bar ? 1 : score <= -bar ? -1 : 0);
type LeanMark = { day: string; cls: string; symbol: string; score: number | null };
/** The days a record should exist: sessions whose next one is known by the cut, and UTC days whose mark has its later price by then. */
function expectedDays(from: string, today: string): { markets: string[]; bets: string[] } {
  const markets: string[] = [], bets: string[] = [], last = today < LEAN_CUT.known ? today : LEAN_CUT.known;
  for (let d = from; nextSession(d) <= last; d = nextSession(d)) markets.push(d);
  for (let d: string = LEAN_CUT.firstMark; d < last; d = addDay(d, 1)) bets.push(d);
  return { markets, bets };
}
async function leanMarks(sql: Sql, upTo: string): Promise<LeanMark[]> {
  const rows = await sql<{ day: string; rows: unknown }>`select slot as day, detail->'rows' as rows from estimates where kind = 'sentiment3-day' and subject = 'day' and (detail->>'skipped') is null and slot <= ${upTo} order by slot`;
  return rows.flatMap((r) => ((typeof r.rows === "string" ? JSON.parse(r.rows) : r.rows) as Array<[string, string, number | null]>).map(([symbol, cls, score]) => ({ day: r.day, cls, symbol, score: num(score) })));
}
/** Closes on one share basis by symbol and session: closes_daily, and the daily records of coins and futures. */
async function closes(sql: Sql, symbols: readonly string[], days: readonly string[]): Promise<{ long: Map<string, number>; daily: Map<string, number> }> {
  const long = await sql<{ k: string; c: number }>`select symbol || '|' || day::text as k, close * adj_factor as c from closes_daily where symbol = any(${[...symbols]}::text[]) and day = any(${[...days]}::date[])`;
  const daily = new Map<string, number>();
  for (const r of await sql<{ slot: string; ids: unknown; cs: unknown }>`select slot, detail->'ids' as ids, detail->'closes' as cs from estimates where kind = 'breakout-day' and subject = 'day' and slot = any(${[...days]}::text[])`)
    (Array.isArray(r.ids) ? r.ids : []).forEach((id, i) => { const c = Number((r.cs as unknown[])?.[i]); if (c > 0 && !isCoinId(String(id))) daily.set(`${String(id)}|${r.slot}`, c); });
  // A coin's close is the close of that very UTC day (2026-12-30-audit32-coin-close-of-its-day).
  for (const [k, c] of await coinClosesByDay(sql, days)) daily.set(k, c);
  return { long: new Map(long.map((r) => [r.k, Number(r.c)])), daily };
}
async function settledMarkets(sql: Sql, sessions: readonly string[]): Promise<LeanCells> {
  if (!sessions.length) return Object.fromEntries(CLASSES.map((c) => [`A-${c}`, []]));
  const marks = (await leanMarks(sql, sessions[sessions.length - 1])).filter((m) => sessions.includes(m.day));
  const { long, daily } = await closes(sql, [...new Set(marks.map((m) => m.symbol))], [...sessions, nextSession(sessions[sessions.length - 1])]);
  const move = (m: LeanMark) => {
    // Both closes from one store, never one of each.
    for (const s of m.cls === "e" ? [long] : [daily, long]) { const [a, b] = [s.get(`${m.symbol}|${m.day}`), s.get(`${m.symbol}|${nextSession(m.day)}`)]; if (a != null && b != null) return b / a - 1; }
    return null;
  };
  return Object.fromEntries(CLASSES.map((c) => [`A-${c}`, marks.filter((m) => m.cls === c).map((m): LeanRow => ({ day: m.day, lean: dir(m.score, 20), lean40: dir(m.score, 40), move: move(m) }))]));
}
async function settledBets(sql: Sql, days: readonly string[]): Promise<{ cells: LeanCells; noPrice: number; noOutcome: number }> {
  const end = `${addDay(LEAN_CUT.known, 1)}T00:00:00Z`;
  const rows = days.length ? await sql<{ venue: string; day: string; word: string | null; id: string; fee: unknown; before: unknown; after: unknown }>`
    select m.venue, m.day::text as day, m.mood->>'word' as word, m.outcome_id as id, d0.fee_rate as fee,
      coalesce(t0.mid, d0.price) as before, case when d1.day is null or t1.at <= d1.day::timestamp at time zone 'UTC' then t1.mid else d1.price end as after
    from bet_mood_marks m
    left join bet_marks d0 on d0.venue = m.venue and d0.id = m.outcome_id and d0.day = m.day
    left join lateral (select (bid + ask) / 2 as mid from bet_ticks t where t.venue = m.venue and t.id = m.outcome_id and t.at <= m.at and t.at > greatest(m.at - interval '24 hours', case when d0.day is null then '-infinity'::timestamptz else m.day::timestamp at time zone 'UTC' end) and t.bid > 0 and t.ask < 1 and t.ask >= t.bid order by t.at desc limit 1) t0 on true
    left join lateral (select t.at, (bid + ask) / 2 as mid from bet_ticks t where t.venue = m.venue and t.id = m.outcome_id and t.at >= m.at + interval '24 hours' and t.at < ${end}::timestamptz and t.bid > 0 and t.ask < 1 and t.ask >= t.bid order by t.at limit 1) t1 on true
    left join lateral (select day, price from bet_marks d where d.venue = m.venue and d.id = m.outcome_id and d.day >= m.day + 2 and d.day <= ${LEAN_CUT.known}::date order by d.day limit 1) d1 on true
    where m.day = any(${[...days]}::date[])` : [];
  const named = rows.filter((r) => r.id !== "");
  const made = named.map((r) => ({ venue: r.venue, row: { day: r.day, lean: r.word === "leans yes" ? 1 : r.word === "leans no" ? -1 : 0, move: num(r.before) == null || num(r.after) == null ? null : rd(num(r.after)! - num(r.before)!, 9), price: num(r.before) ?? undefined, venue: r.venue, feeRate: num(r.fee) } as LeanRow }));
  const of = (v: string) => made.filter((m) => m.venue === v).map((m) => m.row);
  return { cells: { "B-Kalshi": of("kalshi"), "B-Polymarket": of("polymarket") }, noPrice: made.filter((m) => m.row.move == null).length, noOutcome: rows.length - named.length };
}
function lean(sql: Sql, now: number): OnceEntry {
  const days = once(async () => {
    const want = expectedDays("2026-12-14", isoDay(now));
    const s = new Set((await sql<{ d: string }>`select slot as d from estimates where kind = 'sentiment3-day' and subject = 'day' and (detail->>'skipped') is null and slot <= ${LEAN_CUT.known}`).map((r) => r.d));
    const b = new Set((await sql<{ d: string }>`select distinct day::text as d from bet_mood_marks where day <= ${LEAN_CUT.known}::date`).map((r) => r.d));
    const stops = { markets: stoppedAfter(s, want.markets, LEAN_CUT.sessions), bets: stoppedAfter(b, want.bets, LEAN_CUT.days) };
    const keep = (have: Set<string>, all: string[], stop: { lastBefore: string | null } | null) => all.filter((d) => have.has(d) && (stop == null || (stop.lastBefore != null && d <= stop.lastBefore)));
    return { markets: keep(s, want.markets, stops.markets), bets: keep(b, want.bets, stops.bets), stops };
  });
  const read = once(async () => { const d = await days(), a = await settledMarkets(sql, d.markets), b = await settledBets(sql, d.bets); return { ...leanCell({ ...a, ...b.cells }), betsWithoutAPrice: b.noPrice, betsWithoutAnOutcome: b.noOutcome }; });
  return {
    id: ids.lean, date: "2027-03-31", bar: "own",
    counts: async () => { const d = await days(); return { units: d.markets.length + d.bets.length, graded: d.markets.length + d.bets.length, dueDays: d.markets.length, note: `days with a record: ${d.markets.length} sessions, ${d.bets.length} days of bets; rows are read on the day` }; },
    cell: async () => (await read()).cell,
    also: async () => { const { read: cells, betsWithoutAPrice, betsWithoutAnOutcome } = await read(); return { note: "a match is not a trade: no cost is charged in the rule; a future's close is its settlement, up to about three hours before the news of the day stops being counted, so A-f can look a little better than it is", cells, stopped: (await days()).stops, betsWithoutAPrice, betsWithoutAnOutcome }; },
  };
}

// ---------------------------------------------------------------- 03-31 and later: a further forecast blended in
/** The arms the entry names whose forecasts may be kept. WeatherAPI.com's may not, and the recorder of its error was never built. */
const ARMS = ["owm", "vc"] as const;
const EXTRA_END = "2027-09-30";
const HIGHS = Object.fromEntries(FORWARD_STATIONS.filter((s) => s.kind === "high").map((s) => [s.series, s.station]));
/** Station-days that hold a provider's day-ahead high and our own centre, both made before the day began. */
async function pairs(sql: Sql, arm: string): Promise<Array<{ station: string; day: string; provider: number; corrected: number }>> {
  const theirs = await sql<{ station: string; day: string; v: number }>`select distinct on (series_id, period_start) split_part(series_id, ':', 2) as station, period_start::text as day, value as v from observations where series_id like ${`${arm}:%:high-fcst-d1-1d`} and value is not null and known_at < period_start::timestamp at time zone 'UTC' + interval '8 hours' order by series_id, period_start, revision`;
  if (!theirs.length) return [];
  const mine = await sql<{ series: string; day: string; centre: number }>`select distinct on (1, 2) split_part(subject, '-', 1) as series, right(detail->>'title', 10) as day, (detail->>'centre')::float8 as centre from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and jsonb_typeof(detail->'centre') = 'number' and right(detail->>'title', 10) ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' and to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') < right(detail->>'title', 10) order by 1, 2, made_at desc`;
  const own = new Map(mine.flatMap((r) => (HIGHS[r.series] ? [[`${HIGHS[r.series]}|${r.day}`, Number(r.centre)] as const] : [])));
  return theirs.flatMap((r) => { const c = own.get(`${r.station}|${r.day}`); return c == null ? [] : [{ station: r.station, day: r.day, provider: Number(r.v), corrected: c }]; });
}
const answeredHighs = async (sql: Sql) => new Set((await sql<{ k: string }>`select station || '|' || day::text as k from climate_reports where source = 'cli' and final and high is not null union select station || '|' || day::text from climate_acis where high is not null`).map((r) => r.k));
async function settledHighs(sql: Sql): Promise<{ high: Map<string, number>; reports: Set<string> }> {
  const cli = await sql<{ k: string; v: number }>`select station || '|' || day::text as k, high as v from climate_reports where source = 'cli' and final and high is not null`;
  const acis = await sql<{ k: string; v: number }>`select station || '|' || day::text as k, high as v from climate_acis where high is not null`;
  return { high: new Map([...acis, ...cli].map((r) => [r.k, Number(r.v)])), reports: new Set(cli.map((r) => r.k)) };
}
/** The first day by which the station-days, in date order, reach 600 with 300 in each half of the dates. */
export function enoughAt(ready: ReadonlyArray<{ day: string }>): string | null {
  if (ready.length < EXTRA.rows) return null;
  const per = new Map<string, number>();
  for (const x of ready) per.set(x.day, (per.get(x.day) ?? 0) + 1);
  const days = [...per.keys()].sort(), upTo = [0];
  for (const d of days) upTo.push(upTo[upTo.length - 1] + per.get(d)!);
  for (let n = 2; n <= days.length; n++) { const early = upTo[Math.floor(n / 2)]; if (early >= EXTRA.half && upTo[n] - early >= EXTRA.half) return days[n - 1]; }
  return null;
}
function extra(sql: Sql, now: number): OnceEntry {
  const arms = once(async () => { const done = await answeredHighs(sql); return Promise.all(ARMS.map(async (arm) => { const all = await pairs(sql, arm), ready = all.filter((p) => done.has(`${p.station}|${p.day}`)).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)); return { arm, all, ready, full: enoughAt(ready) }; })); });
  /** The first provider to reach 600 station-days with 300 in each half of its dates; until one does, the one with the most. */
  const primary = async () => [...(await arms())].sort((a, b) => ((a.full ?? "9") < (b.full ?? "9") ? -1 : (a.full ?? "9") > (b.full ?? "9") ? 1 : b.ready.length - a.ready.length))[0];
  const read = async (ready: Awaited<ReturnType<typeof pairs>>) => { const { high, reports } = await settledHighs(sql); const days: ExtraDay[] = ready.map((p) => ({ ...p, high: high.get(`${p.station}|${p.day}`)! })); return { days, ...extraCell(days), fromReports: days.filter((d) => reports.has(`${d.station}|${d.day}`)).length }; };
  return {
    id: ids.extra, date: "2027-03-31", bar: "own",
    counts: async () => { const p = await primary(); return { units: p.all.length, graded: p.ready.length, dueDays: new Set(p.ready.map((x) => x.day)).size, note: p.all.length ? `first arm: ${p.arm}` : "no provider's forecast has been stored" }; },
    early: async () => (await primary()).full != null,
    waits: async () => { const p = await primary(); return p.all.length && p.full == null && isoDay(now) < EXTRA_END ? `a provider's forecasts are being stored: ${p.ready.length} of ${EXTRA.rows} station-days; judged there or on ${EXTRA_END}` : null; },
    cell: async () => { const p = await primary(); return p.ready.length ? (await read(p.ready)).cell : word(EMPTY, "TOO FEW TO TELL"); },
    also: async () => Object.fromEntries(await Promise.all((await arms()).map(async (a) => {
      if (!a.ready.length) return [a.arm, "no station-day"];
      const r = await read(a.ready), err = (xs: readonly ExtraDay[]) => ({ days: xs.length, bias: rd(xs.reduce((s, x) => s + x.provider - x.high, 0) / xs.length, 2), meanMiss: rd(xs.reduce((s, x) => s + Math.abs(x.provider - x.high), 0) / xs.length, 2) });
      return [a.arm, { ...r.read, rows: r.cell.rows, ownWord: r.cell.own?.verdict, highsFromClimateReports: r.fromReports, highsFromAcis: r.days.length - r.fromReports, byStation: groupBy(r.days, (x) => x.station, err), lows: "not scored: our corrected forecast of a low is kept for one station only" }];
    }))),
  };
}
/** Its entry asks for one derived number a station-day, written by a recorder that was never built. Nothing else may be counted, so there is nothing to read. */
const tomorrow = (): OnceEntry => ({
  id: ids.tomorrow, date: "2027-03-31", bar: "own", counts: async () => ({ units: 0, graded: 0, dueDays: 0, note: "the recorder its entry asks for was never built" }),
  cell: async () => word(EMPTY, "TOO FEW TO TELL"), also: async () => ({ note: "no recorder by 2027-03-31, as the entry's own closing line says" }),
});

// ---------------------------------------------------------------- 04-07: the station correction on its new input
type Written = CorrectionRow & { made: string; corrected: boolean; done: boolean };
async function correctionRows(sql: Sql): Promise<Written[]> {
  const rows = await sql<{ t: string; made: string; title: string; ours: unknown; raw: unknown; by: string | null; days: unknown; done: boolean }>`
    select subject as t, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as made, detail->>'title' as title, detail->'ours' as ours, detail->'oursRaw' as raw, detail->>'correctedBy' as by, detail->'correctionDays' as days, hit is not null as done
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and made_at >= '2026-12-15T00:00:00Z'::timestamptz and made_at < '2027-04-01T00:00:00Z'::timestamptz order by made_at, id`;
  return rows.flatMap((r): Written[] => {
    const [ours, raw] = [num(r.ours), num(r.raw)], title = r.title ?? "", d = r.days == null ? null : obj(r.days), some = (k: string) => (d == null || num(d[k]) == null ? null : num(d[k])! > 0);
    return !inside(ours) || !inside(raw) ? [] : [{ title: `${title}|${r.t}`, station: title.replace(/,[^,]*$/, ""), day: title.slice(-10), ours, raw, y: null, anyNcei: some("ncei"), anyAcis: some("acis"), made: r.made, corrected: r.by === "cli-store", done: r.done }];
  });
}
/** Each station-day's rows of the first day the correction reached it, one a contract. */
export function firstDay(rows: readonly Written[]): Array<Written & { t: string }> {
  const first = new Map<string, string>(), seen = new Set<string>();
  return rows.filter((r) => r.corrected).flatMap((r) => {
    const [title, t] = r.title.split("|");
    if (!first.has(title)) first.set(title, r.made);
    if (first.get(title) !== r.made || seen.has(t)) return [];
    seen.add(t);
    return [{ ...r, title, t }];
  });
}
function correction(sql: Sql): OnceEntry {
  const all = once(() => correctionRows(sql));
  const settledCorrection = once(async () => {
    const y = new Map((await sql<{ t: string; hit: boolean }>`select distinct on (subject) subject as t, hit from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and hit is not null and made_at >= '2026-12-15T00:00:00Z'::timestamptz order by subject, made_at`).map((r) => [r.t, yes(r.hit)]));
    return firstDay(await all()).map((r) => ({ ...r, y: r.done ? (y.get(r.t) ?? null) : null }));
  });
  return {
    id: ids.correction, date: "2027-04-07", bar: "own",
    counts: async () => { const rows = firstDay(await all()), done = rows.filter((r) => r.done); return { units: new Set(rows.map((r) => r.title)).size, graded: new Set(done.map((r) => r.title)).size, dueDays: new Set(done.map((r) => r.day)).size }; },
    cell: async () => correctionCell(await settledCorrection()),
    also: async () => {
      const rows = await all(), used = new Set(firstDay(rows).map((r) => r.title)), any = new Set(rows.map((r) => r.title.split("|")[0]));
      return { ...correctionAlso(await settledCorrection()), stationDaysNeverCorrected: [...any].filter((t) => !used.has(t)).length, shiftInDegrees: "not kept on these rows; the mean move of a chance is printed in its place" };
    },
  };
}

export const algo12Judges = (sql: Sql, now: number): OnceEntry[] => [sday(sql), gaps(sql), voice(sql, "nbm"), voice(sql, "hrrr"), lean(sql, now), extra(sql, now), tomorrow(), correction(sql)];
