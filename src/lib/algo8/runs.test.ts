// algo8: the forecast run behind each Weather row: the run times read, kept and matched, the reader's switch and refusal,
// and the night's block. In-memory Postgres, an injected clock, a fake network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeRuns, runFields, runOf, type RunsKept } from "./run-age.ts";
import { runAge as R } from "./run-params.ts";
import { selfNotes8, type ShadowLine } from "./self.ts";

aliasImports();
const { metaUrl, runsDry, runsDue, setRunsMode, storedRuns, warmRuns } = await import("./run-read.server.ts");
const { algo8Check, algo8Store } = await import("./engine.server.ts");
const { runAlgoNightly } = await import("../algo2/nightly.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const H = 3600_000;
const T = Date.parse("2026-12-28T00:08:00Z");
const iso = (t: number) => new Date(t).toISOString();
const code = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

test("a meta file gives a run only when both times are sane", () => {
  const s = (t: number) => t / 1000;
  assert.deepEqual(runOf({ last_run_initialisation_time: s(T - 6 * H), last_run_availability_time: s(T - H) }, T), [iso(T - 6 * H), iso(T - H)]);
  for (const bad of [null, {}, { last_run_initialisation_time: s(T - 6 * H) }, { last_run_initialisation_time: s(T - H), last_run_availability_time: s(T - 6 * H) }, { last_run_initialisation_time: s(T - 6 * H), last_run_availability_time: s(T + H) }, { last_run_initialisation_time: s(T - 200 * H), last_run_availability_time: s(T - H) }]) assert.equal(runOf(bad, T), null);
});

test("runs are kept newest first, once each, with the availability first seen, and capped", () => {
  let rows = mergeRuns([], [{ model: "gfs", run: [iso(T), iso(T + 5 * H)] }]);
  rows = mergeRuns(rows, [{ model: "gfs", run: [iso(T), iso(T + 6 * H)] }, { model: "icon", run: [iso(T), iso(T + 4 * H)] }]);
  rows = mergeRuns(rows, [{ model: "gfs", run: [iso(T + 6 * H), iso(T + 11 * H)] }]);
  assert.deepEqual(rows, [{ model: "gfs", runs: [[iso(T + 6 * H), iso(T + 11 * H)], [iso(T), iso(T + 5 * H)]] }, { model: "icon", runs: [[iso(T), iso(T + 4 * H)]] }]);
  for (let k = 2; k < R.keep + 9; k++) rows = mergeRuns(rows, [{ model: "gfs", run: [iso(T + 6 * k * H), iso(T + (6 * k + 5) * H)] }]);
  assert.equal(rows[0].runs.length, R.keep);
});

const kept = (over: Partial<RunsKept> = {}): RunsKept => ({ rows: [{ model: "gfs", runs: [[iso(T - 6 * H), iso(T - 0.1 * H)], [iso(T - 12 * H), iso(T - 6.6 * H)]] }, { model: "ecmwf", runs: [[iso(T - 12 * H), iso(T - 4 * H)]] }], readAt: iso(T), off: null, ...over });

test("a row names the newest run on every server when the board read the forecast, and its age at the write", () => {
  // The 18Z GFS run became available six minutes before: not yet on every server.
  assert.deepEqual(runFields(kept(), iso(T), T + H / 2), { runs: { gfs: [iso(T - 12 * H), 12.5], ecmwf: [iso(T - 12 * H), 12.5], icon: null }, runsSure: true, runsV: "wx-runs-v1" });
  assert.deepEqual(runFields(kept(), iso(T + 0.1 * H), T + H / 2).runs!.gfs, [iso(T - 6 * H), 6.5]);
  assert.equal(runFields(kept({ readAt: iso(T - H) }), iso(T), T).runsSure, false);
  assert.deepEqual(runFields(kept({ off: "off" }), iso(T), T), { runs: null, runsWhy: "off", runsV: "wx-runs-v1" });
  assert.match(runFields(kept(), null, T).runsWhy!, /no time stored/);
  assert.match(runFields(kept({ readAt: null }), iso(T), T).runsWhy!, /not read yet/);
  assert.match(runFields(kept({ readAt: iso(T - 5 * H) }), iso(T), T).runsWhy!, /over four hours/);
});

test("the reader asks nothing while off; on, three files every two hours; a refusal stops it for a day", async () => {
  const sql = await migratedDb();
  const asked: string[] = [];
  let status = 200, now = T;
  const net = (async (url: unknown) => {
    asked.push(String(url));
    return new Response(status === 200 ? JSON.stringify({ last_run_initialisation_time: (now - 6 * H) / 1000, last_run_availability_time: (now - H) / 1000 }) : "no", { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  assert.equal(await runsDue(sql, now), true, "the marker is written once");
  await warmRuns(sql, { fetch: net, now });
  assert.equal(asked.length, 0);
  assert.match((await storedRuns(sql)).off!, /off until the dry read/);
  const dry = await runsDry(sql, { fetch: net, now });
  assert.deepEqual([dry.ok, asked.length, (await storedRuns(sql)).rows.length], [true, 3, 0]);
  assert.deepEqual(asked, R.models.map(([, file]) => metaUrl(file)));
  assert.ok(asked.every((u) => new URL(u).host === "api.open-meteo.com"));
  await setRunsMode(sql, true, now);
  await warmRuns(sql, { fetch: net, now });
  assert.deepEqual([asked.length, await runsDue(sql, now + H), await runsDue(sql, now + 2 * H)], [6, false, true]);
  now += 6 * H;
  await warmRuns(sql, { fetch: net, now });
  const two = await storedRuns(sql);
  assert.deepEqual([two.off, two.rows.length, two.rows[0].runs.length], [null, 3, 2]);
  status = 403;
  now += 3 * H;
  asked.length = 0;
  await warmRuns(sql, { fetch: net, now });
  assert.equal(asked.length, 1, "one refusal ends the read");
  assert.equal(await runsDue(sql, now + 4 * H), false);
});

test("the night's block holds counts, the run ages and the notes, once", async () => {
  const sql = await migratedDb();
  const now = Date.now(), night = iso(now).slice(0, 10);
  assert.equal((await algo8Store(sql, now)).wrote, false, "no engine night yet");
  await sql`insert into algo_nightly (night, version, summary) values (${night}::date, 'algo1-v1', '{}'::jsonb)`;
  await sql`insert into kv (key, value, at) values ('algo8-runs-mode', '{"on":true}'::jsonb, now())`;
  await sql`insert into kv (key, value, at) values (${R.key}, ${JSON.stringify({ at: now, data: { fetchedAt: now, rows: [{ model: "gfs", runs: [[iso(now - 12 * H), iso(now - 7 * H)]] }] } })}::jsonb, now())`;
  const detail = { group: "Weather", ours: 0.3, widthV: "wx-width-v1", oursWidth: 0.31, oursJoint: null, oursJointWhy: "reader off", forecastAt: iso(now - H), centre: 50, ...runFields(kept({ off: "off then" }), iso(now - H), now) };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('crowd', 'KXHIGHCHI-X-1', 'a', ${iso(now + 24 * H)}::timestamptz, 0.4, ${JSON.stringify(detail)}::jsonb)`;
  const done = await algo8Store(sql, now);
  assert.equal(done.wrote, true);
  assert.match(done.note, /Weather, everything together 0 of 3000/);
  assert.equal((await algo8Store(sql, now)).wrote, false);
  const c = await algo8Check(sql);
  const [n] = c.nightsWithBlock as Array<{ looks: ShadowLine[]; runs: { writes: Array<{ runs: Record<string, [string, number] | null>; sure: boolean }> }; self: Array<{ look: string }> }>;
  // The row was silent about its run; the night's block, with the full list, is not.
  assert.deepEqual([n.runs.writes[0].runs.gfs?.[0], n.runs.writes[0].sure], [iso(now - 12 * H), true]);
  assert.deepEqual(n.looks.map((l) => l.units), [0, 1, 0, 0]);
  assert.ok(n.self.some((s) => /rest on forecast runs/.test(s.look)));
  assert.deepEqual([c.weatherRows[0].rows, c.weatherRows[0].aged, c.weatherRows[0].centre], [1, 0, 1]);
});

test("the notes: pace enough, pace short, a kept look, silence, the run times off", () => {
  const line = (over: Partial<ShadowLine>): ShadowLine => ({ registerId: "x", name: "Props", units: 900, graded: 700, dueDays: 20, otherReading: 0, silent: {}, gate: { checkpoint: null, date: "2027-02-17", target: 1500, open: false, why: "" }, pace: 1800, kept: null, ...over });
  const of = (over: Partial<ShadowLine>, today = "2027-01-20") => selfNotes8([line(over)], { off: null, writes: [] }, today)[0];
  assert.deepEqual([of({}).kind, of({}).why], ["own record", "at this pace about 1800 by then"]);
  assert.match(of({ pace: 1200 }).why, /the look would wait/);
  assert.equal(of({ pace: 1200 }).kind, "attention");
  assert.match(of({}, "2027-02-18").why, /nothing is read/);
  assert.match(of({ kept: { date: "2027-02-17", rows: 1500 } }).look, /waiting to be recorded/);
  assert.match(of({ units: 0, graded: 0, pace: null, silent: { "reader off": 9 } }).why, /silent most often because "reader off" \(9\)/);
  assert.equal(selfNotes8([], { off: "off", writes: [] }, "2027-01-20")[0].kind, "blind spot");
});

test("wired: the writer stores the run fields and no chance reads them; the routes stay in the database window", () => {
  assert.match(code("../ledger.server.ts"), /\.\.\.runFields\(runsKept, city\.inputs\?\.forecastAt, writeAt\)/);
  for (const f of ["../weather.functions.ts", "../props.functions.ts", "../algo5/weather-shadow.ts", "../algo6/wx-joint.ts"]) assert.doesNotMatch(code(f), /algo8/);
  const src = code("../../routes/api/jobs.ts");
  for (const m of ['modeArg === "algo8-runs-dry"', 'modeArg === "looks" || modeArg === "algo7-looks" || modeArg === "algo8-looks"']) {
    const at = src.indexOf(`if (${m}`);
    assert.ok(at > 0 && src.slice(at, at + 700).includes("tickWindowOpen(new Date())"), m);
  }
  assert.equal(typeof runAlgoNightly, "function");
  assert.match(code("../algo2/nightly.server.ts"), /\["algo7", algo7Store\], \["algo8", algo8Store\], \["algo9", algo9Store\]/);
});
