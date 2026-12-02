import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stockFundRange as sfr } from "./stock-fund-range-results.ts";
import { ewma, fundSeriesFromChart, issueFundWeek, regimes, shownFunds, tableFor, targetWeekOf, type FundChart } from "./stock-ranges-live.ts";

// The cached Yahoo files the stock-fund range script read, pinned by sha256 in data/cache/xasset-ranges-manifest.json
// and in the results file's own inputHashes. data/cache is not in git, so the reproduction test skips without it.
const CACHE = fileURLToPath(new URL("../../data/cache/", import.meta.url));
const MANIFEST = CACHE + "xasset-ranges-manifest.json";
const file = (s: string) => `xasset-yahoo-${s}.json`;
const shown = shownFunds(sfr);
const haveCache = existsSync(MANIFEST) && shown.every((f) => existsSync(CACHE + file(f.symbol)));
const skip = haveCache ? false : "data/cache (the script's pinned Yahoo files) is not on this machine";

function cached(symbol: string): FundChart {
  const raw = readFileSync(CACHE + file(symbol));
  const hash = createHash("sha256").update(raw).digest("hex");
  // Stop on a mismatch before any row is read.
  assert.equal(hash, JSON.parse(readFileSync(MANIFEST, "utf8")).files[file(symbol)]?.sha256, `${file(symbol)} is the file the manifest pins`);
  assert.equal(hash, sfr.inputHashes.find((h) => h.file === file(symbol))?.sha256, `${file(symbol)} is the file the script read`);
  return JSON.parse(raw.toString("utf8")) as FundChart;
}

test("only the class whose repair passed (and is not void) is shown: EFA and EEM", () => {
  assert.deepEqual(shown, [{ symbol: "EFA", cls: "foreign-stock-funds" }, { symbol: "EEM", cls: "foreign-stock-funds" }]);
  assert.equal(sfr.site.classes.find((c) => c.cls === "us-stock-funds")?.showRange, false);
});

test("the week a range is issued for: the week of the next weekday", () => {
  assert.equal(targetWeekOf("2026-11-30"), "2026-11-30");
  assert.equal(targetWeekOf("2026-12-02"), "2026-11-30");
  assert.equal(targetWeekOf("2026-11-29"), "2026-11-30"); // a Sunday
  assert.equal(targetWeekOf("2026-11-28"), "2026-11-30"); // a Saturday
});

test("the port issues the script's range for the week of 2026-11-30, from the 2026-11-27 close", { skip }, () => {
  for (const { symbol, cls } of shown) {
    const s = fundSeriesFromChart(cached(symbol), "2026-11-29");
    assert.ok(s);
    const want = sfr.site.markets.find((m) => m.symbol === symbol)!;
    const got = issueFundWeek(s, "2026-11-30", (y) => tableFor(sfr, cls, y));
    assert.ok(got, `${symbol} issued a range`);
    assert.equal(got.originDate, want.originDate);
    assert.equal(got.targetWeek, want.targetWeek);
    assert.equal(got.rows, want.rows);
    assert.equal(got.closeAtOrigin, want.closeAtOrigin);
    assert.equal(got.ewmaDailyVariance, want.ewmaDailyVariance);
    assert.equal(got.swingLog5d, want.swingLog5d);
    assert.equal(got.label, want.label);
    // The results file prints the quantiles to 5 significant digits, while the script used them unrounded, so each
    // printed bound may differ in its last digit (a quantile rounded to 5 digits moves by up to 5e-5 of itself, and the
    // bound is printed to 5 digits again): agree within a relative 1e-4.
    for (let l = 0; l < 3; l++) {
      assert.equal(got.ranges[l][0], want.ranges[l][0]);
      for (let k = 1; k < 5; k++) {
        const a = got.ranges[l][k], b = want.ranges[l][k];
        assert.ok(Math.abs(a - b) <= 1e-4 * Math.abs(b), `${symbol} level ${got.ranges[l][0]} column ${k}: ${a} against ${b}`);
      }
    }
    // The label is the script's: ranked against the series' own earlier values only.
    const G = regimes(s.ret);
    assert.equal(["calm", "middling", "wild"][G[s.ret.length - 1]], want.label);
    assert.ok(ewma(s.ret)[s.ret.length - 1] > 0);
  }
});

// The 8 Arm F index files the script built its quantile table from (pinned in levels-manifest.json).
const ARM_F = ["levels-yahoo-idx-ISEQ.json", "levels-yahoo-GD.AT.json", "levels-yahoo-OBX.OL.json", "levels-yahoo-idx-OMX.json", "levels-yahoo-idx-OMXH25.json", "levels-yahoo-PSI20.LS.json", "levels-yahoo-idx-OMXC25.json", "levels-yahoo-idx-JN0U.JO.json"];
const haveArmF = haveCache && existsSync(CACHE + "levels-manifest.json") && ARM_F.every((f) => existsSync(CACHE + f));

