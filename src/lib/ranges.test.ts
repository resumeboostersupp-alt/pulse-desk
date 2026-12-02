import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rangeCalibration as rc } from "./range-calibration-results.ts";
import {
  classFacts, forecastDaily, HORIZONS, issueClass, marketFor, originIndex, originIsFresh, quantTableYear, seriesFromChart,
  storedQuantiles, targetPeriod, zValues, type ClassId, type Horizon, type Series, type YahooChart,
} from "./ranges.ts";

// The cached Yahoo files the range-calibration script read (pinned by sha256 in data/cache/xasset-ranges-manifest.json).
// data/cache is not in git, so the reproduction tests skip on a clone without it.
const CACHE = fileURLToPath(new URL("../../data/cache/", import.meta.url));
const MANIFEST = CACHE + "xasset-ranges-manifest.json";
const fileFor = (y: string) => (y.endsWith("=X") ? `history-world-yahoo-${y.replace("=X", "_X")}.json` : `xasset-yahoo-${y}.json`);
const GROUPS: Array<[ClassId, Horizon, string[]]> = [
  ["bond-funds", 0, ["TLT", "IEF"]],
  ["commodity-funds", 0, ["GLD", "DBC"]],
  ["currencies", 0, ["EURUSD=X", "JPY=X", "GBPUSD=X"]],
  ["currencies", 1, ["EURUSD=X", "JPY=X", "GBPUSD=X"]],
];
const needed = [...new Set(GROUPS.flatMap(([, , ys]) => ys))];
const haveCache = existsSync(MANIFEST) && needed.every((y) => existsSync(CACHE + fileFor(y)));
const skip = haveCache ? false : "data/cache (the script's pinned Yahoo files) is not on this machine";

function cached(y: string): Series {
  const raw = readFileSync(CACHE + fileFor(y));
  const pinned = JSON.parse(readFileSync(MANIFEST, "utf8")).files[fileFor(y)]?.sha256;
  assert.equal(createHash("sha256").update(raw).digest("hex"), pinned, `${fileFor(y)} is the file the script read`);
  // The script drops rows dated on or after its cutoff, 2026-12-02.
  const s = seriesFromChart(JSON.parse(raw.toString("utf8")) as YahooChart, marketFor(y)!.kind, "2026-12-02");
  assert.ok(s);
  return s;
}

test("the port issues the script's range for the week from 2026-11-27 (and the currency month from 2026-11-30) to every printed digit", { skip }, () => {
  const facts = classFacts(rc);
  for (const [cls, h, ys] of GROUPS) {
    const fact = facts.find((f) => f.cls === cls && f.horizon === HORIZONS[h])!;
    assert.equal(fact.showRange, true);
    // The script's run day: the next session after its last cached day, 2026-12-01.
    const out = issueClass(rc, cls, h, fact.model!, ys.map((yahoo) => ({ yahoo, s: cached(yahoo) })), () => "2026-12-02");
    for (const o of out) {
      const want = rc.site.markets.find((m) => m.series === o.yahoo)!.horizons[h].issued!;
      assert.ok(o.issued, `${o.yahoo} issued a range`);
      assert.equal(o.quantileSource, "results file");
      assert.equal(o.issued.originDate, h === 0 ? "2026-11-27" : "2026-11-30");
      assert.deepEqual(
        { originDate: o.issued.originDate, targetPeriod: o.issued.targetPeriod, targetDate: o.issued.targetDate, rows: o.issued.rows, priceAtOrigin: o.issued.priceAtOrigin, ranges: o.issued.ranges },
        { originDate: want.originDate, targetPeriod: want.targetPeriod, targetDate: want.targetDate, rows: want.rows, priceAtOrigin: want.priceAtOrigin, ranges: want.ranges },
        `${o.yahoo} ${HORIZONS[h]}`,
      );
    }
  }
});

