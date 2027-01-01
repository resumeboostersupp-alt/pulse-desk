// kpm193: on made-up bets whose true w is known the figure is right, its error is right though many bets hang on one game, an old or
// rough price does not make a useless chance look good, and the two programs agree.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dice, madeUp, type World } from "./made-up.ts";
import { BAR, midOf, shareOf, wordOf, type Share, type ShareRow } from "./share.ts";
import { shareB } from "./share-b.ts";

const hockey: World = { days: 60, units: 6, bets: 15, apart: 0.05, w: 0, together: 0, gap: 0.03, moves: 0.02 };
const mean = (a: readonly number[]) => a.reduce((x, y) => x + y, 0) / a.length;

test("by hand: one game of two bets and one of one", () => {
  const r = (unit: string, day: string, p: number, early: number, late: number, yes: boolean): ShareRow => ({ unit, day, p, early, late, yes });
  const rows = [r("a", "1", 0.6, 0.5, 0.5, true), r("a", "1", 0.4, 0.5, 0.5, true), r("b", "2", 0.7, 0.5, 0.6, true)], s = shareOf(rows);
  // Game a: (0.1 x 0.5 - 0.1 x 0.5) / 2 = 0 over (0.01 + 0.01) / 2. Game b: 0.2 x 0.4 = 0.08 over 0.2 x 0.1 = 0.02.
  assert.ok(Math.abs(s.w! - 0.08 / 0.03) < 1e-12); assert.deepEqual([s.rows, s.units, s.days], [3, 2, 2]);
});
test("the two programs agree on made-up bets of every shape", () => {
  const d = dice(7);
  for (const w of [0, 0.25, 1]) for (const k of [hockey, { ...hockey, together: 0.5, bets: 4 }, { ...hockey, bets: 1, gap: 0 }]) {
    const rows = madeUp({ ...k, w }, d), a = shareOf(rows), b = shareB(rows);
    assert.ok(Math.abs(a.w! - b.w!) < 1e-9 && Math.abs(a.se! - b.se!) < 1e-9 && a.units === b.units && a.days === b.days);
  }
});
test("the error is right when many bets hang on one game; each bet on its own is far too sure", () => {
  const d = dice(11); let ours = 0, each = 0; const ws: number[] = [];
  for (let i = 0; i < 200; i++) {
    const rows = madeUp({ ...hockey, w: 0.5 }, d), s = shareOf(rows), own = shareOf(rows.map((r, j) => ({ ...r, unit: String(j), day: String(j) })));
    ws.push(s.w!); if (Math.abs(s.w! - 0.5) < 2 * s.se!) ours++; if (Math.abs(own.w! - 0.5) < 2 * own.se!) each++;
  }
  assert.ok(Math.abs(mean(ws) - 0.5) < 0.08, String(mean(ws))); assert.ok(ours >= 180 && each <= 150, `${ours} ${each}`);
});
test("a useless chance shows nothing by two prices, and looks good by an old or a rough one", () => {
  const d = dice(13), two: number[] = [], one: number[] = [], rough: number[] = [], roughTwo: number[] = [];
  for (let i = 0; i < 60; i++) {
    const old = madeUp({ ...hockey, moves: 0.05, knew: true }, d), wide = madeUp({ ...hockey, gap: 0.1 }, d), single = (rows: ShareRow[]) => shareOf(rows.map((r) => ({ ...r, late: r.early }))).w!;
    two.push(shareOf(old).w!); one.push(single(old)); rough.push(single(wide)); roughTwo.push(shareOf(wide).w!);
  }
  assert.ok(Math.abs(mean(two)) < 0.15 && mean(one) > 0.3, `${mean(two)} ${mean(one)}`); assert.ok(Math.abs(mean(roughTwo)) < 0.15 && mean(rough) > 0.15, `${mean(roughTwo)} ${mean(rough)}`);
});
test("the words, in their order, and the prices that may be used", () => {
  const s = (x: Partial<Share>): Share => ({ rows: 900, units: BAR.units, days: BAR.days, w: 0.3, se: 0.1, t: 3, halves: [0.2, 0.4], grip: 9, apart: 0.05, ...x });
  assert.equal(wordOf(s({})), "PART IS REAL"); assert.equal(wordOf(s({ halves: [-0.1, 0.7] })), "NOT CLEAR"); assert.equal(wordOf(s({ w: 0.24, se: 0.1, t: 2.4 })), "NOT CLEAR");
  assert.equal(wordOf(s({ w: 0.05, se: 0.1, t: 0.5 })), "NOTHING WE CAN USE"); assert.equal(wordOf(s({ w: 0.1, se: 0.02, t: 5 })), "PART IS REAL", "a small part may be real");
  for (const few of [{ units: BAR.units - 1 }, { days: BAR.days - 1 }, { grip: 3.9 }, { w: null }]) assert.equal(wordOf(s(few)), "TOO FEW TO TELL");
  assert.equal(midOf(0.4, 0.5), 0.45); assert.equal(midOf(0.4, 0.51), null); assert.equal(midOf(0, 0.05), null); assert.equal(midOf(0.5, null), null); assert.equal(midOf(0.01, 0.02), null);
  assert.deepEqual([shareOf([]).w, shareB([]).w, wordOf(shareOf([]))], [null, null, "TOO FEW TO TELL"]);
});
