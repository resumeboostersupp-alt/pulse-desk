import assert from "node:assert/strict";
import { test } from "node:test";
import { askMonthEnd, askShort, callsOf, ifStill, judge, levelOf, monthEnds, runs, SPAN, stage, worldOf, type Bonds, type Read } from "./batch.ts";
import { runCloses } from "../buytest/closes.ts";
import { lots } from "../buytest/worlds.ts";
import { linesOf, type YieldDay } from "./line.ts";

/** Weekdays of made-up curves. */
function made(n: number, seed: number): Bonds {
  const r = lots(seed), rows: YieldDay[] = []; let base = 5, tilt = 0.1;
  for (let t = Date.parse("1962-01-02T00:00:00Z"); rows.length < n; t += 86_400_000) {
    const d = new Date(t); if ([0, 6].includes(d.getUTCDay())) continue;
    base = Math.max(2, base + 0.05 * r.normal()); tilt = 0.995 * tilt + 0.01 * r.normal();
    rows.push({ day: d.toISOString().slice(0, 10), y: Object.fromEntries([1, 2, 3, 5, 7, 10, 20, 30].map((k) => [k, base + tilt * Math.log(k)])) });
  }
  return { rows, lines: linesOf(rows), cash: rows.map((_, i) => 100 * 1.0001 ** i), bills: rows.map((x) => [x.day, (x.y[1] as number) - 0.3] as const) };
}
const b = made(3600, 7);
test("a month end is the last published day of a month that is over, and a run ends with a change of name or a month left out", () => {
  assert.deepEqual(monthEnds(["2020-01-30", "2020-01-31", "2020-02-03", "2020-02-27", "2020-03-02"]), [1, 3]);
  const d = (a: number, name: string) => ({ a, name, hold: 1 });
  assert.equal(runs([1, 2, 3, 4], [d(1, "2"), d(2, "2"), d(4, "2")]), 2); assert.equal(runs([1, 2, 3, 4], [d(1, "2"), d(2, "5"), d(3, "5")]), 2);
});
test("no decision changes when later days do", () => {
  const cut = 3000, late = made(3600, 9), rows = b.rows.map((x, i) => (i <= cut ? x : late.rows[i])), c: Bonds = { ...b, rows, lines: linesOf(rows), bills: b.bills.map((x, i) => (i <= cut ? x : late.bills[i])) };
  for (const q of ["Q1", "Q2", "Q3"] as const) {
    const f = (z: Bonds) => { const s = stage(z, q).asked, d = s.decisions.filter((x) => x.a <= cut); assert.ok(d.length > 3, `${q} has ${d.length}`); return JSON.stringify([d, s.amounts?.slice(0, d.length)]); };
    assert.equal(f(b), f(c), q);
  }
});
test("a position runs from the day after one month end to the day after the next, with no day twice", () => {
  const s = stage(b, "Q2"), p = runCloses(s.world, s.calls).calls;
  assert.ok(p.length > 100);
  p.forEach((c, i) => { if (c.state !== "bought") return; assert.equal(c.e, (c.a as number) + 1); if (i && p[i - 1].state === "bought") assert.equal(p[i - 1].last, c.e); });
});
test("the length that gains most is a longer one on a rising curve and the shortest on a falling one", () => {
  const q = (t: number): YieldDay => ({ day: "2000-01-31", y: Object.fromEntries([1, 2, 3, 5, 7, 10, 20, 30].map((n) => [n, 5 + t * Math.log(n)])) }), up = ifStill(q(0.5))!, down = ifStill(q(-0.5))!;
  assert.ok(up.long > up["2"]); assert.ok(down["2"] > down.long); assert.equal(ifStill({ day: "", y: { 5: 4, 10: 5, 20: 5 } }), null);
});
test("the short bond in a larger amount pays the bill rate and the extra on what is borrowed", () => {
  const g = b.lines.gain, x = askShort(b, g[2], g[10], 0), y = askShort(b, g[2], g[10], 0.005), k = x.amounts![0], at = (i: number) => Date.parse(b.lines.days[x.level[i][0]]), days = (at(1) - at(0)) / 86_400_000;
  assert.ok(k > 1); assert.equal(x.level[0][0], x.decisions[0].a + 1); assert.ok(Math.abs((x.level[1][1] - y.level[1][1]) / 100 - ((k - 1) * 0.005 * days) / 365) < 1e-12);
});
test("the last four days: bought four days before the month's last close, decided the day before", () => {
  const d = askMonthEnd(b).decisions[0];
  assert.equal(b.lines.days[d.a + 5].slice(0, 7), "1962-02"); assert.equal(b.lines.days[d.a + 6].slice(0, 7), "1962-03"); assert.equal(d.hold, 4);
});
test("the two calls that mark the span are refused and widen the yardstick only", () => {
  const w = worldOf(b.lines.days, b.cash, { "10": levelOf(b.lines.gain[10]) }, 0), d = [{ a: 1000, name: "10", hold: 20 }], one = runCloses(w, callsOf(w, d)), two = runCloses(w, callsOf(w, d, [500, 2500]));
  assert.equal(two.whole.refused["no such name"], 2); assert.equal(one.calls[0].after, two.calls[0].after); assert.equal(one.calls[0].own, null); assert.ok(two.calls[0].own !== null); assert.equal(two.calls[1].id, `500 ${SPAN}`);
});
test("a pass needs every bar, and a wide range is said not to tell", () => {
  const part = (mean: number, error: number, halves: [number, number] = [1, 1]) => { const s = { days: 400, mean, error, degrees: 390, t: mean / error, p: 0.01, calls: 400, middle: 0, shareAhead: 0.5, worstTenth: 0 }; return { over: "own", before: s, after: s, halves }; };
  const read = (...parts: ReturnType<typeof part>[]): Read => ({ id: "Q1", calls: 400, counts: {}, refused: {}, cost: 0, from: "", to: "", parts, p: 0.01 }), fund = read(part(0.001, 0.01)), v = (r: Read, f = fund, adj = 0.01) => judge(r, f, adj).verdict;
  assert.equal(v(read(part(0.004, 0.001))), "passed"); assert.equal(v(read(part(0.004, 0.001)), fund, 0.06), "cannot tell"); assert.equal(v(read(part(0.004, 0.001), part(0.0001, 0.001))), "cannot tell");
  assert.equal(v(read(part(0.004, 0.001, [1, -1]))), "cannot tell"); assert.equal(v(read(part(0.004, 0.001)), read(part(-1, 1))), "cannot tell"); assert.equal(v(read(part(-0.001, 0.0005))), "did not pass");
});
