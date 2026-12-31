// earn11: the judging program on made-up sentences, and the finder still being the one that was sealed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { agreed, answersOf, judge, lotOf, low, sheet } from "./earn11-signs.mjs";

test("the finder is the sealed one: a mended finder is a new version with a new entry", () => {
  const seal = JSON.parse(readFileSync(new URL("../research/earn/round11-seals.json", import.meta.url), "utf8"));
  for (const [f, h] of Object.entries(seal.code)) assert.equal(createHash("sha256").update(readFileSync(new URL(`../${f}`, import.meta.url))).digest("hex"), h, f);
});
test("answers, a third reader and the bar", () => {
  assert.deepEqual([...answersOf("A001 Y\nA002  N\nnoise\n")], [["A001", "Y"], ["A002", "N"]]); assert.equal(agreed("Y", "Y"), "Y"); assert.equal(agreed("Y", "N", "N"), "N"); assert.equal(agreed("Y", "N", "U"), null);
  const units = Array.from({ length: 24 }, (_, i) => ({ id: `A${String(i + 1).padStart(3, "0")}`, text: i < 13 ? "We have identified a material weakness in our controls." : "We may find material weaknesses." })), all = (f) => new Map(units.map((u, i) => [u.id, f(i)]));
  const yes = all((i) => (i < 13 ? "Y" : "N")), r = judge(units, "weak", yes, yes, new Map()); assert.deepEqual([r.taken, r.right, r.there, r.answer], [13, 13, 13, "passed"]);
  const some = all((i) => (i < 4 ? "Y" : "N")); assert.equal(judge(units, "weak", some, some, new Map()).answer, "too few to tell"); assert.throws(() => judge(units, "weak", yes, some, new Map()), /no answer/); assert.ok(low(13, 13) > 0.75 && low(13, 13) < 0.8);
});
test("the lot: the sentences read before are to work on, the others are kept apart, and the sheet names nobody", () => {
  const rows = Array.from({ length: 30 }, (_, i) => JSON.stringify({ cik: String(9000 + i), rows: [{ a: `p${i}`, form: "10-K", filed: "2026-03-01", said: [{ section: "WARN", text: `A material weakness ${i}` }, { section: "New in Risk factors", text: "material weakness" }] }] })).join("\n"), l = lotOf(rows);
  assert.equal(l.work.length, 25); assert.equal(l.aside.length, 5); assert.deepEqual(lotOf(rows), l); assert.doesNotMatch(sheet(l.aside), /90\d\d|2026|10-K/);
});
