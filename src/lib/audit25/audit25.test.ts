// audit25 (audit track round 14 of 40, 2026-12-25): a refusal of a named caller's request is counted by caller.
// No network: fetch is replaced in each test, and the suite runs under scripts/no-real-fetch.mjs.
//
//   node --experimental-strip-types --test src/lib/audit25/audit25.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BUCKET_MS, sumCounts, type KeptCounts } from "../exchange-pacer.ts";

test("a refused request from a named caller is counted by caller beside its shape, and an untagged one only by shape", async () => {
  const pacer = await import("../exchange-pacer.ts");
  const guard = await import("../bets-guard.ts");
  pacer.forgetPacer();
  guard.forgetRefusals();
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response("{}", { status: 429, headers: { "content-type": "application/json" } })) as typeof fetch;
  try {
    const K = "https://api.elections.kalshi.com/trade-api/v2";
    // The Weather board's and an untagged caller's request of one shape, each refused (the second on another pause
    // key, so the first refusal's pause does not keep it from being sent).
    await guard.getJson(`${K}/markets?limit=100&status=open&event_ticker=KXHIGHNY-26DEC25`, { timeoutMs: 5000, caller: "weather board" });
    guard.forgetRefusals();
    await guard.getJson(`${K}/markets?limit=200&status=open&event_ticker=KXCPI-26DEC`, { timeoutMs: 5000 });
    const k = pacer.sumCounts([pacer.keptCounts()], Date.now()).kalshi;
    assert.deepEqual(k.refusedByPath, [{ share: "other", path: "/markets?event_ticker&status", n: 2 }], "the shape keeps both refusals");
    assert.deepEqual(k.refusedByCaller, [{ caller: "weather board", path: "/markets?event_ticker&status", n: 1 }], "the untagged one is the rest of the shape");
    assert.equal(k.refusedDay, 2);
    // Sent counts, shape counts and caller counts are unchanged by the new key.
    assert.equal(k.day, 2);
    assert.equal(k.dayPathed, 2);
    assert.deepEqual(k.dayByCaller, [{ caller: "weather board", path: "/markets?event_ticker&status", n: 1 }]);
  } finally {
    globalThis.fetch = real;
    pacer.forgetPacer();
    guard.forgetRefusals();
  }
});

test("refusedByCaller adds up every process's counts over the day, names only listed callers, and adds nothing to the day", () => {
  const now = Date.parse("2026-12-25T19:00:00Z");
  const b = (ms: number) => String(Math.floor(ms / BUCKET_MS) * BUCKET_MS);
  const row = (at: number, t: Record<string, number>): KeptCounts => ({ buckets: { [b(at)]: { kalshi: t } }, retry: {} });
  const rows: KeptCounts[] = [
    row(now - 22 * 60_000, { other: 3, "@other /markets?event_ticker&status": 3, "#props book /markets?event_ticker&status": 2, refused: 2, "!other /markets?event_ticker&status": 2, "%props book /markets?event_ticker&status": 1, "%weather board /markets?event_ticker&status": 1 }),
    row(now - 9 * 3600_000, { other: 1, "@other /markets?event_ticker&status": 1, refused: 1, "!other /markets?event_ticker&status": 1, "%props book /markets?event_ticker&status": 1 }),
    // Older than a day: left out.
    row(now - 26 * 3600_000, { refused: 1, "!other /markets?event_ticker&status": 1, "%props book /markets?event_ticker&status": 1 }),
  ];
  const k = sumCounts(rows, now).kalshi;
  assert.deepEqual(k.refusedByCaller, [{ caller: "props book", path: "/markets?event_ticker&status", n: 2 }, { caller: "weather board", path: "/markets?event_ticker&status", n: 1 }]);
  assert.deepEqual(k.refusedByPath, [{ share: "other", path: "/markets?event_ticker&status", n: 3 }]);
  for (const c of k.refusedByCaller) assert.ok(c.n <= k.refusedByPath.find((p) => p.path === c.path)!.n, "a caller's refusals are at most its shape's");
  assert.equal(k.day, 4, "refusal keys add nothing to the day");
  assert.equal(k.dayPathed, 4);
  assert.equal(k.refusedDay, 3);
  assert.deepEqual(sumCounts([], now).kalshi.refusedByCaller, [], "empty without counts");
});
