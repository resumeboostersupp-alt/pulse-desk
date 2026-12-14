// The Alpaca reader behind "Big and unusual calls today" (options2), against an in-memory Postgres (PGLite, every
// migration applied) and a fake Alpaca. No network, no keys (a made-up pair).
//
//   node --experimental-strip-types --test src/lib/options-big.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const big = await import("./options-big.server.ts");
const { BIG_KEY, RANK_KEY, PAUSE_KEY, OI_PAUSE_KEY, BARS_PAUSE_KEY, collectBigOptions, loadBigView } = big;
type BigToday = import("./options-big.server.ts").BigToday;

const KEYS = { id: "test-id", secret: "test-secret" };
// Monday 2026-12-14, 16:30 New York: the session has closed, volumes are final.
const NOW = new Date("2026-12-14T21:30:00Z");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
}
async function put(sql: Sql, key: string, value: unknown) {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
}
async function db(): Promise<Sql> {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  return sql;
}

/** One underlying's chain: a big call (3,000 traded, OI 400) and a quiet put. */
const chainOf = (sym: string) => ({
  snapshots: {
    [`${sym}261218C00015000`]: { latestQuote: { bp: 0.5, ap: 0.54, t: "2026-12-14T20:59:00Z" }, latestTrade: { p: 0.54, s: 10, t: "2026-12-14T20:44:00Z" }, dailyBar: { v: 3000 } },
    [`${sym}261218P00012000`]: { latestQuote: { bp: 0.1, ap: 0.12, t: "2026-12-14T20:59:00Z" }, latestTrade: { p: 0.11, s: 1, t: "2026-12-14T20:40:00Z" }, dailyBar: { v: 20 } },
  },
  next_page_token: null,
});

type Answer = { status?: number };
function fakeAlpaca(o: { chain?: Answer; oi?: Answer; bars?: Answer } = {}) {
  const urls: string[] = [];
  const f = (async (input: string | URL) => {
    const url = String(input);
    urls.push(url);
    const u = new URL(url);
    if (u.pathname === "/v2/stocks/snapshots") {
      const syms = (u.searchParams.get("symbols") ?? "").split(",");
      return json(Object.fromEntries(syms.map((s) => [s, { latestTrade: { p: 13, t: "2026-12-14T20:59:59Z" }, prevDailyBar: { c: 12.5 } }])));
    }
    if (u.pathname.startsWith("/v1beta1/options/snapshots/")) {
      if (o.chain?.status) return json({ message: "no" }, o.chain.status);
      return json(chainOf(decodeURIComponent(u.pathname.split("/").pop()!)));
    }
    if (u.pathname === "/v2/options/contracts") {
      if (o.oi?.status) return json({ message: "no" }, o.oi.status);
      const sym = u.searchParams.get("underlying_symbols")!;
      return json({ option_contracts: [{ symbol: `${sym}261218C00015000`, open_interest: "400", open_interest_date: "2026-12-11" }], next_page_token: null });
    }
    if (u.pathname === "/v1beta1/options/bars") {
      if (o.bars?.status) return json({ message: "no" }, o.bars.status);
      const ids = (u.searchParams.get("symbols") ?? "").split(",");
      // The call's first bar in the window is Friday 2026-12-04 (1 contract), then 300 a day Tuesday to Friday.
      const days = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
      return json({ bars: Object.fromEntries(ids.filter((id) => id.includes("C")).map((id) => [id, [{ t: "2026-12-04T05:00:00Z", v: 1 }, ...days.map((d) => ({ t: `${d}T05:00:00Z`, v: 300 }))]])), next_page_token: null });
    }
    return json({}, 404);
  }) as unknown as typeof fetch;
  return { f, urls };
}

test("no keys: says so and asks nothing", async () => {
  const sql = await db();
  const { f, urls } = fakeAlpaca();
  const note = await collectBigOptions(sql, { now: NOW, deps: { fetch: f, keys: null, seed: ["SOFI"] } });
  assert.match(note, /no Alpaca keys/);
  assert.equal(urls.length, 0);
});

