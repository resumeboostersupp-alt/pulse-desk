// One shared price stream per browser tab, whatever number of rows and pages show prices: Yahoo sockets for stocks,
// funds, futures, currencies and indexes (200 symbols a socket; a second socket opens only when the first is full, at
// most seven, see FEED_LIMITS) and a single Coinbase socket for every coin. Rows ask for a symbol only while they are on
// screen (use-stream-price.ts watches them with an IntersectionObserver); wide lists (useLivePrices) ask for their
// whole list. The client subscribes when the first watcher asks and unsubscribes when the last one leaves, batching
// changes every 250 ms. A dropped socket is retried with a growing wait (afterClose in live-hub.ts) and everything it
// carried is subscribed again on reconnect. A socket that keeps failing is left alone; its rows keep the page's own
// polled price and show its age. Symbols past every socket's room are reported as overflow and priced by the poll.
//
// The socket factory and timers are injected so the manager is tested without a network (stream-client.test.ts).

import { readFrame } from "./live-feed.ts";
import { afterClose, readCoinbaseFrame, type SocketHealth } from "./live-hub.ts";
import { isKrakenCoin, isPolledCoin } from "./market-lists.ts";
import { DELAY_SOURCES, addTick, emptyHist, summarise, type DelayHist, type DelaySource, type DelaySummary } from "./stream-delay.ts";
import { PYTH_STREAM_URL, pythCoinIdFor, pythIdFor, pythSubscriptionFrames, readPythMessage } from "./pyth-feeds.ts";

/** How a Coinbase coin is written in the Pyth book (a Yahoo id is written as is). */
const COIN_ENTRY = "c:";
import { countLive, diffSubscriptions, readKrakenFrame, FEED_LIMITS, feedStateOf, newerQuote, planLanes, subscriptionFrames, SubscriptionBook, type FeedState, type StreamQuote, type StreamSource, type StreamStats } from "./stream-hub.ts";

export const STREAM_URLS: Record<StreamSource, string> = {
  yahoo: "wss://streamer.finance.yahoo.com/?version=2",
  coinbase: "wss://ws-feed.exchange.coinbase.com",
  pyth: PYTH_STREAM_URL,
  kraken: "wss://ws.kraken.com/v2",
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
  open: (url: string, protocols?: string[]) => SocketLike;
  /**
   * The socket protocols that carry a feed's sign-in, or null when the feed cannot sign in (no key on the site). Only
   * Pyth asks: its short-lived token comes from the site's server, never the key itself. Without this, Pyth stays off.
   */
  auth?: (source: StreamSource) => Promise<{ protocols: string[]; feeds: readonly number[] | null } | null>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  now: () => number;
  /** Per-feed socket limits; FEED_LIMITS when not given (tests pass small numbers). */
  limits?: Partial<Record<StreamSource, { perSocket: number; maxSockets: number }>>;
};

const OPEN = 1;
/** Changes to the wanted set are sent together after this wait. */
export const FLUSH_MS = 250;
/** A socket with nothing wanted is closed after this wait, so a quick tab switch does not reconnect. */
export const IDLE_CLOSE_MS = 10_000;
/** A socket that stayed open this long before closing was not refused, even if its markets were quiet. */
const SERVED_AFTER_MS = 30_000;

/** One socket of a feed and the symbols assigned to it. */
type Lane = {
  ws: SocketLike | null;
  state: FeedState;
  /** Symbols this socket should carry. */
  ids: string[];
  /** Symbols this socket has been told to carry. */
  sent: Set<string>;
  health: SocketHealth;
  retry: unknown;
  openedAt: number;
  gotData: boolean;
};

type Feed = {
  source: StreamSource;
  lanes: Lane[];
  overflow: string[];
  flush: unknown;
  idle: unknown;
};

type Listener = (quote: StreamQuote) => void;

