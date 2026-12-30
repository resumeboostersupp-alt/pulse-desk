// strat1: the planted mistakes of the closes bench, each a made-up line of prices with a known answer, and the two
// programs beside each other on made-up worlds. Rules: research/strat1/closes-rules.md.
//   node --experimental-strip-types --test src/lib/buytest/closes.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { priceCloses } from "./bench-other.ts";
import { closesCallsOf, doubtsFound, runCloses, type ClosesCall, type ClosesKind, type ClosesName, type ClosesWorld } from "./closes.ts";
import { closesDifferences, roughCloses, secondCloses, strike, worldOf, yahoo } from "../../../scripts/strat1-lib.mjs";

const DAY = 86_400_000, START = Date.parse("2024-01-02T00:00:00Z"), T = 60;
const days = Array.from({ length: T }, (_, t) => START + t * DAY);
/** A line that climbs 1% a day, with changes. */
const line = (f: (t: number, p: number) => number | null = (_, p) => p): Array<[number, number]> => days.flatMap((_, t): Array<[number, number]> => { const c = f(t, 100 * 1.01 ** t); return c === null ? [] : [[t, c]]; });
const name = (x: Partial<ClosesName> = {}): ClosesName => ({ cost: 0, ended: false, rows: line(), doubts: [], windows: [], front: null, contracts: null, ...x });
const world = (n: ClosesName, kind: ClosesKind = "commodity", asOf = T - 1): ClosesWorld => ({ kind, days, asOf, cash: null, names: { A: n } });
const at = (t: number, hold = 5, x: Partial<ClosesCall> = {}): ClosesCall => ({ id: "x", name: "A", seenAt: days[t], hold, ...x });
const one = (n: ClosesName, t = 10, hold = 5, kind: ClosesKind = "commodity", x: Partial<ClosesCall> = {}, asOf = T - 1) => runCloses(world(n, kind, asOf), [at(t, hold, x)]).calls[0];
const near = (x: number | null, y: number, by = 1e-9) => assert.ok(x != null && Math.abs(x - y) <= by, `${x} is not ${y}`);
const old = (n: ClosesName, t: number, hold: number, kind: ClosesKind = "coin") => priceCloses(kind, n.rows.map(([d, c]) => ({ at: days[d], c, contract: null })), days[t], hold, n.cost);

