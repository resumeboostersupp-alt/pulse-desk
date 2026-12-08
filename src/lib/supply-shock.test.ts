// The supply-shock watch's pure parts: word rules, commodity and region matchers, the hand-checked corpus, counts and
// baselines, the page rows, the close log, grading and the forward record's tally. No network, no database.
//   node --experimental-strip-types --test src/lib/supply-shock.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BASE_MIN_DAYS,
  RECORD_RULE,
  SHOCK_TARGETS,
  SHOCK_TOPICS,
  TOPICS_PER_RUN,
  addCloses,
  addCounts,
  addDaysIso,
  baselineFor,
  commoditiesIn,
  dueTopics,
  gradeRows,
  mergeItems,
  nyDay,
  readHeadline,
  recordRowsFor,
  recordTally,
  regionsIn,
  storyKey,
  toItem,
  watchRows,
  type CloseLog,
  type DayCounts,
  type RecordRow,
} from "./supply-shock.ts";

test("disruption, relief and both", () => {
  assert.equal(readHeadline("Codelco halts world's largest open pit copper mine over strike").kind, "shock");
  assert.equal(readHeadline("Saudi Arabia shut down East-West crude oil pipeline after multiple attacks by drones").kind, "shock");
  assert.deepEqual(readHeadline("India's cotton imports set to hit record as El Nino drought slashes output").shock.includes("drought"), true);
  assert.equal(readHeadline("Iraq resumes oil exports through rehabilitated Turkish pipeline").kind, "relief");
  assert.equal(readHeadline("India's sugar output jumps 41% in first two months of season").kind, "relief");
  assert.equal(readHeadline("Saudi Gulf oil exports pick up after pipeline attack").kind, "mixed");
  assert.equal(readHeadline("Port strike ends as union reaches deal").kind, "relief", "words inside a relief phrase are not read as a shock too");
  assert.equal(readHeadline("Gold edges higher as dollar slips").kind, "none");
});

test("look-alikes and aftermath are not shocks", () => {
  for (const t of [
    "Trojan Gold, Tashota Resources and Strike Copper shareholders approve combination",
    "PhosCo doubles DOH strike length to over 2.4km at Gasaat phosphate project",
    "Aureka strikes record gold grades at Irvine",
    "Viva Energy to receive $200m insurance payout for Geelong refinery fire",
    "Nearly 7K gallons of gasoline spill onto road",
    "Saylor says Cloudflare CEO pours gasoline on the fire",
    "Copper miners strike a deal with the government",
    "Fire at Indonesia's largest oil refinery extinguished and operations unaffected",
  ]) assert.notEqual(readHeadline(t).kind, "shock", t);
});

test("commodities and regions a headline names", () => {
  assert.deepEqual(commoditiesIn("Houthi attack on Saudi refinery lifts crude").sort(), ["BZ", "CL", "HO", "RB"]);
  assert.deepEqual(commoditiesIn("LNG tanker hit in Strait of Hormuz"), ["NG"]);
  assert.deepEqual(commoditiesIn("Wheat rebounds on Black Sea disruptions"), ["ZW", "KE"]);
  assert.deepEqual(commoditiesIn("Palm oil drops amid plentiful supply"), ["ZL"]);
  assert.deepEqual(commoditiesIn("Soybean meal exports slow"), ["ZM"]);
  assert.deepEqual(commoditiesIn("What can Cocoa Beach learn from November's flooding?"), []);
  assert.deepEqual(commoditiesIn("Goldman raises its forecast"), []);
  assert.deepEqual(commoditiesIn("Potash exports curbed by sanctions"), ["FERT"]);
  assert.deepEqual(regionsIn("Ukraine drones hit refinery in Russia's Tatarstan"), ["Russia and Ukraine"]);
  assert.ok(regionsIn("Cocoa prices climb on Ivory Coast weather").includes("Africa"));
  // Every target is reachable by at least one matcher, and every topic counts for targets that exist.
  const ids = new Set(SHOCK_TARGETS.map((t) => t.id));
  for (const t of SHOCK_TOPICS) for (const id of t.ids) assert.ok(ids.has(id), `${t.id} names ${id}`);
  assert.equal(new Set(SHOCK_TOPICS.flatMap((t) => t.ids)).size, ids.size, "every row has a search");
});

