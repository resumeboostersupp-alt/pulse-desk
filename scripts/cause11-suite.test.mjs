// cause11: the one scoring of 2026-12-30-cause2-what-was-left. The stored run keeps the registered bar, the words of the stock
// page and the ledger stand on it, and the description beside it is made the same way twice. No request, no clock.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), text = (f) => readFileSync(join(root, f), "utf8"), read = (f) => JSON.parse(text(f)), ID = "2026-12-30-cause2-what-was-left";

test("the stored scoring: 20 cells, each answer by the registered bar, on the counts written down before it", () => {
  const r = read("research/cause/round11.json"), c = read("research/cause/round11-check.json"); assert.equal(r.registerId, ID); assert.equal(r.cells.length, 20);
  for (const [i, x] of r.cells.entries()) {
    const h = Object.values(x.halves), few = h.some((y) => y.stockDays < 300 || y.sessions < 150), on = x.correctedOn <= 0.05 && h.every((y) => y.after > 0 && y.after > y.spy), back = x.correctedBack <= 0.05 && h.every((y) => y.before < 0 && y.before < y.spy);
    assert.equal(x.answer, few ? "too few to tell" : on ? "goes on" : back ? "gives back" : "did not hold up", x.cell);
    const k = c.cells.list[i]; assert.equal(k.cell, x.cell); assert.deepEqual(h.map((y) => [y.stockDays, y.sessions]), [k["2019 to 2022"], k["2025 and 2026"]], x.cell); assert.equal(k.canBeAnswered, !few);
  }
  const n = (w) => r.cells.filter((x) => x.answer === w).length; assert.deepEqual([n("did not hold up"), n("too few to tell")], [5, 15]);
});

test("the check before it: the registered list and not the withdrawn one, and whole", () => {
  const c = read("research/cause/round11-check.json"), d = read("research/cause/cause2-days.json"), e = read("research/register.json").entries.find((x) => x.id === "2026-12-30-cause2-days-drawn-again");
  assert.equal(c.list.sha256, e.now.sha256); assert.equal(c.list.sha256, d.sha256); assert.notEqual(c.list.sha256, e.withdrawn.sha256); assert.equal(c.read.notRead, 0); assert.equal(c.lots.closedYears, 0); assert.equal(c.lots.after1December2026, 0);
});

test("the stock page's words and the ledger say what the run says", async () => {
  const { LEFT, leftWords } = await import("../src/lib/cause/left-words.ts"), { verdictFor } = await import("../src/lib/test-ledger.ts"), { MANY } = await import("../src/lib/sig21/study.ts"), r = read("research/cause/round11.json"), by = new Map(r.cells.map((x) => [x.cell, x]));
  assert.deepEqual(Object.keys(LEFT), r.cells.filter((x) => x.answer !== "too few to tell").map((x) => x.cell));
  for (const [k, v] of Object.entries(LEFT)) assert.deepEqual(v, { times: by.get(k).stockDays, before: by.get(k).before, after: by.get(k).after }, k);
  assert.ok(Object.values(LEFT).every((v) => v.before < 0 && v.after < 0)); assert.doesNotMatch(leftWords, /NaN|undefined|Infinity|\bbuy\b|\bsell\b/i);
  const v = await verdictFor(ID, read("research/register.json").entries); assert.equal(v.verdict, "did not pass"); assert.match(v.said, /9,516 times in 1,449 sessions/); assert.equal(MANY[ID], 2 * r.cells.length);
});

test("the description beside it: two programs give the same on a made-up store, and a changed number is caught", async () => {
  const M = await import("./cause2-made.mjs"), K = await import("./cause11-kinds.mjs"), { load } = await import("./cause2-study.mjs"), { nextSession } = await import("../src/lib/nyse-calendar.ts"), sessions = [];
  for (let d = "2021-01-04"; d < "2021-06-28"; ) { const e = nextSession(d); sessions.push([d, e]); d = e; }
  const dir = mkdtempSync(join(tmpdir(), "cause11-")); M.kept("none", 7, dir, sessions); const { rows } = load(`${dir}/parts`, `${dir}/rows.jsonl`), made = { kinds: K.kindsOf(rows), gap: K.gapOf(rows) }; assert.equal(made.kinds.length, 12); assert.ok(made.gap.all.stockDays > 100);
  const run = (v) => { writeFileSync(`${dir}/k.json`, JSON.stringify(v)); return spawnSync("python3", ["-I", "scripts/cause11-kinds-second.py", `${dir}/parts`, `${dir}/rows.jsonl`, `${dir}/k.json`], { cwd: root, encoding: "utf8" }); }, good = run(made); assert.equal(good.status, 0, `${good.stdout}${good.stderr}`);
  made.gap.all.wholeDay += 0.001; assert.equal(run(made).status, 1);
});

test("the stored description is of this entry, splits the same cells and adds up to them", () => {
  const d = read("research/cause/round11-described.json"), r = read("research/cause/round11.json"), by = new Map(r.cells.map((x) => [x.cell, x])); assert.equal(d.registerId, ID); assert.equal(d.kinds.length, 12);
  for (const k of d.kinds) assert.equal(Object.values(k.by).reduce((n, x) => n + x.stockDays, 0), by.get(k.cell).stockDays, k.cell);
  for (const g of ["jump", "fall"]) { const x = d.lookingBack[g]; assert.equal(x.all.stockDays, x.results.stockDays + x["other news paper"].stockDays + x["no paper"].stockDays); }
});
