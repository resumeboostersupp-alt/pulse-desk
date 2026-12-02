import test from "node:test";
import assert from "node:assert/strict";
import { PAPER_START, paperNow, stepPaper, type PaperStep } from "./paper-account.ts";

const names = Array.from({ length: 20 }, (_, i) => `S${i}`);
const first: PaperStep = { month: "2026-11", gross: 0, yardReturn: null, cost: 0.001, moved: [], holdings: names.map((symbol) => ({ symbol, weight: 0.05, close: 10 })), sells: [], buys: names.map((symbol) => ({ symbol, reason: "first fill" })) };

test("the first month puts $100,000 in equal amounts, less the 0.10% cost", () => {
  const a = stepPaper(null, first);
  assert.equal(a.since, "2026-11");
  assert.ok(Math.abs(a.balance - 99_900) < 1e-6);
  assert.equal(a.yard, PAPER_START);
  assert.ok(Math.abs(a.costPaid - 100) < 1e-6);
  assert.equal(a.positions.length, 20);
  assert.ok(a.positions.every((p) => Math.abs(p.dollars - 4995) < 1e-6));
  assert.equal(a.trades.length, 20);
  assert.ok(Math.abs(a.positions.reduce((s, p) => s + p.dollars, 0) - a.balance) < 1e-6);
});

test("a later month grows by the holdings' return, pays cost on what was traded, and moves the yardstick", () => {
  const a = stepPaper(null, first);
  const moved = names.map((symbol, i) => ({ symbol, weight: i === 0 ? 0.1 : 0.9 / 19 }));
  const b = stepPaper(a, { month: "2026-12", gross: 0.1, yardReturn: 0.02, cost: 0.0002, moved, holdings: [...names.slice(1), "NEW"].map((symbol) => ({ symbol, weight: 0.05, close: 20 })), sells: [{ symbol: "S0", reason: "left the top fifth" }], buys: [{ symbol: "NEW", reason: "highest ranked not held" }] });
  const before = 99_900 * 1.1;
  assert.ok(Math.abs(b.balance - before * (1 - 0.0002)) < 1e-6);
  assert.ok(Math.abs(b.yard - 102_000) < 1e-6);
  assert.equal(b.months.length, 2);
  assert.equal(b.trades[0].side, "sell");
  assert.ok(Math.abs(b.trades[0].dollars - before * 0.1) < 1e-6);
  assert.equal(b.trades[1].symbol, "NEW");
  assert.ok(Math.abs(b.trades[1].dollars - b.balance * 0.05) < 1e-6);
  assert.equal(b.since, "2026-11");
});

test("a repeat of the same month changes nothing", () => {
  const a = stepPaper(null, first);
  assert.equal(stepPaper(a, { ...first, gross: 0.5 }), a);
});

test("live value moves each position from its month-end close; an unpriced one stays put", () => {
  const a = stepPaper(null, first);
  const now = paperNow(a, (s) => (s === "S0" ? 11 : s === "S1" ? null : 10));
  assert.equal(now.priced, 19);
  assert.ok(Math.abs(now.bySymbol.S0 - 4995 * 1.1) < 1e-6);
  assert.ok(Math.abs(now.balance - (99_900 + 499.5)) < 1e-6);
});
