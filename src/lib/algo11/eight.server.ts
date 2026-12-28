// algo11: the judges of the eight entries that had none (2027-01-18 to 03-31), each as its frozen entry says. Before the
// day only counts are read: whether a contract is graded, never how. The settlement is selected in one place each, under
// `settled`, and only when a look is open (algo7's readLooks, algo11's readOnce). Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { readBoard } from "../algo1/engine.server.ts";
import { scoredRows, subOf } from "../algo1/scan.ts";
import { learningRule as R } from "../algo2/params.ts";
import { closes, subOfTicker, units, type ClvContract, type ClvInputRow } from "../algo3/clv.ts";
import { clvRule } from "../algo3/params.ts";
import { closesV2, type ClvContract2 } from "../algo4/clv2.ts";
import { calibrationFor, forwardCoverage, unitsOf, type StoredQ } from "../algo4/conformal.ts";
import { readPriceRows } from "../algo4/engine.server.ts";
import { clv2Rule, conformalRule, coverageRule as C } from "../algo4/params.ts";
import type { Cell } from "../algo7/looks.ts";
import type { Counts, LookEntry } from "../algo7/looks.server.ts";
import { firstRowCell } from "../algo8/looks.ts";
import { score } from "../bp2/scoreboard.ts";
import { feesCell, ownFees, type Flagged } from "../bp13/own-fees.ts";
import { src7Params } from "../src7/params.ts";
import { clvCell, onceCell, rd, seqCell, type OnceCell } from "./cells.ts";
import type { OnceEntry } from "./once.server.ts";
import { bars, seqEntries as S } from "./params.ts";

type Num = number | null;
export const num = (v: unknown): Num => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const obj = (v: unknown) => ((typeof v === "string" ? JSON.parse(v) : v) ?? {}) as Record<string, unknown>;
export const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()); };
const DAY = 86_400_000;
const dayOf = (v: unknown) => new Date(v as string).toISOString().slice(0, 10);
const inside = (p: Num): p is number => p != null && p > 0 && p < 1;
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const tally = (xs: readonly string[]) => { const out: Record<string, number> = {}; for (const x of xs) out[x] = (out[x] ?? 0) + 1; return out; };
/** `said` against `other` on the same rows: miss scores, the gap with its day-clustered interval, log loss, the Murphy split. */
export function versus<T extends { t: string; day: string; y: 0 | 1 }>(rows: readonly T[], said: (r: T) => Num, other: (r: T) => Num) {
  const s = score(rows.flatMap((r) => { const [o, p] = [said(r), other(r)]; return o == null || p == null ? [] : [{ t: r.t, day: r.day, y: r.y, o, p, hl: null }]; }));
  return s && { n: s.n, days: s.days, brier: s.brierOurs, otherBrier: s.brierPrice, gap: s.gap, ci95: s.ci95, t: s.t, logLoss: s.llOurs, otherLogLoss: s.llPrice, reliability: s.relOurs, otherReliability: s.relPrice, resolution: s.resOurs, otherResolution: s.resPrice };
}
export const groupBy = <T, V>(rows: readonly T[], of: (r: T) => string, make: (rows: T[]) => V): Record<string, V> => Object.fromEntries([...new Set(rows.map(of))].sort().map((k) => [k, make(rows.filter((r) => of(r) === k))]));

export type EightCounts = Counts & { firstDue?: string | null; silent?: Record<string, number>; otherReading?: number; quoted?: number };
const countsOf = (rows: ReadonlyArray<{ day: string; done: boolean }>, more: Partial<EightCounts> = {}): EightCounts => {
  const days = [...new Set(rows.filter((r) => r.done).map((r) => r.day))].sort();
  return { units: rows.length, graded: rows.filter((r) => r.done).length, dueDays: days.length, firstDue: days[0] ?? null, ...more };
};

