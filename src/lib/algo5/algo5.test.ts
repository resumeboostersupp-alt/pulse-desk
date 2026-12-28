// algo5 (the learning engine, round 5 of 175, 2026-12-28): which stored input is missing where we miss (register
// 2026-12-28-algo5-missing-input-nightly-read) and the stock BUY forward records in the watch (2026-12-28-algo5-stock-
// records-watch-read). An in-memory Postgres; no network; clocks injected.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { setAlgoEngine } from "../algo1/engine.server.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { runAlgoNightly } from "../algo2/nightly.server.ts";
import type { GameRec, Line } from "../nfl-model.ts";
import { algo5Check, algo5Dry, algo5Store } from "./engine.server.ts";
import { degreesOf, missingInputs, nightCells, propsInputs, propsUnits, PROPS_INPUTS, shuffleTest, WEATHER_INPUTS, weatherInputs, weatherUnits, type MissRow, type Reading, type Season } from "./missing.ts";
import { algo5Params, heldInputs, missRule, SERIES_READING, stockRecords, stockWatch, wxChallengers } from "./params.ts";
import { milestone, selfNotes5 } from "./self.ts";
import { missesFrom, voicesOf } from "../bp11/correction.ts";
import { designOf } from "../bp7/sequential.ts";
import { bucketChance } from "../events.ts";
import { wxFields, wxShadow } from "./weather-shadow.ts";
import { settledSession, watchStocks, type StockRow } from "./stocks.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const register = () => new Map((JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, unknown> & { id: string }> }).entries.map((e) => [e.id, e]));

// ------------------------------------------------------------------------------------------------- the inputs
const line = (name: string, team: string, x: Partial<Line> = {}): Line => ({ pid: `p-${name}`, name, team, ra: 0, ry: 0, rtd: 0, tgt: 5, rec: 4, recy: 40, rectd: 0, ...x });
const game = (week: number, away: string, home: string, kickoff: string, lines: Line[], indoor = false): GameRec => ({ id: `${week}-${away}`, week, away, home, kickoff, date: kickoff.slice(0, 10), homePts: 20, awayPts: 17, total: null, homeSpread: null, indoor, lines });
const SEASON: Season = {
  pos: { "p-Al Receiver": "WR", "p-Bo Catcher": "WR", "p-Cy Tight": "TE" },
  games: [
    game(1, "LAR", "SEA", "2026-09-13T17:00:00.000Z", [line("Al Receiver", "LAR", { recy: 60 }), line("Bo Catcher", "SEA", { recy: 100 })]),
    game(2, "SEA", "DEN", "2026-09-20T17:00:00.000Z", [line("Bo Catcher", "SEA", { recy: 20 }), line("Dee Wide", "DEN", { recy: 80 })]),
    game(3, "NYG", "SEA", "2026-09-27T17:00:00.000Z", [line("Ed Slot", "NYG", { recy: 30 })]),
    game(3, "LAR", "DAL", "2026-09-28T00:20:00.000Z", [line("Al Receiver", "LAR", { recy: 10 })]),
    // The game itself, played: its own box score must never reach its inputs.
    game(4, "LAR", "SEA", "2026-10-02T00:15:00.000Z", [line("Al Receiver", "LAR", { recy: 999, tgt: 99 })], true),
  ],
};
const T4 = "KXNFLRECYDS-26OCT01LASEA-LAARECEIVER1-50";

test("a Props input is read from games known 18 hours after kickoff, never from the game itself or a later one", () => {
  const p = propsInputs(SEASON, { t: T4, made: "2026-09-30T00:10:00.000Z", label: "Al Receiver 50+ recyds" })!;
  assert.equal(p.team, "LAR");
  assert.equal(p.stat, "receiving yards");
  assert.equal(p.x["own rest days"], 4);
  assert.equal(p.x["opponent's rest days"], 4);
  assert.equal(p.x.home, 0);
  assert.equal(p.x["roofed stadium"], 1);
  assert.equal(p.x["opponent's plays"], 5, "carries plus targets run against the opponent, a game");
  assert.ok(Math.abs((p.x["opponent allowed by position"] as number) - 60 / 3 / ((60 + 100 + 20 + 0 + 0 + 0 + 10 + 0) / 8)) < 1e-9);
  // Twelve hours after the Sunday-night kickoff that game is not known yet; the afternoon ones are.
  const early = propsInputs(SEASON, { t: T4, made: "2026-09-28T12:20:00.000Z", label: "Al Receiver 50+ recyds" })!;
  assert.equal(early.x["own rest days"], 18, "the newest known game is week 1's");
  assert.equal(propsInputs(SEASON, { t: T4.replace("26OCT01", "26NOV01"), made: "2026-09-30T00:10:00.000Z", label: "x 5+ rec" }), null, "no such game");
  assert.equal(propsInputs(SEASON, { t: T4.replace("RECYDS", "PASSYDS"), made: "2026-09-30T00:10:00.000Z", label: "x 5+" }), null, "a stat with no chance of ours");
});

