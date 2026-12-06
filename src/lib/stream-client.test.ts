import assert from "node:assert/strict";
import { test } from "node:test";
import { FLUSH_MS, IDLE_CLOSE_MS, StreamClient, STREAM_URLS, type SocketLike } from "./stream-client.ts";
import { BACKOFF, afterClose } from "./live-hub.ts";

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  closed = false;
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
    this.closed = true;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({});
  }
  push(data: string) {
    this.onmessage?.({ data });
  }
}

function harness() {
  let now = 1_000_000;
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
      const id = next++;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    now: () => now,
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

const coinTick = (id: string, price: number, iso: string) => JSON.stringify({ type: "ticker", product_id: id, price: String(price), open_24h: "100", time: iso });

test("one socket per feed, opened on the first watcher, with one subscribe for the visible set", () => {
  const h = harness();
  const got: number[] = [];
  const stopA = h.client.watch("coinbase", "BTC-USD", (q) => got.push(q.price));
  const stopB = h.client.watch("coinbase", "BTC-USD", () => {});
  h.client.watch("coinbase", "ETH-USD", () => {});
  assert.equal(h.sockets.length, 0, "changes wait for the batch");
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 1);
  assert.equal(h.sockets[0].url, STREAM_URLS.coinbase);
  h.sockets[0].open();
  assert.deepEqual(h.sockets[0].sent, ['{"type":"subscribe","product_ids":["BTC-USD","ETH-USD"],"channels":["ticker"]}']);
  h.sockets[0].push(coinTick("BTC-USD", 101, new Date(h.at()).toISOString()));
  assert.deepEqual(got, [101]);
  assert.equal(h.client.stats().coins, 1);
  // Two rows showing BTC: the first leaving keeps the subscription.
  stopA();
  h.advance(FLUSH_MS);
  assert.equal(h.sockets[0].sent.length, 1);
  stopB();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.sockets[0].sent.at(-1), '{"type":"unsubscribe","product_ids":["BTC-USD"],"channels":["ticker"]}');
  assert.deepEqual(h.client.sent("coinbase"), ["ETH-USD"]);
  assert.equal(h.sockets.length, 1, "still one socket");
});

test("a socket with nothing wanted closes after the idle wait; a new watcher reopens it", () => {
  const h = harness();
  const stop = h.client.watch("yahoo", "AAPL", () => {});
  h.advance(FLUSH_MS);
  h.sockets[0].open();
  assert.deepEqual(h.sockets[0].sent, ['{"subscribe":["AAPL"]}']);
  stop();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.sockets[0].sent.at(-1), '{"unsubscribe":["AAPL"]}');
  assert.equal(h.sockets[0].closed, false);
  h.advance(IDLE_CLOSE_MS);
  assert.equal(h.sockets[0].closed, true);
  assert.equal(h.client.feedState("yahoo"), "idle");
  h.client.watch("yahoo", "MSFT", () => {});
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 2);
});

test("a dropped socket reconnects with backoff and subscribes everything wanted again", () => {
  const h = harness();
  h.client.watch("yahoo", "AAPL", () => {});
  h.client.watch("yahoo", "SPY", () => {});
  h.advance(FLUSH_MS);
  h.sockets[0].open();
  h.sockets[0].drop();
  assert.equal(h.client.feedState("yahoo"), "down");
  assert.deepEqual(h.client.sent("yahoo"), []);
  // A close with no price is a first refusal: the wait is base x 2.
  const wait = afterClose({ failures: 0, gaveUp: false }, { byUs: false, gotData: false }).retryInMs!;
  assert.equal(wait, BACKOFF.baseMs * 2);
  h.advance(wait - 1);
  assert.equal(h.sockets.length, 1, "waits before retrying");
  h.advance(1);
  assert.equal(h.sockets.length, 2);
  h.sockets[1].open();
  assert.deepEqual(h.sockets[1].sent, ['{"subscribe":["AAPL","SPY"]}']);
  assert.equal(h.client.feedState("yahoo"), "up");
});

test("a feed that keeps failing without data is given up on; resume gives it a fresh start", () => {
  const h = harness();
  h.client.watch("coinbase", "BTC-USD", () => {});
  h.advance(FLUSH_MS);
  for (let i = 0; i < 20 && h.client.feedState("coinbase") !== "gave up"; i++) {
    h.sockets.at(-1)!.drop();
    h.advance(BACKOFF.maxMs);
  }
  assert.equal(h.client.feedState("coinbase"), "gave up");
  const opened = h.sockets.length;
  h.advance(10 * BACKOFF.maxMs);
  assert.equal(h.sockets.length, opened, "no more tries");
  h.client.pause();
  h.client.resume();
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, opened + 1);
});

test("pause closes every socket; resume reopens only what is still wanted", () => {
  const h = harness();
  h.client.watch("yahoo", "AAPL", () => {});
  h.client.watch("coinbase", "BTC-USD", () => {});
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 2);
  h.client.pause();
  assert.ok(h.sockets.every((s) => s.closed));
  h.client.resume();
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 4);
});

test("ticks for symbols nobody watches are held but not counted; an older tick does not overwrite a newer one", () => {
  const h = harness();
  const seen: number[] = [];
  h.client.watch("coinbase", "BTC-USD", (q) => seen.push(q.price));
  h.advance(FLUSH_MS);
  h.sockets[0].open();
  const t = h.at();
  h.sockets[0].push(coinTick("BTC-USD", 102, new Date(t).toISOString()));
  h.sockets[0].push(coinTick("BTC-USD", 99, new Date(t - 5000).toISOString()));
  h.sockets[0].push(coinTick("SOL-USD", 5, new Date(t).toISOString()));
  h.sockets[0].push(JSON.stringify({ type: "ticker", product_id: "BTC-USD", price: "103" }));
  assert.deepEqual(seen, [102], "the older tick and the tick with no time are not passed on");
  assert.equal(h.client.latest("coinbase", "BTC-USD")?.price, 102);
  assert.equal(h.client.stats().coins, 1);
});
