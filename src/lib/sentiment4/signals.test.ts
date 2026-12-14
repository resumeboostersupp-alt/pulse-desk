import { test } from "node:test";
import assert from "node:assert/strict";
import { icCell, icReport, indicesOf, moversOf, ranks, signalsOf, spearman } from "./signals.ts";
import type { S3Day, S3Row } from "../sentiment3-day.ts";

const row = (s: string, media: number | null, last7: number, fresh = 0, freshN = 0, cls: "e" | "c" = "e"): S3Row => [s, cls, media, last7 * 4, last7, null, 0, [], 0, fresh, freshN, 1];
const day = (d: string, rows: S3Row[]): S3Day => ({ day: d, writtenAt: `${d}T22:00:00Z`, version: 1, rows });

test("buzz uses only the entity's own EARLIER records, and needs three", () => {
  const e = [day("2026-12-01", [row("A", 10, 2)]), day("2026-12-02", [row("A", 10, 2)])];
  assert.equal(signalsOf(day("2026-12-05", [row("A", 10, 8)]), e)[0].buzz, null);
  const e3 = [...e, day("2026-12-03", [row("A", 10, 4)]), day("2026-12-09", [row("A", 10, 100)])];
  const s = signalsOf(day("2026-12-05", [row("A", 10, 8, 3, 5)]), e3)[0];
  assert.equal(s.usual7, 2, "the later 12-09 record is not used (no look-ahead)");
  assert.equal(s.buzz, 4);
  assert.equal(s.novelty, 5 / 8);
  assert.equal(s.dispersion, 1 - 3 / 5);
});

test("indices are count-weighted and movers rank by size of change", () => {
  const sig = signalsOf(day("2026-12-05", [row("A", 50, 3), row("B", -10, 1), row("C", null, 9), row("X", 20, 2, 0, 0, "c")]), []);
  const ix = indicesOf(sig, (s) => (s === "A" || s === "B" ? "Tech" : null));
  assert.deepEqual(ix.byClass.find((r) => r.key === "e"), { key: "e", n: 2, stories: 4, mood: Math.round((50 * 3 - 10) / 4) });
  assert.deepEqual(ix.bySector, [{ key: "Tech", n: 2, stories: 4, mood: 35 }]);
  const mv = moversOf(sig, day("2026-11-28", [row("A", 45, 1), row("B", 30, 1)]));
  assert.deepEqual(mv.mood.map((m) => [m.symbol, m.change]), [["B", -40], ["A", 5]]);
});

test("ranks and Spearman", () => {
  assert.deepEqual(ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  assert.equal(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  assert.equal(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
});

test("an IC cell with a planted signal passes; with noise it does not; under 60 sessions is too few", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const mk = (planted: boolean, sessions: number) => {
    const days = [];
    for (let i = 0; i < sessions; i++) {
      const rows: S3Row[] = [];
      const r5: Record<string, number> = {};
      for (let j = 0; j < 40; j++) {
        const m = Math.round(rnd() * 200);
        rows.push(row(`S${j}`, m, 3));
        r5[`S${j}`] = (planted ? m / 4000 : 0) + rnd() * 0.05;
      }
      days.push({ rec: day(`2027-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, rows), out: { gradedAt: "", r5, r20: r5, pre5: {}, dropped: [] } });
    }
    return days;
  };
  const sig = (d: ReturnType<typeof mk>) => d.map((x) => ({ ...x, sig: signalsOf(x.rec, []) }));
  assert.equal(icCell(sig(mk(true, 70)), "S1", 5).verdict, "passes");
  assert.equal(icCell(sig(mk(false, 70)), "S1", 5).verdict, "does not pass");
  assert.equal(icCell(sig(mk(true, 30)), "S1", 5).verdict, "too few to tell");
  assert.equal(icReport(mk(true, 5)).cells.length, 6);
});
