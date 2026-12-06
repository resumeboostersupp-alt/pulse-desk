// The coin page loader and the hourly order-flow collector (register 2026-12-07-crypto-orderflow-forward) against an
// in-memory Postgres (PGLite, every migration applied) and a fake fetch serving trimmed live answers. No network.
//
//   node --experimental-strip-types --test src/lib/coin-desk.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const D = await import("./coin-desk.server.ts");

const fx = (name: string) => readFileSync(new URL(`./__fixtures__/coin-flow/${name}`, import.meta.url), "utf8");
const E = Date.parse("2026-12-07T10:00:00Z");
const A = E + 7 * 60_000;

/** Hourly candles (newest first, like Coinbase) with close 100 at E and 95 at E - 24h; 5-minute candles opening at 101 after A + 4h and 99 after A + 24h. */
function hourly(): string {
  const rows: number[][] = [];
  for (let k = 0; k < 48; k++) {
    const start = E - (k + 1) * 3600_000;
    const close = k === 0 ? 100 : k === 24 ? 95 : 97;
    rows.push([start / 1000, close, close, close, close, 1]);
  }
  return JSON.stringify(rows);
}
function fiveMin(url: string): string {
  const u = new URL(url);
  const s = Date.parse(u.searchParams.get("start")!), e = Date.parse(u.searchParams.get("end")!);
  const rows: number[][] = [];
  for (let t = Math.ceil(s / 300_000) * 300_000; t <= e; t += 300_000) {
    const open = t >= A + 24 * 3600_000 ? 99 : t >= A + 4 * 3600_000 ? 101 : 100;
    rows.push([t / 1000, open, open, open, open, 1]);
  }
  return JSON.stringify(rows.reverse());
}
/** OKX hourly taker rows (newest first) including the closed hour E - 1h: buy 30, sell 10. */
function taker(): string {
  const data = [[String(E), "5", "5"], [String(E - 3600_000), "10", "30"], [String(E - 7200_000), "10", "10"]];
  return JSON.stringify({ code: "0", msg: "", data });
}

function fakeFetch(calls: string[], refuse?: RegExp): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const ok = (body: string) => new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    if (refuse?.test(url)) return new Response("no", { status: 429 });
    if (/book\?level=2/.test(url)) return ok(JSON.stringify({ bids: [["99.5", "10", 1]], asks: [["100.5", "5", 1]], time: "2026-12-07T10:07:00Z" }));
    if (/granularity=3600/.test(url)) return ok(hourly());
    if (/granularity=300/.test(url)) return ok(fiveMin(url));
    if (/taker-volume.*period=1H/.test(url)) return ok(taker());
    if (/taker-volume.*period=1D/.test(url)) return ok(fx("okx-taker-1d.json"));
    if (/open-interest-volume/.test(url)) return ok(fx("okx-oi-1d.json"));
    if (/funding-rate-history/.test(url)) return ok(fx("okx-funding.json"));
    if (/\/trades\?limit/.test(url)) return ok(fx("coinbase-trades.json"));
    if (/\/stats$/.test(url)) return ok(JSON.stringify({ open: "95", high: "101", low: "94", last: "100", volume: "1000" }));
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

