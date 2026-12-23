// learn2 stage 2: the likely-laggard jobs against an in-memory database with every migration applied (register
// 2026-12-20-learn2-laggard-forward): nothing before January 2027; the list of the month's first stored session,
// written once, from closes known on that day; graded once 120 sessions on against SPY; the record kept. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { nextSession, previousSession } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";

aliasImports();
const L = await import("./laggard.server.ts");
const G = await import("./laggard.ts");

function sessionsTo(day: string, n: number): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) { out.unshift(d); d = previousSession(d); }
  return out;
}

// A model whose chance rises with the first input (12-month momentum rank): the laggards are the weakest names.
const MODEL: import("./laggard.ts").Frozen = {
  version: "test",
  champion: { family: "rank", members: [{ model: { kind: "rank", w: [1] }, iso: { x: [-0.25, 0, 0.25, 0.5], p: [0.3, 0.45, 0.55, 0.7], n: 4 } }] },
  exMap: { x: [0.3, 0.45, 0.55, 0.7], p: [-0.06, -0.01, 0.01, 0.06], n: 4 },
};

async function insertCloses(sql: Awaited<ReturnType<typeof migratedDb>>, rows: Array<[string, string, number, number | null]>) {
  for (let i = 0; i < rows.length; i += 20_000) {
    const part = rows.slice(i, i + 20_000);
    await sql`insert into closes_daily (symbol, day, close, volume, adj_factor, source) select t.s, t.d::date, t.c, t.v, 1, 'test' from unnest(${part.map((r) => r[0])}::text[], ${part.map((r) => r[1])}::text[], ${part.map((r) => r[2])}::float8[], ${part.map((r) => r[3])}::float8[]) as t(s, d, c, v)`;
  }
}

// sig1 (register 2026-12-23-sig1-laggard-dollar-volume): closes_daily never stores a volume live (its writers insert
// null), so these tests store closes there with a null volume, as the live store does, and the session volumes in
// Marketstack's daily rows, which is where the live list now reads them.
async function insertMs(sql: Awaited<ReturnType<typeof migratedDb>>, rows: Array<[string, string, number, number]>) {
  for (let i = 0; i < rows.length; i += 20_000) {
    const part = rows.slice(i, i + 20_000);
    await sql`insert into marketstack_eod (symbol, day, close, volume) select t.s, t.d::date, t.c, t.v from unnest(${part.map((r) => r[0])}::text[], ${part.map((r) => r[1])}::text[], ${part.map((r) => r[2])}::float8[], ${part.map((r) => r[3])}::float8[]) as t(s, d, c, v) on conflict do nothing`;
  }
}
const liveShape = (rows: Array<[string, string, number, number]>) => rows.map((r): [string, string, number, number | null] => [r[0], r[1], r[2], null]);

test("the list: none before January 2027, then the month's first session's list, written once", async () => {
  const sql = await migratedDb();
  const first = "2027-01-04";
  const days = [...sessionsTo(first, 280), nextSession(first), nextSession(nextSession(first))];
  const rows: Array<[string, string, number, number]> = [];
  days.forEach((d, i) => rows.push(["SPY", d, 400 * 1.0003 ** i, 5e7]));
  const N = 330;
  for (let j = 0; j < N; j++) {
    const drift = (j - N / 2) / N / 100; // j = 0 falls hardest
    days.forEach((d, i) => rows.push([`T${String(j).padStart(3, "0")}`, d, 30 * Math.exp(drift * i) * (1 + ((i * 7 + j) % 5) * 0.002), 2e5]));
  }
  // Before the start: the latest stored session is in 2026.
  await insertCloses(sql, liveShape(rows.filter((r) => r[1] < "2027-01-01")));
  await insertMs(sql, rows.filter((r) => r[1] > "2026-11-20"));
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /no list before 2027-01-01/);
  await insertCloses(sql, liveShape(rows.filter((r) => r[1] === first)));
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /written once the next session is stored/);
  await insertCloses(sql, liveShape(rows.filter((r) => r[1] > first)));
  const run = await L.runLaggards(sql, { model: MODEL });
  assert.equal(run.ok, true, run.note);
  assert.match(run.note, /likely-laggard list 2027-01-04: 33 of 330 eligible/);
  const [est] = await sql<{ slot: string; detail: { rows: Array<[string, number, number, number]>; placebo: unknown[]; registerId: string } }>`select slot, detail from estimates where kind = ${G.LIST_KIND}`;
  assert.equal(est.slot, first);
  assert.equal(est.detail.registerId, G.LAGGARD_ID);
  assert.equal(est.detail.rows.length, 33);
  assert.equal(est.detail.placebo.length, 33);
  // The weakest third of names by trend fill the list; the strongest never appear.
  for (const [s] of est.detail.rows) assert.ok(Number(s.slice(1)) < 110, s);
  // The list's closes are the list day's, not later ones.
  const t000 = rows.find((r) => r[0] === "T000" && r[1] === first)!;
  const got = est.detail.rows.find((r) => r[0] === "T000");
  if (got) assert.ok(Math.abs(got[1] - t000[2]) < 1e-9);
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /already written/);
  const read = await L.readLaggards(sql);
  assert.equal(read.view?.day, first);
  assert.equal(read.view?.symbols.length, 33);
});

