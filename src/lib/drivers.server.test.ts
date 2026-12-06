// The drivers forward record's arithmetic: which rows are written down, when a day falls due, and how a day is graded
// against the base rate and momentum. No network, no database.
//
//   node --experimental-strip-types --test src/lib/drivers.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB } from "./test-pglite.ts";
import type { FrozenFit } from "./drivers.ts";
import type { DriverInput } from "./drivers-live.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./drivers.server.ts");

const fit: FrozenFit = { beta: [0, 0], mean: [0], sd: [1], month: "2026-10", n: 10 };
// A 21-feature fit with every coefficient 0 gives exactly the intercept.
const flat = (b0: number): FrozenFit => ({ beta: [b0, ...Array(21).fill(0)], mean: Array(21).fill(0), sd: Array(21).fill(1), month: "2026-10", n: 10 });

const row = (symbol: string, at: string, kind: DriverInput["kind"] = "equity"): DriverInput =>
  ({
    symbol, name: symbol, kind, lists: ["explosive"], sector: null,
    price: { v: 10, src: "x", at }, chg: { v: 0.01, src: "x", at }, ret20: { v: 0.05, src: "x", at },
    fromHigh: null, rvol: null, above20: null, rvol2in5: null, up5: null, gap: null, dollarVol: null, highTightFlag: null,
    squeeze: null, options: null, media: null, health: null, analyst: null, supply: null, halts: null, sectorRel5: null, catalysts: [], today: at,
  }) as DriverInput;

test("the record keeps charted stocks of the day only, with each model's chance", () => {
  const view = { list: "explosive", rows: [row("AAA", "2026-12-07"), row("OLD", "2026-12-04"), row("BTC-USD", "2026-12-07", "coin")], ranks: {} } as unknown as Parameters<typeof S.recordFrom>[0];
  const rec = S.recordFrom(view, { fit: flat(0), mom: { ...fit, beta: [0, 0] }, base: 0.5 }, "2026-12-07");
  assert.deepEqual(rec.rows.map((r) => r.s), ["AAA"]);
  assert.equal(rec.rows[0].p, 0.5);
  assert.equal(rec.rows[0].m, 0.5);
  assert.equal(rec.registerId, "2026-12-07-drivers-ensemble-forward");
});

test("a day falls due after five sessions and the close of the sixth", () => {
  assert.equal(S.dueAt("2026-12-07"), "2026-12-15T21:00:00.000Z");
});

test("grading: Brier gain against the base rate and momentum, only where five closes exist", () => {
  const rec = { version: "v", registerId: "r", day: "2026-12-07", b: 0.5, fitMonth: null, rows: [{ s: "UP", close: 10, p: 0.8, m: 0.5, filled: [] }, { s: "DOWN", close: 10, p: 0.8, m: 0.5, filled: [] }, { s: "SHORT", close: 10, p: 0.8, m: 0.5, filled: [] }] };
  const days = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"];
  const closes = new Map([
    ["UP", { days, closes: [10, 10, 10, 10, 10, 11] }],
    ["DOWN", { days, closes: [10, 10, 10, 10, 10, 9] }],
    ["SHORT", { days: days.slice(0, 3), closes: [10, 10, 10] }],
  ]);
  const g = S.gradeRecord(rec, closes);
  assert.equal(g.n, 2);
  assert.deepEqual(g.ys, [1, 0]);
  // UP: (0.5-1)^2 - (0.8-1)^2 = 0.21; DOWN: 0.25 - 0.64 = -0.39; mean -0.09.
  assert.ok(Math.abs((g.gainBase ?? 0) + 0.09) < 1e-12);
  assert.ok(Math.abs((g.gainMom ?? 0) + 0.09) < 1e-12);
  assert.equal(S.gradeRecord({ ...rec, rows: [] }, closes).gainBase, null);
});
