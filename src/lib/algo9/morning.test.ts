// algo9: our Weather chance on the morning of the day, end to end on made-up boards and rows: the hour, the chance, why a
// station is silent, one write an hour, then the looks of 2027. In-memory Postgres, an injected clock, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { finishLook } from "../algo7/looks.ts";
import { sdayChance } from "../bp4/settlement-day.ts";
import { feeFields } from "../bp13/own-fees.ts";
import { designOf } from "../bp7/sequential.ts";
import { sequentialLedgerRead } from "../bp7/sequential-looks.ts";
import { bucketChance } from "../events.ts";
import { RECORD_ONLY_KINDS, KIND_LINKS } from "../call-scorecard.ts";
import { CADENCE_HOURS } from "../health-daily.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { morningHour, morningRows, type MorningCity } from "./morning.ts";
import { algo9Params, designs, morningParams as P, rungParams } from "./params.ts";

aliasImports();
const { collectWeatherMorning } = await import("./morning.server.ts");
const { algo9Looks } = await import("./looks.server.ts");
const { algo9Check, algo9Store } = await import("./engine.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string; registered: string; sequential?: unknown }>;
const entry = (id: string) => register.find((e) => e.id === id)!;
const code = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const H = 3600_000, DAY = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const T = Date.parse("2027-01-06T15:02:00Z");
const DAYS = "2027-01-06";

const strikes = [{ type: "less", floor: null, cap: 50 }, { type: "between", floor: 50, cap: 51 }, { type: "between", floor: 52, cap: 53 }, { type: "greater", floor: 53, cap: null }];
const city = (station: string, over: Partial<MorningCity> = {}): MorningCity => ({
  station, kind: "high", shift: 1, spread: 3, stdOffset: P.stations[station]?.[0] ?? 5, readAt: iso(T - 60_000), inputs: { forecastAt: iso(T - 2 * H) },
  days: [{ day: DAYS, ensemble: 50.5, rows: strikes.map((strike, i) => ({ ticker: `KXHIGH${station}-27JAN06-B${i}`, label: `r${i}`, crowd: 0.25, bid: 0.24, ask: 0.26, strike, closes: "2027-01-07T04:59:00Z" })) }], ...over,
});
const metar = (station: string, highF = 49) => ({ station, dayStart: iso(Date.parse(`${DAYS}T00:00:00Z`) + (P.stations[station]?.[0] ?? 5) * H), highF, highAt: iso(T - H), latestAt: iso(T - 20 * 60_000), reports: 10 });
const nbm = { rows: [{ id: "KBOS", cycle: iso(T - 2 * H), temps: [{ kind: "high" as const, date: DAYS, p10: 48, p50: 52, p90: 55 }] }], readAt: iso(T - 0.5 * H), off: null } as unknown as Parameters<typeof morningRows>[2];
const at = (station: string) => ({ at: T - 10 * 60_000, row: metar(station) });

test("the designs, the entries and the count in code are the register's own", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(designs.accuracy)), entry(P.accuracyId).sequential);
  assert.deepEqual(JSON.parse(JSON.stringify(designs.fees)), entry(P.feesId).sequential);
  for (const id of [P.accuracyId, P.feesId]) assert.equal(designOf(entry(id)).checkpoints[0].date, "2027-03-31");
  assert.ok(entry(rungParams.registerId));
  assert.ok(algo9Params.registerCount <= register.length);
});

test("one hour a station: 10 in the east, 9 in the middle, 8 in Los Angeles, on standard time", () => {
  for (const [s, utc] of [["KBOS", 15], ["KMIA", 15], ["KDCA", 15], ["KMDW", 15], ["KAUS", 15], ["KLAX", 16]] as const) {
    const start = Date.parse(`${DAYS}T00:00:00Z`);
    assert.deepEqual(Array.from({ length: 24 }, (_, h) => h).filter((h) => morningHour(s, start + h * H) != null), [utc], s);
  }
  assert.deepEqual(morningHour("KBOS", T), { day: DAYS, hour: 10, dayStart: Date.parse(`${DAYS}T05:00:00Z`) });
  assert.equal(morningHour("KNYC", T), null);
  assert.equal(morningRows(city("KNYC", { kind: "low" }), at("KNYC"), nbm, T), null);
});

