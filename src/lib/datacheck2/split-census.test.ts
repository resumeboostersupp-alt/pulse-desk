// datacheck2 item 8: an unrecorded Marketstack split judged by the stock's own closes, and the reason a non-payer's
// split is left unrecorded said as it is. Closes are the shapes read for AAOG, AAOX and ACOG (2026-12-22 22:01Z dry
// run of pipeline7 step=splits: ratios 0.02, 0.063 and 0.04, "not in Yahoo's split list").
import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmedSplits, NO_YAHOO_LIST, NOT_IN_YAHOO_LIST } from "../pipeline7/splits.ts";
import { hashKey, judgeSplit, sampleByHash, stepAcross, type Close } from "./split-census.ts";

const run = (pairs: Array<[string, number]>): Close[] => pairs.map(([day, close]) => ({ day, close }));

test("a non-payer's split is 'no Yahoo list stored', not a spin-off (failing first: AAOG 1-for-50 read as a distribution)", () => {
  const u = confirmedSplits([{ day: "2026-12-09", ratio: 0.02 }], [], { listStored: false }).unconfirmed;
  assert.equal(u.length, 1);
  assert.equal(u[0].why, NO_YAHOO_LIST);
  // A payer whose stored list lacks it: as before.
  assert.equal(confirmedSplits([{ day: "2026-12-09", ratio: 0.02 }], [{ day: "2024-01-02", ratio: 2 }], { listStored: true }).unconfirmed[0].why, NOT_IN_YAHOO_LIST);
  assert.equal(confirmedSplits([{ day: "2026-12-09", ratio: 0.02 }], []).unconfirmed[0].why, NOT_IN_YAHOO_LIST);
});

test("ZYN (pack read 2026-12-22 22:30Z): its listed 1-for-12 of 12-18 reads as an 11.4x jump that holds, shown as a move", () => {
  const zyn = run([["2026-12-09", 0.274], ["2026-12-10", 0.304], ["2026-12-11", 0.28], ["2026-12-14", 0.27], ["2026-12-15", 0.251], ["2026-12-16", 0.222], ["2026-12-18", 2.54], ["2026-12-21", 2.36], ["2026-12-22", 2.26]]);
  assert.equal(judgeSplit(0.083, "2026-12-18", zyn, []).label, "shown-as-move");
});

test("a 1-for-50 the site's closes jump 50x across and hold is shown as a move", () => {
  const site = run([["2026-12-04", 0.15], ["2026-12-05", 0.149], ["2026-12-08", 0.15], ["2026-12-09", 7.5], ["2026-12-10", 7.6], ["2026-12-11", 7.4], ["2026-12-12", 7.5], ["2026-12-15", 7.45], ["2026-12-16", 7.5]]);
  const j = judgeSplit(0.02, "2026-12-09", site, []);
  assert.equal(j.label, "shown-as-move");
  assert.equal(j.held, true);
});

test("no jump in the site's closes while Marketstack's as-traded closes jump: a real split already on the new basis", () => {
  const site = run([["2026-12-01", 11.2], ["2026-12-02", 11.4], ["2026-12-03", 11.3], ["2026-12-04", 11.1], ["2026-12-05", 11.2]]);
  const ms = run([["2026-12-01", 0.71], ["2026-12-02", 11.4], ["2026-12-03", 11.3], ["2026-12-04", 11.1]]);
  assert.equal(judgeSplit(0.063, "2026-12-02", site, ms).label, "already-new");
});

test("no jump in either store: not a split; no jump and no as-traded close: no step, undecided", () => {
  const flat = run([["2024-11-01", 8.3], ["2024-11-04", 8.32], ["2024-11-05", 8.31], ["2024-11-06", 8.35], ["2024-11-07", 8.3]]);
  assert.equal(judgeSplit(0.04, "2024-11-05", flat, flat).label, "not-a-split");
  // AAOG's pack read 2026-12-22 22:30Z: about 7.5 on both sides of its listed 1-for-50 (Yahoo's history re-read after it, or no split).
  assert.equal(judgeSplit(0.02, "2024-11-05", flat, []).label, "no-step");
});

test("a jump that comes back the next sessions is not a held step; too few closes is unclear", () => {
  const back = run([["2026-12-08", 0.15], ["2026-12-09", 7.5], ["2026-12-10", 0.16], ["2026-12-11", 0.15], ["2026-12-12", 0.15]]);
  assert.equal(judgeSplit(0.02, "2026-12-09", back, []).label, "unclear");
  assert.equal(judgeSplit(0.02, "2026-12-09", run([["2026-12-10", 7.5]]), []).label, "unclear");
  assert.equal(stepAcross([], "2026-12-09"), null);
});

test("the sample is fixed by the rows: the same 300 whatever their order", () => {
  const rows = Array.from({ length: 436 }, (_, i) => ({ symbol: `S${i}`, day: `2026-0${1 + (i % 9)}-15` }));
  const a = sampleByHash(rows).map((r) => r.symbol);
  const b = sampleByHash([...rows].reverse()).map((r) => r.symbol);
  assert.equal(a.length, 300);
  assert.deepEqual(a, b);
  assert.equal(hashKey("AAOG", "2026-12-09"), hashKey("AAOG", "2026-12-09"));
  assert.notEqual(hashKey("AAOG", "2026-12-09"), hashKey("AAOX", "2026-12-02"));
});
