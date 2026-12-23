import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { bridgeLivePrices, socketSummary, stateOfQuote } from "./live-bridge.ts";
import { LIVE_MS, mergePrice, pollTargets, type PriceState } from "./live-hub.ts";
import { FLUSH_MS, StreamClient, type SocketLike } from "./stream-client.ts";

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  push(data: string) {
    this.onmessage?.({ data });
  }
}

function harness(limits?: ConstructorParameters<typeof StreamClient>[0]["limits"]) {
  let now = 5_000_000;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let next = 1;
  const sockets: FakeSocket[] = [];
  const client = new StreamClient({
    open: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    setTimer: (fn, ms) => {
      timers.push({ at: now + ms, fn, id: next++ });
      return next - 1;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    now: () => now,
    limits,
  });
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      timers.shift();
      now = t.at;
      t.fn();
    }
    now = until;
  };
  return { client, sockets, advance, at: () => now };
}

const coinTick = (id: string, price: number, ms: number) => JSON.stringify({ type: "ticker", product_id: id, price: String(price), open_24h: "100", time: new Date(ms).toISOString() });

test("stateOfQuote recovers the base from the change", () => {
  const s = stateOfQuote({ id: "BTC-USD", source: "coinbase", price: 110, asOf: 1, receivedAt: 2, session: null, change: 0.1 });
  assert.equal(Math.round(s.base! * 1000) / 1000, 100);
  assert.equal(s.source, "stream");
  assert.equal(stateOfQuote({ id: "X", source: "yahoo", price: 5, asOf: 1, receivedAt: 1, session: 2, change: null }).base, null);
});

test("two lists on one page share the client's subscriptions; each keeps its own price states", () => {
  const h = harness();
  const a = new Map<string, PriceState>();
  const b = new Map<string, PriceState>();
  let changes = 0;
  const stopA = bridgeLivePrices(h.client, { symbols: ["AAPL", "MSFT"], coins: ["BTC-USD"] }, a, mergePrice, () => changes++);
  const stopB = bridgeLivePrices(h.client, { symbols: ["AAPL"], coins: ["BTC-USD", "ETH-USD"] }, b, mergePrice, () => changes++);
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 2, "one Yahoo and one Coinbase socket for both lists");
  assert.equal(h.client.watchers("yahoo", "AAPL"), 2);
  const coin = h.sockets.find((s) => s.url.includes("coinbase"))!;
  coin.open();
  coin.push(coinTick("BTC-USD", 101, h.at()));
  assert.equal(a.get("BTC-USD")?.price, 101);
  assert.equal(b.get("BTC-USD")?.price, 101);
  assert.equal(a.has("ETH-USD"), false);
  assert.ok(changes >= 2);
  stopA();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.client.wanted("yahoo"), ["AAPL"]);
  assert.deepEqual(h.client.wanted("coinbase"), ["BTC-USD", "ETH-USD"]);
  // A list mounted later starts from the price the client already holds.
  const c = new Map<string, PriceState>();
  const stopC = bridgeLivePrices(h.client, { symbols: [], coins: ["BTC-USD"] }, c, mergePrice, () => {});
  assert.equal(c.get("BTC-USD")?.price, 101);
  stopB();
  stopC();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.client.wanted("coinbase"), []);
});

test("a streamed tick older than the polled price does not overwrite it", () => {
  const h = harness();
  const states = new Map<string, PriceState>([["BTC-USD", { price: 200, asOf: h.at(), base: 100, session: null, source: "poll", receivedAt: h.at() }]]);
  bridgeLivePrices(h.client, { symbols: [], coins: ["BTC-USD"] }, states, mergePrice, () => {});
  h.advance(FLUSH_MS);
  h.sockets[0].open();
  h.sockets[0].push(coinTick("BTC-USD", 150, h.at() - 30_000));
  assert.equal(states.get("BTC-USD")?.price, 200);
});

test("migration keeps the fallback poll: overflow and quiet symbols are polled, streamed-live ones are not", () => {
  const h = harness({ yahoo: { perSocket: 2, maxSockets: 1 }, coinbase: { perSocket: 10, maxSockets: 1 } });
  const states = new Map<string, PriceState>();
  const list = { symbols: ["AAPL", "MSFT", "NVDA"], coins: ["BTC-USD"] };
  bridgeLivePrices(h.client, list, states, mergePrice, () => {});
  h.advance(FLUSH_MS);
  for (const s of h.sockets) s.open();
  const summary = socketSummary(h.client, list);
  assert.deepEqual(summary.overflow, ["NVDA"], "past the one socket's room");
  assert.deepEqual(summary.stocks, ["up"]);
  assert.equal(summary.coins, "up");
  assert.equal(summary.planned, 2);
  // BTC streams live; the stocks have said nothing yet.
  h.sockets.find((s) => s.url.includes("coinbase"))!.push(coinTick("BTC-USD", 99, h.at()));
  const entries = [...list.symbols.map((id) => ({ id, kind: "stock" as const })), { id: "BTC-USD", kind: "coin" as const }];
  const targets = pollTargets(entries, states, new Map(), () => true, h.at(), 200);
  assert.deepEqual(targets, ["AAPL", "MSFT", "NVDA"]);
  // A minute later with no new tick, BTC's streamed price is stale and the poll may fill it again.
  h.advance(LIVE_MS + 1);
  assert.ok(pollTargets(entries, states, new Map(), () => true, h.at(), 200).includes("BTC-USD"));
});

test("socketSummary for a list with no symbols claims no sockets", () => {
  const h = harness();
  const s = socketSummary(h.client, { symbols: [], coins: [] });
  assert.deepEqual(s, { stocks: [], coins: null, overflow: [], planned: 0 });
});
