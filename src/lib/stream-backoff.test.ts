// A host that refuses the browser's sockets must be left alone (2026-12-13: wss://ws.kraken.com/v2 answered HTTP 429 to
// this machine's browser after about 128 page loads in a few minutes, because every page load opened a fresh Kraken
// socket). A refused handshake or repeated fast closes start a cooldown kept in the browser's storage, so reloads and
// other tabs wait it out too; the waits grow with jitter up to a cap; one Kraken socket per browser across tabs. Fake
// sockets, a fake store, a fake lock and injected timers; no network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COOLDOWN, CHECK_MS, FAST_CLOSES, FLUSH_MS, StreamClient, STREAM_URLS, cooldownWait, type SocketGate, type SocketLike, type StreamStore } from "./stream-client.ts";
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
  constructor(url: string) {
    this.url = url;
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
  /** The browser's view of a refused handshake (HTTP 429): an error and a close, never an open. */
  refuse() {
    this.readyState = 3;
    this.onclose?.({});
  }
  push(d: string) {
    this.onmessage?.({ data: d });
  }
}

/** One browser's localStorage, shared by every page load and tab of it. */
function memoryStore(): StreamStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k) };
}

/** One browser's lock manager (navigator.locks): one holder per name, the rest wait in order. */
function memoryLocks(): SocketGate {
  const held = new Map<string, Array<{ onChange: (held: boolean) => void; live: boolean }>>();
  return {
    claim(source, onChange) {
      const q = held.get(source) ?? [];
      held.set(source, q);
      const me = { onChange, live: true };
      q.push(me);
      if (q[0] === me) onChange(true);
      return () => {
        if (!me.live) return;
        me.live = false;
        const was = q[0] === me;
        q.splice(q.indexOf(me), 1);
        if (was && q[0]) q[0].onChange(true);
      };
    },
  };
}

/** Wednesday 2026-12-09 10:00 New York time. */
const WED_10AM = Date.parse("2026-12-09T15:00:00Z");

/** A clock shared by every page load of one browser. */
function browser(start = WED_10AM, opts: { store?: boolean; gate?: boolean } = {}) {
  let now = start;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let next = 1;
  const sockets: FakeSocket[] = [];
  const store = opts.store === false ? undefined : memoryStore();
  const gate = opts.gate ? memoryLocks() : undefined;
  const page = (random = 0.5) =>
    new StreamClient({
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
      random: () => random,
      store,
      gate,
    });
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      timers.shift();
      now = Math.max(now, t.at);
      t.fn();
    }
    now = until;
  };
  const of = (source: keyof typeof STREAM_URLS) => sockets.filter((s) => s.url === STREAM_URLS[source]);
  return { page, advance, of, store, at: () => now };
}

const krakenTick = (sym: string, at: number) => JSON.stringify({ channel: "ticker", type: "update", data: [{ symbol: sym, last: 1.5, change_pct: 1, timestamp: new Date(at).toISOString() }] });
/** A coin Coinbase does not list: it rides Kraken's socket. */
const KRAKEN_COIN = "XMR-USD";

test("the cooldown grows exponentially from a minute, spread by jitter, and stops at its cap", () => {
  const k = COOLDOWN.kraken;
  assert.equal(k.after, 1, "Kraken cools down from its first refusal");
  assert.equal(cooldownWait("kraken", 0, () => 0.5), 0);
  assert.equal(cooldownWait("kraken", 1, () => 0.5), k.minMs);
  assert.equal(cooldownWait("kraken", 2, () => 0.5), k.minMs * 2);
  assert.equal(cooldownWait("kraken", 3, () => 0.5), k.minMs * 4);
  assert.equal(cooldownWait("kraken", 40, () => 0.5), k.maxMs, "capped");
  assert.equal(cooldownWait("kraken", 1, () => 0), Math.round(k.minMs * (1 - COOLDOWN.jitter)));
  assert.equal(cooldownWait("kraken", 1, () => 1), Math.round(k.minMs * (1 + COOLDOWN.jitter)));
  // Yahoo, Coinbase and Pyth keep their fast in-page retries; the browser-wide cooldown starts where the slow ones do.
  assert.equal(COOLDOWN.default.after, BACKOFF.fastTries);
  assert.equal(cooldownWait("yahoo", BACKOFF.fastTries - 1, () => 0.5), 0);
  assert.equal(cooldownWait("yahoo", BACKOFF.fastTries, () => 0.5), BACKOFF.slowMinMs);
});

