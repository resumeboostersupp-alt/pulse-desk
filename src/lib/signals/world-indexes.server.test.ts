// tabs11 (owner 2026-12-20, "Yes to all three decisions"): the "signals world" step. The 34 world stock indexes showed
// "not read" in the Signal column: neither the nightly scan nor the breakout collector's frozen list holds them. Each is
// now read from Yahoo's daily chart with the SAME rule and SPY comparison as a future, or says why it cannot be; each run
// stores what it cost. In-memory database; no network.
//   node --experimental-strip-types --test src/lib/signals/world-indexes.server.test.ts
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { collectSignalWorld, PER_RUN, WorldRefused, WORLD_KEY } = await import("./world-indexes.server.ts");
const { mergeCoins, readSignalsToday, TODAY_KEY } = await import("./today.server.ts");
const { assetSignalRows, indexSignalOf, storedFactsOf } = await import("./asset-signal.ts");
const { assetSignalFor } = await import("./asset-signal.server.ts");
const { REFUSAL_KEY } = await import("../breakout-forward.server.ts");
const { WORLD_INDEXES } = await import("../market-lists.ts");

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-21T23:00:00Z");
const SESSION = "2026-12-21";
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function series(n: number, last: string, f: (i: number) => number) {
  const end = Date.parse(`${last}T00:00:00Z`);
  let x = 1000;
  return Array.from({ length: n }, (_, i) => ({ day: iso(end - (n - 1 - i) * DAY), close: Number((x *= 1 + f(i)).toFixed(4)) }));
}
const up = (i: number) => (i % 2 ? -0.008 : 0.012);
const spy = series(400, SESSION, (i) => (i % 2 ? -0.004 : 0.0042));
const kvOf = async (db: { sql: Awaited<ReturnType<typeof migratedDb>> }, k: string) => {
  const [r] = await db.sql<{ value: unknown }>`select value from kv where key = ${k}`;
  return r ? (typeof r.value === "string" ? JSON.parse(r.value) : r.value) : null;
};

test("indexSignalOf: the same reading as the futures' stored path for the same closes, and a reason otherwise", () => {
  const bars = series(300, SESSION, up);
  const got = indexSignalOf({ id: "^N225", name: "Nikkei 225", bars }, spy, SESSION);
  assert.ok("row" in got, JSON.stringify(got));
  const s1 = storedFactsOf({ days: bars.map((b) => b.day), close: bars.map((b) => b.close) }, "futures");
  const spyS1 = storedFactsOf({ days: spy.map((b) => b.day), close: spy.map((b) => b.close) }, "equity", true)!;
  const [stored] = assetSignalRows(SESSION, [
    { id: "SPY", name: "SPY", kind: "equity", barDay: SESSION, close: spy.at(-1)!.close, s1: spyS1 },
    { id: "^N225", name: "Nikkei 225", kind: "futures", barDay: SESSION, close: bars.at(-1)!.close, s1 },
  ]);
  assert.deepEqual(got.row, stored, "same rule, same SPY comparison as a future");
  // A long weekend plus a holiday is still read; a week-old close is not.
  assert.ok("row" in indexSignalOf({ id: "^X", name: "X", bars: series(300, "2026-12-16", up) }, spy, SESSION));
  const old = indexSignalOf({ id: "^X", name: "X", bars: series(300, "2026-12-14", up) }, spy, SESSION);
  assert.match((old as { why: string }).why, /more than 6 days old/);
  assert.match((indexSignalOf({ id: "^X", name: "X", bars: series(100, SESSION, up) }, spy, SESSION) as { why: string }).why, /Only 100 daily closes from Yahoo Finance/);
  assert.match((indexSignalOf({ id: "^X", name: "X", bars: series(300, SESSION, up) }, [], SESSION) as { why: string }).why, /No stored SPY closes/);
});