test("a plain call: bought at the next close, sold after the days it asks for, the cost taken once", () => {
  const r = one(name({ cost: 0.01 }));
  assert.deepEqual([r.state, r.e, r.last, r.exit], ["bought", 11, 16, "time"]);
  near(r.before, 1.01 ** 5 - 1); near(r.after, (1.01 ** 5 * 0.995) / 1.005 - 1);
});
test("a hole in the chart does not stretch a hold: days are counted, not rows", () => {
  const n = name({ rows: line((t, p) => (t > 14 && t < 40 ? null : p)) });
  assert.equal(old(n, 10, 5).last, days[41], "the first bench held 30 days and called it 5");
  assert.equal(one(n).why, "hole in the prices");
});
test("a missing day or two is waited out, and the sale is called late", () => {
  const r = one(name({ rows: line((t, p) => (t === 16 || t === 17 ? null : p)) }));
  assert.deepEqual([r.state, r.last, r.exit], ["bought", 18, "sold late"]);
});
test("a faulty print is not a gain, as a buying price or a selling price", () => {
  for (const bad of [11, 16]) {
    const n = name({ rows: line((t, p) => (t === bad ? p * 3 : p)) });
    assert.ok(Math.abs((old(n, 10, 5, "coin").after ?? 0) - (1.01 ** 5 - 1)) > 0.5, "the first bench took it for a price");
    assert.equal(one(n, 10, 5, "coin").why, "doubt: a print that did not hold");
  }
});
test("a rise of a hundred times that stays is a change of units, not a gain", () => {
  const n = name({ rows: line((t, p) => (t >= 13 ? p * 100 : p)) });
  assert.ok((old(n, 10, 5).after ?? 0) > 90);
  assert.equal(one(n, 10, 5, "coin").why, "doubt: a rise too large for a day");
});
test("a great fall that stays is a loss and is kept", () => {
  const r = runCloses(world(name({ rows: line((t, p) => (t >= 13 ? p * 0.1 : p)) }), "coin"), [at(10)]);
  near(r.calls[0].before, 1.01 ** 5 * 0.1 - 1); assert.equal(r.whole.greatFalls, 1);
});
test("a price that stands still for five closes is not a market", () => {
  assert.equal(one(name({ rows: line((t, p) => (t >= 11 && t <= 15 ? 110 : p)) }), 10, 5, "coin").why, "doubt: the price stands still");
  assert.equal(doubtsFound("coin", line((t, p) => (t >= 11 && t <= 14 ? 110 : p))).length, 0, "four are let through");
});
test("a joined chart is priced only between the days it may change contract; with no windows known, never", () => {
  assert.equal(one(name({ windows: [[13, 14]] })).why, "may hold a change of contract");
  assert.equal(one(name({ windows: [[16, 18]] })).why, "may hold a change of contract", "the day of the sale counts");
  assert.equal(one(name({ windows: [[8, 11], [17, 20]] })).state, "bought", "bought after one change, sold before the next");
  assert.equal(one(name({ windows: null })).why, "no contract");
});
/** Two contracts, the second 10% dearer; the front changes on day `r`. */
const two = (r: number, stop = T, x: Partial<ClosesName> = {}) => name({ rows: line((t, p) => (t >= r ? p * 1.1 : p)), windows: null, front: days.map((_, t) => [t, t >= r ? "B" : "A"] as [number, string]), contracts: { A: line((t, p) => (t < stop ? p : null)), B: line((_, p) => p * 1.1) }, ...x });
test("the step between two contracts is not a gain, and the change is paid for", () => {
  const r = one(two(13, T, { cost: 0.01 }));
  near(r.before, 1.01 ** 5 - 1); near(r.after, 1.01 ** 5 * (0.995 / 1.005) ** 2 - 1); assert.equal(r.changes, 1);
  assert.equal(one(two(16)).changes, 0, "no change is made on the day of the sale");
});
test("a contract that stopped trading does not leave a call open for ever", () => {
  assert.equal(one(two(18, 14)).why, "no price for the contract held");
});
test("a coin that stops trading is sold at its last close, and once more counted as lost in full", () => {
  const w = world(name({ ended: true, rows: line((t, p) => (t <= 13 ? p : null)) }), "coin"), r = runCloses({ ...w, names: { ...w.names, B: name() } }, [at(10)]);
  assert.deepEqual([r.calls[0].exit, r.calls[0].state], ["ended", "bought"]); near(r.calls[0].before, 1.01 ** 2 - 1);
  assert.ok((r.whole.cashIfNothing?.mean ?? 0) <= -1);
  assert.equal(one(name({ rows: line((t, p) => (t <= 13 ? p : null)) }), 10, 5, "coin", {}, 16).state, "open", "not known to have ended: it waits");
});
test("a coin seen at its close is bought an hour later at the earliest; a call written afterwards is refused", () => {
  assert.equal(one(name(), 10, 5, "coin").e, 11);
  assert.equal(one(name(), 10, 5, "coin", { seenAt: days[10] + 23.5 * 3_600_000 }).e, 12);
  assert.equal(one(name(), 10, 5, "coin", { writtenAt: days[10] + 1 }).why, "written after it says it was seen");
});
test("a stored bar carries the moment it began: the loader gives the moment it closed, summer and winter", () => {
  const w = worldOf("coin", { A: [["2024-07-01", 1], ["2024-07-02", 2]] }, () => 0.01).world;
  assert.equal(w.days[0], Date.parse("2024-07-02T00:00:00Z"));
  assert.equal(new Date(strike("2024-07-01", 24, "Europe/London")).toISOString(), "2024-07-01T23:00:00.000Z");
  assert.equal(new Date(strike("2024-01-05", 17, "America/New_York")).toISOString(), "2024-01-05T22:00:00.000Z");
});
test("currencies have no weekend closes, and coins have", () => {
  const l: Record<string, Array<[string, number]>> = { A: [["2024-07-05", 1], ["2024-07-06", 1.1], ["2024-07-08", 1.2]] };
  assert.deepEqual(worldOf("currency", l, () => 0).world.names.A.rows, [[0, 1], [1, 1.2]]);
  assert.equal(worldOf("coin", l, () => 0).world.days.length, 4);
});
test("a day a file holds twice is one day", () => {
  assert.deepEqual(worldOf("coin", { A: [["2024-07-05", 1], ["2024-07-06", 2], ["2024-07-06", 2], ["2024-07-07", 3]] }, () => 0).world.names.A.rows, [[0, 1], [1, 2], [2, 3]]);
});
test("the newest stored bar was still running when it was fetched, and is dropped", async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs"), { tmpdir } = await import("node:os"), dir = mkdtempSync(`${tmpdir()}/closes-`);
  try {
    writeFileSync(`${dir}/a.json`, JSON.stringify({ chart: { result: [{ meta: { exchangeTimezoneName: "UTC" }, timestamp: [0, 1, 2].map((d) => 1.7e9 + d * 86400), indicators: { quote: [{ close: [5, null, 7] }] } }] } }));
    assert.deepEqual(yahoo(`${dir}/a.json`), [["2023-11-14", 5]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("a strategy sees nothing after the day it is asked on", () => {
  const w = world(name()); let newest = 0;
  const calls = closesCallsOf(w, (v) => { const p = v.past("A", 3); newest = p[2]; assert.equal(p.length, 3); return [{ name: "A", hold: 5 }]; }, [20]);
  near(newest, 100 * 1.01 ** 20); assert.equal(calls[0].seenAt, days[20]);
});
test("the two programs agree on made-up worlds full of trouble", (t) => {
  const set = Array.from({ length: 12 }, (_, i) => roughCloses(410_000 + i));
  let outs; try { outs = secondCloses(set.map((x) => ({ ...x.world, calls: x.calls }))); } catch (e) { if (/ENOENT/.test(String(e))) return t.skip("no python here"); throw e; }
  set.forEach((x, i) => assert.deepEqual(closesDifferences(runCloses(x.world, x.calls), outs[i]), []));
});
