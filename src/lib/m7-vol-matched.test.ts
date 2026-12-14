// The volatility-matched scorer (register 2026-12-14-m7-cheap-arms-vol-matched): its pure parts on synthetic data.
// A list that only picks volatile stocks must read about zero once matched; a list with a real lift must not.
//
//   node --experimental-strip-types --test src/lib/m7-vol-matched.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockStats, matched, scoreRows, tenths, vol20, withoutBestMonth, type CellSum, type Member, type MRow } from "../../scripts/backtest-m7-vol-matched.mjs";
import { mulberry32 } from "./cheap-screen.ts";

test("vol20 reads only closes up to the flag day and needs 21 of them", () => {
  const c = Array.from({ length: 30 }, (_, k) => 10 * (1 + 0.01 * (k % 2)));
  assert.equal(vol20(c, 19), null);
  const v = vol20(c, 20)!;
  const changed = [...c];
  changed[21] = 999; // a later close cannot move the reading
  assert.equal(vol20(changed, 20), v);
  assert.ok(v > 0);
});

test("tenths split one day by volatility rank, calmest first", () => {
  const rows = Array.from({ length: 20 }, (_, k) => ({ symbol: `S${k}`, vol: k }));
  const t = tenths(rows);
  assert.equal(t.get("S0"), 0);
  assert.equal(t.get("S19"), 9);
  assert.equal(t.get("S10"), 5);
});

test("matched excess leaves the stock itself out of its cell", () => {
  const own: Member = { symbol: "X", vol: 1, jump: true, drop: false, r1: 0.1, r2: 0.08 };
  const cell: CellSum = { n: 3, j: 1, d: 1, r1: 0.1 + 0.02 + 0.04, r2: 0.08 + 0 + 0.02 };
  const m = matched(own, cell)!;
  assert.equal(m.jump, 1);
  assert.equal(m.drop, -0.5);
  assert.ok(Math.abs(m.r1 - (0.1 - 0.03)) < 1e-12);
  assert.equal(matched(own, { n: 1, j: 1, d: 0, r1: 0.1, r2: 0.08 }), null);
});

// A synthetic market: volatility drives the jump chance; a "volatile list" has no lift once matched.
function market(lift: number, seed: number) {
  const rng = mulberry32(seed);
  const arm: MRow[] = [];
  const unmatched: number[] = [];
  for (let d = 0; d < 600; d++) {
    const day = new Date(Date.UTC(2022, 0, 1) + d * 86400_000 * 1.4).toISOString().slice(0, 10);
    const members: Member[] = Array.from({ length: 60 }, (_, k) => {
      const vol = 0.01 + 0.08 * rng();
      const pick = k < 4; // the list: drawn from the most volatile below
      return { symbol: `S${k}`, vol: pick ? 0.08 + 0.01 * rng() : vol, jump: false, drop: false, r1: 0, r2: 0 };
    });
    for (const m of members) {
      const isArm = Number(m.symbol.slice(1)) < 4;
      const p = Math.min(0.95, m.vol * 4 + (isArm ? lift : 0));
      m.jump = rng() < p;
      m.drop = rng() < m.vol * 3;
      m.r1 = (rng() - 0.5) * m.vol * 10 + (isArm ? lift / 4 : 0);
      m.r2 = m.r1 - 0.01;
    }
    const t = tenths(members);
    const cells = new Map<number, CellSum>();
    for (const m of members) {
      const c = cells.get(t.get(m.symbol)!) ?? { n: 0, j: 0, d: 0, r1: 0, r2: 0 };
      c.n++; c.j += m.jump ? 1 : 0; c.d += m.drop ? 1 : 0; c.r1 += m.r1; c.r2 += m.r2;
      cells.set(t.get(m.symbol)!, c);
    }
    const base = members.reduce((s, m) => s + (m.jump ? 1 : 0), 0) / members.length;
    for (const m of members.slice(0, 4)) {
      const ex = matched(m, cells.get(t.get(m.symbol)!)!);
      if (ex) arm.push({ day, ...ex });
      unmatched.push((m.jump ? 1 : 0) - base);
    }
  }
  return { arm, unmatched: unmatched.reduce((s, x) => s + x, 0) / unmatched.length };
}

test("a list that only picks volatile stocks has a big raw excess and about none once matched", () => {
  const { arm, unmatched } = market(0, 7);
  assert.ok(unmatched > 0.08, `raw excess ${unmatched}`);
  const days = [...new Set(arm.map((r) => r.day))].sort();
  const cut = days[Math.floor(days.length / 2)];
  const s = scoreRows(arm, cut, mulberry32(1));
  assert.ok(Math.abs(s.whole.mean.jump!) < 0.03, `matched ${s.whole.mean.jump}`);
  assert.equal(s.jumpBar, false);
});

test("a list with a real lift keeps it once matched and clears the jump bar", () => {
  const { arm } = market(0.15, 8);
  const days = [...new Set(arm.map((r) => r.day))].sort();
  const s = scoreRows(arm, days[Math.floor(days.length / 2)], mulberry32(2));
  assert.ok(s.whole.mean.jump! > 0.1);
  assert.equal(s.jumpBar, true);
  assert.ok(s.whole.mean.r1! > 0);
});

test("block standard errors come from whole months, and the best month can be left out", () => {
  const rows: MRow[] = [];
  for (let m = 1; m <= 12; m++) for (let k = 0; k < 10; k++) rows.push({ day: `2023-${String(m).padStart(2, "0")}-0${1 + (k % 9)}`, jump: 0, drop: 0, r1: m === 5 ? 0.5 : 0.01, r2: 0 });
  const b = blockStats(rows, mulberry32(3), 200);
  assert.equal(b.months, 12);
  assert.ok(b.se.r1! > 0);
  const w = withoutBestMonth(rows);
  assert.equal(w.month, "2023-05");
  assert.ok(Math.abs(w.mean! - 0.01) < 1e-12);
});
