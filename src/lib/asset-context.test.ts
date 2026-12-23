import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { binancePair, makeExchangeStats, parseBinance, parseCoinbase, venueGap } from "./outside/exchange-stats.ts";
import { assetQuestion, contextSymbol, loadAssetContext } from "./asset-context.server.ts";
import { marketFor } from "./outside/cftc.ts";
import { listNotes } from "./stock-lists.server.ts";
import { parseForecasts } from "./earnings-beat.ts";
import { ruleFlags } from "./rule-flags.ts";
import type { OutsideReader } from "./outside/types.ts";

const STATS = { open: "59627.3", high: "60671.97", low: "58714.77", last: "58838.45", volume: "9679.34", volume_30day: "352794.5" };
const TICKER = { ask: "58846.11", bid: "58846.1", volume: "9679.3", price: "58846.1", time: "2026-12-02T23:36:55.409Z" };
const DAY = { symbol: "BTCUSDT", lastPrice: "58918.32", bidPrice: "58918.31", askPrice: "58918.32", openPrice: "59654.0", highPrice: "60751.05", lowPrice: "58800.0", volume: "18255.3", quoteVolume: "1090373822.0", closeTime: 1796254615011, count: 4636597 };

test("exchange parsers: Coinbase and Binance figures, the pair name and the gap", () => {
  assert.equal(binancePair("btc-usd"), "BTCUSDT");
  assert.equal(binancePair("EURUSD=X"), null);
  const c = parseCoinbase("BTC-USD", STATS, TICKER)!;
  assert.deepEqual([c.last, c.bid, c.ask, c.high, c.low, c.quote, c.volume30d], [58846.1, 58846.1, 58846.11, 60671.97, 58714.77, "USD", 352794.5]);
  assert.ok(Math.abs((c.quoteVolume as number) - 9679.34 * 58846.1) < 1);
  assert.equal(parseCoinbase("BTC-USD", { message: "NotFound" }, { message: "NotFound" }), null);
  const b = parseBinance(DAY)!;
  assert.deepEqual([b.last, b.trades, b.pair, b.quote], [58918.32, 4636597, "BTCUSDT", "USDT"]);
  assert.equal(parseBinance({ code: -1121, msg: "Invalid symbol." }), null);
  assert.ok(Math.abs((venueGap({ coinbase: c, binance: b }) as number) - (58918.32 / 58846.1 - 1)) < 1e-12);
  assert.equal(venueGap({ coinbase: c, binance: null }), null);
});

test("exchange reader: three requests, kept a minute; a refusing host is paused and the other still shown", async () => {
  const asked: string[] = [];
  const ok = (async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify(url.includes("binance") ? DAY : url.endsWith("/stats") ? STATS : TICKER), { status: 200 });
  }) as unknown as typeof fetch;
  const read = makeExchangeStats(ok);
  const now = Date.parse("2026-12-02T23:40:00Z");
  const s = (await read("BTC-USD", now))!;
  assert.ok(s.coinbase && s.binance && s.notes.length === 0);
  assert.deepEqual(asked.map((u) => new URL(u).host).sort(), ["api.exchange.coinbase.com", "api.exchange.coinbase.com", "data-api.binance.vision"]);
  await read("BTC-USD", now + 30_000);
  assert.equal(asked.length, 3, "kept for a minute");
  assert.equal(await read("ES=F", now), null, "not a coin: nothing asked");

  let binanceCalls = 0;
  const refuse = (async (url: string) => {
    if (url.includes("binance")) {
      binanceCalls += 1;
      return new Response("", { status: 451 });
    }
    return new Response(JSON.stringify(url.endsWith("/stats") ? STATS : TICKER), { status: 200 });
  }) as unknown as typeof fetch;
  const read2 = makeExchangeStats(refuse);
  const r = (await read2("ETH-USD", now))!;
  assert.ok(r.coinbase && !r.binance);
  assert.match(r.notes[0], /Binance refused/);
  await read2("SOL-USD", now + 3600_000);
  assert.equal(binanceCalls, 1, "a refusal pauses that host for a day");
});

