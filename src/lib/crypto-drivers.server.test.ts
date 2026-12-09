// The crypto drivers panel, the daily forward snapshot and its grader (register 2026-12-07-crypto-drivers-forward)
// against an in-memory Postgres (PGLite, every migration applied) and a fake fetch. No network.
//
//   node --experimental-strip-types --test src/lib/crypto-drivers.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { comboParts, corrReturns, divergence, driverCards, driverStrip, outlook, valueCaptureOf, COIN_REPOS, type DriverInputs } from "./coin-drivers.ts";
import { BOARD_COIN_IDS } from "./market-lists.ts";
import { FEATURES, HORIZONS, dayFromIso, type CryptoDriversResults } from "./crypto-drivers.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./crypto-drivers.server.ts");

const DAY = 86400_000;
const NOW = Date.parse("2026-12-07T01:00:00Z");
const D0 = dayFromIso("2026-12-06");

function daily(seed = 1): string {
  // newest first, 300 days ending 2026-12-06 (and today's unfinished candle, which must be dropped)
  const rows: number[][] = [];
  let p = 100;
  for (let k = -1; k < 300; k++) {
    const t = (D0 - k) * DAY;
    p *= 1 + 0.01 * Math.sin((k + seed) / 5);
    rows.push([t / 1000, p, p, p, p, 1000 + (k % 7) * 50]);
  }
  return JSON.stringify(rows);
}
const fng = () => JSON.stringify({ data: Array.from({ length: 400 }, (_, k) => ({ value: String(20 + (k % 60)), timestamp: String((D0 - k) * 86400) })) });
const stables = () => JSON.stringify(Array.from({ length: 400 }, (_, k) => ({ date: String((D0 - 400 + k) * 86400), totalCirculatingUSD: { peggedUSD: 1e11 + k * 1e8 } })));
const yahoo = (base: number) => JSON.stringify({ chart: { result: [{ timestamp: Array.from({ length: 300 }, (_, k) => (D0 - 300 + k) * 86400 + 75600), indicators: { quote: [{ close: Array.from({ length: 300 }, (_, k) => base + Math.sin(k / 9)) }] } }] } });
const tvl = () => JSON.stringify(Array.from({ length: 400 }, (_, k) => ({ date: (D0 - 400 + k) * 86400, tvl: 1e9 + k * 1e6 })));
const fees = () => JSON.stringify({ totalDataChart: Array.from({ length: 400 }, (_, k) => [(D0 - 400 + k) * 86400, 1000 + k]) });
const hourly = (url: string) => {
  const u = new URL(url);
  const s = Date.parse(u.searchParams.get("start")!), e = Date.parse(u.searchParams.get("end")!);
  const rows: number[][] = [];
  for (let t = Math.ceil(s / 3600_000) * 3600_000; t <= e; t += 3600_000) rows.push([t / 1000, 1, 1, t > NOW + 3 * DAY ? 110 : 100, 100, 1]);
  return JSON.stringify(rows.reverse());
};

function fakeFetch(calls: string[], refuse?: RegExp): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const ok = (body: string) => new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    if (refuse?.test(url)) return new Response("no", { status: 429 });
    if (/granularity=86400/.test(url)) return ok(daily());
    if (/granularity=3600/.test(url)) return ok(hourly(url));
    if (/alternative\.me\/fng/.test(url)) return ok(fng());
    if (/stablecoincharts\/all/.test(url)) return ok(stables());
    if (/DX-Y/.test(url)) return ok(yahoo(100));
    if (/%5ETNX|\^TNX/.test(url)) return ok(yahoo(4));
    if (/%5EIXIC|\^IXIC/.test(url)) return ok(yahoo(20000));
    if (/historicalChainTvl/.test(url)) return ok(tvl());
    if (/overview\/fees|summary\/fees/.test(url)) return ok(fees());
    if (/get_funding_rate_history/.test(url)) return ok(JSON.stringify({ result: Array.from({ length: 168 }, (_, k) => ({ timestamp: (D0 + 1) * DAY - k * 3600_000, interest_8h: 0.00005 })) }));
    if (/commit_activity/.test(url)) return ok(JSON.stringify(Array.from({ length: 52 }, (_, k) => ({ total: k < 39 ? 10 : 20, week: 1765670400 + k * 604800, days: [] }))));
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

const base = (o: Partial<DriverInputs> = {}): DriverInputs => ({ coin: "ETH", today: "2026-12-07", ...o });

