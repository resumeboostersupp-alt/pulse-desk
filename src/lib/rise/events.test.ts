// rise2 item c: events beside rises, on made-up days (events.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as E from "./events.ts";

const flat = (n: number) => new Float64Array(n).fill(100), ev = (o: Partial<Record<E.Kind, number[]>>) => new Map(Object.entries(o)) as Map<E.Kind, number[]>;

test("a one-day rise is looked at on its day and the session before; news two days earlier does not count", () => {
  const s = E.spots(flat(10), flat(10), 4, 5);
  assert.deepEqual(s.days, [4, 5]);
  assert.equal(E.had(E.kindsOn(ev({ results: [5] }), s.days)), "with news");
  assert.equal(E.had(E.kindsOn(ev({ results: [3, 6] }), s.days)), "no event found");
});

test("a longer rise is looked at on its biggest day over SPY and around its lowest close", () => {
  const c = flat(40); for (let i = 10; i < 40; i++) c[i] = 90; c[10] = 80; for (let i = 30; i < 40; i++) c[i] = 150;
  const spy = flat(40), s = E.spots(c, spy, 2, 35);
  assert.deepEqual([s.peak, s.low], [30, 10]);
  assert.deepEqual(s.days, [9, 10, 11, 12, 13, 14, 15, 29, 30]);
  for (let i = 30; i < 40; i++) spy[i] = 200;
  assert.notEqual(E.spots(c, spy, 2, 35).peak, 30, "a day the whole market jumped is not the stock's own");
});

test("routine papers are no explanation", () => {
  assert.equal(E.had(["offering", "insider-forms"]), "only routine papers");
  assert.equal(E.had(["offering", "agreement"]), "with news");
  assert.equal(E.had(E.kindsOn(undefined, [1])), "no event found");
  assert.ok(Object.values(E.FROM_EXPORT).every((k) => ([...E.NEWS, ...E.ROUTINE] as string[]).includes(k)));
});

test("three insider forms within ten sessions make one run", () => {
  assert.deepEqual(E.insiderRuns([1, 5, 9, 10, 30, 31, 45]), [9]);
  assert.deepEqual(E.insiderRuns([1, 6, 11]), []);
});

test("the gain on days of news and the day after, SPY's move taken off", () => {
  const c = Float64Array.from([100, 100, 120, 120, 132]), r = E.gainOnNews(c, flat(5), 0, 4, ev({ results: [2], offering: [4] }));
  assert.deepEqual([r.sessions, Number(r.on.toFixed(4)), Number(r.all.toFixed(4))], [2, 0.1823, 0.2776]);
});

test("the range draws whole months again and is the same every time", () => {
  const cases = Array.from({ length: 200 }, (_, i) => ({ month: `m${i % 10}`, x: i % 2, y: 0.1 })), r = E.monthRange(cases);
  assert.deepEqual(r, E.monthRange(cases));
  assert.ok(Math.abs(r.diff - 0.4) < 1e-9 && r.from <= r.diff && r.to >= r.diff);
});