test("the rebuilt quantiles agree with the results file's 2026 row to its 4 printed digits", { skip }, () => {
  for (const [cls, h, ys] of GROUPS) {
    const model = classFacts(rc).find((f) => f.cls === cls && f.horizon === HORIZONS[h])!.model!;
    const zl = ys.map((y) => { const s = cached(y); return zValues(s, forecastDaily(s.ret, s.dates, false, h)[model], h); });
    const live = quantTableYear(zl, 2026, h);
    const row = rc.cells[2 * ["us-stock-funds", "foreign-stock-funds", "bond-funds", "commodity-funds", "crypto", "currencies"].indexOf(cls) + h].models[model].quantiles.find((r) => r[0] === 2026)!;
    assert.equal(live.count, row[1]);
    assert.deepEqual(live.q!.map((v) => Number(v.toPrecision(4))), storedQuantiles(rc, cls, h, model, 2026));
  }
});

test("the 2026 HAR refit matches the script's own (kept only in its forecast cache) for TLT, GLD and EURUSD", { skip }, () => {
  for (const [y, cls] of [["TLT", "bond-funds"], ["GLD", "commodity-funds"], ["EURUSD=X", "currencies"]] as const) {
    const file = CACHE + `xasset-forecasts-${cls}.json`;
    if (!existsSync(file)) continue;
    const want = JSON.parse(readFileSync(file, "utf8")).series.find((x: { id: string }) => x.id === y).horizons[0].refits.find((r: { year: number }) => r.year === 2026);
    const s = cached(y);
    const got = forecastDaily(s.ret, s.dates, false, 0).refits.find((r) => r.year === 2026)!;
    assert.equal(got.fittedThrough, want.fittedThrough);
    assert.equal(got.nTrain, want.nTrain);
    assert.deepEqual(got.b.map((v) => Math.round(v * 1e6) / 1e6), want.b);
    assert.equal(Math.round(got.s2 * 1e10) / 1e10, want.s2);
  }
});

test("the registered figures read from the results file", () => {
  const f = classFacts(rc);
  const cell = (cls: string, h: string) => f.find((x) => x.cls === cls && x.horizon === h)!;
  const in100 = (x: number) => Math.round(100 * x);
  // Shown: held at 80 in 100, ended below, ended above, and the years.
  const shown: Array<[string, string, number, number, number, string, string]> = [
    ["bond-funds", "week", 79, 12, 8, "2009", "2022"],
    ["commodity-funds", "week", 81, 10, 10, "2012", "2022"],
    ["currencies", "week", 81, 9, 10, "2004", "2022"],
    ["currencies", "month", 81, 10, 9, "2005", "2022"],
  ];
  for (const [cls, h, held, below, above, from, to] of shown) {
    const c = cell(cls, h);
    assert.equal(c.showRange, true, `${cls} ${h}`);
    assert.deepEqual([in100(c.held![1].held), in100(c.held![1].below), in100(c.held![1].above), c.fromYear, c.toYear], [held, below, above, from, to], `${cls} ${h}`);
  }
  assert.equal(f.filter((x) => x.showRange).length, 4);
  // Not calibrated: the 80-in-100 held share.
  const notCal: Array<[string, string, number]> = [["us-stock-funds", "week", 83], ["us-stock-funds", "month", 83], ["foreign-stock-funds", "week", 82], ["foreign-stock-funds", "month", 81], ["bond-funds", "month", 77]];
  for (const [cls, h, x] of notCal) assert.equal(in100(cell(cls, h).notCalibratedHeld80!), x, `${cls} ${h}`);
  for (const [cls, h] of [["commodity-funds", "month"], ["crypto", "week"], ["crypto", "month"]]) assert.equal(cell(cls, h).tooFew, true, `${cls} ${h}`);
  assert.equal(cell("currencies", "week").widthLabel, "width not shown to beat a constant range");
  assert.equal(cell("bond-funds", "week").widthLabel, null);
  assert.equal(cell("bond-funds", "month").partlySeenLabel, "partly seen (flip-chance)");
});

