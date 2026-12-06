// The chain loader against an in-memory Postgres and a fake Alpaca: shared kv cache (15 s in market hours), the
// pause after a refusal, and the separate open-interest pause. No network.
//
//   node --experimental-strip-types --test src/lib/options-chain.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { loadChainView, LIVE_TTL_OPEN_MS, cleanSymbol } = await import("./options-chain.server.ts");

process.env.ALPACA_KEY_ID = "test-id";
process.env.ALPACA_SECRET_KEY = "test-secret";

// Wednesday 2026-12-02 15:00 UTC = 10:00 ET, market open.
const OPEN = Date.parse("2026-12-02T15:00:00Z");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const snap = (expiry: string, strike: number, type: "C" | "P", bid: number, ask: number, volume = 10) => {
  const id = `SPY${expiry.slice(2).replace(/-/g, "")}${type}${String(strike * 1000).padStart(8, "0")}`;
  return [id, { latestQuote: { bp: bid, ap: ask, t: "2026-12-02T14:59:50Z" }, dailyBar: { v: volume }, impliedVolatility: 0.2, greeks: { delta: type === "C" ? 0.5 : -0.5 } }] as const;
};

function fakeAlpaca(state: { status?: number; oiStatus?: number }) {
  const urls: string[] = [];
  const fetchImpl = (async (input: string | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/v2/stocks/snapshots")) return state.status ? json({}, state.status) : json({ SPY: { latestTrade: { p: 600, t: "2026-12-02T14:59:59Z" }, prevDailyBar: { c: 598 } } });
    if (url.includes("/v1beta1/options/snapshots/SPY")) {
      if (state.status) return json({}, state.status);
      const u = new URL(url);
      const one = u.searchParams.get("expiration_date");
      const exps = one ? [one] : ["2026-12-04", "2026-12-18"];
      return json({ snapshots: Object.fromEntries(exps.flatMap((e) => [snap(e, 600, "C", 3, 3.2, 500), snap(e, 600, "P", 2.8, 3, 400), snap(e, 605, "C", 1, 1.1)])), next_page_token: null });
    }
    if (url.includes("paper-api.alpaca.markets/v2/options/contracts")) {
      if (state.oiStatus) return json({}, state.oiStatus);
      return json({ option_contracts: [{ symbol: "SPY261204C00600000", open_interest: "100", open_interest_date: "2026-12-01" }, { symbol: "SPY261204P00600000", open_interest: "1000", open_interest_date: "2026-12-01" }, { symbol: "SPY261204C00605000", open_interest: "7", open_interest_date: "2026-12-01" }], next_page_token: null });
    }
    return json({}, 404);
  }) as typeof fetch;
  return { urls, fetchImpl };
}

async function db(): Promise<Sql> {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  return sql;
}

test("cleanSymbol accepts plain tickers only", () => {
  assert.equal(cleanSymbol(" spy "), "SPY");
  assert.equal(cleanSymbol("BRK.B"), "BRK.B");
  assert.equal(cleanSymbol("SPY;drop"), null);
});

test("reads the chain once, serves the kv copy for 15 s in market hours, then reads the expiry again", async () => {
  const sql = await db();
  const fake = fakeAlpaca({});
  const first = await loadChainView("SPY", null, OPEN, fake.fetchImpl, sql);
  assert.ok(first.view, first.unavailable ?? "");
  assert.equal(first.view.expiry, "2026-12-04", "the nearest expiry by default");
  assert.deepEqual(first.view.expiries.map((e) => e.expiry), ["2026-12-04", "2026-12-18"]);
  assert.equal(first.view.contracts.length, 3);
  assert.equal(first.view.contracts.find((c) => c.strike === 600 && c.type === "P")?.openInterest, 1000);
  assert.equal(first.view.openInterest.date, "2026-12-01");
  assert.equal(first.view.refreshMs, LIVE_TTL_OPEN_MS);
  assert.match(first.view.feed, /indicative/);
  assert.equal(first.view.term.length, 2);
  const reads = fake.urls.length;
  assert.equal(reads, 4, "price, overview, expiry, open interest");

  await loadChainView("SPY", null, OPEN + 10_000, fake.fetchImpl, sql);
  assert.equal(fake.urls.length, reads, "inside 15 s: the stored copy");

  await loadChainView("SPY", "2026-12-04", OPEN + 16_000, fake.fetchImpl, sql);
  assert.equal(fake.urls.length, reads + 1, "after 15 s only the expiry is read again (overview kept 60 s, open interest 6 h)");
  assert.ok(fake.urls.at(-1)!.includes("expiration_date=2026-12-04"));

  const other = await loadChainView("SPY", "2026-12-18", OPEN + 17_000, fake.fetchImpl, sql);
  assert.equal(other.view?.expiry, "2026-12-18");
  const bogus = await loadChainView("SPY", "2030-01-01", OPEN + 17_000, fake.fetchImpl, sql);
  assert.equal(bogus.view?.expiry, "2026-12-04", "an expiry not listed falls back to the nearest");
});

test("a 429 pauses every Alpaca chain read and the stored copy is served meanwhile", async () => {
  const sql = await db();
  const state: { status?: number } = {};
  const fake = fakeAlpaca(state);
  await loadChainView("SPY", null, OPEN, fake.fetchImpl, sql);
  state.status = 429;
  const during = await loadChainView("SPY", null, OPEN + 70_000, fake.fetchImpl, sql);
  assert.ok(during.view, "the stored chain is still shown");
  const n = fake.urls.length;
  state.status = undefined;
  await loadChainView("SPY", null, OPEN + 140_000, fake.fetchImpl, sql);
  assert.equal(fake.urls.length, n, "paused: no request for an hour");
  const [row] = await sql<{ value: { status: number } }>`select value from kv where key = 'options-alpaca-pause'`;
  assert.equal((typeof row.value === "string" ? JSON.parse(row.value) : row.value).status, 429);
  const fresh = await loadChainView("QQQ", null, OPEN + 140_000, fake.fetchImpl, sql);
  assert.equal(fresh.view, null);
  assert.match(fresh.unavailable ?? "", /paused/);
});

test("a refusal of the open-interest list pauses only open interest", async () => {
  const sql = await db();
  const fake = fakeAlpaca({ oiStatus: 403 });
  const got = await loadChainView("SPY", null, OPEN, fake.fetchImpl, sql);
  assert.ok(got.view);
  assert.equal(got.view.contracts.every((c) => c.openInterest == null), true);
  assert.match(got.view.openInterest.note ?? "", /refused the open-interest list \(403\)/);
  const again = await loadChainView("SPY", null, OPEN + 20_000, fake.fetchImpl, sql);
  assert.match(again.view?.openInterest.note ?? "", /paused/);
  assert.equal(fake.urls.filter((u) => u.includes("paper-api")).length, 1);
});

test("no keys: says so and reads nothing", async () => {
  const sql = await db();
  const saved = process.env.ALPACA_KEY_ID;
  delete process.env.ALPACA_KEY_ID;
  const fake = fakeAlpaca({});
  const got = await loadChainView("SPY", null, OPEN, fake.fetchImpl, sql);
  process.env.ALPACA_KEY_ID = saved;
  assert.equal(got.view, null);
  assert.match(got.unavailable ?? "", /keys are not set/);
  assert.equal(fake.urls.length, 0);
});
