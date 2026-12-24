// models1: the wx-nws-v1 challenger (register 2026-12-24-models1-weather-nws-blend-forward). Pure; no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bucketChance } from "../events.ts";
import { models1Params } from "./params.ts";
import { nwsChallenger } from "./weather-nws.ts";

const strike = (floor: number, cap: number) => ({ type: "between", floor, cap });
const day = { nws: 50, center: 46, rows: [{ ticker: "A", strike: strike(45, 46) }, { ticker: "B", strike: strike(47, 48) }, { ticker: "C" }] };
const city = { shift: 1.2, spread: 1.8, readAt: "2026-12-24T15:00:00Z" };
const at = Date.parse("2026-12-24T16:00:00Z");

test("frozen parameters: w 0.25, version wx-nws-v1, the registered id", () => {
  assert.equal(models1Params.weather.w, 0.25);
  assert.equal(models1Params.weather.version, "wx-nws-v1");
  assert.equal(models1Params.weather.registerId, "2026-12-24-models1-weather-nws-blend-forward");
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> };
  assert.ok(reg.entries.some((e) => e.id === models1Params.weather.registerId));
});

test("the centre moves a quarter of the way to the NWS figure; same spread and range rule as the stored chance", () => {
  const r = nwsChallenger(city, day, at);
  assert.equal(r.why, null);
  assert.equal(r.rows.size, 2, "a row without a strike is skipped");
  const a = r.rows.get("A")!;
  assert.equal(a.centreNws, 47);
  assert.equal(a.nwsF, 50);
  assert.ok(Math.abs(a.oursNws - bucketChance(strike(45, 46), [47], 1.8)!) < 1e-6);
  // Toward the NWS figure: the warmer range gains, the cooler one loses, against the stored centre.
  assert.ok(r.rows.get("B")!.oursNws > bucketChance(strike(47, 48), [46], 1.8)!);
  assert.ok(a.oursNws < bucketChance(strike(45, 46), [46], 1.8)!);
});

test("it does not speak without its inputs, or with a board read after the write", () => {
  assert.equal(nwsChallenger({ ...city, shift: null }, day, at).why, "no station correction");
  assert.equal(nwsChallenger(city, { ...day, nws: null }, at).why, "no NWS figure");
  assert.equal(nwsChallenger(city, { ...day, center: null }, at).why, "no corrected blend");
  assert.equal(nwsChallenger(city, { ...day, nws: 70 }, at).why, "NWS figure too far from the blend");
  assert.equal(nwsChallenger({ ...city, readAt: "2026-12-24T16:00:01Z" }, day, at).why, "board read after the write");
});

test("never reads the price: the module names no crowd or quote field", () => {
  const src = readFileSync(new URL("./weather-nws.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(src, /\bcrowd\b|\bquoted\b|\bprice\b/);
});

test("the ledger writes oursNws beside our stored Weather chance", () => {
  const src = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.match(src, /nwsChallenger\(/);
  assert.match(src, /nws\.rows\.get\(row\.ticker\) \?\? \{ oursNws: null \}/);
});
