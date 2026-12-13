import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAG_ORDER, NEED, dayRecord, forwardTally, gradeFrom, growthLine, keepJudged, packFlags, radarRows, readMarket, unpackFlag, type DayRecord, type GradedDay, type RadarRow } from "./breakout-forward.ts";
import { breakoutCount, passedRules, ruleStatus, tripped } from "./breakout-status.ts";
import { breakoutResults } from "./breakout-results.ts";
import type { BreakoutBars } from "./breakout-rules.ts";

const day = (i: number) => new Date(Date.UTC(2025, 0, 1) + i * 86400_000).toISOString().slice(0, 10);
function series(n: number, f: (i: number) => number, vol = true): BreakoutBars {
  const close = Array.from({ length: n }, (_, i) => f(i));
  return { days: close.map((_, i) => day(i)), open: close, high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99), close, volume: vol ? close.map(() => 1e6) : null };
}

test("flags pack and unpack in the fixed order", () => {
  const p = packFlags({ highTightFlag: true, donchian20: false, canslim: true });
  assert.equal(p.length, FLAG_ORDER.length);
  assert.equal(unpackFlag(p, "highTightFlag"), true);
  assert.equal(unpackFlag(p, "donchian20"), false);
  assert.equal(unpackFlag(p, "vcp"), null);
  assert.equal(unpackFlag(p, "canslim"), true);
});

test("readMarket needs 300 bars; radarRows ranks within the kind and keeps volume rules to stocks", () => {
  assert.equal(readMarket("X", "X", "equity", series(299, () => 10)), null);
  const a = readMarket("A", "A", "equity", series(400, (i) => 10 + i * 0.05))!;
  const b = readMarket("B", "B", "equity", series(400, (i) => 30 - i * 0.02))!;
  const c = readMarket("C", "C", "crypto", series(400, (i) => 100 + 10 * Math.sin(i / 7), false))!;
  const rows = radarRows([a, b, c], new Map());
  assert.equal(rows.length, 3);
  const ra = rows.find((r) => r.id === "A")!;
  const rb = rows.find((r) => r.id === "B")!;
  assert.ok((ra.rsPercentile ?? 0) > (rb.rsPercentile ?? 100));
  assert.equal(rows.find((r) => r.id === "C")!.flags.pocketPivot, null);
  assert.equal(rows.find((r) => r.id === "C")!.flags.canslim, undefined);
  assert.equal(ra.flags.episodicPivot, null, "no earnings calendar forward");
  // A market off the list ranked against stored peers.
  const solo = radarRows([b], new Map(), [ra]);
  assert.equal(solo.length, 1);
  assert.equal(solo[0].rsPercentile, 0);
});

test("gradeFrom: decided from the series at the 60th later bar; no price only after 90 days", () => {
  const rec: DayRecord = { day: "2025-01-10", ids: ["A"], kinds: ["equity"], barDays: [day(9)], closes: [10], sharp: [0.5], flags: [packFlags({})], listed: 1, failed: [] };
  const short = series(50, () => 10);
  assert.equal(gradeFrom(rec, 0, short, "2025-02-20", new Set()), null);
  const jump = series(100, (i) => (i < 30 ? 10 : 16));
  assert.deepEqual(gradeFrom(rec, 0, jump, "2025-04-20", new Set()), [1, 0, 0.6000000000000001]);
  assert.equal(gradeFrom(rec, 0, null, "2025-03-01", new Set()), null);
  assert.deepEqual(gradeFrom(rec, 0, null, "2025-05-01", new Set()), [0, 1, -1]);
  assert.equal(gradeFrom(rec, 0, null, "2025-05-01", new Set(["A"])), "b");
});

