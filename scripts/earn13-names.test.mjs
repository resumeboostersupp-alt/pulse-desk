// earn13: the drawing and the judging of who names whom, on made-up rows. No request.
import assert from "node:assert/strict";
import { test } from "node:test";
import { KINDS, answersOf, drawn, judge, sheet } from "./earn13-names.mjs";

const row = (cik, n, place, name, filed = "2026-05-01") => ({ cik: String(cik), paper: `p${cik}-${n}`, form: "10-Q", filed, place, name, text: `We compete with ${name}, line ${place}.` });
test("the lot: at most two a company, never the same name twice, none of the companies left out, no closed year", () => {
  const rows = [row(1, 1, 0, "Aa"), row(1, 1, 1, "Aa"), row(1, 2, 0, "Bb"), row(1, 3, 0, "Cc"), row(2, 1, 0, "Aa"), row("0003", 1, 0, "Aa"), row(4, 1, 0, "Aa", "2024-05-01")], l = drawn("kept", [rows], ["3"]);
  assert.deepEqual(l.units.map((u) => u.cik).sort(), ["1", "1", "2"]); assert.equal(new Set(l.units.filter((u) => u.cik === "1").map((u) => u.name)).size, 2); assert.equal(l.enough, false);
  assert.deepEqual(drawn("kept", [[...rows].reverse()], ["3"]), l, "the order of the file changes nothing");
  assert.equal(drawn("whole", [rows], ["3"]).units.length, 2); assert.ok(!/p1-|10-Q|2026/.test(sheet(l.units)), "no paper, form or day on the sheet");
});
test("the second year is used only when the first is too small", () => {
  const many = (from, n, filed) => Array.from({ length: n }, (_, i) => row(from + i, 1, 0, "Aa", filed)), older = many(5000, 50, "2025-05-01");
  assert.equal(drawn("kept", [many(1, 300), older], []).left, 300); assert.equal(drawn("kept", [many(1, 299), older], []).left, 349); assert.equal(drawn("kept", [many(1, 900), older], []).units.length, 400);
});
test("the judging: each answer is settled by itself, and a kind with under twelve is too few", () => {
  const units = Array.from({ length: 30 }, (_, i) => ({ id: `A${String(i + 1).padStart(3, "0")}`, name: "Aa", text: String(i) })), finder = (t) => ({ tie: Number(t) < 20 ? "rival" : null, turn: null });
  const all = (f) => answersOf(units.map((u, i) => `${u.id} ${f(i)}`).join("\n")), a = all((i) => (i < 19 ? "R 0" : "N 0")), b = all((i) => (i === 25 ? "C B" : i < 19 ? "R 0" : "N 0")), c = answersOf("A026 S 0"), r = judge(units, a, b, c, 30, finder);
  assert.deepEqual([r.differed, r.unclear.tie, r.unclear.turn, r.by.rival.taken, r.by.rival.right, r.by.rival.there, r.by.rival.answer, r.by.customer.answer], [1, 1, 0, 20, 19, 19, "passed", "too few to tell"]); assert.deepEqual(r.by.rival.wrong, ["A020"]);
  assert.equal(judge(units, a, b, c, 31, finder).by.rival.answer, "too few to tell"); assert.throws(() => judge(units, a, b, new Map(), 30, finder)); assert.equal(KINDS.length, 6);
  assert.equal(answersOf("A001 C B\nA002 X 0\nnote: A003\nA004 N").size, 1);
});
