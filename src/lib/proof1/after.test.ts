// proof1: the sums on made-up prices, against answers worked out by hand, and against the second program's stored answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, downLine, LINE, WINDOWS, type Followed, type Window } from "./after.ts";
import { byHand, CASES, days } from "./made-up.ts";

const x = byHand(), D = days(100).map((s) => s.day), got = after(x);
const of = (symbol: string, list = "a"): Followed => got.picks.find((p) => p.symbol === symbol && p.list === list)!;
const w = (symbol: string, h: Window) => of(symbol).windows![h];
const near = (a: number | null | undefined, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("the lines: a fall is as large as the rise that makes it good", () => {
  assert.deepEqual(WINDOWS.map((h) => (-100 * downLine(h)).toFixed(1)), ["13.0", "20.0", "28.6", "42.9"]);
  for (const h of WINDOWS) near((1 + LINE[h]) * (1 + downLine(h)), 1);
  const entry = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries?: unknown[] } | unknown[]);
  const e = ((Array.isArray(entry) ? entry : entry.entries) as Array<{ id: string; exploded: { up: string } }>).find((r) => r.id === "2027-01-01-proof1-what-happened-to-our-picks")!;
  assert.match(e.exploded.up, /15% within 1 session, 25% within 5, 40% within 21, 75% within 63/);
});
test("a split is no fall; the same step with no split stored is in doubt and on a line of its own; settled as real, it counts", () => {
  near(of("SPLIT").newest![0], 0.04);
  assert.deepEqual([w("SPLIT", 21).down, of("SPLIT").doubt], [null, []]);
  assert.deepEqual([of("UNTOLD").doubt, w("UNTOLD", 1).doubt, w("UNTOLD", 21).doubt], [[D[2]], false, true]);
  assert.deepEqual([of("REAL").doubt, w("REAL", 21).up], [[], D[2]]);
});
test("a stock that stops trading stays in, at its last price and also at nothing; one bought for cash only at its last price", () => {
  near(w("STOPS", 63).end[0], -0.4);
  assert.deepEqual([w("STOPS", 1).stopped, w("STOPS", 63).stopped, w("STOPS", 63).nothing, w("STOPS", 63).down], [false, true, true, null]);
  assert.deepEqual([w("BOUGHT", 21).stopped, w("BOUGHT", 21).nothing, w("BOUGHT", 5).up], [true, false, D[2]]);
  assert.deepEqual([w("QUIET", 5).stopped, w("QUIET", 5).nothing, w("QUIET", 5).end[1]], [true, true, D[2]]);
});
test("up 40% and back counts as up, and as given back; a fall is found by the fair line before the same-percent one", () => {
  assert.deepEqual([w("JUMP", 21).up, w("JUMP", 21).gaveBack, of("JUMP").best![1]], [D[3], true, D[3]]);
  near(of("JUMP").best![0], 0.4);
  assert.deepEqual([w("FALL", 21).down, w("FALL", 21).plainDown, w("PLAIN", 21).plainDown], [D[4], null, D[2]]);
  assert.deepEqual([w("BOTH", 5).down, w("BOTH", 5).up, w("BOTH", 5).first], [D[1], D[5], "down"]);
});
test("missing days: the first trade within six sessions begins it, the next close within five ends it, none at all is 'not bought'", () => {
  assert.deepEqual(of("GAPS").start, { day: D[3], price: 10, at: "open" });
  assert.deepEqual([w("GAPS", 5).end[1], w("GAPS", 5).stopped], [D[8], false]);
  assert.deepEqual([of("NEVER").state, of("NEVER").windows], ["not bought", null]);
});
test("a payout is added back; a renamed company goes on under its new name; a ticker another company took over ends the pick", () => {
  near(w("PAYS", 21).end[0], 0.28);
  near(after({ ...x, payoutsHeld: false }).picks.find((p) => p.symbol === "PAYS")!.newest![0], -0.02);
  near(of("OLDCO").newest![0], 0.4);
  assert.equal(of("OLDCO").gone, null);
  assert.deepEqual([of("TAKEN").gone, of("TAKEN").newest![1]], [D[3], D[2]]);
});
test("bought at the close where the opening prices have not passed their check: the first window is the next session", () => {
  const p = after({ ...x, openChecked: false }).picks.find((q) => q.symbol === "JUMP")!;
  assert.deepEqual([p.start, p.windows![1].end[1]], [{ day: D[1], price: 51, at: "close" }, D[2]]);
});
test("too early is too early whichever way it went, and every table adds up", () => {
  const early = after({ ...x, through: D[4] }), a = early.table.a;
  assert.deepEqual([a[21].n, a[21].up, a[21].down, a[21].alreadyUp > 0, a[21].alreadyDown > 0], [0, 0, 0, true, true]);
  // Nothing after the last finished session is used, though the prices are there.
  assert.ok(early.picks.every((p) => !p.newest || p.newest[1] <= D[4]));
  for (const [, input] of Object.entries(CASES())) for (const l of Object.values(after(input).table)) for (const h of WINDOWS) {
    const r = l[h];
    assert.equal(r.picks, r.notBought + r.waiting + r.tooEarly + r.doubt + r.n);
    assert.equal(r.n, r.up + r.down - r.both + r.neither);
  }
});
test("one stock on two lists is a pick on each, and the lists are never added up", () => {
  assert.deepEqual([got.table.a[21].up, got.table.b[21].up, got.table.b[21].picks, got.table.b[21].waiting, got.table.b[21].tooEarly], [3, 1, 3, 1, 1]);
  assert.deepEqual(Object.keys(got.table), ["a", "b"]);
});
test("the second program, written from the rules page alone, gives the same answers", () => {
  const second = JSON.parse(readFileSync(new URL("../../../research/proof/second/made-up.json", import.meta.url), "utf8")) as Record<string, unknown>;
  let numbers = 0;
  const same = (a: unknown, b: unknown, at: string): void => {
    if (typeof a === "number" && typeof b === "number") { numbers++; assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)), `${at}: ${a} and ${b}`); return; }
    if (a && b && typeof a === "object" && typeof b === "object") { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`); return; }
    assert.equal(a, b, at);
  };
  for (const [name, input] of Object.entries(CASES())) same(JSON.parse(JSON.stringify(after(input))), second[name], name);
  assert.ok(numbers > 1000);
});
