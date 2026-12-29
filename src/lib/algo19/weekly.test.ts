import assert from "node:assert/strict";
import { test } from "node:test";
import { canRun, countSlices, inOwnTest, scan, SLICES, WEEKLY, type Row } from "./weekly.ts";

const day = (i: number) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString();
const row = (i: number, series: string, ours = 0.2, group = "Weather"): Row => ({ ticker: `${series}-X-${i}`, group, due: day(i), made: day(i - 1), ours, hoursLeft: 24 });
const many = (days: number, per: number, series: string) => Array.from({ length: days * per }, (_, k) => row(k % days, series));

test("at most twenty slices, each with its own name and family", () => {
  assert.ok(SLICES.length <= 20);
  assert.equal(new Set(SLICES.map((s) => s.name)).size, SLICES.length);
  assert.deepEqual(SLICES.filter((s) => s.whole).map((s) => s.family), ["Weather", "Props", "Climate"]);
});

test("a slice opens at 30 due days of 5 contracts, and a narrow one needs the rest of its family beside it", () => {
  const of = (rows: Row[], name: string) => countSlices(rows).find((c) => c.slice === name);
  const chicago = many(WEEKLY.minDays, 5, "KXHIGHCHI");
  assert.deepEqual(of(chicago, "Weather, all"), { slice: "Weather, all", contracts: 150, days: 30, open: true });
  assert.equal(of(chicago, "Weather, Chicago high")?.days, 0);
  const both = [...chicago, ...many(WEEKLY.minDays, 5, "KXHIGHMIA")];
  assert.equal(of(both, "Weather, Chicago high")?.open, true);
  assert.equal(of(both.filter((r) => r.due !== day(3)), "Weather, Chicago high")?.open, false);
  assert.equal(of(many(40, 4, "KXHIGHCHI"), "Weather, all")?.days, 0);
  assert.equal(of(both, "Props, all")?.contracts, 0);
});

test("under five open slices there is no scan", () => {
  const c = (open: boolean) => ({ slice: "", contracts: 0, days: 0, open });
  assert.equal(canRun([c(true), c(true), c(true), c(true), c(false)]), false);
  assert.equal(canRun([c(true), c(true), c(true), c(true), c(true)]), true);
});

test("a contract written again inside a test's dates is out whole; an unknown family is always out", () => {
  assert.equal(inOwnTest("Weather", "2026-12-14T23:59:59Z"), false);
  assert.equal(inOwnTest("Weather", "2026-12-15T00:00:00Z"), true);
  assert.equal(inOwnTest("Props", "2026-12-23T05:59:59Z"), false);
  assert.equal(inOwnTest("Props", "2026-12-23T06:00:00Z"), true);
  assert.equal(inOwnTest("Sports", "2020-01-01T00:00:00Z"), true);
});

test("the scan names on the earlier days alone, and holds on the later days alone", () => {
  const flat = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? 0.05 : -0.05));
  const weak = (n: number) => flat(n).map((x) => x + 0.06);
  const rest = SLICES.slice(1).map(() => flat(30));
  assert.deepEqual(scan([flat(30), ...rest]), []);
  assert.deepEqual(scan([weak(30), ...rest]).map((x) => [x.slice, x.held]), [[0, true]]);
  assert.deepEqual(scan([[...weak(18), ...flat(12)], ...rest]).map((x) => [x.slice, x.held]), [[0, false]]);
  assert.deepEqual(scan([[...flat(18), ...weak(12)], ...rest]), []);
  assert.deepEqual(scan([weak(29), ...rest]), [], "29 days do not open");
});

test("a sure but tiny miss is not named", () => {
  const tiny = Array.from({ length: 30 }, (_, i) => 0.005 + (i % 2 ? 0.001 : -0.001));
  assert.deepEqual(scan([tiny]), []);
  assert.equal(scan([tiny.map((x) => x * 3)]).length, 1);
});
