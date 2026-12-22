// The sentiment gauges' pure arithmetic and parsers, against fixtures. No network.
//   node --experimental-strip-types --test src/lib/sentiment-gauges.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  episodes,
  extremeOf,
  GAUGES,
  gaugeReading,
  judgeCell,
  mulberry,
  parseSceStockRows,
  parseUmichCsv,
  parseYahooCloses,
  percentileOf,
  putCallTotal,
  ratioSeries,
  sourceRow,
  SOURCE_DECISIONS,
  trailingPct,
  verdictLine,
  zoneOf,
  type DayValue,
} from "./sentiment-gauges.ts";
import { sentimentGaugesResults } from "./sentiment-gauges-results.ts";

const fx = (name: string) => readFileSync(new URL(`./__fixtures__/sentiment2/${name}`, import.meta.url), "utf8");

test("percentiles: below plus half of equal; trailing window with a minimum", () => {
  assert.equal(percentileOf([1, 2, 3, 4], 3), 0.625);
  assert.equal(percentileOf([], 3), null);
  assert.deepEqual(trailingPct([5, 1, 2, 9], 2, 2), [null, null, 0.5, 1]);
});

test("extremes: the fear side decides which decile is fear", () => {
  assert.equal(extremeOf(0.95, "high"), "fear");
  assert.equal(extremeOf(0.95, "low"), "greed");
  assert.equal(extremeOf(0.05, "low"), "fear");
  assert.equal(extremeOf(0.1, "high"), null); // 0.1 is not below 0.1
  assert.equal(extremeOf(0.5, "high"), null);
  assert.equal(zoneOf(0.92, "high"), "extreme fear");
  assert.equal(zoneOf(0.92, "low"), "extreme greed");
  assert.equal(zoneOf(0.8, "high"), "fear");
  assert.equal(zoneOf(0.5, "low"), "neutral");
  assert.equal(zoneOf(null, "low"), "–");
});

test("episodes: a new run when the previous flag is more than the gap away", () => {
  const f = [true, true, false, false, false, true, false, true];
  assert.equal(episodes(f, 1), 3);
  assert.equal(episodes(f, 3), 2);
  assert.equal(episodes([], 3), 0);
});

test("judgeCell: a strong planted contrarian effect passes; noise does not; too few episodes say so", () => {
  const rng = mulberry(1);
  // 2,000 observations; every 100th run of 5 is extreme fear and followed by +5% instead of noise around 0.
  const obs = Array.from({ length: 2000 }, (_, i) => {
    const fear = i % 100 < 5;
    return { r: (fear ? 0.05 : 0) + (rng() - 0.5) * 0.02, side: fear ? ("fear" as const) : null };
  });
  const c = judgeCell(obs, "fear", 20, false, mulberry(2));
  assert.equal(c.verdict, "PASS");
  assert.equal(c.direction, "contrarian");
  assert.ok(c.p! <= 0.01);
  const noise = obs.map((o) => ({ ...o, r: (rng() - 0.5) * 0.02 }));
  assert.equal(judgeCell(noise, "fear", 20, false, mulberry(3)).verdict, "NO EDGE");
  const few = obs.slice(0, 300);
  assert.equal(judgeCell(few, "fear", 20, false, mulberry(4)).verdict, "TOO FEW TO TELL");
  assert.equal(judgeCell(obs, "greed", 20, false, mulberry(5)).verdict, "TOO FEW TO TELL");
});

test("parsers: Yahoo closes skip gaps and use the exchange's date; ratios join on day", () => {
  const v = parseYahooCloses(JSON.parse(fx("yahoo-vix.json")));
  assert.equal(v.length, 5);
  assert.ok(v.every(([d, x]) => /^\d{4}-\d\d-\d\d$/.test(d) && x > 0));
  assert.deepEqual(ratioSeries([["a", 2], ["b", 3]], [["b", 6], ["c", 1]]), [["b", 0.5]]);
  assert.deepEqual(parseYahooCloses({ chart: { result: [] } }), []);
});

test("parsers: OCC put/call totals; Michigan CSV; SCE sheet rows", () => {
  assert.deepEqual(putCallTotal({ A: [100, 50], B: [300, 150], bad: [1], C: ["x", 2] }), { calls: 400, puts: 200, ratio: 0.5 });
  assert.equal(putCallTotal({}).ratio, null);
  const u = parseUmichCsv(fx("umich-tbmics.csv"));
  assert.deepEqual(u[0], ["1952-11", 86.2]);
  assert.deepEqual(u[u.length - 1], ["2026-11", 51.5]);
  const s = parseSceStockRows(JSON.parse(fx("sce-stock-rows.json")));
  assert.equal(s[0][0], "2013-06");
  assert.ok(s.every(([m, x]) => /^\d{4}-\d\d$/.test(m) && x > 0 && x < 100));
  assert.ok(s.length >= 5);
});

