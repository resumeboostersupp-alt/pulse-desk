// audit38: the judge of 2026-12-08-s4-nbm-percentiles, read once on 2027-06-30 by /api/jobs?mode=looks. Two programs
// (percentiles.ts); where they part nothing is kept. Before the day only counts are read: whether a day has its official
// report, never what it said. Store only, and no price is read at any time.
//
// The entry marks by the Weather Service's own climate report. That reader has been refused since 2026-12-22, so those
// days wait; `ACIS_COUNTS` stays false until a register entry, accepted by the owner, lets the second record of the same
// station readings (ACIS) stand in. Until then the counts say how many days it would fill, and nothing else.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { num, once } from "../algo11/eight.server.ts";
import type { KeptOnce, OnceEntry } from "../algo11/once.server.ts";
import { algo11Params } from "../algo11/params.ts";
import { keptLook, type Counts } from "../algo7/looks.server.ts";
import { r6, same } from "../audit36/sums.ts";
import { baselineOf, PAIR, type KeptRow } from "../audit37/blend-days.ts";
import { CITIES } from "../card13/wx.ts";
import { MORE_CITIES } from "../src7/params.ts";
import { ladderOf, PCT, percentileAgain, percentileAlso, percentileRead, SIBLINGS, type Case, type Range, type Three } from "./percentiles.ts";

export const ACIS_COUNTS = false;
/** No bulletin of both kinds was kept for a day before this one (2026-12-31-audit37-blend-own-figure-kept-daily). */
const FROM = "2027-01-01";
type Kind = "high" | "low";
/** The exchange's series a station: the seven of the nine with a question on their day. None is listed for LaGuardia and O'Hare. */
const SERIES: Record<Kind, Record<string, string>> = {
  high: Object.fromEntries(CITIES.map((c) => [c.series, c.station])),
  low: { ...Object.fromEntries(MORE_CITIES.filter((c) => c[3] === "low").map((c) => [c[0], c[5]])), KXLOWTNYC: "KNYC" },
};
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const keyOf = (station: string, day: string) => `${station}|${day}`;
const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
type Forecast = { station: string; day: string; p: Three; base: Case["base"] };
type Said = { days: Forecast[]; /** station-days with the percentiles, and with the blend's own figure */ percentiles: number; own: number; noPair: number };

/** Each station-day with both halves, as the amendment pairs them. */
async function forecasts(sql: Sql, kind: Kind): Promise<Said> {
  const stations = Object.values(SERIES[kind]), q = ["p10", "p50", "p90"] as const, ids = stations.flatMap((s) => [...q.map((x) => `nbp:${s}:${kind}-${x}-d1-1d`), `nbs:${s}:${kind}-txn-d1-1d`, `nbs:${s}:${kind}-xnd-d1-1d`, `nbs:${s}:cycle-d1-1d`]);
  const rows = await sql<{ id: string; day: string; known: number; revision: number; value: number | null }>`select series_id as id, period_start::text as day, extract(epoch from known_at)::float8 * 1000 as known, revision, value from observations where series_id = any(${ids}::text[]) and period_start >= ${FROM}::date and period_start <= ${PCT.through}::date`;
  const by = new Map<string, KeptRow[]>();
  for (const r of rows) { const k = keyOf(r.id.split(":")[1]!, r.day), x: KeptRow = { seriesId: r.id, knownAt: new Date(Number(r.known)).toISOString(), revision: Number(r.revision), value: r.value == null ? null : Number(r.value) }; const v = by.get(k); if (v) v.push(x); else by.set(k, [x]); }
  const out: Said = { days: [], percentiles: 0, own: 0, noPair: 0 };
  for (const [k, mine] of by) {
    const [station, day] = k.split("|") as [string, string], cut = Date.parse(`${dayBefore(day)}T${PAIR.percentilesAt}`);
    const p = q.map((x) => mine.filter((r) => r.seriesId === `nbp:${station}:${kind}-${x}-d1-1d` && Date.parse(r.knownAt) <= cut).sort((a, b) => b.revision - a.revision)[0]?.value ?? null);
    const has = p.every((x): x is number => x != null) && p[0]! <= p[1]! && p[1]! <= p[2]!, base = baselineOf(mine, station, kind);
    if (has) out.percentiles++;
    if (base) out.own++;
    if (has && base) out.days.push({ station, day, p: p as unknown as Three, base }); else out.noPair++;
  }
  return out;
}

