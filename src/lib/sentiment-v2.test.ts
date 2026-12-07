// Tone v2 and attention-acceleration forward records: entries, grading, the session figures and the tallies. No network.
//   node --experimental-strip-types --test src/lib/sentiment-v2.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { accelGap, gradeV2, nwT, passes, toneSpread, v2Dates, v2Entry, v2Tallies, writeBy, type V2Day, type V2Entry, type V2Outcome } from "./sentiment-v2.ts";

const readAt = "2026-12-08T23:00:00Z";
const item = (title: string, h: number) => ({ title, url: `https://n.test/${encodeURIComponent(title)}`, date: new Date(Date.parse(readAt) - h * 3600_000).toISOString() });

test("an entry needs 3 distinct headlines; it carries v2, v1, count and attention", () => {
  const seen = Array.from({ length: 12 }, (_, i) => ({ day: new Date(Date.parse("2026-11-26T00:00:00Z") + i * 86400_000).toISOString().slice(0, 10), n24: 1 }));
  const items = [item("Acme beats estimates", 1), item("Acme wins contract", 2), item("Acme raises guidance", 3), item("Acme surges", 4), item("Acme beats estimates - Reuters", 5)];
  const e = v2Entry("ACME", { readAt, items, seen })!;
  assert.equal(e[0], "ACME");
  assert.ok(e[1]! > 0);
  assert.equal(e[3], 4); // the syndicated copy counted once
  assert.ok(e[4]! >= 2); // 5 today against a usual of 1
  assert.equal(e[6], 1);
  assert.equal(v2Entry("X", { readAt, items: items.slice(0, 2) }), null);
});

test("dates: entry the next session, exits 5 and 20 sessions on; written by the entry close", () => {
  const d = v2Dates("2026-12-08");
  assert.equal(d.entry, "2026-12-09");
  assert.equal(d.exit5, "2026-12-16");
  assert.ok(d.exit20 > "2027-01-01");
  assert.equal(new Date(writeBy("2026-12-08")).toISOString(), "2026-12-09T21:00:00.000Z");
});

function synthetic(n: number, effect: number, seed: number): { rec: V2Day; out: V2Outcome } {
  let a = seed;
  const rnd = () => ((a = (a * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const entries: V2Entry[] = [];
  const r5: Record<string, number> = {}, r20: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const s = `S${i}`;
    const tone = rnd() * 2 - 1;
    const acc = i < 5 ? 1 : 0;
    entries.push([s, tone, Math.round(tone * 3), 5, acc ? 3 : 0, acc ? 2 : 0, acc]);
    r20[s] = tone * effect + (rnd() - 0.5) * 0.02;
    r5[s] = (acc ? 0.08 : 0.02) * (rnd() < 0.5 ? -1 : 1) * (effect ? 1 : 0.25 + rnd());
  }
  return { rec: { day: "2026-12-08", writtenAt: readAt, entries }, out: { entry: "2026-12-09", exit5: "x", exit20: "y", r5, r20, dropped: 0, gradedAt: readAt } };
}

test("session figures: top third minus bottom third; accelerating |r5| minus all", () => {
  const { rec, out } = synthetic(60, 0.05, 7);
  assert.ok(toneSpread(rec, out)! > 0.02);
  assert.ok(accelGap(rec, out)! > 0.03);
  assert.equal(toneSpread({ ...rec, entries: rec.entries.slice(0, 20) }, out), null);
  assert.equal(accelGap({ ...rec, entries: rec.entries.slice(5) }, out), null);
});

test("grading from stored closes drops a split-like jump", () => {
  const rec: V2Day = { day: "2026-12-08", writtenAt: readAt, entries: [["A", 1, 1, 3, null, null, 0], ["B", -1, -1, 3, null, null, 0]] };
  const { entry, exit5, exit20 } = v2Dates("2026-12-08");
  const closes = new Map<string, Array<[string, number]>>([
    ["A", [[entry, 10], [exit5, 11], [exit20, 12]]],
    ["B", [[entry, 10], [exit5, 30], [exit20, 31]]],
  ]);
  const o = gradeV2(rec, closes, readAt);
  assert.ok(Math.abs(o.r20.A - 0.2) < 1e-9);
  assert.equal(o.r20.B, undefined);
  assert.equal(o.dropped, 1);
});

test("Newey-West t and the pass rule", () => {
  assert.equal(nwT([], 5).mean, null);
  assert.ok(passes(Array.from({ length: 50 }, (_, i) => 0.01 + (i % 2 ? 0.001 : -0.001)), 5));
  assert.ok(!passes(Array.from({ length: 50 }, (_, i) => (i % 2 ? 0.01 : -0.01)), 5));
});

test("tallies: collecting until 120 counted sessions; then judged with a placebo", () => {
  const few = Array.from({ length: 10 }, (_, i) => synthetic(60, 0.05, i + 1));
  const t = v2Tallies(few, "2027-01-01");
  assert.equal(t.tone.status, "collecting");
  assert.equal(t.tone.counted, 10);
  assert.equal(t.accel.status, "collecting");
  const skipped = [{ rec: { day: "2026-12-09", writtenAt: readAt, entries: [], skipped: "missed" }, out: null }];
  assert.equal(v2Tallies([...few, ...skipped], "2027-01-01").tone.missed, 1);
  assert.equal(v2Tallies(few, "2027-12-31").tone.status, "TOO FEW TO TELL");
  const many = Array.from({ length: 120 }, (_, i) => synthetic(45, 0.05, i + 11));
  const judged = v2Tallies(many, "2027-06-01");
  assert.equal(judged.tone.status, "PASS");
  assert.ok(judged.tone.placeboShare! <= 0.1);
  const flat = Array.from({ length: 120 }, (_, i) => synthetic(45, 0, i + 500));
  assert.notEqual(v2Tallies(flat, "2027-06-01").tone.status, "PASS");
});
