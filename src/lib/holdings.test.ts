import assert from "node:assert/strict";
import { test } from "node:test";
import { gainOn, holdingStatus, parseHoldings, trendUseful } from "./holdings.ts";
import type { TrendRow } from "./trend.ts";

const stretch = { months: 100, afterUp: 0, afterDown: 0, gap: 0, t: 0 };
const trend = (alwaysFall: number, trendFall: number): TrendRow => ({
  kind: "equity", rule: "mom12", names: 10, from: "2001", to: "2026", first: stretch, second: stretch,
  always: { yearly: 0.1, swing: 0.2, ratio: 0.5, worstFall: alwaysFall },
  trend: { yearly: 0.09, swing: 0.12, ratio: 0.75, worstFall: trendFall },
  verdict: "no edge",
});
const base = { kind: "equity", symbol: "ABC", listed: null, left: false, listKnown: true, up12: true, trend: trend(-0.5, -0.25), holdRule: { medianStay: 2, meanStay: 3.8 } };

test("a name on the list is held, and one that just left is an exit", () => {
  assert.equal(holdingStatus({ ...base, listed: { months: 3, rank: 12, of: 2000 } }).state, "hold");
  assert.equal(holdingStatus({ ...base, left: true }).state, "exit");
  // An exit says the edge is gone, and says what dropped-off stocks then did.
  const exit = holdingStatus({ ...base, left: true, leftAfter: { first: 0.003, second: 0.0004, verdict: "no different" } });
  assert.match(exit.why[1], /about the same as the average stock/);
  assert.match(exit.why[1], /not that the stock is expected to fall/);
});

test("an unconfirmed rule is called a lead, with the reason", () => {
  const status = holdingStatus({ ...base, listed: { months: 3, rank: 12, of: 2000 }, confirmed: false, outsideNote: "no edge on complete data." });
  assert.equal(status.headline, "On the list: a lead, not proven");
  assert.ok(status.why.some((line) => line.includes("no edge on complete data")));
});

test("a stock that is neither gets no rule, never a made-up call", () => {
  const status = holdingStatus(base);
  assert.equal(status.state, "none");
  assert.match(status.why[0], /says nothing for or against/);
  assert.match(status.why[0], /only a lead/);
});

test("below the year-ago level is a caution only where the trend rule earned it", () => {
  assert.equal(holdingStatus({ ...base, up12: false }).state, "caution");
  assert.equal(holdingStatus({ ...base, up12: false, trend: trend(-0.5, -0.45) }).state, "none");
  assert.equal(trendUseful(trend(-0.5, -0.45)), false);
  // On the list but below the level: still not an exit, but flagged.
  assert.equal(holdingStatus({ ...base, up12: false, listed: { months: 1, rank: 5, of: 2000 } }).state, "caution");
});

test("without a stored ranking nothing is read as an exit", () => {
  assert.equal(holdingStatus({ ...base, listKnown: false, left: true }).state, "none");
});

test("other markets have no hold or sell rule", () => {
  const status = holdingStatus({ ...base, kind: "crypto", symbol: "BTC", listed: { months: 2, rank: 1, of: 10 } });
  assert.equal(status.state, "none");
});

test("gain and stored lists are read defensively", () => {
  assert.equal(gainOn(100, 110)?.toFixed(2), "0.10");
  assert.equal(gainOn(0, 110), null);
  assert.deepEqual(parseHoldings("not json"), []);
  assert.deepEqual(parseHoldings('{"a":1}'), []);
  assert.equal(parseHoldings('[{"id":"A","symbol":"A","name":"A","kind":"equity","paid":5,"since":"2026-11-30"},{"id":3}]').length, 1);
});

import { aboveTenMonth, monthEndCheck, nextExitLevel } from "./portfolio.ts";
import { sellCall } from "./holdings.ts";

test("the next check's level is exact: a close above it keeps the rule in, a close below turns it out", () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let run = 0; run < 200; run += 1) {
    const closes = Array.from({ length: 14 }, () => 50 + 100 * rand());
    const level = nextExitLevel(closes)!;
    assert.equal(aboveTenMonth([...closes, level * 1.001]), true);
    assert.equal(aboveTenMonth([...closes, level * 0.999]), false);
  }
  assert.equal(nextExitLevel([1, 2, 3]), null);
});