test("the chance by hand: centre plus correction, spread times 0.93, and the price changes nothing", () => {
  const r = morningRows(city("KBOS"), at("KBOS"), nbm, T)!;
  assert.equal(r.rows.length, 4);
  for (const [i, x] of r.rows.entries()) {
    assert.ok(Math.abs(x.oursMorning - bucketChance(strikes[i], [51.5], 2.79)!) < 1e-6);
    assert.ok(Math.abs((x.detail.oursMorningNbm as number) - bucketChance(strikes[i], [52], 2.79)!) < 1e-6);
    assert.ok(Math.abs((x.detail.oursMorningObs as number) - Math.min(0.99, Math.max(0.01, sdayChance(strikes[i], 49, 51.5, 2.79)!))) < 1e-6);
    const f = feeFields(x.oursMorning, 0.24, 0.26, iso(T - 60_000), T);
    assert.deepEqual([x.detail.bid, x.detail.ask, x.detail.feesSide, x.detail.feesCost], [0.24, 0.26, f.feesSide, f.feesCost]);
  }
  assert.deepEqual([r.rows[0].detail.centre, r.rows[0].detail.spread, r.rows[0].detail.dayStart], [51.5, 2.79, "2027-01-06T05:00:00.000Z"]);
  const dear = city("KBOS");
  dear.days[0].rows.forEach((x) => Object.assign(x, { bid: 0.9, ask: 0.95, crowd: 0.92 }));
  assert.deepEqual(morningRows(dear, at("KBOS"), nbm, T)!.rows.map((x) => x.oursMorning), r.rows.map((x) => x.oursMorning));
  assert.equal(morningRows(city("KBOS", { spread: 0.5 }), at("KBOS"), nbm, T)!.rows[0].detail.spread, 1);
});

test("silent, with the reason; a missing bulletin or reading silences only its own chance", () => {
  const why = (over: Partial<MorningCity>) => morningRows(city("KBOS", over), at("KBOS"), nbm, T)!.why;
  assert.match(why({ readAt: iso(T + 1000) })!, /after the write/);
  assert.match(why({ shift: null })!, /no station correction/);
  assert.match(why({ days: [] })!, /today not on the board/);
  assert.match(why({ days: [{ ...city("KBOS").days[0], ensemble: null }] })!, /blend/);
  assert.match(why({ inputs: { forecastAt: iso(T - 6.1 * H) } })!, /over six hours/);
  assert.match(why({ inputs: { forecastAt: iso(T + 1000) } })!, /six hours|after/);
  assert.match(why({ inputs: null })!, /no time stored/);
  assert.match(why({ stdOffset: 6 })!, /clock/);
  const r = morningRows(city("KDCA"), { at: null, row: null }, nbm, T)!;
  assert.deepEqual([r.rows.length, r.rows[0].detail.oursMorningNbm, r.rows[0].detail.nbmWhy, r.rows[0].detail.oursMorningObs, r.rows[0].detail.obsWhy], [4, null, "no bulletin block for the station", null, "no METAR read"]);
  // A reading or bulletin from after the write is not used.
  assert.equal(morningRows(city("KBOS"), { at: T + 1000, row: metar("KBOS") }, { ...nbm, readAt: iso(T + 1000) }, T)!.rows[0].detail.oursMorningObs, null);
  assert.equal(morningRows(city("KBOS"), at("KBOS"), { ...nbm, readAt: iso(T + 1000) }, T)!.rows[0].detail.oursMorningNbm, null);
});

