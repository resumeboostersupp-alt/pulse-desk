import { test } from "node:test";
import assert from "node:assert/strict";
import { blendHigh, daysAhead, fitFor, rangeChance, seasonOf } from "./weather-corrected.ts";

test("seasons follow the calendar the test used", () => {
  assert.equal(seasonOf("2026-12-03"), "DJF");
  assert.equal(seasonOf("2026-02-28"), "DJF");
  assert.equal(seasonOf("2026-03-01"), "MAM");
  assert.equal(seasonOf("2026-07-15"), "JJA");
  assert.equal(seasonOf("2026-11-30"), "SON");
});

test("offsets come from the results file, and a station the test did not fit has none", () => {
  const ny = fitFor("KNYC", "2026-12-10");
  assert.ok(ny && ny.sd > 0 && ny.n > 100);
  assert.equal(fitFor("KORD", "2026-12-10"), null);
  assert.equal(fitFor("KXYZ", "2026-12-10"), null);
});

test("the blend needs all three models and all 24 hours", () => {
  const day = (peak: number) => Array.from({ length: 24 }, (_, h) => peak - Math.abs(15 - h));
  const body = { hourly: { temperature_2m_gfs_seamless: day(60), temperature_2m_ecmwf_ifs025: day(62), temperature_2m_icon_seamless: day(64) } };
  assert.equal(blendHigh(body), 62);
  assert.equal(blendHigh({ hourly: { temperature_2m_gfs_seamless: day(60), temperature_2m_ecmwf_ifs025: day(62) } }), null);
  assert.equal(blendHigh({ hourly: { ...body.hourly, temperature_2m_icon_seamless: [...day(64).slice(0, 23), null] } }), null);
  assert.equal(blendHigh(null), null);
});

test("range chances cover whole degrees, add to one across a full ladder, and are held between 1 and 99", () => {
  const mu = 61.3;
  const sd = 2.5;
  const ladder: Array<[number, number]> = [[-Infinity, 55], [56, 57], [58, 59], [60, 61], [62, 63], [64, Infinity]];
  const raw = ladder.map(([lo, hi]) => rangeChance(lo, hi, mu, sd));
  assert.ok(raw.every((c) => c >= 0.01 && c <= 0.99));
  assert.ok(Math.abs(raw.reduce((a, b) => a + b, 0) - 1) < 0.02);
  assert.ok(raw[3] > raw[1] && raw[3] > raw[5]);
  assert.equal(rangeChance(90, 91, 60, 2), 0.01);
});

test("days ahead are counted in whole local days", () => {
  assert.equal(daysAhead("2026-12-04", "2026-12-02"), 2);
  assert.equal(daysAhead("2026-12-02", "2026-12-02"), 0);
});
