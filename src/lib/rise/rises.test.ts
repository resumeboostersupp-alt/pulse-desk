// rise1: the registered list of big rises on made-up markets (rises.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionNumber, type Doubt } from "./bars.ts";
import * as R from "./rises.ts";

function days(from: string, n: number): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < n; t += 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (sessionNumber(d) > sessionNumber(new Date(t - 86_400_000).toISOString().slice(0, 10))) out.push(d);
  }
  return out;
}
const d = days("2016-01-04", 90);
const stock = (s: string, price: (i: number) => number, o: Partial<R.Stock> = {}): R.Stock => ({ s, sector: "Technology", d, c: d.map((_, i) => price(i)), traded: d.map((_, i) => price(i)), vol: d.map(() => 200_000), doubts: [], ...o });
const crowd = (n: number, price: (i: number) => number = () => 30) => Array.from({ length: n }, (_, i) => stock(`P${String(i).padStart(3, "0")}`, price));
const spy = { d, c: d.map(() => 200) };

test("a jump is listed on the first day it reaches the line, once a window, with the gain of that day", () => {
  const r = R.findRises(spy, [...crowd(70), stock("UP", (i) => (i < 40 ? 30 : i < 45 ? 36 : 60))]);
  const got = r.rises.main.map((x) => [x.s, x.w, x.from, x.to, Number(x.gain.toFixed(3))]);
  assert.deepEqual(got, [["UP", 1, d[39], d[40], 0.2], ["UP", 1, d[44], d[45], 0.667], ["UP", 21, d[24], d[45], 1], ["UP", 63, d[14], d[77], 1]], "the 63-session window opens once 15 days of trading are behind its start");
});

test("a rise the like stocks shared is not listed, and one SPY shared is not either", () => {
  const up = (i: number) => (i < 40 ? 30 : 60);
  assert.equal(R.findRises(spy, crowd(70, up)).rises.main.length, 0);
  assert.equal(R.findRises({ d, c: d.map((_, i) => (i < 40 ? 200 : 400)) }, [...crowd(70), stock("UP", up)]).rises.main.length, 0);
});

test("the start decides the list: price as traded then and dollars a day; too few like stocks is counted apart", () => {
  const up = (i: number) => (i < 40 ? 30 : 60);
  const cheapThen = stock("CHEAP", up, { traded: d.map((_, i) => up(i) / 10) }), thin = stock("THIN", up, { vol: d.map(() => 1000) });
  const r = R.findRises(spy, [...crowd(70), ...crowd(70).map((s, i) => ({ ...s, s: `S${i}`, traded: s.traded.map(() => 3) })), cheapThen, thin]);
  assert.ok(r.rises.main.every((x) => x.s !== "CHEAP" && x.s !== "THIN"));
  assert.ok(["CHEAP", "THIN"].every((s) => r.rises.small.some((x) => x.s === s)));
  const few = R.findRises(spy, [...crowd(10), stock("UP", up)]);
  assert.deepEqual([few.rises.main.length, few.counts.main[21].noMatch], [0, 1]);
});

test("a doubt in the window or two sessions from it takes the rise out and counts it", () => {
  const doubt = (day: string): Doubt[] => [{ day, kind: "split-size step", ratio: 2 }], up = (i: number) => (i < 40 ? 30 : 60);
  const run = (day: string) => R.findRises(spy, [...crowd(70), stock("UP", up, { doubts: doubt(day) })]);
  const near = run(d[42]), far = run(d[43]);
  assert.equal(near.counts.main[1].suspect["split-size step"], 1);
  assert.equal(far.counts.main[1].rises, 1);
});

test("a rise that touches the held-back years leaves only a number", () => {
  const h = days("2022-12-01", 90), at = (x: R.Stock): R.Stock => ({ ...x, d: h });
  const r = R.findRises({ d: h, c: spy.c }, [...crowd(70), stock("UP", (i) => (i < 40 ? 30 : 60))].map(at));
  assert.deepEqual([r.rises.main.length, r.counts.main[1].rises, r.counts.main[1].heldBack, r.counts.main[1].overSpyLine], [0, 0, 1, 0]);
  assert.ok(!JSON.stringify([r.rises, r.suspects]).includes("UP"));
  assert.ok(R.touchesHeldBack("2021-01-04", "2026-01-05") && !R.touchesHeldBack("2022-11-30", "2022-12-30") && !R.touchesHeldBack("2025-01-02", "2025-01-03"));
});

test("too many missing sessions between is no window; the middle of an even count is the mean of two", () => {
  const gone = stock("UP", (i) => (i < 40 ? 30 : 60)), keep = d.map((_, i) => i).filter((i) => i < 36 || i > 38);
  const cut: R.Stock = { ...gone, d: keep.map((i) => d[i]), c: keep.map((i) => gone.c[i]), traded: keep.map((i) => gone.traded[i]), vol: keep.map((i) => gone.vol[i]) };
  assert.equal(R.findRises(spy, [...crowd(70), cut]).rises.main.filter((x) => x.w === 21 && x.to === d[40]).length, 0);
  assert.deepEqual([R.middle([1, 2, 3, 10]), R.middle([1, 2, 9])], [2.5, 2]);
});

test("a day without a SPY close starts and ends no window; the others are untouched", () => {
  const up = stock("UP", (i) => (i < 40 ? 30 : 60)), hole = { d, c: d.map((_, i) => (i === 40 ? Number.NaN : 200)) };
  const one = R.findRises(hole, [...crowd(70), up]).rises.main.filter((x) => x.w === 1);
  assert.deepEqual(one, []);
  assert.ok(R.findRises(hole, [...crowd(70), up]).rises.main.some((x) => x.w === 21 && x.to === d[41]));
});