test("a Weather input uses readings two or more days old at the write", () => {
  const days = new Map<string, Reading>();
  for (let n = 0; n < 40; n++) days.set(iso(Date.parse("2026-11-01T00:00:00Z") + n * DAY).slice(0, 10), { high: 50 + (n % 2) * 4, low: 30, precip: 0.1 });
  const at = (m: Map<string, Reading>) => weatherInputs(m, "high", "2026-11-30T00:08:00.000Z", Date.parse("2026-12-01T00:00:00Z"));
  const x = at(days);
  assert.deepEqual(Object.keys(x), [...WEATHER_INPUTS]);
  assert.ok(Math.abs((x["rain over 14 days"] as number) - 0.1) < 1e-9);
  assert.equal(x["the week's day-to-day swing"], 4);
  const later = new Map(days);
  for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) later.set(d, { high: 99, low: 99, precip: 9 });
  assert.deepEqual(at(later), x, "yesterday, today and the day itself are not known at the write");
  days.set("2026-11-28", { high: 90, low: 30, precip: 5 });
  assert.notDeepEqual(at(days), x, "two days old is");
  assert.equal(weatherInputs(new Map(), "high", "2026-11-30T00:08:00.000Z", 0)["rain over 14 days"], null);
});

// ------------------------------------------------------------------------------------------------- the misses
const row = (t: string, day: string, o: number, y: number, label: string, x: Partial<MissRow> = {}): MissRow => ({ t, p: 0.5, o, y, day, hl: 30, hour: 0, g: t.startsWith("KXNFL") ? "Props" : "Weather", made: iso(Date.parse(`${day}T00:08:00Z`) - 2 * DAY), label, ...x });

test("a Weather miss is signed: plus means warmer than we said", () => {
  assert.deepEqual(degreesOf("40° or below"), { mid: 40, end: -1 });
  assert.deepEqual(degreesOf("41° to 42°"), { mid: 41.5, end: 0 });
  assert.deepEqual(degreesOf("47° or above"), { mid: 47, end: 1 });
  assert.equal(degreesOf("no number"), null);
  const board = (won: number) => ["40° or below", "41° to 42°", "43° to 44°", "45° or above"].map((l, i) => row(`KXHIGHCHI-26NOV20-B${i}`, "2026-11-20", [0.2, 0.4, 0.3, 0.1][i], i === won ? 1 : 0, l));
  const miss = (won: number) => weatherUnits(board(won), new Map())[0].miss;
  assert.ok(miss(3) > 0 && miss(2) > 0 && miss(1) < 0 && miss(0) < 0, `${[0, 1, 2, 3].map(miss)}`);
});

test("a Props unit is a team-game and stat, and its miss is the mean of what happened minus our chance", () => {
  const rs = [row(T4, "2026-10-03", 0.4, 1, "Al Receiver 50+ recyds"), row(T4.replace("-50", "-70"), "2026-10-03", 0.2, 0, "Al Receiver 70+ recyds")];
  const [u, ...rest] = propsUnits(rs, SEASON);
  assert.equal(rest.length, 0);
  assert.ok(Math.abs(u.miss - 0.2) < 1e-9);
  assert.deepEqual(Object.keys(u.x), [...PROPS_INPUTS]);
});

