// The chain explorer's server side and the big-trades table's context: what a chain read keeps for the explorer, the
// on-demand read's limits (once an hour per stock, the hourly allowance, refusals), the histories, the unusual archive
// and its outcomes, and loadFlowView's store-only context. In-memory Postgres (PGLite), the saved SOFI chain, no network.
//   node --experimental-strip-types --test src/lib/options-explorer.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { parseNasdaqChain } from "./options-flow.ts";

aliasImports({ "@/lib/db": DB_STUB });
const ex = await import("./options-explorer.server.ts");
const flow = await import("./options-flow.server.ts");
const { takeChains, UDAY_PREFIX } = await import("./options-unusual.server.ts");

const RAW = readFileSync(new URL("./__fixtures__/nasdaq-option-chain-SOFI-all-2026-12-06.json", import.meta.url), "utf8");
const SOFI = parseNasdaqChain(JSON.parse(RAW), "SOFI")!;
const json = (body: string, status = 200, type = "application/json") => new Response(body, { status, headers: { "content-type": type } });

async function fresh(): Promise<Sql> {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  return sql;
}
async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
}
async function put(sql: Sql, key: string, value: unknown) {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
}

test("a chain read keeps the compact chain for always-kept names and page reads, not for rotation reads of others", async () => {
  const sql = await fresh();
  const now = new Date("2026-12-07T18:00:00Z");
  await takeChains(sql, [{ symbol: "SOFI", chain: SOFI, kind: "rotation" }, { symbol: "ZZZZ", chain: { ...SOFI, symbol: "ZZZZ" }, kind: "rotation" }, { symbol: "ABCD", chain: { ...SOFI, symbol: "ABCD" }, kind: "page" }], now);
  assert.ok(await kv(sql, `${ex.EXPLORER_PREFIX}SOFI`), "SOFI is on the fixed list");
  assert.equal(await kv(sql, `${ex.EXPLORER_PREFIX}ZZZZ`), null);
  assert.ok(await kv(sql, `${ex.EXPLORER_PREFIX}ABCD`));
});

test("the explorer reads on demand through the one reader: once an hour per stock, then the stored copy with its time", async () => {
  const sql = await fresh();
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(url);
    return json(RAW);
  };
  const t0 = new Date("2026-12-07T18:00:00Z");
  const v = await ex.loadExplorer(sql, "sofi", { now: t0, fetch });
  assert.equal(calls.length, 1);
  assert.ok(new URL(calls[0]).host === "api.nasdaq.com");
  assert.equal(v.symbol, "SOFI");
  assert.equal(v.chain?.spot, 12.925);
  assert.equal(v.note, null);
  assert.equal(v.rate.source, "4% fallback (the site holds no SOFR reading)");
  // Within the hour: the stored chain, no request.
  await ex.loadExplorer(sql, "SOFI", { now: new Date("2026-12-07T18:30:00Z"), fetch });
  assert.equal(calls.length, 1);
  // After an hour the reader is asked again.
  await ex.loadExplorer(sql, "SOFI", { now: new Date("2026-12-07T19:05:00Z"), fetch });
  assert.equal(calls.length, 2);
});

test("the on-demand allowance and a refusal stop the reader; the explorer says why", async () => {
  const sql = await fresh();
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(url);
    return json(RAW);
  };
  const now = new Date("2026-12-07T18:10:00Z");
  await put(sql, "options-flow-ondemand", { hour: "2026-12-07T18", n: flow.ON_DEMAND_HOURLY_MAX });
  const capped = await ex.loadExplorer(sql, "AAPL", { now, fetch });
  assert.equal(calls.length, 0);
  assert.equal(capped.chain, null);
  assert.match(capped.note ?? "", /allowance/);
  await put(sql, "options-flow-ondemand", { hour: "2026-12-07T17", n: 99 });
  const refused = await ex.loadExplorer(sql, "AAPL", { now, fetch: async () => json("<html>", 429, "text/html") });
  assert.match(refused.note ?? "", /turned the request down \(429\)/);
  assert.ok(await kv(sql, flow.OWN_REFUSAL_KEY), "the refusal is recorded for every Nasdaq reader");
  const after = await ex.loadExplorer(sql, "MSFT", { now, fetch });
  assert.equal(calls.length, 0);
  assert.match(after.note ?? "", /^Not read now/);
});

test("SOFR, IV history, OCC put/call (market and name) and earnings context come from the store", async () => {
  const sql = await fresh();
  await put(sql, ex.NYFED_KEY, { at: 1, data: { rates: { SOFR: [{ d: "2026-12-03", r: 4.31 }, { d: "2026-12-04", r: 4.33 }] } } });
  for (const [day, v] of [["2026-12-03", { SOFI: [100, 50], AAA: [10, 30] }], ["2026-12-04", { SOFI: [80, 80], AAA: [20, 0] }]] as const)
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values ('options-day', 'occ', ${day}, now(), 2, ${JSON.stringify({ day, v })}::jsonb, now())`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('options-card-day', 'SOFI', '2026-12-04', now(), 0.61, ${JSON.stringify({ iv: 0.61, ivr: null })}::jsonb)`;
  await put(sql, "catalysts:SOFI", { earnings: { date: "2027-01-26", timing: "before the open" } });
  await put(sql, `${ex.EXPLORER_PREFIX}SOFI`, (await import("./options-explorer.ts")).packChain(SOFI, "2026-12-07T17:50:00Z", "session", "2026-12-07"));
  const v = await ex.loadExplorer(sql, "SOFI", { now: new Date("2026-12-07T18:00:00Z"), fetch: async () => assert.fail("no read: the stored chain is fresh") });
  assert.equal(v.rate.value, 0.0433);
  assert.equal(v.rate.asOf, "2026-12-04");
  assert.deepEqual(v.ivHistory, [{ day: "2026-12-04", iv: 0.61, ivr: null }]);
  assert.deepEqual(v.pcName.map((p) => [p.day, p.ratio]), [["2026-12-03", 0.5], ["2026-12-04", 1]]);
  assert.deepEqual(v.pcMarket.map((p) => [p.day, p.calls, p.puts]), [["2026-12-03", 110, 80], ["2026-12-04", 100, 80]]);
  assert.ok(await kv(sql, ex.PC_MARKET_KEY), "the market total is cached per newest OCC day");
  assert.equal(v.earnings?.report?.date, "2027-01-26");
  assert.ok(v.earnings!.past.length >= 4, "SOFI's stored report moves");
  assert.ok(v.earnings?.implied == null || v.earnings.implied.expiry >= "2027-01-26");
});

