// algo8: the one read of a look for the Weather shadows, their family and props-shape-v1 (GET /api/jobs?mode=algo8-looks,
// cron secret, database window). Before a checkpoint's date, or while its row target is short, no settlement is selected,
// only whether there is one. A due look is read once and kept in kv (algo7's keepOnce). &dry=1 writes nothing.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { keepOnce, keptLook, readLooks, type Counts, type LookEntry, type LookOpts } from "../algo7/looks.server.ts";
import { readFamily, type FamilyRow } from "../algo7/family.ts";
import { gateOf } from "../algo7/looks.ts";
import { januaryLooks } from "../algo7/params.ts";
import { designOf } from "../bp7/sequential.ts";
import { designs, shadowLooks as L } from "./params.ts";
import { familyDays, familyLook, firstRowCell, gain, splits, type FamilyDays } from "./looks.ts";

const REGISTERED = "2026-12-28";
const WEATHER = L.weather.map((m) => ({ ...m, entry: { id: m.registerId, registered: REGISTERED, sequential: designs.weather } }));
const PROPS_ENTRY = { id: L.props.registerId, registered: REGISTERED, sequential: designs.props };
type Num = number | null;
type First = { t: string; due: string; done: boolean; y: 0 | 1 | null; price: Num; ours: Num; value: Num; n: Record<string, Num>; label: string; why: Record<string, string | null> };
const num = (v: unknown): Num => (typeof v === "number" && Number.isFinite(v) ? v : null);
const FIELDS = { Weather: ["ours", "oursJoint", "oursWidth", "oursModels", "centre", "centreJoint", "centreModels"], Props: ["ours", "oursShape", "oursLine", "pastGames", "pastAverage"] } as const;
const WHYS = { Weather: L.weather.map((m) => m.why as string), Props: ["oursShapeWhy"] } as const;
const MARK = { Weather: "widthV", Props: "shapeV" } as const;

/** Each contract's first crowd row, if the shadow code wrote it before its due time. The settlement is selected only when `settled`. */
async function firstRows(sql: Sql, group: "Weather" | "Props", settled: boolean): Promise<First[]> {
  const keep = [...FIELDS[group], ...WHYS[group], "label"];
  const rows = await sql.query<{ t: string; due: unknown; done: boolean; price: unknown; d: unknown; hit?: boolean | null; value?: string | null }>(
    `select subject as t, due_at as due, done, quoted::float8 as price, (select jsonb_object_agg(k, d->k) from unnest($2::text[]) k) as d${settled ? ", hit, value" : ""} from (
       select distinct on (subject) subject, due_at, made_at, quoted, detail as d, hit is not null as done${settled ? ", hit, outcome->>'value' as value" : ""} from estimates
       where kind = 'crowd' and detail->>'group' = $1 order by subject, made_at) x
     where d ? '${MARK[group]}' and made_at < due_at`, [group, keep]);
  return rows.map((r) => {
    const d = (typeof r.d === "string" ? JSON.parse(r.d) : r.d) as Record<string, unknown>;
    const v = settled && r.value != null && /^-?\d+(\.\d+)?$/.test(r.value.trim()) ? Number(r.value) : null;
    return { t: r.t, due: new Date(r.due as string).toISOString(), done: r.done === true, y: settled && typeof r.hit === "boolean" ? (r.hit ? 1 : 0) : null, price: num(r.price), ours: num(d.ours), value: v, n: Object.fromEntries(FIELDS[group].map((f) => [f, num(d[f])])), label: typeof d.label === "string" ? d.label : "", why: Object.fromEntries(WHYS[group].map((f) => [f, typeof d[f] === "string" ? (d[f] as string) : null])) };
  });
}