test("a refused Kraken handshake pauses Kraken for the whole browser: a reload during the cooldown opens no socket", () => {
  const b = browser();
  const first = b.page();
  first.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  assert.equal(b.of("kraken").length, 1);
  b.of("kraken")[0].refuse();
  const stats = first.stats();
  assert.ok(stats.paused?.kraken, "the client says Kraken is paused");
  assert.equal(stats.paused!.kraken!.why, "refused");
  const line = streamStatusText(stats, b.at());
  assert.ok(line.problems.some((p) => p.startsWith("Live: coins on 15-second updates, stream paused")), line.problems.join(" | "));
  assert.equal(line.problems.some((p) => /Kraken coin stream down/.test(p)), false, "said once, as paused, not also as down");
  // The reader reloads ten seconds later: the new page asks nothing of Kraken.
  b.advance(10_000);
  const reload = b.page();
  reload.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS + 4 * CHECK_MS);
  assert.equal(b.of("kraken").length, 1, "no second handshake during the cooldown");
  assert.equal(reload.streams("coinbase", KRAKEN_COIN), false, "the row is priced by the poll, not counted as streaming");
  assert.equal(reload.stats().paused?.kraken?.why, "refused");
});

test("128 page loads in four minutes make at most three Kraken handshakes while Kraken refuses (at 0, 1 and 3 minutes)", () => {
  const b = browser();
  for (let i = 0; i < 128; i++) {
    const p = b.page(i % 7 / 7);
    p.watch("coinbase", KRAKEN_COIN, () => {});
    b.advance(FLUSH_MS);
    for (const s of b.of("kraken")) if (!s.closed && s.readyState === 0) s.refuse();
    b.advance(1_875 - FLUSH_MS);
  }
  const n = b.of("kraken").length;
  // Before: one per load, 128. Now: the first, one when the one-minute cooldown ends, one after the two-minute one.
  assert.ok(n <= 3, `${n} Kraken handshakes in 128 loads`);
});

test("focus, visible, the button and a wake do not knock on Kraken during its cooldown; the retry comes when it ends", () => {
  const b = browser();
  const p = b.page();
  p.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  b.of("kraken")[0].refuse();
  b.advance(5_000);
  for (const why of ["focus", "visible", "button", "online"] as const) p.reconnectNow(why);
  assert.equal(b.of("kraken").length, 1, "no try on focus, visible, button or online during the cooldown");
  assert.equal(streamStatusText(p.stats(), b.at()).retryable, false, "no Reconnect button for a paused feed");
  const until = p.stats().paused!.kraken!.until!;
  assert.ok(until - b.at() > 50_000, "about a minute to wait");
  b.advance(until - b.at() - 1);
  assert.equal(b.of("kraken").length, 1);
  b.advance(1 + FLUSH_MS);
  assert.equal(b.of("kraken").length, 2, "one try when the cooldown ends");
  // Refused again: the next cooldown is about twice as long.
  b.of("kraken")[1].refuse();
  const again = p.stats().paused!.kraken!.until! - b.at();
  assert.ok(again >= COOLDOWN.kraken.minMs * 2 * (1 - COOLDOWN.jitter), `second cooldown ${again} ms`);
});

test("a cooldown set by another tab is honoured when this tab's own retry comes due", () => {
  const b = browser();
  const a = b.page();
  a.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  b.of("kraken")[0].refuse();
  const untilA = a.stats().paused!.kraken!.until!;
  // Another tab's try at the end of the cooldown was refused too and pushed it out; this tab must not try at untilA.
  b.store!.set("pulse-desk:stream-cooldown:kraken", JSON.stringify({ refusals: 2, until: untilA + 120_000, at: untilA }));
  b.advance(untilA - b.at() + FLUSH_MS + 1_000);
  assert.equal(b.of("kraken").length, 1, "waited for the later cooldown another tab wrote");
  b.advance(120_000);
  assert.equal(b.of("kraken").length, 2);
});

test("repeated fast closes count as refusals even when a price came first", () => {
  const b = browser();
  const p = b.page();
  p.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  for (let i = 0; i < FAST_CLOSES; i++) {
    const s = b.of("kraken").at(-1)!;
    s.open();
    s.push(krakenTick("XMR/USD", b.at()));
    b.advance(1_000);
    s.refuse();
    if (i < FAST_CLOSES - 1) {
      assert.equal(p.stats().paused?.kraken, undefined, `close ${i + 1} alone does not pause`);
      b.advance(BACKOFF.baseMs + FLUSH_MS);
    }
  }
  assert.equal(p.stats().paused?.kraken?.why, "refused", `${FAST_CLOSES} fast closes in a row pause Kraken`);
});

test("a socket that streams prices clears the browser's cooldown record", () => {
  const b = browser();
  const p = b.page();
  p.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  b.of("kraken")[0].refuse();
  assert.ok(b.store!.get("pulse-desk:stream-cooldown:kraken"));
  b.advance(COOLDOWN.kraken.minMs * (1 + COOLDOWN.jitter) + FLUSH_MS);
  assert.equal(b.of("kraken").length, 2, "tried again when the cooldown ended");
  const s = b.of("kraken").at(-1)!;
  s.open();
  s.push(krakenTick("XMR/USD", b.at()));
  b.advance(15_000);
  s.push(krakenTick("XMR/USD", b.at()));
  assert.equal(b.store!.get("pulse-desk:stream-cooldown:kraken"), null, "record cleared once Kraken serves again");
  assert.equal(p.stats().paused?.kraken, undefined);
});

