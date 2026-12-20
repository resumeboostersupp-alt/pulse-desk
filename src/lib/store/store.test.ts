// The point-in-time store (models4, migration 0068): vintage rules, as-of replay, ALFRED periods, the feature maths and
// the collector step against an in-memory Postgres (PGlite) built from the real migrations 0003 and 0068. No network.
//
//   node --experimental-strip-types --test src/lib/store/store.test.ts
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { alfredToObservations, asOf, knownAtOf, lagRuleKnownAt, monthEnds, plan } from "./pit.ts";
import { coinMomentum, countryValueMomentum, dailyFunding, fxCarry, hedgingPressure, mom12_1, monthlyRetRv, ranks01, topByMomentum, trailingPercentile, trailingZ, volManagedWeight } from "./features.ts";
import { lookAheadRows, readSeries, recordReadings, storeCoverage } from "./pit.server.ts";
import { cftcReleasedAt, collectFeatureStore, computeFeatures, parseSparkDaily } from "./collect.server.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  for (const f of ["0003_kv.sql", "0068_pit_store.sql"]) await pg.exec(readFileSync(new URL(`../../../migrations/${f}`, import.meta.url), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("known_at: a release time is used only when it is not after the read; else the read time", () => {
  assert.deepEqual(knownAtOf({ releasedAt: "2026-12-05T20:30:00Z" }, "2026-12-08T10:00:00Z"), { knownAt: "2026-12-05T20:30:00.000Z", basis: "release" });
  assert.deepEqual(knownAtOf({ releasedAt: "2026-12-09T00:00:00Z" }, "2026-12-08T10:00:00Z"), { knownAt: "2026-12-08T10:00:00.000Z", basis: "fetched" });
  assert.equal(lagRuleKnownAt("2026-11-30", 7), "2026-12-07T23:59:59.000Z");
});

test("plan: new periods are revision 0, repeats write nothing, a changed value is the next revision with the old value", () => {
  const spec = { seriesId: "s", readerId: "r" };
  const first = plan(spec, [], [{ periodStart: "2026-01-01", value: 1 }, { periodStart: "2026-01-02", value: 2 }], "2026-01-03T00:00:00Z");
  assert.equal(first.length, 2);
  assert.equal(first[0].revision, 0);
  assert.equal(first[0].prevValue, null);
  const again = plan(spec, first, [{ periodStart: "2026-01-01", value: 1 }, { periodStart: "2026-01-02", value: 2.5 }], "2026-01-04T00:00:00Z");
  assert.equal(again.length, 1);
  assert.deepEqual([again[0].revision, again[0].prevValue, again[0].value, again[0].knownAt], [1, 2, 2.5, "2026-01-04T00:00:00.000Z"]);
});

test("graderfix 2026-12-09: a revision is known when it is read, never at the period's first release time", () => {
  const spec = { seriesId: "s", readerId: "r" };
  const first = plan(spec, [], [{ periodStart: "2026-11-01", value: 1, releasedAt: "2026-12-04T13:30:00Z" }], "2026-12-04T14:00:00Z");
  assert.deepEqual([first[0].knownAt, first[0].knownBasis], ["2026-12-04T13:30:00.000Z", "release"]);
  // A month later the source shows a changed figure for the same period, still with the first release time on it.
  const rev = plan(spec, first, [{ periodStart: "2026-11-01", value: 1.2, releasedAt: "2026-12-04T13:30:00Z" }], "2027-01-08T14:00:00Z");
  assert.deepEqual([rev[0].revision, rev[0].knownAt, rev[0].knownBasis], [1, "2027-01-08T14:00:00.000Z", "fetched"], "before the fix: known 2026-12-04, a month before it existed");
  // A backfill that carries each vintage's own time keeps it.
  const vint = plan(spec, first, [{ periodStart: "2026-11-01", value: 1.2 }], "2027-01-08T14:00:00Z", { knownAt: () => "2026-12-20T00:00:00.000Z", basis: "lag-rule" });
  assert.equal(vint[0].knownAt, "2026-12-20T00:00:00.000Z");
});

