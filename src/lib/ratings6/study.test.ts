import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { test } from "node:test";
import * as S from "./study.ts";

const root = new URL("../../../", import.meta.url);

test("the registrations are pinned: each pending entry's SHA-256 matches, and the register holds the same entries", () => {
  const pending = JSON.parse(readFileSync(new URL("research/ratings6/register-entries.json", root), "utf8"));
  const reg = JSON.parse(readFileSync(new URL("research/register.json", root), "utf8")).entries as Array<{ id: string }>;
  for (const e of pending.entries) {
    assert.equal(createHash("sha256").update(JSON.stringify(e)).digest("hex"), pending.sha256[e.id], e.id);
    const r = reg.find((x) => x.id === e.id);
    if (r) assert.deepEqual(r, e, `${e.id} differs between the register and the pending file`);
  }
  assert.deepEqual(Object.values(S.IDS6).sort(), pending.entries.map((e: { id: string }) => e.id).sort());
});

test("cost and borrow follow the registered schedules", () => {
  assert.equal(S.cost6(10, 1e8), 0.005);
  assert.equal(S.cost6(4, 1e8), 0.01);
  assert.equal(S.cost6(10, 4e6), 0.01);
  assert.equal(S.cost6(10, 1e7), 0.0075);
  assert.equal(S.borrowHarsh(6e7, null), 0.03);
  assert.equal(S.borrowHarsh(3e7, 4), 0.06);
  assert.equal(S.borrowHarsh(1e7, 5), 0.12 + 0.15);
  assert.equal(S.borrowHarsh(1e7, 12), 0.12 + 0.3);
  assert.ok(Math.abs(S.shortNet6(-0.1, 0.005, 0.03, 120) - (0.1 - 0.005 - 0.03 * 120 / 252)) < 1e-12);
});

test("the one jump rule cuts a window over a 3x close", () => {
  assert.equal(S.jumpOK([1, 1.1, 1.2, 1.3], 0, 3), true);
  assert.equal(S.jumpOK([1, 1.1, 4, 4.1], 0, 3), false);
  assert.equal(S.jumpOK([1, 1.1, 0.3, 0.31], 0, 3), false);
  assert.equal(S.jumpOK([1, 1.1, 4, 4.1], 2, 3), true);
});

test("median dollar volume, Newey-West, p and quantiles", () => {
  assert.equal(S.medDv([1, 2, 3], [10, 10, 10], 2), 20);
  const r = S.nw6([1, 2, 3, 4, 5], 0);
  assert.equal(r.mean, 3);
  assert.ok(r.t != null && Math.abs(r.t - 3 / Math.sqrt(2 / 5)) < 1e-9);
  assert.ok(Math.abs(S.pUpper(1.959964) - 0.025) < 1e-4);
  assert.ok(Math.abs(S.pUpper(-1.959964) - 0.975) < 1e-4);
  assert.equal(S.quantile6([1, 2, 3, 4, 5], 0.5), 3);
});

test("the laggard tenth is strictly under the date's 10th-percentile chance, among every row", () => {
  const ch = Array.from({ length: 20 }, (_, i) => i / 20);
  const m = S.laggardMask(ch);
  assert.equal(m.filter(Boolean).length, 2);
  assert.deepEqual(m.slice(0, 3), [true, true, false]);
});

test("Roll's spread is zero without negative autocovariance and positive with it", () => {
  const up = Array.from({ length: 80 }, (_, i) => 100 * 1.001 ** i);
  assert.ok((S.rollSpread(up, 79) ?? 1) < 1e-6);
  const bounce = Array.from({ length: 80 }, (_, i) => (i % 2 ? 100.5 : 99.5));
  assert.ok((S.rollSpread(bounce, 79) ?? 0) > 0.005);
  assert.equal(S.rollSpread(up, 10), null);
});

test("the block bootstrap: all-positive dates never resample to 0 or below", () => {
  assert.equal(S.blockBootShare([0.01, 0.02, 0.03, 0.02, 0.01], 2, 200, S.mulberry(1)), 0);
  const v = S.blockBootShare([-0.01, -0.02, 0.0, -0.03], 2, 200, S.mulberry(1));
  assert.equal(v, 1);
});

test("one stock, one month and clipping", () => {
  const ds: S.DateObs[] = Array.from({ length: 12 }, (_, d) => ({ day: `2024-${String(1 + d).padStart(2, "0")}-15`, nets: Array.from({ length: 10 }, (_, q) => ({ q, v: q === 7 ? 0.5 : 0.01 })) }));
  assert.equal(S.worstStock(ds).q, 7);
  const means = S.dateMeans(ds);
  means[3].v = 0.9;
  assert.equal(S.worstMonth(means), "2024-04");
  const c = S.clipDates(ds);
  assert.ok(Math.max(...c[0].nets.map((x) => x.v)) < 0.5);
  assert.deepEqual(S.dateMeans([{ day: "x", nets: [{ q: 1, v: 1 }] }]), []);
});

test("initiations need 730 empty days and a series that old; raises need a regular payer and 10% to 100%", () => {
  const div: Array<[string, number]> = [["2001-03-01", 0.1], ["2004-06-01", 0.1], ["2004-09-01", 0.1], ["2004-12-01", 0.12], ["2005-03-01", 0.3], ["2005-03-05", 0.31]];
  assert.deepEqual(S.initiations(div, "1995-01-03", "1995-01-01"), ["2001-03-01", "2004-06-01"]);
  assert.deepEqual(S.initiations(div, "2000-01-03", "1995-01-01"), ["2004-06-01"]);
  assert.deepEqual(S.initiations(div, "1995-01-03", null), []);
  const r = S.raises(div);
  assert.deepEqual(r.map((x) => x.day), ["2004-12-01"]);
  assert.ok(Math.abs(r[0].ratio - 1.2) < 1e-9);
});

test("periods, parts, BH and the dividend verdict", () => {
  assert.equal(S.unitOf("2010-05-03", "quarter"), "2010Q2");
  assert.equal(S.partOf("2009-12-31"), "earlier");
  assert.equal(S.partOf("2010-01-04"), "later");
  assert.equal(S.partOf("1994-06-01"), null);
  const g = S.periodMeans([{ key: "a", v: 1 }, { key: "a", v: 3 }, { key: "b", v: 1 }], 2);
  assert.deepEqual(g, { keys: ["a"], means: [2], thin: 1 });
  const adj = S.bh6([0.01, 0.04, 0.03, 0.5]);
  assert.deepEqual(adj.map((x) => Math.round(x * 1e4) / 1e4), [0.04, 0.0533, 0.0533, 0.5]);
  const st = (mean: number, t: number, n = 50): S.Stat6 => ({ n, mean, t, p: S.pUpper(t), firstHalf: mean, secondHalf: mean, newest: mean });
  const cell = S.CELLS6[2];
  const ok = { cell, earlier: st(0.01, 1), later: st(0.01, 4), gap: st(0.005, 3), newest12: 0.01, bhAdjusted: 0.01, placebo: 0, medianDollarVolume: 1e7 };
  assert.equal(S.divVerdict(ok).verdict, "survives");
  assert.equal(S.divVerdict({ ...ok, bhAdjusted: 0.2 }).verdict, "did not survive");
  assert.equal(S.divVerdict({ ...ok, later: st(0.01, 4, 10) }).verdict, "too few to tell");
  assert.equal(S.divVerdict({ ...ok, placebo: 0.2 }).verdict, "void");
  assert.equal(S.divVerdict({ ...ok, gap: st(0.005, 1) }).verdict, "did not survive");
});
