// The arithmetic of 2026-12-22-sentiment5-btc-fund-flows-history on synthetic series (no network).
//   node --experimental-strip-types --test src/lib/sentiment5/flows.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { FLOWS_RULE, addDays, icOf, judgeCell, pOfZ, pctBelow, ranks, signalRows, verdictOf, windowsOf, type FlowDay } from "./flows.ts";
import { mulberry32 } from "../coin-flow-forward.ts";
import { flowsResults } from "./flows-results.ts";

/** Weekday sessions from 2024-01-11 and a close for every calendar day. `edge` ties the next 5 days to the flow. */
function world(edge: number, sessions = 700, seed = 7) {
  const rng = mulberry32(seed);
  const flows: FlowDay[] = [];
  let d = "2024-01-11";
  while (flows.length < sessions) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) flows.push({ date: d, net: (rng() - 0.5) * 1e9, assets: 5e10 });
    d = addDays(d, 1);
  }
  const last = addDays(flows[flows.length - 1].date, 40);
  // Daily log returns: noise, plus `edge` x the 5-session flow sum spread over the 5 days after the entry day.
  const sum5 = new Map<string, number>();
  for (let i = 4; i < flows.length; i++) sum5.set(flows[i].date, flows.slice(i - 4, i + 1).reduce((s, f) => s + f.net, 0) / 5e10);
  const drift = new Map<string, number>();
  for (const [day, x] of sum5) for (let k = 2; k <= 6; k++) drift.set(addDays(day, k), (drift.get(addDays(day, k)) ?? 0) + (edge * x) / 5);
  const close = new Map<string, number>();
  let c = 40000;
  for (let day = "2024-01-01"; day <= last; day = addDays(day, 1)) {
    c *= Math.exp((rng() - 0.5) * 0.04 + (drift.get(day) ?? 0));
    close.set(day, c);
  }
  return { flows, close: (day: string) => close.get(day) ?? null };
}

test("signal rows: 5-session sums over assets, 250 warm-up values, entry at the close of D+1, exits h days on", () => {
  const w = world(0);
  const { rows, skipped } = signalRows(w.flows, w.close);
  assert.equal(skipped.warmup, FLOWS_RULE.pctWindow);
  assert.equal(rows.length + skipped.warmup + skipped.noEntry, w.flows.length - 4);
  const r = rows[10];
  const i = w.flows.findIndex((f) => f.date === r.day);
  assert.ok(Math.abs(r.x - w.flows.slice(i - 4, i + 1).reduce((s, f) => s + f.net, 0) / 5e10) < 1e-12);
  const entry = w.close(addDays(r.day, 1))!;
  assert.ok(Math.abs((r.r[5] as number) - Math.log(w.close(addDays(r.day, 6))! / entry)) < 1e-12);
  assert.ok(Math.abs((r.r[20] as number) - Math.log(w.close(addDays(r.day, 21))! / entry)) < 1e-12);
  // A session without assets is skipped, not filled.
  const noA = w.flows.map((f, k) => (k === 400 ? { ...f, assets: null } : f));
  assert.equal(signalRows(noA, w.close).skipped.noAssets, 1);
});

test("a strong planted edge passes H5; no edge does not; a short history is too few to tell", () => {
  const strong = signalRows(world(3).flows, world(3).close).rows;
  const c5 = judgeCell(strong, 5);
  assert.equal(c5.verdict, "PASS", JSON.stringify(c5.checks));
  assert.ok(c5.ic! > 0.2);
  const none = signalRows(world(0, 700, 11).flows, world(0, 700, 11).close).rows;
  const n5 = judgeCell(none, 5);
  assert.equal(n5.verdict, "NO EDGE");
  assert.equal(verdictOf([n5, judgeCell(none, 20)]), "did not pass");
  const short = signalRows(world(3, 330).flows, world(3, 330).close).rows;
  assert.equal(judgeCell(short, 20).verdict, "TOO FEW TO TELL");
  assert.equal(verdictOf([{ ...n5, verdict: "TOO FEW TO TELL" }, { ...n5, h: 20, verdict: "NO EDGE" }]), "too few to tell");
  assert.equal(verdictOf([{ ...n5, verdict: "NO EDGE" }, { ...n5, h: 20, verdict: "PASS" }]), "passed in part");
});

test("ranks, IC, windows, percentile and p", () => {
  assert.deepEqual(ranks([3, 1, 2, 2]), [4, 1, 2.5, 2.5]);
  assert.ok(Math.abs(icOf([1, 2, 3, 4], [10, 20, 30, 40])! - 1) < 1e-12);
  assert.ok(Math.abs(icOf([1, 2, 3, 4], [4, 3, 2, 1])! + 1) < 1e-12);
  assert.equal(windowsOf(["2024-01-01", "2024-01-02", "2024-01-06", "2024-01-11"], 5), 3);
  assert.equal(pctBelow([1, 2, 3, 3], 3), 0.75);
  assert.ok(Math.abs(pOfZ(1.96) - 0.025) < 0.001);
  assert.ok(Math.abs(pOfZ(-1.96) - 0.975) < 0.001);
});

test("the results file is the registered entry's, with a known status", () => {
  assert.equal(flowsResults.registerId, "2026-12-22-sentiment5-btc-fund-flows-history");
  assert.ok(["not run", "scored", "refused", "failed"].includes(flowsResults.status));
  if (flowsResults.status === "scored") assert.equal(flowsResults.cells.length, 2);
});
