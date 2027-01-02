// kpm197 (register 2027-01-02-kpm197-grading-room-for-game-bets): which closed bets wait one grading call, and that it is never one the
// site has not asked about or is late with, never more than is needed and never so many that a request goes empty.
//   node --experimental-strip-types --test src/lib/kpm197/room.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { addCall, ROOM, waiters, type Calls, type DueBet } from "./room.ts";

const due = (n: number, over: (i: number) => Partial<DueBet> = () => ({})): DueBet[] => Array.from({ length: n }, (_, i) => ({ id: `D${i + 1}`, place: i + 1, late: false, said: "pending", ...over(i + 1) }));

test("a full queue: as many wait as names lack a place, the last of the queue first", () => {
  assert.deepEqual(waiters(due(300), 0, 3), ["D300", "D299", "D298"]);
  assert.equal(waiters(due(300), 0, 200).length, ROOM.most);
  assert.deepEqual(waiters([...due(300)].reverse(), 0, 1), ["D300"], "the order of the rows does not matter, their place does");
  assert.equal(waiters(due(300), 12, 20).length, 8, "only what the empty places do not hold");
});
test("nobody waits without need, in a small call, or so that a request would go empty", () => {
  assert.deepEqual(waiters(due(300), 0, 0), []);
  assert.deepEqual(waiters(due(267), 33, 20), []);
  assert.deepEqual(waiters(due(100), 0, 20), [], "one request only");
  assert.deepEqual(waiters([], 0, 20), []);
  for (let n = 101; n <= 300; n++) for (const fresh of [1, 20, 40]) {
    const left = n - waiters(due(n), 0, fresh).length;
    assert.equal(Math.ceil(left / 100), Math.ceil(n / 100), `${n} bets stay in as many requests`);
  }
});
test("a bet never asked about, one we are late with and one Kalshi did not answer about never wait", () => {
  assert.deepEqual(waiters(due(300, () => ({ said: null })), 0, 20), []);
  assert.deepEqual(waiters(due(300, () => ({ late: true })), 0, 20), []);
  assert.deepEqual(waiters(due(300, () => ({ said: "missing" })), 0, 20), []);
  assert.deepEqual(waiters(due(300, (i) => ({ said: i === 300 ? null : i === 299 ? "open" : "pending", late: i === 298 })), 0, 2), ["D299", "D297"]);
});
test("the counts: sums a day, eight days kept", () => {
  let c: Calls | null = null;
  const t0 = Date.UTC(2027, 0, 2, 11, 33);
  for (let d = 0; d < 10; d++) c = addCall(addCall(c, { due: 300, free: 20, asked: 20, waited: 20 }, t0 + d * 86_400_000), { due: 300, free: 0, asked: 0, waited: 0 }, t0 + d * 86_400_000 + 9_000);
  assert.equal(Object.keys(c!.days).length, ROOM.days);
  assert.deepEqual(c!.days["2027-01-11"], { calls: 2, withRoom: 1, withNames: 1, asked: 20, waited: 20 });
  assert.deepEqual(c!.last, { due: 300, free: 0, asked: 0, waited: 0 });
});
