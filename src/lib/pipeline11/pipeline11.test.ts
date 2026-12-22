// pipeline11 (amendment 2026-12-21-pipeline11-share-basis): the share-basis rules, pure. Figures are from the stores
// read on 2026-12-21 between 14:04Z and 14:07Z (audit1 family=symbols, prices, listings, marketstack); history before
// them is a deterministic walk. Days are NYSE sessions written out; nothing reads the clock.
//   node --experimental-strip-types --test src/lib/pipeline11/pipeline11.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { previousSession } from "../nyse-calendar.ts";
import { isRounded, oneEach, sameRatio } from "./same-split.ts";
import { splitFactorAfter } from "../split-after.ts";
import { marketValue, splitMultiple } from "../value/score.ts";
import { confirmedSplits, yearlyStockDividend } from "../pipeline7/splits.ts";
import { classifySteps, factorAfter, gapFills, onTodayBasis, remeasure, stepDays, type ScanRow, type StoredClose } from "../pipeline7/scan-repair.ts";
import { sessionMetrics } from "../screens.ts";
import { mergePack, type Pack } from "../screener-every.ts";
import { wroteRows } from "../pipeline7/run.server.ts";

const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const walk = (n: number, start: number): number[] => Array.from({ length: n }, (_, i) => Math.round(start * (1 + 0.01 * Math.sin(i * 1.7) + 0.004 * Math.cos(i * 0.31)) * 1000) / 1000);
const COMMON = new Set(sessionsTo("2026-12-18", 120));

// ---------------------------------------------------------------------------------------------- one split, two lists

test("sameRatio: Marketstack's three decimals are Yahoo's split (0.167 and 1/6, 0.013 and 1/75); other sizes are not", () => {
  assert.equal(sameRatio(0.167, 1 / 6), true);
  assert.equal(sameRatio(0.013, 1 / 75), true, "2.5% apart, but the same split written to three decimals");
  assert.equal(sameRatio(0.033, 1 / 30), true);
  assert.equal(sameRatio(2, 3), false);
  assert.equal(sameRatio(1.05, 1.1), false);
  assert.equal(isRounded(0.167), true);
  assert.equal(isRounded(1 / 6), false);
  const kept = oneEach([{ day: "2026-10-08", r: 0.167 }, { day: "2026-10-08", r: 1 / 6 }], (x) => x.r, (x, r) => ({ ...x, r }), 5);
  assert.deepEqual(kept, [{ day: "2026-10-08", r: 1 / 6 }], "one split, with the fuller ratio");
});

test("splitFactorAfter, MIN 1-for-6 of 2026-10-08 (failing first: both lists counted, 0.0278): one split, 1/6", () => {
  const both = [{ day: "2026-10-08", factor: 0.167 }, { day: "2026-10-08", factor: 1 / 6 }];
  assert.ok(Math.abs(splitFactorAfter(both, "2026-09-01", "2026-12-21") - 1 / 6) < 1e-12);
  // The earlier rules still hold: different sizes a day apart are two splits; the same far apart are both counted.
  assert.equal(splitFactorAfter([{ day: "2026-12-10", factor: 2 }, { day: "2026-12-11", factor: 3 }], "2026-12-01", "2026-12-21"), 6);
  assert.equal(splitFactorAfter([{ day: "2025-01-10", factor: 2 }, { day: "2026-01-10", factor: 2 }], "2024-12-01", "2026-12-21"), 4);
});

test("splitMultiple, a 1-for-75 listed as 0.013 and 0.0133333 (failing first: 2.5% apart, counted twice): one split on the value list", () => {
  const splits = [{ day: "2026-09-02", ratio: 0.013 }, { day: "2026-09-03", ratio: 1 / 75 }];
  assert.ok(Math.abs(splitMultiple(splits, "2026-06-30", "2026-12-18") - 1 / 75) < 1e-12);
  // Market value: 1,500,000 shares counted on 06-30 are 20,000 today; at $30, $600,000 (not $7,800).
  assert.ok(Math.abs(marketValue(30, 1_500_000, "2026-06-30", splits, "2026-12-18")! - 600_000) < 1e-6);
});