// ---------------------------------------------------------------- 01-18: nine more Weather stations
type More = { t: string; day: string; done: boolean; y: 0 | 1 | null; price: Num; ours: Num; nbm: Num; series: string; station: string; kind: string; why: string };
async function moreRows(sql: Sql, settled: boolean): Promise<More[]> {
  const rows = await sql.query<Record<string, unknown>>(
    `select distinct on (subject) subject as t, due_at as due, quoted::float8 as price, detail->'ours' as ours, detail->'oursNbm' as nbm, detail->>'series' as series, detail->>'station' as station, detail->>'kind' as kind, detail->>'oursNbmWhy' as why, hit is not null as done${settled ? ", hit" : ""}
     from estimates where kind = $1 order by subject, made_at`, [src7Params.more.kind]);
  return rows.map((r) => ({ t: String(r.t), day: dayOf(r.due), done: r.done === true, y: settled && typeof r.hit === "boolean" ? (r.hit ? 1 : 0) : null, price: num(r.price), ours: num(r.ours), nbm: num(r.nbm), series: String(r.series ?? ""), station: String(r.station ?? ""), kind: String(r.kind ?? ""), why: String(r.why ?? "no reason stored") }));
}
const moreUnit = (r: More) => r.ours != null && r.nbm != null && inside(r.price);
type Settled<T> = T & { y: 0 | 1 };
const settledOf = <T extends { y: 0 | 1 | null }>(rows: readonly T[], unit: (r: T) => boolean) => rows.filter((r): r is Settled<T> => r.y != null && unit(r));
export function moreCell(rows: readonly More[]): Cell {
  return firstRowCell(settledOf(rows, moreUnit).map((r) => ({ due: r.day, base: r.ours!, said: r.nbm!, y: r.y })), S.src7.sequential.minRows);
}
/** bp12's two stations: they joined the cell late, so every look also says what they do to it. */
const LATE = ["KDEN", "KPHL"];
function moreAlso(rows: readonly More[]) {
  const mine = settledOf(rows, moreUnit), any = settledOf(rows, (r) => r.ours != null && inside(r.price));
  const [ours, nbm, price] = [(r: More) => r.ours, (r: More) => r.nbm, (r: More) => r.price];
  const part = (keep: (r: More) => boolean) => { const c = moreCell(rows.filter(keep)); return { rows: c.rows, days: c.dueDays, meanD: c.meanD, z: c.z }; };
  const silent = (keep: (r: More) => boolean) => tally(rows.filter((r) => keep(r) && r.nbm == null).map((r) => r.why));
  return {
    note: "no verdict; a gap under 0 = the first named has the smaller miss. Nothing is placed or sized",
    oursAgainstPrice: versus(mine, ours, price), blendAgainstPrice: versus(mine, nbm, price),
    everyRowOursAgainstPrice: { all: versus(any, ours, price), byStation: groupBy(any, (r) => r.station, (x) => versus(x, ours, price)), byKind: groupBy(any, (r) => r.kind, (x) => versus(x, ours, price)) },
    withoutDenverAndPhiladelphia: part((r) => !LATE.includes(r.station)), alone: Object.fromEntries(LATE.map((s) => [s, { ...part((r) => r.station === s), silent: silent((r) => r.station === s) }])),
    silent: silent(() => true),
  };
}
async function moreOtherReading(sql: Sql): Promise<number> {
  const [r] = await sql<{ n: number }>`select count(distinct subject)::int as n from estimates where kind = ${src7Params.more.kind} and jsonb_typeof(detail->'ours') = 'number' and jsonb_typeof(detail->'oursNbm') = 'number' and quoted > 0 and quoted < 1 and hit is not null`;
  return Number(r?.n ?? 0);
}

