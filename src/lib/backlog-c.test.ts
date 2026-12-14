// backlog stage C (2026-12-14): the congress lean forward record (register 2026-12-12-congress-lean-forward). Pure half.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { entriesFor, horizonFor, mondayOf, tally, tallyWords, weekRecord, COST, type LeanWeek } from "./congress-lean-forward.ts";
import type { StockLean } from "./congress-lean.ts";

const lean = (ticker: string, score: number) => ({ ticker, score }) as unknown as StockLean;

test("the week is the New York Monday; the record keeps 10 names a list with rank and score", () => {
  assert.equal(mondayOf("2026-12-14"), "2026-12-14");
  assert.equal(mondayOf("2026-12-17"), "2026-12-14");
  assert.equal(mondayOf("2026-12-13"), "2026-12-07", "Sunday belongs to the week before");
  const w = weekRecord("2026-12-15", { bought: Array.from({ length: 12 }, (_, i) => lean(`B${i}`, 5 - i * 0.1)), sold: [lean("S0", -3.21234)] });
  assert.equal(w.week, "2026-12-14");
  assert.equal(w.bought.length, 10);
  assert.deepEqual(w.bought[0], ["B0", 1, 5]);
  assert.deepEqual(w.sold, [["S0", 1, -3.212]]);
  assert.equal(w.registerId, "2026-12-12-congress-lean-forward");
});

test("entry: first session after writing; a later close within 5 sessions; else not entered", () => {
  const w: LeanWeek = { registerId: "x", version: 1, week: "2026-12-14", writtenOn: "2026-12-14", bought: [["AAA", 1, 2], ["BRK.B", 2, 1.5]], sold: [["ZZZ", 1, -2]] };
  const px: Record<string, number> = { "AAA|2026-12-15": 10, "BRK-B|2026-12-17": 400 };
  const closes = (s: string, d: string) => px[`${s}|${d}`];
  const spy = () => 600;
  assert.equal(entriesFor(w, closes, spy, "2026-12-14"), null, "nothing before the first session after writing is stored");
  const mid = entriesFor(w, closes, spy, "2026-12-17")!;
  assert.deepEqual(mid.entries.AAA, { day: "2026-12-15", px: 10, spy: 600 });
  assert.equal(mid.entries["BRK.B"].day, "2026-12-17", "dots in a ticker read the scan's spelling");
  assert.equal(mid.done, false, "ZZZ still has sessions left");
  const end = entriesFor(w, closes, spy, "2026-12-21")!;
  assert.deepEqual(end.notEntered, ["ZZZ"]);
  assert.equal(end.done, true);
});

test("a horizon: excess = return - 0.30% - SPY's; waits for the exit close; missing after give-up", () => {
  const entries = { AAA: { day: "2026-12-15", px: 10, spy: 600 }, BBB: { day: "2026-12-15", px: 20, spy: 600 } };
  const exit21 = "2027-01-15"; // 21 NYSE sessions after 2026-12-15 (Christmas and New Year closed)
  const px: Record<string, number> = { "AAA|2026-12-15": 10, [`AAA|${exit21}`]: 11, "BBB|2026-12-15": 20 };
  const spyPx: Record<string, number> = { "2026-12-15": 600, [exit21]: 612 };
  const closes = (s: string, d: string) => px[`${s}|${d}`];
  const spy = (_s: string, d: string) => spyPx[d];
  assert.equal(horizonFor(21, entries, closes, spy, "2027-01-14"), null, "not due");
  assert.equal(horizonFor(21, entries, closes, spy, exit21), null, "BBB's exit close may still arrive");
  const r = horizonFor(21, entries, closes, spy, "2027-02-01")!;
  assert.ok(Math.abs(r.names.AAA - (0.1 - COST - 0.02)) < 1e-6);
  assert.deepEqual(r.missing, ["BBB"]);
});

test("the tally averages weekly means per list and horizon, and the words judge nothing", () => {
  const w = (week: string): LeanWeek => ({ registerId: "x", version: 1, week, writtenOn: week, bought: [["A", 1, 1], ["B", 2, 1]], sold: [["C", 1, -1]] });
  const t = tally([
    { week: w("2026-12-14"), outcome: { entries: { A: { day: "d", px: 1, spy: 1 }, B: { day: "d", px: 1, spy: 1 }, C: { day: "d", px: 1, spy: 1 } }, entryDone: true, exits: { "21": { names: { A: 0.02, B: 0, C: -0.01 }, missing: [] } } } },
    { week: w("2026-12-21"), outcome: { entries: { A: { day: "d", px: 1, spy: 1 } }, notEntered: ["B", "C"], entryDone: true, exits: { "21": { names: { A: 0.04 }, missing: [] } } } },
    { week: w("2026-12-28"), outcome: null },
  ]);
  assert.equal(t.written, 3);
  assert.equal(t.entered, 4);
  assert.equal(t.notEntered, 2);
  assert.equal(t.bought[0].weeks, 2);
  assert.ok(Math.abs(t.bought[0].meanWeekly! - 0.025) < 1e-12);
  assert.equal(t.sold[0].weeks, 1);
  assert.equal(t.bought[1].weeks, 0);
  const words = tallyWords(t);
  assert.match(words, /^3 weeks written since 2026-12-14, 4 names entered, 2 not entered\. At 21 sessions, 2 weeks graded so far: most bought \+2\.5%, most sold −1\.0% against SPY after costs \(a running figure, not a verdict\)\. Judged at 52 graded weeks or on 2028-06-30\.$/);
  assert.match(tallyWords({ ...t, written: 0 }), /first week is written/);
});

test("the tab and the ledger read the record instead of saying it has no rows", () => {
  const tab = readFileSync(new URL("../components/congress-trades.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(tab, /which has no rows yet/);
  assert.match(tab, /tallyWords\(/);
  const ledger = readFileSync(new URL("./test-ledger.ts", import.meta.url), "utf8");
  assert.doesNotMatch(ledger, /the weekly writer is not built yet/);
  const steps = readFileSync(new URL("./ledger.server.ts", import.meta.url), "utf8");
  assert.match(steps, /"congress lean record":/);
  assert.match(steps, /"grade congress lean":/);
});
