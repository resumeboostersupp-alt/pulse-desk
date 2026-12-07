// Squeeze-v2's pure parts: the ignition parts from bars, the setup parts, the stage badge, the multi-part logistic,
// the threshold-list and short-sale-volume parsers, the evidence lines, and the forward record's arithmetic. No network.
//
//   node --experimental-strip-types --test src/lib/squeeze-v2.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitLogistic, groupXY, mulberry32, sigmoid } from "./squeeze.ts";
import {
  NO_PARTS,
  PART_KEYS,
  V1_UP10_5,
  V2FWD,
  V2_FORWARD_ID,
  V2_HISTORY_ID,
  brk20At,
  brk20FromCloses,
  evidenceLines,
  fitLogisticMulti,
  frozenV2,
  gap10At,
  groupRows,
  parseThresholdFile,
  predict,
  setupParts,
  shortVolTrend,
  split,
  stageBadge,
  thresholdFor,
  up3At,
  v2Readings,
  v2Scored,
  v2Session,
  v2Tally,
  vectorOf,
  type V2Day,
  type V2Outcome,
  type V2Parts,
  type SqueezeV2History,
} from "./squeeze-v2.ts";

const flat = (n: number, v = 10) => Array.from({ length: n }, () => v);

test("brk20: a close above every close of the 20 before, on 2x the 50-session mean volume", () => {
  const close = flat(60, 10);
  const vol = flat(60, 100);
  close[59] = 11;
  vol[59] = 200;
  assert.equal(brk20At(close, vol, 59), true);
  vol[59] = 199;
  assert.equal(brk20At(close, vol, 59), false);
  close[59] = 10; // equal to the high is not above it
  vol[59] = 500;
  assert.equal(brk20At(close, vol, 59), false);
  assert.equal(brk20At(close, null, 59), false, "not above the high: false even without volume");
  close[59] = 11;
  assert.equal(brk20At(close, null, 59), null);
  assert.equal(brk20At(close, vol, 10), null, "fewer than 20 earlier closes");
  const c21 = [...flat(20, 5), 6];
  assert.equal(brk20FromCloses(c21, 2.1), true);
  assert.equal(brk20FromCloses(c21, 1.9), false);
  assert.equal(brk20FromCloses(c21, null), null);
  assert.equal(brk20FromCloses(flat(20, 5), 3), null);
});

test("gap10 and up3", () => {
  assert.equal(gap10At([10, 11], [10, 10.5], 1), true);
  assert.equal(gap10At([10, 10.99], [10, 10.5], 1), false);
  assert.equal(gap10At([10, 11], [10, 10.5], 0), null);
  assert.equal(up3At([1, 2, 3, 4], 3), true);
  assert.equal(up3At([1, 2, 2, 4], 3), false);
  assert.equal(up3At([1, 2, 3], 2), null);
});

test("setup parts: jump at 1.2x, days-to-cover change, missing prior report", () => {
  const s = setupParts({ dtcRank: 0.86, shares: 120, previous: 100, dtc: 5, dtcBefore: 4, priorRead: true, catalyst: false });
  assert.deepEqual(s, { dtc: 0.9, siUp: 1, siJump: 1, dtcUp: 1, catalyst: 0 });
  assert.equal(setupParts({ dtcRank: 0.5, shares: 119, previous: 100, dtc: 5, dtcBefore: null, priorRead: true, catalyst: true }).siJump, 0);
  assert.equal(setupParts({ dtcRank: 0.5, shares: 119, previous: 100, dtc: 5, dtcBefore: null, priorRead: true, catalyst: true }).dtcUp, 0, "no row in the report before counts 0");
  assert.equal(setupParts({ dtcRank: 0.5, shares: 119, previous: 100, dtc: 5, dtcBefore: 4, priorRead: false, catalyst: true }).dtcUp, null, "no prior report stored: not read");
  assert.equal(setupParts({ dtcRank: null, shares: 1, previous: null, dtc: null, dtcBefore: null, priorRead: true, catalyst: null }).siUp, null);
});

const parts = (o: Partial<V2Parts>): V2Parts => ({ ...Object.fromEntries(PART_KEYS.map((k) => [k, 0])), ...o }) as V2Parts;

