// e2e1 (data and formulas end to end, round 1 of 20, 2026-12-24): each test pins one value that changed between two
// hops of a pipeline (source, parse, store, formula, route, page) and now survives. No outside request; no results file
// or merged state is read, so each passes before and after any deploy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const read = (p: string) => readFileSync(p, "utf8");

test("bets: a Polymarket market with fees on and no readable rate is an unknown fee (null), charged at the ceiling, not a free market", async () => {
  const { polymarketFeeRate } = await import("../bets.ts");
  const { takerFeeOne, legFee, POLY_RATE_CEILING } = await import("../bets-strategy.ts");
  for (const sched of [null, undefined, {}, { rate: null }, { rate: "" }, { rate: "abc" }, { rate: 1.2 }, { rate: -0.01 }]) {
    assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: sched }), null, JSON.stringify(sched));
  }
  // Unchanged: a listed rate, a zero rate, fees off, a non-standard exponent.
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: 0.02, exponent: 1 } }), 0.02);
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: "0.02" } }), 0.02);
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: 0 } }), 0);
  assert.equal(polymarketFeeRate({ feesEnabled: false, feeSchedule: null }), 0);
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: 0.02, exponent: 2 } }), null);
  // What the stored null costs downstream: the ceiling, so an after-fees figure is never overstated.
  assert.ok(Math.abs(takerFeeOne("polymarket", 0.5, null) - POLY_RATE_CEILING * 0.25) < 1e-12);
  assert.ok(legFee("polymarket", 0.5, null) > 0);
});

test("bets: Kalshi's day move is mid against mid on the list and on the opened question (one function)", async () => {
  const { kalshiDayMove, fromKalshi } = await import("../bets.ts");
  // The brief's case: a wide quote (30c-60c, wider than 20c) and a last trade at 45c, against yesterday's 40c/42c.
  assert.equal(kalshiDayMove(0.3, 0.6, 0.4, 0.42), null, "no two-sided mid today: no move");
  assert.ok(Math.abs(kalshiDayMove(0.44, 0.46, 0.4, 0.42)! - 0.04) < 1e-12);
  assert.equal(kalshiDayMove(0.44, 0.46, null, 0.42), null);
  const [b] = fromKalshi({ event_ticker: "E-1", series_ticker: "E", title: "Q", markets: [{ ticker: "E-1-A", yes_sub_title: "A", yes_bid_dollars: "0.30", yes_ask_dollars: "0.60", last_price_dollars: "0.45", previous_yes_bid_dollars: "0.40", previous_yes_ask_dollars: "0.42", volume_24h_fp: "10", volume_fp: "100", close_time: "2099-01-01T00:00:00Z", status: "active" }] } as never);
  assert.equal(b?.changeDay ?? null, null, "the list shows no move");
  const detail = read("src/lib/bet-detail.server.ts");
  assert.match(detail, /o\.change = kalshiDayMove\(o\.bid, o\.ask, unit\(m\.previous_yes_bid_dollars\), unit\(m\.previous_yes_ask_dollars\)\)/);
  assert.doesNotMatch(detail, /o\.change = o\.price != null && before != null \? o\.price - before/, "the opened question measured from a last trade");
});

