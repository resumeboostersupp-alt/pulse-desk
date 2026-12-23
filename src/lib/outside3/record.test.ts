// outside3: the disagreement rule and line, the live record per rung and family, and the disagreement test's units and
// grade (registers 2026-12-22-outside3-disagreement and -live-record-display); the server half against an in-memory
// Postgres with every migration applied. Nothing here asks an outside host.
//   node --experimental-strip-types --test src/lib/outside3/record.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { disagreeLine, disagreeOf, disagreementUnits, gradeDisagreement, liveCells, liveLine, type DisagreeRow, type RecordRow } from "./record.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

test("the views disagree only past ten points and past twice the base rate's own error", () => {
  assert.equal(disagreeOf(0.5, 0.42, 1000), null);
  const d = disagreeOf(0.6, 0.42, 1000)!;
  assert.ok(Math.abs(d.by - 0.18) < 1e-12);
  assert.equal(d.bar, 0.1);
  // Thin base rate (n 20 at 42%): its error is 2 x 0.110 = 0.22, so 18 points apart is not a disagreement.
  assert.equal(disagreeOf(0.6, 0.42, 20), null);
  assert.equal(disagreeOf(null, 0.42, 1000), null);
  assert.equal(disagreeOf(0.6, 0.42, 0), null);
  assert.equal(disagreeLine("another venue", 0.6, 0.42, d), "The outside views disagree: another venue 60%, the base rate 42%, 18 points apart, more than their own error (10 points). Neither is averaged; neither is a pick.");
});

const row = (i: number, over: Partial<RecordRow> = {}): RecordRow => ({ venue: "kalshi", event_id: `E${i}`, day: "2026-12-22", version: 1, family: "weather", price: 0.4, view_chance: null, base_chance: 0.3, even_chance: 0.5, yes: null, ...over });

test("the live record: each event once per rung, too few to tell until 300 settled from 50 questions, then running", () => {
  const few = liveCells([row(1), row(1, { day: "2026-12-23", base_chance: 0.9 }), row(2, { family: "sports", yes: true }), row(3, { version: 2 })], Date.parse("2026-12-23T00:00:00Z"));
  assert.equal(few.rows, 3);
  assert.equal(few.first, "2026-12-22");
  assert.equal(few.last, "2026-12-23");
  assert.deepEqual(few.later, { rows: 1, events: 1 });
  const c = few.cells.find((x) => x.rung === "c" && x.family === "all")!;
  assert.deepEqual([c.events, c.settled, c.first, c.last, c.state], [2, 1, "2026-12-22", "2026-12-22", "too few to tell"]);
  assert.equal(few.cells.find((x) => x.rung === "a" && x.family === "all")!.events, 0);
  assert.equal(few.cells.find((x) => x.rung === "d" && x.family === "all")!.state, "never scored");
  assert.match(liveLine(few.cells.find((x) => x.rung === "c" && x.family === "weather"), "c", "weather"), /^Live record \(Weather\): 0 of 1 events marked on 2026-12-22 have settled: too few to tell .*judged on 2027-03-22\)\.$/);
  assert.match(liveLine(undefined, "a", "politics"), /no daily marks with this view yet/);
  const big = liveCells(Array.from({ length: 320 }, (_, i) => row(i, { yes: i % 10 < 3 })), 0);
  const all = big.cells.find((x) => x.rung === "c" && x.family === "all")!;
  assert.equal(all.state, "running");
  assert.ok(all.running && all.running.diff != null && all.running.diff > 0, "a 30% view beside a 40% price on a 30% rate is closer");
  assert.match(liveLine(all, "c", "weather"), /Running, not the verdict: judged on 2027-03-22\.$/);
});

test("the disagreement test's units need the next day's row; the grade is too few to tell when small", () => {
  const r = (id: string, day: string, price: number, view: number | null, base: number | null): DisagreeRow => ({ venue: "kalshi", event_id: id, day, outcome_id: `${id}-Y`, price, view_chance: view, base_chance: base, base_n: 1000 });
  const units = disagreementUnits([r("A", "2026-12-22", 0.4, 0.7, 0.4), r("A", "2026-12-23", 0.5, 0.7, 0.4), r("B", "2026-12-22", 0.42, 0.45, 0.4), r("B", "2026-12-23", 0.41, null, null), r("C", "2026-12-22", 0.4, 0.7, 0.4)]);
  assert.equal(units.length, 2);
  const a = units.find((u) => u.event === "kalshi|A")!;
  assert.equal(a.disagree, true);
  assert.ok(Math.abs(a.toward! - 0.1) < 1e-12);
  assert.equal(units.find((u) => u.event === "kalshi|B")!.disagree, false);
  const g = gradeDisagreement(units, [1, 1]);
  assert.deepEqual(g.map((c) => [c.cell, c.verdict]), [["D1", "too few to tell"], ["D2", "too few to tell"]]);
});