test("the shuffles move whole blocks: a tie that lives in the blocks is not counted unit by unit", () => {
  const rnd = (() => {
    let s = 7;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  })();
  const real = Array.from({ length: 30 }, (_, b) => Array.from({ length: 4 }, (_, i) => ({ block: `d${b}`, slot: `s${i}`, v: b, miss: b / 30 + 0.2 * rnd() }))).flat();
  assert.equal(shuffleTest(real, "a", 499).asStrong, 0);
  assert.deepEqual(shuffleTest(real, "a", 499), shuffleTest(real, "a", 499), "the same night gives the same answer");
  // Six blocks of 20 units, each block with one shared input and one shared miss that have nothing to do with each other.
  const shared = [3, 1, 2, 6, 5, 4];
  const few = shared.flatMap((v, b) => Array.from({ length: 20 }, (_, i) => ({ block: `d${b}`, slot: `s${i}`, v, miss: b + 0.001 * rnd() })));
  assert.ok(shuffleTest(few, "b", 499).p > 0.05, "120 units, but only six independent blocks");
});

const days60 = Array.from({ length: 60 }, (_, i) => iso(Date.parse("2026-10-01T00:00:00Z") + i * DAY).slice(0, 10));
/** Sixty station-days whose swing in the week before drives how warm the day came out against our chance. */
function weatherBoard(tied: boolean) {
  const store = new Map<string, Map<string, Reading>>();
  const rows: MissRow[] = [];
  Object.entries(SERIES_READING).slice(0, 2).forEach(([series, { station, kind }], s) => {
    const days = new Map<string, Reading>();
    for (let i = -30; i < 60; i++) days.set(iso(Date.parse("2026-10-01T00:00:00Z") + i * DAY).slice(0, 10), { high: 50 + ((i * 7919) % 5) * (1 + ((i + 90) % 23)), low: 30, precip: ((i + 40) * 31) % 7 });
    store.set(station, days);
    days60.forEach((day, i) => {
      const made = iso(Date.parse(`${day}T00:08:00Z`) - DAY);
      const swing = weatherInputs(days, kind, made, Date.parse(`${day}T00:00:00Z`))["the week's day-to-day swing"] as number;
      const warm = tied ? swing > 45 : (i * 13 + s) % 2 === 0;
      const seg = `26${["OCT", "NOV"][Number(day.slice(5, 7)) - 10]}${day.slice(8)}`;
      rows.push(row(`${series}-${seg}-T1`, day, 0.5, warm ? 0 : 1, "50° or below", { made }), row(`${series}-${seg}-T2`, day, 0.5, warm ? 1 : 0, "51° or above", { made }));
    });
  });
  return { rows, store };
}

test("an input is asked for only when it separates the misses after the correction; the store holds names and counts only", () => {
  const night = "2026-12-02";
  const run = (tied: boolean) => {
    const { rows, store } = weatherBoard(tied);
    return missingInputs({ night, rows, weaknesses: [{ kind: "gap", key: "Weather|lead|24-48" }, { kind: "gap", key: "Weather|price|0-0.1" }], season: { pos: {}, games: [] }, store });
  };
  const yes = run(true);
  assert.ok(yes.pairs.some((p) => p.asked && p.input === "the week's day-to-day swing"), JSON.stringify(yes.pairs));
  assert.ok(!run(false).pairs.some((p) => p.asked), "misses with no tie to any input ask for nothing");
  for (const p of yes.pairs) assert.deepEqual(Object.keys(p).sort(), ["asStrong", "asked", "cell", "days", "input", "units"], "no size, direction or p leaves");
  assert.ok(yes.pairs.filter((p) => p.cell === "Props").every((p) => p.asStrong === null && !p.asked), "a thin pair is never read");
  // The same rows a night earlier than the last due day: a row due after the night is never used.
  const { rows, store } = weatherBoard(true);
  const cut = missingInputs({ night: "2026-10-05", rows, weaknesses: [], season: { pos: {}, games: [] }, store });
  assert.ok(cut.pairs.every((p) => p.days <= 5));
});

