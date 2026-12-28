// algo6 (the learning engine, round 6 of 175, 2026-12-28): the two shadows. wx-joint-v1 (register
// 2026-12-28-algo6-weather-joint-forward) with its rain and wind reader, and props-shape-v1
// (2026-12-28-algo6-props-shape-forward). Stand-in network and database; clocks injected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { WHY_KEYS } from "../algo2/params.ts";
import { voicesOf } from "../bp11/correction.ts";
import type { Sql } from "../db.ts";
import { bucketChance } from "../events.ts";
import { PROP_INFO, propChance, recalibrate, type PropStat } from "../props.ts";
import { AIR_HOST, AIR_STATIONS, airDry, airDue, airUrl, setAirMode, storedAir, warmAir } from "./air-read.server.ts";
import { propsShape, wxJoint } from "./params.ts";
import { countAtLeast, gammaAbove, shapeChallenger, shapeChance, shapeFields } from "./props-shape.ts";
import { airOf, jointFields, jointShadow, type AirKept } from "./wx-joint.ts";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const data = (f: string) => JSON.parse(src(`../../../research/algo6/${f}`));
const entry = (id: string) => (JSON.parse(src("../../../research/register.json")) as { entries: Array<{ id: string; rule: string; sequential: { hash: string; checkpoints: Array<{ date: string }> } }> }).entries.find((e) => e.id === id)!;
const near = (a: number, b: number, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test("the frozen figures are the studies' own and the register's; the fence and the silent reasons name every field", () => {
  const J = data("joint.json").frozen, S = data("props-shape.json"), wx = entry(wxJoint.registerId), pr = entry(propsShape.registerId);
  for (const [s, b] of Object.entries(wxJoint.b)) {
    assert.deepEqual(b, J[s === "KNYC" ? "low" : "high"].b[s]);
    assert.ok(wx.rule.includes(`"${s}":[${b.join(",")}]`), s);
  }
  assert.deepEqual(wxJoint.width, { high: J.high.width, low: J.low.width });
  assert.deepEqual([S.shapes.S3.shortNight.rush, S.shapes.S3.shortNight.recyds, S.shapes.S3.shortNight.rec], [0.24, 0.24, 0.24]);
  near(propsShape.line.a, S.shapes.S3.line[0], 1e-6); near(propsShape.line.b, S.shapes.S3.line[1], 1e-6);
  near(propsShape.plain.a, S.line.refitted[0], 1e-6); near(propsShape.plain.b, S.line.refitted[1], 1e-6);
  for (const n of [propsShape.line.a, propsShape.line.b, propsShape.plain.a, propsShape.plain.b]) assert.ok(pr.rule.includes(String(n)), String(n));
  for (const [field, e, why] of [["oursJoint", wx, "oursJointWhy"], ["oursShape", pr, "oursShapeWhy"], ["oursLine", pr, "oursShapeWhy"]] as const) {
    const f = JUDGE_FENCE.find((x) => x.field === field)!;
    assert.deepEqual([f.registerId, f.judgeOn, WHY_KEYS[field]], [e.id, e.sequential.checkpoints.at(-1)!.date, why]);
  }
  const ledger = src("../test-ledger.ts");
  for (const e of [wx, pr]) assert.ok(ledger.includes(e.sequential.hash));
});

const TODAY = "2026-06-10", FOR = "2026-06-11", AT = "2026-06-10T15:00:00Z", now = Date.parse(AT);
const dayOf = (n: number) => new Date(Date.parse(TODAY) + n * 86_400_000).toISOString().slice(0, 10);
/** 21 dry, calm days before today; from today on by the newest run: `mm` an hour, wind of `mph` from `from`. */
function hourly(mm: number, mph: number, from: number, past = 21) {
  const h: Record<string, Array<number | string | null>> = { time: [], precipitation: [], wind_speed_10m: [], wind_direction_10m: [], precipitation_previous_day1: [], wind_speed_10m_previous_day1: [], wind_direction_10m_previous_day1: [] };
  for (let d = -past; d <= 2; d++) for (let k = 0; k < 24; k++) {
    h.time.push(`${dayOf(d)}T${String(k).padStart(2, "0")}:00`);
    // The run a figure must not come from is always absurd.
    h.precipitation.push(d < 0 ? 99 : mm); h.wind_speed_10m.push(d < 0 ? 99 : mph); h.wind_direction_10m.push(from);
    h.precipitation_previous_day1.push(d < 0 ? 0 : 99); h.wind_speed_10m_previous_day1.push(d < 0 ? 0 : 99); h.wind_direction_10m_previous_day1.push(0);
  }
  return { hourly: h };
}

test("rain and wind: finished days by the run of the day before, days ahead by the newest run; a thin day is not a day", () => {
  const row = airOf("KNYC", hourly(0.5, 10, 270), TODAY);
  assert.deepEqual([row.past!.map((v) => Math.abs(v)), row.pastDays, row.days.map(([d]) => d)], [[0, 0, 0], 21, [TODAY, FOR, dayOf(2)]]);
  const [rain, east, north] = row.days[1][1];
  near(rain, Math.log(13)); near(east, 10); near(north, 0);
  near(airOf("K", hourly(0, 10, 180), TODAY).days[0][1][2], 10);
  const thin = hourly(0, 5, 0);
  for (let i = 0; i < 3; i++) thin.hourly.wind_speed_10m[21 * 24 + i] = null;
  assert.deepEqual(airOf("K", thin, TODAY).days.map(([d]) => d), [FOR, dayOf(2)]);
  assert.deepEqual(airOf("K", {}, TODAY), { id: "K", days: [], past: null, pastDays: 0 });
});

const kept = (over: Partial<AirKept> = {}, ...a: Parameters<typeof hourly>): AirKept => ({ rows: [airOf("KNYC", hourly(...(a.length ? a : ([0.5, 10, 270] as Parameters<typeof hourly>))), TODAY)], readAt: AT, off: null, ...over });
const city = { station: "KNYC", kind: "low" as const, spread: 2, readAt: AT, voices: { n: 21, logGap: Math.log(2.5), apart: [0, 0, 0] } };
const ladder = [{ ticker: "A", strike: { type: "less", floor: null, cap: 58 } }, { ticker: "B", strike: { type: "between", floor: 58, cap: 59 } }, { ticker: "C", strike: { type: "greater", floor: 59, cap: null } }];
const day = { day: FOR, center: 58.5, models: [59, 57, 58], rows: ladder };

test("the joint chance is the stored rule with its centre and spread moved by the frozen figures", () => {
  const j = jointShadow(city, day, kept(), now), b = wxJoint.b.KNYC, v = voicesOf(day.models);
  const move = b[0] * v.apart[0] + b[1] * v.apart[1] + b[2] * Math.log(13) + b[3] * 10;
  const [centre, spread] = [58.5 + 2 * Math.max(-1.5, move), 2 * Math.exp(wxJoint.width.low * (v.logGap - Math.log(2.5)))];
  near(j.centre!, centre, 5e-4); near(j.spread!, spread, 5e-5);
  for (const r of ladder) near(j.rows.get(r.ticker)!, bucketChance(r.strike, [centre], spread)!, 1e-6);
  near([...j.rows.values()].reduce((a, x) => a + x, 0), 1, 3e-6);
  assert.equal(jointShadow(city, day, kept({}, 0.5, 400, 90), now).centre, 58.5 - 3, "held at one and a half spreads");
  assert.equal(jointShadow(city, day, kept({}, 0, 400, 180), now).centre, 58.5 + 3);
  assert.deepEqual(jointFields(j, "none"), { oursJoint: null, oursJointWhy: "no range", jointV: "wx-joint-v1" });
  assert.equal(jointFields(j, "A").oursJoint, j.rows.get("A"));
});

test("the joint chance is silent, with its reason, whenever an input is missing, late or old", () => {
  const why = (c: object, d: object, k: AirKept, at = now) => {
    const j = jointShadow({ ...city, ...c }, { ...day, ...d }, k, at);
    assert.equal(j.rows.size, 0);
    return j.why;
  };
  assert.equal(why({ station: "KDEN" }, {}, kept()), "no figures for this station");
  assert.equal(why({ spread: null }, {}, kept()), "no station correction");
  assert.equal(why({ voices: { ...city.voices, n: 9 } }, {}, kept()), "the correction rests on under 10 days");
  assert.equal(why({}, { models: [1, 2] }, kept()), "not all three models answered");
  assert.equal(why({}, {}, kept({ off: "reader off" })), "reader off");
  assert.equal(why({}, {}, kept(), now - 1), "board read after the write");
  assert.equal(why({ readAt: "2026-06-10T14:00:00Z" }, {}, kept(), now - 1), "rain and wind read after the write");
  assert.equal(why({}, {}, kept(), now + 18 * 3600_000 + 1), "rain and wind read over 18 hours before the write");
  assert.equal(why({}, { day: dayOf(5) }, kept()), "no rain and wind forecast for the day");
  assert.equal(why({}, {}, kept({}, 0, 1, 0, 9)), "rain and wind known on under 10 past days");
  assert.equal(why({}, {}, kept({ readAt: null })), "rain and wind read after the write");
});

function kvDb(seed: Record<string, unknown> = {}) {
  const kv = new Map(Object.entries(seed));
  const sql = (async (s: TemplateStringsArray, ...v: unknown[]) => {
    const text = s.join("?");
    if (/^\s*select key, value from kv/.test(text)) return v.filter((k) => kv.has(String(k))).map((k) => ({ key: k, value: kv.get(String(k)) }));
    if (/^\s*select /.test(text)) return kv.has(String(v[0])) ? [{ key: v[0], value: kv.get(String(v[0])) }] : [];
    if (/insert into kv/.test(text)) kv.set(String(v[0]), JSON.parse(String(v[1])));
    return [];
  }) as unknown as Sql;
  return { sql, kv };
}

test("the reader asks nothing while off; on, one request a station every six hours; a refusal stops it for a day", async () => {
  const asked: string[] = [];
  let status = 200;
  const net = (async (url: unknown) => {
    asked.push(String(url));
    return new Response(status === 200 ? JSON.stringify(hourly(0, 5, 0)) : "no", { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const { sql, kv } = kvDb();
  assert.equal(await airDue(sql, now), true, "the marker is written once");
  await warmAir(sql, { fetch: net, now });
  assert.deepEqual([asked.length, await airDue(sql, now + 3600_000), (await storedAir(sql)).off], [0, false, "rain and wind reader off until the dry read and mode=algo6-air-on"]);
  const dry = await airDry(sql, { fetch: net, now });
  assert.deepEqual([dry.ok, asked.length, kv.has(wxJoint.triedKey)], [true, AIR_STATIONS.length, false]);
  assert.ok(asked.every((u) => new URL(u).host === AIR_HOST));
  await setAirMode(sql, true, now);
  assert.equal(await airDue(sql, now + 60_000), true, "due at once when switched on");
  asked.length = 0;
  await warmAir(sql, { fetch: net, now: now + 60_000 });
  assert.equal(asked.length, AIR_STATIONS.length);
  assert.equal(await airDue(sql, now + 5 * 3600_000), false);
  assert.equal(await airDue(sql, now + 7 * 3600_000), true);
  kv.set("weather-board-inputs", { cool: { [AIR_HOST]: now + 8 * 3600_000 } });
  assert.equal(await airDue(sql, now + 7 * 3600_000), false, "the board is leaving the host alone");
  kv.delete("weather-board-inputs");
  status = 429;
  asked.length = 0;
  const refused = await airDry(sql, { fetch: net, now });
  assert.deepEqual([refused.ok, "refused" in refused && refused.refused, asked.length], [false, 429, 1], "nothing is asked after a refusal");
});

test("the reader's stations are the board's own, and the write and the routes are wired", () => {
  const board = [...src("../weather.functions.ts").matchAll(/^ {2}\["KX\w+", ([-\d.]+), ([-\d.]+), "(?:high|low)", "[^"]+", "(\w+)", (\d)\],/gm)].map((m) => [m[3], Number(m[1]), Number(m[2]), Number(m[4])]);
  assert.deepEqual(AIR_STATIONS.map((s) => [...s]), board);
  assert.deepEqual(Object.keys(wxJoint.b).sort(), board.map((s) => s[0]).sort());
  assert.ok(airUrl(1, 2, 5).includes("timezone=Etc%2FGMT%2B5") && airUrl(1, 2, 5).includes("wind_speed_unit=mph"));
  const ledger = code("../ledger.server.ts");
  for (const w of ["...jointFields(joint, row.ticker)", "...shapeFields(shape, row.ticker)"]) assert.equal(ledger.split(w).length, 2, w);
  for (const f of ["../weather.functions.ts", "../props.functions.ts"]) assert.doesNotMatch(code(f), /algo6|oursJoint|oursShape/, "the shown chance never reads a shadow");
  for (const f of ["./wx-joint.ts", "./props-shape.ts"]) assert.doesNotMatch(code(f), /crowd|quoted|\bask\b|\bbid\b/, "no price");
});

test("the short-night curve gives the study's own figures", () => {
  const cases = data("shape-fixture.json") as Array<{ stat: PropStat; h: number[]; chances: Array<[number, number]> }>;
  assert.ok(cases.length >= 20);
  // The bell curve (a mean of 0) uses the site's phi, good to about 1e-7.
  for (const c of cases) for (const [t, p] of c.chances) near(shapeChance(c.h, t, c.stat)!, p, 2e-7);
  assert.equal(shapeChance([5, 6], 5, "rec"), null);
  near(gammaAbove(1, 2.5), Math.exp(-2.5), 1e-13); near(gammaAbove(3, 7), Math.exp(-7) * (1 + 7 + 24.5), 1e-13);
  near(countAtLeast(3, 3, 1), 1 - Math.exp(-3), 1e-13); near(countAtLeast(4, 8, 1), 1 - 0.5 ** 4, 1e-13);
});

test("both Props shadows speak only when the same games give the stored chance back", () => {
  const cal = { a: -0.19, b: 0.84 }, h = [40, 0, 71, 55, 18];
  const line = (week: number, ry: number) => ({ week, home: "AAA", away: "BBB", lines: [{ pid: "1", name: "Test Runner", team: "AAA", ry, ra: 10, recy: 0, rec: 0, tgt: 0 }] });
  const season = { games: h.map((v, i) => line(i + 1, v)) } as unknown as Parameters<typeof shapeChallenger>[1];
  const site = propChance(h, 50, PROP_INFO.rush.cv)!, ours = recalibrate(site, cal);
  const row = (over: object) => [{ key: "2026-06-11|AAABBB", rows: [{ player: "Test Runner", stat: "rush" as const, threshold: 50, ours, ticker: "T", ...over }] }];
  const said = shapeFields(shapeChallenger(row({}), season, cal), "T") as Record<string, number>;
  near(said.oursShape, recalibrate(shapeChance(h, 50, "rush")!, propsShape.line), 1e-6); near(said.oursLine, recalibrate(site, propsShape.plain), 1e-6);
  const why = (over: object) => (shapeFields(shapeChallenger(row(over), season, cal), "T") as Record<string, unknown>).oursShapeWhy;
  assert.deepEqual([why({ ours: null }), why({ ours: ours + 1e-4 }), why({ player: "Someone Else" })], ["no own chance", "the season record no longer gives the stored chance", "the season record no longer gives the stored chance"]);
  assert.equal(shapeFields(new Map(), "T").oursShapeWhy, "the shape step failed this run");
});