test("the hand-checked corpus: the frozen rules still read it the same way, and the hand check holds", () => {
  const file = JSON.parse(readFileSync(new URL("../../research/supply-shock-lexicon-check-2026-12-07.json", import.meta.url), "utf8")) as {
    rounds: Array<{ set: string; flagged: number; true: number; precision: number }>;
    heldOut2: Array<{ title: string; ids: string[]; supplyShock: boolean }>;
    relief: Array<{ title: string; supplyRelief: boolean }>;
  };
  assert.ok(file.heldOut2.length >= 100, "at least 100 hand-checked headlines");
  for (const h of file.heldOut2) {
    assert.equal(readHeadline(h.title).kind, "shock", h.title);
    assert.deepEqual(commoditiesIn(h.title), h.ids, h.title);
  }
  const precision = file.heldOut2.filter((h) => h.supplyShock).length / file.heldOut2.length;
  assert.ok(precision >= 0.85, `held-out precision ${precision}`);
  const round = file.rounds.find((r) => r.set === "held-out 2")!;
  assert.equal(round.flagged, file.heldOut2.length);
  assert.equal(round.true, file.heldOut2.filter((h) => h.supplyShock).length);
  const stillRelief = file.relief.filter((h) => readHeadline(h.title).kind === "relief").length;
  assert.ok(stillRelief >= file.relief.length - 1, "only the 'strike over' headline changed reading");
});

const raw = (title: string, date: string) => ({ title, outlet: "Wire", url: `https://example.com/${encodeURIComponent(title)}`, date });

test("stored once per story, counted on its New York day", () => {
  const a = toItem(raw("Refinery fire halts gasoline output - Reuters", "2026-12-09T03:00:00Z"), "google-news")!;
  assert.equal(a.day, "2026-12-08", "03:00 UTC is still the 8th in New York");
  assert.equal(storyKey("Refinery fire halts gasoline output - Reuters"), storyKey("Refinery fire halts gasoline output | Yahoo"));
  const copy = toItem(raw("Refinery fire halts gasoline output - Yahoo Finance", "2026-12-09T04:00:00Z"), "benzinga")!;
  const m1 = mergeItems([], [a, copy], Date.parse("2026-12-09T12:00:00Z"));
  assert.equal(m1.added.length, 1);
  const m2 = mergeItems(m1.items, [copy], Date.parse("2026-12-09T13:00:00Z"));
  assert.equal(m2.added.length, 0, "a later run finds it already stored");
  const counts = addCounts({}, m1.added);
  assert.deepEqual(counts["2026-12-08"].RB, { s: 1, r: 0, m: 0 });
  assert.equal(toItem(raw("Gold edges higher", "2026-12-09T03:00:00Z"), "x"), null);
});

function countsFor(id: string, from: string, perDay: (i: number) => number, days: number): DayCounts {
  const c: DayCounts = {};
  for (let i = 0; i < days; i++) c[addDaysIso(from, i)] = { [id]: { s: perDay(i), r: 0, m: 0 } };
  return c;
}

test("the baseline: collecting before 30 days, then z against its own days; a burst needs z >= 2 and 3 headlines", () => {
  const early = countsFor("CL", "2026-12-08", () => 1, 10);
  const b0 = baselineFor(early, "CL", "2026-12-17");
  assert.equal(b0.z, null);
  assert.equal(b0.surge, false);
  assert.equal(b0.days, 9);
  const c = countsFor("CL", "2026-12-08", (i) => (i % 2 ? 2 : 0), 40);
  c["2027-01-17"] = { CL: { s: 6, r: 0, m: 0 } };
  const b = baselineFor(c, "CL", "2027-01-17");
  assert.ok(b.days >= BASE_MIN_DAYS);
  assert.ok(b.z! > 2 && b.surge);
  c["2027-01-17"] = { CL: { s: 2, r: 0, m: 0 } };
  assert.equal(baselineFor(c, "CL", "2027-01-17").surge, false);
  // A quiet commodity: sd floor 1, so 3 headlines after 30 zero days is a burst (z 3), 2 is not (too few).
  const q = countsFor("KC", "2026-12-08", () => 0, 31);
  q["2027-01-08"] = { KC: { s: 3, r: 0, m: 0 } };
  assert.equal(baselineFor(q, "KC", "2027-01-08").surge, true);
  q["2027-01-08"] = { KC: { s: 2, r: 0, m: 0 } };
  assert.equal(baselineFor(q, "KC", "2027-01-08").surge, false);
});

