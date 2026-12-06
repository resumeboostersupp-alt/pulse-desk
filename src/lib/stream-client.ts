// One shared price stream per browser tab: a single Yahoo socket for stocks, funds, futures, currencies and indexes,
// and a single Coinbase socket for coins, whatever number of rows on the page show prices. Rows ask for a symbol only
// while they are on screen (use-stream-price.ts watches them with an IntersectionObserver); the client subscribes when
// the first row asks and unsubscribes when the last one leaves, batching changes every 250 ms. A dropped socket is
// retried with a growing wait (afterClose in live-hub.ts) and everything wanted is subscribed again on reconnect. A
// feed that keeps failing is left alone; its rows keep the page's own polled price and show its age.
//
// The socket factory and timers are injected so the manager is tested without a network (stream-client.test.ts).

import { readFrame } from "./live-feed.ts";
import { afterClose, readCoinbaseFrame, type SocketHealth } from "./live-hub.ts";
import { countLive, diffSubscriptions, newerQuote, subscriptionFrames, SubscriptionBook, type FeedState, type StreamQuote, type StreamSource, type StreamStats } from "./stream-hub.ts";

export const STREAM_URLS: Record<StreamSource, string> = {
  yahoo: "wss://streamer.finance.yahoo.com/?version=2",
  coinbase: "wss://ws-feed.exchange.coinbase.com",
};

/** The part of a WebSocket the client uses. */
export type SocketLike = {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror?: ((ev: unknown) => void) | null;
};

export type ClientDeps = {
  open: (url: string) => SocketLike;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  now: () => number;
};

const OPEN = 1;
/** Changes to the wanted set are sent together after this wait. */
export const FLUSH_MS = 250;
/** A socket with nothing wanted is closed after this wait, so a quick tab switch does not reconnect. */
export const IDLE_CLOSE_MS = 10_000;
/** A socket that stayed open this long before closing was not refused, even if its markets were quiet. */
const SERVED_AFTER_MS = 30_000;

type Feed = {
  source: StreamSource;
  ws: SocketLike | null;
  state: FeedState;
  sent: Set<string>;
  health: SocketHealth;
  retry: unknown;
  flush: unknown;
  idle: unknown;
  openedAt: number;
  gotData: boolean;
};

type Listener = (quote: StreamQuote) => void;

export class StreamClient {
  private book = new SubscriptionBook();
  private quotes = new Map<string, StreamQuote>();
  private listeners = new Map<string, Set<Listener>>();
  private statsListeners = new Set<() => void>();
  private feeds: Record<StreamSource, Feed>;
  private paused = false;
  private deps: ClientDeps;

  constructor(deps: ClientDeps) {
    this.deps = deps;
    const feed = (source: StreamSource): Feed => ({ source, ws: null, state: "idle", sent: new Set(), health: { failures: 0, gaveUp: false }, retry: null, flush: null, idle: null, openedAt: 0, gotData: false });
    this.feeds = { yahoo: feed("yahoo"), coinbase: feed("coinbase") };
  }

  private qkey(source: StreamSource, id: string) {
    return `${source}|${id}`;
  }

