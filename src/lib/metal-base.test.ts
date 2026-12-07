// Spot gold and silver's day-change base (latency round 2026-12-07): Pyth's close before the 17:00 ET break.
//   node --experimental-strip-types --test src/lib/metal-base.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { baseFor, closesFromTicks, inMetalBreak, mergeBases } from "./metal-base.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

// Monday 2026-12-07: 17:00 ET is 22:00 UTC.
const CLOSE = Date.parse("2026-12-07T22:00:00Z");

test("the break: weekdays 17:00-18:00 New York time only", () => {
  assert.equal(inMetalBreak(CLOSE + 7 * 60_000), true);
  assert.equal(inMetalBreak(CLOSE - 60_000), false);
  assert.equal(inMetalBreak(CLOSE + 60 * 60_000), false);
  assert.equal(inMetalBreak(Date.parse("2026-12-05T22:10:00Z")), false, "Saturday");
});

test("a close counts only when its own time is that day, at or before 17:00 and after 16:00", () => {
  const now = CLOSE + 7 * 60_000;
  const got = closesFromTicks([{ feedId: 346, price: 3790.25, asOf: CLOSE - 2_000 }, { feedId: 345, price: 48.1, asOf: CLOSE - 3 * 3600_000 }], now);
  assert.deepEqual(got, [{ id: "XAUUSD=X", base: 3790.25, at: CLOSE - 2_000, day: "2026-12-07" }]);
  assert.deepEqual(closesFromTicks([{ feedId: 346, price: 3790, asOf: CLOSE + 30_000 }], now), [], "a tick after the close is not the close");
  assert.deepEqual(closesFromTicks([{ feedId: 346, price: 3790, asOf: CLOSE - 2_000 }], CLOSE - 60_000), [], "read outside the break");
});

test("a newer close replaces an older one; a base older than four days is not used", () => {
  const a = { id: "XAUUSD=X", base: 3700, at: CLOSE - 86400_000, day: "2026-12-04" };
  const b = { id: "XAUUSD=X", base: 3790, at: CLOSE, day: "2026-12-07" };
  assert.equal(mergeBases({ "XAUUSD=X": b }, [a])["XAUUSD=X"].base, 3790);
  assert.equal(mergeBases({ "XAUUSD=X": a }, [b])["XAUUSD=X"].base, 3790);
  assert.equal(baseFor({ "XAUUSD=X": b }, "XAUUSD=X", CLOSE + 3600_000)!.base, 3790);
  assert.equal(baseFor({ "XAUUSD=X": b }, "XAUUSD=X", CLOSE + 5 * 86400_000), null);
});

test("the collector step stores the close once a day during the break", async () => {
  aliasImports({ "@/lib/db": DB_STUB });
  const sql = await migratedDb();
  const { collectMetalBase, metalBasesForSnapshot } = await import("./metal-base.server.ts");
  let asked = 0;
  const latest = async () => {
    asked++;
    return { status: 200, ticks: [{ feedId: 346, price: 3790.25, asOf: CLOSE - 1_000 }, { feedId: 345, price: 48.12, asOf: CLOSE - 1_500 }], error: null };
  };
  assert.match(await collectMetalBase(sql, { now: CLOSE - 60_000, latest }), /waits for the 17:00-18:00 ET break/);
  assert.equal(await collectMetalBase(sql, { now: CLOSE + 7 * 60_000, latest }), "metal base stored for 2026-12-07: XAUUSD=X 3790.25, XAGUSD=X 48.12");
  assert.equal(await collectMetalBase(sql, { now: CLOSE + 37 * 60_000, latest }), "metal base kept for 2026-12-07");
  assert.equal(asked, 1);
  const kept = await metalBasesForSnapshot(sql, CLOSE + 3 * 3600_000);
  assert.equal(kept!["XAGUSD=X"].base, 48.12);
});
