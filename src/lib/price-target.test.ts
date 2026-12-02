import { test } from "node:test";
import assert from "node:assert/strict";
import { ownTarget, parseNasdaqTarget, parseYahooMonthly, reasons, type MonthBar } from "./price-target.ts";
import { loadPriceTarget } from "./price-target.server.ts";
import { priceTargetResults as R } from "./price-target-results.ts";
import { swingOf, quantile, tercileCuts, groupOf, edges, pinball } from "../../scripts/price-target-lib.mjs";
import { run } from "../../scripts/backtest-price-target.mjs";

const months = (n: number, end = "2026-11"): string[] => {
  const [y, m] = end.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7));
};
const bars = (n: number, f: (i: number) => number): MonthBar[] => months(n).map((month, i) => ({ month, close: f(i) }));
const wavy = (i: number) => 100 * Math.exp(0.01 * i + 0.08 * Math.sin(i * 1.7));

test("lib: swing, percentiles, groups and pinball loss", () => {
  assert.equal(swingOf([1, 2, 3]), null, "needs exactly 37 closes");
  assert.equal(swingOf(Array.from({ length: 37 }, () => 5)), null, "a flat price has no swing");
  const up = Array.from({ length: 37 }, (_, i) => Math.exp(i % 2 ? 0.1 : 0));
  assert.ok(Math.abs((swingOf(up) as number) - 0.1 * Math.sqrt(36 / 35)) < 0.002);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([1, 2], 0.25), 1.25);
  const cuts = tercileCuts([1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([groupOf(1, cuts), groupOf(4, cuts), groupOf(7, cuts)], [0, 1, 2]);
  assert.equal(pinball(1, 0, 0.9), 0.9);
  assert.ok(Math.abs(pinball(-1, 0, 0.9) - 0.1) < 1e-12);
  const e = edges(100, 0.1, [-1, 0, 1]);
  assert.equal(e[1], 100);
  assert.ok(e[0] < 100 && e[2] > 100 && Math.abs(e[0] * e[2] - 10000) < 1e-6);
});

test("ownTarget: edges are in order around the target, and need 37 months in a row", () => {
  const t = ownTarget(bars(40, wavy));
  assert.ok(t);
  assert.equal(t.setAt, "2026-11");
  assert.equal(t.forMonth, "2027-11");
  assert.ok(t.r80[0] < t.r50[0] && t.r50[0] < t.target && t.target < t.r50[1] && t.r50[1] < t.r80[1]);
  assert.equal(ownTarget(bars(36, wavy)), null, "too few months");
  const gap = bars(40, wavy).filter((b) => b.month !== "2025-06");
  assert.equal(ownTarget(gap), null, "a missing month inside the last 37");
  // The page computes exactly what the history test's stored percentiles say.
  const s = swingOf(bars(40, wavy).slice(-37).map((b) => b.close)) as number;
  const q = R.live.zq[groupOf(s, R.live.cuts as unknown as number[])][2];
  assert.ok(Math.abs(t.target - t.setClose * Math.exp(q * s * Math.sqrt(12))) < 1e-9);
});

test("parseYahooMonthly: finished months only, adjusted closes, bad bars dropped", () => {
  const ts = (m: string) => Date.parse(`${m}-01T05:00:00Z`) / 1000;
  const json = { chart: { result: [{ timestamp: [ts("2026-09"), ts("2026-10"), ts("2026-11"), ts("2026-12"), Date.parse("2026-12-02T21:00:00Z") / 1000], indicators: { quote: [{ close: [10, 11, null, 13, 13.5] }], adjclose: [{ adjclose: [9, 10, null, 13, 13.5] }] } }] } };
  assert.deepEqual(parseYahooMonthly(json, "2026-12"), [{ month: "2026-09", close: 9 }, { month: "2026-10", close: 10 }]);
  assert.deepEqual(parseYahooMonthly({}, "2026-12"), []);
  assert.deepEqual(parseYahooMonthly("<html>", "2026-12"), []);
});

test("parseNasdaqTarget: the real AAPL shape, and no target", () => {
  const real = { data: { symbol: "aapl", consensusOverview: { lowPriceTarget: 261.0, highPriceTarget: 425.0, priceTarget: 346.9, buy: 15, sell: 6, hold: 7 } } };
  assert.deepEqual(parseNasdaqTarget(real, "t"), { mean: 346.9, low: 261, high: 425, buy: 15, hold: 7, sell: 6, readAt: "t" });
  assert.equal(parseNasdaqTarget({ data: null, status: { rCode: 400 } }, "t"), null);
  assert.equal(parseNasdaqTarget({ data: { consensusOverview: { priceTarget: 0 } } }, "t"), null);
});

test("reasons: name the swing, today's price, analysts and the miss; no NaN", () => {
  const own = ownTarget(bars(40, wavy))!;
  const r = reasons(own, { mean: own.target * 3, low: 1, high: 2, buy: 3, hold: 2, sell: 1, readAt: "t" }, own.setClose);
  assert.equal(r.length, 5);
  assert.match(r[3], /above this site's wider range; of 6 analysts, 3 say buy, 2 hold and 1 sell/);
  assert.match(r[4], /missed the price a year later by \d+%/);
  assert.ok(!/NaN|undefined|Infinity/.test(r.join(" ")));
  assert.equal(reasons(own, null, null).length, 3);
});

test("history test: a tiny made-up file runs, and the stored result is a registered verdict", () => {
  // 60 stocks whose monthly log returns are a fixed pattern scaled by the stock's own size of swing.
  const all = months(120, "2026-12");
  const file: Record<string, Array<[string, number]>> = {};
  for (let k = 0; k < 60; k++) {
    let c = 50;
    file[`S${k}`] = all.map((m, i) => { c *= Math.exp((0.02 + 0.002 * k) * Math.sin(i * (1 + k / 7)) + 0.004); return [m >= "2017-01" ? m : m, c] as [string, number]; });
  }
  const res = run(file);
  assert.ok(res.verdict === "PASS" || res.verdict === "FAIL");
  assert.equal(res.live.zq.length, 3);
  assert.ok(["PASS", "FAIL"].includes(R.verdict));
  assert.equal(R.registerId, "2026-12-02-price-target-12m");
  for (const zq of R.live.zq) for (let i = 1; i < zq.length; i++) assert.ok(zq[i] > zq[i - 1]);
});

test("loadPriceTarget: builds from fake answers; a refusal gives a note and no second host is asked", async () => {
  const now = new Date("2026-12-02T15:00:00Z");
  const ms = months(41, "2026-12");
  const chart = { chart: { result: [{ meta: { regularMarketPrice: 123 }, timestamp: ms.map((m) => Date.parse(`${m}-01T05:00:00Z`) / 1000), indicators: { adjclose: [{ adjclose: ms.map((_, i) => wavy(i)) }] } }] } };
  const asked: string[] = [];
  const ok = (async (url: string) => {
    asked.push(new URL(url).host);
    const body = url.includes("yahoo") ? chart : { data: { consensusOverview: { priceTarget: 150, lowPriceTarget: 100, highPriceTarget: 200, buy: 2, hold: 1, sell: 0 } } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  const v = await loadPriceTarget("TSTA", now, ok, null);
  assert.ok(v.own && v.own.setAt === "2026-11");
  assert.equal(v.price, 123);
  assert.equal(v.analyst?.mean, 150);
  assert.deepEqual(asked, ["query1.finance.yahoo.com", "api.nasdaq.com"]);

  const asked2: string[] = [];
  const refuse = (async (url: string) => {
    asked2.push(new URL(url).host);
    return new Response("<html>", { status: 403, headers: { "content-type": "text/html" } });
  }) as unknown as typeof fetch;
  const r = await loadPriceTarget("TSTB", now, refuse, null);
  assert.equal(r.own, null);
  assert.match(r.ownNote ?? "", /refused/);
  assert.match(r.analystNote ?? "", /refused/);
  assert.deepEqual(asked2, ["query1.finance.yahoo.com", "api.nasdaq.com"], "one request a host, nothing else tried");
  assert.equal((await loadPriceTarget("not a symbol", now, refuse, null)).own, null);
});
