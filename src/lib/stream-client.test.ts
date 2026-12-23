import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECK_MS, CONNECT_TIMEOUT_MS, FLUSH_MS, IDLE_CLOSE_MS, StreamClient, STREAM_URLS, type SocketLike } from "./stream-client.ts";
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

function harness(limits?: ConstructorParameters<typeof StreamClient>[0]["limits"]) {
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
  const wait = afterClose({ failures: 0, slow: false }, { byUs: false, gotData: false }).retryInMs!;
  assert.equal(wait, BACKOFF.baseMs * 2);
  h.advance(wait - 1);
  assert.equal(h.sockets.length, 1, "waits before retrying");
  h.advance(1);
  assert.equal(h.sockets.length, 2);
  h.sockets[1].open();
  assert.deepEqual(h.sockets[1].sent, ['{"subscribe":["AAPL","SPY"]}']);
  assert.equal(h.client.feedState("yahoo"), "up");
});

test("a feed that keeps failing without data is never given up on: it moves to slow retries, and resume waits out the browser's cooldown", () => {
  const h = harness();
  const cb = () => h.sockets.filter((s) => s.url === STREAM_URLS.coinbase);
  h.client.watch("coinbase", "BTC-USD", () => {});
  h.advance(FLUSH_MS);
  for (let i = 0; i < BACKOFF.fastTries + 2; i++) {
    const n = cb().length;
    cb().at(-1)!.drop();
    while (cb().length === n) h.advance(1_000);
  }
  assert.equal(h.client.feedState("coinbase"), "connecting", "still trying after every refusal");
  cb().at(-1)!.drop();
  assert.equal(h.client.feedState("coinbase"), "down");
  const next = h.client.stats().nextTryAt?.coinbase;
  assert.ok(next != null && next - h.at() >= BACKOFF.slowMinMs * (1 - BACKOFF.jitter), "a slow retry is scheduled and reported");
  const opened = cb().length;
  h.advance(next! - h.at() - 1);
  assert.equal(cb().length, opened, "waits out the slow retry");
  h.advance(1);
  assert.equal(cb().length, opened + 1, "the slow retry came");
  h.client.pause();
  h.client.resume();
  h.advance(FLUSH_MS);
  // Since 2026-12-13 (Kraken's 429): after the fast tries a refusing host is cooling down for the whole browser, and
  // the try under way holds it off; a tab shown again waits for that, then tries once.
  assert.equal(cb().length, opened + 1, "no extra knock on a refusing host when the tab is shown again");
  h.advance(CONNECT_TIMEOUT_MS + CHECK_MS);
  assert.equal(cb().length, opened + 2, "tried once the cooldown ends");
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

test("many components watching overlapping symbols: one subscription each, dropped only when the last one leaves", () => {
  const h = harness();
  const ids = Array.from({ length: 40 }, (_, i) => `S${i}`);
  // Twenty "rows" each watching a window of five symbols, overlapping their neighbours.
  const stops = Array.from({ length: 20 }, (_, r) => ids.slice(r, r + 5).map((id) => h.client.watch("yahoo", id, () => {})));
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 1, "one Yahoo socket for every row");
  h.sockets[0].open();
  assert.equal(h.client.sent("yahoo").length, 24);
  assert.equal(h.client.watchers("yahoo", "S4"), 5);
  assert.equal(h.client.stats().wantedStocks, 24);
  // Rows 0-9 unmount: S0-S9 lose their last watcher, S10-S13 are still watched by rows 10-13.
  for (const row of stops.slice(0, 10)) for (const stop of row) stop();
  // A stop called twice is a no-op.
  stops[0][0]();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.client.sent("yahoo"), ids.slice(10, 24).sort());
  assert.equal(h.client.watchers("yahoo", "S10"), 1);
  assert.equal(h.client.watchers("yahoo", "S0"), 0);
  for (const row of stops.slice(10)) for (const stop of row) stop();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.client.sent("yahoo"), []);
  assert.equal(h.client.stats().wantedStocks, 0);
});

test("a second Yahoo socket opens only when the first is full; past the cap is overflow, promoted when room frees", () => {
  const h = harness({ yahoo: { perSocket: 3, maxSockets: 2 } });
  const stops = new Map<string, () => void>();
  const watch = (id: string) => stops.set(id, h.client.watch("yahoo", id, () => {}));
  for (const id of ["A", "B", "C"]) watch(id);
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 1, "three fit on one socket");
  h.sockets[0].open();
  for (const id of ["D", "E", "F", "G", "H"]) watch(id);
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 2, "a second socket for the next three");
  h.sockets[1].open();
  assert.deepEqual(h.client.sentBySocket("yahoo"), [["A", "B", "C"], ["D", "E", "F"]]);
  assert.deepEqual(h.client.overflow("yahoo"), ["G", "H"]);
  assert.equal(h.client.stats().overflow?.yahoo, 2);
  assert.equal(h.client.streams("yahoo", "G"), false);
  // B leaves: G (first asked of the overflow) takes its place on the first socket; nothing else moves.
  stops.get("B")!();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.client.sentBySocket("yahoo"), [["A", "C", "G"], ["D", "E", "F"]]);
  assert.deepEqual(h.client.overflow("yahoo"), ["H"]);
  assert.deepEqual(h.sockets[0].sent.slice(-2), ['{"unsubscribe":["B"]}', '{"subscribe":["G"]}']);
  // Everything on the second socket leaves (and H with it): that socket closes, the first stays.
  for (const id of ["D", "E", "F", "H"]) stops.get(id)!();
  h.advance(FLUSH_MS);
  assert.equal(h.sockets[1].closed, true);
  assert.equal(h.sockets[0].closed, false);
  assert.deepEqual(h.client.socketStates("yahoo"), ["up"]);
  assert.deepEqual(h.client.overflow("yahoo"), []);
});

test("one socket of two dropping is reported as down and resubscribes only its own symbols", () => {
  const h = harness({ yahoo: { perSocket: 2, maxSockets: 3 } });
  for (const id of ["A", "B", "C"]) h.client.watch("yahoo", id, () => {});
  h.advance(FLUSH_MS);
  h.sockets[0].open();
  h.sockets[1].open();
  assert.equal(h.client.feedState("yahoo"), "up");
  h.sockets[1].drop();
  assert.equal(h.client.feedState("yahoo"), "down");
  assert.deepEqual(h.client.socketStates("yahoo"), ["up", "down"]);
  assert.equal(h.client.stats().feeds.yahoo, "down");
  h.advance(BACKOFF.baseMs * 2);
  assert.equal(h.sockets.length, 3);
  h.sockets[2].open();
  assert.deepEqual(h.sockets[2].sent, ['{"subscribe":["C"]}']);
  assert.equal(h.client.feedState("yahoo"), "up");
});

test("Coinbase carries every on-screen coin on one socket", () => {
  const h = harness();
  const coins = Array.from({ length: 450 }, (_, i) => `C${i}-USD`);
  const stop = h.client.watchMany("coinbase", coins, () => {});
  h.advance(FLUSH_MS);
  assert.equal(h.sockets.length, 1);
  h.sockets[0].open();
  assert.equal(h.sockets[0].sent.length, 5, "subscribed in messages of at most 100");
  assert.equal(h.client.sent("coinbase").length, 450);
  assert.deepEqual(h.client.overflow("coinbase"), []);
  stop();
  h.advance(FLUSH_MS);
  assert.deepEqual(h.client.sent("coinbase"), []);
});
