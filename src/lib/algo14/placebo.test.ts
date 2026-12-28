// algo14: what the frozen placebos of 2026-12-26-bp4-weather-settlement-day-forward and 2026-12-08-s4-extra-forecasts do
// on MADE-UP weather, by the judges' own scorers (algo12/cells.ts). The page in research/algo14/audit.md rests on this.
// No stored row is read and no bar is touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extraCell, sdayCell, type ExtraDay, type SdayUnit } from "../algo12/cells.ts";
import { sdayChance } from "../bp4/settlement-day.ts";
import { bucketChance } from "../events.ts";

function random(seed: number) {
  let a = seed;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const dayOf = (i: number) => new Date(Date.UTC(2027, 0, 1) + i * 86400_000).toISOString().slice(0, 10);
/** Each station's usual high; or one climate for all six. */
const LEVELS = { KMIA: 78, KBOS: 38, KDCA: 45, KMDW: 34, KAUS: 62, KLAX: 68 };

function settlementDays(works: boolean, oneClimate: boolean, seed: number): SdayUnit[] {
  const g = random(seed);
  return Array.from({ length: 63 }, (_, d) => Object.entries(LEVELS).map(([station, level]): SdayUnit => {
    const spread = 2.5, centre = Math.round(((oneClimate ? 55 : level) + g() * 5) * 10) / 10, high = Math.round(centre + g() * spread), m = Math.round(centre);
    // Works: the reading at 13:00 is near the day's high. Useless: it is so low that it rules nothing out.
    const obsHigh = works ? Math.round(high - Math.abs(g()) * 1.5) : Math.round(centre - 15);
    const edges = [m - 3, m - 1, m + 1, m + 3];
    const strikes = [{ type: "less", floor: null, cap: edges[0] }, ...edges.map((e) => ({ type: "between", floor: e, cap: e + 1 })), { type: "greater", floor: m + 4, cap: null }];
    const won = high < m - 3 ? 0 : high > m + 4 ? 5 : 1 + Math.floor((high - (m - 3)) / 2);
    return { station, day: dayOf(d), hour: 13, obsHigh, centre, spread, ranges: strikes.map((strike, i) => ({ ticker: `${station}-${i}`, said: sdayChance(strike, obsHigh, centre, spread)!, ref: bucketChance(strike, [centre], spread)!, crowd: null, loose: false, strike, y: i === won ? 1 : 0 })) };
  })).flat();
}
function forecasts(kind: "useful" | "a copy of ours", seed: number): ExtraDay[] {
  const g = random(seed);
  return Array.from({ length: 90 }, (_, d) => Array.from({ length: 9 }, (_, s): ExtraDay => {
    const high = 30 + 5 * s + g() * 8, corrected = high + g() * 2.5;
    return { station: `S${s}`, day: dayOf(d), corrected, provider: kind === "useful" ? high + g() * 2.5 : corrected, high };
  })).flat();
}

test("settlement day: the placebo voids a version that works, a version that is useless, and one climate for all six", () => {
  for (const [works, oneClimate] of [[true, false], [false, false], [true, true]] as const) for (let seed = 1; seed <= 4; seed++) {
    const { cell, placebo } = sdayCell(settlementDays(works, oneClimate, seed));
    assert.deepEqual([placebo.void, cell.own?.verdict], [true, "VOID"]);
    assert.ok(placebo.share.every((s) => s! > 0.9), "nearly every draw is past 2");
    assert.deepEqual(placebo.above, [0, 0], "and every one on the losing side: a wrong reading does harm, it never helps");
    if (works) assert.ok(cell.t! > 4, "while the real reading helps");
  }
});

test("extra forecasts: the placebo voids a provider that helps and one that is a copy of ours", () => {
  for (const kind of ["useful", "a copy of ours"] as const) for (let seed = 1; seed <= 4; seed++) {
    const { cell, read } = extraCell(forecasts(kind, seed));
    assert.equal(cell.own?.verdict, "VOID");
    assert.match(JSON.stringify(read), /"above":\[0,0\]/);
  }
});
