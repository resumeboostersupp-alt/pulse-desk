// rise4: the registered lines from made-up parts, through the script's own join.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as K from "../src/lib/rise/kinds.ts";
import { linesOf } from "./rise4-kinds.mjs";

const row = (k, lead) => { const late = k % 66 >= 33; return { s: `S${k % 300}`, day: late ? "2025-03-03" : "2020-03-03", month: k % 66, withResults: k % 10 === 0, move: 0, prior: 0, price: 20, dollars: 5e7, o: true, r: lead + ((k % 7) - 3) / 100, spy: 0, like: 0, likeUp: 0, likeDown: 0, soon: lead }; };
const part = (kind, lead, n = 2640) => ({ kind, h: Object.fromEntries(K.NEWS.horizons.map((h) => [h, { left: {}, gone: {}, rows: [...Array.from({ length: n }, (_, k) => row(k, lead)), { ...row(1, 9), o: false }, { ...row(1, 0), like: null }] }])) });
const ratio = Object.fromEntries([2020, 2025].map((y) => [y, 0.5]));

test("a clear lead holds up as a rise, a lag as a fall, a lead under the cost as neither, few events as too few", () => {
  const { cells, table, missing } = linesOf([part("agreement", 0.02), part("chiefs", -0.01), part("other-news", 0.003), part("share-sale", -0.05, 600)], new Array(1000).fill(1), ratio);
  const word = (k) => cells.find((c) => c.kind === k && c.group === "alone" && c.h === 21).word;
  assert.deepEqual(["agreement", "chiefs", "other-news", "share-sale"].map(word), ["holds up as a rise", "holds up as a fall", "did not hold up", "too few to tell"]);
  assert.equal(cells.length, 4 * 7 * 2, "an empty group still counts as tried");
  assert.equal(cells.find((c) => c.kind === "agreement" && c.group === "up" && c.h === 21).word, "too few to tell");
  assert.equal(table.agreement.alone[21].n, 2640 * 0.9 + 1, "the table counts events without like stocks too, and none without a price");
  const x = missing["agreement alone 21"];
  assert.equal(x.asMeasured > x.tenth && x.tenth > x.half, true);
});
