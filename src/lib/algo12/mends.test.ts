// algo12: the judges mended to say what their entries say, each on made-up rows. No network, no clock of its own.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ARMS, verdicts, type ArmStat } from "../after-hours.ts";
import { asEntered, type FlagRow } from "../bet-models/record.ts";
import { leadRows, type Tick } from "../bets-strategy.ts";
import { FORWARD_BY, tallyOf } from "../buying-windows.ts";
import { windowTally, type WindowRow } from "../catalyst-window.ts";
import { earningsInsideWindow } from "../catalysts.ts";
import { fillEvent, groupLevel, type ProducerEvent } from "../commodity-companies.ts";
import { COMMODITY_COMPANIES } from "../commodity-companies-data.ts";
import { DFS_JUDGE_BY, sportVerdict } from "../dfs.ts";
import { nextSession } from "../nyse-calendar.ts";
import { bothCells, type CellReport } from "../ratings4/challengers.ts";
import { excessOver } from "../sentiment3-day.ts";
import { KEPT_PREFIX, keepVerdict, storedNow } from "./kept.server.ts";

aliasImports();
const { benchReady } = await import("../sentiment3-day.server.ts");
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { uncalledIds } = await import("./uncalled.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

test("judged once: the first verdict is kept, a verdict already shown is the one kept, an undecided answer never is", async () => {
  const sql = await migratedDb();
  type A = { state: string; n: number };
  const done = (x: A) => x.state !== "running";
  assert.deepEqual(await keepVerdict<A>(sql, "a", { state: "running", n: 1 }, done), { state: "running", n: 1 });
  assert.equal(await storedNow(sql, `${KEPT_PREFIX}a`), null);
  assert.deepEqual(await keepVerdict<A>(sql, "a", { state: "passed", n: 2 }, done, { state: "running", n: 1 }), { state: "passed", n: 2 });
  assert.deepEqual(await keepVerdict<A>(sql, "a", { state: "did not pass", n: 3 }, done), { state: "passed", n: 2 });
  assert.deepEqual(await keepVerdict<A>(sql, "b", { state: "passed", n: 9 }, done, { state: "did not pass", n: 8 }), { state: "did not pass", n: 8 });
});

test("lead and lag: a run where one pair lacked a quote is still a run between the two beside it", () => {
  const run = (m: number, pairs: string[]): Tick[] => pairs.flatMap((pair) => (["kalshi", "polymarket"] as const).map((venue) => ({ venue, id: `${pair}-${venue}`, pair, at: Date.UTC(2027, 0, 4, 12, m), bid: 0.48 + m / 1000, ask: 0.5 + m / 1000 })));
  const whole = [...run(0, ["A", "B"]), ...run(15, ["A", "B"]), ...run(30, ["A", "B"]), ...run(45, ["A", "B"])];
  const without = [...run(0, ["A", "B"]), ...run(12, ["B"]), ...run(24, ["A", "B"]), ...run(36, ["A", "B"])];
  assert.ok(leadRows(whole).some((r) => r.pair === "A"));
  assert.equal(leadRows(without).filter((r) => r.pair === "A").length, 0);
});

test("bet flags: no close, a late grading or a Kalshi flag that needed a lower fee is not the entry's", () => {
  const f: FlagRow = { family: "weather", at: "2027-01-02T00:00:00Z", side: "yes", cost: 0.5, closesAt: "2027-01-05T00:00:00Z", yes: true, venue: "kalshi", price: 0.5, low: 0.56, high: 0.6, gradedAt: "2027-01-06T00:00:00Z" };
  const got = asEntered(f, "2027-06-30");
  assert.ok(got && Math.abs(got.cost - 0.5175) < 0.003, `${got?.cost}`);
  assert.equal(asEntered({ ...f, closesAt: null }, "2027-06-30"), null);
  assert.equal(asEntered({ ...f, gradedAt: "2027-07-01T00:00:00Z" }, "2027-06-30"), null);
  assert.equal(asEntered({ ...f, low: 0.53 }, "2027-06-30"), null);
  assert.equal(asEntered({ ...f, venue: "polymarket", low: 0.53 }, "2027-06-30")?.cost, 0.5);
});

test("buying windows: judged at the count or on the entry's last day, with at least 100 graded by then", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ opened: `d${i % 50}`, r: 0.04 + (i % 3) * 0.001, spyR: 0.01, baseR: 0.02 }));
  assert.deepEqual([tallyOf(120, many(120), "2027-12-30").status, tallyOf(120, many(120), "2027-12-30").judged], ["too few to tell", false]);
  assert.deepEqual([tallyOf(120, many(120), FORWARD_BY).status, tallyOf(120, many(120), FORWARD_BY).judged], ["passed", true]);
  assert.deepEqual([tallyOf(99, many(99), FORWARD_BY).status, tallyOf(0, [], FORWARD_BY).status], ["too few to tell", "too few to tell"]);
});

test("a report on the window's last session is inside it, and rows written before that was so are read again", () => {
  let last = nextSession("2026-12-07");
  for (let i = 0; i < 20; i++) last = nextSession(last);
  assert.equal(earningsInsideWindow(last, "2026-12-07", 20), "inside");
  assert.equal(earningsInsideWindow(nextSession(last), "2026-12-07", 20), "outside");
  const row = (earningsDate: string | null, earnings: WindowRow["earnings"]): WindowRow => ({ day: "2026-12-07", symbol: "A", signal: "s", horizon: 20, earnings, earningsDate, confirmed: false });
  assert.deepEqual(windowTally([row(last, "outside")], "2027-02-01"), windowTally([row(last, "inside")], "2027-02-01"));
});

