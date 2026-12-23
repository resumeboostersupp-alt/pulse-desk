// One shared price stream per browser tab, whatever number of rows and pages show prices: Yahoo sockets for stocks,
// funds, futures, currencies and indexes (200 symbols a socket; a second socket opens only when the first is full, at
// most seven, see FEED_LIMITS) and a single Coinbase socket for every coin. Rows ask for a symbol only while they are on
// screen (use-stream-price.ts watches them with an IntersectionObserver); wide lists (useLivePrices) ask for their
// whole list. The client subscribes when the first watcher asks and unsubscribes when the last one leaves, batching
// changes every 250 ms. A dropped socket is retried with a growing wait (afterClose in live-hub.ts) and everything it
// carried is subscribed again on reconnect. A socket is never left for good (2026-12-13: every feed read "down" and
// nothing brought them back): after the fast retries it is retried every 30 s growing to 5 min, with jitter, and every
// socket is retried at once when the network comes back, the tab is shown or focused, the machine wakes (a jump in the
// clock between two checks), or the reader presses "Reconnect now". A socket that opened but stays silent while its
// market trades is closed and reopened (the watchdog); one that never finishes opening is treated as a refusal. While
// Coinbase is down its coins are asked of Kraken's one socket too (and of Pyth when the site has its key). While a socket
// is down its rows keep the page's own polled price and show its age. Symbols past every socket's room are reported as
// overflow and priced by the poll.
//
// A host that refuses is left alone (2026-12-13: Kraken answered HTTP 429 to one browser after about 128 page loads in
// a few minutes, because every load opened a fresh socket). A browser sees a refused handshake only as a socket that
// closes without opening; that, or FAST_CLOSES quick closes in a row, counts as a refusal. Refusals are counted for the
// whole browser in its storage (deps.store), so a reload or another tab waits out the same cooldown (COOLDOWN: Kraken
// from its first refusal, a minute doubling to half an hour; the others where their slow retries begin), with jitter.
// During a cooldown no reason to reconnect (focus, shown, wake, network back) knocks on that host; its rows keep the
// poll and the panel says the stream is paused. Kraken also gets one socket per browser across tabs (deps.gate, the
// browser's lock manager): another tab waits for the lock and prices its Kraken coins by the poll meanwhile.
//
// The socket factory and timers are injected so the manager is tested without a network (stream-client.test.ts).

import { isQuietView } from "./quiet-view.ts";
import { readFrame } from "./live-feed.ts";
import { BACKOFF, afterClose, kindOfFeedSymbol, openByClock, readCoinbaseFrame, type SocketHealth } from "./live-hub.ts";
import { isMarketOpen } from "./nyse-calendar.ts";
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
  /** For the jitter on slow retries; Math.random when not given (tests pass a fixed value). */
  random?: () => number;
  /** Per-feed socket limits; FEED_LIMITS when not given (tests pass small numbers). */
  limits?: Partial<Record<StreamSource, { perSocket: number; maxSockets: number }>>;
  /** The browser's storage (localStorage), shared by its page loads and tabs, for the refusal cooldown. */
  store?: StreamStore;
  /** The browser's lock manager, so a gated feed (Kraken) holds one socket per browser across tabs. */
  gate?: SocketGate;
};

/** A small key-value store shared by every page of one browser. Any call may throw (storage blocked); it is ignored. */
export type StreamStore = { get(key: string): string | null; set(key: string, value: string): void; remove(key: string): void };

/**
 * One holder per feed per browser: claim() calls onChange(true) when this page holds the feed (at once or once the
 * holder lets go) and returns the function that lets go, or stops waiting.
 */
export type SocketGate = { claim(source: StreamSource, onChange: (held: boolean) => void): () => void };

/**
 * The browser-wide cooldown after refusals. `after`: the refusal that starts it; then minMs doubling to maxMs, spread
 * by +/- jitter. `button`: whether the reader's "Reconnect now" may try anyway. Kraken refused this machine with an
 * HTTP 429 (2026-12-13), so it cools down from the first refusal and the button waits too. Yahoo, Coinbase and Pyth
 * keep their fast in-page retries; their cooldown starts where afterClose's slow retries do, so a reload does not start
 * the fast tries again.
 */
