import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GAS_FIT } from "./gas-fit.ts";
import { chanceAbove, daysAhead, errorCdf, gasCentre, multiRungBrier, rungChances, wholesaleChange, type GasInput } from "./gas-model.ts";

const frozen = JSON.parse(readFileSync(new URL("../../research/frozen/gas-weekly-fit.json", import.meta.url), "utf8"));

const base: GasInput = { aaaToday: 3.0, aaaAsOf: "2026-12-03", aaaWeekAgo: 3.0, wholesaleChange: 0, settleDate: "2026-12-07" };

test("the generated fit matches the frozen file", () => {
  assert.equal(GAS_FIT.entryId, "2026-12-02-gas-weekly-3day");
  assert.equal(GAS_FIT.a, frozen.a);
  assert.equal(GAS_FIT.b, frozen.b);
  assert.equal(GAS_FIT.k, frozen.k);
  assert.equal(GAS_FIT.errorTable.length, 7);
  for (let h = 1; h <= 7; h++) assert.deepEqual([...GAS_FIT.errorTable[h - 1]], frozen.errorTable[h - 1].quantiles);
  assert.ok(frozen.fitWindow.to < "2025-01-01");
});

test("the wholesale change is computed exactly as the fit computed it", () => {
  const ex = frozen.mirrorExample;
  const got = wholesaleChange(ex.spotWindow, ex.origin);
  assert.ok(got != null);
  assert.ok(Math.abs(got - ex.dW) < 1e-6, `${got} vs ${ex.dW}`);
});

test("wholesale change needs two prices in each window", () => {
  assert.equal(wholesaleChange([{ date: "2026-11-30", price: 2 }], "2026-12-03"), null);
  assert.equal(wholesaleChange([], "not a date"), null);
});

test("with no recent move the centre is today's price and a rung at today's price is near even", () => {
  assert.equal(daysAhead(base), 4);
  assert.equal(gasCentre(base), 3.0);
  const c = chanceAbove(3.0, base)!;
  assert.ok(c > 0.35 && c < 0.65, String(c));
});

test("chances fall as the rung rises and stay inside 0.005-0.995", () => {
  const rs = rungChances([2.8, 2.95, 3.0, 3.05, 3.2], base).map((r) => r.chance!);
  for (let i = 1; i < rs.length; i++) assert.ok(rs[i] <= rs[i - 1]);
  assert.ok(Math.abs(rs[0] - 0.995) < 1e-12);
  assert.ok(Math.abs(rs[4] - 0.005) < 1e-12);
});

test("a rising week and rising wholesale move the centre up by the frozen weights", () => {
  const up = { ...base, aaaWeekAgo: 2.9, wholesaleChange: 0.1 };
  const want = 3.0 + (4 / 7) * (GAS_FIT.a * 0.1 + GAS_FIT.b * 0.1);
  assert.ok(Math.abs(gasCentre(up)! - want) < 1e-12);
  assert.ok(chanceAbove(3.02, up)! > chanceAbove(3.02, base)!);
});

test("errors widen with the horizon", () => {
  const far = { ...base, settleDate: "2026-12-10" };
  const near = { ...base, settleDate: "2026-12-04" };
  assert.ok(chanceAbove(3.03, far)! > chanceAbove(3.03, near)!);
  assert.ok(errorCdf(0.02, 1) > errorCdf(0.02, 7));
});

test("horizons outside 1-7 days and bad inputs give no chance", () => {
  assert.equal(chanceAbove(3, { ...base, settleDate: "2026-12-03" }), null);
  assert.equal(chanceAbove(3, { ...base, settleDate: "2026-12-12" }), null);
  assert.equal(chanceAbove(3, { ...base, aaaWeekAgo: NaN }), null);
});

test("multi-rung Brier", () => {
  assert.equal(multiRungBrier([1, 0], [1, 0]), 0);
  assert.equal(multiRungBrier([0.5, 0.5], [1, 0]), 0.25);
  assert.ok(Number.isNaN(multiRungBrier([0.5], [])));
});

test("write window: 66 and 78 hours are in, just outside is out, in UTC", async () => {
  const { inGasWriteWindow, hoursBeforeClose } = await import("./gas-model.ts");
  const close = "2026-12-07T04:59:00Z"; // Sunday 23:59 New York (EST)
  assert.equal(hoursBeforeClose(close, "2026-12-04T10:59:00Z"), 66);
  assert.equal(inGasWriteWindow(close, "2026-12-04T10:59:00Z"), true); // exactly 66 h
  assert.equal(inGasWriteWindow(close, "2026-12-03T22:59:00Z"), true); // exactly 78 h
  assert.equal(inGasWriteWindow(close, "2026-12-04T10:59:01Z"), false);
  assert.equal(inGasWriteWindow(close, "2026-12-03T22:58:59Z"), false);
  assert.equal(inGasWriteWindow(close, "2026-12-03T17:59:00-05:00"), true); // same instant as 22:59Z
  assert.equal(inGasWriteWindow("not a time", "2026-12-04T10:59:00Z"), false);
});

test("a rung exactly at the centre gets the error table's share above zero", async () => {
  const { errorCdf } = await import("./gas-model.ts");
  const c = chanceAbove(3.0, base)!;
  assert.ok(Math.abs(c - (1 - errorCdf(0, 4))) < 1e-12);
});

test("exam gap and block bootstrap", async () => {
  const { gapWithBlockBootstrap } = await import("./gas-model.ts");
  assert.equal(gapWithBlockBootstrap([0.1, 0.2, 0.3]), null);
  const flat = gapWithBlockBootstrap(Array(40).fill(0.02))!;
  assert.ok(Math.abs(flat.mean - 0.02) < 1e-12 && Math.abs(flat.lo90 - 0.02) < 1e-12 && Math.abs(flat.hi90 - 0.02) < 1e-12);
  const mixed = gapWithBlockBootstrap(Array.from({ length: 40 }, (_, i) => 0.1 * Math.sin(i * 1.7)))!;
  assert.ok(mixed.lo90 < 0 && mixed.hi90 > 0);
  assert.deepEqual(gapWithBlockBootstrap(Array.from({ length: 40 }, (_, i) => i / 100)), gapWithBlockBootstrap(Array.from({ length: 40 }, (_, i) => i / 100)));
});