test("bets: the stake calculator charges the rate the board charges (Kalshi series rate; Polymarket unknown at the ceiling)", async () => {
  const { stakeFeeRate, orderFee, breakEven } = await import("../../components/ui/bet-format.ts");
  assert.equal(stakeFeeRate("kalshi", 0), 0, "a fee-free series");
  assert.equal(stakeFeeRate("kalshi", 0.035), 0.035, "S&P and Nasdaq series");
  assert.equal(stakeFeeRate("kalshi", null), 0.07);
  assert.equal(stakeFeeRate("polymarket", null), 0.05);
  assert.equal(stakeFeeRate("polymarket", 0), 0);
  assert.equal(stakeFeeRate("polymarket", 0.02), 0.02);
  // The brief's case: a fee-free Kalshi series at 50c with $100 (200 shares). Before: about $3.50 in fees, break-even 54.
  const rate = stakeFeeRate("kalshi", 0);
  assert.equal(orderFee("kalshi", rate, 0.5, 200), 0);
  assert.equal(breakEven(0.5, 0), 50);
  assert.equal(orderFee("kalshi", 0.07, 0.5, 200), 3.5, "what the old fixed 0.07 charged");
  assert.equal(breakEven(0.5, 3.5 / 200), 52, "and its break-even with the order's own fee a share");
  const tsx = read("src/components/bet-detail.tsx");
  assert.match(tsx, /const rate = stakeFeeRate\(detail\.venue, detail\.feeRate\)/);
  assert.doesNotMatch(tsx, /detail\.venue === "kalshi" \? 0\.07 : detail\.feeRate \?\? 0/);
  assert.match(read("src/lib/bet-detail.server.ts"), /feeRate: venue === "kalshi" \? kalshiRateOf\(num\(first\.fee_rate\)\) : null/);
});

test("bets: one count wording, chosen after rounding (no 1000K, no 1K beside 1.4K)", async () => {
  const { short, volumeWords } = await import("../bet-card.ts");
  assert.equal(short(999_600), "1.0M");
  assert.equal(short(999_400), "999K");
  assert.equal(short(1_450), "1.5K");
  assert.equal(short(1_449), "1.4K");
  assert.equal(short(9_960), "10K");
  assert.equal(short(999.6), "1.0K");
  assert.equal(short(950), "950");
  assert.equal(short(12_345), "12K");
  assert.equal(short(2_050), "2.1K");
  assert.equal(volumeWords("kalshi", 4100, 0.5), "4.1K contracts (about $2.1K) in 24h");
  const bets = read("src/components/bets.tsx");
  assert.match(bets, /shortCount\(x\)/);
  assert.doesNotMatch(bets, /\(x \/ 1e3\)\.toFixed\(0\)\}K/);
  const { chancePct } = await import("../../components/ui/bet-format.ts");
  assert.equal(chancePct(0.9996, true), "over 99.9%");
  assert.equal(chancePct(0.0004, true), "under 0.1%");
  assert.match(read("src/components/bet-mismatch.tsx"), /chancePct\(x, true\)/);
});

test("prices: the Fed H.10 noon check finds the pair under the symbol the collector stores (EURUSD=X)", async () => {
  const { FIGURE_CHECKS } = await import("../pipeline8/figures.server.ts");
  const { pairOfStored, STORED_FX, noonNewYork } = await import("../pipeline8/figures.ts");
  assert.equal(pairOfStored("JPY=X"), "USDJPY");
  assert.equal(pairOfStored("EURUSD"), "EURUSD");
  assert.equal(Object.keys(STORED_FX).length, 7);
  // The collector's own symbols for the board's pairs (market.functions.ts FX).
  const board = read("src/lib/market.functions.ts");
  for (const [pair, stored] of Object.entries(STORED_FX)) assert.match(board, new RegExp(`id: "${pair}"[^}]*yahoo: "${stored.replace(/[=]/g, "\\$&")}"`), pair);
  const sql = await migratedDb();
  const day = "2026-12-11";
  const noon = noonNewYork(day);
  await sql.query("insert into kv (key, value, at) values ('feed:sweep-h10', $1::jsonb, now())", [JSON.stringify({ at: Date.now(), data: { dates: ["2026-12-07", day], rates: [{ name: "EMU MEMBERS", values: [1.075, 1.079], latest: 1.079, change: 0.37 }, { name: "JAPAN", values: [150.1, 151.2], latest: 151.2, change: 0.7 }], indexes: [] } })]);
  await sql.query("insert into price_points (symbol, kind, at, price) values ('EURUSD=X', 'fx', $1::timestamptz, 1.0785), ('JPY=X', 'fx', $2::timestamptz, 151.0)", [new Date(noon + 5 * 60_000).toISOString(), new Date(noon - 10 * 60_000).toISOString()]);
  const run = FIGURE_CHECKS.find((c) => c.tab === "Currencies")!;
  const out = await run.run(sql, { seed: "x", n: 1, day });
  const text = JSON.stringify(out["tab-fx"]);
  assert.match(text, /EURUSD \(Fed H\.10 noon rate\)/);
  assert.match(text, /1\.0785/, "the stored EURUSD=X price is the site's value");
  assert.match(text, /151(?![.0-9]*2)/, "the stored JPY=X price is the site's value for USDJPY");
});

