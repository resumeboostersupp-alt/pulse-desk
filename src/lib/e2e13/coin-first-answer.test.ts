// e2e13 item 1: the first board answer of a server that has just started (the case nearly every read of the live site
// meets) measures the Kraken coins over 24 hours. The whole path, wideBoard as /api/quotes?board=crypto calls it, with a
// fake database, fake outside hosts and a fake edge. The clock is fixed: no date here can pass.
//   node --experimental-strip-types --test src/lib/e2e13/coin-first-answer.test.ts
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });

const H = 3600_000;
const INSIDE = Date.parse("2026-12-27T23:31:00Z");
const OUTSIDE = Date.parse("2026-12-27T23:45:00Z");
const ORIGIN = "https://site.example";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type World = { now: number; dbMs?: number; edgeMs?: number; edge?: "hit" | "miss"; store?: boolean; outsideMs?: number };

/** One server that has just started, asked once (or `asks` times) by the fast lane. */
async function fresh(w: World, asks = 1) {
  const store = await import("../e2e3/coin-day-base.server.ts");
  store.resetCoinSamplesForTests();
  mock.timers.enable({ apis: ["Date"], now: w.now });
  const seen = { dbReads: 0, edgeAsks: 0 };
  const rows = { "XMR-USD": [[w.now - 24 * H, 300]] };
  const sql = Object.assign(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const reads = strings.join("?").includes("select value") && values.includes("coin-day-samples:v1");
      if (reads) seen.dbReads++;
      await sleep(w.dbMs ?? 1);
      return reads ? [{ value: { rows } }] : [];
    },
    { query: async () => [] },
  );
  (globalThis as Record<string, unknown>).__testSql__ = sql;
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === `${ORIGIN}/api/quotes?coinbases=1`) {
      seen.edgeAsks++;
      await sleep(w.edgeMs ?? 1);
      return w.edge === "hit" ? Response.json({ rows }) : Response.json({ error: "none" }, { status: 503 });
    }
    await sleep(w.outsideMs ?? 200);
    if (url.includes("api.kraken.com/0/public/Ticker")) return Response.json({ error: [], result: { XXMRZUSD: { c: ["330", "1"], o: "320" } } });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  try {
    // A fresh copy of the module: its kept board is empty, as on a new server.
    const { wideBoard } = (await import(`../market.functions.ts?fresh=${Math.random()}`)) as typeof import("../market.functions.ts");
    const out = [];
    for (let i = 0; i < asks; i++) {
      const t0 = performance.now();
      const board = await wideBoard("crypto", { fast: true, store: w.store, origin: ORIGIN });
      out.push({ xmr: board.find((r) => r.id === "XMR-USD")!, ms: performance.now() - t0 });
      await sleep(Math.max(w.dbMs ?? 0, w.edgeMs ?? 0) + 20);
    }
    return { out, seen };
  } finally {
    globalThis.fetch = real;
    mock.timers.reset();
    store.resetCoinSamplesForTests();
  }
}

const isDay = (r: { change: number; dayBasis?: string }) => {
  assert.equal(r.dayBasis, "rolling-24h");
  assert.ok(Math.abs(r.change - 0.1) < 1e-12, `change ${r.change}`);
};

test("inside the window: a new server's FIRST answer is over 24 hours (main: since 00:00 UTC)", async () => {
  const { out, seen } = await fresh({ now: INSIDE, edge: "miss" });
  isDay(out[0].xmr);
  assert.ok(seen.dbReads >= 1);
});

test("outside the window: the first answer takes the edge's copy and the database is not touched", async () => {
  const { out, seen } = await fresh({ now: OUTSIDE, edge: "hit" });
  isDay(out[0].xmr);
  assert.equal(seen.dbReads, 0);
  assert.equal(seen.edgeAsks, 1);
});

test("the answer never waits: a database and an edge slower than the outside reads leave it marked 00:00 UTC, and the kept copy is right once they are in", async () => {
  const { out } = await fresh({ now: INSIDE, dbMs: 2500, edgeMs: 2500, edge: "hit", outsideMs: 5 }, 2);
  assert.equal(out[0].xmr.dayBasis, "utc-day");
  assert.ok(Math.abs(out[0].xmr.change - (330 / 320 - 1)) < 1e-12);
  assert.ok(out[0].ms < 2000, `the first answer took ${out[0].ms} ms`);
  isDay(out[1].xmr);
});

test("nothing kept anywhere: Kraken's own figure, as marked", async () => {
  const { out, seen } = await fresh({ now: OUTSIDE, edge: "miss" });
  assert.equal(out[0].xmr.dayBasis, "utc-day");
  assert.equal(seen.dbReads, 0);
});

test("the market-hours refresh (store: false) still leaves the database alone inside the window", async () => {
  const { seen } = await fresh({ now: INSIDE, store: false, edge: "miss" });
  assert.equal(seen.dbReads, 0);
});

test("what the edge may keep: only samples that reach a day back; outside the window kv is not read for it", async () => {
  const s = await import("../e2e3/coin-day-base.server.ts");
  let reads = 0;
  const sqlWith = (rows: unknown) => async () => (async () => (reads++, [{ value: { rows } }])) as never;
  try {
    s.resetCoinSamplesForTests();
    assert.equal(await s.coinEdgeAnswer(OUTSIDE, { sqlOf: sqlWith({ A: [[OUTSIDE - 24 * H, 5]] }) }), null);
    assert.equal(reads, 0);
    assert.equal(await s.coinEdgeAnswer(INSIDE, { sqlOf: sqlWith({ A: [[INSIDE - H, 5]] }) }), null, "an hour of samples is not a day");
    s.resetCoinSamplesForTests();
    const got = await s.coinEdgeAnswer(INSIDE, { sqlOf: sqlWith({ A: [[INSIDE - 24 * H, 5]], NEW: [[INSIDE - H, 7]] }) });
    assert.equal(got?.rows.A.length, 1);
    // Twelve hours later the same copy still reaches a day back when it held the half hours between.
    assert.ok(s.COIN_EDGE_KEEP_S * 1000 <= 23 * H);
  } finally {
    s.resetCoinSamplesForTests();
  }
});

test("a merge that failed is tried again on the next read, not ten minutes later", async () => {
  const s = await import("../e2e3/coin-day-base.server.ts");
  s.resetCoinSamplesForTests();
  try {
    await s.syncCoinSamples(INSIDE, { db: true, sqlOf: async () => { throw new Error("down"); } });
    const sql = (async (q: TemplateStringsArray) => (q.join("?").includes("select value") ? [{ value: { rows: { A: [[INSIDE - 24 * H, 5]] } } }] : [])) as never;
    await s.syncCoinSamples(INSIDE + 60_000, { db: true, sqlOf: async () => sql });
    assert.equal(s.heldCoinSamples().A?.length, 1);
  } finally {
    s.resetCoinSamplesForTests();
  }
});

test("a merge that never settles (its server was frozen) does not hold back the next one for good", async () => {
  const s = await import("../e2e3/coin-day-base.server.ts");
  s.resetCoinSamplesForTests();
  try {
    void s.syncCoinSamples(INSIDE, { db: true, sqlOf: () => new Promise(() => {}) });
    const sql = (async (q: TemplateStringsArray) => (q.join("?").includes("select value") ? [{ value: { rows: { A: [[INSIDE - 24 * H, 5]] } } }] : [])) as never;
    await s.syncCoinSamples(INSIDE + 2 * 60_000, { db: true, sqlOf: async () => sql });
    assert.equal(s.heldCoinSamples().A?.length, 1);
  } finally {
    s.resetCoinSamplesForTests();
  }
});