export const COOLDOWN = {
  kraken: { after: 1, minMs: 60_000, maxMs: 30 * 60_000, button: false },
  default: { after: BACKOFF.fastTries, minMs: BACKOFF.slowMinMs, maxMs: BACKOFF.slowMaxMs, button: true },
  jitter: 0.2,
  /** A refusal this long after the last one counted starts the count again. */
  forgetMs: 6 * 60 * 60_000,
  /** Refusals of several sockets of one feed within this long count once (they are one attempt). */
  sameAttemptMs: 1_000,
};

function cooldownPolicy(source: StreamSource) {
  return source === "kraken" ? COOLDOWN.kraken : COOLDOWN.default;
}

/** How long the browser waits after `refusals` refusals in a row, ms; 0 when no cooldown yet. */
export function cooldownWait(source: StreamSource, refusals: number, random: () => number = Math.random): number {
  const p = cooldownPolicy(source);
  if (refusals < p.after) return 0;
  const wait = Math.min(p.maxMs, p.minMs * 2 ** (refusals - p.after));
  const spread = 1 + COOLDOWN.jitter * (2 * Math.min(1, Math.max(0, random())) - 1);
  return Math.round(wait * spread);
}

/** Where a feed's cooldown is kept in the browser's storage. */
export const cooldownKey = (source: StreamSource) => `pulse-desk:stream-cooldown:${source}`;
type CooldownRecord = { refusals: number; until: number; at: number };

/** Feeds held once per browser across tabs. */
const GATED: ReadonlySet<StreamSource> = new Set(["kraken"]);

/** A socket that closes this soon after opening closed fast; FAST_CLOSES of them in a row count as a refusal. */
export const FAST_CLOSE_MS = 10_000;
export const FAST_CLOSES = 3;

const OPEN = 1;
/** Changes to the wanted set are sent together after this wait. */
export const FLUSH_MS = 250;
/** A socket with nothing wanted is closed after this wait, so a quick tab switch does not reconnect. */
export const IDLE_CLOSE_MS = 10_000;
/** A socket that stayed open this long before closing was not refused, even if its markets were quiet. */
const SERVED_AFTER_MS = 30_000;
/** How often the client looks at its sockets (watchdog and wake detector). */
export const CHECK_MS = 10_000;
/** A check this much later than planned means the machine slept (or the tab was frozen): every socket is reopened. */
export const WAKE_GAP_MS = 60_000;
/** A socket still opening after this long is closed and counted as a refusal. */
export const CONNECT_TIMEOUT_MS = 20_000;
/**
 * An open socket that has sent nothing for this long while its market trades is closed and reopened. Kraken sends a
 * heartbeat every second; Yahoo and Coinbase send only trades, so theirs are longer (a full socket of trading stocks,
 * or the board's coins, is never quiet this long). Pyth sends on every price change.
 */
export const SILENT_MS: Record<StreamSource, number> = { yahoo: 90_000, coinbase: 120_000, kraken: 45_000, pyth: 60_000 };
/** After this many watchdog reopens in a row that brought no price, the socket is taken as quiet, not broken. */
export const SILENT_RESTARTS = 2;
/** A "reconnect now" (button, focus, network back) leaves alone a socket whose last try began this recently. */
export const RETRY_NOW_MIN_MS = 3_000;

/** Why every socket is being retried now. */
export type ReconnectReason = "button" | "online" | "visible" | "focus" | "wake";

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
  /** When the scheduled retry fires, ms; null when none is scheduled. */
  retryAt: number | null;
  openedAt: number;
  /** When the current try began, ms. */
  triedAt: number;
  /** When the socket last sent anything at all (a heartbeat counts), ms. */
  heardAt: number;
  /** Watchdog reopens in a row with no price since. */
  silentRestarts: number;
  gotData: boolean;
  /** Closes within FAST_CLOSE_MS of opening, in a row. */
  fastCloses: number;
};

type Feed = {
  source: StreamSource;
  lanes: Lane[];
  overflow: string[];
  flush: unknown;
  idle: unknown;
};

type Listener = (quote: StreamQuote) => void;

const freshHealth = (): SocketHealth => ({ failures: 0, slow: false });
const newLane = (): Lane => ({ ws: null, state: "idle", ids: [], sent: new Set(), health: freshHealth(), retry: null, retryAt: null, openedAt: 0, triedAt: 0, heardAt: 0, silentRestarts: 0, gotData: false, fastCloses: 0 });
const SOURCES = ["yahoo", "coinbase", "pyth", "kraken"] as const;