test("asOf: a replay sees only what was known; a later revision replaces the earlier only after it was known", () => {
  const rows = [
    { periodStart: "2026-01-01", revision: 0, knownAt: "2026-01-02T00:00:00Z", value: 1 },
    { periodStart: "2026-01-01", revision: 1, knownAt: "2026-02-01T00:00:00Z", value: 1.5 },
    { periodStart: "2026-01-02", revision: 0, knownAt: "2026-01-03T00:00:00Z", value: 2 },
  ];
  assert.deepEqual(asOf(rows, "2026-01-02T12:00:00Z").map((r) => r.value), [1]);
  assert.deepEqual(asOf(rows, "2026-01-10T00:00:00Z").map((r) => r.value), [1, 2]);
  assert.deepEqual(asOf(rows, "2026-03-01T00:00:00Z").map((r) => r.value), [1.5, 2]);
});

test("ALFRED real-time periods become revisions with the value they replaced", () => {
  const obs = alfredToObservations("fred:PAYEMS", [
    { date: "2026-09-01", realtime_start: "2026-10-03", realtime_end: "2026-11-06", value: "100" },
    { date: "2026-09-01", realtime_start: "2026-11-07", realtime_end: "2026-12-05", value: "103" },
    { date: "2026-09-01", realtime_start: "2026-12-06", realtime_end: "9999-12-31", value: "103" },
    { date: "2026-10-01", realtime_start: "2026-11-07", realtime_end: "9999-12-31", value: "." },
  ], "2026-12-08T00:00:00Z");
  assert.equal(obs.length, 2, "a repeat and a missing value write nothing");
  assert.deepEqual(obs.map((o) => [o.revision, o.value, o.prevValue, o.knownBasis]), [[0, 100, null, "alfred"], [1, 103, 100, "alfred"]]);
  assert.equal(obs[0].knownAt, "2026-10-04T00:00:00.000Z");
});

test("feature maths: ranks, 12-1 momentum, country blend, coins, funding, carry, hedging, stress, vol weight", () => {
  assert.deepEqual(ranks01([3, 1, 2, 2]), [1, 0, 0.5, 0.5]);
  const c = Array.from({ length: 14 }, (_, i) => 100 + i);
  assert.ok(Math.abs((mom12_1(c, 13) as number) - (112 / 101 - 1)) < 1e-12);
  assert.equal(mom12_1(c, 11), null);
  const funds = { A: c, B: c.map((x) => x * (1 + 0.01 * 0)), C: c.map((_, i) => 100 - i) };
  const top = topByMomentum(funds, 13, 1);
  assert.equal(top.C.top, false);
  assert.equal(Object.values(top).filter((x) => x.top).length, 1);
  const long = Array.from({ length: 61 }, (_, i) => 100 * (1 + 0.01 * i));
  const fell = Array.from({ length: 61 }, (_, i) => 200 * (1 - 0.005 * i));
  const cvm = countryValueMomentum({ UP: long, DOWN: fell, SHORT: long.slice(0, 30) }, 60, 1);
  assert.deepEqual(Object.keys(cvm).sort(), ["DOWN", "UP"], "a fund without 61 month-ends is out");
  const coins: Record<string, { closes: number[]; dvol30: number }> = {};
  for (let k = 0; k < 25; k++) coins[`c${k}`] = { closes: Array.from({ length: 70 }, (_, i) => 10 * (1 + 0.001 * k * i)), dvol30: 1000 - k };
  coins.usdt = { closes: Array.from({ length: 70 }, () => 1), dvol30: 1e9 };
  const cm = coinMomentum(coins, 69);
  assert.equal(Object.keys(cm).length, 20);
  assert.ok(!("usdt" in cm), "stablecoins are never ranked");
  assert.deepEqual(Object.entries(cm).filter(([, v]) => v.top).map(([s]) => s).sort(), ["c15", "c16", "c17", "c18", "c19"]);
  assert.deepEqual(dailyFunding([[Date.parse("2026-01-01T01:00:00Z"), 0.001], [Date.parse("2026-01-01T02:00:00Z"), 0.003], [Date.parse("2026-01-02T01:00:00Z"), 0.002]]), [["2026-01-01", 0.002], ["2026-01-02", 0.002]]);
  assert.equal(trailingPercentile([1, 2, 3], 365, 3), 1);
  assert.equal(trailingPercentile([1, 2], 365, 3), null);
  assert.ok(Math.abs((trailingZ([1, 2, 3, 4], 4) as number) - (4 - 2.5) / Math.sqrt(5 / 3)) < 1e-12);
  const carry = fxCarry({ A: 5, B: 4, C: 3, D: 2, E: 1, F: 0, G: -1 }, 2);
  assert.deepEqual(["A", "B", "C", "D", "E", "F", "G"].map((k) => carry[k].side), [1, 1, 1, 0, -1, -1, -1]);
  assert.equal(carry.A.gap, 3);
  const weeks = Array.from({ length: 60 }, (_, i) => ({ prodNet: -i, oi: 100 }));
  assert.equal(hedgingPressure(weeks)?.pct, 1, "most net short in its window = top");
  assert.equal(hedgingPressure([...weeks, { prodNet: null, oi: 100 }]), null, "no reading for the newest week");
  const daily: Array<[string, number]> = [["2025-12-31", 100], ["2026-01-02", 101], ["2026-01-05", 99.99], ["2026-02-02", 102]];
  const m = monthlyRetRv(daily);
  assert.equal(m[1].month, "2026-01");
  assert.ok(Math.abs(m[1].ret - (99.99 / 100 - 1)) < 1e-12);
  assert.ok(Math.abs(m[1].rv - ((0.01) ** 2 + (99.99 / 101 - 1) ** 2)) < 1e-12);
  const months = Array.from({ length: 30 }, (_, i) => ({ ret: 0.01 * Math.sin(i), rv: 0.001 * (1 + (i % 3)) }));
  const w = volManagedWeight(months);
  assert.ok(w && w.weight > 0 && w.weight <= 1.5);
  assert.deepEqual(monthEnds([["2026-01-02", 1], ["2026-01-30", 2], ["2026-02-03", 3]]), [["2026-01-30", 2], ["2026-02-03", 3]]);
});

