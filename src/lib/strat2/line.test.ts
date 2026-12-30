import assert from "node:assert/strict";
import { test } from "node:test";
import { cashOf, gainOf, leftYield, linesOf, parseH15, worth, type YieldDay } from "./line.ts";

const near = (a: number | null, b: number, e = 1e-12) => assert.ok(a !== null && Math.abs(a - b) < e, `${a} is not ${b}`);
test("a bond bought at par is worth par at once, earns its yield if nothing moves, and loses more the longer it is when yields rise", () => {
  for (const n of [2, 5, 10, 30]) { near(worth(n, 0.04, 0.04, 0), 1); near(worth(n, 0.04, 0.04, 365.25 / 2), 1.02); near(worth(n, 0.04, 0, 0), 1 + 0.04 * n); }
  // by hand: 2 after half a year and 102 after a year, at 6% a year
  near(worth(1, 0.04, 0.06, 0), 0.02 / 1.03 + 1.02 / 1.03 ** 2);
  const fall = [2, 5, 10, 20, 30].map((n) => 1 - worth(n, 0.05, 0.06, 0));
  assert.deepEqual(fall, fall.slice().sort((a, b) => a - b));
});
test("the length that is left sits between two published lengths, and a length that was not published gives nothing", () => {
  const y = { 5: 4, 7: 4.4, 10: 5 }, a: YieldDay = { day: "2020-01-02", y }, b: YieldDay = { day: "2020-01-03", y };
  near(leftYield(b, 10, 365.25), 4.8); near(leftYield({ day: "", y: { 5: 4, 10: 5 } }, 10, 365.25), 4.8);
  near(gainOf(10, a, b), worth(10, 0.05, (5 - 0.6 / 365.25 / 3) / 100, 1) - 1); assert.equal(gainOf(20, a, b), null);
});
const head = Array.from({ length: 6 }, (_, i) => `h${i}`).join("\n");
const row = (d: string, x: Record<number, number | string>) => [d, ...[0, 0, 0, 1, 2, 3, 5, 7, 10, 20, 30].map((n) => (n ? (x[n] ?? "") : ""))].join(",");
test("gaps stay gaps: the long line steps from the 20-year to the 30-year and back, and made-up 30-year figures are not read", () => {
  const y = { 1: 5, 2: 5, 3: 5, 5: 5, 7: 5, 10: 5 };
  const rows = parseH15([head, row("1986-12-30", { ...y, 20: 6, 30: 6 }), row("1986-12-31", { ...y, 20: 6, 30: 6 }), row("1987-01-01", { 10: "ND" }), row("1987-01-02", { ...y, 30: 7 }), row("1993-10-01", { ...y, 20: 6, 30: 7 }), row("1993-10-04", { ...y, 20: 6, 30: 7 }), row("2002-02-15", { ...y, 30: 6 }), row("2002-02-19", { ...y, 30: 6 }), row("2026-12-02", y)].join("\n")), l = linesOf(rows);
  assert.equal(rows.length, 7, "a holiday and a day after the last are not rows"); assert.equal(rows[6].y[30], undefined);
  assert.deepEqual(l.gain[20].map((x) => x !== null), [false, true, false, false, true, false, false]);
  assert.equal(l.gain.long[1], l.gain[20][1]); assert.equal(l.gain.long[2], l.gain[30][2]); assert.ok((l.gain.long[2] as number) < -0.1);
  assert.equal(l.gain.long[4], l.gain[20][4]); assert.equal(l.gain.long[6], null);
});
test("bills: 91 days at a discount rate give back what was taken off", () => {
  near(cashOf(["2020-01-01", "2020-04-01"], [["2019-12-31", 4], ["2020-04-01", 9]])[1], 100 / (1 - (0.04 * 91) / 360), 1e-9);
  assert.throws(() => cashOf(["2020-01-01", "2020-01-02"], [["2020-01-02", 4]]));
});