export class StreamClient {
  private book = new SubscriptionBook();
  private quotes = new Map<string, StreamQuote>();
  private listeners = new Map<string, Set<Listener>>();
  private statsListeners = new Set<() => void>();
  private feeds: Record<StreamSource, Feed>;
  private paused = false;
  private deps: ClientDeps;
  /** The last cooldown read or written per feed (the store is the truth; this is for the panel and stats). */
  private cool: Partial<Record<StreamSource, CooldownRecord>> = {};
  /** Gated feeds: whether this page holds the browser's one socket, and how to let go. */
  private gates = new Map<StreamSource, { held: boolean; release: (() => void) | null }>();

  private readCooldown(source: StreamSource): CooldownRecord | null {
    if (this.deps.store) {
      try {
        const raw = this.deps.store.get(cooldownKey(source));
        const rec = raw ? (JSON.parse(raw) as Partial<CooldownRecord>) : null;
        if (rec && [rec.refusals, rec.until, rec.at].every((x) => typeof x === "number" && Number.isFinite(x))) this.cool[source] = rec as CooldownRecord;
        else delete this.cool[source];
      } catch {
        // Storage blocked or a bad value: the page's own memory decides.
      }
    }
    return this.cool[source] ?? null;
  }

  private writeCooldown(source: StreamSource, rec: CooldownRecord | null) {
    if (rec) this.cool[source] = rec;
    else delete this.cool[source];
    try {
      if (rec) this.deps.store?.set(cooldownKey(source), JSON.stringify(rec));
      else this.deps.store?.remove(cooldownKey(source));
    } catch {
      // Storage blocked: this page still backs off by itself.
    }
  }

  /** When the feed's cooldown ends, ms, read fresh from the browser's storage; null when it is not cooling down. */
  private coolingUntil(source: StreamSource): number | null {
    const rec = this.readCooldown(source);
    return rec && rec.until > this.deps.now() ? rec.until : null;
  }

  /** One refusal for the whole browser; returns when the cooldown it starts (or extends) ends, or null. */
  private noteRefusal(source: StreamSource): number | null {
    const now = this.deps.now();
    let rec = this.readCooldown(source);
    if (rec && now - rec.at > COOLDOWN.forgetMs) rec = null;
    // Several sockets of one feed refused together are one attempt.
    if (rec && now - rec.at < COOLDOWN.sameAttemptMs) return rec.until > now ? rec.until : null;
    const refusals = (rec?.refusals ?? 0) + 1;
    const wait = cooldownWait(source, refusals, this.deps.random);
    const until = Math.max(wait ? now + wait : 0, rec?.until ?? 0);
    this.writeCooldown(source, { refusals, until, at: now });
    return until > now ? until : null;
  }

  /** The feed served prices: the browser's refusal count starts again. */
  private clearCooldown(source: StreamSource) {
    if (this.cool[source] || this.deps.store) this.writeCooldown(source, null);
  }

  /** Whether this page may open the feed's socket now (a gated feed: once it holds the browser's lock). */
  private holdsGate(source: StreamSource): boolean {
    if (!GATED.has(source) || !this.deps.gate) return true;
    let g = this.gates.get(source);
    if (!g) {
      const entry: { held: boolean; release: (() => void) | null } = { held: false, release: null };
      g = entry;
      this.gates.set(source, entry);
      let claiming = true;
      entry.release = this.deps.gate.claim(source, (held) => {
        if (this.gates.get(source) !== entry || entry.held === held) return;
        entry.held = held;
        // The lock came free (another tab was hidden or closed): open the socket now.
        if (!claiming) {
          if (held) this.schedule(source);
          else for (const lane of this.feeds[source].lanes) this.shut(lane, "idle");
          this.emitStats();
        }
      });
      claiming = false;
    }
    return g.held;
  }

  private releaseGate(source: StreamSource) {
    const g = this.gates.get(source);
    if (!g) return;
    this.gates.delete(source);
    g.release?.();
  }

