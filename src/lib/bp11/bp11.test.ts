// bp11 (register 2026-12-27-bp11-weather-correction-acis-input): the station correction's second source, against an
// in-memory Postgres with every migration applied. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const C = await import("./correction.ts");
const S = await import("./correction.server.ts");
const D = await import("../climate-days.ts");
const { climateHistory } = await import("../climate-days.server.ts");
const { InputRefused, reviveInputs } = await import("../audit14/weather-inputs.ts");
const { moreRows } = await import("../src7/more.ts");

const H = 3600_000;
const NOW = Date.parse("2026-12-27T20:00:00Z");
const noHost = async () => { throw new Error("no request expected"); };
type Sql = Awaited<ReturnType<typeof migratedDb>>;

// 12-26 ended at 06:00Z on 12-27 at Midway, so it counts from a read at 18:00Z on.
/** KMDW as on 12-27: reports to 12-21, NOAA's summaries before 12-07, ACIS for every day; api.weather.gov held. */
async function store(): Promise<Sql> {
  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values ('climate-days:refused', ${JSON.stringify({ "api.weather.gov": "2026-12-22T19:07:04Z status 403", "www.ncei.noaa.gov": "test" })}::jsonb, now())`;
  for (let i = 1; i <= 30; i++) {
    const day = D.addDays("2026-12-27", -i);
    if (day <= "2026-12-21") await sql`insert into climate_reports (station, day, source, high, low, final) values ('KMDW', ${day}::date, ${day < "2026-12-07" ? "ncei" : "cli"}, 40, 30, true)`;
    await sql`insert into climate_acis (station, day, high, low, precip, precip_trace, read_at) values ('KMDW', ${day}::date, ${day < "2026-12-07" ? 41 : day <= "2026-12-21" ? 40 : 50}, 30, 0, false, ${"2026-12-27T19:00:00Z"}::timestamptz)`;
  }
  return sql;
}

test("off, the correction's days are the store's own; on, ACIS fills only what no climate report covers", async () => {
  const sql = await store();
  const off = await climateHistory("KMDW", { sql, get: noHost, now: NOW });
  assert.equal(Math.max(...[...off.keys()].map((d) => Number(d.replaceAll("-", "")))), 20261221);
  assert.ok([...off.values()].every((d) => d.source !== "acis"));
  await S.setCorrection(sql, true, NOW);
  const on = await climateHistory("KMDW", { sql, get: noHost, now: NOW });
  assert.deepEqual([on.get("2026-12-26")!.source, on.get("2026-12-26")!.high], ["acis", 50]);
  assert.deepEqual([on.get("2026-12-21")!.source, on.get("2026-12-21")!.high], ["cli", 40], "the climate report wins");
  assert.deepEqual([on.get("2026-12-05")!.source, on.get("2026-12-05")!.high], ["acis", 41], "ACIS before NOAA's summary");
  assert.equal(on.has("2026-12-27"), false, "today never counts");
  await S.setCorrection(sql, false, NOW);
  assert.deepEqual([...(await climateHistory("KMDW", { sql, get: noHost, now: NOW }))], [...off]);
});

test("an ACIS day read less than 12 hours after it ended at the station, or missing a figure, is not used", () => {
  const end = D.dayEndsAt("2026-12-26", 6);
  const at = (ms: number) => [{ day: "2026-12-26", high: 50, low: 30, readAt: new Date(ms).toISOString() }];
  assert.equal(C.acisRows("KMDW", at(end + 12 * H - 1000), 6).length, 0);
  assert.equal(C.acisRows("KMDW", at(end + 12 * H), 6).length, 1);
  assert.equal(C.acisRows("KMDW", [{ day: "2026-12-26", high: 50, low: null, readAt: new Date(end + 48 * H).toISOString() }], 6).length, 0);
  assert.equal(C.acisRows("KMDW", [{ day: "2026-12-26", high: 50, low: 30, readAt: null }], 6).length, 0);
});

const MODELS = ["a", "b"];
function runsFor(days: string[], temp: (day: string, hour: number, m: string) => number): { hourly: Record<string, Array<number | string | null>> } {
  const time = days.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`));
  return { hourly: { time, ...Object.fromEntries(MODELS.map((m) => [`temperature_2m_previous_day1_${m}`, time.map((s) => temp(s.slice(0, 10), Number(s.slice(11, 13)), m))])) } };
}

test("missesFrom: reading minus the models' mean high or low, whole finished days only, counted by source", () => {
  const days = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"];
  const runs = runsFor(days, (_, h, m) => (m === "a" ? 30 : 34) + (h === 14 ? 10 : 0));
  const official = new Map([
    ["2026-12-20", { high: 45, low: 30, source: "cli" as const }], ["2026-12-21", { high: 41, low: 33, source: "ncei" as const }],
    ["2026-12-22", { high: 42, low: 32, source: "acis" as const }], ["2026-12-23", { high: 99, low: 99, source: "acis" as const }],
  ]);
  const hi = C.missesFrom(runs, MODELS, official, "high", "2026-12-23");
  assert.deepEqual(hi.misses, [3, -1, 0]);
  assert.deepEqual(hi.days, { n: 3, cli: 1, acis: 1, ncei: 1, newest: "2026-12-22" });
  assert.deepEqual(C.missesFrom(runs, MODELS, official, "low", "2026-12-23").misses, [-2, 1, 0]);
  runs.hourly.temperature_2m_previous_day1_b[3] = null;
  assert.equal(C.missesFrom(runs, MODELS, official, "high", "2026-12-23").misses.length, 2, "a day with a missing hour is left out");
});