test("a pass: most-traded first, the five measures and the read time and source on every row, how many were read", async () => {
  const sql = await db();
  await put(sql, RANK_KEY, { totals: { TSLA: 2_000_000, SOFI: 50_000 } });
  const { f, urls } = fakeAlpaca();
  const note = await collectBigOptions(sql, { now: NOW, deps: { fetch: f, keys: KEYS, seed: ["SPY", "SOFI"], perPass: 2 } });
  assert.match(note, /read 2 of 3 ranked underlyings/);
  const today = await kv<BigToday>(sql, BIG_KEY);
  assert.ok(today);
  assert.deepEqual(Object.keys(today.symbols).sort(), ["SOFI", "TSLA"], "TSLA and SOFI lead the order; SPY waits");
  assert.equal(today.ranked, 3);
  assert.equal(today.read, 2);
  const e = today.symbols.TSLA;
  assert.equal(e.day, "2026-12-14");
  assert.equal(e.final, true);
  assert.equal(e.spot, 13);
  assert.equal(e.callVolume, 3000);
  assert.equal(e.putVolume, 20);
  assert.equal(e.oi, "read");
  assert.equal(e.avg, "read");
  assert.equal(e.rows.length, 1);
  const r = e.rows[0];
  assert.equal(r.id, "TSLA261218C00015000");
  assert.equal(r.volOi, 7.5);
  // Sessions from the first bar (12-04) to 12-11: 6, with Monday 12-07 counted as zero; 1,201 / 6.
  assert.equal(r.avgDays, 6);
  assert.equal(r.avgVolume, 200.17);
  assert.equal(r.volAvg, 14.99);
  assert.deepEqual(r.flags, ["vol-oi", "vs-average"]);
  assert.equal(r.premium, 156_000);
  assert.equal(r.readAt, NOW.toISOString());
  assert.match(r.source, /Alpaca indicative feed/);
  // The rank store now holds each read underlying's total option volume.
  const rank = await kv<{ totals: Record<string, number> }>(sql, RANK_KEY);
  assert.equal(rank?.totals.SOFI, 3020);
  // Only Alpaca hosts were asked.
  assert.ok(urls.every((u) => /^https:\/\/(data|paper-api)\.alpaca\.markets\//.test(u)), urls.join("\n"));
  // A second pass the same evening reads only what is left.
  const again = await collectBigOptions(sql, { now: new Date(NOW.getTime() + 60_000), deps: { fetch: f, keys: KEYS, seed: ["SPY", "SOFI"], perPass: 2 } });
  assert.match(again, /read 3 of 3 ranked underlyings .*\(1 this pass/);
  const view = await loadBigView(sql);
  assert.equal(Object.keys(view.today?.symbols ?? {}).length, 3);
  assert.equal(view.paused, null);
});

test("a refusal from the chain host pauses every Alpaca chain read and stops the pass", async () => {
  const sql = await db();
  const { f } = fakeAlpaca({ chain: { status: 429 } });
  const note = await collectBigOptions(sql, { now: NOW, deps: { fetch: f, keys: KEYS, seed: ["SOFI", "AAPL"] } });
  assert.match(note, /paused/);
  const pause = await kv<{ status: number; until: string }>(sql, PAUSE_KEY);
  assert.equal(pause?.status, 429);
  const { f: f2, urls } = fakeAlpaca();
  const later = await collectBigOptions(sql, { now: new Date(NOW.getTime() + 60_000), deps: { fetch: f2, keys: KEYS, seed: ["SOFI"] } });
  assert.match(later, /paused until/);
  assert.equal(urls.length, 0);
  assert.match((await loadBigView(sql, NOW.getTime() + 60_000)).paused ?? "", /429/);
});

test("a 403 on the bars pauses only the averages; the rows still come, saying the average was not read", async () => {
  const sql = await db();
  const { f } = fakeAlpaca({ bars: { status: 403 } });
  await collectBigOptions(sql, { now: NOW, deps: { fetch: f, keys: KEYS, seed: ["SOFI"] } });
  assert.equal((await kv<{ status: number }>(sql, BARS_PAUSE_KEY))?.status, 403);
  assert.equal(await kv(sql, PAUSE_KEY), null);
  const e = (await kv<BigToday>(sql, BIG_KEY))!.symbols.SOFI;
  assert.equal(e.avg, "paused");
  assert.equal(e.rows[0].avgVolume, null);
  assert.deepEqual(e.rows[0].flags, ["vol-oi"]);
});

test("a refusal from the contracts host pauses only open interest", async () => {
  const sql = await db();
  const { f } = fakeAlpaca({ oi: { status: 403 } });
  await collectBigOptions(sql, { now: NOW, deps: { fetch: f, keys: KEYS, seed: ["SOFI"] } });
  assert.equal((await kv<{ status: number }>(sql, OI_PAUSE_KEY))?.status, 403);
  assert.equal(await kv(sql, PAUSE_KEY), null);
  const e = (await kv<BigToday>(sql, BIG_KEY))!.symbols.SOFI;
  assert.equal(e.oi, "paused");
  assert.equal(e.rows[0].openInterest, null);
  assert.deepEqual(e.rows[0].flags, ["vs-average"]);
});

test("the collector's options flow step gives its time to this reader while Nasdaq refuses its own", async () => {
  const sql = await db();
  const flow = await import("./options-flow.server.ts");
  await put(sql, flow.OWN_REFUSAL_KEY, { status: 403, at: "2026-12-08T15:00:00Z" });
  const { f, urls } = fakeAlpaca();
  const note = await flow.collectOptionsFlow(sql, { now: NOW, deps: { big: { fetch: f, keys: KEYS, seed: ["SOFI"] } } });
  assert.match(note, /^options flow stopped: api\.nasdaq\.com refused .*; options big: read 1 of 1 ranked underlyings/);
  assert.ok(urls.length > 0 && urls.every((u) => !u.includes("nasdaq")));
  assert.equal((await kv<BigToday>(sql, BIG_KEY))?.symbols.SOFI.rows.length, 1);
});