test("the unusual archive keeps finished days' top prints; outcomes come from stored closes", async () => {
  const sql = await fresh();
  const row = (symbol: string, score: number) => ({ symbol, id: `${symbol}1`, type: "C", strike: 10, expiry: "2026-12-18", score, spot: 10, premium: 50_000, side: "bought", to: "2026-12-07T18:00:00Z", excluded: null });
  await put(sql, `${UDAY_PREFIX}2026-12-07`, { day: "2026-12-07", rows: [row("AAA", 60), row("BBB", 40)], excluded: [] });
  await put(sql, `${UDAY_PREFIX}2026-12-08`, { day: "2026-12-08", rows: [row("AAA", 50)], excluded: [] });
  assert.equal(await ex.archiveUnusual(sql, "2026-12-08"), 1, "only the finished day");
  assert.equal(await ex.archiveUnusual(sql, "2026-12-08"), 0, "once");
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"];
  for (const [i, d] of days.entries()) await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('AAA', ${d}::date, ${100 + i}, 0, 0, 0, false, false, false, false)`;
  const past = await ex.loadUnusualPast(sql, new Date("2026-12-15T15:00:00Z"));
  const aaa = past.days[0].rows.find((r) => r.s === "AAA")!;
  assert.ok(Math.abs(aaa.after[1]! - 0.01) < 1e-12);
  assert.ok(Math.abs(aaa.after[5]! - 0.05) < 1e-12);
  assert.equal(aaa.after[20], null);
  assert.deepEqual(past.days[0].rows.find((r) => r.s === "BBB")!.after, { 1: null, 5: null, 20: null });
  assert.equal(past.closesThrough, "2026-12-14");
});

test("search finds optionable names by symbol, then by name", async () => {
  const sql = await fresh();
  await put(sql, "options-coverage", { universe: ["AAPL", "SOFI", "SPY", "APP"] });
  const hits = await ex.searchOptionable(sql, "ap");
  assert.equal(hits[0].s, "APP");
  assert.ok(hits.some((h) => h.s === "AAPL"));
  assert.ok((await ex.searchOptionable(sql, "sofi technologies")).length <= 1);
  assert.deepEqual(await ex.searchOptionable(sql, ""), []);
});

test("the big-trades table's context: card IV rank, the matching ranked print, ex-dividend and both tests' status", async () => {
  const sql = await fresh();
  const fr = { symbol: "SOFI", id: "SOFI261218C00015000", type: "C", expiry: "2026-12-18", strike: 15, volume: 4000, openInterest: 900, flags: ["vol-oi"], day: "2026-12-07" };
  await put(sql, flow.TODAY_KEY, { builtAt: "x", symbols: { SOFI: { symbol: "SOFI", day: "2026-12-07", readAt: "2026-12-07T18:00:00Z", kind: "session", spot: 12.9, callPremium: 1, putPremium: 1, callVolume: 5000, putVolume: 5000, callHeavyUnusual: null, occMultiple: null, rows: [fr] } }, confirmed: null, lastPass: null });
  await put(sql, "options-card:SOFI", { day: "2026-12-07", card: { iv30: 0.6, ivRank: { rank: 0.42, days: 25 } } });
  await put(sql, "catalysts:SOFI", { dividends: { exDate: "2026-12-10" } });
  await put(sql, `${UDAY_PREFIX}2026-12-07`, { day: "2026-12-07", rows: [], excluded: [{ id: fr.id, to: "2026-12-07T18:00:00Z", ownMean: 220, share: 0.4, excluded: "spread", why: "paired", last: 1, bid: 0.9, ask: 1 }] });
  await put(sql, "options-tests-tally", { clusters: { verdict: "collecting", note: "0 of 250" } });
  const v = await flow.loadFlowView(sql);
  assert.deepEqual(v.context?.cards.SOFI, { iv30: 0.6, ivRank: 0.42, ivDays: 25, day: "2026-12-07" });
  assert.equal(v.context?.prints[fr.id]?.excluded, "spread");
  assert.equal(v.context?.prints[fr.id]?.ownMean, 220);
  assert.equal(v.context?.exDividend.SOFI, "2026-12-10");
  assert.deepEqual(v.context?.tests.map((t) => [t.id, t.status]), [["2026-12-02-options-unusual-forward", "running"], ["2026-12-07-unusual-clusters-forward", "collecting"]]);
});
