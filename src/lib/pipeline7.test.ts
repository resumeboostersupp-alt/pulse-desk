// pipeline7 (owner 2026-12-21: "Please upgrade all data from end to end ... debug everything in our data and formulas").
// The real rows are audit1's reads of 2026-12-21 05:08Z (/api/collect?only=audit1&family=symbols and family=prices).
// Days are NYSE sessions written out; no test reads the clock, so the suite reads the same under scripts/clock-ahead.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { metricsAt, sessionMetrics } from "./screens.ts";
import { isSession, previousSession } from "./nyse-calendar.ts";
import { backfillRewrite, gapFills, remeasure, type ScanRow, type StoredClose } from "./pipeline7/scan-repair.ts";

/** `n` NYSE sessions ending on `last`, ascending. */
const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
/** A deterministic wiggle (no randomness, so every run reads alike). */
const walk = (n: number, start = 50): number[] => Array.from({ length: n }, (_, i) => start * (1 + 0.01 * Math.sin(i * 1.7) + 0.004 * Math.cos(i * 0.31)));

test("sessionMetrics: on a series with no session missing it reads exactly what metricsAt reads (every bar, every figure)", () => {
  const days = sessionsTo("2026-12-18", 120);
  const closes = walk(120);
  for (let i = 60; i < 120; i++) {
    const a = metricsAt(closes, i);
    const b = sessionMetrics(closes, days, i).m;
    assert.deepEqual(b, a, `bar ${i} (${days[i]})`);
  }
});

// AADX, audit1 screen-ret1: the scan's answer of 2026-12-17 lacked 12-16, so the stored day return was 8.05 / 7.83
// (12-15) - 1 = +2.81% when the day was +1.39% (8.05 / 7.94). closes_daily now holds 12-16 from a later answer.
const AADX_TAIL: Array<[string, number]> = [["2026-11-30", 8.26], ["2026-12-01", 8.83], ["2026-12-02", 8.58], ["2026-12-03", 8.65], ["2026-12-04", 8.18], ["2026-12-07", 8.08], ["2026-12-08", 8.28], ["2026-12-09", 8.81], ["2026-12-10", 8.56], ["2026-12-11", 8.42], ["2026-12-14", 8.05], ["2026-12-15", 7.83], ["2026-12-16", 7.94], ["2026-12-17", 8.05], ["2026-12-18", 8.43]];
const withHistory = (tail: Array<[string, number]>, n = 90): { days: string[]; closes: number[] } => {
  const head = sessionsTo(previousSession(tail[0][0]), n);
  return { days: [...head, ...tail.map((t) => t[0])], closes: [...walk(n, tail[0][1]), ...tail.map((t) => t[1])] };
};

test("sessionMetrics, AADX 2026-12-17 (failing first: metricsAt read +2.81%): the missing 12-16 gives no reading, and with it the day is +1.39%", () => {
  const full = withHistory(AADX_TAIL);
  const gapDays = full.days.filter((d) => d !== "2026-12-16");
  const gapCloses = full.closes.filter((_, i) => full.days[i] !== "2026-12-16");
  const k = gapDays.indexOf("2026-12-17");
  const old = metricsAt(gapCloses, k)!;
  assert.ok(Math.abs(old.ret1 - (8.05 / 7.83 - 1)) < 1e-12, "the bug as stored: a two-session move read as the day's");
  const got = sessionMetrics(gapCloses, gapDays, k);
  assert.equal(got.m, null);
  assert.match(got.why!, /session before \(2026-12-16\) is missing/);
  const ok = sessionMetrics(full.closes, full.days, full.days.indexOf("2026-12-17")).m!;
  assert.ok(Math.abs(ok.ret1 - (8.05 / 7.94 - 1)) < 1e-12);
  // The 5-session move of 12-18 anchors on 12-11 by date (index counting with 12-16 missing would anchor on 12-10).
  const k18 = gapDays.indexOf("2026-12-18");
  assert.ok(Math.abs(sessionMetrics(gapCloses, gapDays, k18).m!.ret5 - (8.43 / 8.42 - 1)) < 1e-12);
  assert.ok(Math.abs(metricsAt(gapCloses, k18)!.ret5 - (8.43 / 8.56 - 1)) < 1e-12, "metricsAt counted six sessions");
});

