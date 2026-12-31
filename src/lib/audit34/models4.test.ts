// audit34: the two readings models4 left without a program. All rows are made up. Two programs agree, each planted mistake is
// named, nothing is scored while an open test holds the contracts, and a scored answer is never scored again.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Entry } from "../algo10/calendar.ts";
import type { Sql } from "../db.ts";
import { migratedDb } from "../test-pglite.ts";
import { heldBy, HOLDERS, sortOf, type Sort } from "./held.ts";
import { logisticSlope, middle, propCases, propCell, propsA, propsDay, trailA, trailDay, trailUnits, trendOf, type PropRow, type TrailRow } from "./models4.ts";
import { parts, propsB, RIGHT, trailB, type Rules } from "./models4-b.ts";
import { models4Read } from "./models4.server.ts";

const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const dice = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const DAYS = ["2026-12-25", "2026-12-27", "2026-12-28", "2027-01-01", "2027-01-03", "2027-01-04", "2027-01-10"];

function props(seed: number, n = 400): PropRow[] {
  const d = dice(seed), out: PropRow[] = [];
  for (let i = 0; i < n; i++) {
    const truth = 0.05 + 0.9 * d(), day = DAYS[i % DAYS.length]!, hit = d() < truth, t = `${["KXNFLREC", "KXNFLRECYDS", "KXNFLRSHYDS"][i % 3]}-X${i}`;
    const row: PropRow = { subject: t, made: `${day.slice(0, 8)}${String(Number(day.slice(8)) - 1).padStart(2, "0")}T15:00:00.000Z`.replace("-00T", "-01T"), due: `${day}T21:00:00.000Z`, settled: true, hit, quoted: Math.min(0.97, Math.max(0.03, truth + 0.1 * (d() - 0.5))), ours: Math.min(1, Math.max(0, truth + 0.3 * (d() - 0.5))), throughWeek: 15, seasonMissing: i % 11 === 0 ? "1" : "0" };
    out.push(row);
    // A later row of the same contract, with another chance: never read.
    if (i % 4 === 0) out.push({ ...row, made: `${day}T20:00:00.000Z`, ours: d(), quoted: 0.5 });
  }
  return out;
}
const iso = (t: number) => new Date(t).toISOString();
function trails(seed: number, dates = 20, pull = 0): TrailRow[] {
  const d = dice(seed), out: TrailRow[] = [];
  for (let k = 0; k < dates; k++) for (const place of ["Austin", "Denver", "New York City"]) {
    const day = iso(Date.parse("2026-12-30") + k * 864e5).slice(0, 10), start = Date.parse(day) - 18 * 36e5, read = Date.parse(day) + 30 * 6e4;
    const slope = 4 * (d() - 0.5), mid = 40 + Math.round(20 * d()), value = Math.round(mid + 0.5 + pull * slope + 3 * (d() - 0.5));
    const temps = Array.from({ length: 9 }, (_, i): [number, number] => [18 * 60 - 370 + 45 * i, 50 + slope * i * 0.75 + d()]);
    [`<${mid - 1}°`, `${mid - 1}° to ${mid}°`, `${mid + 1}-${mid + 2}°F`, `${mid + 3}° or above`].forEach((label, i) => out.push({ subject: `KXHIGH${place.slice(0, 3).toUpperCase()}-${day}-${i}`, made: iso(read + 9 * 6e4 + i), title: `${place} high, ${day}`, label, ours: [0.15, 0.4, 0.3, d() < 0.2 ? 0.01 : 0.15][i]!, settled: true, value, trail: { at: iso(read), dayStart: iso(start), temps } }));
    // Written at noon: not an about-00Z row.
    out.push({ ...out.at(-1)!, made: `${day}T12:00:00.000Z`, ours: 0.9 });
  }
  return out;
}

test("the prop reading: the cell, its day, and two programs that agree", () => {
  for (const seed of [1, 2, 3]) {
    const rows = props(seed), cell = propCell(rows), day = propsDay(cell), a = propsA(propCases(cell, day));
    assert.equal(day, "2027-01-12");
    assert.equal(a?.n, 400 - 37, "a row without a current record is no case, and a later row never stands in for it");
    assert.ok(a?.receptions.slope != null && a.receptions.slope > 0.3);
    assert.deepEqual(parts(a, propsB(rows, day)), []);
  }
  const rows = props(1), waits = rows.map((r) => (r.due.startsWith("2027-01-04") ? { ...r, settled: false, hit: null } : r));
  assert.equal(propsDay(propCell(waits)), "2027-02-15", "one unsettled game of week 17 and it is read on the last day");
  assert.equal(propsDay(propCell(rows.filter((r) => r.due < "2026-12-31"))), "2027-02-15");
  assert.equal(propsA([]), null);
  assert.equal(logisticSlope([0.1, 0.2], [1, 1]), null, "a slope needs both endings");
});

