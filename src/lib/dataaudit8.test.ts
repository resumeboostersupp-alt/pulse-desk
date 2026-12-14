// dataaudit8 (eighth data audit, 2026-12-14): every test here was run on the integrator head first and failed there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("H0: the currency page's first history read ends by 11 s from navigation, leaving the live check 4 s for the page to draw", async () => {
  // Live checks 49278990828, 49284715820, 49293105938, 49296639324: "Loading history…" cleared 15.1-15.6 s after
  // navigation every time, ~1-1.6 s after the 14 s deadline fired, on a page drawing 13,000 words on a loaded runner.
  const { historyDeadline } = await import("./time-budget.ts");
  const held = new Map<string, number>();
  // First read of the page, hydrated at 0.9 s: 10.1 s left (deadline 11 s from navigation).
  assert.equal(historyDeadline(held, "EURUSD=X", 900), 10_100);
  // The same market asked again before that deadline (the effect ran again): the SAME deadline, never a fresh one.
  assert.equal(historyDeadline(held, "EURUSD=X", 2_000), 9_000);
  // A late hydration still gets a floor of 3 s.
  assert.equal(historyDeadline(new Map(), "EURUSD=X", 10_500), 3_000);
  // After the deadline (Ask again, or another visit): a fresh whole budget.
  assert.equal(historyDeadline(held, "EURUSD=X", 12_000), 11_000);
  // Another market later in the visit: the whole budget.
  assert.equal(historyDeadline(held, "GBPUSD=X", 30_000), 11_000);
});

test("H0: an answer that lands after the budget is still handed over (the chart replaces the 'did not arrive' note)", async () => {
  const { withTimeBudget, BudgetExceeded } = await import("./time-budget.ts");
  let late: string | null = null;
  let release: (v: string) => void = () => {};
  const slow = new Promise<string>((r) => (release = r));
  await assert.rejects(withTimeBudget(() => slow, { askAgainMs: 1_000, totalMs: 20, onLate: (v: string) => (late = v) }), (e: unknown) => e instanceof BudgetExceeded);
  release("bars");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(late, "bars");
});

test("H0: the desk takes its history budget from historyDeadline and keeps a late answer", () => {
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(src, /historyDeadline\(/);
  assert.match(src, /onLate:/);
});