test("sessionMetrics: a bar on a day the NYSE was shut is not measured", () => {
  const full = withHistory(AADX_TAIL);
  const days = [...full.days, "2026-12-25"];
  const closes = [...full.closes, 8.5];
  assert.equal(isSession("2026-12-25"), false);
  assert.match(sessionMetrics(closes, days, days.length - 1).why!, /not an NYSE session/);
});

test("backfillRewrite, BRK-A 2026-11-30 (failing first: 'do nothing' kept 867,565.10): the official 860,800 replaces the earlier read; SITM's rows on another share basis stay", () => {
  const stored = [
    { symbol: "BRK-A", day: "2026-11-30", close: 867565.1 },
    { symbol: "BRK-A", day: "2026-12-01", close: 861998.9 },
    { symbol: "BRK-A", day: "2026-12-02", close: 858000 },
    { symbol: "SITM", day: "2026-12-01", close: 463.5 },
    { symbol: "SITM", day: "2026-12-02", close: 452.8 },
    { symbol: "SITM", day: "2026-12-03", close: 472.5 },
  ];
  const fresh = [
    { symbol: "BRK-A", day: "2026-11-30", close: 860800 },
    { symbol: "BRK-A", day: "2026-12-01", close: 861998.9 },
    { symbol: "BRK-A", day: "2026-12-02", close: 858000 },
    { symbol: "SITM", day: "2026-12-01", close: 154.5 },
    { symbol: "SITM", day: "2026-12-02", close: 150.933 },
    { symbol: "SITM", day: "2026-12-03", close: 157.5 },
    { symbol: "NEW", day: "2026-12-03", close: 10 },
  ];
  const r = backfillRewrite(fresh, stored);
  assert.deepEqual(r.rewrite.map((x) => `${x.symbol} ${x.day} ${x.close}`), ["BRK-A 2026-11-30 860800", "BRK-A 2026-12-01 861998.9", "BRK-A 2026-12-02 858000"]);
  assert.equal(r.basisMoved, 3, "SITM: tonight's answer is a third of the stored rows (a 3-for-1): kept as stored");
  assert.equal(r.apart, 0);
});

// AHCO, audit1 closes-gaps: closes_daily lacks 2026-12-07; Marketstack's stored bars (the same listing) hold it.
const AHCO_KEPT: StoredClose[] = [["2026-11-27", 7.64], ["2026-11-30", 7.77], ["2026-12-01", 7.655], ["2026-12-02", 7.75], ["2026-12-03", 7.74], ["2026-12-04", 7.89], ["2026-12-08", 7.65], ["2026-12-09", 7.7], ["2026-12-10", 7.52], ["2026-12-11", 7.34], ["2026-12-14", 7.3]].map(([day, close]) => ({ day: day as string, close: close as number, factor: 1 }));
const AHCO_MS = new Map<string, number>([["2026-12-07", 7.71], ["2026-12-08", 7.65], ["2026-12-09", 7.7], ["2026-12-10", 7.52], ["2026-12-11", 7.34]]);
const COMMON = new Set(sessionsTo("2026-12-18", 40));

