// earn12: the sentence picked from a whole report, and its small store: off by default, one row a company, an end.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanBatch, storeBatch } from "../filings/reader.server.ts";
import { VERSION } from "../filings/define.ts";
import { setSwitch } from "../history/switches.ts";
import { KEEP_DAYS, keepPicked, pickedHeld, pickedLot } from "./picked.server.ts";
import { CLIP, cleanPicked, pickSaid } from "./picked.ts";

const WEAK = "We have identified a material weakness in our internal control over financial reporting.", DOUBT = "These factors raise substantial doubt about our ability to continue as a going concern.";
const acc = (n: number) => `0000000001-26-${String(n).padStart(6, "0")}`, row = (n: number, cik: string, filed: string, mw: string | null = WEAK) => ({ accession: acc(n), cik, form: "10-K", filed, gc: null, mw });
const NOW = Date.parse("2026-12-31T12:00:00Z");

test("the standing words come first in the report; the sentence that states it is picked", () => {
  const text = `Our audit included assessing the risk that a material weakness exists, and testing controls.\nManagement evaluated whether there are conditions that raise substantial doubt about our ability to continue as a going concern. ${DOUBT}\n${WEAK} We have identified a material weakness in inventory.`;
  assert.deepEqual(pickSaid(text), { gc: DOUBT, mw: WEAK }); assert.deepEqual(pickSaid("Our controls are effective. We are well."), { gc: null, mw: null });
  assert.equal(pickSaid(`${WEAK.slice(0, -1)} ${"and more ".repeat(80)}.`).mw?.length, CLIP);
});
test("rows that are not rows are dropped", () => {
  assert.deepEqual(cleanPicked([row(1, "0007", "2026-03-01"), { ...row(2, "8", "2026-03-01"), form: "8-K" }, null, "x", { ...row(3, "9", "soon") }]).map((r) => r.cik), ["7"]);
});
test("the store: nothing while off; then the newest report of each company; old rows go", async () => {
  const sql = await migratedDb();
  assert.equal(await keepPicked(sql, [row(1, "7", "2026-03-01")], NOW), 0); await setSwitch(sql, "report-said", true);
  assert.equal(await keepPicked(sql, [row(1, "7", "2026-03-01"), row(2, "7", "2026-05-01", null), row(3, "8", "2026-05-01"), row(4, "9", "2025-01-01")], NOW), 2, "one a company; none older than the days kept");
  assert.equal(await keepPicked(sql, [row(1, "7", "2026-03-01")], NOW), 0, "an older report never replaces a newer one");
  const held = await pickedHeld(sql); assert.deepEqual([held.on, held.reports, held.weak, held.doubt], [true, 2, 1, 0]); assert.ok(held.bytes > 0);
  assert.deepEqual((await pickedLot(sql)).rows.map((r) => [r.cik, r.paper, r.weak]), [["8", acc(3), WEAK]]);
  await keepPicked(sql, [row(5, "10", "2027-12-01")], NOW + (KEEP_DAYS + 1) * 86_400_000); assert.deepEqual((await pickedLot(sql)).rows.map((r) => r.cik), ["10"]);
});
test("the job's batch carries them and the site keeps them beside the registered events", async () => {
  const sql = await migratedDb(), today = new Date().toISOString().slice(0, 10), b = cleanBatch({ version: VERSION, said: [row(1, "7", today)] }); assert.ok(b);
  assert.equal((await storeBatch(sql, b)).said, undefined, "off"); await setSwitch(sql, "report-said", true); assert.equal((await storeBatch(sql, b)).said, 1);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from filing_events`)[0]?.n, 0);
});
