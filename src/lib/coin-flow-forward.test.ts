// Register 2026-12-07-crypto-orderflow-forward, the pure parts: the frozen forecasts, the write window, grading from
// candles, and the tally (Brier gains by day, Newey-West t, halves, placebo, verdict). No network.
//
//   node --experimental-strip-types --test src/lib/coin-flow-forward.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as W from "./coin-flow-forward.ts";

test("the register entry exists and names this file's definitions", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> };
  const e = reg.entries.find((x) => x.id === W.FORWARD_ID)!;
  assert.ok(e, "registered");
  assert.match(e.procedure, /0\.5 \+ 0\.1 x clamp\(S, -1, 1\)/);
  assert.match(e.procedure, /m \/ 0\.05/);
  assert.match(e.passRule, /2027-03-07/);
  assert.match(e.placebo, /20261207/);
  assert.equal(W.JUDGE_DAY, "2027-03-07");
  assert.equal(W.SCALE, 0.1);
  assert.equal(W.MOMENTUM_FULL, 0.05);
});

test("frozen forecasts: flow = mean of taker and book imbalance; momentum scaled by 5%", () => {
  const s = W.scores({ takerBuy: 3, takerSell: 1, book1: 0.2, closeE: 105, closeE24: 100 });
  assert.ok(Math.abs(s.flow! - (0.5 + 0.2) / 2) < 1e-12);
  assert.ok(Math.abs(s.pFlow! - (0.5 + 0.1 * 0.35)) < 1e-12);
  assert.ok(Math.abs(s.mom! - 0.05) < 1e-12);
  assert.ok(Math.abs(s.pMom! - 0.6) < 1e-12);
  assert.equal(W.scores({ takerBuy: 1, takerSell: 1, book1: null, closeE: null, closeE24: 1 }).pFlow, null);
  assert.equal(W.scores({ takerBuy: 0, takerSell: 0, book1: 0.5, closeE: 1, closeE24: 2 }).flow, null);
  assert.ok(Math.abs(W.scores({ takerBuy: 1, takerSell: 0, book1: 1, closeE: 50, closeE24: 100 }).pMom! - 0.4) < 1e-12, "momentum clamps at -5%");
});

test("write window: between 2 and 55 minutes after the hour, from the first hour on", () => {
  assert.equal(W.hourToWrite(Date.parse("2026-12-07T10:07:00Z")), "2026-12-07T10:00:00.000Z");
  assert.equal(W.hourToWrite(Date.parse("2026-12-07T10:37:00Z")), "2026-12-07T10:00:00.000Z");
  assert.equal(W.hourToWrite(Date.parse("2026-12-07T10:01:00Z")), null);
  assert.equal(W.hourToWrite(Date.parse("2026-12-07T10:56:00Z")), null);
  assert.equal(W.hourToWrite(Date.parse("2026-12-06T23:30:00Z")), null, "before the first hour");
});

test("grading: the open of the first 5-minute candle at or after A + h; give up after 3 days", () => {
  const a = Date.parse("2026-12-07T10:07:00Z");
  const c = (t: number, open: number) => ({ t, low: open, high: open, open, close: open, volume: 1 });
  const candles = [c(a + 4 * 3600_000 + 3 * 60_000, 110), c(a + 24 * 3600_000 + 3 * 60_000, 90)];
  const o = W.gradeRecord({ writtenAt: new Date(a).toISOString(), mid: 100 }, candles, a + 25 * 3600_000)!;
  assert.ok(Math.abs(o.r4! - 0.1) < 1e-12);
  assert.ok(Math.abs(o.r24! + 0.1) < 1e-12);
  assert.equal(W.gradeRecord({ writtenAt: new Date(a).toISOString(), mid: 100 }, candles.slice(0, 1), a + 25 * 3600_000), null, "waits for the 24-hour price");
  const gave = W.gradeRecord({ writtenAt: new Date(a).toISOString(), mid: 100 }, candles.slice(0, 1), a + 28 * 86400_000)!;
  assert.equal(gave.gaveUp24, true);
  assert.ok(gave.r4 != null);
  const ws = W.candleWindows([a, a + 3600_000]);
  for (const x of [a, a + 3600_000]) for (const h of W.HORIZONS) assert.ok(ws.some((w) => x + h * 3600_000 >= w.start && x + h * 3600_000 + 30 * 60_000 <= w.end));
  assert.ok(ws.every((w) => w.end - w.start <= 25 * 3600_000), "at most 300 five-minute candles a request");
});

test("Newey-West t and mulberry32 are deterministic", () => {
  assert.equal(W.nwT([1, 1], 1), null);
  assert.ok(W.nwT([1, 2, 3, 4, 5], 1)! > 2);
  const r = W.mulberry32(1);
  const a = [r(), r()];
  const r2 = W.mulberry32(1);
  assert.deepEqual([r2(), r2()], a);
});

/** Synthetic graded rows: three coins, 24 hours, `days` days, flow sign right with probability `hit`. */
function rows(days: number, hit: number, seed = 7): W.GradedRow[] {
  const rnd = W.mulberry32(seed);
  const out: W.GradedRow[] = [];
  for (let d = 0; d < days; d++) {
    const day = new Date(Date.parse("2026-12-07T00:00:00Z") + d * 86400_000).toISOString();
    for (const coin of ["BTC", "ETH", "SOL"]) {
      for (let h = 0; h < 24; h++) {
        const flow = (rnd() - 0.5) * 0.8;
        const right = rnd() < hit;
        const sign = Math.sign(flow) * (right ? 1 : -1);
        const mom = (rnd() - 0.5) * 0.1;
        out.push({ coin, hourEnd: `${day.slice(0, 10)}T${String(h).padStart(2, "0")}:00:00.000Z`, flow, pFlow: 0.5 + 0.1 * flow, pMom: 0.5 + 0.1 * Math.max(-1, Math.min(1, mom / 0.05)), r4: sign * 0.01, r24: sign * 0.02 });
      }
    }
  }
  return out;
}

test("tally: a real edge passes with a clean placebo; no edge does not; verdicts wait for the judge day", () => {
  const strong = W.tallyHorizon(rows(90, 0.62), 4, 40);
  assert.ok(strong.hitRate! > 0.58);
  assert.equal(strong.days, 90);
  assert.ok(strong.vsHalf! > 0 && strong.tHalf! >= 2, `t ${strong.tHalf}`);
  assert.equal(strong.pass, true);
  assert.ok(strong.placeboPassShare! <= 0.1, `placebo ${strong.placeboPassShare}`);
  assert.equal(W.verdictOf(strong, "2027-01-01"), "filling in");
  assert.equal(W.verdictOf(strong, "2027-03-07"), "PASS");
  const none = W.tallyHorizon(rows(90, 0.5, 11), 24, 0);
  assert.equal(none.pass, false);
  assert.equal(W.verdictOf(none, "2027-03-07"), "NO EDGE");
  const short = W.tallyHorizon(rows(20, 0.62), 4, 0);
  assert.equal(W.verdictOf(short, "2027-03-07"), "TOO FEW TO TELL");
  // XRP and DOGE rows are stored for display and never counted.
  const extra = rows(5, 0.5).map((r) => ({ ...r, coin: "XRP" }));
  assert.equal(W.tallyHorizon(extra, 4, 0).rows, 0);
  assert.match(W.flowLabel(["filling in", "filling in"]), /^Untested/);
  assert.match(W.flowLabel(["PASS", "NO EDGE"]), /Passed/);
});
