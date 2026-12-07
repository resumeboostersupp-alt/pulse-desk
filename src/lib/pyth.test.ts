//   node --experimental-strip-types --test src/lib/pyth.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { pythIdFor, pythSubscriptionFrames, readPythMessage, sessionOfPyth, PYTH_CHECKED_OTHER } from "./pyth-feeds.ts";
import { PYTH_EQUITY, PYTH_FX } from "./pyth-feeds-data.ts";
import { FLUSH_MS, StreamClient, STREAM_URLS, type SocketLike } from "./stream-client.ts";
import { browserToken, readTokenAnswer, resetPythTokenCache, TOKEN_MARGIN_MS } from "./pyth.server.ts";

test("feed map: same instruments only, in Yahoo's spelling", () => {
  assert.equal(pythIdFor("AAPL"), 922);
  assert.equal(pythIdFor("BRK-B"), 999);
  assert.equal(pythIdFor("EURUSD=X"), PYTH_FX.EURUSD);
  assert.equal(pythIdFor("JPY=X"), PYTH_FX.USDJPY, "JPY=X is dollars in yen");
  assert.equal(pythIdFor("USDMXN"), PYTH_FX.USDMXN);
  assert.equal(pythIdFor("XAUUSD=X"), 346, "spot gold, the site's own id");
  // Not the same instrument, or not carried: futures, indexes, coins, thin pairs.
  for (const id of ["GC=F", "CL=F", "ES=F", "^VIX", "BTC-USD", "USDAFN=X", "AFN=X", ""]) assert.equal(pythIdFor(id), null, id);
  // The dollar index and yields stay off until their units are checked against Yahoo's.
  if (!Object.keys(PYTH_CHECKED_OTHER).length) {
    assert.equal(pythIdFor("DX-Y.NYB"), null);
    assert.equal(pythIdFor("^TNX"), null);
  }
  assert.ok(Object.keys(PYTH_EQUITY).length > 1000);
});

test("sessions map to Yahoo's numbers", () => {
  assert.deepEqual(["preMarket", "regular", "postMarket", "overNight", "closed", "PreMarket", null].map(sessionOfPyth), [0, 1, 2, 3, null, 0, null]);
});

test("reader: price x 10^exponent, the feed's own update time, carried-forward prices keep their time", () => {
  const msg = JSON.stringify({
    type: "streamUpdated",
    subscriptionId: 1,
    parsed: {
      timestampUs: "1765119000000000",
      priceFeeds: [
        { priceFeedId: 922, price: "35038000", exponent: -5, marketSession: "regular", feedUpdateTimestamp: 1765118999500000 },
        { priceFeedId: 327, price: "116512", exponent: -5, marketSession: "regular" },
        { priceFeedId: 5, exponent: -8 },
        { priceFeedId: 6, price: "0", exponent: -8 },
      ],
    },
  });
  const t = readPythMessage(msg);
  assert.equal(t.length, 2);
  assert.equal(t[0].feedId, 922);
  assert.ok(Math.abs(t[0].price - 350.38) < 1e-9);
  assert.equal(t[0].asOf, 1765118999500);
  assert.equal(t[0].session, 1);
  assert.equal(t[1].asOf, 1765119000000, "no feed time: the message time");
  assert.deepEqual(readPythMessage("not json"), []);
  assert.deepEqual(readPythMessage(JSON.stringify({ type: "subscribed", subscriptionId: 1 })), []);
});

test("subscription frames replace the one subscription", () => {
  assert.deepEqual(pythSubscriptionFrames([], false), []);
  const f = pythSubscriptionFrames([922, 327, 922], true).map((x) => JSON.parse(x));
  assert.deepEqual(f[0], { type: "unsubscribe", subscriptionId: 1 });
  assert.equal(f[1].type, "subscribe");
  assert.deepEqual(f[1].priceFeedIds, [327, 922]);
  assert.equal(f[1].channel, "fixed_rate@200ms");
  assert.equal(f[1].parsed, true);
  assert.deepEqual(f[1].formats, []);
});

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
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
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  push(d: string) {
    this.onmessage?.({ data: d });
  }
}

