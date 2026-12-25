// models4 (prediction models audit, round 4 of 40, 2026-12-25): each Weather row's stored observation trail
// (register 2026-12-25-models4-weather-obs-trail-read; models3 W11). Pure and source checks; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as metar from "../outside/metar.ts";
import { OBS_TRAIL_V, obsTrailOf, trailTemps } from "./obs-trail.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const at = (iso: string) => Date.parse(iso) / 1000;

const { cToF, metarDay } = metar;
// Read through the namespace so this file loads on a tree without the list (the failing-first run).
const TEMPS_MAX = (metar as { TEMPS_MAX?: number }).TEMPS_MAX ?? 36;

test("the METAR read keeps today's temperatures, oldest first, in minutes after the climate day's start", () => {
  const now = Date.parse("2026-12-05T18:30:00Z");
  const json = [
    { icaoId: "KAAA", obsTime: at("2026-12-05T04:51:00Z"), temp: 9 }, // the day before (the day starts 05:00Z)
    { icaoId: "KAAA", obsTime: at("2026-12-05T17:51:00Z"), temp: 6 },
    { icaoId: "KAAA", obsTime: at("2026-12-05T05:51:00Z"), temp: 1 },
    { icaoId: "KAAA", obsTime: at("2026-12-05T06:51:00Z"), temp: null },
    { icaoId: "KAAA", obsTime: at("2026-12-05T11:51:00Z"), temp: 3.3 },
    { icaoId: "KBBB", obsTime: at("2026-12-05T11:51:00Z"), temp: 20 },
  ];
  const [r, none] = metarDay(json, [{ station: "KAAA", stdOffset: 5 }, { station: "KZZZ", stdOffset: 5 }], now);
  assert.deepEqual(r.temps, [[51, cToF(1)], [411, cToF(3.3)], [771, cToF(6)]]);
  assert.equal(r.reports, 4, "the count is unchanged: a report without a temperature still counts");
  assert.deepEqual(none.temps, []);
  // An hourly station with specials: only the newest TEMPS_MAX are kept.
  const many = Array.from({ length: TEMPS_MAX + 6 }, (_, k) => ({ icaoId: "KAAA", obsTime: at("2026-12-05T05:10:00Z") + k * 1200, temp: k / 10 }));
  const kept = metarDay(many, [{ station: "KAAA", stdOffset: 5 }], now)[0].temps!;
  assert.equal(kept.length, TEMPS_MAX);
  assert.equal(kept[kept.length - 1][1], cToF((TEMPS_MAX + 5) / 10));
  assert.ok(kept.every((p, i) => i === 0 || p[0] > kept[i - 1][0]), "oldest first");
});

test("the Weather tab's live view leaves the stored temps out; the rest is unchanged", async () => {
  const { viewMetar } = await import("../weather-live.server.ts");
  const read = { station: "KAAA", name: null, dayStart: "2026-12-05T05:00:00.000Z", latestAt: null, latestF: null, highF: 50, highAt: null, lowF: 40, lowAt: null, reports: 3, raw: null, temps: [[60, 41]] as Array<[number, number]> };
  const v = viewMetar(read)!;
  assert.equal("temps" in v, false);
  assert.equal(v.highF, 50);
  assert.equal("temps" in read, true, "the stored read is not changed");
  assert.equal(viewMetar(null), null);
  const old = { ...read };
  delete (old as { temps?: unknown }).temps;
  assert.equal(viewMetar(old), old, "a read stored before the list passes as it is");
});

test("a Weather row's trail: the station's stored read, never one made after the write", () => {
  const writeAt = Date.parse("2026-12-26T00:08:00Z");
  const metarAt = Date.parse("2026-12-26T00:01:00Z");
  const row = { station: "KAAA", dayStart: "2026-12-25T05:00:00.000Z", highF: 51.1, highAt: "2026-12-25T20:51:00.000Z", latestF: 44.6, latestAt: "2026-12-25T23:51:00.000Z", reports: 19, temps: [[1131, 44.6], [51, 30.2], [951, 51.1], [9999, 1], ["x", 2]] };
  const f = obsTrailOf(row, metarAt, writeAt);
  assert.ok(f.obsTrail);
  assert.deepEqual(f.obsTrail, {
    v: OBS_TRAIL_V,
    at: "2026-12-26T00:01:00.000Z",
    ageMin: 7,
    dayStart: "2026-12-25T05:00:00.000Z",
    highF: 51.1,
    highAt: "2026-12-25T20:51:00.000Z",
    latestF: 44.6,
    latestAt: "2026-12-25T23:51:00.000Z",
    reports: 19,
    // sorted, and nothing after the read (the read is 1141 minutes after the day's start) or malformed
    temps: [[51, 30.2], [951, 51.1], [1131, 44.6]],
  });
  assert.deepEqual(obsTrailOf(row, writeAt + 1, writeAt), { obsTrail: null, obsTrailWhy: "METAR read after the write" });
  assert.deepEqual(obsTrailOf(row, null, writeAt), { obsTrail: null, obsTrailWhy: "no METAR read stored" });
  assert.deepEqual(obsTrailOf(null, metarAt, writeAt), { obsTrail: null, obsTrailWhy: "no METAR row for the station" });
  assert.deepEqual(obsTrailOf({ ...row, dayStart: null }, metarAt, writeAt), { obsTrail: null, obsTrailWhy: "METAR row without its climate day" });
  assert.deepEqual(obsTrailOf({ ...row, latestAt: "2026-12-26T00:09:00.000Z" }, metarAt, writeAt), { obsTrail: null, obsTrailWhy: "METAR report stamped after the write" });
  // A read stored before the list existed keeps its figures, with temps null (not an empty day).
  const { temps: _drop, ...older } = row;
  void _drop;
  assert.equal(obsTrailOf(older, metarAt, writeAt).obsTrail?.temps, null);
  assert.deepEqual(trailTemps([[5, 1], [3, 2]], 4), [[3, 2]]);
  assert.equal(trailTemps(undefined, 10), null);
});

