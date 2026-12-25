// models6 (prediction models audit, round 6 of 40, 2026-12-25): the forward weather log names each missing model voice
// with the hours it had, and the round's read-only check. An in-memory Postgres; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { hoursWithFigure, modelVoiceNotes, unavailableNote } from "./forward-notes.ts";
import { forwardNotes, SHIFT_VERSION } from "./check.server.ts";
import { dailyExtreme } from "../weather-forward.ts";
import { models2Params } from "../models2/params.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const DAY = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString();

// A day's 24 standard-time hours, with `missing` of them null at the end (a model run that stops short of the day).
const hours = (date: string, base: number, missing = 0) => ({
  time: Array.from({ length: 24 }, (_, i) => `${date}T${String(i).padStart(2, "0")}:00`),
  values: Array.from({ length: 24 }, (_, i) => (i >= 24 - missing ? null : base + Math.sin(i / 4) * 5)),
});

test("a model voice with a short day is named with its hours, NBM as well as HRRR", () => {
  const date = "2026-12-23";
  const nbm = hours(date, 40, 6);
  const hrrr = hours(date, 41);
  const hourly = { time: nbm.time, temperature_2m_ncep_nbm_conus: nbm.values, temperature_2m_ncep_hrrr_conus: hrrr.values };
  const figures = {
    nbm: dailyExtreme(hourly.time, hourly.temperature_2m_ncep_nbm_conus, date, "high"),
    hrrr: dailyExtreme(hourly.time, hourly.temperature_2m_ncep_hrrr_conus, date, "high"),
  };
  assert.equal(figures.nbm, null);
  assert.notEqual(figures.hrrr, null);
  assert.deepEqual(hoursWithFigure(hourly.time, hourly.temperature_2m_ncep_nbm_conus, date), { hours: 24, finite: 18 });
  assert.deepEqual(modelVoiceNotes("KMDW", date, hourly, figures), ["KMDW nbm incomplete (18 of 24 hours)"]);
  assert.deepEqual(modelVoiceNotes("KMDW", date, {}, { nbm: null, hrrr: null }), ["KMDW nbm incomplete (no hours)", "KMDW hrrr incomplete (no hours)"]);
  assert.deepEqual(modelVoiceNotes("KMDW", date, hourly, { nbm: 44, hrrr: 45 }), []);
  assert.equal(unavailableNote("KMIA", new Error("The operation was aborted due to timeout")), "KMIA open-meteo unavailable: The operation was aborted due to timeout");
  assert.equal(unavailableNote("KMIA", "x".repeat(300)).length, "KMIA open-meteo unavailable: ".length + 80);
});

