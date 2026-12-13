// "Today's 10" collector step against an in-memory database: the view, the once-a-session record, and grading from
// explosive4's own labels. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { nextSession } from "./nyse-calendar.ts";
import { E4_DAY_KIND, E4_VIEW_KEY, type E4Day, type E4Outcome, type E4Row, type E4View } from "./explosive4.ts";
import { SPARK_KIND, TODAY_VIEW_KEY, TOP_KIND, type SparkGrade, type SparkRec, type TodayView, type TopGrade, type TopRec } from "./explosive-today.ts";

aliasImports();
const { collectExplosiveToday, readExplosiveToday, todayRows } = await import("./explosive-today.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const D = "2026-12-14";
const N = 40;
const ids = Array.from({ length: N }, (_, i) => `S${String(i).padStart(2, "0")}`);
const row = (id: string, i: number): E4Row => ({ id, yahoo: id, name: `${id} Inc.`, group: "stocks", cls: "stock", band: "under10", price: 2 + i, barDay: D, p: (N - i) / (N + 1), movePct: 25, reasons: ["Swinging a lot day to day"], catalyst: null, implied: null, context: [] });
const x4 = (i: number) => [Math.log(0.02 + ((i * 7) % N) / 400), 0, 0.5, 0, 0, 0, 0.1, 0, 0, 1, Math.log(500_000 * (i + 1) + 1), 2];
const kv = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

async function seed(sql: Db, built = true) {
  const view: E4View = { v: 1, builtAt: `${D}T22:00:00Z`, stocks: { day: D, rows: ids.map(row), scored: N, note: null }, assets: { day: null, rows: [], scored: 0, note: null } };
  await kv(sql, E4_VIEW_KEY, view);
  await kv(sql, "explosive-board-stage", { day: D, built, bars: Object.fromEntries(ids.map((s, i) => [s, { day: D, close: 2 + i, x4: x4(i) }])) });
  await kv(sql, "explosive-board", { universe: { eligible: 3722, shortlist: 150, charted: N } });
  await kv(sql, "cheap-context", { symbols: { S00: { chart: { at: 1, data: { splits: [{ day: "2026-10-01", numerator: 1, denominator: 10, reverse: true }], last: null } } } }, finra: null });
  // The session before: S01..S39 and a stock that has since left.
  const prev: E4Day = { day: "2026-12-11", group: "stocks", v: "t", rows: [...ids.slice(1), "GONE"].map((s, i) => [s, s, 0.5 - i / 100, null, 0.25, "2026-12-11"]) };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${E4_DAY_KIND}, 'stocks', '2026-12-11', now(), 40, ${JSON.stringify(prev)}::jsonb)`;
}

test("the view: places, the shortlist counts, joins and leavers, trading figures and risks from the store", async () => {
  const sql = await migratedDb();
  await seed(sql, false);
  const note = await collectExplosiveToday(sql, { now: new Date(`${D}T22:30:00Z`) });
  assert.match(note, /40 rows for 2026-12-14, 1 joined, 1 left/);
  const v = (await readExplosiveToday(sql))!;
  assert.equal(v.rows.length, N);
  assert.deepEqual(v.universe, { eligible: 3722, shortlist: 150, charted: N });
  assert.deepEqual(v.joined, ["S00"]);
  assert.deepEqual(v.left, ["GONE"]);
  assert.equal(v.prevDay, "2026-12-11");
  const top = v.rows[0];
  assert.equal(top.id, "S00");
  assert.equal(top.rank, 1);
  assert.equal(top.isNew, true);
  assert.ok(Math.abs(top.dollarVol! - 500_000) < 1);
  assert.match(top.risks.join("|"), /Thin trading/);
  assert.match(top.risks.join("|"), /Reverse split 1-for-10/);
  assert.equal(top.filingsRead, true);
  assert.equal(v.rows[1].filingsRead, false, "a stock the context store has not read says so");
  assert.equal(v.rows[1].rankWas, 1);
  assert.ok(v.rows.every((r) => r.swingsRank != null && r.tick != null));
  const [n] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${TOP_KIND}`;
  assert.equal(n.n, 0, "no record until the board has finished the session");
});

