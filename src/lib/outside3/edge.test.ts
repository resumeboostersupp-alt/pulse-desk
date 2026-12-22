// outside3: the registered edge check's trade rule and cells (2026-12-22-outside3-edge-check).
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreEdge, tradeOf, type EdgeUnit } from "./edge.ts";
import { feePerShare } from "../bet-value.ts";

const unit = (over: Partial<EdgeUnit> & { bid?: number | null; ask?: number | null; venue?: string }): EdgeUnit => {
  const { bid = 0.4, ask = 0.42, venue = "kalshi", ...rest } = over;
  return { family: "sports", question: "Q1", day: "2026-12-15", market: 0.41, y: 1, base: { coarse: 0.41, horizon: 0.41, field: 0.41, "horizon+field": 0.41 }, adj: null, extreme: null, pooled: null, ref: { venue, bid, ask }, ...rest };
};

test("a trade only where the gap is larger than the fee and the spread", () => {
  const u = unit({});
  assert.equal(tradeOf(u, 0.43), null);
  const yes = tradeOf(u, 0.6);
  assert.ok(yes && yes !== "no quote");
  const fee = feePerShare("kalshi", 0.42, null);
  if (yes && yes !== "no quote") {
    assert.equal(yes.side, "yes");
    assert.ok(Math.abs(yes.ret - (1 - 0.42 - fee)) < 1e-12);
  }
  const no = tradeOf({ ...u, y: 1 }, 0.2);
  assert.ok(no && no !== "no quote" && no.side === "no" && no.ret < 0);
  assert.equal(tradeOf(unit({ bid: null }), 0.9), "no quote");
  assert.equal(tradeOf(unit({ bid: 0.5, ask: 0.5 }), 0.9), "no quote");
});

test("twelve cells; under 300 trades from 50 questions is too few to tell; only the later half counts", () => {
  const units: EdgeUnit[] = [];
  for (let i = 0; i < 400; i++) units.push(unit({ question: `Q${i % 80}`, day: i % 2 ? "2026-12-15" : "2026-12-18", y: i % 3 === 0 ? 1 : 0, base: { coarse: 0.7, horizon: 0.7, field: 0.7, "horizon+field": 0.7 } }));
  units.push(unit({ day: "2026-12-05", base: { coarse: 0.9, horizon: 0.9, field: 0.9, "horizon+field": 0.9 } }));
  const r = scoreEdge(units, [1, 1, 1]);
  assert.equal(r.cells.length, 12);
  assert.equal(r.laterUnits, 400);
  const all = r.cells[0];
  assert.equal(all.trades, 400);
  // Wins a third of the time at about 42 cents plus the fee: a loss, so no edge.
  assert.equal(all.verdict, "no edge");
  assert.ok((all.meanReturn ?? 0) < 0);
  assert.equal(r.cells[1].verdict, "too few to tell");
});