test("stage badge: ignition beats setup; setup needs two fuel parts; unread parts give null", () => {
  assert.equal(stageBadge(parts({ brk20: 1 })), "IGNITION");
  assert.equal(stageBadge(parts({ up5: 1, rvol2in5: 1 })), "IGNITION");
  assert.equal(stageBadge(parts({ up5: 1 })), "NONE");
  assert.equal(stageBadge(parts({ dtc: 0.8, catalyst: 1 })), "SETUP");
  assert.equal(stageBadge(parts({ dtc: 0.7, catalyst: 1 })), "NONE");
  assert.equal(stageBadge({ ...parts({ catalyst: 1 }), dtcUp: null }), null);
  assert.equal(stageBadge(NO_PARTS), null);
  assert.equal(v2Scored(parts({})), true);
  assert.equal(v2Scored({ ...parts({}), gap10: null }), false);
});

test("fitLogisticMulti with one part matches the v1 one-variable fit", () => {
  const rnd = mulberry32(7);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < 4000; i++) {
    const x = Math.floor(rnd() * 5);
    xs.push(x);
    ys.push(rnd() < sigmoid(-2 + 0.4 * x) ? 1 : 0);
  }
  const one = fitLogistic(groupXY(xs, ys), 0);
  const multi = fitLogisticMulti(groupRows(xs.map((x) => [x]), ys), 0);
  assert.ok(Math.abs(one.a - multi.a) < 1e-6 && Math.abs(one.b - multi.w[0]) < 1e-6, `${JSON.stringify(one)} vs ${JSON.stringify(multi)}`);
});

test("fitLogisticMulti recovers two weights and the split adds up", () => {
  const rnd = mulberry32(11);
  const X: number[][] = [];
  const ys: number[] = [];
  for (let i = 0; i < 40000; i++) {
    const a = rnd() < 0.3 ? 1 : 0;
    const b = rnd() < 0.5 ? 1 : 0;
    X.push([a, b]);
    ys.push(rnd() < sigmoid(-2 + 1.0 * a - 0.5 * b) ? 1 : 0);
  }
  const f = fitLogisticMulti(groupRows(X, ys));
  assert.ok(Math.abs(f.a + 2) < 0.1 && Math.abs(f.w[0] - 1) < 0.1 && Math.abs(f.w[1] + 0.5) < 0.1, JSON.stringify(f));
  const fit = { a: -1, w: PART_KEYS.map((_, i) => i / 10) };
  const p = parts({ dtc: 1, brk20: 1 });
  const s = split(fit, p);
  assert.ok(Math.abs(fit.a + s.setup + s.ignition - Math.log(predict(fit, vectorOf(p)) / (1 - predict(fit, vectorOf(p))))) < 1e-9);
});

test("readings: a probability only for passed targets, untested otherwise", () => {
  const h: Pick<SqueezeV2History, "targets" | "status"> = {
    status: "scored",
    targets: [
      { target: "UP25_10", verdict: "passed", lastFit: { month: "2026-10", a: -3, w: PART_KEYS.map(() => 0.1) } } as SqueezeV2History["targets"][number],
      { target: "UP10_5", verdict: "did not pass", lastFit: { month: "2026-10", a: -3, w: PART_KEYS.map(() => 0.1) } } as SqueezeV2History["targets"][number],
    ],
  };
  const r = v2Readings(parts({ dtc: 0.5 }), h);
  assert.equal(r.find((x) => x.target === "UP25_10")?.kind, "forecast");
  assert.equal(r.find((x) => x.target === "UP10_5")?.kind, "untested");
  assert.equal(r.find((x) => x.target === "UP10_5")?.p, null);
  assert.equal(r.find((x) => x.target === "UP50_20")?.verdict, "pending");
  assert.equal(v2Readings(parts({}), { status: "pending", targets: [] }).every((x) => x.kind === "untested"), true);
  assert.equal(frozenV2(parts({}), h), null, "a target without a fit freezes nothing");
});

test("threshold files: Nasdaq Trader and NYSE shapes (fixtures read once on 2026-12-07)", () => {
  const nq = parseThresholdFile(readFileSync(new URL("../../data/fixtures/regsho-threshold/nasdaqth20261204.txt", import.meta.url), "utf8"));
  assert.ok(nq && nq.symbols.length > 50 && nq.symbols.includes("AKAN") && nq.stamp === "20261204230009");
  const ny = parseThresholdFile(readFileSync(new URL("../../data/fixtures/regsho-threshold/NYSEArcath20261204.txt", import.meta.url), "utf8"));
  assert.ok(ny && ny.symbols.includes("ASHR"));
  assert.deepEqual(parseThresholdFile("Symbol|Security Name|Market Category|Reg SHO Threshold Flag|Filler|Filler\n20261204210500\n"), { symbols: [], stamp: "20261204210500" });
  assert.equal(parseThresholdFile("<html>blocked</html>"), null);
  const st = { at: "x", days: [{ day: "2026-12-04", nasdaq: ["AKAN"], nyse: [], nyseMarkets: 3 }, { day: "2026-12-03", nasdaq: ["AKAN", "ZZZ"], nyse: null, nyseMarkets: 0 }] };
  assert.deepEqual(thresholdFor("akan", st), { on: true, days: 2, read: 2, newest: "2026-12-04", source: "Nasdaq Trader" });
  assert.deepEqual(thresholdFor("ZZZ", st), { on: false, days: 1, read: 2, newest: "2026-12-04", source: "Nasdaq Trader" });
  assert.equal(thresholdFor("A", { at: "x", days: [] }), null);
});