test("the issuing clock: the range is issued at the last period end and held to the target date", () => {
  // Any weekday of a week issues from the Friday before it; a weekend already belongs to the next week.
  assert.deepEqual(targetPeriod("2026-12-02", 0, false), { key: "2026-11-30", start: "2026-11-30", target: "2026-12-06" });
  assert.deepEqual(targetPeriod("2026-12-04", 0, false), { key: "2026-11-30", start: "2026-11-30", target: "2026-12-06" });
  assert.deepEqual(targetPeriod("2026-12-05", 0, false), { key: "2026-12-07", start: "2026-12-07", target: "2026-12-13" });
  assert.deepEqual(targetPeriod("2026-12-02", 1, false), { key: "2026-12", start: "2026-12-01", target: "2026-12-31" });
  const dates = ["2026-11-24", "2026-11-25", "2026-11-27", "2026-11-30", "2026-12-01"];
  assert.equal(dates[originIndex(dates, "2026-11-30")], "2026-11-27");
  // A history whose last row is more than a period old is stale.
  assert.equal(originIsFresh("2026-11-27", { start: "2026-11-30" }, 0), true);
  assert.equal(originIsFresh("2026-11-20", { start: "2026-11-30" }, 0), false);
  assert.equal(originIsFresh("2026-11-30", { start: "2026-12-01" }, 1), true);
  assert.equal(originIsFresh("2026-10-30", { start: "2026-12-01" }, 1), false);
});

test("the issuing clock at a year end and around a market holiday", () => {
  // Christmas week 2026: the week of Mon 28 Dec runs to Sun 3 Jan 2027 and issues from Thu 24 Dec (25 Dec closed).
  const xmas = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
  const wk = targetPeriod("2026-12-31", 0, false);
  assert.deepEqual(wk, { key: "2026-12-28", start: "2026-12-28", target: "2027-01-03" });
  assert.equal(xmas[originIndex(xmas, wk.start)], "2026-12-24");
  assert.equal(originIsFresh("2026-12-24", wk, 0), true);
  // Saturday 2 Jan 2027 already belongs to the week of Mon 4 Jan, issued from Thu 31 Dec 2026 (a 2026 origin, so the 2026 quantiles).
  const ny = targetPeriod("2027-01-02", 0, false);
  assert.deepEqual(ny, { key: "2027-01-04", start: "2027-01-04", target: "2027-01-10" });
  assert.equal(xmas[originIndex(xmas, ny.start)], "2026-12-31");
  assert.equal(originIsFresh("2026-12-31", ny, 0), true);
  // The currency month of January 2027 issues from the last December row.
  const jan = targetPeriod("2027-01-15", 1, false);
  assert.deepEqual(jan, { key: "2027-01", start: "2027-01-01", target: "2027-01-31" });
  assert.equal(xmas[originIndex(xmas, jan.start)], "2026-12-31");
  assert.equal(originIsFresh("2026-12-31", jan, 1), true);
  // Good Friday 2027 (26 Mar): the next week issues from Thu 25 Mar, still fresh.
  assert.equal(originIsFresh("2027-03-25", targetPeriod("2027-03-29", 0, false), 0), true);
  // A history that stops two weeks back is stale.
  assert.equal(originIsFresh("2026-12-18", ny, 0), false);
});

test("a currency with a weekend row, or a stale history, gets no range", () => {
  const day = 86400;
  const t0 = Date.UTC(2020, 0, 1) / 1000;
  const stamps: number[] = [], closes: number[] = [];
  for (let k = 0, p = 1; stamps.length < 1800; k++) {
    const ts = t0 + k * day;
    const wd = new Date(ts * 1000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    p *= Math.exp(0.004 * Math.sin(k * 1.7) + 0.003 * Math.cos(k * 0.31));
    stamps.push(ts); closes.push(p);
  }
  const chart = (st: number[]): YahooChart => ({ chart: { result: [{ meta: { exchangeTimezoneName: "UTC" }, timestamp: st, indicators: { quote: [{ close: closes }] } }] } });
  const last = new Date(stamps[stamps.length - 1] * 1000).toISOString().slice(0, 10);
  const today = new Date(Date.parse(last + "T00:00:00Z") + 3 * day * 1000).toISOString().slice(0, 10);
  const run = (s: Series | null, on: string) => issueClass(rc, "currencies", 0, "har", [{ yahoo: "EURUSD=X", s }], () => on)[0].issued;
  const clean = seriesFromChart(chart(stamps), "fx");
  assert.ok(run(clean, today), "a clean, current history issues a range");
  assert.equal(run(clean, "2028-06-01"), null, "a history months old is stale");
  const weekend = [...stamps];
  weekend[500] = weekend[500] - (new Date(weekend[500] * 1000).getUTCDay() + 1) * day; // move one row to a Saturday
  weekend.sort((a, b) => a - b);
  assert.equal(run(seriesFromChart(chart(weekend), "fx"), today), null);
  assert.equal(run(null, today), null);
});
