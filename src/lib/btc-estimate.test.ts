import assert from "node:assert/strict";
import { test } from "node:test";
import { cdf, estimateBtc, fitBtc, type Bar5 } from "./btc-estimate.ts";

/** Twenty days of 5-minute bars from a repeatable random walk with no drift. */
function bars(seed: number): Bar5[] {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next());
  const out: Bar5[] = [];
  let price = 60000;
  for (let i = 0; i < 288 * 20; i++) {
    const open = price;
    price *= Math.exp(gauss() * 0.001);
    out.push({ t: 1_800_000_000 + i * 300, o: open, c: price });
  }
  return out;
}

test("cdf is monotone and stays inside (0, 1)", () => {
  const grid = Array.from({ length: 101 }, (_, i) => (i - 50) / 20);
  let prev = 0;
  for (let x = -5; x <= 5; x += 0.25) {
    const p = cdf(grid, x);
    assert.ok(p >= prev && p > 0 && p < 1);
    prev = p;
  }
  assert.ok(Math.abs(cdf(grid, 0) - 0.5) < 0.02);
});

test("on a walk with no memory the 80% range holds about 80% of closes", () => {
  const model = fitBtc(bars(11));
  assert.ok(model);
  const share = model.cover80.hits / model.cover80.n;
  assert.ok(share > 0.75 && share < 0.85, `coverage ${share}`);
  assert.ok(model.brier < model.brierFlat, "knowing where price sits must beat saying 50%");
});

test("the estimate tightens as the window runs out and leans with the gap", () => {
  const model = fitBtc(bars(5))!;
  const early = estimateBtc(model, 60000, 60000, 880);
  const late = estimateBtc(model, 60000, 60000, 20);
  assert.ok(late.high - late.low < early.high - early.low);
  assert.ok(Math.abs(early.pAbove - 0.5) < 0.1);
  assert.ok(estimateBtc(model, 60000, 60200, 60).pAbove > 0.9);
  assert.ok(estimateBtc(model, 60000, 59800, 60).pAbove < 0.1);
});

test("too little history gives no model rather than a guess", () => {
  assert.equal(fitBtc(bars(3).slice(0, 500)), null);
});

test("the busy stretch stays put when US clocks change", async () => {
  const { newYorkLag, slotOf } = await import("./btc-estimate.ts");
  const at = (iso: string) => Date.parse(iso) / 1000;
  // 9:30 in New York is 13:30 UTC in summer time and 14:30 UTC otherwise.
  assert.equal(newYorkLag(at("2026-07-15T13:30:00Z")), 4 * 3600);
  assert.equal(newYorkLag(at("2026-11-30T14:30:00Z")), 5 * 3600);
  assert.equal(slotOf(at("2026-07-15T13:30:00Z"), "newyork"), 9);
  assert.equal(slotOf(at("2026-11-30T14:30:00Z"), "newyork"), 9);
  // The changeover itself: 2am on the first Sunday of November 2026 is the 1st.
  assert.equal(newYorkLag(at("2026-11-01T05:59:00Z")), 4 * 3600);
  assert.equal(newYorkLag(at("2026-11-01T06:00:00Z")), 5 * 3600);
});

test("tempering pulls a probability toward even and leaves 50% alone", async () => {
  const { temperP } = await import("./btc-estimate.ts");
  assert.equal(temperP(0.5, 0.8), 0.5);
  assert.ok(temperP(0.8, 0.8) < 0.8 && temperP(0.8, 0.8) > 0.5);
  assert.ok(temperP(0.2, 0.8) > 0.2 && temperP(0.2, 0.8) < 0.5);
  assert.equal(temperP(0.73, 1), 0.73);
});
