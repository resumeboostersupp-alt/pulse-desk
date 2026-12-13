// Potential shortages stage C: grading both forward records, alerts on a Tight crossing, the Today group and the
// critical minerals' federal support line. Pure functions only.
//   node --experimental-strip-types --test src/lib/shortage-grade.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeProducers, gradeTightness, isoWeek, nextGrades, producersLine, rowReturn, tightnessLine, MIN_UNIT_WEEKS } from "./shortage-grade.ts";
import { shortageAlerts, mineralDepth } from "./shortages.server.ts";
import { shortageChanges } from "./what-changed.ts";
import type { ForwardRow, Level } from "./shortages.ts";
import type { ProducerEvent } from "./commodity-companies.ts";

function weekdays(from: string, n: number): string[] {
  const out: string[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  while (out.length < n) {
    const d = new Date(t).getUTCDay();
    if (d >= 1 && d <= 5) out.push(new Date(t).toISOString().slice(0, 10));
    t += 86_400_000;
  }
  return out;
}

test("ISO weeks", () => {
  assert.equal(isoWeek("2026-12-14"), "2026-W51");
  assert.equal(isoWeek("2027-01-01"), "2026-W53");
  assert.equal(isoWeek("2027-01-04"), "2027-W01");
});

test("a row's return: entry after the day, exit h closes on, never across a gap over 5 days, never on or after the grading day", () => {
  const days = weekdays("2026-12-14", 30);
  const closes = days.map((d, i) => ({ d, c: 100 + i }));
  assert.equal(rowReturn("2026-12-14", closes, 20, "2027-12-31"), closes[21].c / closes[1].c - 1);
  assert.equal(rowReturn("2026-12-14", closes, 20, closes[21].d), null, "exit on the grading day is not known yet");
  const gap = [...closes.slice(0, 5), ...closes.slice(5).map((c) => ({ ...c, d: new Date(Date.parse(`${c.d}T00:00:00Z`) + 10 * 86_400_000).toISOString().slice(0, 10) }))];
  assert.equal(rowReturn("2026-12-14", gap, 20, "2027-12-31"), null);
  assert.equal(rowReturn("2026-12-14", closes, 60, "2027-12-31"), null, "not enough closes yet");
});

/** 12 markets a day; market k's score is 40 + 3k; its closes rise by drift(k) a session. */
function world(nDays: number, drift: (k: number) => number) {
  const days = weekdays("2026-12-14", nDays);
  const closeDays = weekdays("2026-12-15", nDays + 80);
  const ids = Array.from({ length: 12 }, (_, k) => `M${k}`);
  const rows: ForwardRow[] = days.flatMap((day) => ids.map((id, k): ForwardRow => ({ day, id, score: 40 + 3 * k, level: (40 + 3 * k >= 65 ? "Tight" : "Normal") as Level, read: 4, parts: {}, at: `${day}T22:00:00Z` })));
  const closes = Object.fromEntries(ids.map((id, k) => [id, closeDays.map((d, i) => ({ d, c: 100 * Math.exp(drift(k) * i) }))]));
  return { rows, closes, last: closeDays[closeDays.length - 1] };
}

test("tightness: running until 250 market-days with a 60-session return over 40 weeks, then judged on the register's rule", () => {
  const short = world(20, (k) => 0.001 * k);
  const g0 = gradeTightness(short.rows, short.closes, "2027-03-01");
  assert.equal(g0.state, "running");
  assert.equal(g0.verdict, null);
  assert.ok(g0.units.every((u) => u.verdict === null), "no verdict word before judging");
  assert.match(tightnessLine(g0), /not judged yet/);

  // High scores drift up, low scores flat, with weekly noise from the day of the week: direction passes.
  const big = world(240, (k) => 0.0004 * k);
  const g = gradeTightness(big.rows, big.closes, "2027-12-30");
  assert.equal(g.state, "judged");
  assert.ok(g.weeks60 >= 40 && g.withReturn["60"] >= 250);
  const d20 = g.units.find((u) => u.id === "direction-20")!;
  assert.ok(d20.weeks >= MIN_UNIT_WEEKS);
  assert.ok(d20.mean! > 0);
  assert.ok(g.verdict != null && ["passed", "passed in part", "did not pass"].includes(g.verdict));
  assert.ok(g.tightVsRest["20"].nTight > 0 && g.tightVsRest["20"].tight! > g.tightVsRest["20"].rest!);

  // On the deadline a thin record is judged with too-few units.
  const late = gradeTightness(short.rows, short.closes, "2027-12-31");
  assert.equal(late.state, "judged");
  assert.ok(late.units.every((u) => u.verdict === "too few to tell"));
  assert.equal(late.verdict, "did not pass");
});

test("tightness: a noisy world where high scores rise passes direction; fewer than 9 levelled rows a day are not used", () => {
  let s = 12345;
  const noise = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31 - 0.5) * 0.004;
  const days = weekdays("2026-12-14", 240);
  const closeDays = weekdays("2026-12-15", 320);
  const ids = Array.from({ length: 12 }, (_, k) => `M${k}`);
  const closes = Object.fromEntries(ids.map((id, k) => {
    let lv = Math.log(100);
    return [id, closeDays.map((d) => ({ d, c: Math.exp((lv += 0.0005 * (k - 5.5) + noise())) }))];
  }));
  const rows: ForwardRow[] = days.flatMap((day) => ids.map((id, k): ForwardRow => ({ day, id, score: 40 + 3 * k, level: "Normal", read: 4, parts: {}, at: "" })));
  const g = gradeTightness(rows, closes, "2027-12-30");
  assert.equal(g.state, "judged");
  assert.equal(g.units.find((u) => u.id === "direction-20")!.verdict, "passed");
  assert.equal(g.units.find((u) => u.id === "direction-60")!.verdict, "passed");
  assert.equal(g.verdict, "passed");
  const thin = gradeTightness(rows.filter((r) => Number(r.id.slice(1)) < 8), closes, "2027-12-30");
  assert.equal(thin.daysUsed, 0);
});

