// weak3: the forward challengers' fits (register 2026-12-24-weak3-weather-sharpened-forward and
// 2026-12-24-weak3-props-stat-recalibrated-forward). Made-up rows; no network. Neither challenger reads the price.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitK, fitPlatt, sharpen, stationDays } from "./weak3-challengers-fit.mjs";

test("sharpen keeps a station-day's chances summing to 1; k 1 changes nothing", () => {
  const q = sharpen([0.2, 0.5, 0.3], 2);
  assert.ok(Math.abs(q.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.ok(q[1] > 0.5);
  assert.deepEqual(sharpen([0.2, 0.5, 0.3], 1).map((x) => Math.round(x * 1e9) / 1e9), [0.2, 0.5, 0.3]);
});

test("fitK finds sharpening when the top range always happens, and stationDays drops incomplete days", () => {
  const day = (t) => [{ title: t, group: "Weather", ours: 0.5, y: 1 }, { title: t, group: "Weather", ours: 0.3, y: 0 }, { title: t, group: "Weather", ours: 0.2, y: 0 }];
  const rows = [...day("A"), ...day("B"), ...day("C").slice(0, 2)];
  const days = stationDays(rows, new Map([["A", 3], ["B", 3], ["C", 3]]));
  assert.equal(days.length, 2);
  assert.equal(fitK(days), 3);
});

test("fitPlatt: shrinkage keeps a calibrated chance near the identity; the price is never an input", () => {
  const cases = [];
  for (let i = 0; i < 400; i++) { const p = 0.1 + 0.8 * (i % 9) / 8; cases.push({ p, y: (i * 7919) % 1000 < p * 1000 ? 1 : 0 }); }
  const f = fitPlatt(cases);
  assert.ok(Math.abs(f.a) < 0.3 && Math.abs(f.c - 1) < 0.3, JSON.stringify(f));
  const src = readFileSync(new URL("./weak3-challengers-fit.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"), /\.price\b|quoted/);
});
