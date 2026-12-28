// algo7: the two January 2027 looks walked end to end on made-up rows: stored rows, counts before the day, the look read
// once, the whole-register bar, the row to commit and the ledger's word. In-memory Postgres, an injected clock, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { bh } from "../../../scripts/edge-ledger.mjs";
import { compute } from "../../../scripts/m6-register-fdr.mjs";
import { boundaries, designOf } from "../bp7/sequential.ts";
import { sequentialLedgerRead, sequentialRegisterCells } from "../bp7/sequential-looks.ts";
import { BP8_ROLE_Q_ENTRY, BP9_LATE_NEWS_ENTRY } from "../test-ledger.ts";
import { selfNotes7 } from "./self.ts";
import { bhOfFirst, finishLook, gateOf, roleQCell, type RoleUnit } from "./looks.ts";
import { januaryLooks as J } from "./params.ts";

aliasImports();
const { algo7Looks } = await import("./looks.server.ts");
const { algo7Store } = await import("./engine.server.ts");
const { bp9Check } = await import("../bp9/check.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const [H, DAY] = [3600_000, 86_400_000];
const iso = (t: number) => new Date(t).toISOString();
type Row = { kind: string; subject: string; slot: string; made_at: string; due_at: string; quoted: number; detail: Record<string, unknown>; hit: boolean | null };
const store = (sql: Sql, rows: Row[]) =>
  sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit)
    select kind, subject, slot, made_at, due_at, quoted, detail, hit from jsonb_to_recordset($1::jsonb) as x(kind text, subject text, slot text, made_at timestamptz, due_at timestamptz, quoted float8, detail jsonb, hit boolean)`, [JSON.stringify(rows)]);
/** Every statement the code sends, kept. */
function spied(sql: Sql) {
  const asked: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push(s.join("?")), sql(s, ...v)), { query: (t: string, v?: unknown[]) => (asked.push(t), sql.query(t, v)) }) as unknown as Sql;
  return { spy, asked };
}
/** The settlement itself picked out, not just whether there is one. */
const joinsSettlement = (q: string) => /\bhit\b(?! is not null)/.test(q);
const of = (r: Awaited<ReturnType<typeof algo7Looks>>, id: string) => r.entries.find((e) => e.registerId === id)!;

/** `n` made-up late-news contracts over `days` due days; `learned`: the later price moved toward what then happened. */
function lateRows(n: number, days: number, learned: number, graded = n): Row[] {
  const from = Date.parse("2026-12-30T18:00:00Z");
  return Array.from({ length: n }, (_, k) => {
    const day = k % days, hit = (k * 7 + day) % 10 < 5, kick = from + day * DAY, subject = `KXNFLREC-LATE-${k}`, due = iso(kick + 5 * H);
    const base = { subject, due_at: due };
    const move = (hit ? 1 : -1) * learned * (1 + (day % 3) / 10);
    return [
      { ...base, kind: "crowd", slot: "2026-12-29", made_at: iso(kick - 48 * H), quoted: 0.5, detail: { group: "Props", ours: 0.4 }, hit: k < graded ? hit : null },
      { ...base, kind: "props-news", slot: "inactives", made_at: iso(kick - H), quoted: 0.5 + move, detail: { group: "Props", ours: 0.4 }, hit: null },
    ];
  }).flat();
}
/** `n` made-up Questionable-teammate contracts; the last crowd row carries the figures, an older one carries others. */
function roleRows(n: number, days: number, better: number): Row[] {
  const from = Date.parse("2026-12-30T18:00:00Z");
  return Array.from({ length: n }, (_, k) => {
    const day = k % days, hit = (k * 3 + day) % 10 < 5, kick = from + day * DAY, base = { kind: "crowd", subject: `KXNFLRSHYDS-ROLE-${k}`, due_at: iso(kick + 5 * H), quoted: 0.5, hit };
    const moved = 0.4 + (hit ? 1 : -1) * better * (1 + (day % 3) / 10);
    return [
      { ...base, slot: "d1", made_at: iso(kick - 48 * H), detail: { group: "Props", ours: 0.4, oursRole: 0.4, oursRoleQ: 0.99, roleQMates: 1 } },
      { ...base, slot: "d2", made_at: iso(kick - 20 * H), detail: { group: "Props", ours: 0.4, oursRole: 0.4, oursRoleQ: moved, roleQMates: 1 } },
    ];
  }).flat();
}

test("a look opens on its date and at its row target, never before; the last look does not wait", () => {
  const d = designOf(BP9_LATE_NEWS_ENTRY);
  assert.deepEqual([gateOf(d, 0, 9999, "2027-01-07").open, gateOf(d, 0, 9999, "2027-01-07").checkpoint], [false, null]);
  const short = gateOf(d, 0, 449, "2027-01-08");
  assert.deepEqual([short.open, short.checkpoint, short.target], [false, 0, 450]);
  assert.match(short.why, /449 graded units are short of 450/);
  assert.equal(gateOf(d, 0, 450, "2027-01-08").open, true);
  assert.equal(gateOf(d, 1, 899, "2027-01-15").open, false);
  assert.equal(gateOf(d, 2, 10, "2027-02-17").open, true);
  assert.equal(gateOf(d, 3, 9999, "2027-03-01").why, "every checkpoint has been read");
  assert.equal(designOf(BP8_ROLE_Q_ENTRY).checkpoints[0].date, "2027-01-13");
});

test("bp8's cell by hand: d, the halves by due day, the 3-day floor and the entry's end", () => {
  const u = (day: number, role: number, roleQ: number, y: 0 | 1): RoleUnit => ({ due: iso(Date.parse("2027-01-04T01:00:00Z") + day * DAY), role, roleQ, y });
  const c = roleQCell([u(0, 0.4, 0.5, 1), u(1, 0.4, 0.5, 1), u(2, 0.4, 0.5, 1), u(3, 0.4, 0.5, 0)], 4);
  assert.deepEqual([c.rows, c.dueDays, c.meanD], [4, 4, Math.round(((3 * 0.11 - 0.09) / 4) * 1e5) / 1e5]);
  assert.deepEqual(c.halves, [0.11, 0.01]);
  assert.equal(c.barsOk, true);
  assert.equal(roleQCell([u(0, 0.4, 0.5, 1), u(1, 0.4, 0.45, 1)], 1).z, null);
  assert.equal(roleQCell([{ ...u(0, 0.4, 0.5, 1), due: J.roleQDueBefore }], 1).rows, 0);
});

test("the whole-register bar of a look equals the register's own correction", () => {
  const others = [0.0001, 0.00004, 0.02, ...new Array<number>(600).fill(1)];
  for (const p of [1e-6, 0.00005, 0.0002, 0.01, 0.5]) assert.ok(Math.abs(bhOfFirst([p, ...others]) - bh([p, ...others])[0]) < 1e-12, String(p));
});

test("2027-01-08, late news: counts before the day, counts while short of 450, then one kept look, the row and its word", async () => {
  const sql = await migratedDb();
  await store(sql, lateRows(500, 9, 0.2, 440));
  const id = J.lateNews;
  const { spy, asked } = spied(sql);
  const before = of(await algo7Looks(spy, Date.parse("2027-01-07T23:59:00Z")), id);
  assert.deepEqual([before.counts, before.gate.open, before.look], [{ units: 500, graded: 440, dueDays: 9 }, false, null]);
  const short = of(await algo7Looks(spy, Date.parse("2027-01-08T00:01:00Z")), id);
  assert.deepEqual([short.gate.open, short.look], [false, null]);
  // bp9's own check no longer reads a settlement on the day either.
  const check = await bp9Check(spy, Date.parse("2027-01-08T00:01:00Z"));
  assert.deepEqual([check.lateNews.checkpointDue, check.lateNews.cell], ["2027-01-08", null]);
  assert.ok(asked.length > 6 && !asked.some(joinsSettlement), "no statement reads how a contract settled");
  await sql`update estimates set hit = true where kind = 'crowd' and hit is null`;
  assert.equal(of(await algo7Looks(spy, Date.parse("2027-01-08T00:02:00Z"), { dry: true }), id).look, null);
  assert.ok(!asked.some(joinsSettlement));
  const first = of(await algo7Looks(spy, Date.parse("2027-01-08T00:03:00Z")), id);
  assert.ok(asked.some(joinsSettlement));
  assert.deepEqual([first.look!.checkpoint, first.look!.date, first.look!.cell.rows, first.look!.cell.dueDays], [0, "2027-01-08", 500, 9]);
  // The first reading stays, whatever is graded or turned over later.
  await sql`update estimates set hit = not hit where kind = 'crowd'`;
  assert.deepEqual(of(await algo7Looks(sql, Date.parse("2027-01-09T00:03:00Z")), id).look, first.look);

  const f = finishLook(BP9_LATE_NEWS_ENTRY, [], first.look!, new Array<number>(640).fill(1), "2027-01-08");
  assert.ok(Math.abs(f.boundary - boundaries([500 / 1300], 0.025, "obf").bounds[0]) < 1e-9);
  assert.deepEqual([f.look.rows, f.look.otherBarsOk, f.outcome.verdict], [500, true, "PASSES"]);
  const looks = { [id]: [f.look] };
  assert.equal(sequentialLedgerRead(BP9_LATE_NEWS_ENTRY, "2027-01-08", looks).verdict, "passed");
  // The register's own correction takes it and agrees with the bar worked out beforehand.
  const cells = sequentialRegisterCells([BP9_LATE_NEWS_ENTRY], "2027-01-08", looks);
  const entries = [{ id }, ...Array.from({ length: 640 }, (_, i) => ({ id: `other-${i}` }))];
  const out = compute(entries, new Map([[id, "passed"]]), [], bh, bh, cells);
  assert.equal(out.m, 641);
  assert.ok(Math.abs((out.perEntry[0].bestBh ?? 1) - f.registerP!) < 1e-4);
});

test("2027-01-13, Questionable teammate: the last row counts, one kept look; no effect is CONTINUE, a crossing without the register's bar too", async () => {
  const sql = await migratedDb();
  const id = J.roleQ;
  await store(sql, roleRows(200, 6, 0.1));
  // Not units: no Questionable teammate on the last row; a last row without a chance; a void.
  const [odd] = roleRows(1, 1, 0.1);
  await store(sql, [{ ...odd, subject: "A", detail: { ...odd.detail, roleQMates: 0 } }, { ...odd, subject: "B", detail: { ...odd.detail, oursRole: null } }, { ...odd, subject: "C", hit: null }]);
  const early = of(await algo7Looks(sql, Date.parse("2027-01-12T23:59:00Z")), id);
  assert.deepEqual([early.counts, early.look], [{ units: 201, graded: 200, dueDays: 6 }, null]);
  const { look } = of(await algo7Looks(sql, Date.parse("2027-01-13T00:01:00Z")), id);
  assert.deepEqual([look!.cell.rows, look!.cell.dueDays, look!.cell.barsOk], [200, 6, true]);
  // The older row's 0.99 would have made the mean gain negative: the last row was used.
  assert.ok(look!.cell.meanD! > 0);
  const pass = finishLook(BP8_ROLE_Q_ENTRY, [], look!, new Array<number>(640).fill(1), "2027-01-13");
  assert.equal(pass.look.rows, 200);
  assert.ok(["PASSES", "CONTINUE"].includes(pass.outcome.verdict));
  const at = (z: number) => finishLook(BP8_ROLE_Q_ENTRY, [], { ...look!, cell: { ...look!.cell, z } }, new Array<number>(640).fill(1), "2027-01-13");
  assert.deepEqual([at(0.4).outcome.verdict, at(5).outcome.verdict], ["CONTINUE", "PASSES"]);
  // Over the look's own boundary, under the whole-register bar: not a pass.
  const between = at(at(0.4).boundary + 0.1);
  assert.ok(between.stagewiseP! < 0.025 && between.registerP! > 0.05);
  assert.deepEqual([between.look.otherBarsOk, between.outcome.verdict], [false, "CONTINUE"]);
  assert.throws(() => finishLook(BP8_ROLE_Q_ENTRY, [between.look], look!, [], "2027-01-13"), /cannot follow/);
  assert.throws(() => finishLook(BP8_ROLE_Q_ENTRY, [], { ...look!, date: "2027-01-12" }, [], "2027-01-13"), /before its checkpoint/);
});

test("the nightly step reads a due look once, stores counts and never the figure", async () => {
  const sql = await migratedDb();
  await store(sql, lateRows(500, 9, 0.2));
  const night = Date.parse("2027-01-08T00:31:00Z");
  assert.equal((await algo7Store(sql, night)).wrote, false, "no engine night yet");
  for (const d of ["2027-01-07", "2027-01-08"]) await sql`insert into algo_nightly (night, version, summary) values (${d}::date, 'algo1-v1', '{}'::jsonb)`;
  const before = await algo7Store(sql, night - DAY);
  assert.match(before.note, /late news in Props 500 of 450, Questionable teammate in Props 0 of 150/);
  assert.equal((await sql`select 1 as x from kv where key like ${`${J.keyPrefix}%`}`).length, 0);
  assert.match((await algo7Store(sql, night)).note, /look kept/);
  assert.equal((await algo7Store(sql, night)).wrote, false);
  const [row] = await sql<{ b: string }>`select (summary->'algo7')::text as b from algo_nightly where night = '2027-01-08'`;
  assert.ok(row.b.includes("waiting to be recorded") && !/meanD|halves|"z"/.test(row.b));
});

test("the self notes: short before the date, short on it, and a kept look", () => {
  const d = designOf(BP9_LATE_NEWS_ENTRY);
  const line = (graded: number, today: string, kept: { date: string; rows: number } | null = null) => selfNotes7([{ registerId: J.lateNews, name: "late news", graded, dueDays: 2, gate: gateOf(d, 0, graded, today), kept }], today)[0];
  assert.match(line(92, "2026-12-29").look, /92 of 450 graded contracts for the look of 2027-01-08/);
  assert.match(line(92, "2026-12-29").why, /even on the date/);
  assert.match(line(92, "2027-01-08").why, /the count is short, so nothing is read/);
  assert.match(line(500, "2027-01-08", { date: "2027-01-08", rows: 500 }).look, /waiting to be recorded/);
});

test("the route is wired, inside the database window only", () => {
  const src = readFileSync(new URL("../../routes/api/jobs.ts", import.meta.url), "utf8");
  const at = src.indexOf('if (modeArg === "looks" || modeArg === "algo7-looks"');
  assert.ok(at > 0 && src.slice(at, at + 700).includes("tickWindowOpen(new Date())"));
});