test("a mistake planted in either reading is named", () => {
  const rows = props(5), cell = propCell(rows), day = propsDay(cell), a = propsA(propCases(cell, day));
  const wrongProps: Array<Partial<Rules>> = [{ firstRowOnly: false }, { currentRecordOnly: false }, { groupByDay: false }, { receptionsPrefix: "KXNFLREC" }, { bands: 5 }];
  for (const w of wrongProps) assert.notDeepEqual(parts(a, propsB(rows, day, { ...RIGHT, ...w })), [], JSON.stringify(w));
  const wx = trails(5), t = trailA(trailUnits(wx).units, "2027-01-20");
  const wrongTrail: Array<Partial<Rules>> = [{ groupByDay: false }, { windowMin: 240 }, { openEnd: 0 }, { weighted: false }, { missIs: "centre less reading" }];
  for (const w of wrongTrail) assert.notDeepEqual(parts(t, trailB(wx, "2027-01-20", { ...RIGHT, ...w })), [], JSON.stringify(w));
  assert.deepEqual(parts({ n: 1 }, null), ["one has no answer"]);
});

test("the trail reading: the trend, the middle of a range, two programs, and a pull put in is found", () => {
  const trail = (temps: Array<[number, number]>) => ({ at: "2027-01-02T00:30:00.000Z", dayStart: "2027-01-01T06:00:00.000Z", temps });
  assert.ok(Math.abs(trendOf(trail([[800, 90], [930, 50], [990, 48], [1050, 46], [1111, 0]]))! + 2) < 1e-9, "two degrees an hour down; the report four hours old and the one after the read are not used");
  assert.equal(trendOf(trail([[800, 90], [990, 48], [1050, 46]])), null);
  assert.deepEqual(["47° to 48°", "52° or above", "40° or below", "<45°", "words"].map(middle), [47.5, 53, 39, 43, null]);
  for (const seed of [1, 2, 3]) {
    const rows = trails(seed, 20, 1.5), u = trailUnits(rows), a = trailA(u.units, "2027-01-20");
    assert.equal(a.units, 60);
    assert.ok(a.r! > 0.6 && a.t! > 4, JSON.stringify(a));
    assert.deepEqual(parts(a, trailB(rows, "2027-01-20")), []);
  }
  assert.ok(Math.abs(trailA(trailUnits(trails(9)).units, "2027-01-20").r!) < 0.45, "none put in");
  assert.equal(trailDay(trailUnits(trails(1, 20)).dates), "2027-01-20");
  assert.equal(trailDay(trailUnits(trails(1, 13)).dates), "2027-02-15");
});

test("who holds what: every named test is in the register, and the days that follow from it", () => {
  const ids = new Set(register.map((e) => e.id));
  assert.deepEqual([...new Set(Object.values(HOLDERS).flat())].filter((id) => !ids.has(id)), []);
  const all = (s: Sort) => heldBy(s, register, () => true).notBefore ?? "";
  assert.ok(all("props") >= "2028-02-17" && all("weather") >= "2028-01-09" && all("any") >= "2028-01-01" && all("coins") >= "2028-01-09");
  assert.deepEqual(heldBy("props", register, () => false).open, []);
  const football = heldBy("nfl", register, (id) => id === "2026-12-31-card8-nfl-before-start-forward");
  assert.deepEqual([football.notBefore, football.noDay], ["2031-02-21", []], "the last of its days, not the first");
  assert.deepEqual(heldBy("props", [{ id: "2027-05-01-new-props-idea-forward" }], () => true), { open: ["2027-05-01-new-props-idea-forward"], notBefore: null, noDay: ["2027-05-01-new-props-idea-forward"] }, "a later test holds its contracts too");
  assert.deepEqual(heldBy("nfl", [{ id: "2027-05-01-confluence-more-forward" }, { id: "2027-05-01-nfl-described-forward", passRule: "None: descriptive." }], () => true).open, [], "a name that only contains the letters, or a record nobody judges, holds nothing");
  assert.deepEqual([{ id: "KXNFLREC-26-A" }, { id: "KXNFLGAME-26-A" }, { id: "KXMLBGAME-27-A" }, { id: "KXHIGHNY-27" }, { id: "KXBTCD-27" }, { id: "KXNBAGAME-27" }, { id: "KXFED-27", subject: "Economics" }, { id: "123", event: "Will Bitcoin close above 90,000?" }].map(sortOf), ["props", "nfl", "mlb", "weather", "coins", "sports", "any", "coins"]);
});