test("with the script's own unrounded quantiles, the port prints every digit the script printed", { skip: haveArmF ? false : "the Arm F index files are not on this machine" }, async () => {
  // The script's library, read as data from scripts/ (not part of the site). verifyHashes stops on any sha256 mismatch
  // before a row is read.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const L: any = await import(String(new URL("../../scripts/stock-ranges-lib.mjs", import.meta.url)));
  L.verifyHashes("levels-manifest.json", ARM_F);
  L.verifyHashes("xasset-ranges-manifest.json", shown.map((f) => file(f.symbol)));
  // Arm F's table exactly as backtest-stock-fund-range.mjs builds it (loadIndex, then model(): ewma, regimes, zBuckets, quantTables with minZ 500).
  const series = ARM_F.map((f, i) => L.buildSeries(String(i), L.loadYahoo(f).rows.map((r: { date: string; close: number }) => ({ date: r.date, price: r.close, close: r.close })), { gapDays: 15, stale: true }));
  const V = series.map((s: { ret: Float64Array }) => L.ewma(s.ret));
  const G = series.map((s: { ret: Float64Array }) => L.regimes(s.ret));
  const y0 = Math.min(...series.map((s: { firstDate: string }) => Number(s.firstDate.slice(0, 4))));
  const tables = L.quantTables(series.map((s: unknown, j: number) => L.zBuckets(s, V[j], G[j], 3)), Array.from({ length: 2026 - y0 + 1 }, (_, k) => y0 + k), 3, 500);
  const t26 = tables.get(2026);
  // That table is the one the results file prints, rounded to 5 digits.
  const byLabel = sfr.site.classes.find((c) => c.cls === "foreign-stock-funds")!.quantiles.byLabel as Record<string, { q: number[] }>;
  for (const [l, name] of ["calm", "middling", "wild"].entries()) assert.deepEqual(t26[l].q.map((v: number) => L.sig(v, 5)), byLabel[name].q);
  const exact = () => ({ calm: t26[0].q, middling: t26[1].q, wild: t26[2].q });
  for (const { symbol } of shown) {
    const got = issueFundWeek(fundSeriesFromChart(cached(symbol), "2026-11-29")!, "2026-11-30", exact)!;
    const want = sfr.site.markets.find((m) => m.symbol === symbol)!;
    assert.deepEqual(
      { originDate: got.originDate, targetWeek: got.targetWeek, rows: got.rows, closeAtOrigin: got.closeAtOrigin, ewmaDailyVariance: got.ewmaDailyVariance, swingLog5d: got.swingLog5d, label: got.label, ranges: got.ranges },
      { originDate: want.originDate, targetWeek: want.targetWeek, rows: want.rows, closeAtOrigin: want.closeAtOrigin, ewmaDailyVariance: want.ewmaDailyVariance, swingLog5d: want.swingLog5d, label: want.label, ranges: want.ranges },
    );
  }
});

test("a stale origin, an unlabelled origin or a year the results file does not hold issues no range", { skip }, () => {
  const s = fundSeriesFromChart(cached("EFA"), "2026-11-29")!;
  assert.equal(issueFundWeek(s, "2026-12-14", (y) => tableFor(sfr, "foreign-stock-funds", y)), null, "two weeks after the last row: stale");
  assert.equal(issueFundWeek(s, "2026-11-30", () => null), null, "no table for the year");
  assert.equal(tableFor(sfr, "foreign-stock-funds", 2027), null);
  const short = fundSeriesFromChart(cached("EFA"), "2002-03-01")!;
  assert.equal(issueFundWeek(short, "2002-03-04", (y) => tableFor(sfr, "foreign-stock-funds", y)), null, "too little history to label");
});

test("a payout already listed inside the target week is reported with its amount", () => {
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000;
  const dates = ["2024-01-01"];
  for (let k = 1; k < 800; k++) dates.push(new Date(Date.parse("2024-01-01T00:00:00Z") + k * 86400000).toISOString().slice(0, 10));
  const weekdays = dates.filter((d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()));
  const closes = weekdays.map((_, k) => 100 * Math.exp(0.01 * Math.sin(k)));
  const chart: FundChart = {
    chart: {
      result: [{
        meta: { gmtoffset: 0 },
        timestamp: weekdays.map(day),
        indicators: { quote: [{ close: closes }], adjclose: [{ adjclose: closes }] },
        events: { dividends: { a: { date: day("2026-01-14"), amount: 0.42 } } },
      }],
    },
  };
  const s = fundSeriesFromChart(chart)!;
  const table = () => ({ calm: [-2, -1, -0.5, 0.5, 1, 2], middling: [-2, -1, -0.5, 0.5, 1, 2], wild: [-2, -1, -0.5, 0.5, 1, 2] });
  const r = issueFundWeek(s, "2026-01-12", table)!;
  assert.ok(r);
  assert.equal(r.originDate, "2026-01-09");
  assert.equal(r.targetFriday, "2026-01-16");
  assert.deepEqual(r.payouts, [{ date: "2026-01-14", amount: 0.42 }]);
  assert.equal(r.payoutTotal, 0.42);
  assert.equal(issueFundWeek(s, "2026-01-05", table)?.payoutTotal, 0);
});