test("spark parsing and the CFTC release time", () => {
  const t = Date.parse("2026-12-04T21:00:00Z") / 1000;
  const m = parseSparkDaily({ spark: { result: [{ symbol: "SPY", response: [{ timestamp: [t, t + 86400], indicators: { quote: [{ close: [600, null] }] } }] }] } });
  assert.deepEqual(m.get("SPY"), [["2026-12-04", 600]]);
  assert.equal(cftcReleasedAt("2026-12-02"), "2026-12-05T20:30:00.000Z");
});

test("the database side: revisions kept, replay as of a time, coverage", async () => {
  const sql = await memoryDb();
  const spec = { seriesId: "ofr:fsi:level-1d", readerId: "t" };
  assert.equal(await recordReadings(sql, spec, [{ periodStart: "2026-12-01", value: -1 }, { periodStart: "2026-12-02", value: -0.5 }], "2026-12-03T00:00:00Z"), 2);
  assert.equal(await recordReadings(sql, spec, [{ periodStart: "2026-12-02", value: -0.5 }], "2026-12-04T00:00:00Z"), 0);
  assert.equal(await recordReadings(sql, spec, [{ periodStart: "2026-12-02", value: -0.4 }], "2026-12-05T00:00:00Z"), 1);
  assert.deepEqual(await readSeries(sql, spec.seriesId, { at: "2026-12-04T00:00:00Z" }), [["2026-12-01", -1], ["2026-12-02", -0.5]]);
  assert.deepEqual(await readSeries(sql, spec.seriesId, { at: "2026-12-06T00:00:00Z" }), [["2026-12-01", -1], ["2026-12-02", -0.4]]);
  assert.deepEqual(await readSeries(sql, spec.seriesId, { at: "2026-12-02T00:00:00Z" }), []);
  const cov = await storeCoverage(sql);
  assert.deepEqual(cov.series[0], { seriesId: "ofr:fsi:level-1d", rows: 3, periods: 2, first: "2026-12-01", last: "2026-12-02", revised: 1, lastKnownAt: "2026-12-05T00:00:00.000Z" });
});