test("short-sale volume trend: 5 vs 20 files, volume-weighted, needs 10 files", () => {
  const days = Array.from({ length: 20 }, (_, i) => ({ day: `2026-11-${String(30 - i).padStart(2, "0")}`, v: { X: [i < 5 ? 60 : 40, 100] as [number, number] } }));
  const r = shortVolTrend("x", { at: "", days });
  assert.ok(r && Math.abs(r.r5 - 0.6) < 1e-12 && Math.abs(r.r20 - 0.45) < 1e-12 && r.n5 === 5 && r.n20 === 20);
  assert.equal(shortVolTrend("X", { at: "", days: days.slice(0, 9) }), null);
});

test("evidence lines: every line names a source; missing ones say why with a dash", () => {
  const L = evidenceLines({ parts: { ...parts({ up3: 1 }), gap10: null }, si: { shares: 130, previous: 100, daysToCover: 6, dtcBefore: 4, settlement: "2026-11-13", priorSettlement: "2026-10-31" }, chartDay: "2026-12-04", chartSource: "Explosive board chart", threshold: null, thresholdWhy: "(no list read yet)", shortVol: null, shortVolWhy: null, pauses: null, calls: null, catalyst: null });
  assert.ok(L.every((l) => l.source.length > 0));
  assert.match(L.find((l) => l.key === "siChange")!.value, /\+30%/);
  assert.match(L.find((l) => l.key === "dtcChange")!.value, /4\.0 → 6\.0/);
  assert.match(L.find((l) => l.key === "threshold")!.value, /^–/);
  assert.match(L.find((l) => l.key === "gap10")!.value, /^–/);
  assert.equal(L.find((l) => l.key === "threshold")!.inScore, false);
  assert.equal(L.find((l) => l.key === "brk20")!.inScore, true);
});

test("forward arithmetic: v1 vs v2 Brier per session, placebo, verdicts", () => {
  assert.equal(V2_HISTORY_ID, "2026-12-07-squeeze-v2-history");
  assert.equal(V2_FORWARD_ID, "2026-12-07-squeeze-v2-forward");
  assert.ok(V1_UP10_5.a < 0);
  const mk = (day: string, good: boolean, hits = 3): { rec: V2Day; out: V2Outcome } => {
    const scored: V2Day["scored"] = [];
    const labels: V2Outcome["labels"] = {};
    for (let i = 0; i < 30; i++) {
      const hit = i < hits;
      scored.push([`S${i}`, 0.07, good ? (hit ? 0.5 : 0.02) : 0.07, 0.03, 0.01, 0.06, "NONE", 5]);
      labels[`S${i}`] = [hit ? 1 : 0, 0, 0, 0];
    }
    return { rec: { day, version: "squeeze-v2", writtenAt: "", fits: null, scored, notScored: {} }, out: { gradedAt: "", labels, missing: 0 } };
  };
  const s = v2Session(mk("2027-01-04", true).rec, mk("2027-01-04", true).out);
  assert.ok(s.counts && s.diff! > 0 && s.top20[0]! === 3 / 20);
  const days = Array.from({ length: V2FWD.minSessions }, (_, i) => mk(`2027-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, true, 2 + (i % 3)));
  const t = v2Tally(days, "2027-06-01", false);
  assert.equal(t.verdict, "PASS");
  assert.equal(v2Tally(days.slice(0, 5), "2027-02-01").verdict, "COLLECTING");
  assert.equal(v2Tally(days.slice(0, 5), "2027-12-31").verdict, "TOO FEW TO TELL");
  const flatDays = days.map((d, i) => mk(d.rec.day, i % 2 === 0));
  assert.notEqual(v2Tally(flatDays.map((d) => ({ ...d, rec: { ...d.rec, scored: d.rec.scored.map((r) => [r[0], 0.5, 0.5, 0.5, 0.5, 0.5, r[6], r[7]] as V2Day["scored"][number]) } })), "2027-06-01", false).verdict, "PASS");
});
