// The backdrop's server side (backdrop.server.ts) against an in-memory kv table: the strip and the asset lines from
// the kept copies (no outside request), a reader that fails, the factor-tilt collector step (staged over runs, a
// refusal pauses it, a failed read keeps the last tilt) and the picker rows' tilt read.
//
//   node --experimental-strip-types --test src/lib/backdrop.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { memory } from "./__fixtures__/free-feeds/kit.ts";
import { CURVE_KEY, JODI_KEY, OECD_KEY, PORTWATCH_KEY, REAL_KEY, TILT_KEY, TILT_REFUSAL_KEY, TILT_WANTED_KEY, collectFactorTilts, loadAssetBackdrop, loadBackdropStrip, readTilts, type SparkSeries, type TiltStore } from "./backdrop.server.ts";
import { FRENCH_KEY, NYFED_KEY } from "./fed-money.server.ts";
import { loadAssetContext } from "./asset-context.server.ts";
import type { FactorRow } from "./outside/french-factors.ts";

const NOW = Date.parse("2026-12-07T15:00:00Z");
const HOUR = 3600_000;
type Q = (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<Record<string, unknown>>>;

async function put(sql: unknown, key: string, value: unknown) {
  await (sql as Q)`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
}
const get = async (sql: unknown, key: string) => ((await (sql as Q)`select value from kv where key = ${key}`)[0]?.value ?? null) as Record<string, unknown> | null;

function weekdays(start: string, n: number): string[] {
  const out: string[] = [];
  let t = Date.parse(`${start}T12:00:00Z`);
  while (out.length < n) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
    t += 86400_000;
  }
  return out;
}

// Factor days with a simple deterministic pattern (no two columns proportional).
const DAYS = weekdays("2025-08-01", 330);
const FACTORS: FactorRow[] = DAYS.map((d, i) => ({ d, "Mkt-RF": Math.sin(i * 0.7) * 0.01, SMB: Math.cos(i * 1.3) * 0.006, HML: Math.sin(i * 2.1 + 1) * 0.005, RMW: Math.cos(i * 0.4 + 2) * 0.004, CMA: Math.sin(i * 3.3) * 0.003, Mom: Math.cos(i * 0.9 + 0.5) * 0.008 }));
const MONTHLY: FactorRow[] = ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"].map((d, i) => ({ d, "Mkt-RF": 0.01 + i * 0.001, SMB: -0.005, HML: 0.002, RMW: 0.001, CMA: -0.001, Mom: 0.004 }));
const LAST_FACTOR_DAY = DAYS[DAYS.length - 1];

/** Two years of closes with returns 1.2 x market + 0.5 x size, ending today; any day not in the factor files moves 0.1%. */
function sparkFor(beta = 1.2): SparkSeries {
  const days = weekdays("2024-12-09", 520);
  const byDay = new Map(FACTORS.map((f) => [f.d, f]));
  let c = 20;
  const closes = days.map((d, i) => {
    const f = byDay.get(d);
    if (i > 0) c *= 1 + (f ? beta * (f["Mkt-RF"] as number) + 0.5 * (f.SMB as number) : 0.001);
    return c;
  });
  return { days, closes };
}

async function seeded() {
  const sql = await memory();
  await put(sql, FRENCH_KEY, { at: NOW - 5 * HOUR, data: { daily: FACTORS, monthly: MONTHLY, crsp: "202610" } });
  await put(sql, NYFED_KEY, {
    at: NOW - 2 * HOUR,
    data: {
      rates: {
        SOFR: [{ d: "2026-11-27", r: 3.66, p1: null, p25: null, p75: null, p99: null, v: null }, { d: "2026-12-04", r: 3.68, p1: null, p25: null, p75: null, p99: null, v: null }],
        EFFR: [{ d: "2026-12-04", r: 3.64, p1: null, p25: null, p75: null, p99: null, v: null, lo: 3.5, hi: 3.75 }],
        OBFR: [], TGCR: [], BGCR: [],
      },
      rp: { rrp: [{ d: "2026-11-27", bn: 20.5, cpty: 10, rate: 3.5 }, { d: "2026-12-04", bn: 12.25, cpty: 8, rate: 3.5 }], repo: [] },
      soma: [{ d: "2026-11-26", total: 6200, tsy: 4200, mbs: 2000 }, { d: "2026-12-03", total: 6190, tsy: 4195, mbs: 1995 }],
    },
  });
  await put(sql, CURVE_KEY, { at: NOW - HOUR, data: { date: "2026-12-04", m3: 3.7, y2: 3.5, y10: 4.12, s2s10: 0.62 } });
  await put(sql, REAL_KEY, { at: NOW - HOUR, data: { date: "2026-12-04", y5: 1.3, y10: 1.85, y30: 2.4, y10MonthAgo: 1.95, y10YearLo: 1.6, y10YearHi: 2.3 } });
  await put(sql, OECD_KEY, {
    at: NOW - HOUR,
    data: {
      cli: [{ area: "USA", name: "United States", period: "2026-10", level: 100.4, ch1: 0.05, ch3: 0.21, series: [] }, { area: "DEU", name: "Germany", period: "2026-10", level: 99.1, ch1: -0.02, ch3: -0.12, series: [] }],
      unemployment: [],
      cpi: [{ area: "DEU", name: "Germany", period: "2026-10", value: 2.1, prev: 2.3, yearAgo: 2.0 }, { area: "USA", name: "United States", period: "2026-10", value: 2.9, prev: 3.0, yearAgo: 2.6 }],
    },
  });
  const rep = (month: string, total: number, change: number) => ({ month, prevMonth: "2026-08", economies: 70, total, prevTotal: total - change, change });
  await put(sql, JODI_KEY, { at: NOW - HOUR, data: { files: [], view: { latestMonth: "2026-09", series: [{ id: "stocks", label: "", units: "", economies: [], reporters: rep("2026-09", 4_123_000, -12_000) }, { id: "production", label: "", units: "", economies: [], reporters: rep("2026-09", 61_500, 300) }] } } });
  await put(sql, PORTWATCH_KEY, { at: NOW - HOUR, data: { latest: "2026-11-30", points: [{ id: "chokepoint6", name: "Strait of Hormuz", note: "Gulf oil and gas exports", from: "2026-11-24", to: "2026-11-30", ships: 98.4, tankers: 51.2, tons: null, yearAgoShips: 102, vsYear: -0.035, daily: [] }] } });
  await put(sql, "feed:macro-rate-chf", { at: NOW - HOUR, data: { date: "2026-12-01", rate: 0, ccy: "CHF", bank: "Swiss National Bank", label: "SNB policy rate", page: "https://data.snb.ch/" } });
  return sql;
}

test("strip: every line from the kept copies with its source, link and date; no outside request", async () => {
  const sql = await seeded();
  const fetched: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string) => {
    fetched.push(String(u));
    return new Response("", { status: 500 });
  }) as typeof fetch;
  try {
    const v = await loadBackdropStrip({ sql, now: NOW });
    const by = new Map(v.items.map((b) => [b.label, b]));
    assert.equal(by.get("Fed funds rate (EFFR)")!.value, "3.64%");
    assert.match(by.get("Fed funds rate (EFFR)")!.detail, /3\.50–3\.75%/);
    assert.equal(by.get("SOFR")!.asOf, "2026-12-04");
    assert.match(by.get("SOFR")!.detail, /up 2 basis points on the week/);
    assert.equal(by.get("10-year Treasury yield")!.value, "4.12%");
    assert.equal(by.get("Overnight reverse repo (RRP)")!.value, "$12.3 billion");
    assert.match(by.get("Overnight reverse repo (RRP)")!.detail, /−\$8\.3 billion on the week/);
    assert.equal(by.get("United States leading indicator (OECD)")!.value, "100.40");
    assert.match(by.get("United States leading indicator (OECD)")!.detail, /Above its long-run trend \(100\) and rising over 3 months \(\+0\.21\)/);
    assert.equal(by.get("Oil stocks (JODI)")!.value, "falling");
    assert.equal(by.get("Market factor (market over cash)")!.value, "+2.1% in Oct 2026");
    assert.equal(by.get("Market factor (market over cash)")!.asOf, "2026-10");
    for (const b of v.items) assert.ok(b.source && b.url && b.asOf, `${b.label} has source, link and date`);
    assert.deepEqual(fetched, [], "a page read asks no outside host");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("strip with a failed reader: that line reads '–' and says why; the others are unaffected", async () => {
  const sql = await seeded();
  const failing = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    if (values.includes(OECD_KEY)) throw new Error("store down");
    return (sql as unknown as Q)(strings, ...values);
  }) as unknown as typeof sql;
  const v = await loadBackdropStrip({ sql: failing, now: NOW });
  const by = new Map(v.items.map((b) => [b.label, b]));
  const cli = by.get("United States leading indicator (OECD)")!;
  assert.equal(cli.value, "–");
  assert.equal(cli.asOf, null);
  assert.ok(cli.detail.length > 10);
  assert.equal(by.get("Fed funds rate (EFFR)")!.value, "3.64%");
  // An empty store: every line "–", none missing.
  const blank = await loadBackdropStrip({ sql: await memory(), now: NOW });
  assert.equal(blank.items.length, v.items.length);
  assert.ok(blank.items.every((b) => b.value === "–"));
});

test("asset lines by kind: stock tilt from the chart's closes, currencies, coins, oil and gold futures", async () => {
  const sql = await seeded();
  const s = sparkFor(1.2);
  const eq = await loadAssetBackdrop({ kind: "equity", symbol: "AAPL", id: "AAPL", closes: s.days.map((d, i) => [d, s.closes[i]]) }, { sql, now: NOW });
  assert.equal(eq[0].label, "Factor tilt, in plain words");
  assert.match(eq[0].detail, /^Moves 1\.2x the market; leans small-company\./);
  assert.equal(eq.find((b) => b.label === "Market beta")!.value, "1.20");
  assert.equal(eq.find((b) => b.label === "Regression window")!.value, "252 days");
  assert.equal(eq[0].asOf, LAST_FACTOR_DAY);
  assert.ok(eq.some((b) => b.label === "Momentum factor (winners less losers (momentum))" && /Last 12 months/.test(b.detail)));
  // Too few closes: "–" with the reason; no closes at all and none stored: "–".
  const short = await loadAssetBackdrop({ kind: "equity", symbol: "NEW", id: "NEW", closes: s.days.slice(-30).map((d, i) => [d, s.closes[s.closes.length - 30 + i]]) }, { sql, now: NOW });
  assert.equal(short[0].value, "–");
  assert.match(short[0].detail, /Fewer than 120/);
  const none = await loadAssetBackdrop({ kind: "equity", symbol: "NEW", id: "NEW", closes: null }, { sql, now: NOW });
  assert.equal(none[0].value, "–");

  const fx = await loadAssetBackdrop({ kind: "fx", symbol: "EUR", id: "EURUSD" }, { sql, now: NOW });
  const fxBy = new Map(fx.map((b) => [b.label, b]));
  assert.match(fxBy.get("Germany leading indicator (OECD)")!.detail, /Germany stands in for the euro area/);
  assert.equal(fxBy.get("Germany consumer prices on the year (OECD)")!.value, "2.1%");
  assert.equal(fxBy.get("US policy rate (fed funds, EFFR)")!.value, "3.64%");
  assert.equal(fxBy.get("EUR policy rate")!.value, "–");
  assert.equal(fxBy.get("Growth and inflation forecasts (IMF WEO)")!.value, "–");
  const chf = await loadAssetBackdrop({ kind: "fx", symbol: "CHF", id: "USDCHF" }, { sql, now: NOW });
  assert.equal(chf.find((b) => b.label === "CHF policy rate (Swiss National Bank)")!.value, "0.00%");

  const coin = await loadAssetBackdrop({ kind: "crypto", symbol: "BTC", id: "BTC-USD" }, { sql, now: NOW });
  assert.deepEqual(coin.map((b) => b.label), ["Overnight reverse repo (RRP)", "Fed's securities holdings (SOMA)", "Bank reserves at the Fed (H.4.1)"]);
  assert.equal(coin[1].value, "$6.19 trillion");
  assert.equal(coin[2].value, "–", "no H.4.1 copy kept: '–'");

  const oil = await loadAssetBackdrop({ kind: "futures", symbol: "CL=F", id: "CL=F" }, { sql, now: NOW });
  assert.equal(oil[0].value, "4123 million barrels");
  assert.match(oil[0].detail, /^Down 12 million barrels on Aug 2026/);
  assert.equal(oil[1].value, "61.5 million barrels a day");
  assert.equal(oil[2].label, "Strait of Hormuz transits");
  assert.match(oil[2].detail, /−4% on a year earlier/);

  const gold = await loadAssetBackdrop({ kind: "futures", symbol: "GC=F", id: "GC=F" }, { sql, now: NOW });
  assert.equal(gold[0].value, "1.85%");
  const rates = await loadAssetBackdrop({ kind: "futures", symbol: "ZN=F", id: "ZN=F" }, { sql, now: NOW });
  assert.deepEqual(rates.map((b) => b.label), ["SOFR", "Fed funds rate (EFFR)", "Overnight reverse repo (RRP)"]);
});

test("asset context carries the backdrop, and a failing backdrop is simply empty", async () => {
  const item = { label: "L", value: "v", detail: "d", source: "S", url: "https://example.com", asOf: "2026-12-04" };
  let got: unknown = null;
  const v = await loadAssetContext({ symbol: "aapl", kind: "equity", name: "Apple", price: 200, closes: [["2026-12-04", 200], ["bad", 1], ["2026-12-05", -1]] }, NOW, { readers: [], stats: async () => null, lines: async () => [], backdrop: async (b) => ((got = b), [item]) });
  assert.deepEqual(v.backdrop, [item]);
  assert.deepEqual(got, { kind: "equity", symbol: "AAPL", id: "AAPL", closes: [["2026-12-04", 200]] });
  const w = await loadAssetContext({ symbol: "GC=F", kind: "futures", name: "Gold", price: 4000, closes: [["2026-12-04", 1]] }, NOW, { readers: [], stats: async () => null, lines: async () => [], backdrop: async (b) => { assert.equal(b.closes, null, "closes are for stocks and funds only"); throw new Error("down"); } });
  assert.deepEqual(w.backdrop, []);
});

test("factor tilts: a cycle staged over runs, a failed read keeps the last tilt, no figure means no row, then up to date", async () => {
  const sql = await seeded();
  const asked: string[][] = [];
  let failNext = false;
  const spark = async (symbols: string[]) => {
    asked.push(symbols);
    if (failNext) throw new Error("network");
    const m = new Map<string, SparkSeries>();
    for (const s of symbols) {
      if (s === "THIN") m.set(s, { days: sparkFor().days.slice(-40), closes: sparkFor().closes.slice(-40) });
      else if (s !== "GONE") m.set(s, sparkFor(s === "HIGH" ? 2 : 1.2));
    }
    return m;
  };
  const symbols = ["HIGH", "THIN", "GONE", ...Array.from({ length: 37 }, (_, i) => `S${i}`)];
  let t = NOW;
  const clock = () => t;
  // Each request "takes" 6 seconds of a 20-second budget: two requests a run (the third would start with < 5 s left).
  const timed = async (s: string[]) => {
    t += 6_000;
    return spark(s);
  };
  const n1 = await collectFactorTilts({ sql, now: NOW, budgetMs: 20_000, spark: timed, symbols: async () => symbols, pauseMs: 0, clock });
  assert.match(n1, /^factor tilts: 40 read this run \(38 with a tilt\), 40 of 40 this cycle, 38 stocks with a tilt, factors to \d{4}-\d\d-\d\d$/);
  const store = (await get(sql, TILT_KEY))!.data as TiltStore;
  assert.equal(store.rows.HIGH.b[0], 2);
  assert.equal(store.rows.S0.b[0], 1.2);
  assert.equal(store.rows.S0.b[1], 0.5);
  assert.equal(store.rows.THIN, undefined, "40 closes: no tilt, no row");
  assert.equal(store.rows.GONE, undefined);
  assert.equal(store.queue.length, 0);
  assert.equal(asked.length, 2);
  // Same day again: nothing to read.
  assert.match(await collectFactorTilts({ sql, now: NOW + HOUR, spark: timed, symbols: async () => symbols, pauseMs: 0, clock }), /^factor tilts up to date \(38 stocks/);
  assert.equal(asked.length, 2);

  // The next day: a small budget reads one chunk; a failed chunk keeps the last tilts.
  const next = NOW + 24 * HOUR;
  t = next;
  failNext = true;
  const n2 = await collectFactorTilts({ sql, now: next, budgetMs: 10_000, spark: timed, symbols: async () => symbols, pauseMs: 0, clock });
  assert.match(n2, /20 read this run \(0 with a tilt\), 20 of 40 this cycle, 38 stocks with a tilt.*the rest waits for the next run/);
  assert.equal(((await get(sql, TILT_KEY))!.data as TiltStore).rows.HIGH.b[0], 2, "kept after a failed read");
  failNext = false;
  t = next + HOUR;
  assert.match(await collectFactorTilts({ sql, now: next + HOUR, budgetMs: 10_000, spark: timed, symbols: async () => symbols, pauseMs: 0, clock }), /40 of 40 this cycle/);
  assert.match(await collectFactorTilts({ sql, now: next, budgetMs: 3_000, spark: timed, symbols: async () => symbols, clock }), /skipped: out of time/);
});

test("factor tilts: a refusal pauses the step for a day and writes its record; another Yahoo reader's refusal pauses it too", async () => {
  const sql = await seeded();
  let calls = 0;
  const refusing = async () => {
    calls++;
    throw Object.assign(new Error("query1.finance.yahoo.com refused (429)"), { status: 429 });
  };
  const n = await collectFactorTilts({ sql, now: NOW, spark: refusing, symbols: async () => ["AAA", "BBB"], pauseMs: 0 });
  assert.match(n, /factor tilts paused: query1\.finance\.yahoo\.com turned a request down \(429\)/);
  assert.equal(calls, 1);
  assert.equal((await get(sql, TILT_REFUSAL_KEY))!.status, 429);
  assert.match(await collectFactorTilts({ sql, now: NOW + HOUR, spark: refusing, symbols: async () => ["AAA"], pauseMs: 0 }), /paused: a Yahoo refusal is on record within the day \(factor-tilt-refusal\); 2 stocks wait/);
  assert.equal(calls, 1, "not asked again within the day");

  const other = await seeded();
  await put(other, "cheap-refusal", { host: "query1.finance.yahoo.com", status: 403, at: new Date(NOW - 2 * HOUR).toISOString() });
  assert.match(await collectFactorTilts({ sql: other, now: NOW, spark: refusing, symbols: async () => ["AAA"], pauseMs: 0 }), /cheap-refusal/);
  assert.equal(calls, 1);
  // No factor files yet: the step waits and asks nothing.
  assert.match(await collectFactorTilts({ sql: await memory(), now: NOW, spark: refusing, symbols: async () => ["AAA"] }), /wait for the factor files/);
});

test("tilt read for the rows: kept rows only, a stock never covered is noted for the next cycle, a chip with no data gets nothing", async () => {
  const sql = await seeded();
  await put(sql, TILT_KEY, { at: NOW, data: { cycle: "2026-12-07", factorsTo: LAST_FACTOR_DAY, queue: ["QUEUED"], total: 3, rows: { AAA: { b: [1.1, 0.3, 0, 0.1, 0, 0.2], r2: 0.4, n: 252, from: "2025-10-01", to: LAST_FACTOR_DAY } } } });
  const v = await readTilts(["aaa", "zzz", "QUEUED", "bad symbol!"], { sql });
  assert.deepEqual(Object.keys(v.rows), ["AAA"]);
  assert.equal(v.at, new Date(NOW).toISOString());
  assert.equal(v.rows.ZZZ, undefined, "no tilt: the chip renders nothing");
  assert.deepEqual((await get(sql, TILT_WANTED_KEY))!.symbols, ["ZZZ"]);
  await readTilts(["ZZZ", "YYY"], { sql });
  assert.deepEqual((await get(sql, TILT_WANTED_KEY))!.symbols, ["YYY", "ZZZ"]);
  const empty = await readTilts(["AAA"], { sql: await memory() });
  assert.deepEqual([empty.rows, empty.at, empty.factorsTo], [{}, null, null]);
});
