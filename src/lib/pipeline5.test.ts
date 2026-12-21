// pipeline5 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"). Every time is injected
// (relative to a fixed NOW), so the suite reads the same under scripts/clock-ahead.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIVE_SCREEN, screenRealtime } from "./ms-live-screen.ts";
import { dividendSubjects, futuresSubjects, qualitySubjects } from "./reconcile/wider.ts";
import { reconcileKind, symbolKey } from "./reconcile/reconcile.ts";

const NOW = Date.parse("2026-12-21T01:00:00Z");
const DAY = 86_400_000;

test("live screen, the real bad row: AAPL's real-time answer of $21,770.00, 226 days old, beside a $337.98 close, is left out", () => {
  const rt = { price: 21_770, at: new Date(NOW - 226 * DAY).toISOString() };
  const s = screenRealtime(rt, 337.98, NOW);
  assert.equal(s.keep, null);
  assert.equal(s.why, "stale trade");
  assert.match(s.text ?? "", /226 days old/);
  // Fresh but some sixty times the bar: left out for the price alone.
  const fresh = screenRealtime({ price: 21_770, at: new Date(NOW - 60_000).toISOString() }, 337.98, NOW);
  assert.equal(fresh.why, "far from the bar");
  // No reference at all (no bar, no page price): the age rule alone still drops it.
  assert.equal(screenRealtime(rt, null, NOW).why, "stale trade");
});

test("live screen keeps a real live price: minutes old, within the band, also across a long weekend", () => {
  const ok = { price: 338.4, at: new Date(NOW - 5 * 60_000).toISOString() };
  assert.deepEqual(screenRealtime(ok, 337.98, NOW), { keep: ok, why: null, text: null });
  const friday = { price: 338.4, at: new Date(NOW - 3.5 * DAY).toISOString() };
  assert.equal(screenRealtime(friday, 337.98, NOW).keep, friday, "a Friday trade read on a holiday Monday night");
  assert.equal(screenRealtime({ price: 338.4, at: new Date(NOW - LIVE_SCREEN.maxAgeMs - 60_000).toISOString() }, 337.98, NOW).why, "stale trade");
  assert.equal(screenRealtime({ price: 338.4 * 1.24, at: ok.at }, 338.4, NOW).why, null, "24% away: kept");
  assert.equal(screenRealtime({ price: 338.4 * 0.7, at: ok.at }, 338.4, NOW).why, "far from the bar", "30% under: left out");
  assert.equal(screenRealtime({ price: 338.4, at: null }, 337.98, NOW).why, "no trade time");
  assert.deepEqual(screenRealtime(null, 337.98, NOW), { keep: null, why: null, text: null });
});

// The daily data-quality report of 2026-12-21 00:01Z (read from /api/health with the cron secret), as stored.
const QUALITY = [
  { id: "coin-BTC", label: "BTC", kind: "coin", day: "2026-12-19", a: { source: "Coinbase", value: 47045.29 }, b: { source: "Yahoo", value: 47046.83984375 } },
  { id: "coin-SOL", label: "SOL", kind: "coin", day: "2026-12-19", a: { source: "Coinbase", value: 60.26 }, b: { source: "Yahoo", value: 60.28197479248047 } },
  { id: "fx-USD", label: "EUR/USD", kind: "fx", day: "2026-12-18", a: { source: "ECB reference rate", value: 1.0704 }, b: { source: "Yahoo", value: 1.0730650424957275, low: 1.0670422315597534, high: 1.0746910572052002 } },
  { id: "fx-JPY", label: "EUR/JPY", kind: "fx", day: "2026-12-18", a: { source: "ECB reference rate", value: 172.87 }, b: { source: "Yahoo", value: 173.28599548339844, low: 172.58399963378906, high: 173.36399841308594 } },
  { id: "stock-SPY", label: "SPY", kind: "stock", day: "2026-12-18", a: { source: "Alpaca (IEX)", value: 727.31 }, b: { source: "Yahoo", value: 727.39 } },
];

