// The live quotes for "The likeliest winners": one Kalshi request (through the paced queue), one gamma and one CLOB
// request, on a stubbed fetch. No network.
//   node --experimental-strip-types --test src/lib/favourite-quotes.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "./test-pglite.ts";

aliasImports();
const { winnerQuotes } = await import("./favourite-quotes.server.ts");
const { forgetRefusals, forgetTurns } = await import("./bets-guard.ts");

function stub(answer: (url: string, init?: RequestInit) => unknown, status = 200) {
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    asked.push(`${init?.method ?? "GET"} ${url}`);
    return new Response(JSON.stringify(answer(url, init)), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { asked, restore: () => (globalThis.fetch = real) };
}

test("one request per host: Kalshi markets, gamma markets, CLOB books", async () => {
  forgetRefusals();
  forgetTurns();
  const s = stub((url) => {
    if (url.includes("kalshi")) return { markets: [{ ticker: "KX-A", yes_bid_dollars: "0.9000", yes_ask_dollars: "0.9100", yes_bid_size_fp: "300", yes_ask_size_fp: "200", close_time: "2026-12-21T00:00:00Z" }] };
    if (url.includes("gamma")) return [{ id: "55", clobTokenIds: '["t1","t2"]', feesEnabled: true, feeSchedule: { rate: 0.05 } }];
    if (url.includes("/books")) return [{ asset_id: "t1", bids: [{ price: "0.8", size: "10" }], asks: [{ price: "0.82", size: "400" }] }, { asset_id: "t2", bids: [{ price: "0.18", size: "400" }], asks: [{ price: "0.2", size: "10" }] }];
    return null;
  });
  try {
    const got = await winnerQuotes({ kalshi: ["KX-A", "bad id!"], polymarket: ["55"] });
    assert.equal(got.requests, 3);
    assert.equal(s.asked.length, 3);
    assert.ok(s.asked.some((a) => a.startsWith("GET https://api.elections.kalshi.com/trade-api/v2/markets?limit=100&tickers=KX-A")));
    assert.ok(s.asked.some((a) => a === "POST https://clob.polymarket.com/books"));
    const k = got.quotes.get("kalshi|KX-A")!;
    assert.equal(k.yesAsk, 0.91);
    assert.equal(k.noAsk, 0.1);
    const p = got.quotes.get("polymarket|55")!;
    assert.equal(p.yesAsk, 0.82);
    assert.equal(p.noAsk, 0.2);
    assert.equal(p.feeRate, 0.05);
    assert.equal(got.refused, false);
  } finally {
    s.restore();
  }
});

test("a refusal is reported and nothing is retried", async () => {
  forgetRefusals();
  forgetTurns();
  const s = stub(() => null, 429);
  try {
    const got = await winnerQuotes({ kalshi: ["KX-B"], polymarket: [] });
    assert.equal(got.refused, true);
    assert.equal(s.asked.length, 1);
    assert.equal(got.quotes.size, 0);
  } finally {
    s.restore();
    forgetRefusals();
  }
});
