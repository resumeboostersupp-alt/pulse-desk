// Datafound stage B end to end against an in-memory Postgres (PGlite) with every migration: the security master's
// step, snapshots, the close reader, and the feature writer and reader.
import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const { runSecurityMaster, securityOf, identifiersOf, universeCount } = await import("./security-master/master.server.ts");
const { keepSnapshot, snapshotAt, runSnapshots } = await import("./snapshots.server.ts");
const { closeSeries } = await import("./close-series.server.ts");
const { runFeatures, readFeatures } = await import("./features/write.server.ts");

async function memoryDb(): Promise<{ sql: Sql; skipped: string[] }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../migrations/", import.meta.url);
  const skipped: string[] = [];
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      skipped.push(f);
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, skipped };
}

const { sql, skipped } = await memoryDb();
const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const filler = Array.from({ length: 5000 }, (_, i) => [`Z${i}`, `Filler ${i}`, "Q", "s", 0]);
const LATER = Date.now() + 120_000;

test("migration 0088 applies", () => {
  assert.ok(!skipped.includes("0088_foundation.sql"), `skipped: ${skipped.join(", ")}`);
});

test("security master: built from the listing master; a ticker change keeps the id; dated lookups", async () => {
  const dir = (builtAt: string, extra: unknown[][]) => ({ builtAt, source: "daily read", rows: [...filler, ...extra] as never });
  await kv("sec-tickers", { at: 1, map: { "BRK-B": 1067983, FB: 1326801, META: 1326801 } });
  const day1 = dir("2026-12-10T12:00:00Z", [["BRK.B", "Berkshire Hathaway Class B", "N", "s", 0], ["FB", "Meta Platforms", "Q", "s", 0]]);
  assert.match(await runSecurityMaster(sql, { until: LATER, directory: day1 }), /5002 listed \(0 carried, 5002 new/);
  assert.match(await runSecurityMaster(sql, { until: LATER, directory: day1 }), /up to date/);
  assert.equal(await securityOf(sql, "BRK-B", { scheme: "yahoo" }), "US-BRK.B");
  assert.equal((await sql<{ cik: string }>`select cik from securities where security_id = 'US-BRK.B'`)[0].cik, "1067983");
  // Day 2: FB becomes META under a new name, and the master's diff did not pair it: the CIK does.
  const day2 = dir("2026-12-11T12:00:00Z", [["BRK.B", "Berkshire Hathaway Class B", "N", "s", 0], ["META", "Meta Platforms Inc", "Q", "s", 0]]);
  assert.match(await runSecurityMaster(sql, { until: LATER, directory: day2 }), /5001 carried, 0 new, 1 ticker changes of which 1 paired by CIK, 0 left/);
  assert.equal(await securityOf(sql, "META"), "US-FB");
  assert.equal(await securityOf(sql, "FB", { day: "2026-12-10" }), "US-FB");
  assert.equal(await securityOf(sql, "FB"), null);
  const hist = await identifiersOf(sql, "US-FB");
  assert.ok(hist.some((h) => h.scheme === "ticker" && h.value === "FB" && h.validTo === "2026-12-11"));
  assert.ok(hist.some((h) => h.scheme === "yahoo" && h.value === "META" && h.validTo === null));
  assert.equal((await universeCount(sql)).n, 5002);
});

test("snapshots: a row only when the content changes; read back as known at a time", async () => {
  assert.equal(await keepSnapshot(sql, "t", "k", { a: 1 }, "2026-12-01T00:00:00Z"), "kept");
  assert.equal(await keepSnapshot(sql, "t", "k", { a: 1 }, "2026-12-02T00:00:00Z"), "unchanged");
  assert.equal(await keepSnapshot(sql, "t", "k", { a: 2 }, "2026-12-03T00:00:00Z"), "kept");
  assert.deepEqual((await snapshotAt(sql, "t", "k", "2026-12-02T12:00:00Z"))?.body, { a: 1 });
  assert.deepEqual((await snapshotAt(sql, "t", "k", "2026-12-04T00:00:00Z"))?.body, { a: 2 });
  assert.equal(await snapshotAt(sql, "t", "k", "2026-11-30T00:00:00Z"), null);
  await kv("catalysts-calendar", { ABC: "2026-12-20" });
  assert.match(await runSnapshots(sql, LATER), /1 kept \(earnings-calendar\)|kept \(earnings-calendar/);
  assert.match(await runSnapshots(sql, LATER), /0 kept/);
});

test("close reader: closes_daily on the split basis, screen_days filling a gap, each point names its store", async () => {
  await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values ('XYZ', '2026-12-01', 100, 0.5, 't'), ('XYZ', '2026-12-03', 52, 1, 't')`;
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('XYZ', '2026-12-02', 51, 0, 0, 0, false, false, false, false), ('XYZ', '2026-12-03', 999, 0, 0, 0, false, false, false, false)`;
  const split = await closeSeries(sql, "XYZ", "2026-12-01", "2026-12-03");
  assert.deepEqual(split.map((p) => [p.day, p.close, p.store]), [["2026-12-01", 50, "closes_daily"], ["2026-12-02", 51, "screen_days"], ["2026-12-03", 52, "closes_daily"]]);
  const raw = await closeSeries(sql, "XYZ", "2026-12-01", "2026-12-03", "raw");
  assert.equal(raw[0].close, 100);
  await assert.rejects(closeSeries(sql, "XYZ", "2026-12-01", "2026-12-03", "total"), /not offered yet/);
});

test("features: off until switched on; written for the newest session; read back point in time", async () => {
  assert.match(await runFeatures(sql, { until: LATER }), /features off/);
  await sql`delete from closes_daily where symbol = 'XYZ'`;
  const days: string[] = [];
  for (let d = Date.parse("2025-06-02T00:00:00Z"); days.length < 300; d += 86_400_000) {
    const w = new Date(d).getUTCDay();
    if (w !== 0 && w !== 6) days.push(new Date(d).toISOString().slice(0, 10));
  }
  const closes = days.map((_, i) => 100 + 10 * Math.sin(i / 7) + i * 0.1);
  await sql.query(`insert into closes_daily (symbol, day, close, source) select 'BRK-B', d::date, c, 't' from unnest($1::text[], $2::float8[]) as x(d, c) on conflict do nothing`, [days, closes]);
  const note = await runFeatures(sql, { until: LATER, force: true });
  const day = days[days.length - 1];
  assert.match(note, new RegExp(`for ${day}: \\d+ values for 1 symbols`));
  const got = await readFeatures(sql, { symbols: ["BRK-B"], features: ["rsi_14_wilder", "ret_20", "atr_14_wilder"], from: day });
  assert.deepEqual(got.map((g) => g.feature).sort(), ["ret_20", "rsi_14_wilder"], "no OHLC without Marketstack bars");
  assert.equal(got.find((g) => g.feature === "ret_20")?.securityId, "US-BRK.B");
  assert.ok(Math.abs((got.find((g) => g.feature === "ret_20")?.value as number) - (closes[299] / closes[279] - 1)) < 1e-12);
  assert.equal((await readFeatures(sql, { symbols: ["BRK-B"], features: ["ret_20"], from: day, knownBy: "2020-01-01T00:00:00Z" })).length, 0);
});