test("the cells come from the weakness list without the price ones, and an input a forward challenger reads is left out", () => {
  const w = ["Props|price|0-0.1", "Props|sub|receptions", "Economy|sub|x", "Weather|hour|0-6", "Props|side|within 0.12"].map((key) => ({ kind: "gap", key }));
  assert.deepEqual(nightCells([...w, { kind: "drift", key: "Props|lead|0-6" }]).map((c) => `${c.group}|${c.dim}|${c.cell}`), ["Props|sub|receptions", "Weather|hour|0-6", "Props|all|all", "Weather|all|all"]);
  assert.equal(nightCells(Array.from({ length: 20 }, (_, i) => ({ kind: "gap", key: `Props|sub|s${i}` }))).length, missRule.maxCells);
  const [h] = heldInputs;
  assert.ok(register().has(h.registerId) && (PROPS_INPUTS as readonly string[]).includes(h.input));
  const at = (day: string) => missingInputs({ night: "2026-12-20", rows: [row(T4, day, 0.4, 1, "Al Receiver 50+ recyds", { made: "2026-09-30T00:10:00.000Z" })], weaknesses: [], season: SEASON, store: new Map() }).pairs.find((p) => p.cell === "Props" && p.input === h.input)!.units;
  assert.equal(at("2026-12-07"), 1);
  assert.equal(at(h.from), 0);
});

// ------------------------------------------------------------------------------------------------- the stock records
const stock = (kind: string, slot: string, names: number | null = 100, graded = false): StockRow => ({ kind, slot, names, graded });
const one = (rows: StockRow[], now: string, kind = "signals1-day") => watchStocks(rows, Date.parse(now)).find((x) => x.kind === kind)!;

test("a stock record is silent only when the newest session closed 30 hours ago has no row; holidays and weekends are no gap", () => {
  assert.equal(settledSession(Date.parse("2026-12-28T01:00:00Z")), "2026-12-24", "Christmas and the weekend are not sessions");
  assert.equal(settledSession(Date.parse("2026-12-30T02:59:00Z")), "2026-12-24");
  assert.equal(settledSession(Date.parse("2026-12-30T03:01:00Z")), "2026-12-28");
  const rows = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"].map((d) => stock("signals1-day", d));
  assert.deepEqual(one(rows, "2026-12-28T01:00:00Z").flags, []);
  assert.deepEqual(one(rows, "2026-12-30T03:01:00Z").flags, ["writer silent"]);
  assert.deepEqual(one([...rows, stock("signals1-day", "2026-12-29")], "2026-12-31T12:00:00Z").missed, ["2026-12-28"]);
  assert.deepEqual(one([...rows, stock("signals1-day", "2026-12-29")], "2026-12-31T12:00:00Z").flags, ["gap"]);
});

test("a jump in names needs five sessions before it; a month record waits for the month's end; a waiting record is no flag", () => {
  const ds = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
  const now = "2026-12-23T02:30:00Z";
  assert.deepEqual(one([...ds.map((d) => stock("signals1-day", d)), stock("signals1-day", "2026-12-21", 301)], now).flags, ["names jump"]);
  assert.deepEqual(one([...ds.map((d) => stock("signals1-day", d)), stock("signals1-day", "2026-12-21", 300)], now).flags, []);
  assert.deepEqual(one([...ds.slice(1).map((d) => stock("signals1-day", d)), stock("signals1-day", "2026-12-21", 900)], now).flags, [], "four before");
  const v = [stock("value1-month", "2026-12")];
  assert.deepEqual(one(v, "2027-01-20T00:00:00Z", "value1-month").flags, []);
  assert.deepEqual(one(v, "2027-02-03T00:00:00Z", "value1-month").flags, [], "January's grace");
  assert.deepEqual(one(v, "2027-02-07T00:00:00Z", "value1-month").flags, ["writer silent"]);
  assert.equal(one([], "2027-01-04T12:00:00Z", "buys1-strict-day").status, "waiting by rule");
  assert.deepEqual(one([], "2027-01-06T12:00:00Z", "buys1-strict-day").flags, ["writer silent"]);
});

// ------------------------------------------------------------------------------------------------- the two shadow challengers
const AT = Date.parse("2026-12-29T16:00:00Z");
const strikes = [{ ticker: "A", strike: { type: "less", floor: null, cap: 41 } }, { ticker: "B", strike: { type: "between", floor: 41, cap: 42 } }, { ticker: "C", strike: { type: "greater", floor: 42, cap: null } }];
const cityOf = (kind: "high" | "low", x: object = {}) => ({ kind, spread: 2, readAt: "2026-12-29T15:58:00.000Z", voices: { n: 20, logGap: Math.log(2.5), apart: [0.5, 0, -0.5] }, ...x });
const dayOf = (models: number[], x: object = {}) => ({ center: 41, models, rows: strikes, ...x });

