// e2e3 item G (owner yes 2026-12-25): one coin day-change basis, the last 24 hours. Pure parts and the board's
// quoteWide against fake answers (Yahoo spark, Coinbase's day summary, Kraken's ticker). No network.
//   node --experimental-strip-types --test src/lib/e2e3/coin-day.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "../test-pglite.ts";
import { addSamples, base24, coinbase24, SAMPLE_KEEP_MS } from "./coin-day-base.ts";
import { basisWordsFor, dayBasis, DAY_BASIS_WORDS } from "../day-basis.ts";

aliasImports();

const H = 3600_000;
const NOW = Date.parse("2026-12-25T06:00:00Z");

test("samples: one per half hour, none older than 26 hours; the base is the sample nearest a day back, within 45 minutes", () => {
  let s = addSamples({}, [["XMR-USD", NOW - 24 * H - 10 * 60_000, 300], ["XMR-USD", NOW - 24 * H - 5 * 60_000, 301], ["XMR-USD", NOW - 27 * H, 280], ["XMR-USD", NOW - H, 330]], NOW);
  assert.equal(s["XMR-USD"].length, 2, "the 27-hour sample is dropped and two in one bucket keep the first");
  assert.deepEqual(base24(s, "XMR-USD", NOW), { at: NOW - 24 * H - 10 * 60_000, price: 300 });
  s = addSamples({}, [["XMR-USD", NOW - 23 * H, 300]], NOW);
  assert.equal(base24(s, "XMR-USD", NOW), null, "an hour off is too far: the row keeps Kraken's own figure");
  assert.equal(addSamples({ X: [[NOW - SAMPLE_KEEP_MS - 1, 5]] }, [], NOW).X, undefined);
});

test("a Yahoo coin takes Coinbase's 24-hour change only when Coinbase prices the same coin (within 2%)", () => {
  assert.equal(coinbase24(100, { price: 100.5, change: 0.03 }), 0.03);
  assert.equal(coinbase24(100, { price: 110, change: 0.03 }), null);
  assert.equal(coinbase24(100, undefined), null);
});

test("the row's own basis wins, and the words say 24 h", () => {
  assert.equal(dayBasis({ kind: "crypto", feed: "BTC-USD", dayBasis: "rolling-24h" }), "rolling-24h");
  assert.equal(dayBasis({ kind: "crypto", venue: "kraken", dayBasis: "utc-day" }), "utc-day");
  assert.equal(dayBasis({ kind: "crypto", feed: "BTC-USD" }), "utc-day", "a row stored before e2e3 keeps the source rule");
  assert.equal(DAY_BASIS_WORDS["rolling-24h"], "over the last 24 h");
  assert.equal(basisWordsFor([{ kind: "crypto", feed: "BTC-USD", dayBasis: "rolling-24h" }, { kind: "crypto" }]), "over the last 24 h");
});

test("the board: BTC from Yahoo shows Coinbase's 24-hour move (before: since 00:00 UTC), a Kraken coin keeps 00:00 UTC until a day of samples", async () => {
  const { quoteWide } = await import("../market.functions.ts");
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = url.includes("finance.yahoo.com/v7/finance/spark")
      ? { spark: { result: [{ symbol: "BTC-USD", response: [{ meta: { regularMarketPrice: 95000, chartPreviousClose: 94000, regularMarketTime: Math.floor(Date.now() / 1000) - 30 } }] }] } }
      : url.includes("coinbase.com/products/stats")
        ? { "BTC-USD": { stats_24hour: { open: "90000", last: "95100" } }, "TON-USD": { stats_24hour: { open: "5", last: "5.5" } } }
        : url.includes("api.kraken.com/0/public/Ticker")
          ? { error: [], result: { XXMRZUSD: { c: ["330", "1"], o: "320" } } }
          : null;
    return new Response(body == null ? "" : JSON.stringify(body), { status: body == null ? 404 : 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const rows = await quoteWide([
      { id: "BTC-USD", symbol: "BTC", name: "Bitcoin", kind: "crypto", yahoo: "BTC-USD" },
      { id: "TON-USD", symbol: "TON", name: "Toncoin", kind: "crypto", yahoo: "TON-USD" },
      { id: "XMR-USD", symbol: "XMR", name: "XMR (Kraken)", kind: "crypto", yahoo: "kraken:XMR-USD", venue: "kraken" },
    ], { db: false });
    const by = new Map(rows.map((r) => [r.id, r]));
    const btc = by.get("BTC-USD")!;
    assert.equal(btc.price, 95000, "the price stays Yahoo's");
    assert.ok(Math.abs(btc.change - (95100 / 90000 - 1)) < 1e-12, `BTC change ${btc.change} (Yahoo's since 00:00 UTC would be ${95000 / 94000 - 1})`);
    assert.equal(btc.dayBasis, "rolling-24h");
    assert.equal(by.get("TON-USD")!.dayBasis, "rolling-24h");
    const xmr = by.get("XMR-USD")!;
    assert.equal(xmr.dayBasis, "utc-day");
    assert.ok(Math.abs(xmr.change - (330 / 320 - 1)) < 1e-12);
    // A day of samples later: the board's own sample 24 hours back (300) is the base.
    const store = await import("./coin-day-base.server.ts");
    const minute = Math.floor(Date.now() / 60000) * 60000;
    store.noteCoinSamples([["XMR-USD", minute - 24 * H + 5 * 60_000, 300]], minute);
    const later = (await quoteWide([{ id: "XMR-USD", symbol: "XMR", name: "XMR (Kraken)", kind: "crypto", yahoo: "kraken:XMR-USD", venue: "kraken" }], { db: false }))[0];
    assert.equal(later.dayBasis, "rolling-24h");
    assert.ok(Math.abs(later.change - (330 / 300 - 1)) < 1e-12);
    store.resetCoinSamplesForTests();
  } finally {
    globalThis.fetch = real;
  }
});