test("refusals while the browser is offline start no cooldown: the network coming back reconnects Kraken at once", () => {
  const b = browser();
  const p = b.page();
  p.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  b.of("kraken")[0].open();
  p.setOnline(false);
  b.of("kraken")[0].refuse();
  for (let t = 0; t < 10 * 60_000; t += 1_000) {
    const s = b.of("kraken").at(-1)!;
    if (!s.closed && s.readyState === 0) s.refuse();
    b.advance(1_000);
  }
  assert.equal(p.stats().paused?.kraken, undefined, "offline is not a refusal");
  const n = b.of("kraken").length;
  p.setOnline(true);
  assert.equal(b.of("kraken").length, n + 1);
});

test("Yahoo keeps its fast retries in a page, and a reload after they are used up waits out the slow schedule", () => {
  const b = browser();
  const p = b.page();
  p.watch("yahoo", "AAPL", () => {});
  b.advance(FLUSH_MS);
  for (let i = 0; i < BACKOFF.fastTries; i++) {
    const n = b.of("yahoo").length;
    b.of("yahoo").at(-1)!.refuse();
    if (i < BACKOFF.fastTries - 1) {
      assert.equal(p.stats().paused?.yahoo, undefined, `refusal ${i + 1}: no browser-wide pause yet`);
      while (b.of("yahoo").length === n) b.advance(500);
    }
  }
  assert.equal(p.stats().paused?.yahoo?.why, "refused");
  const reload = b.page();
  reload.watch("yahoo", "AAPL", () => {});
  const n = b.of("yahoo").length;
  b.advance(FLUSH_MS + 10_000);
  assert.equal(b.of("yahoo").length, n, "the reload does not start the fast tries again");
});

test("one Kraken socket per browser: a second tab waits for the first, shows the poll, and takes over when the first is hidden", () => {
  const b = browser(WED_10AM, { gate: true });
  const tabA = b.page();
  const tabB = b.page();
  tabA.watch("coinbase", KRAKEN_COIN, () => {});
  tabB.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  assert.equal(b.of("kraken").length, 1, "one socket for two tabs");
  b.of("kraken")[0].open();
  assert.equal(tabA.stats().paused?.kraken, undefined);
  assert.equal(tabB.stats().paused?.kraken?.why, "other tab");
  assert.equal(tabB.streams("coinbase", KRAKEN_COIN), false);
  const line = streamStatusText(tabB.stats(), b.at());
  assert.ok(line.notes?.some((x) => /another tab/.test(x)), JSON.stringify(line));
  assert.equal(line.problems.length, 0, "another tab holding the stream is not a fault");
  // Tab A is hidden: its sockets close and the lock passes to tab B.
  tabA.pause();
  b.advance(FLUSH_MS);
  assert.equal(b.of("kraken").length, 2);
  assert.equal(b.of("kraken")[0].closed, true);
  assert.equal(b.of("kraken").filter((s) => !s.closed).length, 1, "still one open socket");
  b.of("kraken")[1].open();
  assert.equal(tabB.stats().paused?.kraken, undefined);
  // Tab A comes back: it waits behind tab B.
  tabA.resume();
  b.advance(FLUSH_MS);
  assert.equal(b.of("kraken").filter((s) => !s.closed).length, 1);
  assert.equal(tabA.stats().paused?.kraken?.why, "other tab");
});

test("a page with no browser store still backs off Kraken within itself", () => {
  const b = browser(WED_10AM, { store: false });
  const p = b.page();
  p.watch("coinbase", KRAKEN_COIN, () => {});
  b.advance(FLUSH_MS);
  b.of("kraken")[0].refuse();
  b.advance(30_000);
  assert.equal(b.of("kraken").length, 1);
  assert.equal(p.stats().paused?.kraken?.why, "refused");
});

test("a store that throws (storage blocked) is ignored, not fatal", () => {
  const throwing: StreamStore = { get: () => { throw new Error("blocked"); }, set: () => { throw new Error("blocked"); }, remove: () => { throw new Error("blocked"); } };
  const timers: Array<() => void> = [];
  const p = new StreamClient({ open: () => new FakeSocket(STREAM_URLS.kraken), setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: () => {}, now: () => 0, store: throwing });
  p.watch("coinbase", KRAKEN_COIN, () => {});
  assert.doesNotThrow(() => timers.shift()!());
});

test("draining every timer with a frozen clock still empties the queue with a store and a lock (every-stock.test)", () => {
  const timers: Array<() => void> = [];
  const p = new StreamClient({
    open: () => ({ readyState: 1, send: () => {}, close() {}, onopen: null, onmessage: null, onclose: null }),
    setTimer: (fn) => (timers.push(fn), timers.length),
    clearTimer: () => {},
    now: () => 0,
    store: memoryStore(),
    gate: memoryLocks(),
  });
  p.watch("yahoo", "AAPL", () => {});
  p.watch("coinbase", KRAKEN_COIN, () => {});
  let ran = 0;
  while (timers.length && ran < 1_000) {
    timers.shift()!();
    ran++;
  }
  assert.ok(ran < 1_000, `the timer queue empties (${ran} timers ran)`);
});
