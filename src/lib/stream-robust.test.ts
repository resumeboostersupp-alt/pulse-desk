// The price streams must come back on their own (owner 2026-12-13, after a photo of every feed reading "down,
// reconnecting"): sleep and wake, the network dropping and returning, a socket that opens and then says nothing, a venue
// that keeps refusing, and all four feeds down at once. Fake sockets and injected timers; no network.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECK_MS, CONNECT_TIMEOUT_MS, FLUSH_MS, RETRY_NOW_MIN_MS, SILENT_MS, SILENT_RESTARTS, StreamClient, STREAM_URLS, type SocketLike } from "./stream-client.ts";
import { BACKOFF } from "./live-hub.ts";
import { streamStatusText } from "./stream-hub.ts";

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  url: string;
  protocols?: string[];
  constructor(url: string, protocols?: string[]) {
    this.url = url;
    this.protocols = protocols;
  }
  send(d: string) {
    this.sent.push(d);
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
  push(d: string) {
    this.onmessage?.({ data: d });
  }
}

/** Wednesday 2026-12-09 10:00 New York time: US stocks in their regular session. */
const WED_10AM = Date.parse("2026-12-09T15:00:00Z");
/** Saturday 2026-12-12 noon New York time: stocks, futures and currencies shut; coins trade. */
const SAT_NOON = Date.parse("2026-12-12T17:00:00Z");

function harness(start = WED_10AM, token: string | null = null) {
  let now = start;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let next = 1;
  const sockets: FakeSocket[] = [];
  const client = new StreamClient({
    open: (url, protocols) => {
      const s = new FakeSocket(url, protocols);
      sockets.push(s);
      return s;
    },
    auth: token == null ? undefined : async () => ({ protocols: ["pyth-lazer-auth", token], feeds: null }),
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
    random: () => 0.5,
  });
  /** Runs every timer due within `ms`, in order, letting the Pyth sign-in promise settle between them. */
  const advance = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      await new Promise((r) => setImmediate(r));
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      timers.shift();
      now = Math.max(now, t.at);
      t.fn();
    }
    now = until;
    await new Promise((r) => setImmediate(r));
  };
  /** The machine sleeps: the clock moves and no timer fires until it wakes. */
  const sleep = (ms: number) => {
    now += ms;
  };
  const of = (source: keyof typeof STREAM_URLS) => sockets.filter((s) => s.url === STREAM_URLS[source]);
  const last = (source: keyof typeof STREAM_URLS) => of(source).at(-1)!;
  return { client, sockets, advance, sleep, of, last, at: () => now };
}

const yahooTick = "CgRBQVBMFQAAyEIYgJDLu8JnKgNOTVMwCDgBRWZm5j9I0A9lAABIQg==";
const coinTick = (id: string, at: number) => JSON.stringify({ type: "ticker", product_id: id, price: "100", open_24h: "99", time: new Date(at).toISOString() });
const krakenTick = (sym: string, at: number) => JSON.stringify({ channel: "ticker", type: "update", data: [{ symbol: sym, last: 1.5, change_pct: 1, timestamp: new Date(at).toISOString() }] });

test("a silent Yahoo socket during the session is closed and reopened, then left alone once reopening brings nothing", async () => {
  const h = harness();
  h.client.watch("yahoo", "AAPL", () => {});
  await h.advance(FLUSH_MS);
  h.last("yahoo").open();
  await h.advance(SILENT_MS.yahoo - CHECK_MS);
  assert.equal(h.of("yahoo").length, 1, "not yet silent long enough");
  await h.advance(2 * CHECK_MS);
  assert.equal(h.of("yahoo").length, 2, "reopened after going silent while the market trades");
  assert.equal(h.of("yahoo")[0].closed, true);
  h.last("yahoo").open();
  assert.deepEqual(h.last("yahoo").sent, ['{"subscribe":["AAPL"]}'], "everything subscribed again");
  for (let i = 1; i < SILENT_RESTARTS; i++) {
    await h.advance(SILENT_MS.yahoo + CHECK_MS);
    h.last("yahoo").open();
  }
  const n = h.of("yahoo").length;
  assert.equal(n, 1 + SILENT_RESTARTS);
  await h.advance(10 * SILENT_MS.yahoo);
  assert.equal(h.of("yahoo").length, n, "after SILENT_RESTARTS reopens that brought nothing it is taken as quiet");
  assert.equal(h.client.feedState("yahoo"), "up");
});

