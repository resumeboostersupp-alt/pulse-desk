// learn5 item 1: the report card's arithmetic. A rating under its registered minimum shows only its count; above it,
// the hit rate, the mean over sessions of each session's mean after costs and its Newey-West t; bets: the mean over rows
// with a t clustered by close day; calibration in bands of the chance shown. Every card names a register entry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CARDS, assetGroupOf, bandsOf, clusteredT, rowOf, type Graded } from "./report-card.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const ids = new Set((JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: Array<{ id: string }> }).entries.map((e) => e.id));
const def = (id: string) => CARDS.find((c) => c.id === id)!;
const AT = new Date().toISOString();

test("every card names a registered record and a minimum", () => {
  for (const c of CARDS) {
    assert.ok(ids.has(c.registerId), `${c.id}: ${c.registerId}`);
    assert.ok(c.min.sessions > 0, c.id);
  }
  assert.equal(new Set(CARDS.map((c) => c.id)).size, CARDS.length);
});

test("under the minimum: too few graded yet, the count and no figure", () => {
  const g: Graded[] = Array.from({ length: 10 }, (_, i) => ({ day: `2027-01-${String(i + 1).padStart(2, "0")}`, xs: [0.01, -0.02, 0.03] }));
  const r = rowOf(def("stocks-indicator-buy"), g, AT);
  assert.equal(r.tooFew, true);
  assert.deepEqual([r.sessions, r.names, r.hitRate, r.mean, r.t], [10, 30, null, null, null]);
  assert.match(r.line, /^Too few graded yet: 10 sessions, 30 names graded\.$/);
});

test("over the minimum: hit rate, the mean of session means and its t", () => {
  const g: Graded[] = Array.from({ length: 50 }, (_, i) => ({ day: `d${String(i).padStart(3, "0")}`, xs: Array.from({ length: 12 }, (_, k) => (k % 3 === 0 ? -0.01 : 0.02) + (i % 2 ? 0.001 : 0)) }));
  const r = rowOf(def("stocks-indicator-buy"), g, AT, { verdict: "did not pass" });
  assert.equal(r.tooFew, false);
  assert.equal(r.names, 600);
  assert.ok(Math.abs(r.hitRate! - 2 / 3) < 1e-9);
  assert.ok(Math.abs(r.mean! - (0.01 + 0.0005)) < 1e-9);
  assert.ok(r.t != null && r.t > 2);
  assert.equal(r.firstDay, "d000");
});

test("sessions with no graded name do not count", () => {
  const r = rowOf(def("stocks-laggard-sell"), [{ day: "a", xs: [] }, { day: "b", xs: [], n: 40, mean: 0.02, hits: 25 }], AT);
  assert.equal(r.sessions, 1);
});

test("a record that keeps no per-name outcome shows no hit rate", () => {
  const g: Graded[] = Array.from({ length: 45 }, (_, i) => ({ day: `d${i}`, xs: [], n: 10, mean: 0.01 * ((i % 3) - 0.5), noHit: true }));
  const r = rowOf(def("stocks-opps"), g, AT);
  assert.equal(r.tooFew, false);
  assert.equal(r.hitRate, null);
});

test("bets: clustered by close day, implied price beside the hit rate, calibration bands", () => {
  const g: Graded[] = Array.from({ length: 25 }, (_, d) => ({ day: `2026-12-${d}`, xs: Array.from({ length: 6 }, (_, k) => (k < 2 ? 0.55 : -0.45)), hits: 2 }));
  const chances = g.flatMap(() => [[0.45, 1], [0.45, 1], [0.45, 0], [0.45, 0], [0.45, 0], [0.45, 0]] as Array<[number, 0 | 1]>);
  // tests1: while its test is open the row keeps its counts and shows no result.
  const open = rowOf(def("bets-kalshi-history"), g, AT, { chances, implied: 0.45 });
  assert.deepEqual([open.tooFew, open.names, open.hitRate, open.mean, open.t, open.implied, open.calibration], [false, 150, null, null, null, null, null]);
  assert.match(open.line, /150 graded, no result is shown until it is judged\.$/);
  const r = rowOf(def("bets-kalshi-history"), g, AT, { chances, implied: 0.45, verdict: "did not pass" });
  assert.equal(r.tooFew, false);
  assert.ok(Math.abs(r.hitRate! - 1 / 3) < 1e-9);
  assert.equal(r.implied, 0.45);
  assert.ok(r.mean! < 0);
  assert.equal(r.calibration!.length, 1);
  assert.ok(Math.abs(r.calibration![0].realised - 1 / 3) < 1e-9);
  assert.match(r.line, /right 33% vs 45% its prices implied/);
});

test("calibration bands and the clustered t", () => {
  const b = bandsOf([[0.05, 0], [0.15, 1], [0.12, 0], [0.95, 1], [1, 1]]);
  assert.deepEqual(b.map((x) => [x.from, x.n]), [[0, 1], [0.1, 2], [0.9, 2]]);
  assert.equal(clusteredT([{ cluster: "a", x: 1 }]), null);
  assert.ok(clusteredT([{ cluster: "a", x: 1 }, { cluster: "b", x: 2 }, { cluster: "c", x: 1.5 }])! > 0);
});

test("asset groups by id", () => {
  assert.deepEqual(["BTC-USD", "GC=F", "EURUSD=X", "^GSPC", "AAPL"].map(assetGroupOf), ["crypto", "futures", "fx", null, null]);
});