test("the step: no board read outside the hour, one write an hour, a silent row a station, then nothing more", async () => {
  const sql = await migratedDb();
  let boards = 0, now = T;
  const deps = { board: async () => (boards++, [city("KBOS"), city("KMIA", { shift: null }), city("KMDW"), city("KAUS"), city("KLAX")]), metar: async () => ({ at: T - 10 * 60_000, rows: [metar("KBOS")] }), nbm: async () => nbm, runs: async () => ({ rows: [], readAt: null, off: "off" }), now: () => now };
  now = T - 2 * H;
  assert.match(await collectWeatherMorning(sql, deps), /no station's hour/);
  assert.equal(boards, 0);
  now = T;
  assert.match(await collectWeatherMorning(sql, deps), /^weather morning 12; silent KMIA no station correction, KDCA the station is not on the board$/);
  now = T + 30 * 60_000;
  assert.match(await collectWeatherMorning(sql, deps), /written this hour/);
  assert.equal(boards, 1);
  now = T + H;
  assert.match(await collectWeatherMorning(sql, { ...deps, board: async () => [city("KLAX", { readAt: iso(now) })] }), /^weather morning 4$/);
  const rows = await sql<{ kind: string; slot: string; n: number; hit: number; q: number }>`select kind, slot, count(*)::int as n, count(hit)::int as hit, count(quoted)::int as q from estimates group by 1, 2 order by 2`;
  assert.deepEqual(rows, [{ kind: P.kind, slot: `${DAYS}T08`, n: 4, hit: 0, q: 4 }, { kind: P.kind, slot: `${DAYS}T09`, n: 8, hit: 0, q: 8 }, { kind: P.kind, slot: `${DAYS}T10`, n: 6, hit: 0, q: 4 }]);
  const c = await algo9Check(sql);
  assert.deepEqual(c.morning.map((m) => [m.hour, m.rows, m.stations, m.quoted, m.nbm, m.obs, m.runs]), [["10", 4, 1, 4, 4, 4, 0], ["8", 4, 1, 4, 0, 0, 0], ["9", 8, 2, 8, 0, 0, 0]]);
  assert.match(await collectWeatherMorning(sql, { ...deps, now: () => T + DAY, board: async () => { throw new Error("board down"); } }), /could not write: board down/);
});

type Made = { kind: string; subject: string; slot: string; made_at: string; due_at: string; quoted: number; detail: Record<string, unknown>; hit: boolean | null; outcome: Record<string, unknown> | null };
const store = async (sql: Sql, rows: Made[]) => {
  for (let i = 0; i < rows.length; i += 2000) await sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit, outcome) select kind, subject, slot, made_at, due_at, quoted, detail, hit, outcome from jsonb_to_recordset($1::jsonb) as x(kind text, subject text, slot text, made_at timestamptz, due_at timestamptz, quoted float8, detail jsonb, hit boolean, outcome jsonb)`, [JSON.stringify(rows.slice(i, i + 2000))]);
};
/** Days of six stations and six ranges: the first write says 0.3 or 0.2; the morning is nearer to what happens by `better`. */
function days(n: number, better: number, from = Date.parse("2026-12-29T00:00:00Z")): Made[] {
  const out: Made[] = [];
  for (let d = 0; d < n; d++) for (const [s, [station, [off, hour]]] of Object.entries(P.stations).entries()) for (let k = 0; k < 6; k++) {
    const day = iso(from + d * DAY).slice(0, 10), start = from + d * DAY + off * H, made = start + hour * H + 60_000, hit = k === (d * 5 + s) % 6;
    const first = 0.2 + 0.02 * ((d + k) % 5), ours = first + (hit ? 1 : -0.3) * better * (1 + ((d + s) % 3) / 4);
    const subject = `KXHIGH${station}-D${d}-K${k}`, due_at = iso(start + 30 * H), outcome = { value: "50.00", result: hit ? "yes" : "no" };
    const crowd = { kind: "crowd", subject, due_at, quoted: 0.25, hit, outcome };
    out.push({ ...crowd, slot: "a", made_at: iso(start - 20 * H), detail: { group: "Weather", ours: first, centre: 53 } });
    out.push({ ...crowd, slot: "b", made_at: iso(from + d * DAY + H), detail: { group: "Weather", ours: 0.99, centre: 53 } });
    out.push({ kind: P.kind, subject, slot: `${day}T${hour}`, made_at: iso(made), due_at, quoted: ours, hit: null, outcome: null, detail: { v: P.version, station, day, hour, dayStart: iso(start), oursMorning: ours, oursMorningNbm: ours, oursMorningObs: ours, centre: 51, spread: 3, forecastAt: iso(made - 2 * H), priceAt: iso(made - 60_000), bid: 0.24, ask: 0.26, feesV: "own-fees-v1", ...(k < 3 ? { feesSide: hit === (d % 3 > 0) ? "yes" : "no", feesCost: 0.4 } : {}) } });
  }
  return out;
}
function spied(sql: Sql) {
  const asked: string[] = [];
  return { asked, spy: Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push(s.join("?")), sql(s, ...v)), { query: (t: string, v?: unknown[]) => (asked.push(t), sql.query(t, v)) }) as unknown as Sql };
}
const joins = (q: string) => /\bhit\b(?! is not null)|outcome/.test(q);
const ONES = new Array<number>(650).fill(1);

test("the looks: counts before the day, one kept look each, the row to commit, no look before its date or target", async () => {
  const sql = await migratedDb();
  // A first day with one station only is not a full day and never counts.
  await store(sql, [...days(1, 0.9).filter((r) => r.subject.includes("KLAX")).map((r) => ({ ...r })), ...days(80, 0.06, Date.parse("2026-12-30T00:00:00Z")).map((r) => ({ ...r, subject: `${r.subject}-X` }))]);
  const { spy, asked } = spied(sql);
  const early = await algo9Looks(spy, Date.parse("2027-03-30T23:59:00Z"));
  assert.deepEqual(early.entries.map((e) => [e.counts.units, e.counts.graded, e.counts.dueDays, e.counts.firstDue, e.look, e.gate.why]), [[2880, 2880, 80, "2026-12-30", null, "counts only until 2027-03-31"], [1440, 1440, 80, "2026-12-30", null, "counts only until 2027-03-31"]]);
  await algo9Looks(spy, Date.parse("2027-03-31T00:01:00Z"), { dry: true });
  assert.ok(asked.length > 4 && !asked.some(joins), "no statement reads how a contract settled");
  const day = await algo9Looks(spy, Date.parse("2027-03-31T00:02:00Z"));
  assert.ok(asked.some(joins));
  const [acc, fee] = day.entries.map((e) => e.look!);
  assert.deepEqual([acc.cell.rows, acc.cell.dueDays, acc.cell.barsOk], [2880, 80, true]);
  assert.ok(acc.cell.meanD! > 0, "held against the first write, not the overnight 0.99");
  const also = acc.also as { againstOvernight: { n: number; gain: number }; againstPriceSameHour: { n: number }; byStation: unknown[]; centreMiss: Record<string, unknown>; forecastAgeHours: unknown };
  assert.deepEqual([also.againstOvernight.n, also.againstPriceSameHour.n, also.byStation.length], [2880, 2880, 6]);
  assert.deepEqual([also.centreMiss, also.forecastAgeHours], [{ first: { stationDays: 480, meanAbsF: 3 }, morning: { stationDays: 480, meanAbsF: 1 } }, { median: 2, most: 2 }]);
  // The same mean by hand: 1 for a side that won, else 0, less the cost.
  const won = days(80, 0, Date.parse("2026-12-30T00:00:00Z")).filter((r) => r.kind === P.kind && r.detail.feesSide);
  const hits = new Map(days(80, 0, Date.parse("2026-12-30T00:00:00Z")).filter((r) => r.kind === "crowd").map((r) => [r.subject, r.hit]));
  assert.ok(Math.abs(fee.cell.meanD! - won.reduce((a, r) => a + (((r.detail.feesSide === "yes") === hits.get(r.subject)) ? 1 : 0) - 0.4, 0) / won.length) < 1e-4);
  assert.deepEqual([fee.cell.rows, fee.cell.dueDays], [1440, 80]);
  await sql`update estimates set hit = not hit where kind = 'crowd'`;
  assert.deepEqual((await algo9Looks(sql, Date.parse("2027-04-02T00:02:00Z"))).entries.map((e) => e.look), [acc, fee]);
  const done = finishLook(entry(P.accuracyId), [], acc, ONES, "2027-03-31");
  assert.equal(done.outcome.verdict, "PASSES");
  assert.equal(sequentialLedgerRead(entry(P.accuracyId), "2027-03-31", { [P.accuracyId]: [done.look] }).verdict, "passed");
  assert.equal(finishLook(entry(P.feesId), [], fee, ONES, "2027-03-31").look.checkpoint, 0);
});

test("short of its target a look waits; no gain does not pass; a first row from after the day began is no unit", async () => {
  const sql = await migratedDb();
  await store(sql, days(60, 0));
  const short = await algo9Looks(sql, Date.parse("2027-03-31T00:02:00Z"));
  assert.match(short.entries[0].gate.why, /2160 graded units are short of 2700/);
  assert.equal(short.entries[0].look, null);
  await store(sql, days(20, 0, Date.parse("2027-02-27T00:00:00Z")).map((r) => ({ ...r, subject: `${r.subject}-B` })));
  const look = (await algo9Looks(sql, Date.parse("2027-04-01T00:02:00Z"))).entries[0].look!;
  assert.deepEqual([look.cell.meanD, look.cell.barsOk], [0, false]);
  const late = await migratedDb();
  await store(late, days(1, 0.05).filter((r) => r.kind !== "crowd" || r.slot === "b"));
  const c = (await algo9Looks(late, Date.parse("2027-01-02T00:00:00Z"))).entries.map((e) => e.counts.units);
  // Only where one in the night is still before the station's own midnight does it stand as the first chance.
  assert.deepEqual(c, [36, 18]);
  const after = await migratedDb();
  await store(after, days(1, 0.05).filter((r) => r.kind !== "crowd" || r.slot === "b").map((r) => (r.kind === "crowd" ? { ...r, made_at: iso(Date.parse(r.made_at) + 10 * H) } : r)));
  assert.equal((await algo9Looks(after, Date.parse("2027-01-02T00:00:00Z"))).entries[0].counts.units, 0);
});

test("the night's block: counts and notes once a night, no figure of a look", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2027-01-10T00:40:00Z");
  assert.match((await algo9Store(sql, now)).note, /no engine night/);
  await sql`insert into algo_nightly (night, version, summary) values ('2027-01-10', 'algo1-v1', '{}'::jsonb)`;
  await store(sql, days(12, 0.05));
  assert.match((await algo9Store(sql, now)).note, /morning of the day 432 of 2700/);
  assert.equal((await algo9Store(sql, now)).wrote, false);
  const block = (await algo9Check(sql)).nightsWithBlock[0].block as { looks: Array<{ pace: number }>; self: Array<{ look: string }> };
  assert.ok(block.looks[0].pace > 2700);
  assert.equal(block.self.length, 2);
  assert.doesNotMatch(JSON.stringify(block), /meanD|halves/);
});

test("wired: a record nothing grades, fenced, watched for silence, after the board's own step, routes in the window", () => {
  assert.ok(RECORD_ONLY_KINDS.has(P.kind));
  assert.deepEqual([KIND_LINKS[P.kind].steps, CADENCE_HOURS[P.kind], STEP_PLAN["weather morning"].lane], [["weather morning"], 30, "bets"]);
  assert.deepEqual(JUDGE_FENCE.filter((f) => f.kind === P.kind).map((f) => f.field), ["oursMorning", "oursMorningNbm", "oursMorningObs"]);
  const ledger = code("../ledger.server.ts");
  assert.ok(ledger.indexOf('"weather morning": async') > ledger.indexOf('"weather settlement day": ()'));
  for (const f of ["../weather.functions.ts", "../events.ts"]) assert.doesNotMatch(code(f), /algo9|oursMorning/);
  const src = code("../../routes/api/jobs.ts"), i = src.indexOf('if (modeArg === "looks" || modeArg === "algo7-looks" || modeArg === "algo8-looks" || modeArg === "algo9-looks"');
  assert.ok(i > 0 && src.slice(i, i + 700).includes("tickWindowOpen(new Date())"));
});