// ---------------------------------------------------------------- 01-20, 01-27, 01-30: the closing price
/** Prices only: the crowd rows of both groups, and any row that names its game's kickoff. */
async function crowdPrices(sql: Sql): Promise<ClvInputRow[]> {
  const rows = await sql<{ subject: string; made: string; due: string; quoted: unknown; group: string | null; ours: unknown; kickoffAt: string | null }>`
    select subject, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due, quoted::float8 as quoted,
      detail->>'group' as "group", detail->'ours' as ours, detail->>'kickoffAt' as "kickoffAt"
    from estimates where kind = 'crowd' and (detail->>'group' in ('Weather', 'Props') or detail ? 'kickoffAt') order by made_at, id`;
  return rows.map((r) => ({ ...r, quoted: num(r.quoted), ours: num(r.ours) }));
}
/** Each contract's first crowd row: graded or not, and how only when `settled`. */
async function firstGrades(sql: Sql, settled: boolean): Promise<Map<string, 0 | 1 | null>> {
  const rows = await sql.query<{ t: string; done: boolean; hit?: boolean | null }>(`select t, done${settled ? ", hit" : ""} from (select distinct on (subject) subject as t, hit is not null as done${settled ? ", hit" : ""} from estimates where kind = 'crowd' and detail->>'group' in ('Weather', 'Props') order by subject, made_at) x where done`);
  return new Map(rows.map((r) => [r.t, settled ? (r.hit ? 1 : 0) : null]));
}
type Clv = ClvContract | ClvContract2;
const forward = (cs: readonly Clv[], group: string, from: string, now: number) => {
  const by = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`) - 2 * DAY;
  return cs.filter((c) => c.group === group && c.made >= from && Date.parse(c.due) < by && c.clvOurs != null && c.ours != null);
};
/** Units with an answer still possible: enough graded contracts, and a price that moved for or against us on average. */
function clvCounts(cs: readonly Clv[], graded: ReadonlyMap<string, unknown>, minRows: number): EightCounts {
  const by = new Map<string, Clv[]>();
  for (const c of cs) by.set(`${c.sub}|${c.day}`, [...(by.get(`${c.sub}|${c.day}`) ?? []), c]);
  let flat = 0;
  const rows = [...by.values()].flatMap((all) => {
    const done = all.filter((c) => graded.has(c.subject));
    if (all.length < minRows) return [];
    if (done.length >= minRows && Math.abs(mean(done.map((c) => c.clvOurs!))!) < 1e-9) { flat++; return []; }
    return [{ day: all[0].day, done: done.length >= minRows }];
  });
  return countsOf(rows, { otherReading: rows.filter((r) => r.done).length + flat, note: `${flat} units left out: the price did not move for or against us` });
}
function clvAlso(cs: readonly Clv[], cell: ReturnType<typeof clvCell>, more: Record<string, unknown> = {}) {
  const moved = (xs: readonly Clv[]) => ({ contracts: xs.length, meanClv: rd(mean(xs.map((c) => c.clvOurs!))), moved: rd(mean(xs.map((c) => (c.close !== c.open ? 1 : 0))), 3) });
  return { note: "no verdict; CLV above 0 = the price moved toward our chance", agreement: cell.agree, units: cell.rows + cell.ties, ties: cell.ties, all: moved(cs), byCell: groupBy(cs, (c) => c.sub, moved), ...more };
}
type ClvJudge = { entry: { id: string; registered: string; sequential: { minRows: number } }; group: string; from: string; minUnitRows: number; contracts: () => Promise<Clv[]>; more?: (cs: Clv[], graded: ReadonlyMap<string, 0 | 1>) => Promise<Record<string, unknown>> };
const yesNo = (m: ReadonlyMap<string, 0 | 1 | null>) => new Map([...m].filter((x): x is [string, 0 | 1] => x[1] != null));
function clvJudge(j: ClvJudge, now: number, done: () => Promise<Map<string, 0 | 1 | null>>, settled: () => Promise<Map<string, 0 | 1 | null>>): LookEntry {
  const mine = once(async () => forward(await j.contracts(), j.group, j.from, now));
  const read = (cs: readonly Clv[], graded: ReadonlyMap<string, 0 | 1>) => clvCell(units([...cs], graded, j.group, j.minUnitRows), j.entry.sequential.minRows, bars.clvAgree);
  return {
    entry: j.entry,
    counts: async () => clvCounts(await mine(), await done(), j.minUnitRows),
    cell: async () => { const { rows, dueDays, meanD, t, z, halves, barsOk } = read(await mine(), yesNo(await settled())); return { rows, dueDays, meanD, t, z, halves, barsOk }; },
    also: async () => { const [cs, g] = [await mine(), yesNo(await settled())]; return clvAlso(cs, read(cs, g), j.more ? await j.more(cs, g) : {}); },
  };
}

// ---------------------------------------------------------------- 02-17, 03-31: our own chance after fees
type Flag = { t: string; day: string; done: boolean; y: 0 | 1 | null; side: "yes" | "no"; cost: number; bid: number; ask: number; ours: Num; kind: string };
const FEE_ROWS = `((kind = 'crowd' and detail->>'group' = $1) or (kind = $2 and $1 = 'Weather')) and made_at < due_at`;
/** Exported for buys14: the results since a pass are read by the judge's own statement. */
export async function flags(sql: Sql, group: "Props" | "Weather", settled: boolean): Promise<Flag[]> {
  const rows = await sql.query<Record<string, unknown>>(
    `select distinct on (subject) subject as t, kind, due_at as due, detail->>'feesSide' as side, detail->'feesCost' as cost, detail->'bid' as bid, detail->'ask' as ask, detail->'ours' as ours, hit is not null as done${settled ? ", hit" : ""}
     from estimates where ${FEE_ROWS} and detail->>'feesSide' in ('yes', 'no') and jsonb_typeof(detail->'feesCost') = 'number' order by subject, made_at`, [group, src7Params.more.kind]);
  return rows.map((r) => ({ t: String(r.t), day: dayOf(r.due), done: r.done === true, y: settled && typeof r.hit === "boolean" ? (r.hit ? 1 : 0) : null, side: r.side as "yes" | "no", cost: num(r.cost)!, bid: num(r.bid)!, ask: num(r.ask)!, ours: num(r.ours), kind: String(r.kind) }));
}
/** Rows holding a quote, and of them those flagged: every row, not one a contract. */
async function quotes(sql: Sql, group: "Props" | "Weather") {
  const [r] = await sql.query<{ n: number; f: number }>(`select count(*)::int as n, (count(*) filter (where detail ? 'feesSide'))::int as f from estimates where ${FEE_ROWS} and jsonb_typeof(detail->'bid') = 'number' and jsonb_typeof(detail->'ask') = 'number'`, [group, src7Params.more.kind]);
  return { rows: Number(r?.n ?? 0), flagged: Number(r?.f ?? 0) };
}
const bought = (r: Settled<Flag>, cost = r.cost): Flagged => ({ day: r.day, side: r.side, cost, yes: r.y === 1 });
export function feesLook(rows: readonly Flag[], minRows: number, minDays: number): Cell {
  return seqCell(settledOf(rows, () => true).map((r) => ({ day: r.day, d: ((r.side === "yes") === (r.y === 1) ? 1 : 0) - r.cost })), minRows, minDays);
}
async function feesAlso(sql: Sql, group: "Props" | "Weather", rows: readonly Flag[]) {
  const mine = settledOf(rows, () => true), q = await quotes(sql, group);
  const cell = (xs: Flagged[]) => { const c = feesCell(xs); return { flags: c.flags, days: c.days, mean: rd(c.mean, 4), t: rd(c.t, 3), won: rd(c.won, 3), cost: rd(c.costMean, 3) }; };
  const by = (of: (r: Settled<Flag>) => string) => groupBy(mine, of, (xs) => cell(xs.map((r) => bought(r))));
  return {
    note: "no verdict; dollars a share after the fee", rowsWithAQuote: q.rows, rowsFlagged: q.flagged, flagShare: q.rows ? rd(q.flagged / q.rows, 3) : null,
    meanGap: rd(mean(mine.flatMap((r) => (r.ours == null ? [] : [r.side === "yes" ? r.ours - r.ask : r.bid - r.ours]))), 3),
    bySide: by((r) => r.side), byKind: by((r) => r.kind), byCell: by((r) => subOfTicker(group, r.t)),
    atTheMiddleNoFee: cell(mine.map((r) => { const m = (r.bid + r.ask) / 2; return bought(r, r.side === "yes" ? m : 1 - m); })),
  };
}

// ---------------------------------------------------------------- 02-20: the learning rule
type Blend = { t: string; g: string; day: string; done: boolean; y: 0 | 1 | null; price: Num; ours: number; blend: number };
/** First crowd rows with a stored blend, made at or after the group's first stored update. */
async function blends(sql: Sql, settled: boolean): Promise<Blend[]> {
  const rows = await sql.query<Record<string, unknown>>(
    `select f.t, f.g, f.due, f.price, f.done, b.ours::float8 as ours, b.blend::float8 as blend${settled ? ", f.hit" : ""} from (
       select distinct on (subject) subject as t, detail->>'group' as g, made_at, due_at as due, quoted::float8 as price, hit is not null as done${settled ? ", hit" : ""} from estimates where kind = 'crowd' order by subject, made_at) f
     join algo_rule_blend b on b.subject = f.t and b.version = $1 and b.grp = f.g
     join (select grp, min(at) as at from algo_rule_weights where version = $1 group by grp) u on u.grp = f.g
     where f.made_at >= u.at and f.made_at >= $2::timestamptz and f.due < $3::timestamptz`, [R.version, R.blendFrom, bars.rule.dueBefore]);
  return rows.map((r) => ({ t: String(r.t), g: String(r.g), day: dayOf(r.due), done: r.done === true, y: settled && typeof r.hit === "boolean" ? (r.hit ? 1 : 0) : null, price: num(r.price), ours: Number(r.ours), blend: Number(r.blend) }));
}
export const ruleCell = (rows: readonly Blend[], g: "Props" | "Weather"): OnceCell =>
  onceCell(settledOf(rows, (r) => r.g === g).map((r) => ({ day: r.day, d: (r.ours - r.y) ** 2 - (r.blend - r.y) ** 2 })), { ...bars.rule[g], t: 2 });
async function ruleAlso(sql: Sql, rows: readonly Blend[], g: string) {
  const mine = settledOf(rows, (r) => r.g === g);
  const path = await sql<{ night: string; weights: unknown }>`select night::text as night, weights from algo_rule_weights where version = ${R.version} and grp = ${g} order by night`;
  return {
    note: "no verdict; a gap under 0 = the blend has the smaller miss", againstPrice: versus(mine, (r) => r.blend, (r) => r.price), againstOurs: versus(mine, (r) => r.blend, (r) => r.ours),
    differs: rd(mean(mine.map((r) => (Math.abs(r.blend - r.ours) >= bars.rule.differs - 1e-12 ? 1 : 0))), 3), members: R.members,
    weights: path.map((p) => [p.night, (typeof p.weights === "string" ? (JSON.parse(p.weights) as number[]) : (p.weights as number[])).map((w) => rd(w, 3))]),
  };
}

// ---------------------------------------------------------------- 03-03: the 80% range
async function rangeCounts(sql: Sql): Promise<EightCounts> {
  const rows = await sql<{ t: string; due: string; done: boolean; price: number | null; ours: unknown }>`select distinct on (subject) subject as t, due_at as due, hit is not null as done, quoted::float8 as price, detail->'ours' as ours from estimates where kind = 'crowd' and detail->>'group' = 'Weather' order by subject, made_at`;
  const by = new Map<string, number>();
  for (const r of rows) if (r.done && inside(num(r.price)) && num(r.ours) != null) { const k = `${subOf({ g: "Weather", t: r.t })}|${dayOf(r.due)}`; by.set(k, (by.get(k) ?? 0) + 1); }
  const nights = (await sql<{ night: string }>`select night::text as night from algo_nightly where (summary -> 'algo4' -> 'conformal' -> 'tonight') is not null order by night`).map((r) => r.night);
  const mine = [...by].filter(([k, n]) => { const day = k.split("|")[1]; return n >= conformalRule.minUnitRows[C.group] && day >= C.dueFrom && day <= C.dueTo; }).map(([k]) => ({ day: k.split("|")[1], done: true }));
  const covered = mine.filter((u) => nights.some((n) => n < u.day));
  return countsOf(covered, { note: `${nights.length} nights stored; ${mine.length - covered.length} station-days have none before them` });
}
async function storedNights(sql: Sql): Promise<Map<string, StoredQ[]>> {
  const rows = await sql<{ night: string; q: unknown }>`select night::text as night, summary -> 'algo4' -> 'conformal' -> 'tonight' as q from algo_nightly where (summary -> 'algo4' -> 'conformal' -> 'tonight') is not null`;
  return new Map(rows.map((r) => [r.night, (typeof r.q === "string" ? JSON.parse(r.q) : r.q) as StoredQ[]]));
}
/** Every station-day of the cell with the width stored for `level` the night before, and the rival's. */
function ranges(rows: Parameters<typeof unitsOf>[0], nights: ReadonlyMap<string, StoredQ[]>, level: number) {
  const all = unitsOf(rows, C.group), keys = [...nights.keys()].sort(), z = conformalRule.rivalZ[conformalRule.levels.indexOf(level)];
  return all.filter((u) => u.day >= C.dueFrom && u.day <= C.dueTo).flatMap((u) => {
    const night = keys.filter((k) => k < u.day).pop();
    const q = night ? nights.get(night)?.find((x) => x.group === C.group)?.q[String(Math.round(level * 100))] : null;
    if (q == null) return [];
    const cal = calibrationFor(all, u.day).map((x) => x.g), m = mean(cal) ?? 0, sd = Math.sqrt(cal.reduce((a, g) => a + (g - m) ** 2, 0) / Math.max(1, cal.length - 1));
    return [{ station: u.key, hit: u.r <= q ? 1 : 0, width: 2 * q * u.s, rival: 2 * z * sd }];
  });
}
async function rangeRead(sql: Sql, now: number) {
  const [{ rows }, nights] = [scoredRows(await readBoard(sql)), await storedNights(sql)];
  const f = forwardCoverage(rows, nights, new Date(now).toISOString().slice(0, 10));
  const cell: OnceCell = { rows: f.units, dueDays: f.days, meanD: f.covered == null ? null : rd(f.covered - C.bar), t: f.t, z: null, halves: f.halves.map((h) => (h == null ? null : rd(h - C.bar))), p: f.p, enough: f.enough, barsOk: f.barsBeforeBh };
  const of = (level: number) => { const xs = ranges(rows, nights, level); return { units: xs.length, covered: rd(mean(xs.map((x) => x.hit)), 3), meanWidth: rd(mean(xs.map((x) => x.width)), 4), rivalWidth: rd(mean(xs.map((x) => x.rival)), 4) }; };
  return { cell, also: { note: "no verdict", covered: f.covered, leftOutNoNight: f.noNight, at80: of(0.8), at90: of(0.9), byStation: groupBy(ranges(rows, nights, C.level), (x) => x.station, (xs) => ({ units: xs.length, covered: rd(mean(xs.map((x) => x.hit)), 3) })) } };
}

/** The eight, in date order: six sequential, two judged once (the learning rule in its two groups). */
export function eightJudges(sql: Sql, now: number): { looks: LookEntry[]; once: OnceEntry[] } {
  const [more, moreDone] = [once(() => moreRows(sql, false)), once(() => moreRows(sql, true))];
  const v1 = once(async () => closes(await crowdPrices(sql)).contracts), prices = once(() => readPriceRows(sql)), v2all = once(async () => closesV2(await prices()));
  const [done, settled] = [once(() => firstGrades(sql, false)), once(() => firstGrades(sql, true))];
  const fee = (group: "Props" | "Weather", e: typeof S.feesProps | typeof S.feesWeather): LookEntry => {
    const [rows, all] = [once(() => flags(sql, group, false)), once(() => flags(sql, group, true))];
    return { entry: e, counts: async () => countsOf(await rows(), { quoted: (await quotes(sql, group)).rows }), cell: async () => feesLook(await all(), e.sequential.minRows, bars.feesDays[group]), also: async () => feesAlso(sql, group, await all()) };
  };
  const [rule, ruleDone] = [once(() => blends(sql, false)), once(() => blends(sql, true))];
  const range = once(() => rangeRead(sql, now));
  return {
    looks: [
      { entry: S.src7, counts: async () => countsOf((await more()).filter(moreUnit), { silent: tally((await more()).filter((r) => !moreUnit(r)).map((r) => (r.nbm == null ? r.why : "no own chance or price"))), otherReading: await moreOtherReading(sql) }), cell: async () => moreCell(await moreDone()), also: async () => moreAlso(await moreDone()) },
      clvJudge({ entry: S.clvWeather, group: "Weather", from: clvRule.forwardFrom, minUnitRows: clvRule.minUnitRows.Weather, contracts: v1 }, now, done, settled),
      clvJudge({ entry: S.clvProps, group: "Props", from: clvRule.forwardFrom, minUnitRows: clvRule.minUnitRows.Props, contracts: v1 }, now, done, settled),
      clvJudge({
        entry: S.clv2, group: "Props", from: clv2Rule.forwardFrom, minUnitRows: clv2Rule.minUnitRows, contracts: async () => (await v2all()).contracts,
        more: async (cs, g) => {
          const one = (cs as ClvContract2[]).filter((c) => c.crowdWrites === 1), c = clvCell(units(one, g, "Props", clv2Rule.minUnitRows), S.clv2.sequential.minRows, bars.clvAgree);
          const by = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`) - 2 * DAY;
          const firsts = new Map<string, { made: string; due: string }>();
          for (const r of await prices()) if (r.kind === "crowd") { const was = firsts.get(r.subject); if (!was || r.made < was.made) firsts.set(r.subject, r); }
          const written = [...firsts.values()].filter((r) => r.made >= clv2Rule.forwardFrom && Date.parse(r.due) < by).length;
          return { oneCrowdWriteOnly: { units: c.rows, agreement: c.agree, z: c.z }, contractsWritten: written, closeShare: written ? rd(cs.length / written, 3) : null, closeByStore: tally((cs as ClvContract2[]).map((x) => x.closeKind)), meanAbsMove: rd(mean(cs.map((x) => Math.abs(x.close - x.open))), 4) };
        },
      }, now, done, settled),
      fee("Props", S.feesProps), fee("Weather", S.feesWeather),
    ],
    once: [
      ...(["Props", "Weather"] as const).map((g): OnceEntry => ({ id: R.registerId, part: g, date: R.judgeOn, bar: "register", counts: async () => countsOf((await rule()).filter((r) => r.g === g)), cell: async () => ruleCell(await ruleDone(), g), also: async () => ruleAlso(sql, await ruleDone(), g) })),
      { id: C.registerId, date: C.judgeOn, bar: "register", counts: () => rangeCounts(sql), cell: async () => (await range()).cell, also: async () => (await range()).also },
    ],
  };
}
export const eightIds = [S.src7.id, S.clvWeather.id, S.clvProps.id, S.clv2.id, ownFees.propsId, R.registerId, C.registerId, ownFees.weatherId] as const;