test("the collector step: copies kept readings, reads once a day, honours a refusal, writes features without look-ahead", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T15:00:00Z");
  const trail = Array.from({ length: 200 }, (_, i) => ({ date: new Date(Date.parse("2026-05-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10), value: Math.sin(i / 10) }));
  await sql`insert into kv (key, value) values ('market-wide:ofr-fsi', ${JSON.stringify({ v: 1, at: now - 3_600_000, data: { trail } })}::jsonb)`;
  await sql`insert into kv (key, value) values ('market-wide:bis-cbpol', ${JSON.stringify({ v: 1, at: now - 3_600_000, data: [{ area: "US", rate: 3.875, asOf: "2026-11-28" }, { area: "JP", rate: 0.75, asOf: "2026-11-28" }, { area: "CN", rate: 3, asOf: "2026-11-28" }] })}::jsonb)`;
  await sql`insert into kv (key, value) values ('feed:commod-cftc', ${JSON.stringify({ at: now - 3_600_000, data: [{ code: "067651", date: "2026-12-02", openInterest: 1000, prodNet: -300 }] })}::jsonb)`;
  const calls: string[] = [];
  const fetch = (async (url: string) => {
    calls.push(url);
    if (url.includes("deribit")) return new Response(null, { status: 429 });
    const t0 = Date.parse("2026-12-01T21:00:00Z") / 1000;
    const syms = decodeURIComponent(new URL(url).searchParams.get("symbols") ?? "").split(",");
    return new Response(JSON.stringify({ spark: { result: syms.map((s) => ({ symbol: s, response: [{ timestamp: [t0, t0 + 86400, now / 1000], indicators: { quote: [{ close: [10, 11, 12] }] } }] })) } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  // graderfix 2026-12-09: with no time left nothing is asked, the feature pass waits, and the step says so.
  const none = await collectFeatureStore(sql, { now, fetch, budgetMs: 0 });
  assert.match(none, /feature values wait for the next run \(out of time\)/);
  assert.equal(calls.length, 0);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from features_daily`)[0].n, 0);
  const note = await collectFeatureStore(sql, { now, fetch, budgetMs: 60_000 });
  assert.match(note, /kept copies \d+ new rows/);
  assert.match(note, /funding: www\.deribit\.com turned a request down; paused for a day/);
  const fsi = await readSeries(sql, "ofr:fsi:level-1d", { at: new Date(now).toISOString() });
  assert.equal(fsi.length, 200);
  assert.deepEqual(await readSeries(sql, "bis:JP:policy-rate-1d"), [["2026-11-28", 0.75]]);
  assert.deepEqual(await readSeries(sql, "bis:CN:policy-rate-1d"), [], "only the carry currencies and the US are kept");
  const [cot] = await sql<{ known_at: Date; known_basis: string }>`select known_at, known_basis from observations where series_id = 'cftc:067651:prod-net-1w'`;
  assert.equal(cot.known_basis, "release");
  assert.equal(new Date(cot.known_at).toISOString(), "2026-12-05T20:30:00.000Z");
  const spy = await readSeries(sql, "yahoo:SPY:close-1d");
  assert.deepEqual(spy, [["2026-12-01", 10], ["2026-12-02", 11]], "today's unfinished bar is not stored");
  const [z] = await sql<{ value: number }>`select value from features_daily where feature = 'fsi-z-260' and entity = 'market'`;
  assert.ok(Number.isFinite(z.value));
  assert.deepEqual(await lookAheadRows(sql), []);
  const yahooCalls = calls.filter((u) => u.includes("yahoo")).length;
  assert.equal(yahooCalls, 3, "41 fund, FX and SPY symbols in three requests; no coins without volumes");
  // A second run the same day asks nobody again (Yahoo read today; Deribit paused).
  await collectFeatureStore(sql, { now: now + 1_800_000, fetch, budgetMs: 60_000 });
  assert.equal(calls.length, yahooCalls + 1);
});

test("a feature's known_at is when its inputs were known, not when it was computed (datafound stage B, D8)", async () => {
  const sql = await memoryDb();
  const spec = { seriesId: "ofr:fsi:level-1d", readerId: "test" };
  const start = Date.parse("2026-06-01T00:00:00Z");
  const readings = Array.from({ length: 150 }, (_, k) => ({ periodStart: new Date(start + k * 86400_000).toISOString().slice(0, 10), value: Math.sin(k) }));
  // Each day's value known the next morning; the newest is known 2026-10-29 06:00 UTC.
  await recordReadings(sql, spec, readings, "2026-11-01T00:00:00Z", { basis: "lag-rule", knownAt: (r) => new Date(Date.parse(`${r.periodStart}T06:00:00Z`) + 86400_000).toISOString() });
  const now = Date.parse("2026-12-10T22:00:00Z");
  const rows = await computeFeatures(sql, now);
  const fsi = rows.find((r) => r.feature === "fsi-z-260");
  assert.ok(fsi, "the stress z is computed from 150 points");
  assert.equal(fsi.knownAt, "2026-10-29T06:00:00.000Z", "before the fix this was the compute time, 2026-12-10T22:00");
});
