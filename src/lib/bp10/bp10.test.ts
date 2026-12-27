// bp10 (beat the price, round 10 of 40, 2026-12-27): wx-ens-v1's silence at the morning Weather write says its true
// cause. Its three voices are the forward log's rows for the climate day, written 17:00 to 18:59 UTC the day before; the
// 15 to 16 UTC ledger write comes first, so the version cannot speak there by its registered design (register
// 2026-12-25-models3-weather-voices-ensemble-forward, "silent by construction"). The rule and its figures are untouched.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { explainSilence } from "../algo2/silence.ts";
import { ensChallenger, ensFields, type EnsVoices } from "../models3/weather-ens.ts";
import { addDays, WRITE_HOUR_UTC } from "../weather-forward.ts";

const DAY = addDays(new Date(Date.now()).toISOString().slice(0, 10), 1); // tomorrow, whatever the clock says
const EVE = addDays(DAY, -1);
const at = (day: string, hm: string) => Date.parse(`${day}T${hm}:00Z`);
const city = (readAt: number) => ({ shift: 0.4, spread: 2, readAt: new Date(readAt).toISOString() });
const board = { day: DAY, rows: [{ ticker: "T", strike: { type: "between", floor: 50, cap: 51 } }] };
const voices = (madeAt: number): EnsVoices => Object.fromEntries(["nbm", "hrrr", "nws"].map((v) => [v, { figure: 50, madeAt: new Date(madeAt).toISOString() }]));
const why = (writeAt: number, v: EnsVoices, day: Parameters<typeof ensChallenger>[1] = board) => ensChallenger(city(writeAt - 60_000), day, v, writeAt).why;

test("bp10: the morning write's silence names the forward log's hour, not a missing figure", () => {
  const w = why(at(EVE, "15:08"), {});
  assert.equal(w, "no nbm figure stored yet (by design: the forward log writes this day's voices from 17:00 UTC the day before, after this write)");
  assert.equal(why(at(EVE, "16:59"), {}), w);
  const fields = ensFields(ensChallenger(city(at(EVE, "15:00")), board, {}, at(EVE, "15:08")), "T");
  assert.deepEqual(fields, { oursEns: null, oursEnsWhy: w, ensV: "wx-ens-v1" });
});

test("bp10: from 17:00 UTC on, a missing voice is still a fault and says so", () => {
  assert.equal(WRITE_HOUR_UTC, 17);
  assert.equal(why(at(EVE, "17:00"), {}), "no nbm figure stored");
  assert.equal(why(at(DAY, "00:08"), {}), "no nbm figure stored");
  const { hrrr: _gone, ...two } = voices(at(EVE, "17:08"));
  assert.equal(why(at(DAY, "00:08"), two), "no hrrr figure stored");
  assert.equal(why(at(EVE, "15:08"), {}, { rows: board.rows }), "no nbm figure stored", "without the climate day nothing is claimed");
});

test("bp10: when the version speaks, its chance and centre are what they were", () => {
  const r = ensChallenger(city(at(DAY, "00:05")), board, voices(at(EVE, "17:08")), at(DAY, "00:08"));
  assert.equal(r.why, null);
  assert.equal(r.rows.get("T")!.centreEns, 50);
  assert.ok(Math.abs(r.rows.get("T")!.oursEns - 0.372079) < 1e-4, String(r.rows.get("T")!.oursEns));
});

test("bp10: the engine's silence watch reads that reason as by design, and a real missing figure as a flag", () => {
  const row = (reason: string) => ({ speaks: { oursEns: false }, whys: { oursEnsWhy: reason } });
  const design = why(at(EVE, "15:08"), {})!;
  assert.equal(explainSilence("oursEns", Array.from({ length: 42 }, () => row(design))).level, "info");
  assert.equal(explainSilence("oursEns", Array.from({ length: 42 }, () => row("no nbm figure stored"))).level, "flag");
  const mixed = [...Array.from({ length: 42 }, () => row(design)), ...Array.from({ length: 42 }, () => row("no nbm figure stored"))];
  assert.equal(explainSilence("oursEns", mixed).level, "flag", "half the rows by design does not hide the other half");
});

test("bp10: the ledger hands the climate day to the challenger", () => {
  const src = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.match(src, /ensChallenger\(city, forecast, ensVoicesFor\(city\.station, forecast\.day\), writeAt\)/);
  assert.match(readFileSync(new URL("../weather.functions.ts", import.meta.url), "utf8"), /return \{ eventId, day, closes:/);
});
