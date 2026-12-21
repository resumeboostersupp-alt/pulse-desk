// bets11 against an in-memory Postgres (PGLite) with every migration applied and a fake exchange. No network.
//   node --experimental-strip-types --test src/lib/bets11.server.test.ts
// Dates are relative to the test's own clock, so the file passes under scripts/clock-ahead.mjs too.
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const minutesAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();

test("item 1: the skip rule is per exchange and twenty minutes, not 'either exchange under thirty'", async () => {
  const { betsFresh, BETS_SKIP_HOURS } = await import("./bets.server.ts");
  assert.equal(BETS_SKIP_HOURS, 20 / 60);
  const h = (m: number) => m / 60;
  assert.equal(betsFresh([{ venue: "kalshi", age: h(10) }, { venue: "polymarket", age: h(12) }]), true);
  // The case that made the lists hourly: the last refresh 29 minutes ago.
  assert.equal(betsFresh([{ venue: "kalshi", age: h(29) }, { venue: "polymarket", age: h(29) }]), false);
  // One exchange behind (Polymarket fresh, Kalshi's newest row an hour old): refresh.
  assert.equal(betsFresh([{ venue: "kalshi", age: h(60) }, { venue: "polymarket", age: h(5) }]), false);
  // An exchange with no stored row at all is never fresh.
  assert.equal(betsFresh([{ venue: "polymarket", age: h(5) }]), false);
  assert.equal(betsFresh([]), false);
  assert.equal(betsFresh([{ venue: "kalshi", age: null }, { venue: "polymarket", age: h(5) }]), false);
});

async function run(ages: Record<string, number>) {
  const sql = await migratedDb();
  for (const [venue, m] of Object.entries(ages)) {
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, seen_at, url) values ($1, $2, 'E', 'E', 'Yes', $3, 'u')`, [venue, `${venue}-1`, minutesAgo(m)]);
  }
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const asked: string[] = [];
  const real = globalThis.fetch;
  // Both exchanges refuse: the refresh stops at once and keeps the stored list (never worked around).
  globalThis.fetch = (async (input: string | URL) => {
    asked.push(String(input));
    return new Response("slow down", { status: 429 });
  }) as typeof fetch;
  try {
    const { refreshBets } = await import("./bets.server.ts");
    return { note: await refreshBets(sql, false, Date.now() + 60000), asked };
  } finally {
    globalThis.fetch = real;
  }
}

test("item 1: refreshBets skips while both lists are under twenty minutes old", async () => {
  const r = await run({ kalshi: 10, polymarket: 15 });
  assert.equal(r.note, "bets fresh");
  assert.equal(r.asked.length, 0);
});

test("item 1: refreshBets refreshes when the last run was 29 minutes ago (the old rule skipped it)", async () => {
  const r = await run({ kalshi: 29, polymarket: 29 });
  assert.notEqual(r.note, "bets fresh");
  assert.ok(r.asked.length > 0);
});

test("item 1: refreshBets refreshes when one exchange is behind, even with the other fresh", async () => {
  const r = await run({ kalshi: 70, polymarket: 5 });
  assert.notEqual(r.note, "bets fresh");
  assert.ok(r.asked.length > 0);
  // A refusal ends that exchange's read: one request to it, not a retry loop.
  assert.ok(r.asked.filter((u) => u.includes("kalshi")).length <= 1);
});

// ---------------------------------------------------------------- item 2: an honest error when every market settled one way

test("item 2: clusteredMean floors the error at the coin-flip spread of the price paid when every market settled one way", async () => {
  const { clusteredMean } = await import("./bets-strategy.ts");
  // 18 markets, every fill won at about 92-93 cents: the old error is only the spread of prices paid.
  const rows = Array.from({ length: 18 }, (_, i) => ({ cluster: `m${i}`, x: 1 - (0.92 + (i % 3) * 0.005), won: true, p: 0.92 + (i % 3) * 0.005 }));
  const plain = clusteredMean(rows.map(({ cluster, x }) => ({ cluster, x })));
  const s = clusteredMean(rows);
  assert.equal(plain.oneWay, undefined);
  assert.equal(s.oneWay, "won");
  const pbar = rows.reduce((a, r) => a + r.p, 0) / rows.length;
  const floor = Math.sqrt((pbar * (1 - pbar)) / 18);
  assert.ok(Math.abs((s.floor ?? 0) - floor) < 1e-12);
  assert.ok(Math.abs((s.se ?? 0) - floor) < 1e-12);
  assert.ok((plain.t ?? 0) > 30 && (s.t ?? 99) < 1.5, `plain t ${plain.t}, floored t ${s.t}`);
  // Same mean either way; only the error changes.
  assert.equal(s.mean, plain.mean);
  // Mixed outcomes: no floor, the same figures as before.
  const mixed = rows.map((r, i) => ({ ...r, won: i !== 3, x: i === 3 ? -r.p : r.x }));
  const m = clusteredMean(mixed);
  const mp = clusteredMean(mixed.map(({ cluster, x }) => ({ cluster, x })));
  assert.equal(m.oneWay, undefined);
  assert.deepEqual([m.se, m.t], [mp.se, mp.t]);
  // Every fill lost.
  assert.equal(clusteredMean(rows.map((r) => ({ ...r, won: false, x: -r.p }))).oneWay, "lost");
});