test("gauge readings: percentile against earlier values, zone, a note when history is short", () => {
  const series: DayValue[] = Array.from({ length: 100 }, (_, i) => [`2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, i]);
  const g = gaugeReading("vix", series, "2026-12-07T00:00:00Z", null);
  assert.equal(g.value, 99);
  assert.equal(g.pct, 1);
  assert.equal(g.zone, "extreme fear");
  assert.match(g.verdict.line, /not run yet/);
  const short = gaugeReading("vix", series.slice(0, 10), null, null);
  assert.equal(short.pct, null);
  assert.match(short.note!, /needs 60/);
  const none = gaugeReading("umich", null, null, null);
  assert.equal(none.value, null);
  assert.equal(none.zone, "–");
});

test("verdict lines come from the results file; every gauge is in it", () => {
  assert.equal(sentimentGaugesResults.registerId, "2026-12-07-sentiment-gauges-history");
  for (const g of GAUGES) assert.ok(sentimentGaugesResults.gauges.some((x) => x.id === g.id), g.id);
  const passed = { gauges: [{ id: "vix", status: "ok", cells: [{ side: "fear" as const, h: 60, verdict: "PASS" as const, direction: "contrarian" as const }, { side: "greed" as const, h: 20, verdict: "NO EDGE" as const, direction: null }] }] };
  assert.match(verdictLine("vix", passed).line, /contrarian after extreme fear over 60 sessions/);
  const none = { gauges: [{ id: "vix", status: "ok", cells: [{ side: "fear" as const, h: 60, verdict: "NO EDGE" as const, direction: null }] }] };
  assert.match(verdictLine("vix", none).line, /no tested edge/);
  for (const g of GAUGES) assert.ok(verdictLine(g.id, sentimentGaugesResults).tested, g.id);
});

test("sources table: green on time, amber late, red after a refusal or never read, grey when off", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const base = { id: "x", name: "X", host: "h", licence: "l", rows: 3, refreshHours: 6, maxAgeHours: 72, note: null, now };
  assert.equal(sourceRow({ ...base, readAt: "2026-12-07T10:00:00Z" }).status, "green");
  assert.equal(sourceRow({ ...base, readAt: "2026-12-01T10:00:00Z" }).status, "amber");
  assert.equal(sourceRow({ ...base, readAt: "2026-12-07T10:00:00Z", note: "X turned a request down just now (answer 429)" }).status, "red");
  assert.equal(sourceRow({ ...base, readAt: null }).status, "red");
  assert.equal(sourceRow({ ...base, readAt: null, off: "switched off" }).status, "grey");
  assert.equal(sourceRow({ ...base, readAt: "2026-12-07T10:00:00Z" }).nextRead, "2026-12-07T16:00:00.000Z");
  assert.ok(SOURCE_DECISIONS.some((d) => d.outcome === "refused") && SOURCE_DECISIONS.some((d) => d.outcome === "paid"));
});

// sentiment5: a zone (and so an "extreme fear" day) is read only from a current newest value.
test("sentiment5: a gauge whose newest value is older than its cadence allows gives no zone and says why", async () => {
  const { gaugeReading, STALE_DAYS } = await import("./sentiment-gauges.ts");
  const days = Array.from({ length: 300 }, (_, i) => [new Date(Date.UTC(2030, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), i === 299 ? 99 : 1 + (i % 7) / 10] as [string, number]);
  const lastMs = Date.parse(`${days[299][0]}T00:00:00Z`);
  const fresh = gaugeReading("vix9d-ratio", days, null, null, null, 400, lastMs + 2 * 86_400_000);
  assert.equal(fresh.zone, "extreme fear");
  assert.equal(fresh.stale, false);
  const old = gaugeReading("vix9d-ratio", days, null, null, null, 400, lastMs + (STALE_DAYS.daily + 1) * 86_400_000);
  assert.equal(old.zone, "–");
  assert.equal(old.stale, true);
  assert.match(old.note ?? "", /newest value is dated .* older than this gauge's 6-day limit/);
  // Monthly series are dated by month; without a clock nothing is judged stale (the old behaviour).
  const months = Array.from({ length: 40 }, (_, i) => [`${2027 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, 50 + i] as [string, number]);
  assert.equal(gaugeReading("umich", months, null, null).stale, false);
  assert.equal(gaugeReading("umich", months, null, null, null, 120, Date.parse("2030-04-20T00:00:00Z")).stale, false);
  assert.equal(gaugeReading("umich", months, null, null, null, 120, Date.parse("2030-08-01T00:00:00Z")).stale, true);
});