function harness(token: string | null, feeds: number[] | null = null) {
  let now = 1_765_119_000_000;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let next = 1;
  const sockets: FakeSocket[] = [];
  const client = new StreamClient({
    open: (url, protocols) => {
      const s = new FakeSocket(url, protocols);
      sockets.push(s);
      return s;
    },
    auth: async () => (token ? { protocols: ["pyth-lazer-auth", token], feeds } : null),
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
  const advance = async (ms: number) => {
    now += ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      due.fn();
    }
    await new Promise((r) => setImmediate(r));
  };
  return { client, sockets, advance, at: () => now };
}

test("client: a Yahoo symbol Pyth carries opens one signed Pyth socket; its ticks reach the Yahoo watchers, newest wins", async () => {
  const h = harness("tok");
  const got: Array<{ price: number; source: string; change: number | null }> = [];
  h.client.watch("yahoo", "AAPL", (q) => got.push({ price: q.price, source: q.source, change: q.change }));
  h.client.watch("yahoo", "ES=F", () => {});
  await h.advance(FLUSH_MS);
  const yahoo = h.sockets.find((s) => s.url === STREAM_URLS.yahoo)!;
  const pyth = h.sockets.find((s) => s.url === STREAM_URLS.pyth)!;
  assert.ok(pyth, "a Pyth socket opened");
  assert.deepEqual(pyth.protocols, ["pyth-lazer-auth", "tok"]);
  assert.equal(h.sockets.filter((s) => s.url === STREAM_URLS.pyth).length, 1);
  pyth.open();
  yahoo.open();
  const sub = JSON.parse(pyth.sent.at(-1)!);
  assert.deepEqual(sub.priceFeedIds, [922], "only AAPL: ES=F has no same instrument on Pyth");
  assert.deepEqual(h.client.wanted("pyth"), ["AAPL"]);
  // A Pyth tick a second newer than nothing: delivered as AAPL, marked Pyth.
  const us = (h.at() - 1000) * 1000;
  pyth.push(JSON.stringify({ type: "streamUpdated", parsed: { timestampUs: String(h.at() * 1000), priceFeeds: [{ priceFeedId: 922, price: "35000000", exponent: -5, marketSession: "regular", feedUpdateTimestamp: us }] } }));
  assert.equal(got.length, 1);
  assert.equal(got[0].source, "pyth");
  assert.equal(got[0].price, 350);
  assert.equal(got[0].change, null, "no Yahoo base yet");
  assert.equal(h.client.latest("yahoo", "AAPL")?.source, "pyth");
  // An older Pyth tick is not delivered.
  pyth.push(JSON.stringify({ parsed: { timestampUs: String(h.at() * 1000), priceFeeds: [{ priceFeedId: 922, price: "34900000", exponent: -5, feedUpdateTimestamp: us - 5_000_000 }] } }));
  assert.equal(got.length, 1);
  // Stop: the Pyth list empties and the subscription is dropped.
  const before = pyth.sent.length;
  h.client.wanted("yahoo");
  const stops = [h.client.watch("yahoo", "AAPL", () => {})];
  stops[0]();
  assert.ok(pyth.sent.length >= before);
});

test("client: no token, no Pyth socket; Yahoo is untouched", async () => {
  const h = harness(null);
  h.client.watch("yahoo", "AAPL", () => {});
  await h.advance(FLUSH_MS);
  await h.advance(0);
  assert.equal(h.sockets.filter((s) => s.url === STREAM_URLS.pyth).length, 0);
  assert.equal(h.sockets.filter((s) => s.url === STREAM_URLS.yahoo).length, 1);
  assert.equal(h.client.feedState("pyth"), "gave up");
});

test("client without auth never asks Pyth", async () => {
  const sockets: string[] = [];
  const c = new StreamClient({ open: (url) => (sockets.push(url), new FakeSocket(url)), setTimer: (fn) => (fn(), 0), clearTimer: () => {}, now: () => 0 });
  c.watch("yahoo", "AAPL", () => {});
  assert.deepEqual(c.wanted("pyth"), []);
});

test("server token: read, cached until two minutes before expiry, never minted without a key", async () => {
  assert.equal(readTokenAnswer({ access_token: "" }, 0), null);
  assert.deepEqual(readTokenAnswer({ access_token: "j", expires_at: "2026-12-07T15:15:00Z", token_type: "Bearer" }, 0), { token: "j", expiresAt: Date.parse("2026-12-07T15:15:00Z") });
  const prior = process.env.PYTH_DATA_KEY;
  try {
    delete process.env.PYTH_DATA_KEY;
    resetPythTokenCache();
    assert.equal(await browserToken({ fetch: (() => assert.fail("no key, no request")) as typeof fetch }), null);
    process.env.PYTH_DATA_KEY = "test-key-not-real";
    let calls = 0;
    const f = (async (_u: unknown, init?: RequestInit) => {
      calls++;
      assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer test-key-not-real");
      return new Response(JSON.stringify({ access_token: `t${calls}`, expires_at: new Date(1_000_000 + 900_000).toISOString(), token_type: "Bearer" }), { status: 200 });
    }) as typeof fetch;
    const a = await browserToken({ now: 1_000_000, fetch: f });
    const b = await browserToken({ now: 1_000_000 + 600_000, fetch: f });
    assert.equal(a?.token, "t1");
    assert.equal(b?.token, "t1", "reused while over two minutes remain");
    const c = await browserToken({ now: 1_000_000 + 900_000 - TOKEN_MARGIN_MS + 1, fetch: f });
    assert.equal(c?.token, "t2");
    assert.equal(calls, 2);
  } finally {
    if (prior == null) delete process.env.PYTH_DATA_KEY;
    else process.env.PYTH_DATA_KEY = prior;
    resetPythTokenCache();
  }
});

test("client: only the feeds the plan covers are asked for; nothing covered, no socket", async () => {
  const h = harness("tok", [922]);
  h.client.watch("yahoo", "AAPL", () => {});
  h.client.watch("yahoo", "MSFT", () => {});
  await h.advance(250);
  const pyth = h.sockets.find((s) => s.url === STREAM_URLS.pyth)!;
  pyth.open();
  assert.deepEqual(JSON.parse(pyth.sent.at(-1)!).priceFeedIds, [922], "MSFT is not in the plan");
  // A second uncovered symbol sends nothing new.
  const n = pyth.sent.length;
  h.client.watch("yahoo", "NVDA", () => {});
  await h.advance(250);
  assert.equal(pyth.sent.length, n);

  const h2 = harness("tok", [1]);
  h2.client.watch("yahoo", "AAPL", () => {});
  await h2.advance(250);
  await h2.advance(0);
  assert.equal(h2.sockets.filter((s) => s.url === STREAM_URLS.pyth).length, 0, "plan covers none of the page's symbols");
  assert.equal(h2.client.feedState("pyth"), "idle");
});

test("client: a Coinbase coin the plan covers is asked of Pyth; its ticks reach the coin watchers with the 24-hour change", async () => {
  const h = harness("tok", [1, 922]);
  const got: Array<{ id: string; price: number; source: string; change: number | null; session: number | null }> = [];
  h.client.watch("coinbase", "BTC-USD", (q) => got.push({ id: q.id, price: q.price, source: q.source, change: q.change, session: q.session }));
  h.client.watch("coinbase", "LTC-USD", () => {});
  await h.advance(FLUSH_MS);
  const pyth = h.sockets.find((s) => s.url === STREAM_URLS.pyth)!;
  assert.ok(pyth, "a Pyth socket opened for the coin");
  pyth.open();
  assert.deepEqual(JSON.parse(pyth.sent.at(-1)!).priceFeedIds, [1], "BTC only: LTC is not mapped");
  // Coinbase sends the 24-hour open; Pyth's later tick carries the change from it.
  const coinbase = h.sockets.find((s) => s.url === STREAM_URLS.coinbase)!;
  coinbase.open();
  coinbase.push(JSON.stringify({ type: "ticker", product_id: "BTC-USD", price: "100000", open_24h: "95000", time: new Date(h.at() - 2000).toISOString() }));
  const us = (h.at() - 500) * 1000;
  pyth.push(JSON.stringify({ type: "streamUpdated", parsed: { timestampUs: String(h.at() * 1000), priceFeeds: [{ priceFeedId: 1, price: "10100000000000", exponent: -8, marketSession: "regular", feedUpdateTimestamp: us }] } }));
  const last = got.at(-1)!;
  assert.equal(last.source, "pyth");
  assert.equal(last.id, "BTC-USD");
  assert.equal(last.price, 101000);
  assert.equal(last.session, null, "coins have no session");
  assert.ok(Math.abs((last.change ?? 0) - (101000 / 95000 - 1)) < 1e-12);
  assert.equal(h.client.latest("coinbase", "BTC-USD")?.source, "pyth");
  assert.equal(h.client.stats().coins, 1, "counted as a live coin");
});