test("confirmedSplits: Yahoo's full ratio is used, one split dated twice is one, and CBSH's yearly 5% stock dividend counts", () => {
  const c = confirmedSplits([{ day: "2026-10-08", ratio: 0.167 }], [{ day: "2026-10-08", ratio: 1 / 6 }]);
  assert.deepEqual(c.confirmed, [{ day: "2026-10-08", ratio: 1 / 6 }]);
  const r75 = confirmedSplits([{ day: "2026-09-02", ratio: 0.013 }], [{ day: "2026-09-02", ratio: 1 / 75 }]);
  assert.equal(r75.confirmed.length, 1, "failing first: 'Yahoo lists a split of another size'");
  // ALM's one 2-for-3, dated 07-07 and 07-08 in both lists.
  const alm = confirmedSplits([{ day: "2026-07-07", ratio: 0.667 }, { day: "2026-07-08", ratio: 0.667 }], [{ day: "2026-07-07", ratio: 2 / 3 }, { day: "2026-07-08", ratio: 2 / 3 }]);
  assert.equal(alm.confirmed.length, 1);
  // CBSH: Marketstack's 2026-12-01 1.05; Yahoo's list holds 2020, 2021, 2024 and 2025 (December), not 2026.
  const yahoo = [{ day: "2020-12-01", ratio: 1.05 }, { day: "2021-12-01", ratio: 1.05 }, { day: "2024-12-03", ratio: 1.05 }, { day: "2025-12-02", ratio: 1.05 }];
  const cbsh = confirmedSplits([{ day: "2026-12-01", ratio: 1.05 }], yahoo);
  assert.equal(cbsh.confirmed.length, 1);
  assert.match(cbsh.confirmed[0].how!, /yearly stock dividend.*2025/);
  // Not when last year is missing, when only one earlier year, or for a spin-off size.
  assert.equal(yearlyStockDividend({ day: "2026-12-01", ratio: 1.05 }, yahoo.slice(0, 3)), null);
  assert.equal(yearlyStockDividend({ day: "2026-12-01", ratio: 1.05 }, yahoo.slice(3)), null);
  assert.equal(yearlyStockDividend({ day: "2026-10-27", ratio: 1.328 }, [{ day: "2025-10-27", ratio: 1.328 }, { day: "2024-10-27", ratio: 1.328 }]), null);
  // Spin-offs still need Yahoo's list (MOD 1.086, WDC 1.323).
  assert.equal(confirmedSplits([{ day: "2026-10-02", ratio: 1.086 }], []).unconfirmed.length, 1);
});

// ---------------------------------------------------------------------------------------------- SITM: added rows

test("remeasure, SITM 3-for-1 of 2026-12-07 (failing first: 11-24 and 11-25 were added on today's basis and read 42.03 and 42.90 in the adjusted view)", () => {
  const days = sessionsTo("2026-12-18", 100);
  const split = "2026-12-07";
  // closes_daily: Yahoo's history, adjusted for the split when read (raw on today's basis, factor 1).
  const today = walk(100, 145);
  const series: StoredClose[] = days.map((day, i) => ({ day, close: today[i], factor: 1 }));
  const adjust = [{ effective: split, factor: 1 / 3 }];
  const k = (d: string) => days.indexOf(d);
  const row = (d: string, close: number): ScanRow => {
    const m = sessionMetrics(today, days, k(d)).m!;
    return { day: d, close, ret1: m.ret1, ret5: m.ret5, ret20: m.ret20, z: m.z, surge: false, plunge: false, high63: false, low63: false };
  };
  const rows = [
    row("2026-11-20", today[k("2026-11-20")] * 3),
    row("2026-11-24", today[k("2026-11-24")]), // added by the repair on today's basis
    row("2026-11-25", today[k("2026-11-25")]),
    row("2026-11-27", today[k("2026-11-27")] * 3),
    row("2026-12-08", today[k("2026-12-08")]),
  ];
  // Before: the old-basis rows were "apart" and the two added ones looked right.
  const before = remeasure(series, rows);
  assert.equal(before.apart, 2);
  const r = remeasure(series, rows, undefined, { adjust });
  assert.deepEqual(r.changed.map((c) => c.day), ["2026-11-24", "2026-11-25"]);
  for (const c of r.changed) {
    assert.ok(Math.abs(c.now.close - today[k(c.day)] * 3) < 1e-9, "on the basis of its day");
    assert.match(c.why, /recorded split/);
    assert.ok(Math.abs(c.now.close * factorAfter(adjust, c.day) - today[k(c.day)]) < 1e-9, "the adjusted view reads today's close");
  }
  assert.equal(r.apart, 0);
  assert.equal(r.same, 3, "the old-basis rows and the row after the split are measured and agree");
  // The added session (11-23, no scan row) is written on the basis of its day too.
  assert.ok(r.added.length >= 1);
  for (const a of r.added) if (a.day < split) assert.ok(Math.abs(a.close - today[k(a.day)] * 3) < 1e-9);
  // Without a recorded split nothing changes from pipeline7's rule.
  assert.deepEqual(remeasure(series, rows.slice(4), undefined, { adjust: [] }).same, 1);
});