test("after hours: an arm with no p counts in the correction across all ten", () => {
  const arm = (p: number | null): ArmStat => ({ id: ARMS[0].id, label: "x", members: 500, sessions: 300, months: 14, g: 0.01, base: 0, e: 0.01, cost: 0.001, gNet: 0.009, revNet: -0.011, se: 0.004, t: 2.5, p, firstHalf: 0.01, secondHalf: 0.01, continued: 0.6 });
  const ten = [arm(0.012), ...Array.from({ length: 9 }, () => arm(null))];
  assert.equal(verdicts(ten, ten.map(() => 0))[0].verdict, "no edge");
  assert.equal(verdicts([arm(0.004), ...ten.slice(1)], ten.map(() => 0))[0].verdict, "continuation");
});

test("shortage producers: a group is known only by a real level, and an event enters at the first day that has the closes", () => {
  const g = COMMODITY_COMPANIES.find((x) => x.rows.length > 0)!;
  assert.equal(groupLevel(g, new Map<string, null>([[g.rows[0], null]])).known, false);
  const e: ProducerEvent = { group: g.id, day: "2027-01-04", basket: ["A", "B", "C"], benchmark: "F", hurt: [], entryDay: null, entry: null, exits: {} };
  const by = { A: [1, 1, 1], B: [1, 1, 1], C: [1, null, 1], F: [1, 1, 1] };
  assert.equal(fillEvent(e, { days: ["2027-01-04", "2027-01-05", "2027-01-06"], by }).entryDay, "2027-01-06");
});

test("fantasy projections: on the entry's last day fewer than 20 slates is too few to tell", () => {
  assert.equal(sportVerdict("nhl", [], "2027-12-30").state, "running");
  assert.equal(sportVerdict("nhl", [], DFS_JUDGE_BY).state, "too few to tell");
});

test("the two Buy challengers: Holm over the two", () => {
  const cell = (t: number | null, verdict: CellReport["verdict"]): CellReport => ({ cell: "avoid", graded: 60, meanDiff: 0.01, t, keptShare: 0.9, verdict });
  const words = (a: CellReport, b: CellReport) => { const x = bothCells(a, b); return [x.avoid.verdict, x.abstain.verdict]; };
  assert.deepEqual(words(cell(2.1, "passes"), cell(0.5, "does not pass")), ["does not pass", "does not pass"]);
  assert.deepEqual(words(cell(2.1, "passes"), cell(3, "passes")), ["passes", "passes"]);
  assert.deepEqual(words(cell(3, "passes"), cell(null, "not judged yet")), ["passes", "not judged yet"]);
});

test("an excess over a named benchmark needs the benchmark's closes; one with none keeps its own return", () => {
  assert.equal(excessOver(true, 100, 110, null, 50), null);
  assert.ok(Math.abs(excessOver(true, 100, 110, 100, 105)! - 0.05) < 1e-9);
  assert.ok(Math.abs(excessOver(false, 100, 110, null, null)! - 0.1) < 1e-9);
  const closes = new Map<string, Map<string, number>>([["SPY", new Map([["d0", 1]])]]);
  assert.deepEqual([benchReady(closes, ["d0", "d5"], ["SPY"]), benchReady(closes, ["d0"], ["SPY", null]), benchReady(closes, ["d0"], ["BTC-USD"])], [false, true, false]);
});

test("the three rules nothing called: counts only before their day, and a verdict in their own words on it", async () => {
  const sql = await migratedDb();
  const look = async (id: string, now: number) => (await algo11Looks(sql, now, { only: id })).entries[0];
  for (const id of uncalledIds) assert.equal((await look(id, Date.parse("2027-02-01T12:00:00Z"))).look, null, id);
  const end = Date.parse("2028-01-03T12:00:00Z");
  const own = async (id: string) => ((await look(id, end)).look as unknown as { cell: { own?: Record<string, string>; enough: boolean } } | null)?.cell;
  for (const id of uncalledIds.slice(0, 2)) assert.deepEqual([Object.values((await own(id))?.own ?? {}), (await own(id))?.enough], [["too few to tell"], false], id);
  // The third waits for its record's own tally, then reads it.
  assert.equal(await own(uncalledIds[2]), undefined);
  const c = (verdict: string, t: number) => ({ sessions: 100, mean: 0.01, t, verdict, halves: [0.01, 0.01] });
  await sql`insert into kv (key, value, at) values ('sentiment3-tally', ${JSON.stringify({ status: "judged", cells: { "P-before": c("PASS", 3), "P-after": c("NO EDGE", 0.4) } })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  assert.deepEqual(Object.values((await own(uncalledIds[2]))?.own ?? {}), ["in the price"]);
});

test("one entry whose rows cannot be read says so and the others still answer", async () => {
  const sql = await migratedDb();
  const { readOnce } = await import("../algo11/once.server.ts");
  const cell = async () => { throw new Error("not due"); };
  const got = await readOnce(sql, [
    { id: "broken", date: "2027-06-30", bar: "own", counts: async () => { throw new Error("no such table"); }, cell },
    { id: "whole", date: "2027-06-30", bar: "own", counts: async () => ({ units: 3, graded: 2, dueDays: 1 }), cell },
  ], Date.parse("2027-02-01T12:00:00Z"));
  assert.deepEqual(got.map((x) => [x.registerId, x.counts.units, x.gate.why]), [["broken", 0, "could not be read: no such table"], ["whole", 3, "counts only until 2027-06-30"]]);
  await sql`drop table observations`;
  const { allLooks } = await import("../algo11/looks.server.ts");
  const all = await allLooks(sql, Date.parse("2027-02-01T12:00:00Z"));
  assert.ok(!all.ok && all.entries.length > 40 && (all.failed ?? []).every((x) => /could not be read/.test(x)), JSON.stringify(all.failed));
});