test("wx-width-v1 widens on a day the models disagree more than usual and leaves the centre; wx-models-v1 moves only the centre", () => {
  const same = wxShadow(cityOf("high"), dayOf([41.5, 41, 40.5]), AT);
  assert.equal(same.centreModels, 41, "each model as far from the mean as usual: no move");
  // Two degrees between highest and lowest is ln(2.5), the usual gap: the stored chance itself comes back.
  const usual = wxShadow(cityOf("high"), dayOf([42, 41, 40]), AT);
  assert.equal(usual.spreadWidth, 2);
  assert.ok(Math.abs(usual.rows.get("B")!.oursWidth - (bucketChance(strikes[1].strike, [41], 2) as number)) < 1e-6);
  const wide = wxShadow(cityOf("high"), dayOf([45, 41, 37]), AT);
  const by = 2 * Math.exp(0.25 * (Math.log(8.5) - Math.log(2.5)));
  assert.ok(Math.abs((wide.spreadWidth as number) - by) < 1e-3);
  assert.ok(wide.rows.get("B")!.oursWidth < usual.rows.get("B")!.oursWidth);
  assert.ok((wxShadow(cityOf("low"), dayOf([45, 41, 37]), AT).spreadWidth as number) < by, "the low's own, smaller coefficient");
  // GFS 4 F above the mean against its usual 0.5, ECMWF at the mean as usual: -0.04153 x 3.5 spreads of 2 F.
  assert.ok(Math.abs((wide.centreModels as number) - (41 - 0.04153 * 3.5 * 2)) < 1e-3);
  assert.equal(wxShadow(cityOf("high"), dayOf([41, 81, 41]), AT).centreModels, 41 - 1.5 * 2, "held to 1.5 spreads");
  assert.equal(wxShadow(cityOf("high"), dayOf([41, 1, 41]), AT).centreModels, 41 + 1.5 * 2, "on both sides");
  const usually = wxShadow(cityOf("high", { voices: { n: 20, logGap: 1, apart: [1, -2, 1] } }), dayOf([42, 39, 42]), AT);
  assert.equal(usually.centreModels, 41, "ECMWF 2 F under the mean, as it usually is: no move");
  const sum = [...wide.rows.values()].reduce((a, r) => [a[0] + r.oursWidth, a[1] + r.oursModels], [0, 0]);
  assert.ok(sum.every((v) => Math.abs(v - 1) < 1e-5), "the ranges still add to one");
});

test("a shadow row that cannot speak says why, and never uses a board read after the write", () => {
  const why = (c: object, d: object = {}) => wxFields(wxShadow(cityOf("high", c), dayOf([42, 41, 40], d), AT), "B").oursWidthWhy;
  assert.equal(why({}), undefined);
  assert.equal(why({ readAt: "2026-12-29T16:01:00.000Z" }), "board read after the write");
  assert.equal(why({ spread: null }), "no station correction");
  assert.match(String(why({ voices: null })), /no record of the three models/);
  assert.match(String(why({ voices: { n: 9, logGap: 1, apart: [0, 0, 0] } })), /under 10 days/);
  assert.equal(why({}, { models: [41, 42] }), "not all three models answered");
  const f = wxFields(wxShadow(cityOf("high"), dayOf([42, 41, 40]), AT), "NOPE");
  assert.deepEqual([f.oursWidth, f.oursModels, f.widthV, f.modelsV], [null, null, "wx-width-v1", "wx-models-v1"]);
});

