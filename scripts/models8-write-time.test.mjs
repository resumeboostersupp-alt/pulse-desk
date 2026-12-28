// models8 (prediction models round 8, 2026-12-26; register 2026-12-26-models8-weather-challengers-write-time): the daily
// crowd write reads the Weather board before it stamps its write time, so the price-free Weather challengers (wx-nws-v1,
// wx-ens-v1) are not silenced by "board read after the write" when the board is read fresh. A source-order check of
// ledger.server.ts: before the fix the stamp came first and the board was read in the loop after it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../src/lib/ledger.server.ts", import.meta.url), "utf8");

test("the crowd write stamps writeAt after the Weather board read, and reads the board only once", () => {
  const stamp = src.indexOf("const writeAt = Date.now();");
  assert.ok(stamp > 0, "the write time is stamped");
  assert.equal(src.indexOf("const writeAt = Date.now();", stamp + 1), -1, "stamped once");
  const read = src.indexOf("const weatherBoard = await loadWeather()");
  assert.ok(read > 0 && read < stamp, "the board is read before the stamp");
  const after = src.slice(stamp);
  assert.ok(!/loadWeather\(\)/.test(after.slice(0, after.indexOf("const props = await loadPropsWithRungs()"))), "no second board read between the stamp and the Weather rows");
  assert.match(after, /for \(const city of weatherBoard\) \{/);
  // Every challenger is still judged against the same stamp.
  for (const call of ["nwsChallenger(city, forecast, writeAt)", "ensChallenger(city, forecast, ensVoicesFor(city.station, forecast.day), writeAt)"]) assert.ok(after.includes(call), call);
});