test("a judged record is kept exactly as first judged", () => {
  const w = world(20, () => 0);
  const judged = gradeTightness(w.rows, w.closes, "2027-12-31");
  const producers = gradeProducers([], "2027-12-31");
  const first = nextGrades(null, judged, producers, "a");
  const later = nextGrades(first, gradeTightness(w.rows, w.closes, "2028-06-01"), gradeProducers([], "2028-06-01"), "b");
  assert.equal(later.tightness, first.tightness);
  assert.equal(later.producers, first.producers);
  assert.equal(later.at, "b");
});

test("producers: running with no events; judged too few on the deadline", () => {
  const g = gradeProducers([], "2027-01-01");
  assert.equal(g.state, "running");
  assert.equal(producersLine(g), "No commodity has crossed into Tight on a recorded day yet, so no event is written.");
  const e: ProducerEvent = { group: "crude", day: "2027-01-04", basket: ["A", "B", "C"], benchmark: "XLE", hurt: [], entryDay: "2027-01-05", entry: { A: 1, B: 1, C: 1, XLE: 1 }, exits: { "20": { day: "2027-02-02", closes: { A: 1.1, B: 1.1, C: 1.1, XLE: 1 } } } };
  const r = gradeProducers([e], "2027-03-01");
  assert.equal(r.events, 1);
  assert.equal(r.with60, 0);
  assert.match(producersLine(r), /1 event written; 1 with a 20-session outcome, 0 with a 60-session outcome/);
  const end = gradeProducers([e], "2027-12-31");
  assert.equal(end.state, "judged");
  assert.equal(end.verdict, "too few to tell");
});

test("alerts: only a futures row crossing the Tight line, one id per market, day and level", () => {
  const a = shortageAlerts([
    { id: "CL", name: "WTI crude oil", from: "Tightening", to: "Tight", day: "2026-12-14", score: 66 },
    { id: "NG", name: "Natural gas", from: "Normal", to: "Tightening", day: "2026-12-14", score: 57 },
    { id: "HG", name: "Copper", from: "Shortage signals", to: "Tightening", day: "2026-12-14", score: 60 },
    { id: "mineral:lithium", name: "Lithium", from: "Normal", to: "Tight", day: "2026-12-14", score: 70 },
  ]);
  assert.deepEqual(a.map((e) => e.id), ["2026-12-14|shortage-level|CL|Tight", "2026-12-14|shortage-level|HG|Tightening"]);
  assert.equal(a[0].symbol, "CL=F");
  assert.equal(a[0].kind, "shortage-level");
  assert.match(a[0].title, /reads Tight/);
  assert.match(a[1].title, /no longer reads tight/);
  assert.match(a[0].body, /untested/);
  assert.doesNotMatch(a.map((e) => e.body).join(" "), /will|buy|sell/i);
});

test("the Today group: crossings of the Tight line first, last seven days only", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const g = shortageChanges([
    { id: "NG", name: "Natural gas", from: "Normal", to: "Tightening", day: "2026-12-19", score: 56 },
    { id: "CL", name: "WTI crude oil", from: "Tightening", to: "Tight", day: "2026-12-18", score: 66 },
    { id: "ZC", name: "Corn", from: "Normal", to: "Tightening", day: "2026-12-01", score: 56 },
  ], now);
  assert.equal(g.id, "commodities");
  assert.equal(g.total, 2);
  assert.equal(g.items[0].title, "WTI crude oil");
  assert.match(g.items[0].text, /now reads tight/);
  assert.equal(g.items[0].tone, "up");
  assert.equal(g.testId, "2026-12-12-shortage-tightness-forward");
  assert.match(shortageChanges([], now).empty!, /No commodity/);
});

test("critical minerals: federal support on file from the Strategic materials list, by mineral row", () => {
  const d = mineralDepth({ byTicker: { MP: [{}, {}] } }, Date.parse("2026-12-12T00:00:00Z"));
  const re = d["mineral:rare-earths"];
  assert.ok(re.companies.includes("MP"));
  assert.ok(re.total > 0);
  assert.equal(re.newAwards >= 2, true);
  assert.equal(re.checked, "2026-12-07");
  assert.ok(Object.keys(d).every((k) => k.startsWith("mineral:")));
  assert.equal(mineralDepth(null, null)["mineral:lithium"].newAwards, 0);
});
