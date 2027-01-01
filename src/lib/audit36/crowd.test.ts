// audit36: the judges of five chances beside a price, on made-up rows in an in-memory Postgres.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { aliasImports } from "../test-pglite.ts";
import { freshStore, iso, joinsSettlement, spied, store, stream, type Row } from "../algo11/made-up.ts";
import { finishOnce } from "../algo11/cells.ts";

aliasImports();
const { CROWD, crowdAgain } = await import("./crowd.ts"), { crowdJudges } = await import("./crowd-judge.server.ts"), { readOnce } = await import("../algo11/once.server.ts");
const [GAS, RAIN, RAIN2, TEMP, TEMP2] = CROWD.map((r) => r.id) as [string, string, string, string, string];
const DAY = 86_400_000, get = async (sql: Sql, id: string, at: string, second?: typeof crowdAgain) => (await readOnce(sql, crowdJudges(sql, second), Date.parse(at), { only: id }))[0]!;
const row = (q: string, due: string, daysBefore: number, group: string, price: number, hit: boolean | null, more: Record<string, unknown>, outcome: Record<string, unknown> | null = null): Row =>
  ({ kind: "crowd", subject: q, slot: `${q}-${daysBefore}`, made_at: iso(Date.parse(due) - daysBefore * DAY), due_at: due, quoted: price, hit, outcome, detail: { group, ...more } });

test("the numbers are the register's", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; passRule: string; test: string }> }).entries;
  for (const r of CROWD) {
    const e = entries.find((x) => x.id === r.id)!;
    const words = [`Judged once on ${r.on}`, r.by === "day" ? `rows due before ${r.before}T00:00Z` : `settled before ${r.before}`, r.by === "day" ? `at least ${r.rows} rows on at least ${r.clusters} due days` : `at least ${r.clusters} settled questions and ${r.rows} rows`, r.by === "day" ? "clustered by due UTC day (CR1) >= 2.0, both halves" : ">= 2.0, and the whole-register"];
    for (const w of words) assert.ok(e.passRule.includes(w), `${r.id}: ${w}`);
    assert.ok(e.test.includes(`${r.said}`) && e.test.includes(`${r.group} crowd row`), r.id);
    assert.equal(r.lastOnly, e.test.includes("the last such row per subject"), r.id);
  }
  assert.equal(CROWD[2]!.moreDaysThan, 7);
});