test("the page rows: busiest first, headlines shock first, tone in words, quiet rows still listed", () => {
  const now = Date.parse("2026-12-10T18:00:00Z");
  const items = [
    toItem(raw("Hormuz tanker attack disrupts crude exports", "2026-12-10T14:00:00Z"), "g")!,
    toItem(raw("Saudi pipeline outage cuts crude supply", "2026-12-09T14:00:00Z"), "g")!,
    toItem(raw("Iraq resumes crude exports via Turkey", "2026-12-08T14:00:00Z"), "g")!,
    toItem(raw("Cocoa prices climb on Ivory Coast drought", "2026-12-10T10:00:00Z"), "g")!,
  ];
  const { items: kept, added } = mergeItems([], items, now);
  const rows = watchRows(kept, addCounts({}, added), now);
  assert.equal(rows.length, SHOCK_TARGETS.length);
  const cl = rows.find((r) => r.id === "CL")!;
  assert.equal(cl.week, 2);
  assert.equal(cl.today, 1);
  assert.equal(cl.relief7, 1);
  assert.equal(cl.toneLabel, "mixed");
  assert.equal(cl.headlines[0].kind, "shock");
  assert.equal(cl.headlines.at(-1)!.kind, "relief");
  assert.equal(cl.base.z, null, "collecting");
  assert.ok(rows.indexOf(cl) < rows.findIndex((r) => r.id === "CC"));
  assert.ok(cl.regions.some((r) => r.id === "Middle East"));
});

test("bug sweep 2026-12-07: a headline under several commodities says where else it is listed", () => {
  const now = Date.parse("2026-12-10T18:00:00Z");
  const items = [toItem(raw("Refinery fire halts gasoline output in Texas", "2026-12-10T14:00:00Z"), "g")!];
  const { items: kept, added } = mergeItems([], items, now);
  const rows = watchRows(kept, addCounts({}, added), now);
  const rb = rows.find((r) => r.id === "RB")!;
  const ho = rows.find((r) => r.id === "HO")!;
  assert.equal(rb.headlines.length, 1);
  assert.equal(ho.headlines.length, 1);
  assert.deepEqual(rb.headlines[0].alsoUnder, ["Heating oil (ULSD)"]);
  assert.deepEqual(ho.headlines[0].alsoUnder, ["RBOB gasoline"]);
  const one = toItem(raw("Cocoa prices climb on Ivory Coast drought", "2026-12-10T10:00:00Z"), "g")!;
  const cc = watchRows([one], addCounts({}, [one]), now).find((r) => r.id === "CC")!;
  assert.deepEqual(cc.headlines[0].alsoUnder, []);
});

test("searches: oldest first, each topic every six hours, three a run", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(dueTopics({}, now).length, TOPICS_PER_RUN);
  const last = Object.fromEntries(SHOCK_TOPICS.map((t, i) => [t.id, new Date(now - (i < 14 ? 3 : 7 + i) * 3600_000).toISOString()]));
  assert.deepEqual(dueTopics(last, now).map((t) => t.id), [SHOCK_TOPICS[15].id, SHOCK_TOPICS[14].id]);
});

test("closes: one per session date, the newest print kept", () => {
  let log: CloseLog = {};
  log = addCloses(log, [{ id: "CL", price: 70, lastAt: Date.parse("2026-12-08T15:00:00Z") }]);
  log = addCloses(log, [{ id: "CL", price: 71, lastAt: Date.parse("2026-12-08T19:00:00Z") }, { id: "NG", price: null, lastAt: 1 }]);
  assert.deepEqual(log.CL, [{ d: "2026-12-08", c: 71 }]);
  assert.equal(log.NG, undefined);
});

function sessions(from: string, n: number, px: (i: number) => number, skip: Set<number> = new Set()) {
  const out: Array<{ d: string; c: number }> = [];
  let d = from;
  for (let i = 0; out.length < n; i++) {
    const w = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (w !== 0 && w !== 6 && !skip.has(i)) out.push({ d, c: px(out.length) });
    d = addDaysIso(d, 1);
  }
  return out;
}

