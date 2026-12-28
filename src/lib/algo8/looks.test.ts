// algo8: the looks of 2027 for the Weather shadows, their family and props-shape-v1, walked end to end on made-up rows:
// stored rows, counts before the day, one kept look, the whole-register bar, the row to commit and the ledger's word.
// In-memory Postgres, an injected clock, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { finishLook } from "../algo7/looks.ts";
import { januaryLooks } from "../algo7/params.ts";
import { readFamily, type FamilyRow } from "../algo7/family.ts";
import { designOf } from "../bp7/sequential.ts";
import { sequentialLedgerRead } from "../bp7/sequential-looks.ts";
import { familyDays, familyLook, firstRowCell, paceTo, type Unit } from "./looks.ts";
import { designs, shadowLooks as L } from "./params.ts";

aliasImports();
const { algo8Looks } = await import("./looks.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string; registered: string; sequential?: unknown }>;
const entry = (id: string) => register.find((e) => e.id === id)!;
const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const [joint, width, models] = L.weather.map((m) => m.registerId);
const ONES = new Array<number>(640).fill(1);

type Row = { kind: string; subject: string; slot: string; made_at: string; due_at: string; quoted: number; detail: Record<string, unknown>; hit: boolean | null; outcome: Record<string, unknown> | null };
const store = async (sql: Sql, rows: Row[]) => {
  for (let i = 0; i < rows.length; i += 2000) {
    await sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit, outcome)
      select kind, subject, slot, made_at, due_at, quoted, detail, hit, outcome from jsonb_to_recordset($1::jsonb) as x(kind text, subject text, slot text, made_at timestamptz, due_at timestamptz, quoted float8, detail jsonb, hit boolean, outcome jsonb)`, [JSON.stringify(rows.slice(i, i + 2000))]);
  }
};
/** Every statement the code sends, kept. */
function spied(sql: Sql) {
  const asked: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push(s.join("?")), sql(s, ...v)), { query: (t: string, v?: unknown[]) => (asked.push(t), sql.query(t, v)) }) as unknown as Sql;
  return { spy, asked };
}
const joinsSettlement = (q: string) => /\bhit\b(?! is not null)|outcome/.test(q);
type Answer = Awaited<ReturnType<typeof algo8Looks>>;
const of = (r: Answer, id: string) => r.entries.find((e) => e.registerId === id)!;

const SERIES = ["KXHIGHCHI", "KXHIGHMIA", "KXHIGHAUS", "KXHIGHTBOS", "KXHIGHTDC", "KXHIGHLAX", "KXLOWTNYC"];
/** Made-up Weather days: 42 contracts each, ours 0.3 or 0.2, the shadows nearer to what happens by `better` (joint most). */
function weatherRows(days: number, better: number, from = Date.parse("2026-12-30T06:00:00Z"), first: Partial<Record<string, unknown>> = {}): Row[] {
  const out: Row[] = [];
  for (let d = 0; d < days; d++) for (const [s, name] of SERIES.entries()) for (let k = 0; k < 6; k++) {
    const hit = k === (d * 5 + s) % 6;
    const ours = 0.2 + 0.02 * ((d + k) % 5);
    const to = (share: number) => ours + (hit ? 1 : -0.3) * better * share * (1 + ((d + s) % 3) / 4);
    const base = { kind: "crowd", subject: `${name}-D${d}-K${k}`, due_at: iso(from + d * DAY + 3600_000), quoted: 0.25, hit, outcome: { value: "50.00", result: hit ? "yes" : "no" } };
    const detail = { group: "Weather", label: `${k}`, ours, widthV: "wx-width-v1", modelsV: "wx-models-v1", jointV: "wx-joint-v1", oursJoint: to(1), oursWidth: to(0.3), oursModels: to(0.5), centre: 52, centreJoint: 51, centreModels: 51.5, ...first };
    out.push({ ...base, slot: "a", made_at: iso(from + d * DAY - 38 * 3600_000), detail });
    // The later row says something else entirely: it must never be read.
    out.push({ ...base, slot: "b", made_at: iso(from + d * DAY - 30 * 3600_000), quoted: 0.9, detail: { ...detail, oursJoint: 0.99, oursWidth: 0.99, oursModels: 0.99 } });
  }
  return out;
}

test("the designs in code are the register's own", () => {
  for (const [id, d] of [[joint, designs.weather], [width, designs.weather], [models, designs.weather], [L.props.registerId, designs.props]] as const) {
    assert.deepEqual(JSON.parse(JSON.stringify(d)), entry(id).sequential, id);
    assert.equal(designOf(entry(id)).checkpoints.length, d.checkpoints.length);
    assert.equal(entry(id).registered, "2026-12-28");
  }
  assert.ok(entry(L.registerId));
});

test("the cell by hand: d, halves by due day, three due days, the entry's further bar", () => {
  const u = (day: number, base: number, said: number, y: 0 | 1): Unit => ({ due: iso(Date.parse("2027-01-04T01:00:00Z") + day * DAY), base, said, y });
  const rows = [u(0, 0.4, 0.5, 1), u(1, 0.4, 0.5, 1), u(2, 0.4, 0.5, 1), u(3, 0.4, 0.5, 0)];
  const c = firstRowCell(rows, 4);
  assert.deepEqual([c.rows, c.dueDays, c.meanD, c.halves, c.barsOk], [4, 4, 0.06, [0.11, 0.01], true]);
  assert.deepEqual([firstRowCell(rows, 5).barsOk, firstRowCell(rows, 4, false).barsOk], [false, false]);
  assert.equal(firstRowCell(rows.slice(0, 2), 1).z, null);
  assert.deepEqual([firstRowCell([], 1).meanD, firstRowCell([], 1).barsOk], [null, false]);
});

test("the family's kept day sums give back the same reading as its rows", () => {
  const rows: FamilyRow[] = Array.from({ length: 3200 }, (_, i) => ({ day: iso(Date.parse("2027-01-01T00:00:00Z") + (i % 80) * DAY).slice(0, 10), d: [0.01 + ((i * 7) % 13) / 200 - 0.03, 0.004 + ((i * 5) % 11) / 300 - 0.016, ((i * 3) % 7) / 300 - 0.01] }));
  const direct = readFamily([{ date: "2027-03-31", rows }])[0], back = readFamily([familyLook(JSON.parse(JSON.stringify(familyDays("2027-03-31", rows))))])[0];
  assert.deepEqual({ ...back, members: back.members.map((m) => [m.version, m.rows, m.confirmed]) }, { ...direct, members: direct.members.map((m) => [m.version, m.rows, m.confirmed]) });
  for (const [i, m] of back.members.entries()) for (const k of ["meanD", "z", "p"] as const) assert.ok(Math.abs((m[k] ?? 0) - (direct.members[i][k] ?? 0)) < 2e-3, `${m.version} ${k}`);
});

test("2027-03-31, Weather: counts before the day, one kept look, the row to commit, one finding in the family", async () => {
  const sql = await migratedDb();
  await store(sql, weatherRows(80, 0.06));
  const { spy, asked } = spied(sql);
  const early = await algo8Looks(spy, Date.parse("2027-03-30T23:59:00Z"));
  assert.deepEqual([of(early, joint).counts.graded, of(early, joint).counts.dueDays, of(early, joint).look, of(early, joint).gate.why], [3360, 80, null, "counts only until 2027-03-31"]);
  assert.deepEqual([early.family.common, early.family.looks, early.family.read], [3360, 0, []]);
  await algo8Looks(spy, Date.parse("2027-03-31T00:01:00Z"), { dry: true });
  assert.ok(asked.length > 8 && !asked.some(joinsSettlement), "no statement reads how a contract settled");

  const day = await algo8Looks(spy, Date.parse("2027-03-31T00:02:00Z"));
  assert.ok(asked.some(joinsSettlement));
  const look = of(day, joint).look!;
  assert.deepEqual([look.checkpoint, look.date, look.cell.rows, look.cell.dueDays, look.cell.barsOk], [0, "2027-03-31", 3360, 80, true]);
  assert.ok(look.cell.meanD! > 0, "the first row was read, not the later 0.99");
  const also = look.also as { byStation: Array<{ of: string; n: number }>; highLow: Array<{ of: string; n: number }>; centreMiss: { ours: unknown; challenger: unknown }; againstOthers: Record<string, { gain: number }> };
  assert.deepEqual(also.byStation.map((s) => s.of), [...SERIES].sort());
  assert.deepEqual(also.highLow.map((s) => [s.of, s.n]), [["highs", 2880], ["low", 480]]);
  assert.deepEqual([also.centreMiss.ours, also.centreMiss.challenger], [{ stationDays: 560, meanAbsF: 2 }, { stationDays: 560, meanAbsF: 1 }]);
  assert.ok(also.againstOthers.oursWidth.gain > 0 && also.againstOthers.oursModels.gain > 0);
  // One finding, however many of the overlapping three pass.
  assert.equal(day.family.looks, 1);
  assert.match(day.family.read[0].said, /^one finding: wx-joint-v1/);
  // What is graded or turned over later changes neither.
  await sql`update estimates set hit = not hit where kind = 'crowd'`;
  const later = await algo8Looks(sql, Date.parse("2027-04-02T00:02:00Z"));
  assert.deepEqual(of(later, joint).look, look);
  assert.deepEqual(later.family.read, day.family.read);

  for (const id of [joint, width, models]) {
    const f = finishLook(entry(id), [], of(day, id).look!, ONES, "2027-03-31");
    assert.equal(f.outcome.verdict, "PASSES", id);
    const looks = { [id]: [f.look] };
    assert.equal(sequentialLedgerRead(entry(id), "2027-03-31", looks).verdict, "passed");
    // Once it has passed no further look of it opens, on the next date or after.
    const june = of(await algo8Looks(sql, Date.parse("2027-06-30T00:02:00Z"), { looks }), id);
    assert.deepEqual([june.look, june.gate.open, june.gate.why], [null, false, "the entry has its verdict: no further look"]);
  }
});

test("Weather with no gain does not pass; short of 3,000 it waits, for the entries and the family alike", async () => {
  const sql = await migratedDb();
  await store(sql, weatherRows(60, 0));
  const short = await algo8Looks(sql, Date.parse("2027-03-31T00:02:00Z"));
  assert.match(of(short, joint).gate.why, /2520 graded units are short of 3000/);
  assert.deepEqual([of(short, joint).look, short.family.looks], [null, 0]);
  await store(sql, weatherRows(20, 0, Date.parse("2027-02-28T06:00:00Z")).map((r) => ({ ...r, subject: `${r.subject}-B` })));
  const day = await algo8Looks(sql, Date.parse("2027-04-05T00:02:00Z"));
  const look = of(day, joint).look!;
  assert.deepEqual([look.cell.meanD, look.cell.barsOk], [0, false]);
  const f = finishLook(entry(joint), [], look, ONES, "2027-04-05");
  assert.deepEqual([f.look.otherBarsOk, f.outcome.verdict], [false, "CONTINUE"]);
  assert.equal(day.family.read[0].said, "nothing confirmed yet");
});

test("the unit is the contract's first row: silent there, it is left out and counted under the other reading", async () => {
  const sql = await migratedDb();
  const [a, b] = weatherRows(1, 0.05).slice(0, 2);
  const silent = { ...a, detail: { ...a.detail, oursJoint: null, oursJointWhy: "reader off" } };
  await store(sql, [silent, b]);
  // Not units either: made after its due time; written before the shadows existed; a void.
  await store(sql, [{ ...a, subject: "KXHIGHCHI-LATE-K0", made_at: iso(Date.parse(a.due_at) + 1000) }, { ...a, subject: "KXHIGHCHI-OLD-K0", detail: { group: "Weather", ours: 0.3 } }, { ...a, subject: "KXHIGHCHI-VOID-K0", hit: null }]);
  const r = await algo8Looks(sql, Date.parse("2027-01-10T00:02:00Z"));
  const c = of(r, joint).counts;
  assert.deepEqual([c.units, c.graded, c.otherReading, c.silent], [1, 0, 1, { "reader off": 1 }]);
  assert.deepEqual([of(r, width).counts.units, of(r, width).counts.graded, r.family.common], [2, 1, 0]);
});

/** Made-up Props contracts: the refitted line, the shape `better` than it, ours a little worse or better than both. */
function propRows(n: number, days: number, better: number, oursOff: number): Row[] {
  const from = Date.parse("2026-12-30T18:00:00Z");
  return Array.from({ length: n }, (_, k) => {
    const day = k % days, hit = (k * 7 + day) % 10 < 5, side = hit ? 1 : -1, wave = 1 + (day % 3) / 10;
    return { kind: "crowd", subject: `${["KXNFLRSHYDS", "KXNFLRECYDS", "KXNFLREC"][k % 3]}-${k}`, slot: "d", made_at: iso(from + (day - 2) * DAY), due_at: iso(from + day * DAY), quoted: 0.5, hit, outcome: { value: "33 rushing yards", result: hit ? "yes" : "no" }, detail: { group: "Props", label: `A Player ${[20, 40, 60][k % 3]}+ rush`, ours: 0.45 + side * oursOff, oursLine: 0.45, oursShape: 0.45 + side * better * wave, shapeV: "props-shape-v1", pastGames: k % 2 ? 5 : 9, pastAverage: 40 } };
  });
}

test("2027-02-17, props-shape-v1: one kept look with its splits; better than the line but worse than ours is not enough", async () => {
  const sql = await migratedDb();
  await store(sql, propRows(1500, 12, 0.05, 0));
  const id = L.props.registerId;
  assert.equal(of(await algo8Looks(sql, Date.parse("2027-02-16T23:59:00Z")), id).look, null);
  const look = of(await algo8Looks(sql, Date.parse("2027-02-17T00:01:00Z")), id).look!;
  assert.deepEqual([look.cell.rows, look.cell.dueDays, look.cell.barsOk], [1500, 12, true]);
  const also = look.also as Record<string, Array<{ of: string; n: number }>>;
  assert.deepEqual(also.byPastGames.map((s) => [s.of, s.n]), [["3 to 6", 750], ["7 and more", 750]]);
  assert.deepEqual([also.byStat.length, also.byRungOverMean.length], [3, 3]);
  assert.equal(finishLook(entry(id), [], look, ONES, "2027-02-17").outcome.verdict, "PASSES");

  const other = await migratedDb();
  await store(other, propRows(1500, 12, 0.05, 0.2));
  const worse = of(await algo8Looks(other, Date.parse("2027-02-17T00:01:00Z")), id).look!;
  assert.ok(worse.cell.meanD! > 0 && worse.cell.barsOk === false);
  assert.equal(finishLook(entry(id), [], worse, ONES, "2027-02-17").outcome.verdict, "CONTINUE");
  assert.equal((await other`select 1 as x from kv where key like ${`${januaryLooks.keyPrefix}%`}`).length, 1);
});

test("the pace to a look", () => {
  assert.equal(paceTo(420, "2027-01-01", "2027-01-10", "2027-01-31"), 420 + 42 * 21);
  assert.equal(paceTo(420, "2027-01-01", "2027-01-02", "2027-01-31"), null);
  assert.equal(paceTo(0, null, "2027-01-02", "2027-01-31"), null);
});