test("the models' own record covers exactly the days the correction counts", () => {
  const time = ["2026-12-20", "2026-12-21", "2026-12-22"].flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`));
  const col = (v: number) => time.map((t) => v + (t.startsWith("2026-12-21") ? v / 10 : 0));
  const runs = { hourly: { time, temperature_2m_previous_day1_a: col(30), temperature_2m_previous_day1_b: col(33), temperature_2m_previous_day1_c: col(36) } };
  const read = (d: string) => [d, { high: 40, low: 30, source: "cli" as const }] as const;
  const m = missesFrom(runs, ["a", "b", "c"], new Map([read("2026-12-20"), read("2026-12-22")]), "high", "2026-12-22");
  assert.equal(m.misses.length, 1, "a day with no reading and the running day are left out");
  assert.deepEqual(m.voices, { n: 1, ...voicesOf([30, 33, 36]) });
  assert.equal(missesFrom(runs, ["a", "b", "c"], new Map(), "high", "2026-12-22").voices, null);
});

test("the shadow coefficients are the census's own fit and the entries'; both are fenced and written on the Weather rows", () => {
  const by = register();
  const fit = JSON.parse(src("../../../research/algo5/weather-score.json")) as Record<string, { fitted: Record<string, number | number[]> }>;
  assert.deepEqual(fit["model disagreement (width)"].fitted, wxChallengers.width.b);
  assert.deepEqual(fit["which model"].fitted, wxChallengers.models.b);
  for (const [field, c] of [["oursWidth", wxChallengers.width], ["oursModels", wxChallengers.models]] as const) {
    const e = by.get(c.registerId)!;
    assert.ok(String(e.rule).startsWith(c.version));
    for (const n of Object.values(c.b).flat()) assert.ok(String(e.rule).includes(String(Math.abs(n))), `${c.version} ${n}`);
    const f = JUDGE_FENCE.find((x) => x.field === field);
    assert.equal(f?.registerId, c.registerId);
    assert.equal(f?.judgeOn, designOf(e as never).checkpoints.at(-1)!.date);
  }
  assert.match(code("../ledger.server.ts"), /const shadow = wxShadow\(city, forecast, writeAt\);[\s\S]*?\.\.\.wxFields\(shadow, row\.ticker\)/);
});

// ------------------------------------------------------------------------------------------------- words, register, store
test("the milestone states no result: it counts, and after a judge date it points at the entry", () => {
  const f = [{ registerId: "a", judgeOn: "2027-01-10" }, { registerId: "a", judgeOn: "2027-01-10" }, { registerId: "b", judgeOn: "2027-03-01" }];
  assert.match(milestone(f, "2027-01-01").words, /none is judged yet \(2 running, the first last-date is 2027-01-10\)/);
  assert.match(milestone(f, "2027-01-11").words, /1 of 2 registered challengers are past .*read each entry's verdict.*1 still running/);
  assert.match(milestone(f, "2027-04-01").words, /2 of 2 .*this line judges none$/);
  const notes = selfNotes5({ missing: { registerId: "r", version: "v", shuffles: 1999, unread: {}, pairs: [{ cell: "Weather", input: "x", units: 50, days: 9, asStrong: 0, asked: true }] }, unread: ["station days: no table"], stocks: [], milestone: milestone(JUDGE_FENCE, "2026-12-28") });
  assert.match(notes[0].look, /Weather: ask for "x"/);
  assert.ok(notes.some((n) => /did not answer/.test(n.look)));
  assert.doesNotMatch(JSON.stringify(notes), /undefined|NaN|Infinity|null/);
});

test("the fixed figures match their register entries", () => {
  const by = register();
  const m = by.get(missRule.registerId)!;
  for (const w of ["at most 8", "last 60 due days", "18 hours after kickoff", "two or more days old", "1,999", "40 or more units on 8 or more due days", "at most 0.05", "sub, lead or hour"]) assert.ok(String(m.rule).includes(w), w);
  assert.deepEqual([missRule.maxCells, missRule.dueDays, missRule.gameKnownHours, missRule.readingAgeDays, missRule.shuffles, missRule.minUnits, missRule.minDays, missRule.bar], [8, 60, 18, 2, 1999, 40, 8, 0.05]);
  const s = by.get(stockWatch.registerId)!;
  assert.equal(String(s.records).replace(/\.$/, ""), stockRecords.map((r) => r.kind).join(", "));
  for (const w of ["30 hours", "5 days into the next", "more than 3 times", "ten before", "at least 5 before"]) assert.ok(String(s.flags).includes(w) || String(s.describes).includes(w), w);
  for (const r of stockRecords) assert.ok(JSON.stringify(by.get(r.registerId) ?? "").includes(r.lookBy), `${r.kind}: ${r.lookBy}`);
  assert.ok(by.has(algo5Params.censusId) && algo5Params.registerCount <= by.size);
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    ${["0355_algo1_engine", "0356_algo2_rule", "0357_algo3_skeptic", "0118_climate_reports", "0358_e2e12_climate_acis"].map((f) => src(`../../../migrations/${f}.sql`)).join("\n")}`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("the night stores the algo5 block once beside the others; the dry route writes nothing; no return or challenger is selected", async () => {
  const sql = await memoryDb();
  const TODAY = Math.floor(Date.now() / DAY) * DAY;
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values
    ('crowd', 'KXHIGHCHI-26NOV20-T1', 'a', ${iso(TODAY - 3 * DAY)}::timestamptz, ${iso(TODAY - DAY)}::timestamptz, 0.4, ${JSON.stringify({ group: "Weather", ours: 0.3, hoursLeft: 40, label: "40° or below" })}::jsonb, ${iso(TODAY - H)}::timestamptz, true),
    ('signals1-day', 'stocks', '2026-12-24', ${iso(TODAY - 3 * DAY)}::timestamptz, ${iso(TODAY + DAY)}::timestamptz, 2395, '{"n":2395}'::jsonb, null, null)`;
  await sql`insert into climate_reports (station, day, source, high, low, precip, final) values ('KMDW', ${iso(TODAY - 5 * DAY).slice(0, 10)}::date, 'ncei', 41, 30, 0.2, true)`;
  await sql`insert into climate_acis (station, day, high, low, precip, precip_trace) values ('KMDW', ${iso(TODAY - 5 * DAY).slice(0, 10)}::date, 99, 99, 9, false)`;
  await setAlgoEngine(sql, true, TODAY);
  const at = TODAY + 40 * 60_000;
  const { readStations } = await import("./engine.server.ts");
  assert.deepEqual((await readStations(sql, "2026-01-01")).get("KMDW")?.get(iso(TODAY - 5 * DAY).slice(0, 10)), { high: 41, low: 30, precip: 0.2 }, "the official day wins over ACIS");
  const dry = await algo5Dry(sql, at);
  assert.equal(dry.wrote, false);
  assert.equal(dry.scored, 1);
  assert.deepEqual(dry.unread, []);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_nightly`)[0].n, 0);
  assert.equal((await algo5Store(sql, at)).wrote, false, "no engine night yet");
  const note = await runAlgoNightly(sql, at);
  assert.match(note, /algo5: 0 inputs asked for of 10 pairs, \d stock records flagged/, note);
  assert.match(await runAlgoNightly(sql, at + H), /done today/);
  assert.match((await algo5Store(sql, at + H)).note, /already stored/);
  await sql`update algo_nightly set summary = summary - 'algo5'`;
  assert.match(await runAlgoNightly(sql, at + 2 * H), /algo4 block stored; algo5: /, "a night that has everything but this block gets only this block");
  await sql`update algo_nightly set summary = summary - 'algo5'`;
  await sql.query("drop table climate_acis");
  assert.match(await runAlgoNightly(sql, at + 3 * H), /not read: station days/, "a store that fails is said, and the rest of the block stands");
  const chk = await algo5Check(sql, at);
  assert.equal(chk.nightsWithBlock.length, 1);
  assert.equal(chk.stocks.find((s) => s.kind === "signals1-day")?.names, 2395);
  const eng = [...code("./engine.server.ts").matchAll(/select [\s\S]*?`/g)].map((m) => m[0]).join("\n");
  assert.ok(eng.length > 500);
  assert.doesNotMatch(eng, /\bhit\b|outcome/, "no grade is selected here");
  assert.deepEqual([...new Set(eng.match(/ours[A-Z]\w*/g))].sort(), ["oursModels", "oursWidth", "oursWidthWhy"], "a challenger's field is only counted, in the check route");
  assert.deepEqual(chk.shadow, []);
  const jobs = code("../../routes/api/jobs.ts");
  const block = jobs.slice(jobs.indexOf('modeArg === "algo5-dry"'), jobs.indexOf('modeArg === "algo5-dry"') + 900);
  assert.match(block, /tickWindowOpen\(new Date\(\)\)\) return Response\.json\(\{ ok: false, note: "outside the database window" \}, \{ status: 409 \}\)/);
  assert.doesNotMatch(jobs, /algo5Store/, "the routes never write");
});