test("a socket that delivers prices is never touched by the watchdog", async () => {
  const h = harness();
  h.client.watch("coinbase", "BTC-USD", () => {});
  await h.advance(FLUSH_MS);
  h.last("coinbase").open();
  for (let i = 0; i < 60; i++) {
    h.last("coinbase").push(coinTick("BTC-USD", h.at()));
    await h.advance(30_000);
  }
  assert.equal(h.of("coinbase").length, 1);
});

test("a quiet Yahoo socket on a Saturday stays open and reads 'markets closed', not a fault", async () => {
  const h = harness(SAT_NOON);
  h.client.watch("yahoo", "AAPL", () => {});
  h.client.watch("yahoo", "EURUSD=X", () => {});
  h.client.watch("yahoo", "ES=F", () => {});
  await h.advance(FLUSH_MS);
  h.last("yahoo").open();
  await h.advance(60 * 60_000);
  assert.equal(h.of("yahoo").length, 1, "no reopen while every market it carries is shut");
  const stats = h.client.stats();
  assert.equal(stats.marketsClosed, true);
  const line = streamStatusText(stats, h.at());
  assert.equal(line.text, "Live: connected, US stocks closed (weekend) · 3 subscribed");
  assert.deepEqual(line.problems, []);
});

test("a socket that never finishes opening is closed after the timeout and retried", async () => {
  const h = harness();
  h.client.watch("coinbase", "BTC-USD", () => {});
  await h.advance(FLUSH_MS);
  assert.equal(h.client.feedState("coinbase"), "connecting");
  // The checks run every CHECK_MS from the try; the one at CONNECT_TIMEOUT_MS closes it.
  await h.advance(CONNECT_TIMEOUT_MS - 1);
  assert.equal(h.of("coinbase")[0].closed, false);
  await h.advance(1);
  assert.equal(h.of("coinbase")[0].closed, true);
  assert.equal(h.client.feedState("coinbase"), "down");
  await h.advance(BACKOFF.baseMs * 2);
  assert.equal(h.of("coinbase").length, 2);
  h.last("coinbase").open();
  assert.equal(h.client.feedState("coinbase"), "up");
});

test("sleep and wake: the first check after a long sleep reopens every socket, open ones too", async () => {
  const h = harness(SAT_NOON);
  h.client.watch("yahoo", "AAPL", () => {});
  h.client.watch("coinbase", "BTC-USD", () => {});
  await h.advance(FLUSH_MS);
  h.last("yahoo").open();
  h.last("coinbase").open();
  // The laptop lid closes for 40 minutes; the old sockets look open but are dead.
  h.sleep(40 * 60_000);
  await h.advance(0);
  assert.equal(h.of("yahoo").length, 2, "Yahoo reopened on wake");
  assert.equal(h.of("coinbase").length, 2, "Coinbase reopened on wake");
  assert.ok(h.of("yahoo")[0].closed && h.of("coinbase")[0].closed, "the dead sockets were closed first: one reader per host");
  h.last("yahoo").open();
  h.last("coinbase").open();
  assert.equal(h.client.feedState("yahoo"), "up");
  assert.equal(h.client.feedState("coinbase"), "up");
});

test("offline then online: retries back off while offline; the network coming back reconnects at once", async () => {
  const h = harness();
  h.client.watch("coinbase", "BTC-USD", () => {});
  await h.advance(FLUSH_MS);
  h.last("coinbase").open();
  h.client.setOnline(false);
  h.last("coinbase").drop();
  // While offline every try fails at once.
  for (let t = 0; t < 30 * 60_000; t += 1_000) {
    const s = h.last("coinbase");
    if (!s.closed && s.readyState === 0) s.drop();
    await h.advance(1_000);
  }
  const line = streamStatusText(h.client.stats(), h.at());
  assert.match(line.problems[0], /^Offline/);
  assert.equal(line.retryable, true);
  const before = h.of("coinbase").length;
  assert.ok(before < 40, `backed off while offline (${before} tries in 30 minutes)`);
  h.client.setOnline(true);
  assert.equal(h.of("coinbase").length, before + 1, "reconnects the moment the network is back, not at the next slow retry");
  h.last("coinbase").open();
  assert.equal(h.client.feedState("coinbase"), "up");
  assert.equal(h.client.stats().offline, false);
});