test("grading: entry is the first close after the day; exits 5 and 20 closes on; a hole marks the horizon missing", () => {
  const rows: RecordRow[] = [{ day: "2026-12-08", id: "CL", n: 4, baseDays: 30, mean: 1, sd: 1, z: 3, surge: true, writtenAt: "2026-12-09T12:00:00Z" }];
  const log: CloseLog = { CL: sessions("2026-12-08", 30, (i) => 100 + i) };
  // Graded on a day when only some exits exist.
  assert.equal(gradeRows(rows, log, Date.parse("2026-12-17T12:00:00Z")), 1);
  assert.equal(rows[0].entryDay, "2026-12-09");
  assert.equal(rows[0].entry, 101);
  assert.equal(rows[0].r5, 106 / 101 - 1);
  assert.equal(rows[0].r20, undefined);
  assert.equal(gradeRows(rows, log, Date.parse("2027-02-01T12:00:00Z")), 1);
  assert.equal(rows[0].r20, 121 / 101 - 1);
  assert.equal(rows[0].done, true);
  // A close dated the grading day is not used as an exit (it may be the live price).
  const r2: RecordRow[] = [{ ...rows[0], r5: undefined, r20: undefined, done: false }];
  const short: CloseLog = { CL: log.CL.slice(0, 7) };
  gradeRows(r2, short, Date.parse(`${short.CL[6].d}T20:00:00Z`));
  assert.equal(r2[0].r5, undefined);
  // A six-day hole in the log breaks the horizon.
  const holed: CloseLog = { CL: [...log.CL.slice(0, 3), ...log.CL.slice(3).map((c) => ({ ...c, d: addDaysIso(c.d, 7) }))] };
  const r3: RecordRow[] = [{ ...rows[0], r5: undefined, r20: undefined, done: false }];
  gradeRows(r3, holed, Date.parse("2027-03-01T12:00:00Z"));
  assert.equal(r3[0].m5, true);
  assert.equal(r3[0].m20, true);
});

test("record rows: one per commodity with a future, written with the day's baseline", () => {
  const rows = recordRowsFor({ "2026-12-08": { CL: { s: 2, r: 0, m: 0 } } }, "2026-12-08", Date.parse("2026-12-09T12:00:00Z"));
  assert.equal(rows.length, SHOCK_TARGETS.filter((t) => t.yahoo).length);
  assert.equal(rows.find((r) => r.id === "CL")!.n, 2);
  assert.ok(rows.every((r) => r.surge === false && r.z === null), "no baseline on the first day");
  assert.ok(!rows.some((r) => r.id === "FERT"));
});

test("the tally: running until judged; judged by the frozen rule", () => {
  const t0 = recordTally([], 0, Date.parse("2026-12-09T00:00:00Z"));
  assert.equal(t0.verdict, "running");
  assert.equal(t0.judged, false);
  assert.match(t0.said, /says nothing yet about which way/);
  // 120 surge days, each surge rose 3% more than its commodity's ordinary days.
  const rows: RecordRow[] = [];
  for (let i = 0; i < 120; i++) {
    const day = addDaysIso("2027-01-01", i);
    rows.push({ day, id: "CL", n: 5, baseDays: 30, mean: 1, sd: 1, z: 3, surge: true, writtenAt: day, r5: 0.03 + (i % 3) * 0.001, r20: 0.03 + (i % 5) * 0.002 });
    rows.push({ day, id: "CL", n: 0, baseDays: 30, mean: 1, sd: 1, z: -1, surge: false, writtenAt: day, r5: (i % 2 ? 0.01 : -0.01), r20: (i % 2 ? 0.02 : -0.02) });
  }
  const t = recordTally(rows, 120, Date.parse("2027-06-01T00:00:00Z"));
  assert.equal(t.judged, true);
  const dir = t.units.filter((u) => u.measure === "direction");
  assert.ok(dir.every((u) => u.verdict === "PASSED"));
  assert.match(t.said, /rose more than usual/);
  // No difference: surges move like ordinary days (the same up-and-down pattern, shifted so it does not line up).
  const flat = rows.map((r, k) => (r.surge ? { ...r, r5: [0.012, -0.011, 0.009, -0.01, 0.011, -0.012, 0.008][(k / 2) % 7], r20: [0.02, -0.021, 0.019, -0.018, 0.022, -0.02, 0.017, -0.019][(k / 2) % 8] } : r));
  const f = recordTally(flat, 120, Date.parse("2027-06-01T00:00:00Z"));
  assert.ok(f.units.filter((u) => u.measure === "direction").every((u) => u.verdict === "DID NOT PASS"));
  // Too few surge days.
  const few = recordTally(rows.slice(0, 20), 10, Date.parse(`${RECORD_RULE.judgeBy}T12:00:00Z`));
  assert.equal(few.verdict, "too few to tell");
});

test("New York day", () => {
  assert.equal(nyDay(Date.parse("2026-12-08T04:59:00Z")), "2026-12-07");
  assert.equal(nyDay(Date.parse("2026-12-08T05:00:00Z")), "2026-12-08");
});
