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

test("basis groups: a split's earlier sessions form one group; noise days under the bar do not", async () => {
  const { stepsOf, seenBy } = await import("./basis.ts");
  const rows = [
    ...["d1", "d2", "d3"].map((day) => ({ symbol: "SITM", day, r: 3.0001 })),
    { symbol: "SITM", day: "d4", r: 1.0001 },
    { symbol: "NOISE", day: "d1", r: 1.01 },
  ];
  const s = stepsOf(rows, 2);
  assert.deepEqual(s.map((x) => [x.symbol, x.ratio, x.sessions, x.from, x.to]), [["SITM", 3.0001, 3, "d1", "d3"]]);
  assert.ok(seenBy({ symbol: "SITM", day: "d5", factor: 1 / 3, list: "x" }, s));
  assert.equal(seenBy({ symbol: "SITM", day: "d0", factor: 3, list: "x" }, s), null, "a group after the split's day is not that split");
});

test("share changes: whole and small ratios are splits; the spin-offs and stock dividends of p11-splits are not", async () => {
  const { isShareSplit } = await import("./share-change.ts");
  for (const r of [2, 3, 38, 0.5, 1 / 6, 0.167, 0.013, 1 / 75, 1.5, 1.25, 4 / 3, 1.333, 8 / 9, 0.889, 0.2, 5, 0.3333333333333333]) assert.ok(isShareSplit(r), `split ${r}`);
  for (const r of [1.067, 1.037, 1.086, 1.057, 1.03, 1.05, 1.008, 1.01, 1.241, 1.328, 6.665, 1.323, 0.888, 1.385, 1.04]) assert.ok(!isShareSplit(r), `not a split ${r}`);
});

test("CMCSA (failing first: the 1.067 spin-off of 2026-01-05 multiplied a 2025 count, 6.7% too high): no market value, and why", async () => {
  const { marketValue, marketValueOnDay } = await import("../value/score.ts");
  const splits = [{ day: "2026-01-05", ratio: 1.067 }];
  assert.ok(Math.abs(marketValue(30, 3.7e9, "2025-10-20", splits, "2026-12-18")! - 30 * 3.7e9 * 1.067) < 1, "the registered graders' rule is unchanged");
  const r = marketValueOnDay(30, 3.7e9, "2025-10-20", splits, "2026-12-18");
  assert.equal(r.value, null);
  assert.match(r.why!, /1\.067 on 2026-01-05/);
  assert.equal(marketValueOnDay(30, 3.7e9, "2026-01-20", splits, "2026-12-18").value, 30 * 3.7e9, "a count dated after it is the day's count");
  // A real split and Marketstack's copy of it: once, with the fuller ratio.
  assert.ok(Math.abs(marketValueOnDay(14, 6e6, "2026-06-30", [{ day: "2026-10-08", ratio: 0.167 }, { day: "2026-10-08", ratio: 1 / 6 }], "2026-12-18").value! - 14e6) < 1e-3);
});

test("the company page's valuation: no market value or P/E across a listed change of unknown kind, with the note", async () => {
  const { valuation } = await import("../outside/sec-facts.ts");
  const f = { shares: { value: 1e6, asOf: "2025-10-20", basis: "cover page" }, quarters: [], years: [], filed: "2025-10-30", ttm: { end: "2025-09-30", eps: 2, revenue: 1e8, netIncome: 2e6, freeCashFlow: 1e6, basis: "four quarters" }, latest: { equity: 5e7 } } as never;
  const v = valuation(f, 40, [{ day: "2026-01-05", ratio: 1.067 }], "2026-12-18");
  assert.equal(v.marketValue, null);
  assert.equal(v.priceToEarnings.value, null);
  assert.match(v.basisNote ?? "", /No market value: .*No P\/E: /);
  const w = valuation(f, 40, [{ day: "2026-01-05", ratio: 2 }], "2026-12-18");
  assert.equal(w.marketValue, 40 * 2e6);
  assert.equal(w.priceToEarnings.value, 40);
  assert.equal(w.basisNote, null);
});
