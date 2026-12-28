// algo9: the one read of a look for the morning Weather chance (GET /api/jobs?mode=algo9-looks, cron secret, database
// window): is it closer than the first chance we write, and does it pay after fees at the price of its own hour? Before a
// checkpoint's date, or while its row target is short, no settlement is selected, only whether there is one. A due look
// is read once and kept in kv (algo7's keepOnce). &dry=1 writes nothing.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Cell } from "../algo7/looks.ts";
import { readLooks, type Counts, type LookEntry, type LookOpts } from "../algo7/looks.server.ts";
import { firstRowCell, splits } from "../algo8/looks.ts";
import { feeFields, feesCell, type Flagged } from "../bp13/own-fees.ts";
import { tToZ } from "../bp7/sequential.ts";
import { designs, morningParams as P } from "./params.ts";

const REGISTERED = "2026-12-28";
type Num = number | null;
type Row = { t: string; day: string; station: string; hour: number; made: number; d: Record<string, unknown>; first: Num; firstCentre: Num; done: boolean; y: 0 | 1 | null; value: Num; night: Num; firstFlag: { side: "yes" | "no"; cost: number } | null };
const num = (v: unknown): Num => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v ?? {}) as Record<string, unknown>;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** The first settlement day that counts: the registered day, or the first one on which all six stations wrote (a silent row counts as written). */
async function firstDay(sql: Sql): Promise<string | null> {
  const [r] = await sql<{ d: string | null }>`select min(d) as d from (select detail->>'day' as d from estimates where kind = ${P.kind} and detail->>'day' >= ${P.firstDay} group by 1 having count(distinct detail->>'station') = ${Object.keys(P.stations).length}) x`;
  return r?.d ?? null;
}

/** The morning rows from that day on, each beside its contract's first crowd row. The settlement is selected only when `settled`. */
async function morningUnits(sql: Sql, settled: boolean): Promise<Row[]> {
  const from = await firstDay(sql);
  if (!from) return [];
  const rows = await sql.query<Record<string, unknown>>(
    `select m.subject as t, m.made_at as made, m.detail as d, c.made_at as cmade, c.d as cd, c.done${settled ? ", c.hit, c.value, n.d as nd, f.d as fd" : ""} from estimates m
     left join lateral (select made_at, detail as d, hit is not null as done${settled ? ", hit, outcome->>'value' as value" : ""} from estimates where kind = 'crowd' and subject = m.subject and detail->>'group' = 'Weather' order by made_at limit 1) c on true
     ${settled ? `left join lateral (select detail as d from estimates where kind = 'crowd' and subject = m.subject and made_at >= (m.detail->>'day' || 'T00:00:00Z')::timestamptz and made_at < (m.detail->>'day' || 'T03:00:00Z')::timestamptz order by made_at limit 1) n on true
     left join lateral (select detail as d from estimates where kind = 'crowd' and subject = m.subject and detail ? 'feesSide' order by made_at limit 1) f on true` : ""}
     where m.kind = $1 and jsonb_typeof(m.detail->'oursMorning') = 'number' and m.detail->>'day' >= $2 order by m.detail->>'day', m.subject`, [P.kind, from]);
  return rows.map((x) => {
    const d = obj(x.d), cd = obj(x.cd), fd = obj(x.fd);
    // The chance it is held against must be from before the day began at the station.
    const before = x.cmade != null && new Date(x.cmade as string).getTime() < Date.parse(String(d.dayStart));
    const value = settled && x.value != null && /^-?\d+(\.\d+)?$/.test(String(x.value).trim()) ? Number(x.value) : null;
    return {
      t: String(x.t), day: String(d.day), station: String(d.station), hour: Number(d.hour), made: new Date(x.made as string).getTime(), d, first: before ? num(cd.ours) : null, firstCentre: before ? num(cd.centre) : null, done: x.done === true,
      y: settled && typeof x.hit === "boolean" ? (x.hit ? 1 : 0) : null, value, night: settled ? num(obj(x.nd).ours) : null,
      firstFlag: settled && (fd.feesSide === "yes" || fd.feesSide === "no") && num(fd.feesCost) != null ? { side: fd.feesSide, cost: num(fd.feesCost)! } : null,
    };
  });
}