test("ten cards, each with a source on every reading and a tag; missing readings say why", () => {
  const cards = driverCards(base(), null);
  assert.equal(cards.length, 10);
  assert.deepEqual(cards.map((c) => c.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const c of cards) {
    assert.ok(c.tags.length >= 1, c.id);
    for (const r of c.readings) {
      assert.ok(r.source.length > 0, `${c.id} ${r.label}`);
      if (r.value.startsWith("–")) assert.ok(r.value.length > 2 || r.missing, `${c.id} ${r.label} says why it is missing`);
    }
  }
  const paid = cards.flatMap((c) => c.readings).filter((r) => r.missing === "paid data only").map((r) => r.label);
  assert.ok(paid.some((l) => /netflow/.test(l)) && paid.some((l) => /Whale/.test(l)) && paid.some((l) => /Active addresses/.test(l)));
});

test("readings turn into forces each way; the history tag follows the results file", () => {
  const cards = driverCards(base({ takerImbalance24h: 0.2, fng: 85, dxy30: -0.02, stables: { total: 3e11, change7d: -0.7, change30d: 3 }, fundingDeribit7d: 0.0002, tapeImbalance: -0.444, tapeSeconds: 20 }), null);
  const by = Object.fromEntries(cards.map((c) => [c.id, c]));
  // DefiLlama stores stablecoin changes in percent points; net figures are labelled as net, never as a share.
  const all = cards.flatMap((c) => c.readings);
  assert.match(all.find((x) => /stablecoin supply/.test(x.label))!.value, /7 days −0\.7% · 30 days \+3\.0%/);
  assert.ok(cards.some((c) => c.bullish.some((x) => /grew 3\.0% in 30 days/.test(x))));
  assert.match(all.find((x) => /Tape sample/.test(x.label))!.value, /^net selling 44\.4% of volume over 20s$/);
  assert.ok(!all.some((x) => /volume share/.test(x.label)));
  assert.ok(by["supply-demand"].bullish.some((x) => /bought more/.test(x)));
  assert.ok(by.sentiment.bearish.some((x) => /Extreme greed/.test(x)));
  assert.ok(by.macro.bullish.some((x) => /Dollar down/.test(x)));
  assert.ok(by.squeezes.bearish.some((x) => /crowded/.test(x)));
  assert.equal(by.network.tags[0].word, "untested");
  const res = { status: "scored", registerId: "x", arms: [{ arm: "A", h: 7, verdict: "NO EDGE" }] } as unknown as CryptoDriversResults;
  assert.equal(driverCards(base(), res).find((c) => c.id === "network")!.tags[0].word, "no edge");
});

test("outlook: 'No tested edge' unless an arm passed; a pass shows the chance, a quantile pass the range", () => {
  const fc = HORIZONS.map((h) => ({ h, base: 0.52, momentum: 0.5, pA: 0.55, pB: 0.6, q10: -0.1, q50: 0.01, q90: 0.1 }));
  const none = outlook(null, fc, 0.5);
  assert.ok(none.rows.every((r) => r.text === "No tested edge" && r.chance == null));
  const res = {
    status: "scored", span: { scoredFrom: "2021-01-01", scoredTo: "2026-11-05" }, baseRates: { h7: 0.51 },
    arms: [{ arm: "B", h: 7, verdict: "PASS" }, { arm: "A", h: 1, verdict: "NO EDGE" }], quantiles: [{ h: 30, verdict: "PASS" }],
    quintiles: [{ quintile: 1, from: null, to: 0.45, up7: 0.48 }, { quintile: 2, from: 0.45, to: null, up7: 0.53 }],
  } as unknown as CryptoDriversResults;
  const o = outlook(res, fc, 0.5);
  assert.equal(o.rows.find((r) => r.h === 7)!.chance, 0.6);
  assert.equal(o.rows.find((r) => r.h === 1)!.text, "No tested edge");
  assert.ok(o.rows.find((r) => r.h === 30)!.text.includes("typical move"));
  assert.match(o.context!, /went up 53 in 100/);
});

test("combo parts, divergence with the value-capture caveat, strip, correlation", () => {
  const c = comboParts(base({ features: { NET30: 0.1, VOLTREND: 0.2, DXY30: -0.01, FUND7: null }, fundingOkx7d: 0.0002 }));
  assert.equal(c.parts.length, 6);
  assert.equal(c.parts.find((p) => p.id === "reserves")!.present, null);
  assert.equal(c.parts.find((p) => p.id === "funding")!.present, false);
  assert.equal(c.present, 3);
  assert.equal(c.known, 4);
  const dv = divergence(base({ coin: "DOGE", fees: { last30: 1, change30d: 0.5, change90d: 0.2 }, mom30: Math.log(0.9) }));
  assert.match(dv.reading, /Usage ran ahead/);
  assert.match(dv.reading, /does not capture/);
  assert.equal(valueCaptureOf("NOPE").kind, "unclear");
  assert.equal(driverStrip({ drivers: null, fng: null, net30: null, voltrend: null, dxy30: null, fund7: null, combo: null, comboKnown: null }).every((x) => x.tone === "missing"), true);
  const a: Array<[number, number]> = Array.from({ length: 100 }, (_, k) => [k, 100 * Math.exp(Math.sin(k))]);
  assert.ok(Math.abs(corrReturns(a, a)! - 1) < 1e-9);
  assert.equal(corrReturns(a.slice(0, 30), a), null);
  for (const c of Object.keys(COIN_REPOS)) assert.ok(BOARD_COIN_IDS.includes(`${c}-USD`), c);
});

test("pure helpers: day candles drop today, commit sums, fee changes, write window", () => {
  const rows = S.dayCandles([{ t: (D0 + 1) * DAY, low: 1, high: 1, open: 1, close: 1, volume: 1 }, { t: D0 * DAY, low: 1, high: 1, open: 1, close: 2, volume: 1 }], NOW);
  assert.deepEqual(rows, [{ day: D0, close: 2, volume: 1 }]);
  const cs = S.commitSums(Array.from({ length: 52 }, (_, k) => ({ total: k, week: 0 })))!;
  assert.equal(cs.last4w, 51 + 50 + 49 + 48);
  assert.equal(S.commitSums([{ total: 1 }]), null);
  assert.ok(Math.abs(S.ethSupply30({ d30: [{ supply: 100 }, { supply: 99 }] })! + 0.01) < 1e-12);
  assert.equal(S.dayToWrite(Date.parse("2026-12-07T00:03:00Z")), null);
  assert.equal(S.dayToWrite(Date.parse("2026-12-07T06:00:00Z")), "2026-12-06");
  assert.equal(S.dayToWrite(Date.parse("2026-12-07T12:00:00Z")), null);
  const fees: Array<[number, number]> = Array.from({ length: 60 }, (_, k) => [D0 - 59 + k, k < 30 ? 1 : 2]);
  const fc = S.feeChange(fees, NOW, 30);
  assert.equal(fc.last, 60);
  assert.equal(fc.change, 1);
});

test("grading: anchor after the write, exits per horizon, given up after 3 days", () => {
  const A = "2026-12-07T01:00:00.000Z";
  const t0 = Date.parse(A);
  const candles = [{ t: t0 + 3600_000, low: 1, high: 1, open: 100, close: 1, volume: 1 }, { t: t0 + DAY, low: 1, high: 1, open: 105, close: 1, volume: 1 }];
  const g1 = S.gradeSnapshot(A, candles, t0 + DAY + 60_000, null);
  assert.equal(g1.outcome.p0, 100);
  assert.equal(g1.outcome.p["1"], 105);
  assert.equal(g1.done, false);
  const g2 = S.gradeSnapshot(A, candles, t0 + 34 * DAY, g1.outcome);
  assert.deepEqual(g2.outcome.gaveUp.sort(), [30, 7]);
  assert.equal(g2.done, true);
  const t = S.tally([{ slot: "2026-12-06", detail: { forecasts: [{ h: 1, base: 0.5, momentum: 0.5, pA: 0.6, pB: 0.4, q10: null, q50: null, q90: null }] } as never, outcome: g1.outcome }], t0 + 2 * DAY);
  assert.equal(t.graded["1"], 1);
  assert.ok(Math.abs(t.brier["1"].A! - 0.16) < 1e-12);
  assert.match(t.verdict, /filling in/);
});

test("collector: writes one snapshot per coin for the closed day, once; keeps the strip; grades later", async () => {
  const db: Sql = await migratedDb();
  const calls: string[] = [];
  const f = fakeFetch(calls);
  const msg = await S.collectCoinDriversDay(db, { now: NOW, fetch: f, budgetMs: 60_000 });
  assert.match(msg, /coin drivers day 2026-12-06: \d+ written/);
  const rows = await db<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = 'coin-drivers-day' and slot = '2026-12-06'`;
  assert.equal(rows.length, BOARD_COIN_IDS.length);
  const btc = rows.find((r) => r.subject === "BTC")!;
  const d = (typeof btc.detail === "string" ? JSON.parse(btc.detail) : btc.detail) as { f: Record<string, number | null>; scoreA: number; day: string };
  assert.equal(d.day, "2026-12-06");
  for (const k of FEATURES) assert.ok(k in d.f);
  assert.ok(d.f.FUND7 != null, "BTC reads Deribit funding");
  assert.ok(d.f.NET30 != null, "BTC is a mapped chain");
  assert.ok(d.scoreA > 0 && d.scoreA < 1);
  assert.match(await S.collectCoinDriversDay(db, { now: NOW + 3600_000, fetch: f }), /already written/);
  const strip = await S.loadDriverStrip({ sql: db });
  assert.equal(strip.day, "2026-12-06");
  assert.equal(strip.coins.BTC.length, 7);
  // grade after a day
  const g = await S.gradeCoinDrivers(db, { now: NOW + DAY + 3 * 3600_000, fetch: f, budgetMs: 60_000 });
  assert.match(g, /grade coin drivers: \d+ of \d+ due read/);
  const graded = await db<{ outcome: unknown }>`select outcome from estimates where kind = 'coin-drivers-day' and subject = 'BTC'`;
  const o = (typeof graded[0].outcome === "string" ? JSON.parse(graded[0].outcome) : graded[0].outcome) as { p0: number; p: Record<string, number> };
  assert.equal(o.p0, 100);
  assert.equal(o.p["1"], 100);
});

test("collector: outside the window, and a refusal pauses the host for a day", async () => {
  const db: Sql = await migratedDb();
  assert.match(await S.collectCoinDriversDay(db, { now: Date.parse("2026-12-07T13:00:00Z") }), /outside the write window/);
  const calls: string[] = [];
  const msg = await S.collectCoinDriversDay(db, { now: NOW, fetch: fakeFetch(calls, /api\.exchange\.coinbase\.com/), budgetMs: 60_000 });
  assert.match(msg, /paused: api\.exchange\.coinbase\.com/);
  assert.equal(calls.filter((u) => /coinbase/.test(u)).length, 1, "one refusal, then no more asks to that host");
});

test("page loader: ten cards and the outlook for a coin; no network beyond the fake", async () => {
  const db: Sql = await migratedDb();
  const calls: string[] = [];
  // Commit sums come from the crypto developer collector's store (crypto-dev.server.ts), never from a page view's own GitHub read.
  const weeks = Array.from({ length: 52 }, (_, k) => ({ week: new Date((1765670400 + k * 604800) * 1000).toISOString().slice(0, 10), total: k < 39 ? 10 : 20 }));
  await db`insert into kv (key, value, at) values ('feed:crypto-dev', ${JSON.stringify({ at: new Date(NOW).toISOString(), data: { repos: { "ethereum/go-ethereum": { weeks: { at: new Date(NOW).toISOString(), v: weeks } } }, npm: {} } })}::jsonb, now())`;
  const v = await S.loadCoinDrivers("ETH-USD", { sql: db, fetch: fakeFetch(calls), now: NOW });
  assert.ok(v);
  assert.equal(v!.cards.length, 10);
  assert.equal(v!.outlook.rows.length, 3);
  assert.ok(v!.score && v!.score.value > 0 && v!.score.value < 1);
  const net = v!.cards.find((c) => c.id === "network")!;
  assert.ok(net.readings.some((r) => /Fees paid/.test(r.label) && !r.value.startsWith("–")));
  assert.ok(net.readings.some((r) => /commits/.test(r.label) && /^\d+/.test(r.value)));
  assert.equal(calls.filter((u) => /api\.github\.com/.test(u)).length, 0, "a page view asks GitHub nothing");
  assert.equal(await S.loadCoinDrivers("not a coin!", { sql: db, fetch: fakeFetch([]), now: NOW }), null);
});

// Bug sweep 3 (2026-12-08): unanswered reads were graded as "no candles" and the row moved on to its next horizon.
test("grading: a row whose read was not answered stays due, and a row an earlier pass moved on without its price is picked up again", async () => {
  const db: Sql = await migratedDb();
  const f = fakeFetch([]);
  await S.collectCoinDriversDay(db, { now: NOW, fetch: f, budgetMs: 60_000 });
  const later = NOW + DAY + 3 * 3600_000;
  // Coinbase refuses the first read of the pass: nothing is judged, nothing is moved on.
  const before = await db<{ id: number; due_at: string }>`select id, due_at::text from estimates where kind = 'coin-drivers-day' order by id`;
  const refused = await S.gradeCoinDrivers(db, { now: later, fetch: fakeFetch([], /api\.exchange\.coinbase\.com/), budgetMs: 60_000 });
  assert.match(refused, /grade coin drivers: 0 of \d+ due read/);
  const after = await db<{ id: number; due_at: string; outcome: unknown }>`select id, due_at::text, outcome from estimates where kind = 'coin-drivers-day' order by id`;
  assert.deepEqual(after.map((r) => r.due_at), before.map((r) => r.due_at), "no row is pushed to its next horizon");
  assert.ok(after.every((r) => r.outcome == null));
  // The pause lifts (an hour for a 429): every row is read and gets its anchor and 1-day price.
  const ok = await S.gradeCoinDrivers(db, { now: later + 2 * 3600_000, fetch: f, budgetMs: 60_000 });
  assert.match(ok, new RegExp(`grade coin drivers: ${BOARD_COIN_IDS.length} of ${BOARD_COIN_IDS.length} due read`));
  // A row the old code moved on with nothing read (outcome kept empty, due at the 7-day mark) is found again.
  await db`update estimates set outcome = ${JSON.stringify({ p0: null, p: {}, gaveUp: [] })}::jsonb, due_at = ${new Date(NOW + 7 * DAY).toISOString()}::timestamptz where kind = 'coin-drivers-day' and subject = 'ETH'`;
  const again = await S.gradeCoinDrivers(db, { now: later + 3 * 3600_000, fetch: f, budgetMs: 60_000 });
  assert.match(again, /grade coin drivers: 1 of 1 due read/);
  const [eth] = await db<{ outcome: unknown }>`select outcome from estimates where kind = 'coin-drivers-day' and subject = 'ETH'`;
  const o = (typeof eth.outcome === "string" ? JSON.parse(eth.outcome) : eth.outcome) as { p0: number; p: Record<string, number> };
  assert.equal(o.p0, 100);
  assert.equal(o.p["1"], 100);
  // And nothing more is found once every row holds what it could have by now.
  assert.match(await S.gradeCoinDrivers(db, { now: later + 4 * 3600_000, fetch: f, budgetMs: 60_000 }), /grade coin drivers: 0 of 0 due read/);
});

test("missedHorizon: a past exit with no price and not given up", () => {
  const A = "2026-12-07T01:00:00.000Z";
  const t0 = Date.parse(A);
  assert.equal(S.missedHorizon(A, null, t0 + 9 * DAY), false);
  assert.equal(S.missedHorizon(A, { p0: 1, p: {}, gaveUp: [] }, t0 + DAY + 3600_000), false, "inside the two-hour reading window");
  assert.equal(S.missedHorizon(A, { p0: 1, p: {}, gaveUp: [] }, t0 + DAY + 3 * 3600_000), true);
  assert.equal(S.missedHorizon(A, { p0: 1, p: { "1": 2 }, gaveUp: [] }, t0 + 2 * DAY), false);
  assert.equal(S.missedHorizon(A, { p0: 1, p: {}, gaveUp: [1] }, t0 + 2 * DAY), false);
  assert.equal(S.missedHorizon(A, { p0: null, p: { "1": 2 }, gaveUp: [] }, t0 + 2 * DAY), true);
});

test("collector: a first pass of the day that can form no coin keeps yesterday's strip (bug sweep 3)", async () => {
  const db: Sql = await migratedDb();
  await S.collectCoinDriversDay(db, { now: NOW, fetch: fakeFetch([]), budgetMs: 60_000 });
  assert.equal((await S.loadDriverStrip({ sql: db })).day, "2026-12-06");
  // Next day, Coinbase refuses: nothing is formed, and the strip still shows the last day it had.
  await S.collectCoinDriversDay(db, { now: NOW + DAY, fetch: fakeFetch([], /api\.exchange\.coinbase\.com/), budgetMs: 60_000 });
  const strip = await S.loadDriverStrip({ sql: db });
  assert.equal(strip.day, "2026-12-06");
  assert.equal(strip.coins.BTC.length, 7);
});