test("collector: one record per top coin for the closed hour, written once, scored with the frozen forecasts", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  const calls: string[] = [];
  assert.match(await D.collectCoinFlowHour(sql, { now: E + 60_000, fetch: fakeFetch(calls) }), /outside the write window/);
  assert.equal(calls.length, 0);
  const msg = await D.collectCoinFlowHour(sql, { now: A, fetch: fakeFetch(calls) });
  assert.match(msg, /coin flow hour 2026-12-07T10:00:00.000Z: 5 written/);
  const rows = await sql<{ subject: string; slot: string; detail: Record<string, number | string | null>; quoted: number }>`select subject, slot, detail, quoted from estimates where kind = 'coin-flow-hour' order by subject`;
  assert.deepEqual(rows.map((r) => r.subject), ["BTC", "DOGE", "ETH", "SOL", "XRP"]);
  const btc = rows.find((r) => r.subject === "BTC")!;
  assert.equal(btc.detail.takerBuy, 30);
  assert.equal(btc.detail.takerSell, 10);
  assert.equal(btc.detail.closeE, 100);
  assert.equal(btc.detail.closeE24, 95);
  assert.equal(btc.quoted, 100);
  const ti = 0.5, bi = (995 - 502.5) / (995 + 502.5);
  assert.ok(Math.abs((btc.detail.flow as number) - (ti + bi) / 2) < 1e-12);
  assert.ok(Math.abs((btc.detail.pMom as number) - (0.5 + 0.1 * Math.min(1, (100 / 95 - 1) / 0.05))) < 1e-12);
  // A second run inside the same hour writes nothing and asks nothing.
  const before = calls.length;
  assert.match(await D.collectCoinFlowHour(sql, { now: A + 30 * 60_000, fetch: fakeFetch(calls) }), /already written/);
  assert.equal(calls.length, before);

  // Grading waits until due, then reads 5-minute candles and keeps the tally in kv.
  assert.match(await D.gradeCoinFlow(sql, { now: A + 3600_000, fetch: fakeFetch(calls) }), /0 of 0 due graded/);
  const g = await D.gradeCoinFlow(sql, { now: A + 25 * 3600_000, fetch: fakeFetch(calls) });
  assert.match(g, /5 of 5 due graded/);
  const out = (await sql<{ outcome: { r4: number; r24: number }; hit: boolean }>`select outcome, hit from estimates where kind = 'coin-flow-hour' and subject = 'BTC'`)[0];
  assert.ok(Math.abs(out.outcome.r4 - 0.01) < 1e-12);
  assert.ok(Math.abs(out.outcome.r24 + 0.01) < 1e-12);
  assert.equal(out.hit, false, "flow positive, 24-hour return negative");
  const tally = (await sql<{ value: { written: number; graded: number; verdicts: string[] } }>`select value from kv where key = 'coin-flow-forward-tally'`)[0].value;
  assert.equal(tally.written, 3, "only BTC, ETH and SOL are in the test");
  assert.equal(tally.graded, 3);
  assert.deepEqual(tally.verdicts, ["filling in", "filling in"]);
});

test("collector: a refusing host is paused for a day and not asked again", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  const calls: string[] = [];
  const msg = await D.collectCoinFlowHour(sql, { now: A, fetch: fakeFetch(calls, /okx\.com/) });
  assert.match(msg, /paused: www\.okx\.com/);
  assert.equal(calls.filter((u) => u.includes("okx.com")).length, 1, "asked once, then paused");
  const btc = (await sql<{ detail: { takerBuy: number | null; book1: number | null } }>`select detail from estimates where kind = 'coin-flow-hour' and subject = 'BTC'`)[0];
  assert.equal(btc.detail.takerBuy, null);
  assert.ok(btc.detail.book1 != null);
});

test("coin page: order flow, history, catalysts and the Explosive readings from kv-kept feeds", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  const calls: string[] = [];
  const now = Date.parse("2026-12-06T14:20:00Z");
  const f = fakeFetch(calls);
  const v = (await D.loadCoinDesk("SOL-USD", { sql, fetch: f, now }))!;
  assert.equal(v.coin, "SOL");
  assert.ok(v.tape.data?.book && v.tape.data.tape);
  assert.ok(v.history.data && v.history.data.days.length === 30);
  assert.equal(v.network, null);
  assert.equal(v.etf, null);
  assert.ok(v.catalysts.every((c) => !/earnings|dividend|split/i.test(c.title)));
  assert.equal(v.supply.off != null, !process.env.COINGECKO_DEMO_API_KEY);
  assert.equal(v.extras.length, 5);
  assert.match(v.extras[0].label, /H8/);
  // A second view within the minute reads the kept copies: no new Coinbase request.
  const cb = calls.filter((u) => u.includes("coinbase")).length;
  await D.loadCoinDesk("SOL-USD", { sql, fetch: f, now: now + 30_000 });
  assert.equal(calls.filter((u) => u.includes("coinbase")).length, cb);
  assert.equal(await D.loadCoinDesk("../x", { sql, fetch: f, now }), null);
});