test("prices: the BTC agreement check reads the BTC row the collector stores (BTC-USD) and names its source", async () => {
  const { collectFeedMonitors } = await import("../feed-monitors.server.ts");
  const sql = await migratedDb();
  await sql.query("insert into price_points (symbol, kind, at, price) values ('BTC-USD', 'crypto', now() - interval '5 minutes', 90000)");
  await sql.query("insert into kv (key, value, at) values ('feed:kraken-futures', $1::jsonb, now())", [JSON.stringify({ at: Date.now(), data: { perps: [{ coin: "BTC", mark: 95000 }] } })]);
  const report = await collectFeedMonitors(sql);
  const f = report.findings.find((x) => x.id === "agree:btc");
  assert.ok(f, "the check ran");
  assert.equal(f!.level, "amber");
  assert.match(f!.text, /the site's stored price \(Yahoo\) \$90000 vs Kraken/);
});

test("prices: a streamed Yahoo tick after the close, overnight or on a future keeps the poll's previous close", async () => {
  const { stateOfQuote } = await import("../live-bridge.ts");
  const { mergePrice, changeOf } = await import("../live-hub.ts");
  const poll = { price: 101, asOf: 1000, base: 100, session: 1, source: "poll" } as never;
  // AAPL after the close: Yahoo's change is from the 16:00 close (+0.1%), the day is +1.1%.
  const after = mergePrice(poll, stateOfQuote({ id: "AAPL", source: "yahoo", price: 101.1, asOf: 2000, receivedAt: 2000, session: 2, change: 0.001 }));
  assert.ok(Math.abs(changeOf(after)! - 0.011) < 1e-9, String(changeOf(after)));
  const night = mergePrice(poll, stateOfQuote({ id: "AAPL", source: "yahoo", price: 101.1, asOf: 2000, receivedAt: 2000, session: 3, change: 0.001 }));
  assert.ok(Math.abs(changeOf(night)! - 0.011) < 1e-9);
  // ES=F after its settle: Yahoo's change is from the same session's last trade, about 0.
  const fut = mergePrice({ price: 6000, asOf: 1000, base: 5940, session: 1, source: "poll" } as never, stateOfQuote({ id: "ES=F", source: "yahoo", price: 6000, asOf: 2000, receivedAt: 2000, session: 1, change: 0 }));
  assert.ok(Math.abs(changeOf(fut)! - (6000 / 5940 - 1)) < 1e-9);
  // Unchanged: regular hours and coins take the tick's own base.
  const reg = stateOfQuote({ id: "AAPL", source: "yahoo", price: 110, asOf: 1, receivedAt: 1, session: 1, change: 0.1 });
  assert.ok(Math.abs(reg.base! - 100) < 1e-9);
  const coin = stateOfQuote({ id: "BTC-USD", source: "coinbase", price: 110, asOf: 1, receivedAt: 1, session: null, change: 0.1 });
  assert.ok(Math.abs(coin.base! - 100) < 1e-9);
});

test("scan: the Screener's RSI is Wilder's, the figure the Signal card shows and the preset's test scored", async () => {
  const { wilderRsiOf, RSI_TAIL } = await import("../screen-all.ts");
  const { rsi } = await import("../indicators.ts");
  // A long run of gains, then 14 small losses. Simple averages over the last 14 changes read 0; Wilder's stays above 30.
  const closes = [...Array.from({ length: 60 }, (_, i) => 50 + i), ...Array.from({ length: 14 }, (_, i) => 109 - 0.2 * (i + 1))];
  const w = wilderRsiOf(closes)!;
  assert.ok(w > 30, `Wilder ${w}`);
  assert.ok(Math.abs(w - rsi(closes, 14).at(-1)!) < 1e-12);
  // Exactly 15 closes: Wilder's seed is the simple average, so the two agree (formulas2's SITM case, 57.61).
  const sitm = [154.5, 150.933, 157.5, 141.437, 130.09, 133.64, 141.69, 135.91, 147.71, 141.07, 139.23, 155.24, 176.8, 175.14, 172.34];
  assert.ok(Math.abs(wilderRsiOf(sitm)! - 57.6087) < 0.01);
  assert.equal(wilderRsiOf(sitm.slice(1)), null, "14 closes: too few");
  assert.equal(wilderRsiOf(Array(20).fill(10)), 50, "flat: RSI_FLAT");
  assert.equal(RSI_TAIL, 100);
  // On the store: computeHistory gives the Wilder figure for a stock whose last 14 changes are all losses.
  const { computeHistory } = await import("../screen-all.server.ts");
  const sql = await migratedDb();
  const start = Date.parse("2026-08-03T00:00:00Z");
  const days: string[] = [];
  for (let t = start; days.length < closes.length; t += 86_400_000) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) days.push(new Date(t).toISOString().slice(0, 10));
  }
  for (let i = 0; i < days.length; i++) await sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('RUN', $1::date, $2, 0, 0, 0, null, false, false, false, false)", [days[i], closes[i]]);
  await sql.query("insert into closes_daily (symbol, day, close, adj_factor) select 'RUN', t.d::date, t.c, 1 from unnest($1::text[], $2::float8[]) as t(d, c)", [days, closes]);
  const f = (await computeHistory(sql, Date.parse(`${days.at(-1)}T23:00:00Z`))).rows.RUN;
  assert.ok(f && Math.abs(f.rsi14! - w) < 1e-6, `stored RSI ${f?.rsi14} against Wilder ${w}`);
});