test("collectSignalWorld: all 34 over runs, PER_RUN a run, once a session, reasons for the rest, cost stored; the lists read it", async () => {
  const db = { sql: await migratedDb() };
  try {
    assert.equal(WORLD_INDEXES.length, 34);
    const calls: string[] = [];
    const deps = {
      now: NOW,
      day: SESSION,
      spy: async () => spy,
      closes: async (c: { id: string }, _d: string, meter: { requests: number; bytes: number }) => {
        calls.push(c.id);
        meter.requests++;
        meter.bytes += 50_000;
        if (c.id === "^VIX") throw new Error("status 500");
        return series(c.id === "^GSPC" ? 120 : 300, SESSION, up);
      },
    };
    const lines: string[] = [];
    for (let i = 0; i < 5; i++) lines.push(await collectSignalWorld(db.sql, deps));
    assert.equal(calls.length, 34, "each index read once for the session");
    assert.equal(new Set(calls).size, 34);
    assert.match(lines[0], new RegExp(`${PER_RUN} indexes read this run, ${34 - PER_RUN} left`));
    assert.match(lines[0], /cost 12 requests, 586 KB, \d+\.\d s/);
    assert.match(lines.at(-1)!, /done \(32 read, 2 not read\)/);
    const store = await kvOf(db, WORLD_KEY);
    assert.equal(store.rows.length, 32);
    assert.match(store.notRead["^VIX"], /^Yahoo Finance: status 500/);
    assert.match(store.notRead["^GSPC"], /Only 120 daily closes/);
    assert.equal(typeof store.cost.ms, "number");
    // The Signal column and the market card read it, merged after the coins.
    await db.sql`insert into kv (key, value, at) values (${TODAY_KEY}, ${JSON.stringify({ v: 3, day: SESSION, at: "x", source: "s", scanned: 0, read: 0, counts: {}, boardAt: null, all: {}, top: [], assets: null })}::jsonb, now())`;
    const view = await readSignalsToday(db.sql);
    assert.ok(view!.assets!.rows.some((r) => r.s === "^N225"));
    assert.match(view!.assets!.notRead!["^VIX"], /status 500/);
    const card = await assetSignalFor(db.sql, { kind: "futures", id: "^N225" }, new Date(NOW));
    assert.ok(JSON.stringify(card).includes("^N225"));
  } finally {
    // in-memory: nothing to close
  }
});

test("collectSignalWorld: a refusal stops the run and starts the breakout reader's shared pause; a pause reads nothing", async () => {
  const db = { sql: await migratedDb() };
  try {
    let n = 0;
    const line = await collectSignalWorld(db.sql, { now: NOW, day: SESSION, spy: async () => spy, closes: async () => { n++; if (n === 3) throw new WorldRefused(429); return series(300, SESSION, up); } });
    assert.match(line, /stopped: Yahoo Finance turned the request down \(429\)/);
    assert.equal((await kvOf(db, REFUSAL_KEY)).status, 429);
    assert.equal((await kvOf(db, WORLD_KEY)).rows.length, 2, "the refused index is not marked read");
    let after = 0;
    const paused = await collectSignalWorld(db.sql, { now: NOW + 3600_000, day: SESSION, spy: async () => spy, closes: async () => { after++; return []; } });
    assert.match(paused, /^signals world paused/);
    assert.equal(after, 0);
  } finally {
    // in-memory: nothing to close
  }
});

test("mergeCoins keeps the earlier store's not-read reasons when the world store is merged after the coins", () => {
  const a = { day: "d", at: "a", rows: [], notRead: { "X-USD": "coin why" } };
  const w = { day: "d", at: "a", rows: [], notRead: { "^VIX": "index why" }, readFor: {} };
  assert.deepEqual(mergeCoins(a, w)!.notRead, { "X-USD": "coin why", "^VIX": "index why" });
});

test("wired: its own collector step on the stocks lane with the breakout reader's host, and the list cell says why when not read", () => {
  const ledger = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.match(ledger, /"signals world": async \(until\) => \(await import\("@\/lib\/signals\/world-indexes\.server"\)\)\.collectSignalWorld\(/);
  const lanes = readFileSync(new URL("../jobs/lanes.ts", import.meta.url), "utf8");
  assert.match(lanes, /"signals world": \{ lane: "stocks", hosts: \["query1\.finance\.yahoo\.com"\] \}/);
  const desk = readFileSync(new URL("../../components/desk.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(desk, /do not hold world indexes/, "the old 'not in the stored readings' line is gone");
});
