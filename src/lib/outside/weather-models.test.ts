import { test } from "node:test";
import assert from "node:assert/strict";
import { chanceAllowed, ensembleMembers, modelValues, rangeShares, standardZone, topRange } from "./weather-models.ts";

// Trimmed from api.open-meteo.com/v1/forecast at Central Park (2026-12-01); the AI model had no daily figure.
const FORECAST = `{"daily": {"time": ["2026-12-01", "2026-12-02"], "temperature_2m_max_ncep_hrrr_conus": [49.8, 48.3], "temperature_2m_max_ecmwf_aifs025": [null, null], "temperature_2m_max_ncep_nbm_conus": [47.0, 48.2], "temperature_2m_max_gfs_seamless": [49.8, 48.3], "temperature_2m_max_ecmwf_ifs025": [47.2, 47.3], "temperature_2m_max_icon_seamless": [48.6, 48.6]}}`;

// Trimmed from ensemble-api.open-meteo.com/v1/ensemble (controls plus three members each).
const ENSEMBLE = `{"daily": {"time": ["2026-12-01", "2026-12-02"], "temperature_2m_max_ncep_gefs025": [47.4, 49.5], "temperature_2m_max_member01_ncep_gefs025": [46.5, 48.2], "temperature_2m_max_member02_ncep_gefs025": [45.9, 48.9], "temperature_2m_max_member03_ncep_gefs025": [47.5, 48.8], "temperature_2m_max_ecmwf_ifs025_ensemble": [47.6, 47.5], "temperature_2m_max_member01_ecmwf_ifs025_ensemble": [47.5, 49.1], "temperature_2m_max_member02_ecmwf_ifs025_ensemble": [46.9, 46.5]}}`;

const OUTCOMES = [{ label: "46° or below" }, { label: "47° to 48°" }, { label: "49° to 50°" }, { label: "51° or above" }];

test("model figures are read per model, skipping empty ones", () => {
  const values = modelValues(JSON.parse(FORECAST), "high", "2026-12-02");
  assert.equal(values.length, 5);
  assert.deepEqual(values.map((v) => v.model), ["ncep_hrrr_conus", "ncep_nbm_conus", "gfs_seamless", "ecmwf_ifs025", "icon_seamless"]);
  assert.equal(values[0].f, 48.3);
  assert.deepEqual(modelValues(JSON.parse(FORECAST), "high", "2026-12-09"), []);
  assert.deepEqual(modelValues(JSON.parse(FORECAST), "low", "2026-12-02"), []);
});

test("ensemble members include the control runs", () => {
  const members = ensembleMembers(JSON.parse(ENSEMBLE), "high", "2026-12-02");
  assert.deepEqual(members, [49.5, 48.2, 48.9, 48.8, 47.5, 49.1, 46.5]);
  assert.deepEqual(ensembleMembers({}, "high", "2026-12-02"), []);
});

test("members are rounded to whole degrees and counted per range", () => {
  const members = [49.5, 48.2, 48.9, 48.8, 47.5, 49.1, 46.5];
  // Rounded: 50, 48, 49, 49, 48, 49, 47 -> 47-48: 3, 49-50: 4.
  const shares = rangeShares(OUTCOMES, members);
  assert.deepEqual(shares.map((s) => s.count), [0, 3, 4, 0]);
  const top = topRange(shares);
  assert.equal(top?.label, "49° to 50°");
  assert.ok(Math.abs((top?.share ?? 0) - 4 / 7) < 1e-9);
  // Labels that are not temperature ranges give nothing to count.
  assert.deepEqual(rangeShares([{ label: "Yes" }, { label: "No" }], members), []);
  assert.equal(topRange([]), null);
  assert.deepEqual(rangeShares(OUTCOMES, []), []);
});

test("audit 2026-12-01: no ensemble chance for a day already under way", () => {
  // On 2026-12-01 at 6 p.m. in Austin the ensemble put 65% on 70-71°F; the station had already recorded 74-75°F.
  assert.equal(chanceAllowed("2026-12-01", "2026-12-01"), false);
  assert.equal(chanceAllowed("2026-11-30", "2026-12-01"), false);
  assert.equal(chanceAllowed("2026-12-02", "2026-12-01"), true);
});

test("audit 2026-12-01: the models' day is the climate report's standard-time day", () => {
  assert.equal(standardZone("America/New_York"), "Etc/GMT+5");
  assert.equal(standardZone("America/Chicago"), "Etc/GMT+6");
  assert.equal(standardZone("America/Denver"), "Etc/GMT+7");
  assert.equal(standardZone("America/Los_Angeles"), "Etc/GMT+8");
});
