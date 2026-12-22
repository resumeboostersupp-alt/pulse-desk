// jobs1: the hand-kept tables' health items come well before their tests would turn CI red.
//   node --experimental-strip-types --test src/lib/hand-tables.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { handTableItems, handTables, RED_DAYS, WARN_DAYS } from "./hand-tables.ts";

test("each table's fail day matches its own test's rule", () => {
  const t = Object.fromEntries(handTables().map((x) => [x.id, x.failsOn]));
  assert.equal(t.network, "2027-02-21", "TABLE_CHECKED 2026-12-22 + 61 days (rows say \"not re-checked\" after 60)");
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(t.bls));
});

test("green until WARN_DAYS before, amber, then red from RED_DAYS before and after", () => {
  const tables = [{ id: "x", label: "the x table", failsOn: "2027-03-01", todo: "re-read x" }];
  const at = (d: string) => handTableItems(d, tables)[0];
  assert.equal(at("2027-01-01").level, "green");
  assert.equal(at("2027-01-15").level, "amber", `${WARN_DAYS} days before`);
  assert.equal(at("2027-02-15").level, "red", `${RED_DAYS} days before`);
  assert.equal(at("2027-03-05").level, "red");
  assert.match(at("2027-02-15").text, /^The x table needs re-reading: its test turns CI red in 14 days \(2027-03-01\)\.$/);
});