export type ShadowCounts = Counts & { firstDue: string | null; silent: Record<string, number>; /** graded contracts under the other reading of the unit: any of the rows speaks */ otherReading: number };
/** One count for each list of fields, from one read (algo10: before, one read a list). */
async function otherReadings(sql: Sql, group: string, lists: ReadonlyArray<readonly string[]>): Promise<number[]> {
  const cols = lists.map((fields, i) => `(count(distinct subject) filter (where ${fields.map((f) => `jsonb_typeof(detail->'${f}') = 'number'`).join(" and ")}))::int as n${i}`);
  const [r] = await sql.query<Record<string, number>>(`select ${cols.join(", ")} from estimates where kind = 'crowd' and detail->>'group' = $1 and made_at < due_at and hit is not null`, [group]);
  return lists.map((_, i) => Number(r?.[`n${i}`] ?? 0));
}
const speaks = (r: First, fields: readonly string[]) => fields.every((f) => r.n[f] != null);
function countsOf(rows: readonly First[], fields: readonly string[], why: string, otherReading: number): ShadowCounts {
  const mine = rows.filter((r) => speaks(r, fields));
  const graded = mine.filter((r) => r.done);
  const days = [...new Set(graded.map((r) => r.due.slice(0, 10)))].sort();
  const silent: Record<string, number> = {};
  for (const r of rows) if (!speaks(r, fields)) silent[r.why[why] ?? "no own chance"] = (silent[r.why[why] ?? "no own chance"] ?? 0) + 1;
  return { units: mine.length, graded: graded.length, dueDays: days.length, firstDue: days[0] ?? null, silent, otherReading };
}

type Settled = First & { y: 0 | 1 };
const settledOf = (rows: readonly First[], fields: readonly string[]) => rows.filter((r): r is Settled => r.y != null && speaks(r, fields));
const series = (r: First) => r.t.split("-")[0];
const all = () => "all";

/** What the Weather entries must also report, on the look's own rows. */
function weatherAlso(rows: readonly First[], m: (typeof L.weather)[number]) {
  const mine = settledOf(rows, ["ours", m.field]);
  const said = (r: First) => r.n[m.field];
  const miss = (field: string) => {
    const days = new Map<string, number>();
    for (const r of mine) if (r.value != null && r.n.centre != null && r.n[field] != null) days.set(r.t.slice(0, r.t.lastIndexOf("-")), Math.abs(r.value - r.n[field]!));
    return days.size ? { stationDays: days.size, meanAbsF: Math.round(([...days.values()].reduce((a, b) => a + b, 0) / days.size) * 1000) / 1000 } : null;
  };
  return {
    note: "no verdict; gain above 0 = the challenger is better", againstPrice: splits(mine, all, (r) => r.price, said)[0] ?? null,
    againstOthers: Object.fromEntries(L.weather.filter((o) => o.field !== m.field).map((o) => [o.field, splits(mine, all, (r) => r.n[o.field], said)[0] ?? null])),
    highLow: splits(mine, (r) => (series(r).includes("LOW") ? "low" : "highs"), (r) => r.ours, said), byStation: splits(mine, series, (r) => r.ours, said),
    centreMiss: { ours: miss("centre"), challenger: m.centre ? miss(m.centre) : "centre unchanged" },
  };
}
function propsAlso(rows: readonly First[]) {
  const mine = settledOf(rows, SHAPE);
  const [line, said] = [(r: First) => r.n.oursLine, (r: First) => r.n.oursShape];
  const rung = (r: First) => {
    const m = /(\d+(?:\.\d+)?)\+/.exec(r.label), avg = r.n.pastAverage;
    if (!m || !avg) return null;
    const x = Number(m[1]) / avg;
    return x < 0.75 ? "1 under 0.75 of his mean" : x < 1.25 ? "2 near his mean" : "3 over 1.25 of his mean";
  };
  return {
    note: "no verdict; gain above 0 = the shape is better", againstOurs: splits(mine, all, (r) => r.ours, said)[0] ?? null, againstPrice: splits(mine, all, (r) => r.price, said)[0] ?? null,
    byStat: splits(mine, series, line, said), byPastGames: splits(mine, (r) => (r.n.pastGames == null ? null : r.n.pastGames <= 6 ? "3 to 6" : "7 and more"), line, said), byRungOverMean: splits(mine, rung, line, said),
  };
}
const SHAPE = ["oursShape", "oursLine", "ours"] as const;
const MEMBERS = ["ours", ...L.weather.map((m) => m.field)] as const;

