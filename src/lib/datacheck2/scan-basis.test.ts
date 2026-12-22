// datacheck2 item 1: the scan measures on the long store's basis, so its figures equal pipeline7 remeasure's and the
// standing check's (formulas:f-scan-returns). Real anchors: CBSH and EMBJ, stored rows read 2026-12-22 22:02Z.
import assert from "node:assert/strict";
import { test } from "node:test";
import { nextSession } from "../nyse-calendar.ts";
import { sessionMetrics } from "../screens.ts";
import { onStoreBasis, type FactorRow } from "./scan-basis.ts";

/** NYSE sessions from `from`, n of them. */
function sessions(from: string, n: number): string[] {
  const out: string[] = [];
  let d = from;
  for (let k = 0; k < n; k++) {
    out.push(d);
    d = nextSession(d);
  }
  return out;
}

// CBSH: its yearly 5% stock dividend takes effect 2026-12-01; Yahoo's chart does not apply it, the long store does
// (adj_factor 1/1.05 on every row before it). Stored 2026-12-09: scan ret20 -0.14439, long store -0.10161.
const days = sessions("2026-08-03", 98);
const CUT = "2026-12-01";
const chart = days.map((d, i) => (d < CUT ? 56.03 : 47.94) * (1 + 0.0005 * Math.sin(i)));
const stored: FactorRow[] = days.filter((d) => d < CUT).map((d) => ({ day: d, close: chart[days.indexOf(d)], factor: 1 / 1.05 }));
const at = days.indexOf("2026-12-09");

test("CBSH: the scan's 20-session move is measured through the stock dividend the long store records", () => {
  const longStore = days.map((d, i) => chart[i] * (d < CUT ? 1 / 1.05 : 1));
  const want = sessionMetrics(longStore, days, at).m!;
  const asRead = sessionMetrics(chart, days, at).m!;
  assert.ok(Math.abs(asRead.ret20 - want.ret20) > 0.04, "the chart as read differs from the long store by the 5%");
  const got = sessionMetrics(onStoreBasis(days, chart, stored), days, at).m!;
  assert.ok(Math.abs(got.ret20 - want.ret20) < 1e-12, `ret20 ${got.ret20} against the long store's ${want.ret20}`);
  assert.ok(Math.abs(got.ret20 - -0.1016) < 0.002, `about -10.2%, not -14.4% (got ${got.ret20})`);
  assert.equal(got.ret5, want.ret5);
  assert.equal(got.high63, want.high63);
  assert.equal(got.low63, want.low63);
});

test("EMBJ: a 4-for-1 the chart did not apply reads as -1.6%, not -75%", () => {
  const ed = sessions("2026-08-03", 98);
  const split = "2026-11-17";
  const c = ed.map((d) => (d < split ? 78.73 : 19.7));
  const st: FactorRow[] = ed.filter((d) => d < split).map((d) => ({ day: d, close: 78.73, factor: 0.25 }));
  const i = ed.indexOf("2026-12-09");
  const asRead = sessionMetrics(c, ed, i).m!;
  assert.ok(asRead.ret20 < -0.7);
  const got = sessionMetrics(onStoreBasis(ed, c, st), ed, i).m!;
  assert.ok(Math.abs(got.ret20 - (19.7 / (78.73 * 0.25) - 1)) < 1e-12, `got ${got.ret20}`);
});

test("a chart Yahoo already re-based for a split it lists is used as it is", () => {
  // The long store's rows are raw 100 with factor 0.5 (basisChange applied); the chart shows 50: same basis already.
  const c = days.map((d) => (d < CUT ? 50 : 51));
  const st: FactorRow[] = days.filter((d) => d < CUT).map((d) => ({ day: d, close: 100, factor: 0.5 }));
  assert.deepEqual(onStoreBasis(days, c, st), c);
});

test("no stored factor, or a close the store holds otherwise: the chart as read", () => {
  assert.deepEqual(onStoreBasis(days, chart, undefined), chart);
  assert.deepEqual(onStoreBasis(days, chart, []), chart);
  const off: FactorRow[] = [{ day: days[0], close: chart[0] * 1.3, factor: 0.5 }];
  assert.deepEqual(onStoreBasis(days, chart, off), chart);
});

test("the newest close (the row's own day) keeps its value, so a scan row's close is the close as read", () => {
  const got = onStoreBasis(days, chart, stored);
  assert.equal(got[got.length - 1], chart[chart.length - 1]);
});