test("a venue that keeps refusing is retried forever on a capped schedule, never more often than the fast retries allow", async () => {
  const h = harness();
  h.client.watch("coinbase", "BTC-USD", () => {});
  await h.advance(FLUSH_MS);
  const hour = 60 * 60_000;
  const start = h.at();
  while (h.at() - start < 3 * hour) {
    const s = h.last("coinbase");
    if (!s.closed && s.readyState === 0) s.drop();
    await h.advance(1_000);
  }
  const tries = h.of("coinbase").length;
  // Six fast tries (about two minutes), then 30 s, 1, 2, 4 min and every 5 min after: about 40 in three hours.
  assert.ok(tries >= 30 && tries <= 50, `${tries} tries in three hours`);
  assert.notEqual(h.client.feedState("coinbase"), "gave up");
  const next = h.client.stats().nextTryAt?.coinbase;
  assert.ok(next != null && next - h.at() <= BACKOFF.slowMaxMs * (1 + BACKOFF.jitter));
});

test("Coinbase down: its coins ride Kraken's socket meanwhile and go back when Coinbase is up", async () => {
  const h = harness();
  const got: string[] = [];
  h.client.watch("coinbase", "BTC-USD", (q) => got.push(q.source));
  await h.advance(FLUSH_MS);
  h.last("coinbase").open();
  assert.equal(h.of("kraken").length, 0, "no Kraken socket while Coinbase is up");
  h.last("coinbase").drop();
  await h.advance(FLUSH_MS);
  assert.equal(h.of("kraken").length, 1);
  h.last("kraken").open();
  assert.deepEqual(h.last("kraken").sent.map((f) => JSON.parse(f)), [{ method: "subscribe", params: { channel: "ticker", symbol: ["BTC/USD"] } }]);
  h.last("kraken").push(krakenTick("BTC/USD", h.at()));
  assert.deepEqual(got, ["kraken"], "the Kraken tick reaches the coin's usual watcher");
  assert.equal(h.client.stats().fallback?.krakenCoins, 1);
  assert.match(streamStatusText(h.client.stats(), h.at()).problems[0], /1 of its 1 coins stream from Kraken meanwhile/);
  assert.equal(h.client.stats().coins, 1, "counted as a live coin");
  // Coinbase comes back.
  await h.advance(BACKOFF.baseMs * 2);
  h.last("coinbase").open();
  await h.advance(FLUSH_MS);
  assert.deepEqual(JSON.parse(h.last("kraken").sent.at(-1)!), { method: "unsubscribe", params: { channel: "ticker", symbol: ["BTC/USD"] } });
});

test("focus retries only sockets that are down, at once, and not twice within a few seconds", async () => {
  const h = harness();
  h.client.watch("yahoo", "AAPL", () => {});
  h.client.watch("coinbase", "BTC-USD", () => {});
  await h.advance(FLUSH_MS);
  h.last("yahoo").open();
  h.last("coinbase").open();
  h.last("coinbase").push(coinTick("BTC-USD", h.at()));
  // Coinbase refuses a few times: its next try is well over a minute away.
  for (let i = 0; i < 5; i++) {
    h.last("coinbase").drop();
    while (h.last("coinbase").closed || h.last("coinbase").readyState !== 0) await h.advance(500);
  }
  h.last("coinbase").drop();
  assert.ok(h.client.stats().nextTryAt!.coinbase! - h.at() >= 30_000);
  await h.advance(RETRY_NOW_MIN_MS);
  const [y, c] = [h.of("yahoo").length, h.of("coinbase").length];
  h.client.reconnectNow("focus");
  assert.equal(h.of("coinbase").length, c + 1, "the down socket is retried at once");
  assert.equal(h.of("yahoo").length, y, "an open socket is left alone on focus");
  h.last("coinbase").drop();
  await h.advance(RETRY_NOW_MIN_MS - 1_000);
  h.client.reconnectNow("visible");
  assert.equal(h.of("coinbase").length, c + 1, "focus and visible together make one try, not two");
  await h.advance(1_000);
  h.client.reconnectNow("button");
  assert.equal(h.of("coinbase").length, c + 2, "the button retries now");
  h.last("coinbase").open();
  h.last("coinbase").push(coinTick("BTC-USD", h.at()));
  assert.equal(h.client.feedState("coinbase"), "up");
});

