// audit36: the judges of four forward records (records.ts says which), read once by /api/jobs?mode=looks: two at a count
// or their last day, one at a count in months, one on its day. Before that only counts are read: how many rows have an
// answer, never what it was. Two programs; where they part nothing is kept. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import type { OnceCell } from "../algo11/cells.ts";
import { num, obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { RECORD_KIND } from "../crypto-drivers.ts";
import { EVENT_RECORD_RULE as NEWS, type EventRecordRow, type RecordKind } from "../news-events.ts";
import { callsAgain, CALLS_ID, callsRead, callsWord, coinAgain, coinCells, coinRanges, COINS_ID, fedAgain, FED_ID, fedRead, fedWord, newsAgain, NEWS_ID, newsRead, RULE, type CallDay, type CoinRow, type FedPair } from "./records.ts";
import { r6, same } from "./sums.ts";

export type SecondRecords = { news?: typeof newsAgain; calls?: typeof callsAgain; fed?: typeof fedAgain; coins?: typeof coinAgain };
const rounded = <T,>(x: T): T => (typeof x === "number" ? r6(x) : Array.isArray(x) ? x.map(rounded) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rounded(v)])) : x) as T;
const cellOf = (own: Record<string, string>, m: { rows: number; days: number; mean: number | null; t: number | null; halves: readonly (number | null)[] }): OnceCell => ({
  rows: m.rows, dueDays: m.days, meanD: r6(m.mean), t: r6(m.t, 3), z: null, halves: m.halves.map((h) => r6(h)), p: null, enough: Object.values(own).some((w) => w !== "too few to tell"), barsOk: Object.values(own).some((w) => w === "passes"), own,
});

const NEWS_KEY = "news-events-forward";
function news(sql: Sql, kind: RecordKind, second = newsAgain): OnceEntry {
  const store = once(async () => { const [r] = await sql<{ value: unknown }>`select value from kv where key = ${NEWS_KEY}`; const v = obj(r?.value); return { rows: (v.rows ?? []) as EventRecordRow[], days: ((v.days ?? []) as unknown[]).length }; });
  const read = once(async () => { const { rows } = await store(), a = newsRead(rows, kind); same(a, second(rows, kind)); return a; });
  return {
    id: NEWS_ID, part: kind, date: NEWS.endDay, bar: "own", count: { needs: NEWS.decideAt, unit: `${kind} rows with a 20-session result` }, early: (c) => c.graded >= NEWS.decideAt,
    counts: async (): Promise<Counts> => {
      const [c] = await sql<{ units: number; graded: number; days: number }>`select count(*)::int as units, count(*) filter (where jsonb_exists(x, 'r20') and jsonb_exists(x, 'b20'))::int as graded, count(distinct x->>'day') filter (where jsonb_exists(x, 'r20') and jsonb_exists(x, 'b20'))::int as days
        from kv, jsonb_array_elements(case when jsonb_typeof(value->'rows') = 'array' then value->'rows' else '[]'::jsonb end) x where key = ${NEWS_KEY} and x->>'kind' = ${kind}`;
      return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.days ?? 0) };
    },
    cell: async () => { const a = await read(), m = a[2]!; return cellOf(Object.fromEntries(a.map((x) => [`${x.h} session${x.h === 1 ? "" : "s"}`, x.verdict])), { rows: m.rows, days: m.sessions, mean: m.mean, t: m.t, halves: m.halves }); },
    also: async () => {
      const { rows, days } = await store(), mine = rows.filter((r) => r.kind === kind), sources: Record<string, number> = {};
      for (const r of mine) sources[r.source] = (sources[r.source] ?? 0) + 1;
      return { note: "the mean is the return less the stock's own usual one, a session counted once; meanD above is the 20-session cell. A pass is an association, never a forecast", cells: rounded(await read()), rowsWritten: mine.length, noStoredClose: mine.filter((r) => r.noPrice).length, withoutUsual: mine.filter((r) => typeof r.r20 === "number" && typeof r.b20 !== "number").length, sessionsWritten: days, sources };
    },
  };
}