/** `days` weekly due days of `each` rungs; the chance judged leans to the answer by `edge` more than its base does. */
function weekly(days: number, each: number, edge: number, group: string, of: (said: number, base: number) => Record<string, unknown>, price = (base: number) => base): Row[] {
  const r = stream(17), rows: Row[] = [];
  for (let i = 0; i < days; i++) for (let k = 0; k < each; k++) {
    const due = iso(Date.parse("2027-01-04T15:00:00Z") + i * 7 * DAY), y = r() < 0.5, base = 0.5 + 0.1 * (r() - 0.5), said = base + (y ? edge : -edge) + 0.1 * (r() - 0.5);
    // An older row says the opposite, and one written after the due time knows the answer: neither is read.
    rows.push(row(`Q${i}-${k}`, due, 3, group, price(base), y, of(y ? 0.05 : 0.95, base)), row(`Q${i}-${k}`, due, 1, group, price(base), y, of(said, base), { value: "3.10" }), row(`Q${i}-${k}`, due, -1, group, price(base), y, of(y ? 1 : 0, base)));
  }
  return rows;
}
const gas = (said: number, base: number) => ({ oursGas: said, baseGas: base, gasCentre: 3.05 });
test("gas: judged against its own table, the last row before the week's figure; counts only before the day", async () => {
  const sql = await freshStore();
  await store(sql, [...weekly(20, 6, 0.1, "Economy", gas, () => 0.9), row("VOID", "2027-02-01T15:00:00Z", 1, "Economy", 0.5, null, gas(0.5, 0.5)), row("LATE", "2027-06-29T00:00:00Z", 1, "Economy", 0.5, true, gas(0.9, 0.5)), row("OTHER", "2027-02-01T15:00:00Z", 1, "Climate", 0.5, true, gas(0.9, 0.5))]);
  const { spy, asked } = spied(sql), shut = await get(spy, GAS, "2027-06-29T23:00:00Z");
  assert.deepEqual([shut.look, shut.counts.units, shut.counts.graded, shut.counts.dueDays], [null, 121, 120, 20]);
  assert.ok(!asked.some(joinsSettlement) && !asked.some((q) => q.includes("quoted")), "counts only");
  const e = (await get(sql, GAS, "2027-06-30T01:00:00Z")).look!, also = e.also as { centreMiss: object; againstThePrice: { rows: number; baseMiss: number } };
  assert.deepEqual([e.cell.rows, e.cell.dueDays, e.cell.enough, e.cell.barsOk, finishOnce(e.cell, [0.5, 0.9]).verdict], [120, 20, true, true, "PASSES"]);
  assert.deepEqual([also.centreMiss, also.againstThePrice.rows], [{ weeks: 20, meanDollars: 0.05 }, 120]);
  assert.ok(also.againstThePrice.baseMiss > 0.3, "the price is read beside it, not as the base");
});
test("gas: no edge does not pass, and ninety-six rows are too few", async () => {
  for (const [days, edge, word] of [[20, -0.05, "DID NOT PASS"], [16, 0.1, "TOO FEW TO TELL"]] as const) {
    const sql = await freshStore();
    await store(sql, weekly(days, 6, edge, "Economy", gas));
    assert.equal(finishOnce((await get(sql, GAS, "2027-06-30T01:00:00Z")).look!.cell, []).verdict, word);
  }
});
test("rain: the first chance on every row it spoke, the second only with more than seven days left, the rest beside it", async () => {
  const sql = await freshStore(), rows = weekly(12, 6, 0.1, "Climate", (said) => ({ oursRain: said, oursRain2: said, rainDaysLeft: 9 }));
  // Half the questions have a later row close to the end: the second version is judged on the earlier one.
  const near = rows.filter((r, i) => i % 6 === 1).map((r): Row => ({ ...r, slot: `${r.slot}-near`, made_at: iso(Date.parse(r.due_at) - DAY / 2), detail: { ...r.detail, oursRain2: r.hit ? 0.1 : 0.9, rainDaysLeft: 7 } }));
  await store(sql, [...rows, ...near]);
  const one = (await get(sql, RAIN, "2027-06-30T01:00:00Z")).look!, two = (await get(sql, RAIN2, "2027-06-30T01:00:00Z")).look!, all = (two.also as { everyRow: { rows: number; mean: number }; main: { bands: unknown[] } });
  assert.deepEqual([one.cell.rows, one.cell.barsOk, two.cell.rows, two.cell.barsOk, all.everyRow.rows, all.main.bands.length], [72, true, 72, true, 72, 3]);
  assert.ok(all.everyRow.mean < two.cell.meanD!, "its worse late rows count beside it only");
  assert.equal((await get(sql, RAIN2, "2027-06-29T01:00:00Z")).counts.graded, 72);
});
test("the yearly temperature: rows of one question move together, three questions are needed, a late settlement is out", async () => {
  const r = stream(3), make = (questions: number, edge: number) => Array.from({ length: questions }, (_, i) => Array.from({ length: 30 }, (_, k) => { const y = i % 2 === 0, due = `${2027 + (i % 2)}-01-10T00:00:00Z`, x = 0.5 + (y ? edge : -edge) + 0.05 * (r() - 0.5); return row(`Y${i}`, due, 40 - k, "Climate", 0.5, y, { oursGtemp: x, oursGtemp2: x + (y ? 0.05 : -0.05) }); })).flat();
  const sql = await freshStore();
  await store(sql, make(4, 0.1));
  await sql`update estimates set graded_at = '2029-03-02T00:00:00Z' where subject = 'Y3'`;
  const e = (await get(sql, TEMP, "2029-03-31T00:00:00Z")).look!, b = (await get(sql, TEMP2, "2029-03-31T00:00:00Z")).look!;
  assert.deepEqual([e.cell.rows, e.cell.dueDays, e.cell.barsOk, (e.also as { lastRowOfEach: { rows: number } }).lastRowOfEach.rows], [90, 3, true, 3]);
  assert.ok((b.also as { againstTheFirstVersion: { mean: number } }).againstTheFirstVersion.mean > 0);
  const few = await freshStore();
  await store(few, make(2, 0.1));
  assert.deepEqual([(await get(few, TEMP, "2029-03-31T00:00:00Z")).look!.cell.enough, (await get(few, TEMP, "2029-03-30T00:00:00Z")).look], [false, null]);
});
test("a mistake planted in the second program keeps nothing", async () => {
  const sql = await freshStore();
  await store(sql, weekly(20, 6, 0.1, "Economy", gas));
  const e = await get(sql, GAS, "2027-06-30T01:00:00Z", (rule, rows) => crowdAgain({ ...rule, lastOnly: false }, rows));
  assert.deepEqual([e.look, /the two programs do not agree/.test(e.gate.why)], [null, true]);
});