test("reconcile, coins and currencies: the stored report's rows; a rate inside Yahoo's day range agrees, one outside is apart by its distance", () => {
  const coins = reconcileKind("coin-close-second-source", qualitySubjects(QUALITY, "coin"));
  assert.deepEqual([coins.compared, coins.apart], [2, 0]);
  const fx = reconcileKind("fx-second-source", qualitySubjects(QUALITY, "fx"));
  assert.deepEqual([fx.compared, fx.apart], [2, 0], "both ECB rates sit inside Yahoo's day range");
  const bad = [{ ...QUALITY[3], a: { source: "ECB reference rate", value: 175.0 } }];
  const out = reconcileKind("fx-second-source", qualitySubjects(bad, "fx"));
  assert.equal(out.apart, 1);
  assert.ok(Math.abs(out.top[0].spread - (175 - 173.36399841308594) / 175) < 1e-9, "the distance past the range's top");
  // A coin 0.8% apart (a wrong-day candle) is apart.
  const coinBad = reconcileKind("coin-close-second-source", qualitySubjects([{ ...QUALITY[0], a: { source: "Coinbase", value: 47045.29 * 1.008 } }], "coin"));
  assert.equal(coinBad.apart, 1);
});

test("reconcile, futures: the tab's close against Marketstack's for the same New York session; another day is not compared; aluminium (another exchange) is left out", () => {
  const at = (iso: string) => Date.parse(iso);
  const rows = [
    { id: "ZC", changes: { price: 441.25, lastAt: at("2026-12-18T19:20:00Z"), d1: null, w1: null, m1: null } },
    { id: "BZ", changes: { price: 87.8, lastAt: at("2026-12-18T19:20:00Z"), d1: null, w1: null, m1: null } },
    { id: "ALI", changes: { price: 2814, lastAt: at("2026-12-18T19:20:00Z"), d1: null, w1: null, m1: null } },
    { id: "GC", changes: { price: 3677.9, lastAt: at("2026-12-19T19:20:00Z"), d1: null, w1: null, m1: null } },
  ] as never;
  const ms = [
    { id: "corn", asOf: "2026-12-18T00:00:00.000Z", value: 441.25 },
    { id: "brent", asOf: "2026-12-18T00:00:00.000Z", value: 90.02 },
    { id: "aluminum", asOf: "2026-12-18T00:00:00.000Z", value: 2744.2 },
    { id: "gold", asOf: "2026-12-18T00:00:00.000Z", value: 3600 },
  ];
  const subs = futuresSubjects(rows, ms);
  assert.deepEqual(subs.map((s) => s.subject).sort(), ["Brent crude oil", "Corn"].sort());
  const k = reconcileKind("futures-second-source", subs);
  assert.deepEqual([k.compared, k.apart], [2, 0], "Brent 2.5% apart sits inside the 3% tolerance (Marketstack does not name its month)");
  const tenX = futuresSubjects([{ id: "ZC", changes: { price: 44.125, lastAt: at("2026-12-18T19:20:00Z"), d1: null, w1: null, m1: null } }] as never, ms);
  assert.equal(reconcileKind("futures-second-source", tenX).apart, 1, "a price in the wrong unit is apart");
});

test("reconcile, dividends: the tab's last payment against Marketstack's on the same ex-day, listing forms folded", () => {
  const rows = [
    { s: "KO", lastDay: "2026-11-28", lastAmt: 0.51 },
    { s: "BRK-B", lastDay: "2026-11-01", lastAmt: 1 },
    { s: "RLI", lastDay: "2026-11-27", lastAmt: 0.16 },
    { s: "XOM", lastDay: "2026-11-14", lastAmt: 1.03 },
    { s: "T", lastDay: null, lastAmt: null },
  ];
  const ms = [
    { symbol: "KO", ex_day: "2026-11-28", amount: 0.51 },
    { symbol: "BRK.B", ex_day: "2026-11-01", amount: 1 },
    { symbol: "RLI", ex_day: "2026-11-27", amount: 1.6 },
    { symbol: "XOM", ex_day: "2026-11-13", amount: 1.03 },
  ];
  const subs = dividendSubjects(rows, ms, symbolKey);
  assert.deepEqual(subs.map((s) => s.subject), ["KO", "BRK-B", "RLI"], "XOM's Marketstack row is another ex-day: not compared");
  const k = reconcileKind("dividend-amount", subs);
  assert.deepEqual([k.compared, k.apart, k.top[0]?.subject], [3, 1, "RLI"]);
});

