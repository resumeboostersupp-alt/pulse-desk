import assert from "node:assert/strict";
import { test } from "node:test";
import { B2, blockMeans, blockStat, cellP, cellVerdict, isAcceleration, newestAt, qualityTrigger, rank01, scoreOf, studentUpper, topShare, type BlockStat } from "./buys2.ts";
import { triggerMet } from "./learn7.ts";

const near = (a: number, b: number, e: number) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test("Student's upper tail agrees with the printed tables", () => {
  near(studentUpper(1.812, 10), 0.05, 2e-4);
  near(studentUpper(2.228, 10), 0.025, 1e-4);
  near(studentUpper(2, 5), 0.05097, 1e-4);
  near(studentUpper(1.645, 1e6), 0.05, 2e-4);
  near(studentUpper(0, 7), 0.5, 1e-9);
  near(studentUpper(-2.228, 10), 0.975, 1e-4);
  assert.equal(studentUpper(NaN, 10), 1);
});

test("overlapping holding periods collapse into separate stretches, and a stub at the end is dropped", () => {
  // 60-session stretches hold 12 dates; 24 full dates and a stub of 5
  const ds = Array.from({ length: 29 }, (_, i) => ({ m: 1000 + 5 * i, v: i < 12 ? 1 : i < 24 ? 3 : 99 }));
  assert.deepEqual(blockMeans(ds, 60, 1000), [1, 3]);
  assert.deepEqual(blockMeans([...ds, { m: 1145, v: 99 }], 60, 1000), [1, 3, 99]);
  const s = blockStat([1, 1, 1, 1, 2, 2, 2, 2]);
  assert.equal(s.blocks, 8);
  assert.equal(s.firstHalf, 1);
  assert.equal(s.secondHalf, 2);
  // a trending series is less certain than eight separate draws of the same spread
  assert.ok(s.t! < blockStat([1, 2, 1, 2, 1, 2, 1, 2]).t!);
});

const st = (mean: number, t: number, blocks = 30, a = mean, b = mean): BlockStat => ({ blocks, mean, t, p: studentUpper(t, blocks - 1), firstHalf: a, secondHalf: b });

test("a cell passes only when every part of the registered rule holds", () => {
  const good = { arm: "x", h: 60, discG: st(0.01, 1), confD: st(0.02, 5), confG: st(0.02, 6) };
  assert.equal(cellVerdict(good, 0.01).verdict, "passed");
  assert.equal(cellP(good), good.confD.p);
  assert.equal(cellVerdict(good, 0.06).verdict, "did not pass");
  assert.equal(cellVerdict({ ...good, confD: st(0.02, 1.9) }, 0.01).verdict, "did not pass");
  assert.equal(cellVerdict({ ...good, confG: st(0.02, 1.9) }, 0.01).verdict, "did not pass");
  assert.equal(cellVerdict({ ...good, discG: st(-0.001, -1) }, 0.01).verdict, "did not pass");
  assert.equal(cellVerdict({ ...good, confG: st(0.02, 6, 30, 0.05, -0.01) }, 0.01).verdict, "did not pass");
  const thin = { ...good, confD: st(0.02, 5, 7), confG: st(0.02, 6, 7) };
  assert.equal(cellVerdict(thin, 0.0001).verdict, "too few to tell");
  assert.equal(cellP(thin), 1);
});

test("the newest reading is used or none: never an older one in its place, never a later one", () => {
  const rows = [{ m: 10, v: "a" }, { m: 70, v: "b" }];
  assert.equal(newestAt(rows, 9, 70), null);
  assert.equal(newestAt(rows, 69, 70)?.v, "a");
  assert.equal(newestAt(rows, 70, 70)?.v, "b");
  assert.equal(newestAt(rows, 140, 70)?.v, "b");
  assert.equal(newestAt(rows, 141, 70), null);
});

test("a revenue BUY needs an ok quarter, 10% growth and growth that is speeding up", () => {
  const r = { t: "", cls: "ok", grow: 0.1, pace: "speeding up", x: null };
  assert.ok(isAcceleration(r));
  assert.ok(!isAcceleration({ ...r, grow: 0.099 }));
  assert.ok(!isAcceleration({ ...r, cls: "lumpy" }));
  assert.ok(!isAcceleration({ ...r, pace: "mixed" }));
  assert.ok(!isAcceleration({ ...r, grow: null }));
});

test("scores rank only what a company has, turn low-is-good inputs round, and need three inputs", () => {
  assert.deepEqual(rank01([3, null, 1, 3]), [0.75, null, 0, 0.75]);
  const s = scoreOf([[1, 2, 3], [9, 5, 1], [1, 2, null]], [1, -1, 1]);
  assert.deepEqual(s.map((x) => (x == null ? null : Math.round(x * 1000) / 1000)), [0, 0.667, null]);
  assert.deepEqual(topShare([0.1, null, 0.9, 0.5, 0.9], 0.25), [false, false, true, false, true]);
  assert.deepEqual(topShare([0.1, 0.2], 0.2), [false, false]);
});

test("the quality-value run waits for half the companies in every year", () => {
  const years = Array.from({ length: 13 }, (_, i) => ({ year: String(2013 + i), quality: 0.6, value: 0.5 }));
  assert.ok(qualityTrigger(years));
  assert.ok(!qualityTrigger(years.map((y) => (y.year === "2014" ? { ...y, value: 0.49 } : y))));
  assert.ok(!qualityTrigger(years.slice(1)));
  assert.equal(B2.triggerShare, 0.5);
});

test("learn7's trigger: two of its seven inputs at 30%, and only those seven", () => {
  assert.ok(triggerMet({ accruals: 0.3, asset_growth: 0.31 }));
  assert.ok(!triggerMet({ accruals: 0.29, asset_growth: 0.31 }));
  assert.ok(!triggerMet({ accruals: 0.5, words_doc: 0.9, gc: 0.9 }));
});

test("the stored results are the registered runs, read as they stand, and their words carry real figures", async () => {
  const [{ buys2Revenue: r }, { learn7Results: q }, w, { default: fs }] = await Promise.all([import("./buys2-results.ts"), import("./learn7-results.ts"), import("./buys2-words.ts"), import("node:fs")]);
  assert.ok(r && q);
  assert.equal(r.smoke, false);
  assert.equal(q.smoke, false);
  const { createHash } = await import("node:crypto");
  const entries = JSON.parse(fs.readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string }>;
  for (const x of [r, q]) assert.equal(createHash("sha256").update(JSON.stringify(entries.find((e) => e.id === x.registerId))).digest("hex"), x.entrySha256, "the entry has not changed since its run");
  for (const c of r.cells) assert.equal(cellVerdict({ arm: c.arm, h: c.h, discG: c.discovery.g, confD: c.confirmation.d, confG: c.confirmation.g }, c.bhAdjusted).verdict, c.verdict);
  for (const s of [w.revenueSaid(r), w.learn7Said(q)]) { assert.doesNotMatch(s, /NaN|undefined|Infinity|null/); console.log(s); }
});