export type MorningCounts = Counts & { firstDue: string | null; silent: Record<string, number> };
async function silentWhys(sql: Sql): Promise<Record<string, number>> {
  const rows = await sql<{ why: string | null; n: number }>`select detail->>'why' as why, count(*)::int as n from estimates where kind = ${P.kind} and detail->>'day' >= ${P.firstDay} and jsonb_typeof(detail->'oursMorning') is distinct from 'number' group by 1 order by 2 desc limit 12`;
  return Object.fromEntries(rows.map((r) => [r.why ?? "no reason stored", Number(r.n)]));
}
const isUnit = (r: Row) => r.first != null;
const isFlag = (r: Row) => (r.d.feesSide === "yes" || r.d.feesSide === "no") && num(r.d.feesCost) != null;
function countsOf(rows: readonly Row[], unit: (r: Row) => boolean, silent: Record<string, number>): MorningCounts {
  const mine = rows.filter(unit), graded = mine.filter((r) => r.done);
  const days = [...new Set(graded.map((r) => r.day))].sort();
  return { units: mine.length, graded: graded.length, dueDays: days.length, firstDue: days[0] ?? null, silent };
}

type Done = Row & { y: 0 | 1 };
const settledOf = (rows: readonly Row[], unit: (r: Row) => boolean) => rows.filter((r): r is Done => r.y != null && unit(r));
const said = (r: Row) => num(r.d.oursMorning);

export function accuracyCell(rows: readonly Row[]): Cell {
  const c = firstRowCell(settledOf(rows, isUnit).map((r) => ({ due: r.day, base: r.first!, said: said(r)!, y: r.y })), designs.accuracy.minRows);
  return { ...c, barsOk: c.barsOk && c.dueDays >= P.minDays };
}
const flagged = (r: Done, f: { side: "yes" | "no"; cost: number }): Flagged => ({ day: r.day, side: f.side, cost: f.cost, yes: r.y === 1 });
const own = (r: Row) => ({ side: r.d.feesSide as "yes" | "no", cost: num(r.d.feesCost)! });
export function morningFeesCell(rows: readonly Row[]): Cell {
  const c = feesCell(settledOf(rows, isFlag).map((r) => flagged(r, own(r))));
  const z = c.t != null && c.days >= 3 ? tToZ(c.t, c.days) : null;
  const k = (x: Num, n = 5) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);
  return { rows: c.flags, dueDays: c.days, meanD: k(c.mean), t: k(c.t, 3), z: k(z, 4), halves: c.halves.map((h) => k(h)), barsOk: c.flags >= designs.fees.minRows && c.days >= P.feesMinDays && c.halves.every((h) => h != null && h > 0) };
}

