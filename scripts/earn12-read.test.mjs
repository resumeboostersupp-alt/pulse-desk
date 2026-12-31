// earn12: the lots and the judging on made-up sentences, and the finders still being the ones that were sealed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { drawn as drawnDoubt } from "./earn12-doubt.mjs";
import { CODE4 } from "./earn12-weak4.mjs";
import { CODE, FINDER, LOT, drawn, judge } from "./earn12-read.mjs";

const rows = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ cik: String(9000 + i), paper: `p${i}`, form: "10-K", filed: "2026-03-01", text: `Sentence ${i}.`, ...over }));
test("the finders are the sealed ones: a mended finder is a new version with a new entry", () => {
  for (const [file, code] of [["round12-seals.json", CODE], ["round12-seals-ws4.json", CODE4]]) {
    const seal = JSON.parse(readFileSync(new URL(`../research/earn/${file}`, import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(seal.code), code);
    for (const f of code) assert.equal(createHash("sha256").update(readFileSync(new URL(`../${f}`, import.meta.url))).digest("hex"), seal.code[f], f);
  }
});
test("the lots: one sentence a company, none of a company that goes out, no paper of a closed year, the same each time", () => {
  const l = drawn([...rows(420), ...rows(5), ...rows(3, { cik: "5", filed: "2024-02-01" })], ["0009000", "9001"]);
  assert.equal(l.left, 418); assert.equal(l.units.length, LOT); assert.equal(new Set(l.units.map((u) => u.cik)).size, LOT);
  assert.ok(!l.units.some((u) => ["9000", "9001", "5"].includes(u.cik))); assert.deepEqual(drawn([...rows(420)].reverse(), ["9000", "9001"]).units, l.units);
  assert.equal(drawnDoubt(rows(200), ["9000"]).units.length, 150);
});
test("the bar: right, found, and too few", () => {
  const units = rows(160).map((r, i) => ({ id: `A${String(i + 1).padStart(3, "0")}`, ...r, text: i < 20 ? "We have identified a material weakness in our controls." : "We may find material weaknesses." })), says = (f) => new Map(units.map((u, i) => [u.id, f(i) ? "Y" : "N"])), none = new Map();
  const r = judge(units, FINDER.weak, says((i) => i < 20), says((i) => i < 20), none); assert.deepEqual([r.taken, r.right, r.there, r.answer], [20, 20, 20, "passed"]);
  assert.equal(judge(units, FINDER.weak, says((i) => i < 15), says((i) => i < 15), none).answer, "did not pass");
  assert.equal(judge(units, FINDER.weak, says((i) => i < 40), says((i) => i < 40), none).answer, "did not pass");
  assert.equal(judge(units.slice(0, 100), FINDER.weak, says((i) => i < 20), says((i) => i < 20), none).answer, "too few to tell");
  assert.throws(() => judge(units, FINDER.weak, says((i) => i < 20), says((i) => i < 19), none), /no answer/);
});