/** The whole set of the exchange's ranges by station-day, from the names of the questions the site wrote down. No price, no result. */
async function ladders(sql: Sql, kind: Kind): Promise<Map<string, Range[]>> {
  const series = Object.keys(SERIES[kind]);
  const names = await sql<{ id: string }>`select distinct subject as id from estimates where kind in ('crowd', 'wx-more', 'wx-sday') and split_part(subject, '-', 1) = any(${series}::text[]) and made_at >= ${dayBefore(FROM)}::timestamptz
    union select g->>'id' from weather_chances c cross join lateral jsonb_array_elements(c.ranges) g where c.day >= ${FROM}::date and c.day <= ${PCT.through}::date and split_part(g->>'id', '-', 1) = any(${series}::text[])`;
  const by = new Map<string, string[]>();
  for (const { id } of names) {
    const m = /^([A-Z]+)-(\d\d)([A-Z]{3})(\d\d)-/.exec(id), month = m ? MONTHS.indexOf(m[3]!) + 1 : 0;
    if (!m || !month) continue;
    const k = keyOf(SERIES[kind][m[1]!]!, `20${m[2]}-${String(month).padStart(2, "0")}-${m[4]}`);
    by.set(k, [...(by.get(k) ?? []), id]);
  }
  return new Map([...by].flatMap(([k, ids]) => { const l = ladderOf(ids); return l ? [[k, l] as const] : []; }));
}

/** The days with a final climate report of the kind asked, and those only the second record holds. Not what they say. */
async function reported(sql: Sql, kind: Kind): Promise<{ report: Set<string>; second: Set<string> }> {
  const there = `${kind} is not null`, rows = async (q: string) => new Set((await sql.query<{ k: string }>(q, [FROM, PCT.through])).map((r) => r.k));
  const report = await rows(`select station || '|' || day::text as k from climate_reports where source = 'cli' and final and ${there} and day >= $1::date and day <= $2::date`);
  return { report, second: await rows(`select station || '|' || day::text as k from climate_acis where high is not null and low is not null and day >= $1::date and day <= $2::date`) };
}
/** What the official report says. Only an open look asks. */
async function readings(sql: Sql, kind: Kind, acis: boolean): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const { storedAcisRows } = await import("../bp11/correction.server.ts");
  if (acis) for (const station of new Set(Object.values(SERIES[kind]))) for (const r of await storedAcisRows(sql, station, FROM)) if (r[kind] != null) out.set(keyOf(station, r.day), r[kind]!);
  for (const r of await sql.query<{ k: string; v: number }>(`select station || '|' || day::text as k, ${kind} as v from climate_reports where source = 'cli' and final and ${kind} is not null and day >= $1::date and day <= $2::date`, [FROM, PCT.through])) out.set(r.k, Number(r.v));
  return out;
}
/** Our own forecast for the evening before, as the page moves it by its recent miss; kept for the highs of the seven cities. */
async function ownForecasts(sql: Sql): Promise<Map<string, { f: number; sd: number }>> {
  const rows = await sql<{ k: string; f: number; sd: number }>`select station || '|' || day::text as k, plain_middle::float8 as f, plain_width::float8 as sd from weather_chances where day >= ${FROM}::date and day <= ${PCT.through}::date`;
  return new Map(rows.filter((r) => Number(r.sd) > 0).map((r) => [r.k, { f: Number(r.f), sd: Number(r.sd) }]));
}