/** The family's look on the primary's dates and targets, over the rows where ours and every member speak. */
async function familyRead(sql: Sql, rows: () => Promise<First[]>, settled: () => Promise<First[]>, now: number, dry: boolean) {
  const today = new Date(now).toISOString().slice(0, 10);
  const design = designOf(WEATHER[0].entry);
  const key = (k: number) => `${januaryLooks.keyPrefix}${L.family.registerId}:${k}`;
  const held: FamilyDays[] = [];
  for (let k = 0; k < design.checkpoints.length; k++) {
    const h = await keptLook<FamilyDays>(sql, key(k));
    if (!h) break;
    held.push(h);
  }
  const graded = (await rows()).filter((r) => r.done && speaks(r, MEMBERS)).length;
  let gate = gateOf(design, held.length, graded, today);
  if (gate.open && !dry) {
    const mine = settledOf(await settled(), MEMBERS).map((r): FamilyRow => ({ day: r.due.slice(0, 10), d: L.weather.map((m) => gain(r.ours!, r.n[m.field]!, r.y)) }));
    const h = await keepOnce(sql, key(held.length), familyDays(today, mine));
    if (h) held.push(h);
    gate = gateOf(design, held.length, graded, today);
  }
  return { registerId: L.family.registerId, common: graded, gate, looks: held.length, read: held.length ? readFamily(held.map(familyLook)) : [] };
}

export async function algo8Looks(sql: Sql, now: number = Date.now(), opts: LookOpts = {}) {
  // One read a call of each kind of row, made only when something needs it.
  const once = <T>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()); };
  const [wx, wxSettled, props, propsSettled] = [once(() => firstRows(sql, "Weather", false)), once(() => firstRows(sql, "Weather", true)), once(() => firstRows(sql, "Props", false)), once(() => firstRows(sql, "Props", true))];
  const wxOther = once(() => otherReadings(sql, "Weather", L.weather.map((m) => ["ours", m.field])));
  const list: LookEntry[] = [
    ...WEATHER.map((m, i): LookEntry => ({
      entry: m.entry,
      counts: async () => countsOf(await wx(), ["ours", m.field], m.why, (await wxOther())[i]),
      cell: async () => firstRowCell(settledOf(await wxSettled(), ["ours", m.field]).map((r) => ({ due: r.due, base: r.ours!, said: r.n[m.field]!, y: r.y })), designs.weather.minRows),
      also: async () => weatherAlso(await wxSettled(), m),
    })),
    {
      entry: PROPS_ENTRY,
      counts: async () => countsOf(await props(), SHAPE, "oursShapeWhy", (await otherReadings(sql, "Props", [SHAPE]))[0]),
      cell: async () => {
        const mine = settledOf(await propsSettled(), SHAPE);
        const overOurs = mine.reduce((a, r) => a + gain(r.ours!, r.n.oursShape!, r.y), 0) > 0;
        return firstRowCell(mine.map((r) => ({ due: r.due, base: r.n.oursLine!, said: r.n.oursShape!, y: r.y })), designs.props.minRows, overOurs);
      },
      also: async () => propsAlso(await propsSettled()),
    },
  ];
  const { today, entries } = await readLooks(sql, list, now, opts);
  const family = await familyRead(sql, wx, wxSettled, now, opts.dry === true || opts.only != null);
  return { ok: true, dry: opts.dry === true, today, entries: entries.map((e) => ({ ...e, counts: e.counts as ShadowCounts })), family, note: "Counts only until a look is due; a due look is read once and kept. Next step: scripts/algo7-look.mjs <this answer> gives the rows to commit. The family changes no entry's verdict." };
}
