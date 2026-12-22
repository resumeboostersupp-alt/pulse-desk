// pipeline12, pure parts: which repair a put-back reverses, and which stored closes are one-session spikes.
//   node --experimental-strip-types --test src/lib/pipeline12/pipeline12.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { SEEDED, planUndo, type UndoRow } from "./prev-undo.ts";
import { judgeSpike, spikesOf } from "./bar-spikes.ts";

const row = (r: Partial<UndoRow> & { symbol: string }): [string, UndoRow] => [r.symbol, { day: null, price: null, prev: null, note: null, ...r }];

test("MECPF: the put-back reverses the 2026-12-22 13:30Z repair, 0.154 -> 0.007, read from that apply's answer", () => {
  const p = planUndo(["MECPF"], SEEDED, new Map([row({ symbol: "MECPF", day: "2026-12-18", price: 0.005, prev: 0.154, note: "universe_bars:2026-12-17" })]));
  assert.equal(p.put.length, 1);
  assert.match(p.put[0].line, /^MECPF 0\.154 -> 0\.007 /);
  assert.equal(p.put[0].to, 0.007);
  assert.equal(p.put[0].note, null);
  assert.equal(p.put[0].entry.at, "2026-12-22T13:30:53.757Z");
});

test("a row a later read rewrote, a stock never repaired, and one already put back are skipped with the reason", () => {
  const rows = new Map([row({ symbol: "TK", day: "2026-12-21", price: 13, prev: 12.9 }), row({ symbol: "AAPL", day: "2026-12-21", price: 200, prev: 199 }), row({ symbol: "MECPF", day: "2026-12-18", price: 0.005, prev: 0.007 })]);
  const undone = [{ symbol: "MECPF", day: "2026-12-18", from: 0.154, to: 0.007, at: "2026-12-22T14:31:00.000Z", repairAt: "2026-12-22T13:30:53.757Z" }];
  const p = planUndo(["TK", "AAPL", "MECPF"], SEEDED, rows, undone);
  assert.equal(p.put.length, 0);
  assert.match(p.skipped.find((s) => s.symbol === "TK")!.why, /later read rewrote it/);
  assert.match(p.skipped.find((s) => s.symbol === "AAPL")!.why, /no prev-close repair/);
  assert.match(p.skipped.find((s) => s.symbol === "MECPF")!.why, /already put back/);
});

test("the newest still-standing repair wins when a stock was repaired twice", () => {
  const e = { symbol: "X", day: "2026-12-21", wasOf: null, wasNote: null, store: "closes_daily", nowOf: "2026-12-18", from: "log" };
  const entries = [{ ...e, was: 10, now: 11, at: "2026-12-21T13:00:00Z" }, { ...e, was: 11, now: 12, at: "2026-12-22T13:00:00Z" }];
  const p = planUndo(["X"], entries, new Map([row({ symbol: "X", day: "2026-12-21", price: 12, prev: 12 })]));
  assert.equal(p.put[0].to, 11);
});

test("a spike is a close more than 3x from both neighbours, either way; a step that holds is not one", () => {
  const d = ["a", "b", "c", "d", "e", "f"];
  assert.deepEqual(spikesOf(d, [0.007, 0.007, 0.154, 0.005, 0.005, 0.005]).map((s) => [s.day, s.times]), [["c", 22]]);
  assert.deepEqual(spikesOf(d, [10, 10, 2, 10, 10, 10]).map((s) => s.day), ["c"]);
  assert.deepEqual(spikesOf(d, [10, 10, 40, 40, 40, 40]), [], "a split-sized step that stays is not a spike");
  assert.deepEqual(spikesOf(d, [10, 10, 25, 10, 10, 10]), [], "2.5x is under the bar");
  const edge = spikesOf(d, [10, 10, 10, 10, 10, 50]);
  assert.equal(edge.length, 1);
  assert.equal(edge[0].after, null);
  assert.deepEqual(spikesOf(["a", "b", "c"], [0.007, 0.154, 0.005]).map((s) => s.day), ["b"], "the newest bar undoing a spike is not listed again");
});

test("a second store's close of the spike's day says whether the bar is the Screener store's alone", () => {
  const [s] = spikesOf(["a", "b", "c"], [0.007, 0.154, 0.005]);
  assert.equal(judgeSpike(s, 0.006), "bad bar");
  assert.equal(judgeSpike(s, 0.15), "both");
  assert.equal(judgeSpike(s, null), "unchecked");
});
