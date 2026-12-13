// Potential shortages: the collector step, its stores and the page view against an in-memory Postgres with every
// migration applied and a fake EIA. No network.
//   node --experimental-strip-types --test src/lib/shortages.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migratedDb } from "./test-pglite.ts";
import { CURVE_LOG_KEY, DAYS_KEY, EIA_DAYS, FORWARD_KEY, LEVELS_KEY, buildShortages, collectShortages, loadShortagesView, type ForwardStore, type LevelStore } from "./shortages.server.ts";
import { parseWasde } from "./outside/commodity-supply.ts";
import { refusedHost } from "./ingest/refused-hosts.ts";
import type { Sql } from "./db.ts";

const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
};
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

const leaf = readFileSync(new URL("./__fixtures__/commodities/eia-leaf-crude.html", import.meta.url), "utf8");
const wasde = parseWasde(readFileSync(new URL("./__fixtures__/commodities/wasde-us.txt", import.meta.url), "utf8"));

async function seed(sql: Sql, now: number) {
  const lastAt = now - 20 * 3600_000;
  const day = new Date(lastAt).toISOString().slice(0, 10);
  const ch = (place52: number, m1: number) => ({ price: 70, lastAt, d1: 0, w1: 0, m1, y1: 0, lo52: 50, hi52: 80, place52, closes: 500 });
  await put(sql, "feed:commod-prices", { at: now, data: { rows: [{ id: "CL", changes: ch(0.9, 0.08) }, { id: "ZC", changes: ch(0.3, -0.02) }, { id: "GC", changes: ch(0.95, 0.05) }], spreads: [] } });
  const curve = (roll12: number) => ({ points: [{ symbol: "a", label: "Jan 2027", price: 70, date: day, month: "2027-01" }, { symbol: "b", label: "Feb 2027", price: 69.5, date: day, month: "2027-02" }], frontToNext: -0.007, frontToFar: -0.02, shape: "backwardation", far12: { symbol: "c", label: "Jan 2028", price: 64, date: day, month: "2028-01" }, roll12 });
  await put(sql, "feed:commod-curve", { at: now, data: { CL: curve(0.09), ZC: curve(-0.04), GC: curve(-0.045) } });
  await put(sql, "feed:commod-cftc", { at: now, data: [{ code: "067651", date: new Date(now - 4 * 86_400_000).toISOString().slice(0, 10), openInterest: 2e6, mmNet: 250000, mmNetShare: 0.12, mmChange: 1000, mmPercentile: 0.9, prodNet: null, prodChange: null, swapNet: null, weeks: 157, firstDate: "2023-12-05" }] });
  const week = new Date(now - 8 * 86_400_000).toISOString().slice(0, 10);
  await put(sql, "feed:commod-eia-petroleum", { at: now, data: { crude: { date: week, value: 420000, weekChange: -1200, yearAgo: 440000, avg5: 447000, min5: 425000, max5: 470000, years5: "2021–2025", vsAvg5: -0.06, vsYear: -0.04, fourWeekChange: -3000, recent: [] } } });
  await put(sql, "feed:commod-wasde", { at: now, data: { ...wasde, month: new Date(now - 30 * 86_400_000).toISOString().slice(0, 7), url: "u" } });
  await put(sql, "feed:sweep-usdm", { at: now, data: { latest: { date: `${week}T00:00:00`, none: 40, d0: 60, d1: 41.2, d2: 20, d3: 8, d4: 1 }, weekAgo: null, monthAgo: { date: "x", none: 0, d0: 0, d1: 38, d2: 0, d3: 0, d4: 0 }, weeks: [] } });
  const pts = (to: number) => Array.from({ length: 13 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, "0")}`.replace("2025-13", "2026-01"), value: 300 + (to - 300) * (i / 12) }));
  const month = new Date(now - 40 * 86_400_000).toISOString().slice(0, 7);
  const series = (id: string, name: string, to: number) => ({ id, name, group: "x", unit: "$/mt", points: [...pts(to).slice(0, 12), { month, value: to }], m1: 0.04, y1: 0.3 });
  await put(sql, "feed:commod-pink", { at: now, data: { updated: null, latest: month, series: [series("urea", "Urea (fertiliser)", 420), series("nickel", "Nickel", 16000)], missing: [], url: null } });
}

const eia = () => {
  const asked: string[] = [];
  const f = (async (url: string | URL) => {
    asked.push(String(url));
    return new Response(leaf, { status: 200, headers: { "content-type": "text/html" } });
  }) as unknown as typeof fetch;
  return { f, asked };
};

test("no host this step reads is on the refused list", () => {
  for (const d of Object.values(EIA_DAYS)) assert.equal(refusedHost(new URL(d.page).host, "any"), null, d.page);
});

test("the step reads three EIA pages once, logs the curve, and the page ranks from kept copies only", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2026-12-15T15:00:00Z");
  await seed(sql, now);
  const { f, asked } = eia();
  const note = await collectShortages(sql, { now, fetch: f, budgetMs: 30_000 });
  assert.match(note, /^shortages: \d+ of 30 markets scored, \d+ tight or above; days of supply 3 of 3; curve log 1 sessions; companies: closes kept for 0 of \d+ symbols; 0 producer events; graded: tightness running, 0 market-days with a 20-session return; producers running, 0 events$/);
  assert.deepEqual(asked, Object.values(EIA_DAYS).map((d) => d.page), "one request a page, one at a time");
  assert.ok((await kv<{ data: Record<string, unknown> }>(sql, DAYS_KEY))?.data.crude);
  assert.deepEqual(Object.keys((await kv<Record<string, Record<string, number>>>(sql, CURVE_LOG_KEY)) ?? {}), ["2026-12-14"]);
  assert.equal(await kv(sql, FORWARD_KEY), null, "15:00 UTC is before the record hour");

  const again = await collectShortages(sql, { now: now + 3600_000, fetch: f });
  assert.equal(asked.length, 3, "a fresh kept copy is not asked for again");
  assert.match(again, /curve log 1 sessions/);

  const v = await loadShortagesView(sql, now);
  assert.equal(v.rows.length, 30);
  assert.equal(v.rows[0].id, "CL");
  assert.ok((v.rows[0].score as number) > 70);
  assert.equal(v.rows[0].level, "Shortage signals");
  assert.match(v.rows[0].reason, /^US crude stocks are 6\.0% below the five-year average for this week and /);
  const corn = v.rows.find((r) => r.id === "ZC");
  assert.ok(corn?.level, "stocks-to-use, curve, price and weather: enough to say");
  assert.deepEqual(corn?.parts.map((p) => p.id), ["stocksToUse", "curve", "price", "positioning", "shocks", "weather"]);
  const gold = v.rows.find((r) => r.id === "GC");
  assert.equal(gold?.level, null, "price and curve only, no physical figure: too little to say");
  const cocoa = v.rows.find((r) => r.id === "CC");
  assert.equal(cocoa?.score, null);
  assert.equal(v.limited.length, 11, "ten critical minerals and fertiliser");
  const rare = v.limited.find((r) => r.id === "mineral:rare-earths");
  assert.equal(rare?.level, null, "one annual figure is not a level");
  assert.match(rare?.parts.find((p) => p.id === "price")?.missing ?? "", /paid/);
  const fert = v.limited.find((r) => r.id === "FERT");
  assert.ok(fert?.parts.find((p) => p.id === "price")?.score != null);
  assert.equal(v.record.days, 0);
  assert.equal(v.feeds.find((x) => x.label === "Days of supply")?.asOf, v.rows[0].parts[0].asOf && (await kv<{ data: { crude: { date: string } } }>(sql, DAYS_KEY))?.data.crude.date);
});

test("the forward record is written once a weekday after 22:00 UTC, and level changes are kept", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2026-12-15T22:30:00Z");
  await seed(sql, now);
  const { f } = eia();
  const note = await collectShortages(sql, { now, fetch: f });
  assert.match(note, /forward record written for 2026-12-15 \(30 markets\)/);
  const fwd = await kv<ForwardStore>(sql, FORWARD_KEY);
  assert.deepEqual(fwd?.days, ["2026-12-15"]);
  assert.equal(fwd?.rows.length, 30);
  const cl = fwd?.rows.find((r) => r.id === "CL");
  assert.equal(cl?.level, "Shortage signals");
  assert.ok(cl?.parts.inventories != null && cl?.parts.curve != null);
  await collectShortages(sql, { now: now + 1800_000, fetch: f });
  assert.equal((await kv<ForwardStore>(sql, FORWARD_KEY))?.rows.length, 30, "once a day");
  // Saturday: no row.
  await collectShortages(sql, { now: Date.parse("2026-12-19T23:00:00Z"), fetch: f });
  assert.deepEqual((await kv<ForwardStore>(sql, FORWARD_KEY))?.days, ["2026-12-15"]);
  // Crude stocks rebuild: the level drops and the change is kept.
  const pet = await kv<{ at: number; data: { crude: Record<string, unknown> } }>(sql, "feed:commod-eia-petroleum");
  await put(sql, "feed:commod-eia-petroleum", { at: now, data: { crude: { ...pet!.data.crude, value: 480000 } } });
  const later = await collectShortages(sql, { now: now + 2 * 3600_000, fetch: f });
  assert.match(later, /1 level change/);
  const lv = await kv<LevelStore>(sql, LEVELS_KEY);
  assert.equal(lv?.changes.length, 1);
  assert.equal(lv?.changes[0].id, "CL");
  assert.equal(lv?.changes[0].from, "Shortage signals");
  assert.notEqual(lv?.changes[0].to, "Shortage signals");
  const v = await loadShortagesView(sql, now + 2 * 3600_000);
  assert.equal(v.changes[0].id, "CL");
  assert.equal(v.record.lastDay, "2026-12-15");
});

test("nothing kept: every row says so and nothing throws", async () => {
  const sql = await migratedDb();
  const v = await loadShortagesView(sql, Date.parse("2026-12-15T15:00:00Z"));
  assert.equal(v.rows.length, 30);
  assert.ok(v.rows.every((r) => r.level == null && r.score == null));
  const b = buildShortages({ prices: null, curves: null, cot: null, petroleum: null, days: null, gas: null, wasde: null, drought: null, pink: null, shockRows: null, shockLastRun: null, curveLog: {} }, 0);
  assert.equal(b.limited.length, 11);
});