test("reconcile, the store: coins and currencies from the stored report, futures and dividends against Marketstack's stored rows; a stale report is not compared", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { runReconcile } = await import("./reconcile/reconcile.server.ts");
  const put = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  const run = NOW;
  await put("data-quality", { at: new Date(run - 6 * 3_600_000).toISOString(), agreement: { rows: QUALITY, notes: [] } });
  const lastAt = Date.parse("2026-12-18T19:20:00Z");
  await put("feed:commod-prices", { at: run - 3_600_000, data: [{ id: "ZC", changes: { price: 441.25, lastAt, d1: null, w1: null, m1: null } }, { id: "CT", changes: { price: 9.181, lastAt, d1: null, w1: null, m1: null } }] });
  await sql`insert into marketstack_asof (series, id, as_of, value) values ('commodity', 'corn', '2026-12-18T00:00:00Z', 441.25), ('commodity', 'cotton', '2026-12-18T00:00:00Z', 91.82)`;
  await put("dividends-view", { rows: [{ s: "KO", lastDay: "2026-11-28", lastAmt: 0.51, p: 70, pDay: "2026-12-18" }, { s: "RLI", lastDay: "2026-11-27", lastAmt: 0.16, p: 60, pDay: "2026-12-18" }] });
  await sql`insert into marketstack_dividends (symbol, ex_day, amount) values ('KO', '2026-11-28', 0.51), ('RLI', '2026-11-27', 1.6)`;
  const v = await runReconcile(sql, run);
  const k = Object.fromEntries(v.kinds.map((x) => [x.kind, x]));
  assert.deepEqual([k["coin-close-second-source"].compared, k["coin-close-second-source"].apart], [2, 0]);
  assert.deepEqual([k["fx-second-source"].compared, k["fx-second-source"].apart], [2, 0]);
  assert.deepEqual(k["futures-second-source"].top.map((a) => a.subject), ["Cotton No. 2"], "cotton stored in dollars against Marketstack's cents: apart");
  assert.equal(k["futures-second-source"].compared, 2);
  assert.deepEqual(k["dividend-amount"].top.map((a) => a.subject), ["RLI"]);
  // Four days later the report is stale: coins and currencies are not compared, and a note says so.
  const later = await runReconcile(sql, run + 4 * DAY);
  const k2 = Object.fromEntries(later.kinds.map((x) => [x.kind, x]));
  assert.equal(k2["coin-close-second-source"].compared, 0);
  assert.ok(later.notes.some((n) => /data-quality report is from/.test(n)));
});

