// The door (pipeline2): declared shapes, rows sorted before the write, the bad ones kept in ingest_quarantine with the
// reason and counted by source for Data status. Pure parts, then the store against an in-memory Postgres (PGlite) with
// every migration.
//
//   node --experimental-strip-types --test src/lib/ingest/door.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DAILY_CLOSE, LISTING_CLOSE, PRICE_POINT, fieldProblem, groupBad, rowProblem, sortAtDoor } from "./door.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const NOW = Date.parse("2026-12-19T23:00:00Z");

test("price_points: a good quote passes; a zero price, a missing time, a time in the future or two weeks old is turned away with its reason", () => {
  const ok = { symbol: "AAPL", kind: "stock", at: NOW - 60_000, price: 250.1 };
  assert.equal(rowProblem(PRICE_POINT, ok, { now: NOW }), null);
  assert.equal(rowProblem(PRICE_POINT, { ...ok, price: 0 }, { now: NOW }), "price at or below 0 dollars");
  assert.equal(rowProblem(PRICE_POINT, { ...ok, price: Number.NaN }, { now: NOW }), "price not a number");
  assert.equal(rowProblem(PRICE_POINT, { ...ok, price: 2e7 }, { now: NOW }), "price above 10000000 dollars");
  assert.equal(rowProblem(PRICE_POINT, { ...ok, at: null }, { now: NOW }), "at missing");
  assert.equal(rowProblem(PRICE_POINT, { ...ok, at: NOW + 3_600_000 }, { now: NOW }), "at in the future");
  assert.equal(rowProblem(PRICE_POINT, { ...ok, at: NOW - 15 * 86_400_000 }, { now: NOW }), "at too old");
  assert.equal(rowProblem(PRICE_POINT, { ...ok, at: NOW + 5 * 60_000 }, { now: NOW }), null, "a few minutes of clock skew is allowed");
});

test("closes_daily: a day after the batch's session or not a real date is turned away; a string number is read as a number", () => {
  const ctx = { now: NOW, through: "2026-12-18" };
  assert.equal(rowProblem(DAILY_CLOSE, { symbol: "BRK-B", day: "2026-12-18", close: "512.4" }, ctx), null);
  assert.equal(rowProblem(DAILY_CLOSE, { symbol: "BRK-B", day: "2026-12-19", close: 512 }, ctx), "day after the batch's session");
  assert.equal(rowProblem(DAILY_CLOSE, { symbol: "BRK-B", day: "2026-02-30", close: 512 }, ctx), "day not a date");
  assert.equal(rowProblem(DAILY_CLOSE, { symbol: "", day: "2026-12-18", close: 512 }, ctx), "symbol missing");
  assert.equal(rowProblem(DAILY_CLOSE, { symbol: "X", day: "2026-12-18", close: -1 }, ctx), "close at or below 0 dollars");
});

test("universe_names: the previous close may be absent but not zero; a day after today is turned away", () => {
  assert.equal(rowProblem(LISTING_CLOSE, { symbol: "ABCD", close: 1.2, prev: null, day: "2026-12-18" }, { now: NOW }), null);
  assert.equal(rowProblem(LISTING_CLOSE, { symbol: "ABCD", close: 1.2, prev: 0, day: "2026-12-18" }, { now: NOW }), "prev at or below 0 dollars");
  assert.equal(rowProblem(LISTING_CLOSE, { symbol: "ABCD", close: 1.2, day: "2026-12-20" }, { now: NOW }), "day after today");
});

