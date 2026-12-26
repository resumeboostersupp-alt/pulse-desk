// weak4: the Weather "observed today" challenger (register 2026-12-24-weak4-weather-observed-today-forward).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bucketChance } from "../events.ts";
import { weak4ChallengerParams } from "./challengers-params.ts";
import { obsChallenger, storedMetar, type ObsCity, type ObsMetar } from "./weather-obs.ts";

// Times relative to the clock, so the test means the same on any day: a write at 00:05Z of the next UTC day, which
// is 19:05 at a station 5 hours behind (standard time).
const base = Date.UTC(2030, 0, 10);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const writeAt = base + 24 * 3600_000 + 5 * 60_000;
const today = day(writeAt - 5 * 3600_000);
const tomorrow = day(writeAt - 5 * 3600_000 + 86_400_000);
const dayStart = new Date(Date.parse(`${today}T00:00:00Z`) + 5 * 3600_000).toISOString();
const strike = (floor: number, cap: number) => ({ type: "between", floor, cap });

const city = (over: Partial<ObsCity> = {}): ObsCity => ({
  station: "KBOS", kind: "high", shift: 1, spread: 2, stdOffset: 5,
  days: [
    { day: today, ensemble: 40, rows: [{ ticker: "T-TODAY", strike: strike(40, 41) }] },
    { day: tomorrow, ensemble: 50, rows: [{ ticker: "T-A", strike: strike(50, 51) }, { ticker: "T-B", strike: strike(52, 53) }, { ticker: "T-NOSTRIKE" }] },
  ],
  ...over,
});
const metar = (over: Partial<ObsMetar> = {}): ObsMetar => ({ station: "KBOS", dayStart, highF: 46, latestAt: new Date(writeAt - 30 * 60_000).toISOString(), reports: 20, ...over });

test("speaks on tomorrow's ranges with the shift moved toward today's observed miss", () => {
  const r = obsChallenger(city(), metar(), writeAt - 20 * 60_000, writeAt);
  assert.equal(r.why, null);
  assert.deepEqual([...r.rows.keys()].sort(), ["T-A", "T-B"]);
  const w = weak4ChallengerParams.weather.w;
  // today's miss 46 - 40 = 6; shift' = 0.6 x 1 + 0.4 x 6 = 3.0; center 53.
  const want = (1 - w) * 1 + w * 6;
  assert.equal(r.rows.get("T-A")!.shiftObs, Math.round(want * 1000) / 1000);
  assert.ok(Math.abs(r.rows.get("T-B")!.oursObs - bucketChance(strike(52, 53), [50 + want], 2)!) < 1e-6);
  // Today's own range is never a challenger row (the ledger does not write a day under way).
  assert.equal(r.rows.has("T-TODAY"), false);
});

test("with today's miss equal to the stored shift it gives the stored chance", () => {
  const r = obsChallenger(city(), metar({ highF: 41 }), writeAt - 60_000, writeAt);
  assert.ok(Math.abs(r.rows.get("T-A")!.oursObs - bucketChance(strike(50, 51), [51], 2)!) < 1e-6);
});

test("never reads anything made after the write, nor an old, thin or other-day read", () => {
  assert.equal(obsChallenger(city(), metar(), writeAt + 1, writeAt).why, "METAR read after the write");
  assert.equal(obsChallenger(city(), metar(), writeAt - 91 * 60_000, writeAt).why, "METAR read too old");
  assert.equal(obsChallenger(city(), metar({ reports: 9 }), writeAt - 60_000, writeAt).why, "too few reports today");
  const yesterday = new Date(Date.parse(dayStart) - 86_400_000).toISOString();
  assert.equal(obsChallenger(city(), metar({ dayStart: yesterday }), writeAt - 60_000, writeAt).why, "METAR read of another day");
  assert.equal(obsChallenger(city(), null, null, writeAt).why, "no METAR read");
});

test("stays silent for a low station, early in the day, or without the correction or today's blend", () => {
  assert.equal(obsChallenger(city({ kind: "low" }), metar(), writeAt - 60_000, writeAt).why, "a low station");
  // 14:05 at the station.
  const early = writeAt - 5 * 3600_000;
  assert.equal(obsChallenger(city(), metar(), early - 60_000, early).why, "too early in the station's day");
  assert.equal(obsChallenger(city({ shift: null }), metar(), writeAt - 60_000, writeAt).why, "no station correction");
  const noToday = city();
  noToday.days = noToday.days.slice(1);
  assert.equal(obsChallenger(noToday, metar(), writeAt - 60_000, writeAt).why, "today's blend not on the board");
});

test("reads the stored METAR section in feed-store's shape, as text or object", () => {
  const kept = { v: 1, at: writeAt - 60_000, data: [metar()] };
  assert.deepEqual(storedMetar(kept), { at: kept.at, rows: [metar()] });
  assert.deepEqual(storedMetar(JSON.stringify(kept)), { at: kept.at, rows: [metar()] });
  assert.deepEqual(storedMetar(null), { at: null, rows: [] });
  assert.deepEqual(storedMetar("not json"), { at: null, rows: [] });
});

test("price-free: the challenger's files never read the crowd's price", () => {
  for (const f of ["weather-obs.ts", "challengers-params.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\bcrowd\b|\bprice\b|\bquoted\b|yes_bid|yes_ask/i, f);
  }
});
