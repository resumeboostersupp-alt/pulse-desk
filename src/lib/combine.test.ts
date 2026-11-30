import assert from "node:assert/strict";
import { test } from "node:test";
import { combineTest, mixOf, temperOf, type CombineCase } from "./combine.ts";

/** A repeatable stream of numbers between 0 and 1. */
function stream(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** Cases where the truth is `truth(p)` and each side sees it through its own noise. */
function make(n: number, crowdNoise: number, oursNoise: number, seed = 7): CombineCase[] {
  const next = stream(seed);
  const out: CombineCase[] = [];
  for (let i = 0; i < n; i++) {
    const p = 0.1 + 0.8 * next();
    const wobble = (size: number) => Math.min(0.97, Math.max(0.03, p + (next() - 0.5) * size));
    out.push({ crowd: wobble(crowdNoise), ours: wobble(oursNoise), yes: next() < p, when: `2026-11-${String(1 + Math.floor((i / n) * 28)).padStart(2, "0")}` });
  }
  return out;
}

test("the pieces: mixing and tempering", () => {
  const c = { crowd: 0.8, ours: 0.4, yes: true, when: "" };
  assert.ok(Math.abs(mixOf(c, 0.25) - 0.7) < 1e-12);
  assert.ok(Math.abs(temperOf(c, 1) - 0.8) < 1e-12);
  assert.ok(temperOf(c, 0.7) < 0.8 && temperOf(c, 0.7) > 0.5);
  assert.ok(temperOf(c, 1.5) > 0.8);
});

test("a sharp crowd and a noisy model: nothing is mixed in that helps", () => {
  const result = combineTest(make(1200, 0.02, 0.6));
  assert.ok(result.mix.share <= 0.1);
  assert.notEqual(result.mix.verdict, "better than the crowd");
  assert.ok(result.learned > 400 && result.judged > 400);
});

test("a noisy crowd and a sharp model: mixing is found and judged better on unseen cases", () => {
  const result = combineTest(make(4000, 0.7, 0.02));
  assert.ok(result.mix.share >= 0.4);
  assert.equal(result.mix.verdict, "better than the crowd");
});

test("too few cases gives no verdict and learns nothing", () => {
  const result = combineTest(make(60, 0.3, 0.3));
  assert.equal(result.mix.share, 0);
  assert.equal(result.temper.by, 1);
  assert.equal(result.mix.verdict, "too few");
});

test("the halves never split one moment", () => {
  const result = combineTest(make(1000, 0.2, 0.2));
  assert.equal(result.learned + result.judged, 1000);
  assert.ok(result.from > "2026-11-01");
});