test("the forward log's collector uses the notes, and its figures and rows are unchanged", () => {
  const s = code("../weather-forward.server.ts");
  assert.ok(/modelVoiceNotes\(st\.station, date, hourly, \{ nbm, hrrr \}\)/.test(s), "the collector names each missing model voice");
  assert.ok(/unavailableNote\(st\.station, error\)/.test(s), "the collector keeps the error words");
  // The frozen rows: the same two voices from the same hourly answer, by the registered daily-extreme rule.
  assert.ok(/nbm: dailyExtreme\(h\.time, h\.temperature_2m_ncep_nbm_conus, date, st\.kind\)/.test(s), "the NBM figure rule is unchanged");
  assert.ok(/hrrr: dailyExtreme\(h\.time, h\.temperature_2m_ncep_hrrr_conus, date, st\.kind\)/.test(s), "the HRRR figure rule is unchanged");
  assert.ok(!/if \(hrrr == null\) notes\.push/.test(s), "the HRRR-only note is gone");
  assert.doesNotMatch(code("./forward-notes.ts"), /fetch\(|import /);
});

test("the collector's forward notes are read by climate date", () => {
  const out = forwardNotes([
    { at: "2026-12-22T17:37Z", note: "via schedule · weather forward 2026-12-23: 14 rows (KMDW open-meteo unavailable: timeout) (3.1 s) · prices 1 (0.1 s)" },
    { at: "2026-12-22T17:53Z", note: "weather forward 2026-12-23: 0 rows (KMDW nbm incomplete (no hours); KMDW hrrr incomplete (no hours)) (1.0 s)" },
    { at: "2026-12-22T19:10Z", note: "weather forward: outside the write hour" },
    { at: "2026-12-23T17:37Z", note: null },
  ]);
  assert.deepEqual(Object.keys(out), ["2026-12-23"]);
  assert.equal(out["2026-12-23"].length, 2);
  assert.equal(out["2026-12-23"][0].note, "weather forward 2026-12-23: 14 rows (KMDW open-meteo unavailable: timeout) (3.1 s)");
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table collector_runs (id bigserial primary key, at timestamptz not null default now(), ok boolean, ms int, note text);`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("the check route counts only, writes nothing, and is wired inside the database window", async () => {
  assert.equal(SHIFT_VERSION, models2Params.voices.version);
  const sql = await memoryDb();
  // The store's own clock decides the 14-day note window; the route's injected clock decides the 21-day slot window.
  const now = Date.now();
  const d1 = iso(now - 3 * DAY).slice(0, 10);
  const d2 = iso(now - 2 * DAY).slice(0, 10);
  const ins = (kind: string, subject: string, slot: string, detail: unknown, graded: string | null = null, due = iso(now + DAY)) =>
    sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, detail, graded_at) values ($1, $2, $3, $4, $5, $6::jsonb, $7)`, [kind, subject, slot, iso(now - 4 * DAY), due, JSON.stringify(detail), graded]);
  for (const v of ["crowd", "nws", "nbm", "hrrr"]) await ins("weather-fwd", `KMDW|${v}`, d1, { voice: v }, iso(now - DAY));
  for (const v of ["crowd", "nws"]) await ins("weather-fwd", `KMDW|${v}`, d2, { voice: v });
  await ins("weather-fwd", "KMDW|nbm", d2, { voice: "nbm", shifted: { v: SHIFT_VERSION, center: 41.2 } });
  await ins("weather-fwd", "KMDW|hrrr", d2, { voice: "hrrr", shifted: null, shiftedWhy: "fewer than 7 settled misses" });
  await ins("crowd", "KXNFLREC-A", "x1", { group: "Props", label: "A 4+ rec", ours: 0.4, seasonFrom: "database", seasonMissing: 0 }, iso(now - DAY), "2026-12-28T05:00:00Z");
  await ins("crowd", "KXNFLREC-B", "x2", { group: "Props", label: "B 50+ recyds", ours: 0.5, seasonFrom: "database", seasonMissing: 0 }, null, "2026-12-28T05:00:00Z");
  await ins("crowd", "KXNFLREC-C", "x3", { group: "Props", label: "C 50+ recyds", ours: 0.5, seasonFrom: "file" }, null, "2026-12-28T05:00:00Z");
  await sql.query(`insert into collector_runs (ok, ms, note) values (true, 10, $1)`, [`weather forward ${d2}: 3 rows (KMDW hrrr incomplete (no hours)) (1.0 s)`]);
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const { models6Check } = await import("./check.server.ts");
  const out = await models6Check(sql, now);
  assert.deepEqual(out.forwardLog.byDay, [
    { day: d1, crowd: 1, nws: 1, nbm: 1, hrrr: 1, shifted: 0, graded: 4 },
    { day: d2, crowd: 1, nws: 1, nbm: 1, hrrr: 1, shifted: 1, graded: 0 },
  ]);
  assert.deepEqual(out.forwardLog.shiftedWhy, [{ why: "fewer than 7 settled misses", n: 1 }]);
  assert.deepEqual(Object.keys(out.forwardNotes), [d2]);
  assert.deepEqual(out.propsRefit.byStatDay, [
    { stat: "rec", due: "2026-12-28", rows: 1, graded: 1 },
    { stat: "recyds", due: "2026-12-28", rows: 1, graded: 0 },
  ]);
  assert.equal(out.propsRefit.rows, 2);
  assert.equal(out.propsRefit.graded, 1);
  assert.doesNotMatch(code("./check.server.ts"), /\bhit\b|outcome|reading|insert into|update estimates/i);
  const after = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  assert.equal(after[0].n, before[0].n);
  assert.ok(/modeArg === "models6-check"[\s\S]{0,400}tickWindowOpen/.test(src("../../routes/api/jobs.ts")), "jobs.ts wires models6-check inside the database window");
});