// ---------------------------------------------------------------------------------------------- steps over 45%

test("classifySteps and remeasure, VCYT 2026-11-05 52.52 to 24.00 (failing first: 19 rows held back as 'a split not applied?')", () => {
  const days = sessionsTo("2026-12-18", 100);
  const c = walk(100, 24).map((x, i) => (days[i] < "2026-11-05" ? Math.round(x * (52.52 / 24) * 100) / 100 : x));
  const series: StoredClose[] = days.map((day, i) => ({ day, close: c[i], factor: 1 }));
  const steps = stepDays(series);
  assert.deepEqual(steps.map((s) => s.day), ["2026-11-05"]);
  const ms = new Map([[steps[0].prevDay, steps[0].before], ["2026-11-05", steps[0].after]]);
  const [real] = classifySteps(steps, ms, []);
  assert.equal(real.verdict, "real");
  assert.equal(classifySteps(steps, ms, [{ day: "2026-11-04", ratio: 0.5 }])[0].verdict, "split listed");
  assert.equal(classifySteps(steps, new Map(), [])[0].verdict, "no second source");
  assert.equal(classifySteps(steps, new Map([[steps[0].prevDay, 50], ["2026-11-05", 50]]), [])[0].verdict, "second source differs");
  const k = days.indexOf("2026-12-01");
  const m = sessionMetrics(c, days, k).m!;
  const rows: ScanRow[] = [{ day: "2026-12-01", close: c[k], ret1: 0, ret5: m.ret5, ret20: m.ret20, z: m.z, surge: false, plunge: false, high63: false, low63: false }];
  assert.match(remeasure(series, rows).unmeasured[0].why, /one-session move/);
  const now = remeasure(series, rows, undefined, { real: new Set(["2026-11-05"]) });
  assert.equal(now.unmeasured.length, 0);
  assert.equal(now.changed.length, 1, "measured: its ret1 was wrong");
});

// ---------------------------------------------------------------------------------------------- gaps across a split

test("gapFills, MIN 1-for-6 of 2026-10-08 (failing first: Marketstack's as-traded 2.33 against the stored 13.98 left the gap): filled on today's basis", () => {
  const days = sessionsTo("2026-10-02", 30);
  const gap = "2026-09-22";
  const c = walk(30, 13.98);
  const kept: StoredClose[] = days.map((day, i) => ({ day, close: c[i], factor: 1 })).filter((r) => r.day !== gap);
  const ms = new Map(days.map((d, i) => [d, Math.round((c[i] / 6) * 10000) / 10000] as const));
  const splits = [{ day: "2026-10-08", ratio: 1 / 6 }];
  assert.match(gapFills(kept, ms, COMMON).left[0].why, /more than 0.5%/);
  const g = gapFills(kept, ms, COMMON, { splits });
  assert.equal(g.fill.length, 1);
  assert.equal(g.fill[0].day, gap);
  assert.ok(Math.abs(g.fill[0].close - onTodayBasis(ms.get(gap)!, gap, splits)) < 1e-9);
  assert.ok(Math.abs(g.fill[0].close / c[days.indexOf(gap)] - 1) < 0.001);
  assert.ok(Math.abs(g.fill[0].through! - 1 / 6) < 1e-9);
  // Never across a split dated within four days of the gap.
  assert.equal(gapFills(kept, ms, COMMON, { splits: [{ day: "2026-09-24", ratio: 1 / 6 }] }).fill.length, 0);
});

