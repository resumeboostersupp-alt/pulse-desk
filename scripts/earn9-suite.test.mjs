// earn9: the rule for a trend shared by an industry, on made-up companies. No request, no real company.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { byLot, drawItems, itemText, pack, quartersIn, runsOf, score, settle, unpack } from "./earn9-waves.mjs";
import { cellsAt, daysFor, luckLevel, luckRise, readingsOf } from "../src/lib/trends/waves.ts";

const TODAY = "2026-12-20", Q = ["2025Q2", "2025Q3", "2025Q4", "2026Q1", "2026Q2", "2026Q3"], END = { "2025Q2": "2025-06-30", "2025Q3": "2025-09-30", "2025Q4": "2025-12-31", "2026Q1": "2026-03-31", "2026Q2": "2026-06-30", "2026Q3": "2026-09-30" };
const day = (q, n = 35) => new Date(Date.parse(END[q]) + n * 86_400_000).toISOString().slice(0, 10);
/** `shows(i, q)`; `lag(i, q)`: days until the report is filed. */
const group = (name, n, shows, lag = () => 35) => Array.from({ length: n }, (_, i) => ({ id: `${name}${i}`, industry: name, readings: new Map(Q.map((q) => [q, { quarter: q, end: END[q], kinds: { "sales-slower": { day: day(q, lag(i, q)), shows: shows(i, q) } } }])) }));
const late = (q) => q >= "2026Q2", rest = group("Rest", 200, (i, q) => i % 10 === (late(q) ? 1 : 2)), find = (cs, i) => cs.find((c) => c.industry === i);

