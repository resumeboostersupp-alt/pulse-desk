// Speed round 2026-12-07: the Explosive, Today and Under $10 loaders read the store in a few round trips. These tests
// count the database reads each loader makes (an in-memory PGLite with every migration) and check the stored page
// copies are written and read back as the page expects. No network: every outside request is answered 503 at once.
//
//   node --experimental-strip-types --test src/lib/loader-speed.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";

aliasImports({ "@/lib/db": DB_STUB });
globalThis.fetch = (async () => new Response("no", { status: 503 })) as typeof fetch;

const base = await migratedDb();
let reads = 0;
const sql = (async (s: TemplateStringsArray, ...v: unknown[]) => {
  reads++;
  return base(s, ...v);
}) as Sql;
sql.query = (async (t: string, p?: unknown[]) => {
  reads++;
  return base.query(t, p);
}) as Sql["query"];
(globalThis as Record<string, unknown>).__testSql__ = sql;

const put = (k: string, v: unknown) => base`insert into kv (key, value, at) values (${k}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const counted = async <T,>(f: () => Promise<T>): Promise<{ v: T; n: number }> => {
  reads = 0;
  const v = await f();
  return { v, n: reads };
};

const DR = await import("./drivers.server.ts");
const { unpackDriversView } = await import("./drivers-pack.ts");
const EF = await import("./explosive-forward.server.ts");
const BF = await import("./breakout-forward.server.ts");
const M = await import("./macro.server.ts");

const NOW = Date.parse("2026-12-07T15:00:00Z");
const row = (s: string) => ({ s, n: `${s} Inc`, sec: "Technology", ind: "Software", cap: 1e9, band: "10-50", price: 20, chg: 0.03, gap: 0.01, rvol: 2.1, rvolBasis: "50d", dollarVol: 5e7, fromHigh: 0.9, ret20: 0.12, ex1d: false, dtc: 3.2, siDate: "2026-11-28", siChange: 0.1, regSho: false, earnings: null, options: null, media: null, health: null, ingredients: [], parts: 2, tested: [], lined: false, charted: true });

test("drivers: the collector stores both lists packed, and a page reads the stored copy in one read", async () => {
  await put("explosive-board", { day: "2026-12-04", builtAt: "2026-12-04T22:00:00Z", rows: ["AAA", "BBB", "CCC"].map(row), assets: [] });
  const note = await DR.collectDriversViews(sql, { now: NOW });
  assert.match(note, /^drivers views: explosive 3 rows, under10 \d+ rows$/);
  const [stored] = await base<{ value: { packed: number; rows: Array<{ symbol: string; cat: number[] }>; pool: unknown[] } }>`select value from kv where key = ${DR.VIEW_KEY_PREFIX + "explosive"}`;
  assert.equal(stored.value.packed, 1);
  assert.deepEqual(stored.value.rows.map((r) => r.symbol), ["AAA", "BBB", "CCC"]);
  // The market-wide catalysts are the same for every stock: each is sent once, every row names all of them.
  assert.ok(stored.value.pool.length > 0);
  assert.deepEqual(stored.value.rows[1].cat, stored.value.rows[0].cat);

  const page = await counted(() => DR.loadDriversPage(sql, "explosive", NOW + 5 * 60_000));
  assert.equal(page.n, 1, "one kv read when the stored copy is fresh");
  assert.equal(page.v.stored, true);
  const view = unpackDriversView(page.v.view);
  assert.equal(view.rows.length, 3);
  assert.equal(view.rows[0].catalysts.length, stored.value.pool.length);

  // A second pass inside twenty minutes leaves the copies alone.
  assert.equal(await DR.collectDriversViews(sql, { now: NOW + 10 * 60_000 }), "drivers views: explosive up to date, under10 up to date");
});

test("drivers: a stored copy over an hour old, or from an earlier New York day, is assembled again and stored", async () => {
  const later = NOW + 2 * 3600_000;
  const page = await DR.loadDriversPage(sql, "explosive", later);
  assert.equal(page.stored, false);
  assert.equal(page.view.builtAt, new Date(later).toISOString());
  const [stored] = await base<{ b: string }>`select value->>'builtAt' as b from kv where key = ${DR.VIEW_KEY_PREFIX + "explosive"}`;
  assert.equal(stored.b, new Date(later).toISOString(), "the page stores what it assembled for the next page");
  const nextDay = Date.parse("2026-12-08T14:40:00Z");
  assert.equal((await DR.loadDriversPage(sql, "explosive", nextDay)).stored, false);
});

test("explosive forward: two reads however many sessions are stored, and the pause note still shows", async () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  for (const d of days) await put(EF.DAY_PREFIX + d, { day: d, writtenAt: `${d}T20:00:00Z`, siDate: null, catalystNote: null, rows: [{ s: "AAA", dtc: 3, catalyst: false, rvol5: 1.2, gap: 0.01, ex: false, ret935: 0.002, tier: null, cost: null }], chains: [], failed: [], skipped: null });
  await put(EF.DAYS_KEY, days);
  await put(EF.REFUSAL_KEY, { status: 429, at: new Date(NOW - 3600_000).toISOString(), host: "query1.finance.yahoo.com" });
  await put(EF.NASDAQ_REFUSAL_KEY, { status: 403, at: new Date(NOW - 3 * 86400_000).toISOString(), host: "api.nasdaq.com" });
  const r = await counted(() => EF.loadExplosiveForward(sql, new Date(NOW)));
  assert.equal(r.n, 2);
  assert.equal(r.v.sessions, 4);
  assert.equal(r.v.latest, "2026-12-04");
  assert.equal(r.v.watchSize, 1);
  assert.deepEqual(r.v.notes, ["Yahoo reads paused after a 429 at " + new Date(NOW - 3600_000).toISOString().slice(0, 16) + "Z."], "an old pause is not shown");
});

test("breakout radar: one round of two reads side by side", async () => {
  await put(BF.RADAR_KEY, { day: "2026-12-04", at: "2026-12-04T21:00:00Z", listed: 1, failed: [], rows: [] });
  await put(BF.REFUSAL_KEY, { status: 429, at: new Date(NOW - 60_000).toISOString(), host: "x" });
  const r = await counted(() => BF.loadBreakoutRadar(sql, NOW));
  assert.equal(r.n, 2);
  assert.equal(r.v.radar?.day, "2026-12-04");
  assert.equal(r.v.refusal?.status, 429);
  assert.equal(r.v.tally, null);
  assert.equal(r.v.daysWritten, 0);
});

test("macro: a kept copy under half an hour old is one read on a new instance; an older one is read again and stored", async () => {
  const reading = { id: "DGS10", name: "10-year", unit: "%", note: "", value: 4.1, date: "2026-12-04", snapshotAt: null, states: [] };
  let computed = 0;
  const compute = async () => {
    computed++;
    return [reading];
  };
  M.forgetMacroMemo();
  const first = await M.readMacro({ sql, now: NOW, compute });
  assert.equal(computed, 1);
  assert.deepEqual(first, [reading]);
  M.forgetMacroMemo(); // a new server instance
  const r = await counted(() => M.readMacro({ sql, now: NOW + 20 * 60_000, compute }));
  assert.equal(r.n, 1);
  assert.equal(computed, 1);
  assert.deepEqual(r.v, [reading]);
  M.forgetMacroMemo();
  await M.readMacro({ sql, now: NOW + 31 * 60_000, compute });
  assert.equal(computed, 2);
  // Nothing read is not stored: the next page tries again.
  M.forgetMacroMemo();
  await base`delete from kv where key = ${M.MACRO_KEY}`;
  assert.deepEqual(await M.readMacro({ sql, now: NOW, compute: async () => [] }), []);
  assert.equal((await base`select 1 from kv where key = ${M.MACRO_KEY}`).length, 0);
});

test("drivers views: rebuilt every 20 minutes in trading hours, every 55 outside them", () => {
  assert.equal(DR.viewRebuildMs(Date.parse("2026-12-07T15:00:00Z")), 20 * 60_000); // Monday 10:00 New York
  assert.equal(DR.viewRebuildMs(Date.parse("2026-12-07T10:00:00Z")), 20 * 60_000); // Monday 5:00, pre-market
  assert.equal(DR.viewRebuildMs(Date.parse("2026-12-08T03:00:00Z")), 55 * 60_000); // Monday 22:00
  assert.equal(DR.viewRebuildMs(Date.parse("2026-12-06T15:00:00Z")), 55 * 60_000); // Sunday
  assert.equal(DR.viewRebuildMs(Date.parse("2026-12-25T15:00:00Z")), 55 * 60_000); // Christmas, no session
  assert.ok(DR.VIEW_REBUILD_QUIET_MS < DR.VIEW_FRESH_MS);
});
