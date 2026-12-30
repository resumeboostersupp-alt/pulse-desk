// rise2 item b: like stocks, balance and the number of events needed, on made-up markets (like.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as L from "./like.ts";

const T = 300;
type Row = { s: string; sec?: string | null; swing?: number; dollars?: number; price?: number; jump?: number };
function board(rows: Row[]): L.Board {
  const C = rows.map((r) => { const c = new Float64Array(T); let x = 30; for (let t = 0; t < T; t++) { x *= t % 2 ? 1 + (r.swing ?? 0.02) : 1 / (1 + (r.swing ?? 0.02)); if (t === 200 && r.jump) x *= r.jump; c[t] = x; } return c; });
  return { days: Array.from({ length: T }, (_, t) => String(t)), syms: rows.map((r) => r.s), sector: rows.map((r) => (r.sec === undefined ? "Technology" : r.sec)), C, P: rows.map((r) => new Float32Array(T).fill(r.price ?? 30)), D: rows.map((r) => new Float32Array(T).fill(r.dollars ?? 1e7)), have: C.map(() => Int32Array.from({ length: T + 1 }, (_, t) => t)) };
}
const all = () => true, names = (b: L.Board, m: L.Match | null) => m?.ids.map((i) => b.syms[i]);
const six = ["A", "B", "C", "D", "E", "F"];

test("same sector, near in trading and swings, the nearest five; ties by ticker", () => {
  const b = board([{ s: "X" }, ...six.map((s) => ({ s })), { s: "OTHER", sec: "Energy" }, { s: "BIG", dollars: 1e9 }, { s: "WILD", swing: 0.1 }, { s: "CHEAP", price: 3 }]);
  assert.deepEqual(names(b, L.likeAt(b, 0, 100, all)), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(names(b, L.likeAt(b, 0, 100, (j) => j > 3)), ["D", "E", "F"]);
});

test("the limits widen once when fewer than three are near; then there is none", () => {
  const b = board([{ s: "X" }, { s: "A" }, { s: "B" }, { s: "C", dollars: 5e7 }, { s: "D", dollars: 2e8 }]);
  const m = L.likeAt(b, 0, 100, all);
  assert.deepEqual([names(b, m), m?.wide], [["A", "B", "C"], true]);
  assert.equal(L.likeAt(b, 0, 100, (j) => j !== 3), null);
  assert.equal(L.likeAt(board([{ s: "X", sec: null }, ...six.map((s) => ({ s }))]), 0, 100, all), null, "no sector, no like stock");
  assert.equal(L.likeAt(b, 0, 20, all), null, "forty days are needed for the spread");
});

test("what comes after the day never changes who is chosen", () => {
  const a = board([{ s: "X" }, ...six.map((s) => ({ s }))]), z = board([{ s: "X", jump: 3 }, ...six.map((s, i) => ({ s, jump: i + 1 }))]);
  assert.deepEqual(L.likeAt(a, 0, 199, all), L.likeAt(z, 0, 199, all));
  assert.deepEqual(L.likeEvent(a, 0, 200, () => undefined), L.likeEvent(z, 0, 200, () => undefined));
});

test("A: a stock that rose too, by half the line or on its own list, does not stand beside a rise", () => {
  const b = board([{ s: "X" }, { s: "UP", jump: 1.3 }, { s: "FLAT" }]);
  assert.equal(L.quietOver(b, 1, 199, 201, 1, 0.4, []), false);
  assert.equal(L.quietOver(b, 2, 199, 201, 1, 0.4, []), true);
  assert.equal(L.quietOver(b, 2, 199, 201, 1, 0.4, [[150, 199]]), false);
  assert.equal(L.quietOver(b, 2, 199, 201, 1, 0.4, [[150, 198]]), true);
});

test("B: like stocks had no such event 20 sessions around it, and the price is the next session's open", () => {
  assert.equal(L.eventFree([80, 121], 100), false);
  assert.equal(L.eventFree([79, 121], 100), true);
  assert.equal(L.eventFree(undefined, 100), true);
  assert.deepEqual(L.entryOpen(Float64Array.from([1, 2, 3]), 1), { session: 2, price: 3 });
  assert.equal(L.entryOpen(Float64Array.from([1, 2, 3]), 2), null);
  assert.equal(L.entryOpen(null, 1), null, "no open held, no price");
});

test("balance and the share between months", () => {
  assert.equal(L.balance([1, 2, 3], [1, 2, 3]).apart, 0);
  assert.equal(Number(L.balance([2, 3, 4], [1, 2, 3]).apart.toFixed(6)), 1);
  assert.ok(L.together([[1, 1.1], [5, 5.1], [9, 9.1]]).share > 0.99);
  assert.equal(L.together([[1, 9], [1, 9], [1, 9]]).share, 0);
});

test("events needed: the known figure for one spread, four times for half the edge, more when months move together", () => {
  assert.ok(Math.abs(L.zOf(0.975) - 1.959964) < 1e-5 && Math.abs(L.zOf(0.8) - 0.841621) < 1e-5 && Math.abs(L.zOf(0.001) + 3.090232) < 1e-5);
  assert.equal(L.eventsNeeded(10, 1, 0.05), 785);
  assert.equal(L.eventsNeeded(10, 2, 0.05), 197);
  assert.equal(L.eventsNeeded(10, 2, 0.05, 0.1, 11), 393);
});