test("sorting keeps order; bad rows group by reason with their count and at most five samples", () => {
  const rows = [1, 0, 2, -1, 0, 0, 0, 0, 0, 3].map((price, i) => ({ symbol: `S${i}`, kind: "stock", at: NOW, price }));
  const s = sortAtDoor(PRICE_POINT, rows, { now: NOW });
  assert.deepEqual(s.good.map((r) => r.price), [1, 2, 3]);
  const g = groupBad(s.bad);
  assert.equal(g.length, 1);
  assert.equal(g[0].reason, "price at or below 0 dollars");
  assert.equal(g[0].n, 7);
  assert.equal(g[0].samples.length, 5);
  assert.equal(fieldProblem("x", { type: "string", oneOf: ["a"] }, "b", { now: NOW }), "x not one of a");
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) await pg.exec(readFileSync(new URL(f, root), "utf8")).catch(() => undefined);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("the store: one quarantine row a call and reason (count, samples, source, build); counts by store and source for Data status; the live rows are only the good ones", async () => {
  const sql = await memoryDb();
  const { admit, quarantineCounts, collectorVersion } = await import("./door.server.ts");
  const at = Date.now();
  const rows = [
    { symbol: "AAA", kind: "stock", at, price: 10 },
    { symbol: "BBB", kind: "stock", at, price: 0 },
    { symbol: "CCC", kind: "stock", at: null, price: 5 },
    { symbol: "DDD", kind: "stock", at, price: 0 },
  ];
  const good = await admit(sql, PRICE_POINT, "yahoo", rows, { now: at });
  assert.deepEqual(good.map((r) => r.symbol), ["AAA"]);
  const kept = await sql<{ reason: string; n: number; samples: Array<{ symbol: string }>; source: string; collector: string }>`select reason, n, samples, source, collector from ingest_quarantine order by n desc`;
  assert.deepEqual(kept.map((k) => [k.reason, k.n, k.samples.map((x) => x.symbol)]), [["price at or below 0 dollars", 2, ["BBB", "DDD"]], ["at missing", 1, ["CCC"]]]);
  assert.ok(kept.every((k) => k.source === "yahoo" && k.collector === collectorVersion()));
  await admit(sql, DAILY_CLOSE, "marketstack-eod", [{ symbol: "EEE", day: "2026-13-01", close: 1 }], { now: at, through: "2026-12-18" });
  const counts = await quarantineCounts(sql);
  assert.deepEqual(counts.map((c) => [c.dataset, c.source, c.n, c.calls]), [["price_points", "yahoo", 3, 2], ["closes_daily", "marketstack-eod", 1, 1]]);
  assert.deepEqual(counts[0].reasons, ["at missing", "price at or below 0 dollars"]);
  assert.equal(await admit(sql, PRICE_POINT, "yahoo", [rows[0]], { now: at }).then((g) => g.length), 1);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from ingest_quarantine`)[0].n, 3, "a clean call adds no quarantine row");
  assert.equal(collectorVersion({ VERCEL_GIT_COMMIT_SHA: "0123456789abcdef" }), "0123456789ab");
  assert.equal(collectorVersion({}), "local");
});

test("pipeline3 shapes: a screen row's impossible return, an end-of-day bar's crossed range, a malformed accession, a reading known in the future", async () => {
  const { SCREEN_DAY, EOD_BAR, SEC_FILING, OBSERVATION } = await import("./door.ts");
  const through = { now: NOW, through: "2026-12-18" };
  assert.equal(rowProblem(SCREEN_DAY, { symbol: "AAPL", day: "2026-12-18", close: 250, ret1: 0.01, ret5: -0.02, ret20: 0.1, z: 0.4 }, through), null);
  assert.equal(rowProblem(SCREEN_DAY, { symbol: "AAPL", day: "2026-12-18", close: 250, ret1: -1.5 }, through), "ret1 below -1 as a fraction");
  assert.equal(rowProblem(SCREEN_DAY, { symbol: "AAPL", day: "2026-12-18", close: 250, ret20: 120 }, through), "ret20 above 100 as a fraction");
  const bar = { symbol: "X", day: "2026-12-18", open: 10, high: 11, low: 9, close: 10.5, volume: 1000 };
  assert.equal(rowProblem(EOD_BAR, bar, { now: NOW }), null);
  assert.equal(rowProblem(EOD_BAR, { ...bar, high: 8 }, { now: NOW }), "high below low");
  assert.equal(rowProblem(EOD_BAR, { ...bar, close: 13 }, { now: NOW }), "close outside the day's range");
  assert.equal(rowProblem(EOD_BAR, { ...bar, close: 11.1 }, { now: NOW }), null, "a close just past the high (a late print) is kept");
  assert.equal(rowProblem(EOD_BAR, { ...bar, volume: -5 }, { now: NOW }), "volume below 0 shares");
  assert.equal(rowProblem(SEC_FILING, { cik: "1234567", accession: "0001234567-26-000123", form: "8-K", filed: "2026-12-11" }, { now: NOW }), null);
  assert.equal(rowProblem(SEC_FILING, { cik: "1234567", accession: "0001234567-26-123", form: "8-K", filed: "2026-12-11" }, { now: NOW }), "accession badly formed");
  assert.equal(rowProblem(SEC_FILING, { cik: "1234567", accession: "0001234567-26-000123", form: "8-K", filed: "2027-01-02" }, { now: NOW }), "filed after today");
  assert.equal(rowProblem(OBSERVATION, { seriesId: "fred:UNRATE", periodStart: "2026-11-01", value: null, knownAt: new Date(NOW).toISOString() }, { now: NOW }), null);
  assert.equal(rowProblem(OBSERVATION, { seriesId: "fred:UNRATE", periodStart: "2026-11-01", value: 4.1, knownAt: new Date(NOW + 3 * 86_400_000).toISOString() }, { now: NOW }), "knownAt in the future");
  assert.equal(rowProblem(OBSERVATION, { seriesId: "fred:UNRATE", periodStart: "2026-11-01", value: "n/a", knownAt: new Date(NOW).toISOString() }, { now: NOW }), "value not a number");
});

test("bets at the door: a dropped row says not stored, a repaired one says kept with the field emptied, by exchange; a clean row adds nothing", async () => {
  const { betDoor } = await import("../bets-door.ts");
  const ok = { venue: "kalshi", id: "K-1", eventId: "E-1", event: "Will it rain?", outcome: "Yes", category: "", price: 0.4, bid: 0.39, ask: 0.41, volumeDay: 10, volume: 100, closesAt: "2026-12-31T00:00:00Z", url: "", exclusive: false, other: "", matchKey: "", changeDay: null } as const;
  const by = betDoor([ok, { ...ok, id: "" }, { ...ok, venue: "polymarket", id: "P-1", price: 1.7 }, { ...ok, id: "K-2", bid: 0.6, ask: 0.4 }] as never, NOW);
  assert.deepEqual([...by.keys()].sort(), ["kalshi", "polymarket"]);
  assert.deepEqual(by.get("kalshi")!.map((b) => b.reason), ["not stored: id missing", "kept, field emptied: bid above ask"]);
  assert.deepEqual(by.get("polymarket")!.map((b) => b.reason), ["kept, field emptied: price above 1 as a chance"]);
  assert.equal(betDoor([ok] as never, NOW).size, 0);
});

test("the quarantine view groups by source, most first", async () => {
  const { bySource } = await import("./door.server.ts");
  const g = bySource([
    { dataset: "price_points", source: "yahoo", n: 3, calls: 1, newest: "2026-12-19 10:00", reasons: ["a"] },
    { dataset: "marketstack_eod", source: "marketstack", n: 9, calls: 2, newest: "2026-12-19 09:00", reasons: ["b"] },
    { dataset: "universe_names", source: "yahoo", n: 2, calls: 1, newest: "2026-12-19 11:00", reasons: ["c"] },
  ]);
  assert.deepEqual(g.map((x) => [x.source, x.n, x.newest, x.stores.map((s) => s.dataset)]), [["marketstack", 9, "2026-12-19 09:00", ["marketstack_eod"]], ["yahoo", 5, "2026-12-19 11:00", ["price_points", "universe_names"]]]);
});

test("a reader whose rows fail a reject check is quarantined by the reader (and its last good copy kept)", async () => {
  const { runReader, checks } = await import("./reader.ts");
  const sql = await memoryDb();
  const kept: Array<{ dataset: string; source: string; n: number; reason: string }> = [];
  await runReader(
    { id: "test:empty", key: "test-empty", host: "example.org", source: "Example", lane: "feeds", cadenceMs: 60_000, read: async () => "{}", parse: () => [] as Array<{ x: number }>, checks: [checks.nonEmpty()] } as never,
    { sql, now: Date.now(), fetch: (async () => new Response("{}")) as typeof fetch, quarantine: async (dataset, source, bad) => void kept.push({ dataset, source, n: bad.length, reason: bad[0].reason }) },
  );
  assert.deepEqual(kept, [{ dataset: "feed:test-empty", source: "test:empty", n: 1, reason: "rows: the answer held no rows" }]);
});
