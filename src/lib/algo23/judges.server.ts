// algo23: the judges of round 23's seven tests on the one looks route (algo11/looks.server.ts), each off until switched on
// (algo21/switch.server.ts). Until a look is open only counts are read: which sessions are graded and how many rows or
// names each has, never what a row did. The answers are selected in `settled`, called only by an open look. Which sessions
// a look reads is register entry 2026-12-30-algo23-round23-rows. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { rd, type OnceCell } from "../algo11/cells.ts";
import { num, obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { judgesOn } from "../algo21/switch.server.ts";
import { explosive4Assets, explosive4Stocks } from "../explosive4-results.ts";
import type { E4Day } from "../explosive4.ts";
import type { SparkGrade, SparkRec, TopGrade, TopRec } from "../explosive-today.ts";
import { nextSession } from "../nyse-calendar.ts";
import { nextTradingDay, stockOpen } from "../tests2/known.ts";
import { armGroups, MIN_READ, type SetupGrade, type SetupRec } from "../under10-setup.ts";
import {
  e4Cell, e4Enough, e4Read, ensembleCell, ensembleEnough, ensembleRead, impliedCell, impliedD, impliedEnough, isPlay, LAST_DAY, LEANING, pairCounts, readingCell, readingEnough, readingRead, rules, runOf,
  setupCell, setupRead, shown, sparkCell, sparkRead, topCell, topRead, type Group4, type Pair, type ReadingDay, type Row4, type Session, type SetupCell,
} from "./cells.ts";
import { ids } from "./ids.ts";
import { PRICE_FAULTS } from "./price-faults.ts";

const ms = (v: unknown) => new Date(v as string).getTime();
const isLate = (day: string, made: unknown) => ms(made) > stockOpen(nextTradingDay(day));
type Meta = { subject: string; slot: string; made_at: unknown; graded_at: unknown; graded: boolean; closed: boolean };
type S = Session & { subject: string; late0: boolean; made: number; gradedAt: number };
/** `strict`: the entry itself says a session is written before the next open. */
const session = (r: Meta, strict: boolean): S => {
  const late0 = isLate(r.slot, r.made_at);
  return { subject: r.subject, day: r.slot, made: ms(r.made_at), gradedAt: r.graded_at == null ? NaN : ms(r.graded_at), state: r.closed ? "closed" : r.graded ? "graded" : "open", late: strict && late0, late0 };
};
/** The answers of the sessions one look reads, by day. */
async function settled<D, O>(sql: Sql, kind: string, subject: string, days: readonly string[]): Promise<Array<{ day: string; detail: D; outcome: O }>> {
  const rows = await sql<{ slot: string; detail: unknown; outcome: unknown }>`select slot, detail, outcome from estimates where kind = ${kind} and subject = ${subject} and slot = any(${days as string[]}::text[]) order by slot`;
  return rows.map((r) => ({ day: r.slot, detail: obj(r.detail) as D, outcome: obj(r.outcome) as O }));
}
const faults = async (sql: Sql, kinds: readonly string[], days: readonly string[]) => (await sql.query<Record<string, unknown>>(PRICE_FAULTS, [kinds, days])).map((r) => ({ record: r.record, group: r.grp, sessions: Number(r.sessions), names: Number(r.names), splitBeforeItsGrade: Number(r.split), onARewrittenClose: Number(r.rewritten) }));

/** One look: the sessions it may read, what makes them enough, and the reading. */
type Plan<T extends S> = { id: string; part?: string; kinds: readonly string[]; needs: number; unit: string; sessions: () => Promise<T[]>; units: (s: readonly T[]) => number; enough: (run: readonly T[]) => boolean; note?: (all: readonly T[], run: readonly T[]) => string; read: (run: readonly T[]) => Promise<{ cell: OnceCell; also: Record<string, unknown> }> };
function entry<T extends S>(sql: Sql, now: number, p: Plan<T>): OnceEntry {
  const last = new Date(now).toISOString().slice(0, 10) >= LAST_DAY;
  const at = once(async () => { const all = await p.sessions(); return { all, ...runOf(all, p.enough, last) }; }), out = once(async () => p.read((await at()).run));
  return {
    id: p.id, ...(p.part ? { part: p.part } : {}), date: LAST_DAY, bar: "own", count: { needs: p.needs, unit: p.unit },
    counts: async (): Promise<Counts> => {
      const { all, run, held } = await at(), days = (xs: readonly S[]) => new Set(xs.map((x) => x.day)).size, count = (f: (x: S) => boolean) => days(all.filter(f));
      return { units: days(all), graded: p.units(run), dueDays: days(run), note: [p.note?.(all, run), `${count((x) => x.late0)} first written after the next open${all.some((x) => x.late) ? ", left out" : ""}`, `${count((x) => x.state === "closed")} closed without prices`, ...(held ? [`${held} graded ones wait behind an older one`] : [])].filter(Boolean).join("; ") };
    },
    early: async () => (await at()).enough, on: async () => (await judgesOn(sql)).has(p.id),
    cell: async () => (await out()).cell,
    also: async () => {
      const { all, run } = await at(), days = [...new Set(run.map((x) => x.day))];
      const missing: string[] = [];
      if (days.length) for (let d = days[0]; d < days[days.length - 1]; d = nextSession(d)) if (!all.some((x) => x.day === d)) missing.push(d);
      const nDays = (f: (x: S) => boolean) => new Set(run.filter(f).map((x) => x.day)).size;
      return {
        ...(await out()).also,
        sessions: { written: new Set(all.map((x) => x.day)).size, read: days.length, first: days[0] ?? null, last: days.at(-1) ?? null, closedWithoutPrices: all.filter((x) => x.state === "closed").map((x) => x.day), writtenLate: all.filter((x) => x.late0).map((x) => x.day), noRecord: missing, noRecordReason: "not stored" },
        // What 2026-12-21-pipeline9, -pipeline10 and -pipeline11 ask of every test they cover.
        prices: { writtenBeforePipeline9: nDays((x) => x.made < Date.parse("2026-12-21T12:00:00Z")), gradedBeforePipeline10: nDays((x) => x.gradedAt < Date.parse("2026-12-21T13:15:00Z")), faults: await faults(sql, p.kinds, days) },
      };
    },
  };
}
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- explosive4 and the implied chance
const E4 = "explosive4-day";
type M4 = S & { n: number; play: number; other: number };
async function meta4(sql: Sql): Promise<M4[]> {
  const rows = await sql<Meta & { n: number; play: number; other: number }>`
    select e.subject, e.slot, e.made_at, e.graded_at, e.graded_at is not null as graded, coalesce(jsonb_exists(e.outcome, 'noPrice'), false) as closed, x.n, x.play, x.other
    from estimates e cross join lateral (
      select count(*)::int as n, (count(*) filter (where r->>3 is not null and (r->>2)::float8 - (r->>3)::float8 >= ${rules.implied.edge - 1e-9}))::int as play, (count(*) filter (where r->>3 is not null and (r->>2)::float8 - (r->>3)::float8 < ${rules.implied.edge - 1e-9}))::int as other
      from jsonb_array_elements(e.detail->'rows') r where jsonb_exists(e.outcome->'big', r->>0)) x
    where e.kind = ${E4} order by e.slot, e.subject`;
  return rows.map((r) => ({ ...session(r, true), n: Number(r.n), play: Number(r.play), other: Number(r.other) }));
}
type Out4 = { big?: Record<string, 0 | 1> };
const rows4 = (x: { detail: E4Day; outcome: Out4 }): Array<Row4 & { id: string }> => x.detail.rows.flatMap((r) => { const big = x.outcome.big?.[r[0]]; return big === 0 || big === 1 ? [{ id: r[0], p: r[2], implied: r[3], big }] : []; });
const GROUPS: readonly Group4[] = ["stocks", "coins", "futures"];
/** The base rate stored with the frozen fit of a month. */
export function baseOf(g: Group4, month: string): number {
  const f = (g === "stocks" ? explosive4Stocks : explosive4Assets).groups.find((x) => x.group === g)?.frozen;
  if (!f || f.month !== month) throw new Error(`${g}: no stored base rate for the fit of ${month}`);
  return f.base;
}
/** Two records of one date are one session of the implied test: open while either is, closed only when both are. */
export function joined(all: readonly M4[]): M4[] {
  const by = new Map<string, M4[]>();
  for (const s of all) if (s.subject !== "futures") by.set(s.day, [...(by.get(s.day) ?? []), s]);
  return [...by.values()].map((xs) => {
    const on = xs.filter((x) => !x.late), live = on.length ? on : xs, graded = live.filter((x) => x.state === "graded");
    return { ...live[0], subject: live.map((x) => x.subject).join("+"), state: live.some((x) => x.state === "open") ? "open" : graded.length ? "graded" : "closed", late: !on.length, late0: xs.some((x) => x.late0), made: Math.min(...live.map((x) => x.made)), gradedAt: Math.min(...live.map((x) => x.gradedAt)), n: sum(graded.map((x) => x.n)), play: sum(graded.map((x) => x.play)), other: sum(graded.map((x) => x.other)) };
  });
}
function explosive4(sql: Sql, now: number, meta: () => Promise<M4[]>): OnceEntry[] {
  const load = (g: Group4, run: readonly M4[]) => settled<E4Day, Out4>(sql, E4, g, run.filter((x) => x.subject.split("+").includes(g)).map((x) => x.day));
  const groups = GROUPS.map((g) => entry<M4>(sql, now, {
    id: ids.explosive4, part: g, kinds: [E4], needs: rules.explosive4.rows[g], unit: `graded rows over ${rules.explosive4.sessions} sessions`, sessions: async () => (await meta()).filter((x) => x.subject === g), units: (s) => sum(s.map((x) => x.n)), enough: e4Enough(g),
    read: async (run) => {
      const got = await load(g, run), months = [...new Set(got.map((x) => x.detail.v))];
      if (months.length > 1) throw new Error(`${g}: more than one fit in the run (${months.join(", ")})`);
      const base = got.length ? baseOf(g, months[0]) : 0, days = got.map(rows4), r = e4Read(days, base);
      return { cell: e4Cell(g, days, base), also: { baseRate: base, meanChance: rd(r.meanChance, 5), rate: rd(r.rate, 5), sessionOf20261207: got.some((x) => x.day === "2026-12-07") ? "in the run" : "no record of it was written", note: "The base rate is that of every eligible stock, coin or future in the history. The stocks here were picked first because they already look unusual." } };
    },
  }));
  return [entry<M4>(sql, now, {
    id: ids.implied, kinds: [E4], needs: rules.implied.rows, unit: `graded rows with an implied chance, ${rules.implied.plays} of them plays, over ${rules.implied.sessions} sessions`, sessions: async () => joined(await meta()),
    units: (s) => sum(s.filter((x) => x.play && x.other).map((x) => x.play + x.other)), enough: impliedEnough,
    note: (_, run) => `${sum(run.filter((x) => x.other).map((x) => x.play))} plays; ${run.filter((x) => x.play && x.other).length} sessions hold both kinds`,
    read: async (run) => {
      const parts = await Promise.all((["stocks", "coins"] as const).map(async (g) => (await load(g, run)).map((x) => ({ day: x.day, rows: rows4(x).filter((r) => r.implied != null) }))));
      const by = new Map<string, Array<Row4 & { id: string }>>(run.map((x) => [x.day, []]));
      for (const x of parts.flat()) by.get(x.day)?.push(...x.rows);
      const days = [...by.values()], line = (xs: readonly Row4[]) => ({ rows: xs.length, ours: rd(xs.length ? sum(xs.map((x) => x.p)) / xs.length : null, 4), implied: rd(xs.length ? sum(xs.map((x) => x.implied!)) / xs.length : null, 4), moved: rd(xs.length ? sum(xs.map((x) => x.big)) / xs.length : null, 4) });
      const used = days.filter((d) => impliedD(d).d != null).flat(), play = (r: Row4) => isPlay(r.p, r.implied!);
      return { cell: impliedCell(days), also: { plays: line(used.filter(play)), others: line(used.filter((r) => !play(r))), stocks: line(parts[0].flatMap((x) => x.rows)), coins: line(parts[1].flatMap((x) => x.rows)) } };
    },
  }), ...groups];
}

// ---------------------------------------------------------------- the drivers ensemble
type DayE = { b: number; rows: Array<{ s: string; filled?: string[] }> };
type OutE = { gainBase: number; gainMom: number; ys: number[]; ps: number[] };
function ensemble(sql: Sql, now: number): OnceEntry {
  const kind = "drivers-day";
  return entry<S & { n: number }>(sql, now, {
    id: ids.ensemble, kinds: [kind], needs: rules.ensemble.sessions, unit: `counted sessions and ${rules.ensemble.rows} stock-sessions`, enough: ensembleEnough, units: (s) => s.filter((x) => x.n >= rules.ensemble.stocks).length,
    sessions: async () => (await sql<Meta & { n: number | null }>`select subject, slot, made_at, graded_at, graded_at is not null as graded, coalesce(jsonb_exists(outcome, 'gaveUp'), false) as closed, (outcome->>'n')::int as n from estimates where kind = ${kind} order by slot`).map((r) => ({ ...session(r, false), n: Number(r.n ?? 0) })),
    note: (_, run) => `${sum(run.filter((x) => x.n >= rules.ensemble.stocks).map((x) => x.n))} stock-sessions`,
    read: async (run) => {
      const got = await settled<DayE, OutE>(sql, kind, "drivers", run.map((x) => x.day)), day = (x: (typeof got)[number]) => ({ day: x.day, b: x.detail.b, gainBase: x.outcome.gainBase, gainMom: x.outcome.gainMom, ys: x.outcome.ys, ps: x.outcome.ps });
      const r = ensembleRead(got.map(day)), stocks = got.map((x) => x.detail.rows.length), apart = (xs: typeof got) => { const e = ensembleRead(xs.map(day), 0); return { base: shown(e.base), momentum: shown(e.mom) }; };
      return { cell: ensembleCell(r), also: { againstBase: shown(r.base), againstMomentum: shown(r.mom), drawsThatPass: rd(r.placebo, 3), stocksASession: { fewest: stocks.length ? Math.min(...stocks) : null, most: stocks.length ? Math.max(...stocks) : null }, filledFeaturesAStock: rd(sum(got.flatMap((x) => x.detail.rows.map((y) => y.filled?.length ?? 0))) / Math.max(1, sum(stocks)), 2), oldListing20261207: apart(got.filter((x) => x.day === "2026-12-07")), from20261209: apart(got.filter((x) => x.day >= "2026-12-09")) } };
    },
  });
}

// ---------------------------------------------------------------- the drivers readings
type MR = S & { keys: Record<string, Array<{ h: number; flagged: number }>> };
type OutR = { keys: Record<string, ReadingDay> };
function readings(sql: Sql, now: number): OnceEntry[] {
  const kind = "drivers-readings-day";
  const meta = once(async () => (await sql<Meta & { keys: unknown }>`
    select e.subject, e.slot, e.made_at, e.graded_at, e.graded_at is not null as graded, coalesce(jsonb_exists(e.outcome, 'gaveUp'), false) as closed,
      (select jsonb_object_agg(k.key, (select jsonb_agg(jsonb_build_object('h', x->'h', 'flagged', x->'flagged')) from jsonb_array_elements(k.value) x)) from jsonb_each(e.outcome->'keys') k) as keys
    from estimates e where e.kind = ${kind} order by e.slot`).map((r): MR => ({ ...session(r, true), keys: obj(r.keys) as MR["keys"] })));
  return LEANING.map((key) => {
    const hs = (s: MR) => ({ hs: s.keys[key] ?? [] });
    return entry<MR>(sql, now, {
      id: ids.readings, part: key, kinds: [kind], needs: rules.readings.sessions, unit: "counted sessions at both horizons", sessions: meta, enough: (run) => readingEnough(run.map(hs)),
      units: (s) => Math.min(...[5, 20].map((h) => s.filter((x) => (x.keys[key]?.find((y) => y.h === h)?.flagged ?? 0) >= rules.readings.flagged).length)),
      note: (all) => { const other = [...new Set(all.flatMap((x) => Object.keys(x.keys)))].filter((k) => !(LEANING as readonly string[]).includes(k)); return other.length ? `readings with no judge: ${other.join(", ")}` : ""; },
      read: async (run) => { const days = (await settled<unknown, OutR>(sql, kind, "drivers-readings", run.map((x) => x.day))).map((x) => x.outcome.keys?.[key] ?? []); return { cell: readingCell(days), also: { horizons: readingRead(days).map((x) => ({ h: x.h, flagged: x.flagged, word: x.word, ...shown(x.r) })) } }; },
    });
  });
}

// ---------------------------------------------------------------- the Under $10 count
type MU = S & { a: number; b: number };
function under10(sql: Sql, now: number): OnceEntry[] {
  const kind = "under10-setup-day";
  const meta = once(() => sql<Record<string, number | null> & { subject: string; slot: string; made_at: unknown; at20: unknown; at60: unknown; has20: boolean; has60: boolean }>`
    select subject, slot, made_at, outcome->'h20'->>'gradedAt' as at20, outcome->'h60'->>'gradedAt' as at60, coalesce(jsonb_exists(outcome, 'h20'), false) as has20, coalesce(jsonb_exists(outcome, 'h60'), false) as has60,
      (outcome->'h20'->'top'->>'n')::int as a20a, (outcome->'h20'->'rest'->>'n')::int as a20b, (outcome->'h20'->'avoid'->>'n')::int as b20a, (outcome->'h20'->'other'->>'n')::int as b20b, (outcome->'h60'->'top'->>'n')::int as a60a, (outcome->'h60'->'rest'->>'n')::int as a60b
    from estimates where kind = ${kind} and subject = 'wide' order by slot`);
  return (["a20", "a60", "b20"] as const).map((c) => entry<MU>(sql, now, {
    id: ids.under10, part: c, kinds: [kind], needs: rules.under10.sessions, unit: "sessions whose windows have closed", units: (s) => s.filter((x) => pairCounts(c, x.a, x.b)).length, enough: (run) => run.filter((x) => pairCounts(c, x.a, x.b)).length >= rules.under10.sessions,
    sessions: async () => (await meta()).map((r) => ({ ...session({ subject: r.subject, slot: r.slot, made_at: r.made_at, graded_at: c === "a60" ? r.at60 : r.at20, graded: c === "a60" ? r.has60 : r.has20, closed: false }, false), a: Number(r[`${c}a`] ?? 0), b: Number(r[`${c}b`] ?? 0) })),
    read: async (run) => {
      const got = await settled<SetupRec, SetupGrade>(sql, kind, "wide", run.map((x) => x.day));
      const pairs = got.map((x): Pair => (c === "a60" ? { a: x.outcome.h60!.top, b: x.outcome.h60!.rest } : c === "a20" ? { a: x.outcome.h20!.top, b: x.outcome.h20!.rest } : { a: x.outcome.h20!.avoid, b: x.outcome.h20!.other }));
      const r = setupRead(c, pairs, got.map((x) => ({ a: x.outcome.h20!.random, b: x.outcome.h20!.randomRest }))), part = (x: (typeof got)[number]) => (c === "a60" ? x.outcome.h60! : x.outcome.h20!);
      const eligible = got.map((x) => x.detail.rows.filter((y) => [...y[2]].filter((s) => s !== "u").length >= MIN_READ).length), all = got.flatMap((x) => x.detail.rows);
      const top = got.flatMap((x) => { const close = new Map(x.detail.rows.map((y) => [y[0], y[1]])); return armGroups(x.detail).top.map((s) => close.get(s)!); });
      return { cell: setupCell(r), also: { groups: r.groups, eligibleASession: rd(sum(eligible) / Math.max(1, got.length), 1), partsRead: Object.fromEntries(["business", "dilution", "trend", "squeeze", "report", "insider"].map((k, i) => [k, rd(all.filter((y) => y[2][i] !== "u").length / Math.max(1, all.length), 3)])), stoppedEarly: sum(got.map((x) => part(x).stopped)), unlabelled: sum(got.map((x) => part(x).unlabelled)), topUnder2: rd(top.filter((p) => p < 2).length / Math.max(1, top.length), 3), chance: r.chance ? shown(r.chance) : "the entry has a check on chance at 20 sessions of the count only" } };
    },
  }));
}

// ---------------------------------------------------------------- the top lists, and a report inside the window
/** A session of these two takes its labels from explosive4's stock record; where that one closed without prices, this one never gets any. */
const today = async (sql: Sql, kind: string): Promise<S[]> => (await sql<Meta>`
  select e.subject, e.slot, e.made_at, e.graded_at, e.graded_at is not null as graded, e.graded_at is null and exists (select 1 from estimates x where x.kind = ${E4} and x.subject = 'stocks' and x.slot = e.slot and jsonb_exists(x.outcome, 'noPrice')) as closed
  from estimates e where e.kind = ${kind} and e.subject = 'stocks' order by e.slot`).map((r) => session(r, false));
const graded60 = (run: readonly unknown[]) => run.length >= rules.top10.sessions;
function topLists(sql: Sql, now: number): OnceEntry {
  const kind = "explosive-top-day";
  return entry<S>(sql, now, {
    id: ids.top10, kinds: [kind], needs: rules.top10.sessions, unit: "graded sessions", sessions: () => today(sql, kind), units: (s) => s.length, enough: graded60,
    read: async (run) => {
      const got = await settled<TopRec, TopGrade>(sql, kind, "stocks", run.map((x) => x.day)), r = topRead(got.map((x) => ({ scored: x.detail.n, ...x.outcome }))), avg = (f: (x: (typeof got)[number]) => number | null) => { const xs = got.map(f).filter((x): x is number => x != null); return rd(xs.length ? sum(xs) / xs.length : null, 4); };
      const list = (k: "model10" | "swings10" | "random10" | "model50" | "swings50" | "all") => { const n = sum(got.map((x) => x.outcome[k].n)); return { names: n, moved: rd(n ? sum(got.map((x) => x.outcome[k].big)) / n : null, 4), largestMove: avg((x) => x.outcome[k].meanMax) }; };
      return { cell: topCell(r), also: { top10: shown(r.ten.r), top50: shown(r.fifty.r), againstRandom: shown(r.chance), lists: Object.fromEntries((["model10", "swings10", "random10", "model50", "swings50", "all"] as const).map((k) => [k, list(k)])), shared: avg((x) => x.detail.shared10), under10: { model: avg((x) => x.detail.under10.model), swings: avg((x) => x.detail.under10.swings) }, under2: { model: avg((x) => x.detail.under2.model), swings: avg((x) => x.detail.under2.swings) }, unlabelled: sum(got.map((x) => x.outcome.unlabelled)) } };
    },
  });
}
function spark(sql: Sql, now: number): OnceEntry {
  const kind = "explosive-spark-day";
  return entry<S>(sql, now, {
    id: ids.spark, kinds: [kind], needs: rules.spark.sessions, unit: "graded sessions", sessions: () => today(sql, kind), units: (s) => s.length, enough: graded60,
    read: async (run) => {
      const got = await settled<SparkRec, SparkGrade>(sql, kind, "stocks", run.map((x) => x.day)), r = sparkRead(got.map((x) => ({ d: num(x.outcome.d), big: x.outcome.with.big + x.outcome.without.big, names: x.outcome.with.n + x.outcome.without.n })));
      const group = (k: "with" | "without") => { const g = got.map((x) => x.outcome[k]), n = sum(g.map((x) => x.n)); return { names: n, big: sum(g.map((x) => x.big)), moved: rd(n ? sum(g.map((x) => x.big)) / n : null, 4), meanChance: rd(n ? sum(g.map((x) => (x.meanP ?? 0) * x.n)) / n : null, 4) }; };
      return { cell: sparkCell(r), also: { counting: r.r.n, withReport: group("with"), withoutReport: group("without"), othersWithReport: { names: sum(got.map((x) => x.detail.restWithReport)), moved: "not known: only their count was stored" }, unlabelled: sum(got.map((x) => x.outcome.unlabelled)) } };
    },
  });
}

export const algo23Judges = (sql: Sql, now: number): OnceEntry[] => [...explosive4(sql, now, once(() => meta4(sql))), ensemble(sql, now), ...readings(sql, now), ...under10(sql, now), topLists(sql, now), spark(sql, now)];
