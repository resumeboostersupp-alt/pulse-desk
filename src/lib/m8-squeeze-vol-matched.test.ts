// The squeeze volatility-matched scorer (register 2026-12-14-m8-squeeze-rebuilt-vol-matched): its pure parts on
// synthetic data. A likely group that only picks volatile stocks must read about zero once matched; RET is matched
// only among rows with a next open.
//
//   node --experimental-strip-types --test src/lib/m8-squeeze-vol-matched.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cellOf, matchedRow, scoreSet, tenthsOf, type SqRow } from "../../scripts/backtest-m8-squeeze-vol-matched.mjs";
import { mulberry32 } from "./cheap-screen.ts";
import type { RebuiltHistory } from "./squeeze-rebuilt.ts";

const row = (sym: string, vol: number, jump: boolean, r1: number | null, likely = false): SqRow => ({ sym, day: "2024-01-02", vol, likely, jump, drop: false, r1, r2: r1 == null ? null : r1 - 0.01 });

test("tenths cut one date by volatility rank, calmest first, ties by symbol", () => {
  const t = tenthsOf(Array.from({ length: 30 }, (_, k) => ({ sym: `S${String(k).padStart(2, "0")}`, vol: Math.floor(k / 3) })));
  assert.equal(t.get("S00"), 0);
  assert.equal(t.get("S29"), 9);
  assert.equal(t.get("S15"), 5);
});

test("matched excess leaves the row out of its own cell; RET uses rows with an open only", () => {
  const rows = [row("A", 1, true, 0.1, true), row("B", 1, false, 0.0), row("C", 1, true, null)];
  const cell = cellOf(rows);
  assert.deepEqual({ ...cell, r2: Math.round(cell.r2 * 1e9) / 1e9 }, { n: 3, j: 2, d: 0, rn: 2, r1: 0.1, r2: 0.08 });
  const ex = matchedRow(rows[0], cell);
  assert.equal(ex.jump, 1 - 0.5);
  assert.ok(Math.abs((ex.r1 as number) - 0.1) < 1e-12, "against B alone (C has no open)");
  const noOpen = matchedRow(rows[2], cell);
  assert.equal(noOpen.r1, null);
  assert.equal(matchedRow(rows[0], cellOf([rows[0]])).jump, null, "alone in its cell: dropped");
});

test("a group that only picks volatile stocks reads about zero once matched", () => {
  const rng = mulberry32(3);
  const excess: Array<{ day: string; jump: number | null; drop: number | null; r1: number | null; r2: number | null }> = [];
  for (let m = 0; m < 24; m++) {
    const day = `20${23 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-10`;
    const rows: SqRow[] = [];
    for (let k = 0; k < 200; k++) {
      const vol = k / 200;
      rows.push({ ...row(`S${k}`, vol, rng() < vol * 0.3, (rng() - 0.5) * vol), day, likely: k >= 190 });
    }
    const t = tenthsOf(rows);
    for (const r of rows) r.tenth = t.get(r.sym);
    for (const r of rows.filter((x) => x.likely)) {
      const ex = matchedRow(r, cellOf(rows.filter((x) => x.tenth === r.tenth)));
      excess.push({ day, ...ex });
    }
  }
  const s = scoreSet(excess, "2024-01-01", mulberry32(9));
  assert.ok(Math.abs(s.size.whole.mean.jump as number) < 0.06, `matched jump ${s.size.whole.mean.jump}`);
  assert.equal(s.jumpBar, false);
});

test("the kept run: harness held, jump and return no edge against same-volatility stocks", async () => {
  const { m8SqueezeVolMatched: r } = await import("./m8-squeeze-vol-matched-results.ts");
  assert.equal(r.harness.ok, true);
  assert.equal(r.data.qualifyingDates, 89);
  assert.equal(r.jumpVerdict, "NO EDGE");
  assert.equal(r.returnVerdict, "NO EDGE");
  assert.ok((r.size.second.z.jump as number) < 2.3);
});

test("registered display rule: a parent pass that fails the matched jump bar is not a tested call", async () => {
  const { squeezeCall, volMatchedLine } = await import("./squeeze-rebuilt.ts");
  const { m8SqueezeVolMatched: vm } = await import("./m8-squeeze-vol-matched-results.ts");
  const h: Pick<RebuiltHistory, "status" | "verdict" | "fit"> = { status: "scored", verdict: "passed", fit: { month: "2026-10", a: -3.6, w: [0.5, 1, 0, 1.2, 0.8], base: 0.03 } };
  const hot = { dtcRank: 0.95, sv: { r5: 0.7, r20: 0.5, n5: 5, n20: 20, from: "a", to: "b" }, brk20: true, rvol2in5: true };
  const before = squeezeCall(hot, h);
  assert.equal(before.tested, true, "no re-test given: the parent's verdict alone");
  const after = squeezeCall(hot, h, vm);
  assert.equal(after.word, "likely");
  assert.equal(after.tested, false);
  assert.equal(after.volFailed, true);
  assert.match(after.trust, /not against stocks of the same recent volatility/);
  assert.equal(squeezeCall(hot, h, { jumpVerdict: "PASS ON HISTORY" }).tested, true);
  assert.match(volMatchedLine(vm), /no edge, so most of its extra big rises are what stocks that volatile do anyway/);
});
