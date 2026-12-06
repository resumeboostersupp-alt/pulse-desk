// node --experimental-strip-types --test src/lib/db-audit.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeDatabase } from "./db-audit.server.ts";

const healthy = {
  server: [{ bytes: 191463424 }],
  dbStats: [{ cache_hit_pct: "99.60" }],
  bloat: [{ table: "bets", dead: 26495, live: 145946, dead_pct: "15.4" }],
  connections: [{ state: "idle", n: 9 }],
  statementsSlowest: [{ query: "with fields as (...)", calls: 11, mean_ms: "1393.2" }],
};

test("the 2026-12-06 audit's own figures read as healthy", () => {
  const v = judgeDatabase(healthy);
  assert.equal(v.ok, true, v.problems.join("; "));
  assert.equal(v.sizeMb, 191);
  assert.equal(v.cacheHitPct, 99.6);
});

test("bloat, a cold cache, a stuck transaction and a slow repeated statement each fail it", () => {
  const v = judgeDatabase({
    ...healthy,
    dbStats: [{ cache_hit_pct: "90.1" }],
    bloat: [{ table: "bets", dead: 60000, dead_pct: "29.1" }],
    connections: [{ state: "idle in transaction", n: 1 }],
    statementsSlowest: [{ query: "select slow", calls: 40, mean_ms: "4100" }],
  });
  assert.equal(v.ok, false);
  assert.equal(v.problems.length, 4);
});

test("an unreadable size is a problem, not a pass", () => {
  assert.equal(judgeDatabase({ server: { error: "x" } }).ok, false);
});