test("the check falls on the last weekday of the month", () => {
  assert.equal(monthEndCheck("2026-12-01"), "2026-12-31");
  assert.equal(monthEndCheck("2026-10-10"), "2026-10-30");
  assert.equal(monthEndCheck("2027-01-15"), "2027-01-29");
});

test("the sell reading follows the rule and never claims a rule it does not have", () => {
  const fund = { symbol: "SPY", price: 110, up: true, line: 100, exit: 100, checkOn: "2026-12-31" };
  assert.equal(sellCall("SPY", fund, null).state, "in");
  assert.equal(sellCall("SPY", { ...fund, price: 95 }, null).state, "watch");
  assert.equal(sellCall("SPY", { ...fund, up: false }, null).state, "out");
  const none = sellCall("NVDA", undefined, null);
  assert.equal(none.state, "none");
  assert.match(none.headline, /No tested rule/);
  assert.ok(sellCall("SPY", fund, { pass: false }).lines.some((l) => /holding less stock/.test(l)));
  assert.ok(!sellCall("SPY", fund, { pass: true }).lines.some((l) => /holding less stock/.test(l)));
  assert.ok(sellCall("SPY", fund, null).lines.some((l) => /not advice/.test(l)));
});

test("the holdings cap is enforced when adding, with a message, and dates are the visitor's own and checked (audit M10, L6)", async () => {
  const { addHolding, daysHeld, isDay, localDay, MAX_HOLDINGS, parseHoldings } = await import("./holdings.ts");
  const market = (k: number) => ({ id: `m${k}`, symbol: `S${k}`, name: `Stock ${k}`, kind: "equity" });
  let list: ReturnType<typeof parseHoldings> = [];
  for (let k = 0; k < MAX_HOLDINGS; k++) list = addHolding(list, market(k), 10, "2026-12-04").list;
  assert.equal(list.length, MAX_HOLDINGS);
  const over = addHolding(list, market(99), 10, "2026-12-04");
  assert.equal(over.list.length, MAX_HOLDINGS, "nothing added past the cap");
  assert.match(over.refused ?? "", /at most 40/);
  // Whatever was accepted survives a reload.
  assert.equal(parseHoldings(JSON.stringify(list)).length, MAX_HOLDINGS);
  assert.equal(addHolding(list, market(3), 10).refused, null, "already held: nothing to say");
  assert.match(addHolding([], market(1), 0).refused ?? "", /above zero/);
  // The visitor's own date: 9 pm in New York on the 4th is the 4th there, even though it is the 5th in UTC.
  const evening = new Date(2026, 11, 4, 21, 0);
  assert.equal(localDay(evening), "2026-12-04");
  assert.equal(addHolding([], market(1), 12.5, localDay(evening)).list[0].since, "2026-12-04");
  // A broken stored date is blanked, never shown as "NaN days".
  const parsed = parseHoldings(JSON.stringify([{ id: "a", symbol: "A", name: "A", kind: "equity", paid: 1, since: "nonsense" }, { id: "b", symbol: "B", name: "B", kind: "equity", paid: 1, since: "2026-02-30" }]));
  assert.deepEqual(parsed.map((h) => h.since), ["", ""]);
  assert.equal(daysHeld("", "2026-12-04"), null);
  assert.equal(daysHeld("2026-12-01", "2026-12-04"), 3);
  assert.equal(isDay("2026-12-04"), true);
  assert.equal(isDay("2026-13-01"), false);
});

test("parseHoldings keeps a positive quantity and drops a bad one", () => {
  const rows = parseHoldings(JSON.stringify([
    { id: "A", symbol: "A", name: "A", kind: "equity", paid: 1, since: "2026-01-02", qty: 3 },
    { id: "B", symbol: "B", name: "B", kind: "equity", paid: 1, since: "2026-01-02", qty: -1 },
    { id: "C", symbol: "C", name: "C", kind: "equity", paid: 1, since: "2026-01-02", qty: "x" },
  ]));
  assert.equal(rows[0].qty, 3);
  assert.equal("qty" in rows[1], false);
  assert.equal("qty" in rows[2], false);
});