const CALLS_KIND = "explosive-direction-day";
function calls(sql: Sql, second = callsAgain): OnceEntry {
  const C = RULE.calls;
  const read = once(async () => {
    const days = (await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${CALLS_KIND} and graded_at is not null and jsonb_exists(outcome, 'calls') order by slot`).map((r) => obj(r.outcome) as unknown as CallDay), a = callsRead(days);
    same(a, second(days));
    return a;
  });
  const counts = async (): Promise<Counts & { gaveUp: number }> => {
    const [c] = await sql<{ units: number; graded: number; days: number; up: number }>`select count(*)::int as units, coalesce(sum(jsonb_array_length(outcome->'calls')) filter (where jsonb_exists(outcome, 'calls')), 0)::int as graded, count(*) filter (where jsonb_exists(outcome, 'calls') and jsonb_array_length(outcome->'calls') > 0)::int as days, count(*) filter (where jsonb_exists(outcome, 'gaveUp'))::int as up from estimates where kind = ${CALLS_KIND}`;
    return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.days ?? 0), gaveUp: Number(c?.up ?? 0), note: `units are sessions written (${Number(c?.up ?? 0)} given up); graded is calls, several a session` };
  };
  return {
    id: CALLS_ID, date: C.on, bar: "own", count: { needs: C.at, unit: "graded calls" }, early: (c) => c.graded >= C.at, counts,
    cell: async () => { const a = await read(); return cellOf({ verdict: callsWord(a) }, { rows: a.calls, days: a.days, mean: a.rule.mean, t: a.t, halves: a.halves }); },
    also: async () => { const c = await counts(); return { note: "the days up to the one that brought the 150th call; same and opposite are the same calls made the way of the move and against it, after the same cost", ...rounded(await read()), sessionsWritten: c.units, givenUp: c.gaveUp }; },
  };
}

const FED_KIND = "cflmi-ue";
function fed(sql: Sql, second = fedAgain): OnceEntry {
  const F = RULE.fed;
  const read = once(async () => {
    const rows = await sql<Record<string, unknown>>`select u.subject, u.slot, u.hit, u.quoted::float8 as ours, u.detail, (select c.quoted::float8 from estimates c where c.kind = 'crowd' and c.subject = u.subject and c.made_at > u.made_at order by c.made_at, c.id limit 1) as price from estimates u where u.kind = ${FED_KIND} and u.hit is not null order by u.slot, u.subject`;
    const pairs = rows.flatMap((r): FedPair[] => { const d = obj(r.detail), [ours, price] = [num(r.ours), num(r.price)]; return ours == null || price == null ? [] : [{ q: String(r.subject), day: String(r.slot).slice(0, 10), month: String(d.month), ours, price, y: r.hit === true ? 1 : 0, forecast: num(d.forecast), rung: num(obj(d.rung).x) }]; }), a = fedRead(pairs);
    same(a, second(pairs));
    return { pairs, a, alone: rows.length - pairs.length };
  });
  return {
    id: FED_ID, date: F.on, bar: "own", count: { needs: F.pairs, unit: `graded pairs from ${F.months} question months` }, early: (c) => c.graded >= F.pairs && c.dueDays >= F.months,
    counts: async (): Promise<Counts> => {
      const [c] = await sql<{ units: number; graded: number; months: number }>`with u as (select detail->>'month' as month, hit is not null as done, exists (select 1 from estimates c where c.kind = 'crowd' and c.subject = u.subject and c.made_at > u.made_at and c.quoted is not null) as paired from estimates u where u.kind = ${FED_KIND})
        select count(*)::int as units, count(*) filter (where done and paired)::int as graded, count(distinct month) filter (where done and paired)::int as months from u`;
      return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.months ?? 0), note: "graded is pairs of our chance and the first later price; dueDays counts question months here" };
    },
    cell: async () => { const { a } = await read(); return cellOf({ verdict: fedWord(a) }, { rows: a.pairs, days: a.months, mean: a.mean, t: null, halves: a.halves }); },
    also: async () => {
      const { pairs, a, alone } = await read(), far = (p: FedPair) => (p.forecast == null || p.rung == null ? null : Math.round(Math.abs(p.rung - p.forecast) * 10) / 10), by: Record<string, { pairs: number; ours: number | null; price: number | null }> = {};
      for (const k of [...new Set(pairs.map(far))].filter((x): x is number => x != null).sort((x, y) => x - y)) { const c = fedRead(pairs.filter((p) => far(p) === k)); by[`${k} points from the forecast`] = { pairs: c.pairs, ours: r6(c.miss.ours), price: r6(c.miss.price) }; }
      return { note: "a mean above 0: the forecast's chance missed by less than the price. low and high: nine draws in ten over question months", ...rounded(a), byDistance: by, withoutALaterPrice: alone, notWritten: "why a contract got no chance is in the job's own notes, not in the store" };
    },
  };
}

function coins(sql: Sql, second = coinAgain): OnceEntry {
  const C = RULE.coins;
  const read = once(async () => {
    const rows: CoinRow[] = [], months = await sql<{ m: string }>`select distinct left(slot, 7) as m from estimates where kind = ${RECORD_KIND} and slot < ${C.on} order by 1`;
    let written = 0, noStart = 0;
    const gaveUp: Record<string, number> = {};
    for (const { m } of months) for (const r of await sql<Record<string, unknown>>`select subject, slot, (detail->>'vol90')::float8 as vol90, detail->'forecasts' as f, outcome from estimates where kind = ${RECORD_KIND} and left(slot, 7) = ${m} and slot < ${C.on} order by slot, subject`) {
      const o = obj(r.outcome), f = (typeof r.f === "string" ? JSON.parse(r.f) : r.f) as CoinRow["f"] | null;
      written++;
      for (const h of (o.gaveUp ?? []) as number[]) gaveUp[h] = (gaveUp[h] ?? 0) + 1;
      if (r.outcome != null && num(o.p0) == null) noStart++;
      rows.push({ coin: String(r.subject), day: String(r.slot).slice(0, 10), vol90: num(r.vol90), p0: num(o.p0), p: obj(o.p) as CoinRow["p"], f: f ?? [] });
    }
    const a = coinCells(rows);
    same(a, second(rows, a.map((c) => c.placeboPassing)));
    return { rows, a, written, noStart, gaveUp };
  });
  return {
    id: COINS_ID, date: C.on, bar: "own",
    counts: async (): Promise<Counts> => {
      const [c] = await sql<{ units: number; graded: number; days: number }>`select count(*)::int as units, count(graded_at)::int as graded, count(distinct slot) filter (where graded_at is not null)::int as days from estimates where kind = ${RECORD_KIND} and slot < ${C.on}`;
      return { units: Number(c?.units ?? 0), graded: Number(c?.graded ?? 0), dueDays: Number(c?.days ?? 0), note: "graded counts coins whose three horizons are over" };
    },
    cell: async () => { const { a } = await read(), m = a[0]!; return cellOf(Object.fromEntries(a.map((c) => [`${c.arm === "A" ? "fixed weights" : "fitted model"}, ${c.h} day${c.h === 1 ? "" : "s"}`, c.verdict])), { rows: m.rows, days: m.days, mean: m.vsBase.mean, t: m.vsBase.t, halves: m.halves }); },
    also: async () => {
      const { rows, a, written, noStart, gaveUp } = await read(), days = [...new Set(rows.map((r) => r.day))].sort(), { cryptoDriversResults } = await import("../crypto-drivers-results.ts");
      const span = days.length ? Math.round((Date.parse(days.at(-1)!) - Date.parse(days[0]!)) / 86_400_000) + 1 : 0;
      return { note: "main cell above: the fixed weights over one day, against the base rate. The shuffled draws are worked out by the first program only", cells: rounded(a), ranges: rounded(coinRanges(rows, cryptoDriversResults.frozen ?? [])), rowsWritten: written, daysWritten: days.length, daysMissed: span - days.length, coinsADay: days.length ? r6(rows.length / days.length, 1) : null, noStartPrice: noStart, gaveUp, refusals: "a host that refused is in the job's own notes, not in the store" };
    },
  };
}

export const recordJudges = (sql: Sql, second: SecondRecords = {}): OnceEntry[] => [...NEWS.kinds.map((k) => news(sql, k, second.news)), calls(sql, second.calls), fed(sql, second.fed), coins(sql, second.coins)];
