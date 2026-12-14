// The pure parts of the shared price stream (src/lib/stream-client.ts): which symbols each feed should carry while
// they are on screen, the subscribe and unsubscribe messages each feed expects, whether a price is live, the
// extended-hours label, and the header's status line. Nothing here opens a socket, so every rule is tested with
// fixtures (src/lib/stream-hub.test.ts).
//
// Feeds (both keyless, read in the browser):
//   yahoo     wss://streamer.finance.yahoo.com (stocks, funds, futures, currencies, indexes). Unofficial; protobuf ticks
//             decoded by live-feed.ts. Each tick carries the trade time and a session field (pre, regular, after hours).
//   coinbase  wss://ws-feed.exchange.coinbase.com, ticker channel (coins). Each tick carries the trade time.
//   kraken    wss://ws.kraken.com/v2, ticker channel (coins Coinbase does not list). Public, keyless; each update is
//             a trade (the default "trades" trigger) and carries its time.

import { newYorkNow } from "./nyse-calendar.ts";

/** "pyth" is the second source behind Yahoo symbols (pyth-feeds.ts); its ticks are delivered under the Yahoo id. */
export type StreamSource = "yahoo" | "coinbase" | "pyth" | "kraken";

/** A price is shown as "Live" only while its own trade time is this recent. */
export const STREAM_LIVE_MS = 60_000;

/**
 * Reference counts of who wants which symbol. Two rows showing AAPL on one page share one subscription; the symbol is
 * dropped only when the last row showing it scrolls away or unmounts.
 */
export class SubscriptionBook {
  private counts = new Map<string, number>();

  private key(source: StreamSource, id: string) {
    return `${source}|${id}`;
  }

  /** Returns true when this is the first watcher (the symbol needs subscribing). */
  add(source: StreamSource, id: string): boolean {
    const k = this.key(source, id);
    const n = this.counts.get(k) ?? 0;
    this.counts.set(k, n + 1);
    return n === 0;
  }

  /** Returns true when this was the last watcher (the symbol can be unsubscribed). Removing an unknown symbol is a no-op. */
  remove(source: StreamSource, id: string): boolean {
    const k = this.key(source, id);
    const n = this.counts.get(k) ?? 0;
    if (n <= 1) {
      const had = n === 1;
      this.counts.delete(k);
      return had;
    }
    this.counts.set(k, n - 1);
    return false;
  }

  watchers(source: StreamSource, id: string): number {
    return this.counts.get(this.key(source, id)) ?? 0;
  }