test("the server half reads the forward record per rung, each event at its first mark, with its result", async () => {
  aliasImports();
  const R = await import("./record.server.ts");
  const sql = await migratedDb();
  const ins = `insert into bet_ladder_marks (venue, event_id, day, at, version, family, closes_at, outcome_id, price, bid, ask, fee_rate, best, best_chance, view_chance, view_n, base_chance, base_n, base_class, even_chance)
    values ($1, $2, $3::date, now(), $4, $5, null, $6, $7, null, null, null, 'c', $8, $9, null, $8, 100, 'family', 0.5)`;
  await sql.query(ins, ["kalshi", "E1", "2026-12-22", 1, "weather", "E1-Y", 0.4, 0.3, null]);
  await sql.query(ins, ["kalshi", "E1", "2026-12-23", 1, "weather", "E1-Y", 0.45, 0.31, 0.6]);
  await sql.query(ins, ["kalshi", "E2", "2026-12-22", 2, "weather", "E2-Y", 0.01, 0.02, null]);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'E1-Y', true)`);
  const rec = await R.liveRecord(sql, Date.parse("2026-12-23T13:00:00Z"));
  assert.equal(rec.rows, 2);
  assert.deepEqual([rec.first, rec.last], ["2026-12-22", "2026-12-23"]);
  assert.deepEqual(rec.later, { rows: 1, events: 1 });
  const c = rec.cells.find((x) => x.rung === "c" && x.family === "weather")!;
  assert.deepEqual([c.events, c.settled, c.first], [1, 1, "2026-12-22"]);
  const a = rec.cells.find((x) => x.rung === "a" && x.family === "weather")!;
  assert.deepEqual([a.events, a.first], [1, "2026-12-23"]);
  const lines = R.liveLines(rec)!;
  assert.match(lines.weather.c, /1 of 1 events marked on 2026-12-22 have settled: too few to tell/);
  const out = await R.readRecord(sql, Date.parse("2026-12-23T13:00:00Z"));
  assert.equal(out.grade, null);
  assert.deepEqual(out.disagreement, { registerId: "2026-12-22-outside3-disagreement", rows: 2, units: 0, disagreeing: 0, events: 0, disagreeingEvents: 0 });
});

test("a board card says so when another venue and the base rate disagree; the hover and the panel carry the line", async () => {
  const { cardLadder } = await import("../outside1/ladder-card.ts");
  const { buildBaseRates, ladderTitle, rungLine } = await import("../outside1/ladder.ts");
  const DAY = 86400_000;
  const start = Date.parse("2026-11-01T00:00:00Z");
  const marks = Array.from({ length: 40 }, (_, i) => {
    const close = start + (i + 2) * DAY;
    return { venue: "kalshi", id: `KXA-${i}-B${i}`, question: `KXA-${i}`, category: "Climate and Weather", day: new Date(close - 2 * DAY).toISOString().slice(0, 10), closesAt: new Date(close).toISOString(), price: 0.25, yes: i < 11 };
  });
  const rates = buildBaseRates(marks, "2026-12-22T12:00:00Z");
  const outcomes = [{ id: "KXA-99-B1", label: "45 to 46°", price: 0.21, bid: 0.2, ask: 0.22, volumeDay: 10, changeDay: null, changeHour: null, other: null }];
  const card = { venue: "kalshi" as const, title: "Highest temperature", exclusive: false, outcomeCount: 1, outcomes, pick: { label: "No", line: "45 to 46°", side: "no" as const, marketId: "KXA-99-B1", chance: 0.79 } } as unknown as Parameters<typeof cardLadder>[0];
  const now = Date.parse("2026-12-22T14:00:00Z");
  const row = (chance: number) => ({ venue: "kalshi", eventId: "E", at: "2026-12-22T13:00:00Z", outcomeId: "KXA-99-B1", label: "45 to 46°", market: 0.21, chance, gap: chance - 0.21, cost: 0.02, spread: null, sources: 1, proxies: 0, weight: 1, verdict: "higher" as const, beyond: true, stale: 0, coverage7: 0, stanceYes: 0, stanceNo: 0, stanceNeutral: 0, stanceWord: "none" as const });
  const near = cardLadder(card, row(0.3), rates, () => "Climate and Weather", now);
  assert.equal(near.family, "weather");
  assert.equal(near.disagree, undefined);
  const far = cardLadder(card, row(0.7), rates, () => "Climate and Weather", now);
  assert.match(far.disagree ?? "", /^The outside views disagree: .* 70%, the base rate 28%, 42 points apart, more than their own error \(14 points\)\. Neither is averaged; neither is a pick\.$/);
  assert.equal(far.best!.id, "a", "the chip is unchanged: the best rung is still shown first");
  assert.ok(ladderTitle(far).includes(far.disagree!));
  assert.ok(rungLine({ ...far.rungs[0], liveLine: "Live record (Weather): x." }).endsWith(" Live record (Weather): x."));
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../components/bet-value.tsx", import.meta.url), "utf8");
  assert.match(src, /\{ladder\.disagree \? <li>\{ladder\.disagree\}<\/li> : null\}/);
  const edge = readFileSync(new URL("../../components/pm-edge.tsx", import.meta.url), "utf8");
  assert.match(edge, /\{view\.live \? <LiveRecordFold live=\{view\.live\} \/> : null\}/);
});