  /** Why a feed opens no socket now although rows want it, or null: refused (cooling down) or held by another tab. */
  private pausedInfo(source: StreamSource): { why: "refused" | "other tab"; until: number | null; button: boolean } | null {
    const feed = this.feeds[source];
    if (!feed.lanes.some((l) => l.ids.length)) return null;
    const g = this.gates.get(source);
    if (g && !g.held) return { why: "other tab", until: null, button: false };
    const rec = this.cool[source];
    if (rec && rec.until > this.deps.now() && !feed.lanes.some((l) => l.ws)) return { why: "refused", until: rec.until, button: cooldownPolicy(source).button };
    return null;
  }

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
    // While Coinbase is down, Kraken's one socket is asked for the Coinbase coins too (Kraken answers "pair not
    // supported" for the ones it lacks and keeps the socket open); their ticks reach the coins' usual watchers.
    const wanted = source === "kraken" && this.coinFailover ? [...new Set([...this.book.wantedInOrder("kraken"), ...this.book.wantedInOrder("coinbase")])] : this.book.wantedInOrder(source);
    const rank = this.priority[source];
    if (!rank.size) return wanted;
    return wanted.map((id, i) => ({ id, i, r: rank.get(id) ?? -1 })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.id);
  }

  /** Every symbol that rides a socket open or still trying (not overflow, not a socket given up on). */
  streamingSet(source: StreamSource): Set<string> {
    const out = new Set<string>();
    // Kraken-only coins are asked for as coins, so they count on the coin side.
    const feeds = source === "coinbase" ? [this.feeds.coinbase, this.feeds.kraken] : [this.feeds[source]];
    for (const feed of feeds) {
      if (this.pausedInfo(feed.source)) continue;
      for (const lane of feed.lanes) if (lane.state !== "gave up") for (const id of lane.ids) out.add(id);
    }
    return out;
  }

  /** True when the symbol rides a socket that is open or still trying (not overflow, not a socket given up on). */
  streams(source: StreamSource, id: string): boolean {
    if (source === "coinbase" && isPolledCoin(id)) return false;
    const via: StreamSource = source === "coinbase" && isKrakenCoin(id) ? "kraken" : source;
    if (this.pausedInfo(via)) return false;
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
      nextTryAt: { yahoo: this.nextTryAt("yahoo"), coinbase: this.nextTryAt("coinbase"), pyth: this.nextTryAt("pyth"), kraken: this.nextTryAt("kraken") },
      offline: this.offline,
      marketsClosed: this.marketsClosed(),
      fallback: this.fallbackCounts(),
      paused: this.pausedAll(),
    };
  }

  private pausedAll(): NonNullable<StreamStats["paused"]> {
    const out: NonNullable<StreamStats["paused"]> = {};
    for (const s of SOURCES) {
      const p = this.pausedInfo(s);
      if (p) out[s] = p;
    }
    return out;
  }

  /** The earliest scheduled retry among a feed's sockets that are down, ms; null when none is scheduled. */
  nextTryAt(source: StreamSource): number | null {
    let at: number | null = null;
    for (const lane of this.feeds[source].lanes) if (lane.state === "down" && lane.retryAt != null && (at == null || lane.retryAt < at)) at = lane.retryAt;
    return at;
  }

  /** True when Yahoo's sockets are open and none of their symbols' markets trades now: a quiet socket is not a fault. */
  private marketsClosed(): boolean {
    const lanes = this.feeds.yahoo.lanes.filter((l) => l.ids.length);
    if (!lanes.length || !lanes.every((l) => l.state === "up")) return false;
    const now = this.deps.now();
    return !lanes.some((l) => this.trading("yahoo", l, now));
  }

  /** While a feed is down, what still streams from another: Yahoo symbols Pyth carries, Coinbase coins on Kraken. */
  private fallbackCounts(): { pythStocks: number; krakenCoins: number } {
    const pythUp = this.feedState("pyth") === "up";
    const pythSent = new Set(this.feeds.pyth.lanes.flatMap((l) => [...l.sent]));
    const pythStocks = pythUp ? this.book.wanted("yahoo").filter((id) => pythSent.has(id)).length : 0;
    const krakenUp = this.feedState("kraken") === "up";
    const krakenSent = new Set(this.feeds.kraken.lanes.flatMap((l) => [...l.sent]));
    const krakenCoins = krakenUp && this.coinFailover ? this.book.wanted("coinbase").filter((id) => krakenSent.has(id)).length : 0;
    return { pythStocks, krakenCoins };
  }

  /** Whether a socket's symbols trade now, for the watchdog: US stocks in the regular session, others by the clock. */
  private trading(source: StreamSource, lane: Lane, now: number): boolean {
    if (source === "coinbase" || source === "kraken") return true;
    return lane.ids.some((entry) => {
      if (entry.startsWith(COIN_ENTRY)) return true;
      const kind = kindOfFeedSymbol(entry);
      return kind === "stock" || kind === "fund" ? isMarketOpen(now) : openByClock(kind, now);
    });
  }

  onStats(fn: () => void): () => void {
    this.statsListeners.add(fn);
    return () => this.statsListeners.delete(fn);
  }

  private emitStats() {
    const failover = ["down", "gave up"].includes(this.feedState("coinbase"));
    if (failover !== this.coinFailover) {
      this.coinFailover = failover;
      this.schedule("kraken");
    }
    for (const fn of this.statsListeners) fn();
  }

  /** Coinbase is down: its coins ride Kraken's socket until it is back. */
  private coinFailover = false;
  /** The browser says the network is gone. Retries go on (they are cheap and fail at once); the panel says why. */
  private offline = false;
  private check: unknown = null;
  private checkDueAt = 0;

  /** Starts the watchdog and wake detector while any socket exists; it stops itself when none does. */
  private armCheck() {
    if (this.check != null || this.arming) return;
    if (!SOURCES.some((s) => this.feeds[s].lanes.length)) return;
    const armedAt = this.deps.now();
    this.checkDueAt = armedAt + CHECK_MS;
    // A timer that runs at once (some tests) must not re-arm itself inside setTimer.
    this.arming = true;
    let fired = false;
    try {
      const handle = this.deps.setTimer(() => {
        fired = true;
        this.check = null;
        this.runCheck();
        // Re-armed only when the clock really moved on while it waited. A caller that runs timers without moving the
        // clock (a test draining every pending timer in a loop) would otherwise never see the queue empty: every
        // check would schedule the next (2026-12-13: every-stock.test.ts spun at 100% CPU). A browser's clock always
        // moves, so there the check keeps running; the next connect or sync re-arms it anyway.
        if (this.deps.now() - armedAt >= CHECK_MS / 2) this.armCheck();
      }, CHECK_MS);
      if (!fired) this.check = handle;
    } finally {
      this.arming = false;
    }
  }
  private arming = false;

  /** One look at every socket: a wake reopens all; else a silent open socket or one stuck opening is retried. */
  private runCheck() {
    const now = this.deps.now();
    if (this.paused) return;
    if (now - this.checkDueAt > WAKE_GAP_MS) {
      this.reconnectNow("wake");
      return;
    }
    for (const source of SOURCES) {
      const feed = this.feeds[source];
      for (const lane of feed.lanes) {
        if (!lane.ids.length) continue;
        if (!lane.ws) {
          // Pyth's sign-in request that never answers counts as a refusal too.
          if (lane.state === "connecting" && lane.retry != null && lane.retryAt == null && now - lane.triedAt >= CONNECT_TIMEOUT_MS) {
            this.drop(lane);
            this.closed(feed, lane);
          }
          continue;
        }
        if (lane.state === "connecting" && lane.ws.readyState !== OPEN && now - lane.triedAt >= CONNECT_TIMEOUT_MS) {
          this.drop(lane);
          this.closed(feed, lane);
          continue;
        }
        // Open this long: the host serves this browser again (Kraken's heartbeats carry no price), so the count restarts.
        if (lane.state === "up" && lane.ws.readyState === OPEN && lane.openedAt > 0 && now - lane.openedAt >= SERVED_AFTER_MS && this.cool[source]) this.clearCooldown(source);
        if (lane.state !== "up" || lane.silentRestarts >= SILENT_RESTARTS) continue;
        const since = Math.max(lane.heardAt, lane.openedAt);
        if (now - since < SILENT_MS[source] || !this.trading(source, lane, now)) continue;
        lane.silentRestarts++;
        this.drop(lane);
        this.connect(feed, lane);
      }
    }
  }

  /** Detaches and closes a lane's socket without the close counting as anything. */
  private drop(lane: Lane) {
    const ws = lane.ws;
    lane.ws = null;
    lane.sent.clear();
    if (lane.retry != null) this.deps.clearTimer(lane.retry);
    lane.retry = null;
    lane.retryAt = null;
    if (!ws) return;
    ws.onclose = null;
    ws.onmessage = null;
    ws.onopen = null;
    try {
      ws.close();
    } catch {
      // Already closed.
    }
  }

  /**
   * Retries sockets now instead of waiting out their backoff, with the fast schedule again. "online" and "wake" reopen
   * every socket, open ones too (after a sleep or a network change an open-looking socket is often dead); "button",
   * "visible" and "focus" retry only the sockets that are down or stuck opening. A socket whose try began under
   * RETRY_NOW_MIN_MS ago is left alone, so the network coming back, the tab being shown and focused all at once makes
   * one try, not three. Each feed keeps its own sockets: one reader per host.
   */
  reconnectNow(reason: ReconnectReason) {
    if (reason === "online") this.offline = false;
    if (this.paused) return;
    const all = reason === "online" || reason === "wake";
    const now = this.deps.now();
    for (const source of SOURCES) {
      const feed = this.feeds[source];
      for (const lane of feed.lanes) {
        if (!lane.ids.length) continue;
        if (lane.state === "up" && !all) continue;
        // An idle socket with symbols is one sync leaves closed on purpose (Pyth with nothing its plan covers).
        if (lane.state === "idle") continue;
        // "gave up" is left only for Pyth when the site has no key: asking again changes nothing until the network does.
        if (lane.state === "gave up" && reason !== "online") continue;
        if (lane.triedAt && now - lane.triedAt < RETRY_NOW_MIN_MS) continue;
        // A host that refused this browser is not asked again before its cooldown ends, whatever the reason; only the
        // reader's own press may, where the feed allows it (not Kraken).
        const force = reason === "button" && cooldownPolicy(source).button;
        if (!force && this.coolingUntil(source) != null) continue;
        // Waiting for another tab to let go of the feed: nothing to retry here.
        if (this.gates.has(source) && !this.gates.get(source)!.held) continue;
        lane.health = freshHealth();
        lane.silentRestarts = 0;
        this.drop(lane);
        this.connect(feed, lane, force);
      }
      this.schedule(source);
    }
    this.emitStats();
  }

  /** The browser's online and offline events. */
  setOnline(online: boolean) {
    if (online) this.reconnectNow("online");
    else {
      this.offline = true;
      this.emitStats();
    }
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
      // A hidden tab lets another tab hold the browser's one socket.
      this.releaseGate(feed.source);
    }
    this.emitStats();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    // Every socket gets a fresh start when the tab comes back (pause dropped them).
    for (const source of SOURCES) this.schedule(source);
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
            this.releaseGate(source);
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
        if (lane.retry != null || lane.state === "gave up") return;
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
    this.drop(lane);
    this.setState(lane, state);
  }

  private connect(feed: Feed, lane: Lane, force = false) {
    // One socket per browser for a gated feed: wait for the lock; the rows keep the poll meanwhile.
    if (!this.holdsGate(feed.source)) {
      this.drop(lane);
      this.setState(lane, "idle");
      this.emitStats();
      return;
    }
    // The host refused this browser (here, after a reload, or in another tab): wait out the cooldown first.
    const until = force ? null : this.coolingUntil(feed.source);
    if (until != null) {
      this.drop(lane);
      this.retryIn(feed, lane, until - this.deps.now());
      if (lane.state === "down") this.emitStats();
      else this.setState(lane, "down");
      return;
    }
    // After a cooldown, the first page to try holds the others off while it does (every waiting tab and reload comes
    // due at the same moment): the try pushes the browser's cooldown out by as long as a try can take. A refusal
    // extends it from there; prices clear it.
    const rec = this.cool[feed.source];
    if (rec && rec.refusals >= cooldownPolicy(feed.source).after) this.writeCooldown(feed.source, { ...rec, until: Math.max(rec.until, this.deps.now() + CONNECT_TIMEOUT_MS + CHECK_MS) });
    lane.sent.clear();
    lane.gotData = false;
    lane.openedAt = 0;
    lane.triedAt = this.deps.now();
    lane.retryAt = null;
    this.armCheck();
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
      lane.heardAt = this.deps.now();
      if (this.take(feed.source, String(ev.data))) {
        lane.gotData = true;
        lane.silentRestarts = 0;
        // Prices for a while on one socket: the host serves this browser again, so its refusal count starts over.
        if (lane.fastCloses || this.cool[feed.source]) {
          if (lane.heardAt - lane.openedAt >= FAST_CLOSE_MS) {
            lane.fastCloses = 0;
            this.clearCooldown(feed.source);
          }
        }
      }
    };
    ws.onclose = () => {
      if (lane.ws !== ws) return;
      lane.ws = null;
      this.closed(feed, lane);
    };
  }

  private closed(feed: Feed, lane: Lane) {
    lane.sent.clear();
    const now = this.deps.now();
    const lived = lane.openedAt > 0 ? now - lane.openedAt : -1;
    if (lived >= 0 && lived < FAST_CLOSE_MS) lane.fastCloses++;
    else if (lived >= SERVED_AFTER_MS) lane.fastCloses = 0;
    // A price before a quick close does not count as served once quick closes repeat.
    const served = lane.fastCloses < FAST_CLOSES && (lane.gotData || lived >= SERVED_AFTER_MS);
    const next = afterClose(lane.health, { byUs: false, gotData: served }, undefined, this.deps.random);
    lane.health = next.health;
    // Refused (never opened, or closing fast again and again): counted for the whole browser, unless it is offline.
    const until = served || this.offline ? null : this.noteRefusal(feed.source);
    // afterClose always gives a next try for a close the page did not ask for.
    const wait = Math.max(next.retryInMs ?? CHECK_MS, until != null ? until - now : 0);
    this.retryIn(feed, lane, wait);
    // Set after the retry is scheduled, so the panel's "next try in N s" is there from the first paint of "down".
    if (lane.state === "down") this.emitStats();
    else this.setState(lane, "down");
  }

  /** Schedules the lane's next try in `wait` ms. */
  private retryIn(feed: Feed, lane: Lane, wait: number) {
    if (lane.retry != null) this.deps.clearTimer(lane.retry);
    lane.retryAt = this.deps.now() + wait;
    lane.retry = this.deps.setTimer(() => {
      lane.retry = null;
      lane.retryAt = null;
      if (feed.lanes.includes(lane) && lane.ids.length && !this.paused) this.connect(feed, lane);
      else this.setState(lane, "idle");
    }, wait);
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

/** localStorage, shared by every page load and tab of this browser; undefined where it cannot be reached. */
function browserStore(): StreamStore | undefined {
  try {
    const ls = window.localStorage;
    if (!ls) return undefined;
    return { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v), remove: (k) => ls.removeItem(k) };
  } catch {
    return undefined;
  }
}