  /** Starts watching one symbol; returns the stop function. The listener gets every newer tick for it. */
  watch(source: StreamSource, id: string, listener: Listener): () => void {
    const k = this.qkey(source, id);
    let set = this.listeners.get(k);
    if (!set) this.listeners.set(k, (set = new Set()));
    set.add(listener);
    this.book.add(source, id);
    this.schedule(source);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      set!.delete(listener);
      if (!set!.size) this.listeners.delete(k);
      this.book.remove(source, id);
      this.schedule(source);
    };
  }

  latest(source: StreamSource, id: string): StreamQuote | null {
    return this.quotes.get(this.qkey(source, id)) ?? null;
  }

  wanted(source: StreamSource): string[] {
    return this.book.wanted(source);
  }

  /** What each socket has been told to carry (for tests and the status line). */
  sent(source: StreamSource): string[] {
    return [...this.feeds[source].sent].sort();
  }

  feedState(source: StreamSource): FeedState {
    return this.feeds[source].state;
  }

  stats(): StreamStats {
    const wanted = { yahoo: new Set(this.book.wanted("yahoo")), coinbase: new Set(this.book.wanted("coinbase")) };
    const live = countLive(this.quotes.values(), wanted, this.deps.now());
    return { ...live, wantedStocks: wanted.yahoo.size, wantedCoins: wanted.coinbase.size, feeds: { yahoo: this.feeds.yahoo.state, coinbase: this.feeds.coinbase.state } };
  }

  onStats(fn: () => void): () => void {
    this.statsListeners.add(fn);
    return () => this.statsListeners.delete(fn);
  }

  private emitStats() {
    for (const fn of this.statsListeners) fn();
  }

  /** Closes every socket while the tab is hidden; resume() reopens what is still wanted. */
  pause() {
    if (this.paused) return;
    this.paused = true;
    for (const feed of Object.values(this.feeds)) this.shut(feed, "idle");
    this.emitStats();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    for (const source of ["yahoo", "coinbase"] as const) {
      // A feed given up on gets a fresh start when the tab comes back.
      this.feeds[source].health = { failures: 0, gaveUp: false };
      this.schedule(source);
    }
  }

  private schedule(source: StreamSource) {
    const feed = this.feeds[source];
    if (feed.flush != null) return;
    feed.flush = this.deps.setTimer(() => {
      feed.flush = null;
      this.sync(source);
    }, FLUSH_MS);
  }

  /** Brings the socket in line with what is wanted: open it, send the difference, or close it once idle. */
  sync(source: StreamSource) {
    const feed = this.feeds[source];
    const wanted = this.book.wanted(source);
    if (this.paused) return;
    if (!wanted.length) {
      if (feed.ws && feed.idle == null) {
        feed.idle = this.deps.setTimer(() => {
          feed.idle = null;
          if (!this.book.wanted(source).length) this.shut(feed, "idle");
          this.emitStats();
        }, IDLE_CLOSE_MS);
      }
      // Nothing is wanted: tell the socket to drop what it carries.
      if (feed.ws && feed.ws.readyState === OPEN) this.sendDiff(feed, []);
      return;
    }
    if (feed.idle != null) {
      this.deps.clearTimer(feed.idle);
      feed.idle = null;
    }
    if (!feed.ws) {
      if (feed.health.gaveUp || feed.retry != null) return;
      this.connect(feed);
      return;
    }
    if (feed.ws.readyState === OPEN) this.sendDiff(feed, wanted);
  }

  private sendDiff(feed: Feed, wanted: string[]) {
    const change = diffSubscriptions(feed.sent, wanted);
    if (!change.add.length && !change.drop.length) return;
    for (const frame of subscriptionFrames(feed.source, change)) feed.ws!.send(frame);
    for (const id of change.drop) feed.sent.delete(id);
    for (const id of change.add) feed.sent.add(id);
  }

  private setState(feed: Feed, state: FeedState) {
    if (feed.state === state) return;
    feed.state = state;
    this.emitStats();
  }

  private shut(feed: Feed, state: FeedState) {
    if (feed.retry != null) this.deps.clearTimer(feed.retry);
    if (feed.idle != null) this.deps.clearTimer(feed.idle);
    feed.retry = null;
    feed.idle = null;
    const ws = feed.ws;
    feed.ws = null;
    feed.sent.clear();
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      ws.onopen = null;
      try {
        ws.close();
      } catch {
        // Already closed.
      }
    }
    this.setState(feed, state);
  }

  private connect(feed: Feed) {
    let ws: SocketLike;
    feed.sent.clear();
    feed.gotData = false;
    feed.openedAt = 0;
    try {
      ws = this.deps.open(STREAM_URLS[feed.source]);
    } catch {
      this.closed(feed);
      return;
    }
    feed.ws = ws;
    this.setState(feed, "connecting");
    ws.onopen = () => {
      feed.openedAt = this.deps.now();
      this.setState(feed, "up");
      this.sendDiff(feed, this.book.wanted(feed.source));
    };
    ws.onmessage = (ev) => {
      if (this.take(feed.source, String(ev.data))) feed.gotData = true;
    };
    ws.onclose = () => {
      if (feed.ws !== ws) return;
      feed.ws = null;
      this.closed(feed);
    };
  }

  private closed(feed: Feed) {
    feed.sent.clear();
    const served = feed.gotData || (feed.openedAt > 0 && this.deps.now() - feed.openedAt >= SERVED_AFTER_MS);
    const next = afterClose(feed.health, { byUs: false, gotData: served });
    feed.health = next.health;
    if (next.retryInMs == null) {
      this.setState(feed, "gave up");
      return;
    }
    this.setState(feed, "down");
    feed.retry = this.deps.setTimer(() => {
      feed.retry = null;
      if (this.book.wanted(feed.source).length && !this.paused) this.connect(feed);
      else this.setState(feed, "idle");
    }, next.retryInMs);
  }

  /** Reads one frame; returns true when it carried a usable price. */
  take(source: StreamSource, data: string): boolean {
    const now = this.deps.now();
    let quote: StreamQuote | null = null;
    if (source === "yahoo") {
      const t = readFrame(data);
      if (t) quote = { id: t.id, source, price: t.price, asOf: t.time, receivedAt: now, session: t.session, change: t.changePercent != null ? t.changePercent / 100 : null };
    } else {
      const t = readCoinbaseFrame(data);
      // A coin tick with no trade time is not used: it could never be shown as live honestly.
      if (t && t.time != null) quote = { id: t.id, source, price: t.price, asOf: t.time, receivedAt: now, session: null, change: t.open24h ? t.price / t.open24h - 1 : null };
    }
    if (!quote) return false;
    const k = this.qkey(source, quote.id);
    const kept = newerQuote(this.quotes.get(k), quote);
    this.quotes.set(k, kept);
    if (kept === quote) for (const fn of this.listeners.get(k) ?? []) fn(quote);
    return true;
  }
}

let shared: StreamClient | null = null;

/** The tab's one client, created on first use in the browser; null on the server. */
export function sharedStreamClient(): StreamClient | null {
  if (typeof window === "undefined" || typeof WebSocket === "undefined") return null;
  if (shared) return shared;
  const client = new StreamClient({
    open: (url) => new WebSocket(url) as unknown as SocketLike,
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (h) => window.clearTimeout(h as number),
    now: () => Date.now(),
  });
  // Sockets close after the tab has been hidden for 15 seconds and reopen when it is shown.
  let hideTimer = 0;
  document.addEventListener("visibilitychange", () => {
    window.clearTimeout(hideTimer);
    if (document.visibilityState === "hidden") hideTimer = window.setTimeout(() => client.pause(), 15_000);
    else client.resume();
  });
  shared = client;
  return client;
}