test("live screen at ingest: the stock page's Marketstack read leaves out a 226-day-old $21,770 real-time answer, quarantines it, and keeps the bar", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const { marketstackLive, setMarketstackMode } = await import("./marketstack.server.ts");
  const sql = await migratedDb();
  const now = Date.parse("2026-12-18T20:10:00Z");
  await setMarketstackMode(sql, true, now);
  const passed = { at: "2026-12-14T00:00:00Z", window: { from: "2025-12-01", to: "2026-12-11" }, tickers: 200, fields: Object.fromEntries(["close", "split", "dividend"].map((f) => [f, { n: 30_000, tickers: 200, disagree: 0, rate: 0, pass: true, why: "ok", examples: [] }])), alpaca: { n: 0, disagree: 0, rate: null, note: "" } };
  await sql`insert into kv (key, value, at) values ('marketstack-accuracy', ${JSON.stringify(passed)}::jsonb, now())`;
  const stale = new Date(now - 226 * DAY).toISOString().replace(".000Z", "+0000");
  const fetch = async (url: string) => {
    const u = new URL(url);
    assert.equal(u.host, "api.marketstack.com");
    const body = u.pathname === "/v2/stockprice"
      ? { data: { symbol: "AAPL", price: 21_770, last: 21_770, date: stale } }
      : { data: { date: "2026-12-18T20:09:00+0000", symbol: "AAPL", exchange: "IEXG", open: 337.9, high: 338.1, low: 337.8, close: null, last: 337.98, volume: 1000 } };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const live = await marketstackLive(sql, "AAPL", { fetch: fetch as never, env: { MARKETSTACK_DATA: "madeUpKey0123456789abcdef" }, now: () => now, gapMs: 0 });
  assert.deepEqual([live.shown, live.price, live.interval], [true, 337.98, "1min"], "the bar still shows");
  assert.equal(live.realtime, null, "the real-time answer is not shown");
  assert.match(live.realtimeLeftOut ?? "", /\$21,770\.00 left out: its trade is 226 days old/);
  const [q] = await sql<{ dataset: string; reason: string; n: number }>`select dataset, reason, n from ingest_quarantine`;
  assert.deepEqual([q?.dataset, q?.reason, Number(q?.n)], ["ms-live", "guard live-price: stale trade", 1]);
  // A copy kept before the screen (ten minutes, every viewer) is screened again on read.
  await sql`update kv set value = ${JSON.stringify({ ...live, realtime: { price: 21_770, at: stale } })}::jsonb where key = 'ms-live:AAPL'`;
  const kept = await marketstackLive(sql, "AAPL", { fetch: fetch as never, env: { MARKETSTACK_DATA: "madeUpKey0123456789abcdef" }, now: () => now + 60_000, gapMs: 0 });
  assert.equal(kept.realtime, null);
  assert.equal(kept.price, 337.98);
});

test("the closes_daily fill's guard, on tabs20's real rows: AKTS's $0.0001 closes and TOVX's 85,098.81 step onto no volume are not written; a normal series passes untouched", async () => {
  const { readFileSync } = await import("node:fs");
  const { screenFill } = await import("./fill-screen.ts");
  const { cleanAdjusted } = await import("./marketstack.ts");
  type S = { d: string[]; c: number[]; v: Array<number | null>; sf: number[] };
  const fx = JSON.parse(readFileSync(new URL("./learn/price-screen-fixture.json", import.meta.url), "utf8")) as { series: Record<string, S> };
  const barsOf = (s: S) => s.d.map((day, i) => ({ day, close: s.c[i], volume: s.v[i], splitFactor: s.sf[i] }));
  for (const [sym, kind] of [["AKTS", "placeholder close"], ["TOVX", "step onto no volume"]] as const) {
    const bars = barsOf(fx.series[sym]);
    const before = cleanAdjusted(bars);
    const out = screenFill(bars, before);
    assert.ok(out.left.length > 0, `${sym}: something is left out`);
    assert.ok(out.left.every((l) => l.reason.startsWith("guard price-screen: ")), sym);
    assert.ok(out.left.some((l) => l.reason === `guard price-screen: ${kind}`), `${sym}: ${out.left.map((l) => l.reason).join(", ")}`);
    if (sym === "AKTS") assert.ok(out.closes.every((r) => r.close > 0.001), "no placeholder close is written");
    if (sym === "TOVX") assert.ok(Math.max(...out.closes.map((r) => r.close)) < 100, "the 85,098.81 print is not written");
    assert.equal(out.closes.length + out.left.length, before.length);
  }
  const calm = Array.from({ length: 30 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10), close: 100 + Math.sin(i) * 3, volume: 1e6, splitFactor: 1 }));
  const c = cleanAdjusted(calm);
  assert.deepEqual(screenFill(calm, c).closes, c);
});