test("asset context: readers are asked one plain question; chances are marked; failures are absent, never thrown", async () => {
  const now = Date.parse("2026-12-02T15:00:00Z");
  const q = assetQuestion("BTC-USD", "crypto", "Bitcoin USD", 58900, now)!;
  assert.match(q.title, /^Will Bitcoin \(BTC\) be above \$58,900 on December 9\?$/);
  assert.equal(assetQuestion("BTC-USD", "crypto", "Bitcoin", null, now), null);
  for (const [sym, kind] of [["GC=F", "futures"], ["ES=F", "futures"], ["CL=F", "futures"], ["EURUSD=X", "fx"], ["JPY=X", "fx"], ["BTC-USD", "crypto"]] as const) assert.ok(marketFor(contextSymbol(sym, kind)), `${sym} has a futures market to read positions for`);
  assert.equal(contextSymbol("NVDA", "equity"), "NVDA");
  const titles: string[] = [];
  const base = { source: "S", url: "https://example.com", detail: "d", asOf: new Date(now).toISOString() };
  const good: OutsideReader = async (question) => {
    titles.push(question.title);
    return [{ ...base, id: "a", label: "Funding", value: "+3% a year" }, { ...base, id: "b", label: "Chance above", value: "53 in 100", chance: 0.53, chanceFor: "Yes" }, { ...base, id: "a", label: "Funding", value: "repeat" }];
  };
  const bad: OutsideReader = async () => {
    throw new Error("down");
  };
  const v = await loadAssetContext({ symbol: "btc-usd", kind: "crypto", name: "Bitcoin USD", price: 58900 }, now, { readers: [good, bad], stats: async () => null, lines: async () => [{ source: "CFTC", url: "u", text: "t" }] });
  assert.equal(titles.length, 1);
  assert.deepEqual(v.reads.map((r) => [r.label, r.chance]), [["Funding", false], ["Chance above", true]]);
  assert.equal(v.asked, q.title);
  assert.equal(v.lines.length, 1);
  const none = await loadAssetContext({ symbol: "GC=F", kind: "futures", name: "Gold", price: null }, now, { readers: [good], stats: async () => null, lines: async () => { throw new Error("x"); } });
  assert.deepEqual([none.reads.length, none.lines.length, none.asked, none.exchanges], [0, 0, null, null]);
  assert.equal(titles.length, 1, "no price: no question is asked");
});

test("list notes, forecast table and price readings", () => {
  const notes = listNotes(["aaa", "BBB", "CCC"], {
    picks: { asOf: "2026-11", buy: [{ symbol: "ZZZ" }, { symbol: "AAA" }], avoid: [{ symbol: "BBB" }], live: false },
    portfolio: { asOf: "2026-11", holdings: [{ symbol: "AAA", rank: 4, bought: "2026-09" }] },
    spikes: { day: "2026-12-01", rows: [{ symbol: "BBB", ret1: -0.081, volumeRatio: 4.26 }] },
  }, { buy: "NO EDGE", avoid: "NO EDGE" });
  assert.match(notes.AAA, /highest-ranked list as history ended \(2026-11\).*number 2 of 2; that list showed no edge on history\. Held in the model portfolio for 2026-11, since 2026-09, ranked 4\./);
  assert.match(notes.BBB, /lowest-ranked list.*Spikes list for 2026-12-01: it moved -8\.1% on 4\.3 times its usual volume\./);
  assert.equal(notes.CCC, undefined);

  const f = parseForecasts({ data: { quarterlyForecast: { rows: [{ fiscalEnd: "Dec 2026", consensusEPSForecast: 4.86, highEPSForecast: 4.97, lowEPSForecast: 4.81, noOfEstimates: 14, up: 1, down: 0 }] }, yearlyForecast: { rows: [{ fiscalEnd: "Jun 2027", consensusEPSForecast: 19.91, highEPSForecast: "", lowEPSForecast: null, noOfEstimates: 15, up: 2, down: 1 }] } } });
  assert.deepEqual(f.quarterly[0], { period: "Dec 2026", consensus: 4.86, high: 4.97, low: 4.81, analysts: 14, up: 1, down: 0 });
  assert.deepEqual([f.yearly[0].consensus, f.yearly[0].high, f.yearly[0].low], [19.91, null, null]);
  assert.deepEqual(parseForecasts({}), { quarterly: [], yearly: [] });

  const months = Array.from({ length: 37 }, (_, i) => new Date(Date.UTC(2023, 10 + i, 1)).toISOString().slice(0, 7));
  const flags = ruleFlags(months.map((month, i) => ({ month, close: 100 * 1.01 ** i })), "Technology")!;
  const byLabel = new Map(flags.readings!.map((r) => [r.label, r]));
  assert.equal(byLabel.get("Return, last month")!.value, "+1.0%");
  assert.equal(byLabel.get("Against its 12-month high")!.value, "at the high");
  assert.equal(byLabel.get("Months up, of the last 12")!.value, "12");
  assert.ok(byLabel.get("Typical monthly swing, last 12 months")!.place === "bottom tenth of stocks");
  assert.ok(flags.readings!.length >= 11);
});