test("grading: once, 120 sessions on, against SPY after each name's own cost; the record is kept", async () => {
  const sql = await migratedDb();
  const day = "2027-02-01";
  const h = sessionAfter(day, 120);
  const detail = { registerId: G.LAGGARD_ID, version: "test", day, eligible: 300, cols: ["symbol", "close", "cost", "score"], rows: [["A", 10, 0.01, 0.1], ["B", 20, 0.005, 0.1]], placebo: [["C", 5, 0.01, 0]] };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${G.LIST_KIND}, 'stocks', ${day}, now(), 2, ${JSON.stringify(detail)}::jsonb)`;
  const before = previousSession(h);
  await insertCloses(sql, [["SPY", day, 100, 1], ["A", day, 10, 1], ["B", day, 20, 1], ["C", day, 5, 1], ["SPY", before, 108, 1], ["A", before, 9, 1]]);
  const wait = await L.runLaggardGrade(sql, { now: new Date("2027-08-01T00:00:00Z") });
  assert.equal(wait.graded, 0);
  assert.equal(wait.waiting, 1);
  await insertCloses(sql, [["SPY", h, 110, 1], ["B", h, 21, 1], ["C", h, 5.5, 1]]);
  const g = await L.runLaggardGrade(sql, { now: new Date("2027-08-02T00:00:00Z") });
  assert.equal(g.graded, 1);
  assert.equal(g.judged, null);
  const [row] = await sql<{ outcome: import("./laggard.ts").ListOutcome }>`select outcome from estimates where kind = ${G.LIST_KIND}`;
  // A stopped at 9 (its last close inside the window), B ended at 21: mean -2.5%, SPY +10%, mean cost 0.75%.
  assert.ok(Math.abs(row.outcome.L - (0.1 - -0.025 - 0.0075)) < 1e-9, String(row.outcome.L));
  assert.ok(Math.abs(row.outcome.placeboL! - (0.1 - 0.1 - 0.01)) < 1e-9);
  const again = await L.runLaggardGrade(sql, { now: new Date("2027-08-03T00:00:00Z") });
  assert.equal(again.graded, 0);
  const read = await L.readLaggards(sql);
  assert.equal(read.record?.lists, 1);
  assert.equal(read.verdict, null);
  assert.match(G.recordLine(read.record!), /^1 list graded: trailed SPY by 11\.8% over 120 sessions after costs/);
});

test("sig1: with the live store's shape (no volume in closes_daily) and no other stored volume, no stock is eligible; Marketstack's rows or the packs make it eligible", async () => {
  const sql = await migratedDb();
  const first = "2027-01-04";
  const days = [...sessionsTo(first, 280), nextSession(first)];
  const rows: Array<[string, string, number, number]> = [];
  days.forEach((d, i) => rows.push(["SPY", d, 400 * 1.0003 ** i, 5e7]));
  for (let j = 0; j < 330; j++) days.forEach((d, i) => rows.push([`T${String(j).padStart(3, "0")}`, d, 30 * (1 + ((i * 7 + j) % 5) * 0.002), 2e5]));
  await insertCloses(sql, liveShape(rows));
  const none = await L.runLaggards(sql, { model: MODEL });
  assert.match(none.note, /only 0 eligible names/);
  // That month is recorded as skipped (written once); the next month reads Marketstack's volumes.
  const feb = "2027-02-01";
  const more = [...sessionsTo(feb, 25).filter((d) => d > first), nextSession(feb)];
  const rows2: Array<[string, string, number, number]> = [];
  more.forEach((d, i) => { rows2.push(["SPY", d, 410 * 1.0003 ** i, 5e7]); for (let j = 0; j < 330; j++) rows2.push([`T${String(j).padStart(3, "0")}`, d, 30 * (1 + ((i * 3 + j) % 5) * 0.002), 2e5]); });
  await insertCloses(sql, liveShape(rows2.filter((r) => r[1] > nextSession(first))));
  // 9 stored sessions of 20 is too few; 12 is enough (median of 30 x 200,000 = $6M a day).
  const ms = rows2.filter((r) => r[0] !== "SPY" && r[1] <= feb);
  const last12 = new Set(more.filter((d) => d <= feb).slice(-12));
  await insertMs(sql, ms.filter((r) => last12.has(r[1]) && Number(r[0].slice(1)) < 200).filter((r) => [...last12].indexOf(r[1]) >= 3));
  await insertMs(sql, ms.filter((r) => last12.has(r[1]) && Number(r[0].slice(1)) >= 200));
  const run = await L.runLaggards(sql, { model: MODEL });
  assert.equal(run.ok, true, run.note);
  assert.match(run.note, /only 130 eligible names|of 130 eligible/);
});
