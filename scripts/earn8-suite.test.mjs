// earn8: the lot, the sheet, the settling of the readers' answers and the count, on made-up companies. No request, no real company.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PAIRS, drawLot, score, settle, sheetOf } from "./earn8-numbers.mjs";

const END = (i) => new Date(Date.UTC(2018, 3 + 3 * i, 0)).toISOString().slice(0, 10), DAY = (i) => new Date(Date.parse(END(i)) + 35 * 86_400_000).toISOString().slice(0, 10);
const made = (f) => Array.from({ length: 16 }, (_, i) => ({ end: END(i), sales: { Revenues: [f(i) * 1e6, DAY(i)] }, ni: [5e6, DAY(i)], cfo: [9e6, DAY(i)], shares: [50e6, DAY(i)] }));
const cos = new Map(Array.from({ length: 60 }, (_, c) => [String(100 + c), made((i) => (c % 2 ? 100 : 100 * 1.01 ** (i * i / 4)))]));
const NETS = [["up", 12, (q, t) => q[t].sales.Revenues[0] > q[t - 4].sales.Revenues[0]], ["any", 18, () => true]];

test("the lot: one unit a company, a sixth of each group to work on, the same lot twice, closed years out", () => {
  const a = drawLot(cos, NETS), all = [...a.work, ...a.aside]; assert.deepEqual(drawLot(cos, NETS), a); assert.equal(all.length, 30); assert.equal(a.work.length, 5); assert.equal(new Set(all.map((u) => u.cik)).size, 30);
  assert.ok(all.every((u) => !/^202[34]/.test(DAY(cos.get(u.cik).findIndex((q) => q.end === u.end))))); assert.deepEqual(all.filter((u) => u.net === "up").map((u) => Number(u.cik) % 2), Array(12).fill(0));
});
test("the sheet tells no name, no number of the company and no date", () => {
  const s = sheetOf("W001", cos.get("100"), 12); assert.equal(s.split("\n").length, 10); assert.doesNotMatch(s, /20\d\d-|Revenues/); assert.match(s, /^## W001\n-8 \| /);
});
test("two readers agree, a third settles, three answers are unclear; an unsettled one stops the count", () => {
  const dir = mkdtempSync(join(tmpdir(), "earn8-")); mkdirSync(join(dir, "labels")); const put = (f, t) => writeFileSync(join(dir, "labels", f), t), [name] = PAIRS[0]; assert.equal(name, "sales");
  put("a-1.txt", "W001 U N N N N\nW002 U N N N N\nW003 U N N N N\n"); put("b-1.txt", "W001 U N N N N\nW002 X N N N N\nW003 D N N N N\n"); assert.equal(settle(dir).W002[0], "U/X");
  const lot = [{ id: "W001", net: "up", cik: "100", end: END(12) }, { id: "W002", net: "up", cik: "102", end: END(12) }, { id: "W003", net: "up", cik: "101", end: END(12) }]; assert.throws(() => score(cos, lot, settle(dir)), /nobody settled/);
  put("c-1.txt", "W002 X N N N N\nW003 N N N N N\n"); const truth = settle(dir); assert.deepEqual([truth.W001[0], truth.W002[0], truth.W003[0]], ["U", "X", "?"]);
  const r = score(cos, lot, truth).kinds["sales-faster"]; assert.deepEqual([r.taken, r.right, r.there, r.unclear, r.answer], [2, 1, 1, 1, "too few to tell"]); put("a-2.txt", "W004 U N\n"); assert.throws(() => settle(dir), /no answer/);
});