const NOW = Date.parse("2028-03-01T12:00:00Z");
async function store(p: readonly PropRow[], w: readonly TrailRow[]): Promise<Sql> {
  const sql = (await migratedDb()) as unknown as Sql;
  const rows = [
    ...p.map((r) => ({ subject: r.subject, made: r.made, due: r.due, quoted: r.quoted, hit: r.hit, detail: { group: "Props", ours: r.ours, throughWeek: r.throughWeek, seasonMissing: r.seasonMissing }, outcome: {} })),
    ...w.map((r) => ({ subject: r.subject, made: r.made, due: iso(Date.parse(r.made) + 864e5), quoted: 0.3, hit: false, detail: { group: "Weather", title: r.title, label: r.label, ours: r.ours, obsTrail: { v: "wx-obs-trail-v1", reports: 9, latestAt: null, ...r.trail } }, outcome: { value: r.value } })),
  ];
  await sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit, outcome) select 'crowd', x.subject, x.made, x.made::timestamptz, x.due::timestamptz, x.quoted, x.detail, x.due::timestamptz + interval '1 hour', x.hit, x.outcome from jsonb_to_recordset($1::jsonb) as x(subject text, made text, due text, quoted float8, hit boolean, detail jsonb, outcome jsonb)`, [JSON.stringify(rows)]);
  return sql;
}

test("the call: no figure before the go, no ending while a test holds it, one answer for good", async () => {
  const sql = await store(props(1, 200), trails(1, 16)), asked: string[] = [];
  const spy = Object.assign((...a: unknown[]) => (sql as unknown as (...x: unknown[]) => unknown)(...a), { query: (q: string, v?: unknown[]) => { asked.push(q); return sql.query(q, v as never); } }) as unknown as Sql;
  const read = (w: "props" | "trail", o: object = {}) => models4Read(spy, w, { now: NOW, register, open: () => false, ...o }) as Promise<Record<string, any>>;
  for (const w of ["props", "trail"] as const) {
    assert.match((await read(w, { now: Date.parse("2027-01-02T12:00:00Z") })).refused, /^Not before 2027-01-/);
    asked.length = 0;
    const dry = await read(w, { open: () => true }), stopped = await read(w, { open: () => true, go: true });
    assert.ok(dry.ok && !dry.free && dry.wait.afterItsLastDay && /Do not score yet/.test(dry.next));
    assert.ok(!stopped.ok && /Open tests hold these contracts\. Not before 2028-/.test(stopped.refused));
    assert.ok(asked.length > 0 && !asked.some((q) => /\bhit\b|outcome/.test(q)), "the ending is not even asked for");
    assert.doesNotMatch(JSON.stringify(dry), /brier|slope|"r"|figures/i);
  }
  const trail = await read("trail", { open: () => true });
  assert.deepEqual([trail.seen.days, trail.seen.stationDays, trail.seen.trailsOnTheRows.rows, trail.seen.trailsOnTheRows.withTemperatures, trail.seen.trailsOnTheRows.stampedAfterTheWrite], [16, 48, 240, 240, 0]);
  const bad = await read("props", { go: true, second: { props: (r: readonly PropRow[], d: string) => propsB(r, d, { ...RIGHT, bands: 5 }) } });
  assert.ok(!bad.ok && bad.differ.length && !JSON.stringify(bad.differ).match(/\d\.\d/), "names, no figures");
  for (const w of ["props", "trail"] as const) {
    const one = await read(w, { go: true }), two = await read(w, { go: true });
    assert.ok(one.ok && !one.already && one.stored.figures && one.stored.afterItsLastDay, JSON.stringify(one));
    assert.ok(two.already);
    assert.deepEqual(two.stored, one.stored);
  }
});

test("too few days of trails: said so, with no figure", async () => {
  const sql = await store([], trails(2, 5));
  assert.match(((await models4Read(sql, "trail", { now: Date.parse("2027-01-21T12:00:00Z"), register, open: () => false })) as Record<string, any>).refused, /read on 2027-02-15/);
  const one = (await models4Read(sql, "trail", { now: NOW, register, open: () => false, go: true })) as Record<string, any>;
  assert.deepEqual([one.stored.verdict, one.stored.figures, one.stored.seen.days], ["TOO FEW TO TELL", null, 5]);
});