test("gapFills, AHCO 2026-12-07 (failing first: the session was missing): filled from Marketstack's stored 7.71, checked on the four sessions after it", () => {
  const g = gapFills(AHCO_KEPT, AHCO_MS, COMMON);
  assert.deepEqual(g.fill, [{ day: "2026-12-07", close: 7.71, factor: 1, checked: ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"] }]);
  assert.deepEqual(g.left, []);
});

test("gapFills: another listing (AMX in pesos: 1,100.88 against 24.71) or too few bars to check never fills a gap", () => {
  const amxKept: StoredClose[] = [["2026-11-27", 24.6], ["2026-11-28", 0], ["2026-12-01", 24.75], ["2026-12-02", 24.7]].filter(([, c]) => (c as number) > 0).map(([day, close]) => ({ day: day as string, close: close as number, factor: 1 }));
  const amxMs = new Map([["2026-11-30", 1100.88], ["2026-12-01", 1101.5], ["2026-12-02", 1099.2], ["2026-11-27", 1098]]);
  const g = gapFills(amxKept, amxMs, COMMON);
  assert.equal(g.fill.length, 0);
  assert.match(g.left[0].why, /more than 0.5% from the stored/);
  const thin = gapFills(AHCO_KEPT, new Map([["2026-12-07", 7.71], ["2026-12-08", 7.65]]), COMMON);
  assert.equal(thin.fill.length, 0);
  assert.match(thin.left[0].why, /too few to check the listing/);
  const none = gapFills(AHCO_KEPT, new Map(), COMMON);
  assert.match(none.left[0].why, /no bar for this stock yet/);
});

test("gapFills, RCI 2026-11-30: Marketstack's one bad bar (301.36 against 35.11) never fills the gap, though its other days agree", () => {
  const kept: StoredClose[] = [["2026-11-25", 34.9], ["2026-11-27", 35.0], ["2026-12-01", 35.4], ["2026-12-02", 35.6], ["2026-12-03", 35.5]].map(([day, close]) => ({ day: day as string, close: close as number, factor: 1 }));
  const ms = new Map([["2026-11-27", 35.0], ["2026-11-30", 301.36], ["2026-12-01", 35.4], ["2026-12-02", 35.6]]);
  const g = gapFills(kept, ms, COMMON);
  assert.equal(g.fill.length, 0);
  assert.match(g.left[0].why, /8\.51 times .*bad bar/);
});

test("gapFills: a filled close takes the adj_factor of the agreeing rows beside it, so close * adj_factor stays one series", () => {
  const kept = AHCO_KEPT.map((r) => ({ ...r, factor: 0.5 }));
  assert.equal(gapFills(kept, AHCO_MS, COMMON).fill[0].factor, 0.5);
});

const scanRow = (day: string, close: number, ret1: number): ScanRow => ({ day, close, ret1, ret5: 0, ret20: 0, z: null, surge: false, plunge: false, high63: false, low63: false });

test("remeasure, AADX 2026-12-17 from closes_daily (failing first: stored +2.81%): rewritten to +1.39%; a row on another basis or over an unapplied split is left", () => {
  const full = withHistory(AADX_TAIL);
  const series: StoredClose[] = full.days.map((day, i) => ({ day, close: full.closes[i], factor: 1 }));
  const rows = [scanRow("2026-12-17", 8.05, 8.05 / 7.83 - 1)];
  const r = remeasure(series, rows);
  assert.equal(r.changed.length, 1);
  assert.ok(Math.abs(r.changed[0].now.ret1 - (8.05 / 7.94 - 1)) < 1e-12);
  assert.equal(r.changed[0].why, "measured by NYSE session");
  // Run again on the rewritten row: nothing changes (the repair is idempotent).
  assert.equal(remeasure(series, [r.changed[0].now]).same, 1);
  // SITM: the scan row is three times the stored close (another basis): not rewritten here.
  assert.equal(remeasure(series, [scanRow("2026-12-17", 24.15, 0)]).apart, 1);
  // EMBJ: closes_daily's step of 78.73 to 18.90 (a split it never applied) inside the window: the row is left.
  const stepped = series.map((r) => (r.day < "2026-12-01" ? { ...r, close: r.close * 4 } : r));
  const e = remeasure(stepped, rows);
  assert.equal(e.changed.length, 0);
  assert.match(e.unmeasured[0].why, /more than 45% on 2026-12-01/);
});

test("remeasure: the stored official close replaces a pre-close read (BRK-A 2026-11-30) and a session filled in closes_daily gets its scan row", () => {
  const tail: Array<[string, number]> = [["2026-11-27", 862000], ["2026-11-30", 860800], ["2026-12-01", 855276], ["2026-12-02", 858000], ["2026-12-03", 862800]];
  const full = withHistory(tail);
  const series: StoredClose[] = full.days.map((day, i) => ({ day, close: full.closes[i], factor: 1 }));
  const rows = [scanRow("2026-11-27", 862000, 0), scanRow("2026-11-30", 867565.1, 867565.1 / 862000 - 1), scanRow("2026-12-03", 862800, 0)];
  const r = remeasure(series, rows);
  const brk = r.changed.find((c) => c.day === "2026-11-30")!;
  assert.equal(brk.now.close, 860800);
  assert.equal(brk.why, "the stored official close replaces an earlier read");
  assert.deepEqual(r.added.map((a) => a.day), ["2026-12-01", "2026-12-02"]);
});

// ------------------------------------------------------------------ splits (audit1 ms-splits-vs-adjustments)
import { adjustmentOf, around, basisOf, confirmedSplits, effectiveDay } from "./pipeline7/splits.ts";

test("splits: Marketstack's list counts only where Yahoo's holds the same split (J 1.01 and WDC 1.323 are spin-offs, CBSH 2026-12-01 is not in Yahoo's list yet)", () => {
  const c = confirmedSplits(
    [{ day: "2026-11-16", ratio: 4 }, { day: "2025-05-16", ratio: 1.01 }, { day: "2026-12-01", ratio: 1.05 }],
    [{ day: "2026-11-16", ratio: 4 }, { day: "2025-12-02", ratio: 1.05 }],
  );
  assert.deepEqual(c.confirmed, [{ day: "2026-11-16", ratio: 4 }]);
  assert.equal(c.unconfirmed.length, 2);
  assert.match(c.unconfirmed[0].why, /spin-off/);
});

test("splits, EMBJ (failing first: closes_daily read a 76% fall on 2026-11-17): the split takes effect where the stored rows jump, a day after both lists' day", () => {
  const rows = [{ day: "2026-11-12", close: 79.1 }, { day: "2026-11-13", close: 78.2 }, { day: "2026-11-16", close: 78.73 }, { day: "2026-11-17", close: 18.9 }, { day: "2026-11-18", close: 19.2 }];
  const split = { day: "2026-11-16", ratio: 4 };
  const eff = effectiveDay(rows, split);
  assert.equal(eff, "2026-11-17");
  const a = around(rows, eff);
  const v = basisOf(split, a.before!, 1, null, a.after);
  assert.equal(v.verdict, "old");
  const adj = adjustmentOf("EMBJ", split, v, eff)!;
  assert.deepEqual([adj.effective, adj.factor, adj.ratio], ["2026-11-17", 0.25, "4:1"]);
});

test("splits: rows already on the new basis are never adjusted again, judged on Marketstack's as-traded close or on the missing jump", () => {
  const split = { day: "2026-07-01", ratio: 2 };
  const adjusted = [{ day: "2026-06-29", close: 48.2 }, { day: "2026-06-30", close: 47.9 }, { day: "2026-07-01", close: 48.6 }];
  assert.equal(effectiveDay(adjusted, split), "2026-07-01");
  const b = around(adjusted, "2026-07-01");
  assert.equal(basisOf(split, b.before!, 1, 95.8, b.after).verdict, "new", "Marketstack traded at 95.80 that day");
  assert.equal(basisOf(split, b.before!, 1, null, b.after).verdict, "new", "no bar: the rows show no jump");
  assert.equal(basisOf({ day: "2026-12-01", ratio: 1.05 }, { day: "2026-11-30", close: 54.16 }, 1, null, { day: "2026-12-01", close: 49.92 }).verdict, "unclear", "a 5% stock dividend is inside a day's move");
  assert.equal(basisOf({ day: "2026-12-01", ratio: 1.05 }, { day: "2026-11-30", close: 54.16 }, 1, 54.16, { day: "2026-12-01", close: 49.92 }).verdict, "old", "Marketstack's as-traded close settles it");
});

test("splits (failing first: the 2026-12-21 09:30Z dry run called these rows old): a ratio near 1.25 whose rows show almost no jump is already adjusted; between the two readings nothing is written", () => {
  const v = (ratio: number, jump: number) => basisOf({ day: "2026-06-15", ratio }, { day: "2026-06-12", close: 100 }, 1, null, { day: "2026-06-15", close: 100 * jump }).verdict;
  assert.deepEqual([v(1.253, 0.988), v(1.272, 0.984), v(1.241, 0.972), v(1.327, 0.966), v(1.243, 0.949), v(1.328, 0.983)], Array(6).fill("new"), "ATRO, BDX, FDX, FTV, MIDD, MSGK");
  assert.deepEqual([v(0.667, 1.127), v(1.472, 0.906)], ["new", "new"], "ALM, LILA");
  assert.equal(v(1.204, 0.911), "unclear", "GPGI: as near one reading as the other");
  assert.deepEqual([v(4, 0.24), v(2, 0.52), v(1.25, 0.81), v(0.1, 9.6)], Array(4).fill("old"), "a real jump of the split's size");
  // The lists' day is kept when no session jumps by the split's size (BDX: moved two days on by a 1.6% day).
  const flat = [{ day: "2026-02-09", close: 100 }, { day: "2026-02-10", close: 101 }, { day: "2026-02-11", close: 100.5 }, { day: "2026-02-12", close: 98.9 }];
  assert.equal(effectiveDay(flat, { day: "2026-02-10", ratio: 1.272 }), "2026-02-10");
});

// ------------------------------------------------------------------ the Screener's newest read (audit1 screener-vs-universe)
import { withNewestRead } from "./screener-every.ts";

test("withNewestRead, ORPEF 2026-12-18 (failing first: the row showed 11.42): the store's 14.22 of the same session is measured; another session or another basis is not merged", () => {
  // 14.22 and 11.42 are audit1's; the earlier closes and the previous close are illustrative.
  const pack = { d: ["2026-12-16", "2026-12-17", "2026-12-18"], c: [11.3, 11.4, 11.42], v: [null, 100, 200] };
  const r = withNewestRead(pack, "2026-12-18", 14.22, 11.4);
  assert.deepEqual([r.pack!.c, r.moved], [[11.3, 11.4, 14.22], false]);
  assert.deepEqual(pack.c, [11.3, 11.4, 11.42], "the stored pack is not changed in place");
  assert.equal(withNewestRead(pack, "2026-12-17", 14.22, 11.4).pack, pack, "a read of another session");
  assert.equal(withNewestRead(pack, "2026-12-18", 5.71, 5.7).moved, true, "a 2-for-1 the history has not taken");
  assert.equal(withNewestRead(pack, "2026-12-18", null, null).pack, pack);
});

// ------------------------------------------------------------------ Asia-Pacific closes (formulas1 L4)
import { parseSparkDaily } from "./universe-wide.ts";

test("parseSparkDaily: an Asia-Pacific close is dated on its own exchange's day (failing first: Tokyo and Sydney read a day early) and a session still open gives no close; New York and London are unchanged", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  // Each exchange's real opening time on Friday 2026-12-18 in UTC, as Yahoo stamps a daily bar; prices illustrative.
  const open: Record<string, string> = { "7203.T": "2026-12-18T00:00:00Z", "005930.KS": "2026-12-18T00:00:00Z", "BHP.AX": "2026-12-17T23:00:00Z", "FPH.NZ": "2026-12-17T21:00:00Z", "0700.HK": "2026-12-18T01:30:00Z", "RELIANCE.NS": "2026-12-18T03:45:00Z", "SHEL.L": "2026-12-18T08:00:00Z", AAPL: "2026-12-18T14:30:00Z" };
  const answer = { spark: { result: Object.entries(open).map(([symbol, o]) => ({ symbol, response: [{ timestamp: [at(o) - 86_400, at(o)], indicators: { quote: [{ close: [10, 11] }] } }] })) } };
  const after = parseSparkDaily(answer, Date.parse("2026-12-19T00:00:00Z"));
  for (const s of Object.keys(open)) assert.deepEqual(after.get(s), { close: 11, prev: 10, day: "2026-12-18" }, s);
  const during = parseSparkDaily(answer, Date.parse("2026-12-18T03:00:00Z"));
  assert.deepEqual(during.get("7203.T"), { close: 10, prev: null, day: "2026-12-17" }, "Tokyo is open at noon local: Thursday's close stands");
});