  /**
   * Every symbol at least one watcher wants from this feed, in the order they were first asked for (a symbol that was
   * dropped and asked for again goes to the back). The first ones get a socket when there are more than sockets carry.
   */
  wantedInOrder(source: StreamSource): string[] {
    const prefix = `${source}|`;
    return [...this.counts.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  }

  /** Every symbol at least one watcher wants from this feed, sorted. */
  wanted(source: StreamSource): string[] {
    const prefix = `${source}|`;
    return [...this.counts.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).sort();
  }
}

/**
 * What to send so a socket that has been told `sent` ends up carrying exactly `wanted`. After a reconnect `sent` is
 * empty, so everything wanted is subscribed again. Blanks and repeats are dropped.
 */
export function diffSubscriptions(sent: Iterable<string>, wanted: Iterable<string>): { add: string[]; drop: string[] } {
  const have = new Set([...sent].filter(Boolean));
  const want = new Set([...wanted].map((s) => s.trim()).filter(Boolean));
  return { add: [...want].filter((s) => !have.has(s)).sort(), drop: [...have].filter((s) => !want.has(s)).sort() };
}

/** How many sockets each feed may open and how many symbols each carries. Yahoo: 200 a socket (a starting guess, not a
 * published limit), a second socket only when the first is full, at most seven: on 2026-12-07 one browser held seven
 * sockets of 200 (1,282 symbols) for 20 seconds with ticks on every one and no error or close; more was not tried.
 * Coinbase: one socket for every coin. */
export const FEED_LIMITS: Record<StreamSource, { perSocket: number; maxSockets: number }> = {
  yahoo: { perSocket: 200, maxSockets: 7 },
  coinbase: { perSocket: Number.POSITIVE_INFINITY, maxSockets: 1 },
  // One Pyth socket per tab carries every mapped symbol in one subscription.
  pyth: { perSocket: Number.POSITIVE_INFINITY, maxSockets: 1 },
  // One Kraken socket carries every Kraken-only coin.
  kraken: { perSocket: Number.POSITIVE_INFINITY, maxSockets: 1 },
};

/**
 * Which socket carries which symbol. `wanted` is in priority order. A symbol keeps the socket it already rides; a new
 * symbol goes to the first socket with room (an emptied socket is refilled first), and another socket is opened only
 * when every one is full. When more is wanted than the sockets carry (maxSockets x perSocket), the first that many in
 * `wanted` get a socket and the rest come back as overflow (the page's own poll prices them): a symbol riding a socket
 * gives up its place only to one ahead of it in `wanted`. Empty sockets at the end are dropped; an empty one in the
 * middle stays as an empty slot so the others keep their places.
 */
export function planLanes(prev: ReadonlyArray<readonly string[]>, wanted: readonly string[], perSocket: number, maxSockets: number): { lanes: string[][]; overflow: string[] } {
  const per = Math.max(1, perSocket);
  const most = Math.max(0, Math.floor(maxSockets));
  const want = new Set<string>();
  const order: string[] = [];
  for (const raw of wanted) {
    const id = raw.trim();
    if (!id || want.has(id)) continue;
    want.add(id);
    order.push(id);
  }
  // The symbols that fit, by priority; everything past the room is overflow even if it rides a socket now.
  const room = per * most;
  const fits = order.length > room ? new Set(order.slice(0, room)) : want;
  const placed = new Set<string>();
  const lanes: string[][] = prev.slice(0, most).map((lane) =>
    lane.filter((id) => {
      if (!fits.has(id) || placed.has(id)) return false;
      placed.add(id);
      return true;
    }).slice(0, per),
  );
  // Symbols trimmed off an over-full lane (perSocket lowered) are placed again like new ones.
  const placedNow = new Set(lanes.flat());
  const overflow: string[] = [];
  for (const id of order) {
    if (placedNow.has(id)) continue;
    if (!fits.has(id)) {
      overflow.push(id);
      continue;
    }
    let lane = lanes.find((l) => l.length < per);
    if (!lane && lanes.length < most) lanes.push((lane = []));
    if (!lane) {
      overflow.push(id);
      continue;
    }
    lane.push(id);
    placedNow.add(id);
  }
  while (lanes.length && !lanes[lanes.length - 1].length) lanes.pop();
  return { lanes, overflow };
}

/** One feed's state from its sockets' states: a socket that is down or given up on is reported first. */
export function feedStateOf(states: readonly FeedState[]): FeedState {
  const active = states.filter((s) => s !== "idle");
  if (!active.length) return "idle";
  for (const s of ["down", "gave up", "connecting"] as const) if (active.includes(s)) return s;
  return "up";
}

/** Most Yahoo symbols the stream carries at once (sockets x symbols a socket). */
export const STREAM_ROOM = FEED_LIMITS.yahoo.perSocket * FEED_LIMITS.yahoo.maxSockets;

/** Most symbols in one subscribe message. */
export const PER_MESSAGE = 100;

/** The JSON messages a feed expects for a change, split into messages of at most PER_MESSAGE symbols. */
export function subscriptionFrames(source: StreamSource, change: { add: readonly string[]; drop: readonly string[] }, perMessage = PER_MESSAGE): string[] {
  const out: string[] = [];
  const parts = (list: readonly string[]) => {
    const step = Math.max(1, Math.floor(perMessage));
    const chunks: string[][] = [];
    for (let i = 0; i < list.length; i += step) chunks.push(list.slice(i, i + step));
    return chunks;
  };
  if (source === "kraken") {
    for (const part of parts(change.drop)) out.push(JSON.stringify({ method: "unsubscribe", params: { channel: "ticker", symbol: part.map(krakenWsSymbol) } }));
    for (const part of parts(change.add)) out.push(JSON.stringify({ method: "subscribe", params: { channel: "ticker", symbol: part.map(krakenWsSymbol) } }));
    return out;
  }
  for (const part of parts(change.drop)) out.push(source === "yahoo" ? JSON.stringify({ unsubscribe: part }) : JSON.stringify({ type: "unsubscribe", product_ids: part, channels: ["ticker"] }));
  for (const part of parts(change.add)) out.push(source === "yahoo" ? JSON.stringify({ subscribe: part }) : JSON.stringify({ type: "subscribe", product_ids: part, channels: ["ticker"] }));
  return out;
}

/** A Kraken coin id ("CSPR-USD") as Kraken's v2 socket names it ("CSPR/USD"). */
export function krakenWsSymbol(id: string): string {
  return id.replace(/-USD$/, "/USD");
}

/** The coin id for a Kraken v2 socket symbol ("CSPR/USD" -> "CSPR-USD"). */
export function krakenIdOf(symbol: string): string {
  return symbol.replace(/\/USD$/, "-USD");
}

/**
 * Reads one Kraken v2 ticker frame. Each "update" is sent on a trade (the default trigger) and carries its time; a
 * snapshot or a frame without a time is not used, since it could never be shown as live honestly. Heartbeats, status
 * and subscribe acknowledgements return no ticks.
 */
export function readKrakenFrame(data: string): { id: string; price: number; time: number; change: number | null }[] {
  let msg: unknown;
  try {
    msg = JSON.parse(data);
  } catch {
    return [];
  }
  const m = msg as { channel?: unknown; type?: unknown; data?: unknown };
  if (m?.channel !== "ticker" || m.type !== "update" || !Array.isArray(m.data)) return [];
  const out: { id: string; price: number; time: number; change: number | null }[] = [];
  for (const row of m.data as Record<string, unknown>[]) {
    const symbol = typeof row?.symbol === "string" ? row.symbol : null;
    const price = typeof row?.last === "number" ? row.last : Number.NaN;
    const time = typeof row?.timestamp === "string" ? Date.parse(row.timestamp) : Number.NaN;
    if (!symbol || !Number.isFinite(price) || price <= 0 || !Number.isFinite(time)) continue;
    const pct = typeof row.change_pct === "number" && Number.isFinite(row.change_pct) ? row.change_pct / 100 : null;
    out.push({ id: krakenIdOf(symbol), price, time, change: pct });
  }
  return out;
}

/** One streamed price as the page holds it. */
export type StreamQuote = {
  id: string;
  source: StreamSource;
  price: number;
  /** The trade time the feed gave, ms. */
  asOf: number;
  /** When this browser received it, ms. */
  receivedAt: number;
  /** Yahoo's session field: 0 pre-market, 1 regular hours, 2 after hours, 3 overnight/extended. Null for coins. */
  session: number | null;
  /** Change from the previous close (Yahoo) or from 24 hours ago (Coinbase), as a fraction; null when not sent. */
  change: number | null;
};

/** Keeps the newer of two ticks for one symbol (ticks can arrive out of order across a reconnect). */
export function newerQuote(cur: StreamQuote | undefined, next: StreamQuote): StreamQuote {
  if (!Number.isFinite(next.price) || next.price <= 0) return cur ?? next;
  if (cur && next.asOf < cur.asOf) return cur;
  return next;
}

/** Live while the tick's own trade time is under STREAM_LIVE_MS old. A tick dated in the future (clock skew) counts as now. */
export function isLive(quote: Pick<StreamQuote, "asOf"> | null | undefined, now: number, liveMs = STREAM_LIVE_MS): boolean {
  if (!quote || !Number.isFinite(quote.asOf)) return false;
  return now - quote.asOf < liveMs;
}

/** The label for a tick outside regular hours, or null in regular hours / for coins. */
export function sessionLabel(session: number | null | undefined): string | null {
  if (session === 0) return "Pre-market";
  if (session === 2) return "After hours";
  if (session === 3) return "Overnight";
  return null;
}

/** Picks the price to show: the streamed tick when it is newer than the page's own (polled or stored) price. */
export function pickPrice(stream: StreamQuote | null | undefined, fallback: { price: number | null | undefined; asOf: number | null | undefined } | null | undefined): { price: number | null; asOf: number | null; from: "stream" | "page" } {
  const fp = fallback?.price != null && Number.isFinite(fallback.price) && fallback.price > 0 ? fallback.price : null;
  const fa = fallback?.asOf != null && Number.isFinite(fallback.asOf) ? fallback.asOf : null;
  if (stream && (fp == null || fa == null || stream.asOf >= fa)) return { price: stream.price, asOf: stream.asOf, from: "stream" };
  return { price: fp, asOf: fa, from: "page" };
}

export type FeedState = "idle" | "connecting" | "up" | "down" | "gave up";

export type StreamStats = {
  /** Stocks, funds, futures, currencies with a tick under STREAM_LIVE_MS old. */
  stocks: number;
  coins: number;
  /** Symbols being asked for from each feed. */
  wantedStocks: number;
  wantedCoins: number;
  newestTickAt: number | null;
  feeds: Record<Exclude<StreamSource, "kraken">, FeedState> & { kraken?: FeedState };
  /** The live symbols themselves, so the header can merge them with the board's own sockets without counting twice. */
  liveIds: { yahoo: string[]; coinbase: string[] };
  /** Each feed's sockets and their states (a feed opens another socket only when the first is full). */
  sockets?: Record<Exclude<StreamSource, "kraken">, FeedState[]> & { kraken?: FeedState[] };
  /** Symbols asked for past what the sockets carry; the page's own poll prices them. */
  overflow?: Record<Exclude<StreamSource, "kraken">, number> & { kraken?: number };
  /** When each feed's next retry is due (the earliest among its sockets that are down), ms; null when none is. */
  nextTryAt?: Partial<Record<StreamSource, number | null>>;
  /** The browser reported the network gone. */
  offline?: boolean;
  /** Yahoo's sockets are open and none of their symbols' markets trades now: quiet, not broken. */
  marketsClosed?: boolean;
  /** While a feed is down, what still streams from another: Yahoo symbols on Pyth, Coinbase coins on Kraken. */
  fallback?: { pythStocks: number; krakenCoins: number };
  /**
   * Feeds that open no socket now although rows want them: "refused" (the host refused this browser; it waits out a
   * cooldown shared by every tab, until `until`) or "other tab" (one socket per browser, held by another tab). Their
   * rows keep the poll. `button`: whether "Reconnect now" may try anyway.
   */
  paused?: Partial<Record<StreamSource, { why: "refused" | "other tab"; until: number | null; button: boolean }>>;
};

/** Counts the live symbols per feed from the held quotes. */
export function countLive(quotes: Iterable<StreamQuote>, wanted: { yahoo: ReadonlySet<string>; coinbase: ReadonlySet<string> }, now: number): { stocks: number; coins: number; newestTickAt: number | null; liveIds: { yahoo: string[]; coinbase: string[] } } {
  const yahoo: string[] = [];
  const coinbase: string[] = [];
  let newest: number | null = null;
  for (const q of quotes) {
    // A Pyth tick stands for the Yahoo symbol it backs.
    const side = q.source === "coinbase" || q.source === "kraken" ? "coinbase" : "yahoo";
    if (!wanted[side].has(q.id)) continue;
    if (newest == null || q.receivedAt > newest) newest = q.receivedAt;
    if (!isLive(q, now)) continue;
    (side === "yahoo" ? yahoo : coinbase).push(q.id);
  }
  return { stocks: yahoo.length, coins: coinbase.length, newestTickAt: newest, liveIds: { yahoo: yahoo.sort(), coinbase: coinbase.sort() } };
}

const FEED_NAME: Record<StreamSource, string> = { yahoo: "Yahoo stock stream", coinbase: "Coinbase coin stream", pyth: "Pyth stream", kraken: "Kraken coin stream" };

function agoText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}