test("the record is written once when the session is finished, and never for a session before the first counted day", async () => {
  const sql = await migratedDb();
  await seed(sql, true);
  assert.match(await collectExplosiveToday(sql, { now: new Date(`${D}T22:30:00Z`) }), /record for 2026-12-14 written \(40 names/);
  assert.doesNotMatch(await collectExplosiveToday(sql, { now: new Date(`${D}T23:00:00Z`) }), /record for/);
  const recs = await sql<{ detail: unknown }>`select detail from estimates where kind = ${TOP_KIND}`;
  assert.equal(recs.length, 1);
  const rec = asJson<TopRec>(recs[0].detail);
  assert.deepEqual(rec.model10, ids.slice(0, 10));
  assert.equal(rec.model50.length, N);
  assert.equal(rec.random10.length, 10);
  const v = asJson<TodayView>((await sql<{ value: unknown }>`select value from kv where key = ${TODAY_VIEW_KEY}`)[0].value);
  assert.equal(v.tally!.written, 1);
  assert.equal(v.tally!.graded, 0);

  const early = await migratedDb();
  const view: E4View = { v: 1, builtAt: "x", stocks: { day: "2026-12-11", rows: ids.map(row), scored: N, note: null }, assets: { day: null, rows: [], scored: 0, note: null } };
  await kv(early, E4_VIEW_KEY, view);
  await kv(early, "explosive-board-stage", { day: "2026-12-11", built: true, bars: Object.fromEntries(ids.map((s, i) => [s, { x4: x4(i) }])) });
  await collectExplosiveToday(early, { now: new Date("2026-12-12T02:00:00Z") });
  assert.equal((await early`select 1 from estimates where kind = ${TOP_KIND}`).length, 0);
});

test("a session is graded only once explosive4's own record carries labels, with the largest move from stored closes", async () => {
  const sql = await migratedDb();
  await seed(sql, true);
  await collectExplosiveToday(sql, { now: new Date(`${D}T22:30:00Z`) });
  const e4: E4Day = { day: D, group: "stocks", v: "t", rows: ids.map((s, i) => [s, s, (N - i) / (N + 1), null, 0.25, D]) };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${E4_DAY_KIND}, 'stocks', ${D}, now(), ${N}, ${JSON.stringify(e4)}::jsonb)`;
  await collectExplosiveToday(sql, { now: new Date(`${D}T23:30:00Z`) });
  assert.equal((await sql`select 1 from estimates where kind = ${TOP_KIND} and graded_at is not null`).length, 0, "ungraded labels grade nothing");
  const big: Record<string, 0 | 1> = Object.fromEntries(ids.map((s, i) => [s, i < 3 ? 1 : 0]));
  const out: E4Outcome = { gradedAt: "t", big, missing: 0 };
  await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where kind = ${E4_DAY_KIND} and slot = ${D}`;
  let d = D;
  for (let k = 0; k <= 10; k++) {
    await sql`insert into closes_daily (symbol, day, close, volume, adj_factor, source) values ('S00', ${d}::date, ${k === 4 ? 14 : 10}, 1, 1, 't')`;
    d = nextSession(d);
  }
  assert.match(await collectExplosiveToday(sql, { now: new Date("2026-12-30T02:00:00Z") }), /1 session graded/);
  const [g] = await sql<{ outcome: unknown; hit: boolean | null }>`select outcome, hit from estimates where kind = ${TOP_KIND}`;
  const grade = asJson<TopGrade>(g.outcome);
  assert.equal(grade.model10.n, 10);
  assert.equal(grade.model10.big, 3);
  assert.equal(grade.model10.withCloses, 1);
  assert.ok(Math.abs(grade.model10.meanMax! - 0.4) < 1e-9);
  assert.equal(grade.all.n, N);
  const v = (await readExplosiveToday(sql))!;
  assert.equal(v.tally!.graded, 1);
  assert.equal(v.tally!.model10.big, 3);
});

test("while the board reads a newer session the kept list shows no trading or swing figure from the wrong day", () => {
  const rows = todayRows({ view: { day: "2026-12-11", rows: ids.slice(0, 3).map(row), scored: 3, note: null }, stage: { day: D, bars: Object.fromEntries(ids.map((s, i) => [s, { x4: x4(i) }])) }, context: null, prev: null, today: D });
  assert.ok(rows.every((r) => r.dollarVol == null && r.sd20 == null && r.swingsRank == null));
  assert.ok(rows.every((r) => !r.isNew), "with no earlier list nothing is new");
});

test("the spark record: written once from 2026-12-15 with each top-tenth name's report flag, graded from explosive4's labels", async () => {
  const sql = await migratedDb();
  const day = "2026-12-15";
  const many = Array.from({ length: 120 }, (_, i) => `M${String(i).padStart(3, "0")}`);
  const rows = many.map((id, i): E4Row => ({ ...row(id, i), barDay: day, p: (120 - i) / 121, catalyst: i % 4 === 0 ? { what: "earnings (confirmed)", date: "2026-12-18", source: "x" } : null }));
  await kv(sql, E4_VIEW_KEY, { v: 1, builtAt: "x", stocks: { day, rows, scored: 120, note: null }, assets: { day: null, rows: [], scored: 0, note: null } } satisfies E4View);
  await kv(sql, "explosive-board-stage", { day, built: true, bars: Object.fromEntries(many.map((s, i) => [s, { x4: x4(i % N) }])) });
  assert.match(await collectExplosiveToday(sql, { now: new Date(`${day}T22:30:00Z`) }), /spark record for 2026-12-15 written \(12 top names, 3 reporting\)/);
  assert.doesNotMatch(await collectExplosiveToday(sql, { now: new Date(`${day}T23:00:00Z`) }), /spark record for/);
  const [r] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${SPARK_KIND}`;
  const rec = asJson<SparkRec>(r.detail);
  assert.deepEqual(rec.top.filter((t) => t[2] === 1).map((t) => t[0]), ["M000", "M004", "M008"]);
  const e4: E4Day = { day, group: "stocks", v: "t", rows: many.map((s, i) => [s, s, (120 - i) / 121, null, 0.25, day]) };
  const out: E4Outcome = { gradedAt: "t", big: Object.fromEntries(many.map((s, i) => [s, i < 4 ? 1 : 0])), missing: 0 };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome) values (${E4_DAY_KIND}, 'stocks', ${day}, now(), 120, ${JSON.stringify(e4)}::jsonb, now(), ${JSON.stringify(out)}::jsonb)`;
  assert.match(await collectExplosiveToday(sql, { now: new Date("2026-12-31T02:00:00Z") }), /1 spark session graded/);
  const [g] = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${SPARK_KIND}`;
  const grade = asJson<SparkGrade>(g.outcome);
  assert.equal(grade.with.n, 3);
  assert.equal(grade.with.big, 1);
  assert.equal(grade.without.n, 9);
  assert.equal(grade.without.big, 3);
  const v = (await readExplosiveToday(sql))!;
  assert.equal(v.spark!.graded, 1);
  assert.equal(v.spark!.counting, 1);
});
