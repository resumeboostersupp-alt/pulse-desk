// learn3 stage B: the split repair step (src/lib/learn/split-repair.ts) and its use in the learn export (body version 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "./split-repair.ts";
import { EXPORT_VERSION, msSeries } from "../catalysts5/export.server.ts";

const worstStep = (c: readonly number[]) => Math.max(...c.slice(1).map((x, i) => Math.max(x / c[i], c[i] / x)));

test("a split never applied (a 7x fall on the split day) is repaired and logged; later closes untouched", () => {
  const d = ["2014-06-04", "2014-06-05", "2014-06-06", "2014-06-09", "2014-06-10"];
  const c = [644, 647, 645.6, 93.7, 94.25];
  const r = S.repairSplits(d, c, new Map([["2014-06-09", [7]]]), "marketstack split_factor");
  assert.equal(r.repairs.length, 1);
  assert.deepEqual({ ...r.repairs[0] }, { day: "2014-06-09", splitDay: "2014-06-09", factor: 7, multiplier: 1 / 7, kind: "not applied", source: "marketstack split_factor", version: S.REPAIR_VERSION });
  assert.ok(worstStep(r.c) < 1.02, `worst ${worstStep(r.c)}`);
  assert.deepEqual(r.c.slice(3), [93.7, 94.25]);
  assert.ok(Math.abs(r.c[2] - 645.6 / 7) < 1e-9);
  assert.deepEqual(r.volScale, [7, 7, 7, 1, 1]);
});

test("a split applied twice (a 4x rise, the stored split a session away) is repaired the other way", () => {
  const d = ["2020-08-26", "2020-08-27", "2020-08-28", "2020-08-31", "2020-09-01"];
  const c = [126.5 / 4, 125 / 4, 124.8 / 4, 129, 134.2];
  const r = S.repairSplits(d, c, new Map([["2020-09-01", [4]]]), "x");
  assert.equal(r.repairs[0].kind, "applied twice");
  assert.equal(r.repairs[0].multiplier, 4);
  assert.ok(worstStep(r.c) < 1.05);
  assert.ok(Math.abs(r.c[3] / r.c[2] - 129 / 124.8) < 1e-9);
});

test("no repair: a real move with no stored split, a split too far away, or one whose factor does not match", () => {
  const d = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"];
  const c = [10, 10, 10, 5, 5, 5, 5];
  assert.equal(S.repairSplits(d, c, new Map(), "x").repairs.length, 0);
  assert.equal(S.repairSplits(d, c, new Map([["a7", [2]]]), "x").repairs.length, 0); // 3 sessions away
  assert.equal(S.repairSplits(d, c, new Map([["a4", [3]]]), "x").repairs.length, 0);
  assert.deepEqual(S.repairSplits(d, c, new Map(), "x").c, c);
});

test("two repairs stack on the earlier closes; undoRepairs gives the stored closes back exactly", () => {
  const d = ["d1", "d2", "d3", "d4", "d5", "d6"];
  const c = [700, 702, 100, 101, 25.5, 25.4]; // 7:1 at d3 and 4:1 at d5, neither applied
  const sp = new Map([["d3", [7]], ["d5", [4]]]);
  const r = S.repairSplits(d, c, sp, "x");
  assert.equal(r.repairs.length, 2);
  assert.ok(worstStep(r.c) < 1.02);
  assert.ok(Math.abs(r.c[0] - 700 / 28) < 1e-9);
  const back = S.undoRepairs(d, r.c, r.repairs);
  back.forEach((x, i) => assert.ok(Math.abs(x - c[i]) < 1e-6 * c[i]));
});

test("the export (body version 3, and 4 with tabs20's price screen after it) repairs a pack whose split was applied twice and logs it in rp", () => {
  assert.equal(EXPORT_VERSION, 4);
  // already-adjusted closes before a 7:1 that the pack also carries as split_factor: dividing again puts them 7x low
  const s = msSeries({ d: ["2014-06-05", "2014-06-06", "2014-06-09", "2014-06-10"], c: [92.4, 92.2, 93.7, 94.25], vol: [7e6, 7e6, 7e6, 7e6], sf: [1, 1, 7, 1] });
  assert.equal(s.rp?.length, 1);
  assert.equal(s.rp?.[0].kind, "applied twice");
  assert.ok(worstStep(s.c) < 1.02, `worst ${worstStep(s.c)}`);
  assert.deepEqual(s.v, [7e6, 7e6, 7e6, 7e6]); // the shares were already on today's basis
  // a pack stored right (raw closes, factor on the split day) needs no repair and carries no rp
  const ok = msSeries({ d: ["2024-07-11", "2024-07-12", "2024-07-15"], c: [1700, 1706, 171.4], vol: [1000, 1000, 9000], sf: [1, 1, 10] });
  assert.equal(ok.rp, undefined);
});

test("a step the second source shows too is left as it is and logged as left", () => {
  const d = ["b1", "b2", "b3", "b4"];
  const c = [40, 40, 10, 10];
  const sp = new Map([["b3", [4]]]);
  const yahooSame = new Map([["b2", 80], ["b3", 20]]);
  const r = S.repairSplits(d, c, sp, "x", yahooSame);
  assert.equal(r.repairs.length, 0);
  assert.deepEqual(r.left, [{ day: "b3", splitDay: "b3", factor: 4 }]);
  assert.deepEqual(r.c, c);
  const yahooFlat = new Map([["b2", 10], ["b3", 10.1]]);
  assert.equal(S.repairSplits(d, c, sp, "x", yahooFlat).repairs.length, 1);
});