/** Symbols streamed by the board's own sockets (desk.tsx), in feed symbols, merged into the header's counts. */
export type ExtraLive = { stocks: readonly string[]; coins: readonly string[]; newestTickAt: number | null };

/** "in 12 s", "in 3 min", or "now" for a retry due at `at`. */
function inText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s <= 0) return "now";
  if (s < 90) return `in ${s} s`;
  return `in ${Math.round(s / 60)} min`;
}

/**
 * The header's status line, e.g. "Live: 12 stocks, 3 coins traded in the last minute · 1,240 subscribed · last tick 1 s ago". A feed that is down is
 * named with when it is tried next and where its prices come from meanwhile: "Yahoo stock stream down, next try in
 * 12 s — 40 of its 300 symbols stream from Pyth meanwhile, the rest fall back to a 15-second poll". "Reconnecting" is
 * said only while a retry is scheduled. Offline, one line says so instead of one per feed. A Yahoo socket that is open
 * while every market it carries is shut says "markets closed", not a fault. `retryable` is true when a "Reconnect now"
 * button would do something. `extra` adds symbols streamed by the board's own sockets; a symbol streamed by both is
 * counted once.
 */
export function streamStatusText(stats: StreamStats, now: number, extra?: ExtraLive): { text: string; problems: string[]; notes?: string[]; retryable: boolean } {
  const stocks = new Set([...stats.liveIds.yahoo, ...(extra?.stocks ?? [])]).size;
  const coins = new Set([...stats.liveIds.coinbase, ...(extra?.coins ?? [])]).size;
  const newest = Math.max(stats.newestTickAt ?? 0, extra?.newestTickAt ?? 0) || null;
  const problems: string[] = [];
  const notes: string[] = [];
  let retryable = false;
  const n = (x: number) => x.toLocaleString("en-US");
  for (const source of ["yahoo", "coinbase", "kraken"] as const) {
    const state = stats.feeds[source];
    if (state == null) continue;
    const asked = source === "yahoo" ? stats.wantedStocks : stats.wantedCoins;
    if (!asked) continue;
    const what = source === "yahoo" ? "stock" : "coin";
    // A paused feed is said once, as paused: its rows are on the poll on purpose, not waiting on a reconnect.
    const paused = stats.paused?.[source];
    if (paused?.why === "refused") {
      if (paused.button) retryable = true;
      const when = paused.until != null ? `, next try ${inText(paused.until - now)}` : "";
      const viaPyth = source === "yahoo" ? (stats.fallback?.pythStocks ?? 0) : 0;
      const viaKraken = source === "coinbase" ? (stats.fallback?.krakenCoins ?? 0) : 0;
      const meanwhile = viaPyth ? `; ${n(viaPyth)} of its ${n(asked)} symbols stream from Pyth meanwhile` : viaKraken ? `; ${n(viaKraken)} of its ${n(asked)} coins stream from Kraken meanwhile` : "";
      problems.push(`Live: ${what}s on 15-second updates, stream paused — the ${FEED_NAME[source]} refused this browser's connections; it is left alone for a while${when}${meanwhile}`);
      continue;
    }
    if (paused?.why === "other tab") {
      notes.push(`Live: ${what}s on 15-second updates in this tab — the ${FEED_NAME[source]} is open in another tab of this browser (one per browser)`);
      continue;
    }
    if (state === "down") {
      retryable = true;
      if (stats.offline) continue;
      const at = stats.nextTryAt?.[source];
      const when = at != null ? `, next try ${inText(at - now)}` : ", reconnecting";
      const viaPyth = source === "yahoo" ? (stats.fallback?.pythStocks ?? 0) : 0;
      const viaKraken = source === "coinbase" ? (stats.fallback?.krakenCoins ?? 0) : 0;
      const meanwhile = viaPyth
        ? `${n(viaPyth)} of its ${n(asked)} symbols stream from Pyth meanwhile, the rest fall back to a 15-second poll`
        : viaKraken
          ? `${n(viaKraken)} of its ${n(asked)} coins stream from Kraken meanwhile, the rest fall back to a 15-second poll`
          : `${what} prices fall back to a 15-second poll`;
      problems.push(`${FEED_NAME[source]} down${when} — ${meanwhile}`);
    }
    if (state === "gave up") problems.push(`${FEED_NAME[source]} stopped answering — ${what} prices fall back to a 15-second poll`);
  }
  if (stats.offline && retryable) problems.unshift("Offline — the price streams reconnect as soon as the network is back; prices shown keep their age");
  const parts: string[] = [];
  if (stocks) parts.push(`${stocks} ${stocks === 1 ? "stock" : "stocks"}`);
  if (coins) parts.push(`${coins} ${coins === 1 ? "coin" : "coins"}`);
  const viaPyth = stats.feeds.pyth === "up" && stocks > 0 ? " (Yahoo and Pyth)" : "";
  const closed = stats.marketsClosed && stocks === 0;
  // Realtime A (2026-12-13): the count is of symbols that traded in the last minute, said so; how many are subscribed
  // follows ("58 streaming" on a Saturday read as a cap; it was the coins that had traded).
  const dow = new Date(`${newYorkNow(now).day}T12:00:00Z`).getUTCDay();
  const shut = dow === 0 || dow === 6 ? "US stocks closed (weekend)" : "stock markets closed";
  const wanted = stats.wantedStocks + stats.wantedCoins;
  const head = parts.length
    ? `Live: ${parts.join(", ")} traded in the last minute${viaPyth}${closed ? `, ${shut}` : ""}`
    : closed
      ? `Live: connected, ${dow === 0 || dow === 6 ? shut : "markets closed"}`
      : wanted
        ? "Live: no trade in the last minute"
        : "Live: nothing streaming";
  const subscribed = wanted ? ` · ${n(wanted)} subscribed` : "";
  const tail = newest != null ? ` · last tick ${agoText(now - newest)}` : "";
  const split = streamSplitText(stats);
  return { text: head + subscribed + (split ? ` · ${split}` : "") + tail, problems, ...(notes.length ? { notes } : {}), retryable };
}

