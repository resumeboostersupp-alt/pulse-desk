// strat2: the stored runs against their registered bars, and what the ledger and the map say of them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { verdictFor } from "../test-ledger.ts";
import { judge, type Read } from "./batch.ts";
import { barsOf, type Check } from "./check.ts";
import { strat2 } from "./results.ts";
import { bondCellVerdicts, riseWords } from "./said.ts";
import { worth } from "./line.ts";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../../research/strat2/${p}.json`, import.meta.url), "utf8"));
test("the bond lines hold on every bar, read again from the stored figures, and the two programs do not differ", async () => {
  const j = read("line-check"), bars = barsOf(j.check as Check);
  assert.deepEqual(bars, j.bars); assert.equal(bars.length, 23); assert.ok(bars.every((b) => b.ok)); assert.equal(j.programs.linesApart + j.programs.figuresApart, 0);
  assert.equal((await verdictFor(strat2.lineId, [{ id: strat2.lineId }])).verdict, "passed");
});
test("a line that does not follow its fund is not passed", () => {
  const c = structuredClone(read("line-check").check) as Check; c.funds.TLT.gap = 1.2; c.funds.SHY.corrHalves[1] = 0.9; c.tltDaily.later = 0.99;
  assert.deepEqual(barsOf(c).filter((b) => !b.ok).map((b) => [b.point, b.what]), [[1, "SHY"], [3, "TLT"], [4, "TLT by day"]]);
});
test("each question's verdict follows from its stored figures, and the ledger and the map say the same", async () => {
  const j = read("results"); assert.equal(j.programs.decisionsApart + j.programs.benchApart, 0);
  for (const c of j.cells) { const v = judge(c as Read, c.funds as Read, c.adjusted); assert.equal(v.verdict, c.verdict, c.id); assert.deepEqual(v.fails, c.fails, c.id); assert.equal(strat2.cells.find((x) => x.id === c.id)?.verdict, c.verdict); }
  const v = await verdictFor(strat2.registerId, [{ id: strat2.registerId }]); assert.equal(v.verdict, "did not pass"); assert.match(v.said ?? "", /^0 of 4 passed; 1 did not and 3 cannot be told\./);
  assert.deepEqual(bondCellVerdicts(), { "CARRY B": "too few to tell", "LV B": "too few to tell", "CAL B": "did not pass" });
});
test("the second reading of question 4 on its fund did not replace the first", () => {
  const first = read("results").cells[3].funds.parts[0].after.mean, second = read("q4-fund-second").parts[0].after.mean;
  assert.ok(first > 0.005 && second < 0.002); assert.equal(strat2.monthEndOnFund, second);
});
test("the losses a page shows are the formula's at that day's yields", () => {
  for (const x of strat2.rise.lengths) assert.ok(Math.abs(worth(x.years, x.yield / 100, (x.yield + strat2.rise.points) / 100, 0) - 1 - x.change) < 1e-6);
  assert.match(riseWords(), /December 1, 2026/);
});