async function casesOf(sql: Sql, kind: Kind, acis: boolean): Promise<{ cases: Case[]; leftOut: Record<string, number> }> {
  const [said, ranges, read, own] = [await forecasts(sql, kind), await ladders(sql, kind), await readings(sql, kind, acis), kind === "high" ? await ownForecasts(sql) : new Map<string, { f: number; sd: number }>()];
  const leftOut = { "one of the two forecasts was not kept": said.noPair, "not all ranges of the day are stored": 0, "no official report": 0 }, cases: Case[] = [];
  for (const d of said.days) {
    const k = keyOf(d.station, d.day), r = ranges.get(k), reading = read.get(k);
    if (!r) leftOut["not all ranges of the day are stored"]++; else if (reading == null) leftOut["no official report"]++;
    else cases.push({ ...d, ranges: r, reading, own: own.get(k) ?? null });
  }
  return { cases, leftOut };
}
const rounded = <T,>(x: T): T => (typeof x === "number" ? r6(x) : Array.isArray(x) ? x.map(rounded) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rounded(v)])) : x) as T;

export function percentileJudge(sql: Sql, opts: { second?: typeof percentileAgain; acis?: boolean } = {}): OnceEntry[] {
  const acis = opts.acis ?? ACIS_COUNTS, second = opts.second ?? percentileAgain, highs = once(() => casesOf(sql, "high", acis));
  /** The family's other five: the p of one already read at its own look with enough rows, else 1. */
  const others = once(() => Promise.all(SIBLINGS.map(async (id) => { const c = (await keptLook<KeptOnce>(sql, `${algo11Params.keyPrefix}${id}:0`))?.cell; return c?.enough ? (num(c.p) ?? 1) : 1; })));
  const read = async (cases: readonly Case[]) => { const o = await others(), a = percentileRead(cases, o); same(a, second(cases, o)); return a; };
  const main = once(async () => read((await highs()).cases));
  return [{
    id: PCT.id, date: PCT.on, bar: "own",
    counts: async (): Promise<Counts> => {
      const said = await forecasts(sql, "high"), ranges = await ladders(sql, "high"), { report, second: other } = await reported(sql, "high");
      const whole = said.days.filter((d) => ranges.has(keyOf(d.station, d.day))), done = whole.filter((d) => (acis && other.has(keyOf(d.station, d.day))) || report.has(keyOf(d.station, d.day)));
      const fill = whole.filter((d) => !report.has(keyOf(d.station, d.day)) && other.has(keyOf(d.station, d.day))).length;
      return {
        units: said.days.length, graded: done.length, dueDays: new Set(done.map((d) => d.day)).size,
        note: `units are station-days with both forecasts (${said.percentiles} hold the percentiles, ${said.own} the blend's own figure); ${whole.length} of them have all of the exchange's ranges; graded has the official report too; ${fill} without it are in the second record, which ${acis ? "counts" : "does not count"}. Needs ${PCT.half} in each half`,
      };
    },
    cell: async () => {
      const r = await main();
      return { rows: r.rows, dueDays: r.days, meanD: r6(r.mean), t: r6(r.t, 3), z: null, halves: r.halves.map((h) => r6(h.mean)), p: r.p, enough: r.halves.every((h) => h.rows >= PCT.half), barsOk: r.verdict === "PASSES", own: { verdict: r.verdict } };
    },
    also: async () => {
      const h = await highs(), low = await casesOf(sql, "low", acis), r = await main(), l = await read(low.cases);
      const line = (x: typeof r) => ({ stationDays: x.rows, days: x.days, mean: x.mean, t: x.t, halves: x.halves, adjustedP: x.adjusted, placebo: x.placebo.share });
      return rounded({
        note: "no verdict but the highs'. Above 0 = the percentiles were closer, summed over a day's ranges; no price is used. The shuffle check keeps a station's own median, so it can call a real gain void",
        read: line(r), leftOut: h.leftOut, ...percentileAlso(h.cases), lows: { ...line(l), leftOut: low.leftOut, band: percentileAlso(low.cases).band },
        beforeTheReaderWasMended: "none: no day before 2027 holds the blend's own figure, so every day here is after 2026-12-27",
      });
    },
  }];
}
/** For the test: the series read, by kind. */
export const seriesOf = (kind: Kind): Readonly<Record<string, string>> => SERIES[kind];