test("the tally: collecting until the counts are met, judged verdicts kept", () => {
  const days: GradedDay[] = [];
  for (let m = 0; m < 8; m++) {
    for (let d = 0; d < 6; d++) {
      const ids = Array.from({ length: 30 }, (_, i) => `S${i}`);
      const flags = ids.map((_, i) => packFlags({ highTightFlag: i < 6 }));
      const date = new Date(Date.UTC(2027, m, 3 + d * 3)).toISOString().slice(0, 10);
      const rec = dayRecord(date, [], 30, []);
      Object.assign(rec, { ids, kinds: ids.map(() => "equity"), barDays: ids.map(() => date), closes: ids.map(() => 10), sharp: ids.map(() => 0.5), flags });
      days.push({ rec, outcomes: ids.map((_, i) => [i < 6 ? (i < 2 + (m % 3) + (d === 0 ? 1 : 0) ? 1 : 0) : i % 10 === 0 ? 1 : 0, 0, 0] as [number, number, number]) });
    }
  }
  const t = forwardTally(days, "2027-09-01", 300);
  const htf = t.rules.find((r) => r.id === "highTightFlag" && r.kind === "equity")!;
  assert.equal(htf.compare.n, 8 * 6 * 6);
  assert.ok(htf.compare.n >= NEED.equity);
  assert.equal(htf.verdict, "HOLDS FORWARD");
  const none = t.rules.find((r) => r.id === "vcp" && r.kind === "equity")!;
  assert.equal(none.verdict, "collecting", "never flagged, not yet due");
  assert.equal(forwardTally(days, "2028-02-01", 100).rules.find((r) => r.id === "vcp" && r.kind === "equity")!.verdict, "TOO FEW");
  const coin = t.rules.find((r) => r.id === "donchian20" && r.kind === "crypto")!;
  assert.equal(coin.verdict, "collecting");
  assert.equal(t.rules.some((r) => r.kind === "crypto" && r.id === "canslim"), false);
  const later = forwardTally(days.slice(0, 10), "2027-10-01", 100);
  const kept = keepJudged(t, later);
  assert.equal(kept.rules.find((r) => r.id === "highTightFlag" && r.kind === "equity")!.verdict, "HOLDS FORWARD");
});

test("status words come from the results file; only passed rules count; no NaN anywhere", () => {
  for (const kind of ["equity", "crypto", "futures"] as const) {
    for (const id of FLAG_ORDER) {
      const s = ruleStatus(id, kind);
      for (const v of [s.hitRate, s.falseAlarm, s.baseRate, s.collapseRate]) assert.ok(v == null || Number.isFinite(v), `${kind}:${id}`);
      assert.ok(!/NaN|undefined/.test(s.statusText));
      if (s.hitRate != null && s.falseAlarm != null) assert.ok(Math.abs(s.hitRate + s.falseAlarm - 1) < 1e-12);
    }
  }
  for (const p of breakoutResults.passed) assert.equal(ruleStatus(p.id, p.kind).state, "pass");
  assert.deepEqual(passedRules("equity"), breakoutResults.passed.filter((p) => p.kind === "equity").map((p) => p.id));
  const row = { kind: "equity" as const, flags: Object.fromEntries(breakoutResults.passed.filter((p) => p.kind === "equity").map((p) => [p.id, true])) } as Pick<RadarRow, "kind" | "flags">;
  const bc = breakoutCount(row);
  assert.equal(bc.count, bc.of);
  assert.equal(breakoutCount({ kind: "crypto", flags: {} }).count, passedRules("crypto").length ? null : null);
  const t = tripped({ kind: "equity", flags: { canslim: true, donchian20: true, ...(row.flags as object) } });
  assert.equal(t[t.length - 1].state, "untested");
  if (passedRules("equity").length) assert.equal(t[0].state, "pass");
  // A rule judged NO EDGE forward leaves the count.
  const tally = { at: "2028-02-01", daysGraded: 1, firstDay: null, lastDay: null, rules: passedRules("equity").map((id) => ({ id, kind: "equity" as const, compare: {} as never, placeboP95: null, placeboClears: null, verdict: "NO EDGE" as const, judgedOn: "2028-01-31" })) };
  assert.deepEqual(passedRules("equity", tally), []);
});

// dataaudit M12 (2026-12-12): the growth line read "EPS –, –, – … sales –, –, –" with no reason.
test("the growth line says why a figure is missing", () => {
  const f = (v: number | null | undefined) => (v == null ? "–" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%`);
  assert.match(growthLine(null, f), /not read for this stock yet; the quarters are read for 6 stocks a run/);
  assert.match(growthLine({ growth: null, growthAt: null }, f), /not read for this stock yet/);
  assert.equal(growthLine({ growth: null, growthAt: Date.parse("2026-12-10T05:00:00Z") }, f), "Growth (SEC filings): read 2026-12-10, no usable quarters came back for this stock.");
  const g = { epsYoy: [0.3, null, 0.1], salesYoy: [0.2, 0.15, 0.1], epsAccelerating: null, salesAccelerating: true, canslim: true, newestEnd: "2026-09-30" };
  const line = growthLine({ growth: g, growthAt: 1 }, f);
  assert.match(line, /newest quarter 2026-09-30\): EPS \+30\.0%, –, \+10\.0% on a year ago; sales \+20\.0%, \+15\.0%, \+10\.0%\./);
  assert.match(line, /year-ago figure is missing or not positive/);
  assert.doesNotMatch(growthLine({ growth: { ...g, epsYoy: [0.3, 0.2, 0.1] }, growthAt: 1 }, f), /year-ago/);
});