test("gapFills, CCZ (Marketstack volume 0 at a carried 64): filled, and marked volume 0, not a trade; a traded day stays volume null", () => {
  const days = sessionsTo("2026-12-11", 20);
  const kept: StoredClose[] = days.filter((d) => d !== "2026-12-08").map((day) => ({ day, close: 64, factor: 1 }));
  const ms = new Map(days.map((d) => [d, 64] as const));
  const g = gapFills(kept, ms, COMMON, { volume: new Map([["2026-12-08", 0]]) });
  assert.equal(g.fill[0].volume, 0);
  assert.equal(gapFills(kept, ms, COMMON, { volume: new Map([["2026-12-08", 1200]]) }).fill[0].volume, null);
  assert.equal("volume" in gapFills(kept, ms, COMMON).fill[0], false, "without volumes the fill is as before");
});

// ---------------------------------------------------------------------------------------------- packs and kept copies

test("mergePack: a long answer after a 3-for-1 puts the kept volumes on the new shares (failing first: kept as old shares, the usual volume a third)", () => {
  const old: Pack = { d: ["2026-12-03", "2026-12-04", "2026-12-07"], c: [450, 460, 155], v: [1000, 2000, 3000] };
  const got = { d: ["2026-12-03", "2026-12-04", "2026-12-07"], c: [150, 460 / 3, 155] };
  const m = mergePack(old, got, { long: true }).pack;
  assert.deepEqual(m.v.map((x) => Math.round(x!)), [3000, 6000, 9000]);
  // A long answer on the same basis keeps every volume as it is.
  assert.deepEqual(mergePack(old, { d: old.d, c: old.c }, { long: true }).pack.v, [1000, 2000, 3000]);
});

test("wroteRows: the kept copies are forgotten only when a repair wrote a row", () => {
  assert.equal(wroteRows({}), 0);
  assert.equal(wroteRows({ splits: { scan: { written: 0 }, closes: { rowsChanged: 0 } }, gaps: { written: 0 }, remeasure: { written: 0, addedWritten: 0 } }), 0);
  assert.equal(wroteRows({ gaps: { written: 2 }, remeasure: { written: 3, addedWritten: 1 } }), 6);
});

test("prev-close check (failing first: SRPT and EAI called wrong, MECPF 'corrected' to -96.8%): a previous close to the cent is right, a far stored close does not correct", async () => {
  const { judgePrev } = await import("../pipeline9/prev-repair.ts");
  const srpt = judgePrev({ symbol: "SRPT", day: "2026-12-21", close: 13.6, prev: 13.8 }, [{ store: "closes_daily", closes: new Map([["2026-12-18", 13.795], ["2026-12-10", 13.8]]) }]);
  assert.deepEqual(srpt, { is: "right" });
  const eai = judgePrev({ symbol: "EAI", day: "2026-12-21", close: 18.17, prev: 18.07 }, [{ store: "closes_daily", closes: new Map([["2026-12-18", 18.065], ["2026-12-14", 18.07]]) }]);
  assert.deepEqual(eai, { is: "right" });
  const mecpf = judgePrev({ symbol: "MECPF", day: "2026-12-18", close: 0.005, prev: 0.007 }, [{ store: "universe_bars", closes: new Map([["2026-12-17", 0.154], ["2026-12-09", 0.007]]) }]);
  assert.equal(mecpf.is, "apart");
  // A real two-session previous close is still found: 12.55 of 12-16 where 12-17 is stored at 12.96 (TK, pipeline9).
  const tk = judgePrev({ symbol: "TK", day: "2026-12-18", close: 13.37, prev: 12.55 }, [{ store: "closes_daily", closes: new Map([["2026-12-17", 12.96], ["2026-12-16", 12.55]]) }]);
  assert.equal(tk.is, "wrong");
});