test("all four feeds down for half an hour, then the network comes back: all four up within seconds", async () => {
  const h = harness(WED_10AM, "tok");
  h.client.watch("yahoo", "AAPL", () => {});
  h.client.watch("coinbase", "BTC-USD", () => {});
  h.client.watch("coinbase", "XMR-USD", () => {});
  await h.advance(FLUSH_MS);
  for (const s of ["yahoo", "coinbase", "kraken", "pyth"] as const) {
    assert.equal(h.of(s).length, 1, `${s} opened`);
    h.last(s).open();
  }
  assert.deepEqual(["yahoo", "coinbase", "kraken", "pyth"].map((s) => h.client.feedState(s as "yahoo")), ["up", "up", "up", "up"]);
  // The network goes: every socket drops and every retry fails at once for 30 minutes.
  h.client.setOnline(false);
  for (const s of ["yahoo", "coinbase", "kraken", "pyth"] as const) h.last(s).drop();
  const start = h.at();
  while (h.at() - start < 30 * 60_000) {
    for (const s of h.sockets) if (!s.closed && s.readyState === 0) s.drop();
    await h.advance(1_000);
  }
  for (const s of ["yahoo", "coinbase", "kraken", "pyth"] as const) assert.equal(h.client.feedState(s), "down", `${s} down`);
  const line = streamStatusText(h.client.stats(), h.at());
  assert.equal(line.text.startsWith("Live: no trade in the last minute"), true);
  // The network is back.
  const back = h.at();
  h.client.setOnline(true);
  await h.advance(0);
  for (const s of ["yahoo", "coinbase", "kraken", "pyth"] as const) {
    const sock = h.last(s);
    assert.equal(sock.readyState, 0, `${s} retried at once`);
    sock.open();
  }
  await h.advance(FLUSH_MS);
  assert.ok(h.at() - back < 5_000);
  assert.deepEqual(["yahoo", "coinbase", "kraken", "pyth"].map((s) => h.client.feedState(s as "yahoo")), ["up", "up", "up", "up"]);
  // One socket per feed open at a time: one reader per host.
  for (const s of ["yahoo", "coinbase", "kraken", "pyth"] as const) assert.equal(h.of(s).filter((x) => x.readyState !== 3).length, 1, `${s}: one open socket`);
  h.last("coinbase").push(coinTick("BTC-USD", h.at()));
  h.last("kraken").push(krakenTick("XMR/USD", h.at()));
  const after = streamStatusText(h.client.stats(), h.at());
  assert.deepEqual(after.problems, []);
  assert.match(after.text, /^Live: 2 coins traded in the last minute/);
});

test("a caller that drains every pending timer without moving the clock sees the queue empty (no endless check)", () => {
  // every-stock.test.ts drains timers in a while loop with now() fixed at 0; the watchdog must not re-arm forever.
  const timers: Array<() => void> = [];
  const client = new StreamClient({
    open: () => ({ readyState: 1, send: () => {}, close() {}, onopen: null, onmessage: null, onclose: null }),
    setTimer: (fn) => (timers.push(fn), timers.length),
    clearTimer: () => {},
    now: () => 0,
  });
  client.watch("yahoo", "AAPL", () => {});
  client.watch("coinbase", "BTC-USD", () => {});
  let ran = 0;
  while (timers.length && ran < 1_000) {
    timers.shift()!();
    ran++;
  }
  assert.ok(ran < 1_000, `the timer queue empties (${ran} timers ran)`);
});