type LockManagerLike = { request(name: string, options: { signal?: AbortSignal }, fn: () => Promise<void>): Promise<unknown> };

/**
 * The browser's lock manager (navigator.locks): one tab holds a gated feed's socket, the others wait in line and get
 * the lock when it closes, is hidden long enough to pause, or stops wanting the feed. Undefined where there is none
 * (each tab then opens its own, as before).
 */
function browserGate(): SocketGate | undefined {
  const locks = (typeof navigator !== "undefined" ? (navigator as unknown as { locks?: LockManagerLike }).locks : undefined) ?? undefined;
  if (!locks || typeof AbortController === "undefined") return undefined;
  return {
    claim(source, onChange) {
      const stop = new AbortController();
      let letGo: () => void = () => {};
      const done = new Promise<void>((r) => (letGo = r));
      locks
        .request(`pulse-desk-stream-${source}`, { signal: stop.signal }, async () => {
          onChange(true);
          await done;
        })
        .catch(() => {
          // Stopped waiting (aborted), or locks refused: nothing to hold.
        });
      return () => {
        stop.abort();
        letGo();
      };
    },
  };
}

/** The tab's one client, created on first use in the browser; null on the server. */
export function sharedStreamClient(): StreamClient | null {
  if (typeof window === "undefined" || typeof WebSocket === "undefined") return null;
  // weak1: the quiet view (?quiet=1, src/lib/quiet-view.ts) opens no outside socket; callers draw the server's reads.
  if (isQuietView()) return null;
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
    store: browserStore(),
    gate: browserGate(),
  });
  // Sockets close after the tab has been hidden for 15 seconds and reopen when it is shown; a socket that is down is
  // retried at once when the tab is shown or focused, and every socket when the network comes back. The wake detector
  // (a check that fires far later than planned) is inside the client.
  let hideTimer = 0;
  document.addEventListener("visibilitychange", () => {
    window.clearTimeout(hideTimer);
    if (document.visibilityState === "hidden") hideTimer = window.setTimeout(() => client.pause(), 15_000);
    else {
      client.resume();
      client.reconnectNow("visible");
    }
  });
  window.addEventListener("focus", () => client.reconnectNow("focus"));
  window.addEventListener("online", () => client.setOnline(true));
  window.addEventListener("offline", () => client.setOnline(false));
  if (typeof navigator !== "undefined" && navigator.onLine === false) client.setOnline(false);
  shared = client;
  return client;
}