const newLane = (): Lane => ({ ws: null, state: "idle", ids: [], sent: new Set(), health: { failures: 0, gaveUp: false }, retry: null, openedAt: 0, gotData: false });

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
    const feed = (source: StreamSource): Feed => ({ source, lanes: [], overflow: [], flush: null, idle: null });
    this.feeds = { yahoo: feed("yahoo"), coinbase: feed("coinbase"), pyth: feed("pyth"), kraken: feed("kraken") };
  }

  /** The previous-close base last sent by Yahoo for a symbol, so a Pyth tick can carry a day change too. */
  private bases = new Map<string, number>();
  /** The Pyth feeds the site's plan may read, once the first sign-in told us; null until then (or when not known). */
  private pythAllowed: ReadonlySet<number> | null = null;

  /** A Pyth book entry: a Yahoo id as is, a Coinbase coin as "c:BTC-USD". */
  private pythFeed(entry: string): number | null {
    const f = entry.startsWith(COIN_ENTRY) ? pythCoinIdFor(entry.slice(COIN_ENTRY.length)) : pythIdFor(entry);
    return f != null && (this.pythAllowed == null || this.pythAllowed.has(f)) ? f : null;
  }

  private limits(source: StreamSource) {
    return this.deps.limits?.[source] ?? FEED_LIMITS[source];
  }

  private qkey(source: StreamSource, id: string) {
    return `${source}|${id}`;
  }

  /** Starts watching one symbol; returns the stop function. The listener gets every newer tick for it. */
  watch(source: StreamSource, id: string, listener: Listener): () => void {
    // A coin read from Kraken has no Coinbase product: it rides Kraken's own public socket instead, and its ticks are
    // delivered under the coin's usual key so every row and page reads it the same way.
    // A coin priced by a further exchange's poll (venue-coins.ts) has no product on any socket here: nothing is
    // subscribed (asking Coinbase's socket for a product it does not have would be answered with an error).
    if (source === "coinbase" && isPolledCoin(id)) return () => undefined;
    const via: StreamSource = source === "coinbase" && isKrakenCoin(id) ? "kraken" : source;
    const k = this.qkey(source, id);
    let set = this.listeners.get(k);
    if (!set) this.listeners.set(k, (set = new Set()));
    set.add(listener);
    this.book.add(via, id);
    this.schedule(via);
    // A Yahoo symbol or Coinbase coin Pyth carries (the same instrument) is asked of Pyth too, when Pyth can sign in.
    const entry = source === "coinbase" ? COIN_ENTRY + id : id;
    const backed = via !== "kraken" && this.deps.auth != null && (source === "yahoo" ? pythIdFor(id) != null : source === "coinbase" && pythCoinIdFor(id) != null);
    if (backed) {
      this.book.add("pyth", entry);
      this.schedule("pyth");
    }
    let done = false;
    return () => {
      if (done) return;
      done = true;
      set!.delete(listener);
      if (!set!.size && this.listeners.get(k) === set) this.listeners.delete(k);
      this.book.remove(via, id);
      this.schedule(via);
      if (backed) {
        this.book.remove("pyth", entry);
        this.schedule("pyth");
      }
    };
  }

  /** Watches many symbols with one listener; returns one stop function for all of them. */
  watchMany(source: StreamSource, ids: readonly string[], listener: Listener): () => void {
    const stops = [...new Set(ids.filter(Boolean))].map((id) => this.watch(source, id, listener));
    return () => {
      for (const stop of stops) stop();
    };
  }

  latest(source: StreamSource, id: string): StreamQuote | null {
    return this.quotes.get(this.qkey(source, id)) ?? null;
  }

  wanted(source: StreamSource): string[] {
    return this.book.wanted(source);
  }

  /** How many watchers (rows, lists) want one symbol. */
  watchers(source: StreamSource, id: string): number {
    return this.book.watchers(source, id);
  }

  /** What the feed's sockets have been told to carry, all together (for tests and the status line). */
  sent(source: StreamSource): string[] {
    return [...new Set(this.feeds[source].lanes.flatMap((l) => [...l.sent]))].sort();
  }

  /** What each socket of the feed has been told to carry. */
  sentBySocket(source: StreamSource): string[][] {
    return this.feeds[source].lanes.map((l) => [...l.sent].sort());
  }

  /** Symbols wanted past every socket's room; the page's own poll prices them. */
  overflow(source: StreamSource): string[] {
    return this.feeds[source].overflow.slice();
  }

  /**
   * Which wanted symbols get a socket first when more are wanted than the sockets carry: `ids` in order (the board's
   * active tab, its rows on screen first). Symbols wanted but not listed (a price elsewhere on the page) go before all
   * of them, in the order they were asked for. Only the difference is re-subscribed: a symbol keeps its socket unless
   * one ahead of it needs the room (planLanes). An empty list goes back to first-asked order.
   */
  setPriority(source: StreamSource, ids: readonly string[]) {
    const next = new Map<string, number>();
    ids.forEach((id, i) => {
      if (id && !next.has(id)) next.set(id, i);
    });
    const cur = this.priority[source];
    if (cur.size === next.size && [...next].every(([id, i]) => cur.get(id) === i)) return;
    this.priority[source] = next;
    this.schedule(source);
  }

  private priority: Record<StreamSource, Map<string, number>> = { yahoo: new Map(), coinbase: new Map(), pyth: new Map(), kraken: new Map() };

  /** The wanted symbols in the order they claim socket room: unlisted first (as asked), then by setPriority's order. */
  private ordered(source: StreamSource): string[] {
    const wanted = this.book.wantedInOrder(source);
    const rank = this.priority[source];
    if (!rank.size) return wanted;
    return wanted.map((id, i) => ({ id, i, r: rank.get(id) ?? -1 })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.id);
  }

  /** Every symbol that rides a socket open or still trying (not overflow, not a socket given up on). */
  streamingSet(source: StreamSource): Set<string> {
    const out = new Set<string>();
    // Kraken-only coins are asked for as coins, so they count on the coin side.
    const feeds = source === "coinbase" ? [this.feeds.coinbase, this.feeds.kraken] : [this.feeds[source]];
    for (const feed of feeds) for (const lane of feed.lanes) if (lane.state !== "gave up") for (const id of lane.ids) out.add(id);
    return out;
  }

  /** True when the symbol rides a socket that is open or still trying (not overflow, not a socket given up on). */
  streams(source: StreamSource, id: string): boolean {
    if (source === "coinbase" && isPolledCoin(id)) return false;
    const via: StreamSource = source === "coinbase" && isKrakenCoin(id) ? "kraken" : source;
    const lane = this.feeds[via].lanes.find((l) => l.ids.includes(id));
    return lane != null && lane.state !== "gave up";
  }

  feedState(source: StreamSource): FeedState {
    return feedStateOf(this.feeds[source].lanes.map((l) => l.state));
  }

  socketStates(source: StreamSource): FeedState[] {
    return this.feeds[source].lanes.map((l) => l.state);
  }

  stats(): StreamStats {
    const wanted = { yahoo: new Set(this.book.wanted("yahoo")), coinbase: new Set([...this.book.wanted("coinbase"), ...this.book.wanted("kraken")]) };
    // A Pyth tick counts on the side of the symbol it backs: held under "coinbase|" it is a coin.
    const held = [...this.quotes].map(([k, q]) => (q.source === "pyth" && k.startsWith("coinbase|") ? { ...q, source: "coinbase" as const } : q));
    const live = countLive(held, wanted, this.deps.now());
    return {
      ...live,
      wantedStocks: wanted.yahoo.size,
      wantedCoins: wanted.coinbase.size,
      feeds: { yahoo: this.feedState("yahoo"), coinbase: this.feedState("coinbase"), pyth: this.feedState("pyth"), kraken: this.feedState("kraken") },
      sockets: { yahoo: this.socketStates("yahoo"), coinbase: this.socketStates("coinbase"), pyth: this.socketStates("pyth"), kraken: this.socketStates("kraken") },
      overflow: { yahoo: this.feeds.yahoo.overflow.length, coinbase: this.feeds.coinbase.overflow.length, pyth: 0, kraken: this.feeds.kraken.overflow.length },
    };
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
    for (const feed of Object.values(this.feeds)) {
      if (feed.idle != null) this.deps.clearTimer(feed.idle);
      feed.idle = null;
      for (const lane of feed.lanes) this.shut(lane, "idle");
      feed.lanes = [];
      feed.overflow = [];
    }
    this.emitStats();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    // Sockets given up on get a fresh start when the tab comes back (pause dropped them).
    for (const source of ["yahoo", "coinbase", "pyth", "kraken"] as const) this.schedule(source);
  }

  private schedule(source: StreamSource) {
    const feed = this.feeds[source];
    if (feed.flush != null) return;
    feed.flush = this.deps.setTimer(() => {
      feed.flush = null;
      this.sync(source);
    }, FLUSH_MS);
  }

  /** Brings the sockets in line with what is wanted: open them, send the difference, or close them once idle. */
  sync(source: StreamSource) {
    const feed = this.feeds[source];
    if (this.paused) return;
    const wanted = this.ordered(source);
    if (!wanted.length) {
      feed.overflow = [];
      if (feed.lanes.length && feed.idle == null) {
        feed.idle = this.deps.setTimer(() => {
          feed.idle = null;
          if (!this.book.wanted(source).length) {
            for (const lane of feed.lanes) this.shut(lane, "idle");
            feed.lanes = [];
          }
          this.emitStats();
        }, IDLE_CLOSE_MS);
      }
      // Nothing is wanted: tell each socket to drop what it carries.
      for (const lane of feed.lanes) {
        lane.ids = [];
        if (lane.ws && lane.ws.readyState === OPEN) this.sendDiff(feed, lane, []);
      }
      this.emitStats();
      return;
    }
    if (feed.idle != null) {
      this.deps.clearTimer(feed.idle);
      feed.idle = null;
    }
    const { perSocket, maxSockets } = this.limits(source);
    const plan = planLanes(feed.lanes.map((l) => l.ids), wanted, perSocket, maxSockets);
    // Sockets past the plan's end are no longer needed.
    for (const lane of feed.lanes.slice(plan.lanes.length)) this.shut(lane, "idle");
    feed.lanes = plan.lanes.map((ids, i) => {
      const lane = feed.lanes[i] ?? newLane();
      lane.ids = ids;
      return lane;
    });
    feed.overflow = plan.overflow;
    feed.lanes.forEach((lane, i) => {
      // The first socket stays open while anything is wanted; another socket left empty is closed.
      if (!lane.ids.length) {
        if (i > 0) this.shut(lane, "idle");
        else if (lane.ws && lane.ws.readyState === OPEN) this.sendDiff(feed, lane, []);
        return;
      }
      if (!lane.ws) {
        if (lane.health.gaveUp || lane.retry != null) return;
        // Pyth: once the plan is known, no socket unless a wanted symbol is covered by it.
        if (feed.source === "pyth" && this.pythAllowed && !lane.ids.some((id) => this.pythFeed(id) != null)) return;
        this.connect(feed, lane);
        return;
      }
      if (lane.ws.readyState === OPEN) this.sendDiff(feed, lane, lane.ids);
    });
    this.emitStats();
  }

  private sendDiff(feed: Feed, lane: Lane, wanted: string[]) {
    if (feed.source === "pyth") {
      // Pyth takes the whole list in one subscription, replaced when the list of covered symbols changes.
      const covered = wanted.filter((id) => this.pythFeed(id) != null);
      const change = diffSubscriptions(lane.sent, covered);
      if (!change.add.length && !change.drop.length) return;
      const ids = covered.map((id) => this.pythFeed(id)!);
      for (const frame of pythSubscriptionFrames(ids, lane.sent.size > 0)) lane.ws!.send(frame);
      lane.sent = new Set(covered);
      return;
    }
    const change = diffSubscriptions(lane.sent, wanted);
    if (!change.add.length && !change.drop.length) return;
    for (const frame of subscriptionFrames(feed.source, change)) lane.ws!.send(frame);
    for (const id of change.drop) lane.sent.delete(id);
    for (const id of change.add) lane.sent.add(id);
  }

  private setState(lane: Lane, state: FeedState) {
    if (lane.state === state) return;
    lane.state = state;
    this.emitStats();
  }

  private shut(lane: Lane, state: FeedState) {
    if (lane.retry != null) this.deps.clearTimer(lane.retry);
    lane.retry = null;
    const ws = lane.ws;
    lane.ws = null;
    lane.sent.clear();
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
    this.setState(lane, state);
  }

  private connect(feed: Feed, lane: Lane) {
    lane.sent.clear();
    lane.gotData = false;
    lane.openedAt = 0;
    if (feed.source !== "pyth") {
      this.openLane(feed, lane);
      return;
    }
    // Pyth signs in with a token from the site's server first. No token (no key, or the server refused): left off.
    const auth = this.deps.auth;
    if (!auth) return;
    this.setState(lane, "connecting");
    const pending = {};
    lane.retry = pending;
    auth("pyth").then(
      (signIn) => {
        if (lane.retry !== pending) return;
        lane.retry = null;
        if (!signIn) return this.setState(lane, "gave up");
        if (signIn.feeds) this.pythAllowed = new Set(signIn.feeds);
        // Nothing wanted that the plan covers: no socket at all.
        if (this.paused || !feed.lanes.includes(lane) || !lane.ids.some((id) => this.pythFeed(id) != null)) return this.setState(lane, "idle");
        this.openLane(feed, lane, signIn.protocols);
      },
      () => {
        if (lane.retry !== pending) return;
        lane.retry = null;
        this.closed(feed, lane);
      },
    );
  }

  private openLane(feed: Feed, lane: Lane, protocols?: string[]) {
    let ws: SocketLike;
    try {
      ws = protocols ? this.deps.open(STREAM_URLS[feed.source], protocols) : this.deps.open(STREAM_URLS[feed.source]);
    } catch {
      this.closed(feed, lane);
      return;
    }
    lane.ws = ws;
    this.setState(lane, "connecting");
    ws.onopen = () => {
      lane.openedAt = this.deps.now();
      this.setState(lane, "up");
      this.sendDiff(feed, lane, lane.ids);
    };
    ws.onmessage = (ev) => {
      if (this.take(feed.source, String(ev.data))) lane.gotData = true;
    };
    ws.onclose = () => {
      if (lane.ws !== ws) return;
      lane.ws = null;
      this.closed(feed, lane);
    };
  }

  private closed(feed: Feed, lane: Lane) {
    lane.sent.clear();
    const served = lane.gotData || (lane.openedAt > 0 && this.deps.now() - lane.openedAt >= SERVED_AFTER_MS);
    const next = afterClose(lane.health, { byUs: false, gotData: served });
    lane.health = next.health;
    if (next.retryInMs == null) {
      this.setState(lane, "gave up");
      return;
    }
    this.setState(lane, "down");
    lane.retry = this.deps.setTimer(() => {
      lane.retry = null;
      if (feed.lanes.includes(lane) && lane.ids.length && !this.paused) this.connect(feed, lane);
      else this.setState(lane, "idle");
    }, next.retryInMs);
  }

  /** Reads one frame; returns true when it carried a usable price. */
  take(source: StreamSource, data: string): boolean {
    const now = this.deps.now();
    if (source === "pyth") return this.takePyth(data, now);
    if (source === "kraken") {
      const ticks = readKrakenFrame(data);
      for (const t of ticks) this.deliver(this.qkey("coinbase", t.id), { id: t.id, source: "kraken", price: t.price, asOf: t.time, receivedAt: now, session: null, change: t.change });
      return ticks.length > 0;
    }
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
    if (quote.change != null && quote.change > -0.999) {
      // Yahoo's previous close, or Coinbase's price 24 hours ago, so a Pyth tick can carry the same change.
      const base = quote.price / (1 + quote.change);
      if (Number.isFinite(base) && base > 0) this.bases.set(source === "coinbase" ? COIN_ENTRY + quote.id : quote.id, base);
    }
    this.deliver(this.qkey(source, quote.id), quote);
    return true;
  }

  /** Tick-to-screen delay per source since this page opened (stream-delay.ts). */
  delays: Record<DelaySource, DelayHist> = { pyth: emptyHist(), yahoo: emptyHist(), coinbase: emptyHist(), kraken: emptyHist() };
  delaySummary(): DelaySummary[] {
    return DELAY_SOURCES.map((s) => summarise(s, this.delays[s]));
  }
  /** Starts the delay counts again (after a report); the time of the last tick is kept so a gap is still seen. */
  resetDelays(): void {
    for (const s of DELAY_SOURCES) this.delays[s] = { ...emptyHist(), lastAt: this.delays[s].lastAt };
  }

  private deliver(k: string, quote: StreamQuote) {
    addTick(this.delays[quote.source], quote.asOf, quote.receivedAt);
    const kept = newerQuote(this.quotes.get(k), quote);
    this.quotes.set(k, kept);
    if (kept === quote) for (const fn of [...(this.listeners.get(k) ?? [])]) fn(quote);
  }

  /**
   * A Pyth message: each feed's tick goes to the Yahoo symbols or Coinbase coins it backs, under their own key, marked
   * as from Pyth.
   */
  private takePyth(data: string, now: number): boolean {
    const ticks = readPythMessage(data);
    if (!ticks.length) return false;
    const byFeed = new Map<number, string[]>();
    for (const entry of this.book.wanted("pyth")) {
      const f = this.pythFeed(entry);
      if (f != null) byFeed.set(f, [...(byFeed.get(f) ?? []), entry]);
    }
    let used = false;
    for (const t of ticks) {
      for (const entry of byFeed.get(t.feedId) ?? []) {
        const coin = entry.startsWith(COIN_ENTRY);
        const id = coin ? entry.slice(COIN_ENTRY.length) : entry;
        const base = this.bases.get(entry);
        // Coins have no market session.
        const quote: StreamQuote = { id, source: "pyth", price: t.price, asOf: t.asOf, receivedAt: now, session: coin ? null : t.session, change: base ? t.price / base - 1 : null };
        this.deliver(this.qkey(coin ? "coinbase" : "yahoo", id), quote);
        used = true;
      }
    }
    return used;
  }
}

let shared: StreamClient | null = null;

/** The tab's one client, created on first use in the browser; null on the server. */
export function sharedStreamClient(): StreamClient | null {
  if (typeof window === "undefined" || typeof WebSocket === "undefined") return null;
  if (shared) return shared;
  const client = new StreamClient({
    open: (url, protocols) => (protocols ? new WebSocket(url, protocols) : new WebSocket(url)) as unknown as SocketLike,
    // Pyth signs in with ["pyth-lazer-auth", token]; the token comes from the site's server (api/pyth-token).
    auth: async () => {
      try {
        const res = await fetch("/api/pyth-token", { cache: "no-store", credentials: "same-origin" });
        if (res.status !== 200) return null;
        const body = (await res.json()) as { token?: unknown; feeds?: unknown };
        if (typeof body.token !== "string" || !body.token) return null;
        const feeds = Array.isArray(body.feeds) ? body.feeds.filter((n): n is number => typeof n === "number") : null;
        return { protocols: ["pyth-lazer-auth", body.token], feeds };
      } catch {
        return null;
      }
    },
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