const all = () => "all";
/** What the accuracy entry must also report, on the look's own rows. */
function accuracyAlso(rows: readonly Row[]) {
  const mine = settledOf(rows, isUnit);
  const [first, one] = [(r: Row) => r.first, (base: (r: Done) => Num, s: (r: Done) => Num) => splits(mine, all, base, s)[0] ?? null];
  // A quote of ten cents or less is a price; a wider one is not.
  const mid = (r: Row) => { const [b, a] = [num(r.d.bid), num(r.d.ask)]; return b != null && a != null && a >= b && a - b <= 0.1 + 1e-9 ? (a + b) / 2 : null; };
  const miss = (centre: (r: Row) => Num) => {
    const by = new Map(mine.flatMap((r) => (r.value != null && r.firstCentre != null && centre(r) != null ? [[`${r.station} ${r.day}`, Math.abs(r.value - centre(r)!)] as const] : [])));
    return by.size ? { stationDays: by.size, meanAbsF: r3([...by.values()].reduce((a, b) => a + b, 0) / by.size) } : null;
  };
  const ages = [...new Map(mine.map((r) => [`${r.station} ${r.day}`, (r.made - Date.parse(String(r.d.forecastAt))) / 3600_000])).values()].sort((a, b) => a - b);
  return {
    note: "no verdict; gain above 0 = the morning chance is better", againstOvernight: one((r) => r.night, said), againstPriceSameHour: one(mid, said),
    nbmAgainstMorning: one(said, (r) => num(r.d.oursMorningNbm)), obsAgainstMorning: one(said, (r) => num(r.d.oursMorningObs)), nbmAgainstFirst: one(first, (r) => num(r.d.oursMorningNbm)), obsAgainstFirst: one(first, (r) => num(r.d.oursMorningObs)),
    byStation: splits(mine, (r) => r.station, first, said), byHour: splits(mine, (r) => String(r.hour), first, said), centreMiss: { first: miss((r) => r.firstCentre), morning: miss((r) => num(r.d.centre)) },
    forecastAgeHours: ages.length ? { median: r3(ages[Math.floor(ages.length / 2)]), most: r3(ages[ages.length - 1]) } : null,
  };
}
/** What the after-fees entry must also report. */
function feesAlso(rows: readonly Row[]) {
  const done = settledOf(rows, () => true), mine = done.filter(isFlag);
  const cell = (xs: Flagged[]) => { const c = feesCell(xs); return { flags: c.flags, days: c.days, mean: c.mean == null ? null : r3(c.mean), t: c.t == null ? null : r3(c.t) }; };
  const by = (of: (r: Done) => string) => Object.fromEntries([...new Set(mine.map(of))].sort().map((k) => [k, cell(mine.filter((r) => of(r) === k).map((r) => flagged(r, own(r))))]));
  const quoted = done.filter((r) => num(r.d.bid) != null && num(r.d.ask) != null);
  const gaps = mine.map((r) => (own(r).side === "yes" ? said(r)! - num(r.d.ask)! : num(r.d.bid)! - said(r)!));
  const obs = done.flatMap((r) => { const f = feeFields(num(r.d.oursMorningObs), num(r.d.bid), num(r.d.ask), String(r.d.priceAt ?? ""), r.made); return f.feesSide && f.feesCost != null ? [flagged(r, { side: f.feesSide, cost: f.feesCost })] : []; });
  return {
    note: "no verdict; dollars a share after the fee", rowsWithQuote: quoted.length, flagShare: quoted.length ? r3(mine.length / quoted.length) : null, meanGap: gaps.length ? r3(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
    bySide: by((r) => own(r).side), byStation: by((r) => r.station), byHour: by((r) => String(r.hour)),
    atTheMiddleNoFee: cell(mine.map((r) => { const m = (num(r.d.bid)! + num(r.d.ask)!) / 2; return flagged(r, { side: own(r).side, cost: own(r).side === "yes" ? m : 1 - m }); })),
    firstWriteFlagsSameContracts: cell(done.flatMap((r) => (r.firstFlag ? [flagged(r, r.firstFlag)] : []))), knowingTheReadingSoFar: cell(obs),
  };
}

export async function algo9Looks(sql: Sql, now: number = Date.now(), opts: LookOpts = {}) {
  const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()); };
  const [rows, settled, silent] = [once(() => morningUnits(sql, false)), once(() => morningUnits(sql, true)), once(() => silentWhys(sql))];
  const list: LookEntry[] = [
    { entry: { id: P.accuracyId, registered: REGISTERED, sequential: designs.accuracy }, counts: async () => countsOf(await rows(), isUnit, await silent()), cell: async () => accuracyCell(await settled()), also: async () => accuracyAlso(await settled()) },
    { entry: { id: P.feesId, registered: REGISTERED, sequential: designs.fees }, counts: async () => countsOf(await rows(), isFlag, await silent()), cell: async () => morningFeesCell(await settled()), also: async () => feesAlso(await settled()) },
  ];
  const { today, entries } = await readLooks(sql, list, now, opts);
  return { ok: true, dry: opts.dry === true, today, entries: entries.map((e) => ({ ...e, counts: e.counts as MorningCounts })), note: "Counts only until a look is due; a due look is read once and kept. Next step: scripts/algo7-look.mjs <this answer> gives the rows to commit. A pass of the first entry alone earns nothing on the page." };
}