test("the ledger writes the trail on every Weather row, from the one stored METAR read, and the trail never reads a price", () => {
  const ledger = src("../ledger.server.ts");
  assert.match(ledger, /const trail = obsTrailOf\(metarKv\.rows\.find\(\(m\) => m\.station === city\.station\) \?\? null, metarKv\.at, writeAt\);/);
  assert.match(ledger, /\.\.\.ensFields\(ens, row\.ticker\), \.\.\.trail \}\)\]\);/);
  const code = src("./obs-trail.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /crowd|quoted|price|fetch\(/i);
  assert.match(src("../weather-live.server.ts"), /metar: viewMetar\(metarBy\.get\(st\.station\) \?\? null\)/);
});

// ---------------------------------------------------------------- the round's read-only check

test("the check route counts only: trail rows by day and reason, current-record Props rows, the Explosive chart rule", async () => {
  const { closeAfter } = await import("../test-pglite.ts");
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null,
    made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null,
    graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as import("../db.ts").Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  const ins = (kind: string, subject: string, slot: string, made: string, detail: unknown, graded: string | null = null) =>
    sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, detail, graded_at, hit) values ($1, $2, $3, $4, '2026-12-28T00:00:00Z', $5::jsonb, $6, $7)`, [kind, subject, slot, made, JSON.stringify(detail), graded, graded ? true : null]);
  const trail = obsTrailOf({ dayStart: "2026-12-25T05:00:00.000Z", highF: 50, reports: 3, temps: [[60, 41]] }, Date.parse("2026-12-26T00:01:00Z"), Date.parse("2026-12-26T00:08:00Z"));
  await ins("crowd", "W-1", "2026-12-26", "2026-12-26T00:08:00Z", { group: "Weather", ...trail });
  await ins("crowd", "W-2", "2026-12-26", "2026-12-26T00:08:00Z", { group: "Weather", ...obsTrailOf(null, 1, 2) });
  await ins("crowd", "W-old", "2026-12-24", "2026-12-24T00:08:00Z", { group: "Weather" });
  await ins("crowd", "P-1", "2026-12-26", "2026-12-26T00:08:00Z", { group: "Props", throughWeek: 16, seasonMissing: 0 }, "2026-12-28T05:00:00Z");
  await ins("crowd", "P-2", "2026-12-26", "2026-12-26T00:08:00Z", { group: "Props", throughWeek: 16, seasonMissing: 2 });
  await ins("explosive-board-day", "day", "2026-12-23", "2026-12-24T07:08:00Z", { version: "board-v2", shortlist: 150, charted: 47 });
  await ins("explosive-board-day", "day", "2026-12-24", "2026-12-25T04:08:00Z", { version: "board-v2", shortlist: 150, charted: 142, failed: 8, chartsNote: null });
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const { models4Check } = await import("./check.server.ts");
  const out = await models4Check(sql, Date.parse("2026-12-26T01:00:00Z"));
  assert.deepEqual(out.obsTrail.byDay, [{ day: "2026-12-26", rows: 2, withTrail: 1, withTemps: 1 }]);
  assert.deepEqual(out.obsTrail.silent, [{ why: "no METAR row for the station", n: 1 }]);
  assert.deepEqual(out.propsCurrent, [{ due: "2026-12-28", rows: 1, graded: 1 }]);
  assert.deepEqual(out.explosive.sessions.map((s) => [s.day, s.charted, s.failed, s.chartRuleMet]), [["2026-12-23", 47, null, false], ["2026-12-24", 142, 8, true]]);
  assert.deepEqual([out.explosive.chartRuleMet, out.explosive.of], [1, 2]);
  // Counts only: the check selects no grade and writes nothing.
  assert.doesNotMatch(src("./check.server.ts").replace(/\/\/.*$/gm, ""), /\bhit\b|outcome|insert into|update estimates/i);
  const after = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  assert.equal(after[0].n, before[0].n);
  assert.match(src("../../routes/api/jobs.ts"), /modeArg === "models4-check"[\s\S]{0,400}tickWindowOpen/);
});