test("scan: a company with no size sorts last on the Screener, not as the smallest", async () => {
  const { sortScreen } = await import("../daily-tabs.ts");
  const line = (symbol: string, cap: number) => ({ symbol, cap }) as never;
  const rows = [line("NOCAP", 0), line("BIG", 5000), line("SMALL", 50)];
  assert.deepEqual(sortScreen(rows, "cap", 1).map((r: { symbol: string }) => r.symbol), ["SMALL", "BIG", "NOCAP"]);
  assert.deepEqual(sortScreen(rows, "cap", -1).map((r: { symbol: string }) => r.symbol), ["BIG", "SMALL", "NOCAP"]);
});

test("scan: a wide-scan refusal pauses New York's day, not the UTC day", async () => {
  const { wideScanPauseDay } = await import("../symbol-master.ts");
  // 20:30 New York (EST) on 12-22 is 01:30Z on 12-23: the pause is for 12-22, so 12-23's after-close pass runs.
  assert.equal(wideScanPauseDay(Date.parse("2026-12-23T01:30:00Z")), "2026-12-22");
  // 17:00 New York on 12-22 is 22:00Z the same day: the pause lasts to New York's midnight, not 19:00.
  assert.equal(wideScanPauseDay(Date.parse("2026-12-22T22:00:00Z")), "2026-12-22");
  assert.equal(wideScanPauseDay(Date.parse("2026-12-23T04:59:00Z")), "2026-12-22");
  assert.equal(wideScanPauseDay(Date.parse("2026-12-23T05:00:00Z")), "2026-12-23");
  const server = read("src/lib/symbol-master.server.ts");
  assert.match(server, /const nyDay = wideScanPauseDay\(Date\.parse\(at\)\)/);
  assert.doesNotMatch(server, /const nyDay = at\.slice\(0, 10\)/);
});