test("shiftOf: silent under 7 days, else the mean miss and its deviation, at least 1 F", () => {
  assert.deepEqual(C.shiftOf([1, 1, 1, 1, 1, 1]), { shift: null, spread: null });
  assert.deepEqual(C.shiftOf([1, 1, 1, 1, 1, 1, 1]), { shift: 1, spread: 1 });
  const s = C.shiftOf([0, 4, 0, 4, 0, 4, 0, 4]);
  assert.equal(s.shift, 2);
  assert.ok(Math.abs(s.spread! - Math.sqrt(32 / 7)) < 1e-12);
});

test("the dry bar: 99% equal and at least 10 days at every page station", () => {
  const a = (days: number, equal: number) => ({ station: "K", kind: "high" as const, days, equal, differs: [] });
  assert.equal(C.dryClean([a(15, 15), a(16, 16)]), true);
  assert.equal(C.dryClean([a(15, 15), a(9, 9)]), false);
  assert.equal(C.dryClean([a(50, 49), a(49, 49)]), false, "98 of 99 is under 99%");
  assert.equal(C.dryClean([]), false);
});

test("the dry read makes the correction both ways, writes nothing, and asks nothing more after a refusal", async () => {
  const sql = await store();
  const city = { station: "KMDW", kind: "high" as const, lat: 0, lon: 0, stdOffset: 6, page: true };
  const days = Array.from({ length: 21 }, (_, i) => D.addDays("2026-12-27", i - 21));
  const before = await sql`select count(*)::int as n from kv`;
  const r = await S.correctionDry(sql, { cities: [city], models: MODELS, runs: async () => runsFor(days, () => 38), now: NOW });
  const c = r.stations[0].correction as { now: { shift: number; days: { n: number } }; withAcis: { shift: number; days: { n: number; acis: number; newest: string } }; centreMoveF: number };
  assert.deepEqual([c.now.shift, c.now.days.n], [2, 16]);
  assert.deepEqual([c.withAcis.days.n, c.withAcis.days.acis, c.withAcis.days.newest], [21, 6, "2026-12-26"]);
  // 15 reports at +2, five new days at +12, and 12-06 (NOAA's summary said +2, ACIS says +3).
  assert.equal(c.withAcis.shift, Math.round(((15 * 2 + 5 * 12 + 3) / 21) * 100) / 100);
  assert.deepEqual([r.clean, r.pairs, r.equal, r.switchOn], [true, 15, 15, false]);
  assert.deepEqual(await sql`select count(*)::int as n from kv`, before);
  let asked = 0;
  await S.correctionDry(sql, { cities: [city, { ...city, page: false }], models: MODELS, runs: async () => { asked += 1; throw new InputRefused("previous-runs-api.open-meteo.com", 429); }, now: NOW });
  assert.equal(asked, 1);
});

test("the check counts days and stamped rows, and follows the switch", async () => {
  const sql = await store();
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, made_at) values ('crowd', 'T', '2026-12-27', now(), 0.5, ${JSON.stringify({ group: "Weather", correctionDays: { n: 21, cli: 15, acis: 6, ncei: 0, newest: "2026-12-26" } })}::jsonb, ${"2026-12-27T14:50:00Z"}::timestamptz)`;
  const st = [{ station: "KMDW", stdOffset: 6 }];
  const off = await S.correctionCheck(sql, st, NOW);
  assert.deepEqual([off.held[0].now.newest, off.held[0].now.n], ["2026-12-21", 16]);
  await S.setCorrection(sql, true, NOW);
  const on = await S.correctionCheck(sql, st, NOW);
  assert.deepEqual([on.held[0].now.newest, on.held[0].now.n, on.held[0].now.acis], ["2026-12-26", 21, 6]);
  assert.deepEqual((on.rows as Array<{ rows: number; stamped: number; withAcis: number; fewestDays: number }>).map((r) => [r.rows, r.stamped, r.withAcis, r.fewestDays]), [[1, 1, 1, 21]]);
});

test("the day counts survive the kept copy and reach a stored row", () => {
  const value = { n: 21, cli: 15, acis: 6, ncei: 0, newest: "2026-12-26" };
  const inputs = reviveInputs({ cities: { X: { misses: { at: 5, value: [1] }, missDays: { at: 5, value } } }, cool: {} });
  assert.deepEqual(inputs.cities.X.missDays, { at: 5, value });
  const closes = new Date(NOW + 30 * H).toISOString();
  const city = { series: "X", place: "Denver", station: "KDEN", kind: "low", shift: 1, spread: 2, sample: 21, within2: 9, stdOffset: 7, today: "2026-12-27", readAt: new Date(NOW).toISOString(), failed: null,
    inputs: { forecastAt: null, forecast: "read", correctionAt: null, correction: "read", correctionDays: value, eventsAt: null, events: "read" },
    days: [{ eventId: "E", day: "2026-12-28", closes, nws: null, settled: false, center: 20, ensemble: 19, members: 3, rows: [{ label: "18 to 19", crowd: 0.3, ours: 0.2, ticker: "T", closes, strike: { type: "between", floor: 18, cap: 19 } }] }] };
  const { rows } = moreRows([city] as never, { rows: [], readAt: null, off: null } as never, NOW);
  assert.deepEqual(JSON.parse(rows[0][5]).correctionDays, value);
});