/** How many wanted symbols ride a socket and how many are past the sockets' room, from the client's stats. */
export function streamSplit(stats: Pick<StreamStats, "wantedStocks" | "wantedCoins" | "overflow">): { streaming: number; polled: number } {
  const polled = (stats.overflow?.yahoo ?? 0) + (stats.overflow?.coinbase ?? 0) + (stats.overflow?.kraken ?? 0);
  return { streaming: Math.max(0, stats.wantedStocks + stats.wantedCoins - polled), polled };
}

/**
 * The plain count of what streams and what the 15-second poll prices, for the header and the price tables. Empty when
 * nothing is past the sockets' room (every row asked for streams).
 */
export function streamSplitText(stats: Pick<StreamStats, "wantedStocks" | "wantedCoins" | "overflow">): string {
  const { streaming, polled } = streamSplit(stats);
  if (!polled) return "";
  const n = (x: number) => x.toLocaleString("en-US");
  return `${n(streaming)} on the live stream, ${n(polled)} on the 15-second poll (past the stream's room)`;
}

/**
 * The same split for one price table: `ids` are its rows, `streaming` what rides a socket now. Rows not riding one are
 * priced by the 15-second poll.
 */
export function tableSplitText(ids: readonly string[], streaming: ReadonlySet<string>): string {
  const total = new Set(ids).size;
  let on = 0;
  for (const id of new Set(ids)) if (streaming.has(id)) on++;
  const n = (x: number) => x.toLocaleString("en-US");
  if (!total) return "";
  if (on === total) return `All ${n(total)} rows here ride the live stream.`;
  return `${n(on)} of the ${n(total)} rows here ride the live stream; ${n(total - on)} ${total - on === 1 ? "is" : "are"} priced by the 15-second poll, because the stream carries at most ${n(STREAM_ROOM)} symbols and this tab's rows on screen go first.`;
}