test("a wave: many of one industry start to show it; a line, with its shares beside the year before and the others", () => {
  const cos = [...group("Mills", 20, (i, q) => (late(q) ? i < 12 : i === 0)), ...group("Shops", 20, (i) => i % 10 === 3), ...rest], c = find(cellsAt(cos, "2026Q3", TODAY), "Mills");
  assert.equal(c.line, true); assert.deepEqual([c.shows, c.read, c.showsThen, c.readThen, c.came, c.went, c.others.read, c.others.shows], [12, 20, 1, 20, 11, 0, 220, 22]); assert.equal(find(cellsAt(cos, "2026Q3", TODAY), "Shops").line, false);
});
test("no wave: a share that was as high a year ago, a rise that everybody shares, too few companies", () => {
  assert.equal(find(cellsAt([...group("Mills", 20, (i) => i < 12), ...rest], "2026Q3", TODAY), "Mills").line, false, "always so high");
  const all = [...group("Mills", 20, (i, q) => late(q) && i < 12), ...group("Rest", 200, (i, q) => late(q) && i % 5 < 3)]; assert.equal(cellsAt(all, "2026Q3", TODAY).some((c) => c.line), false, "everybody");
  assert.equal(find(cellsAt([...group("Mills", 14, (i, q) => late(q)), ...rest], "2026Q3", TODAY), "Mills"), undefined, "14 companies say nothing");
});
test("filing season: only reports filed by the day count, a year before at the same point, and under half filed says nothing", () => {
  const slow = group("Mills", 40, (i, q) => late(q) && i < 24, (i, q) => (q === "2026Q3" && i >= 17 ? 90 : 35)); assert.equal(find(cellsAt([...slow, ...rest], "2026Q3", TODAY), "Mills"), undefined);
  assert.deepEqual(daysFor("2026Q3", TODAY), { now: "2026-12-14", then: "2025-12-14" }); assert.deepEqual(daysFor("2026Q3", "2026-11-14"), { now: "2026-11-14", then: "2025-11-14" });
  for (const q of ["2022Q4", "2023Q2", "2024Q1", "2025Q1", "2025Q3"]) assert.equal(daysFor(q, TODAY), null, `${q} would read 2023 or 2024`); assert.ok(daysFor("2025Q4", TODAY)); assert.deepEqual(quartersIn(rest, TODAY), ["2025Q4", "2026Q1", "2026Q2", "2026Q3"]);
});
test("the chances: whole-number counts by hand", () => {
  assert.ok(Math.abs(luckLevel(2, 2, 4, 2) - 1 / 6) < 1e-12); assert.ok(Math.abs(luckLevel(3, 0, 9, 4) - 1) < 1e-12);
  assert.ok(Math.abs(luckRise(2, 2, 4, 2, 1) - 1 / 6) < 1e-12); assert.ok(Math.abs(luckRise(2, 1, 4, 2, 1) - 3 / 6) < 1e-12); assert.ok(Math.abs(luckRise(2, -2, 4, 2, 1) - 1) < 1e-12);
});
test("a company that burns cash with no known months is not read, never a no", () => {
  const E = (i) => new Date(Date.UTC(2024, 9 + 3 * i, 0)).toISOString().slice(0, 10), made = (months) => Array.from({ length: 9 }, (_, i) => { const d = new Date(Date.parse(E(i)) + 35 * 86_400_000).toISOString().slice(0, 10); return { end: E(i), sales: {}, ni: [-5e6, d], cfo: [-4e6, d], shares: [5e7, d], ...(months ? { months: [i === 8 ? 6 : 20, d] } : {}) }; });
  const last = (m) => readingsOf(made(m)).get("2026Q3").kinds; assert.equal(last(false)["cash-low"], undefined); assert.equal(last(true)["cash-low"].shows, true); assert.equal(last(true)["shares-more"].shows, false);
});
test("by lot the wave is gone; both programs agree on every cell", () => {
  const cos = [...group("Mills", 20, (i, q) => (late(q) ? i < 12 : i === 0)), ...group("Shops", 30, (i, q) => (i * 7 + Q.indexOf(q)) % 9 === 0), ...rest], lots = byLot(cos, TODAY, 0, 20); assert.equal(lots.length, 20); assert.ok(lots.reduce((s, x) => s + x.lines, 0) <= 2); assert.deepEqual(byLot(cos, TODAY, 5, 7), lots.slice(5, 7));
  const dir = mkdtempSync(join(tmpdir(), "earn9-")), again = unpack(JSON.parse(JSON.stringify(pack(cos)))), cells = quartersIn(again, TODAY).flatMap((q) => cellsAt(again, q, TODAY)); writeFileSync(join(dir, "readings.json"), JSON.stringify(pack(cos))); writeFileSync(join(dir, "cells.json"), JSON.stringify({ cells }));
  const r = JSON.parse(execFileSync("python3", ["-I", fileURLToPath(new URL("./earn9-second.py", import.meta.url)), dir, TODAY], { encoding: "utf8" })); assert.equal(r.differ, 0); assert.equal(r.cells, cells.length); assert.equal(r.lines, 2);
});
test("the draw: one line a run, no industry, kind or date in the items; the answers and the bar", () => {
  const cos = [...group("Mills", 20, (i, q) => (late(q) ? i < 12 : i === 0)), ...rest], cells = quartersIn(cos, TODAY).flatMap((q) => cellsAt(cos, q, TODAY)); assert.deepEqual(runsOf(cells.filter((c) => c.line)).map((r) => r.map((c) => c.quarter)), [["2026Q2", "2026Q3"]]);
  const items = drawItems(cells); assert.equal(items.filter((c) => c.line).length, 1); assert.equal(items.length, 2); assert.doesNotMatch(items.map(itemText).join("\n"), /Mills|Rest|sales|20\d\d/);
  assert.deepEqual(settle([["a", "G01 yes\nG02 no\n"], ["b", "G01 yes\nG02 yes\n"], ["c", "G02 no\n"]]), { G01: "yes", G02: "no" }); assert.throws(() => settle([["a", "G01 maybe"]]), /no answer/);
  const many = Array.from({ length: 24 }, (_, i) => ({ id: `G${i}`, line: i < 12 })), all = (n) => Object.fromEntries(many.map((c, i) => [c.id, i < n ? "yes" : "no"])); assert.equal(score(many, all(12)).answer, "passed"); assert.equal(score(many, all(18)).answer, "did not pass"); assert.equal(score(many.slice(1), all(12)).answer, "too few to tell");
});
