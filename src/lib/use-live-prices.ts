// useLivePrices: live prices for many markets at once, with no key.
//
// Stocks, funds, futures and currencies come from Yahoo's streaming quote socket (decoded by live-feed.ts), split
// across as few sockets as the list needs: YAHOO_PER_SOCKET symbols each, at most YAHOO_MAX_SOCKETS sockets. Coins
// come from Coinbase's public ticker socket. Symbols with no streamed price (past the sockets' reach, or simply quiet)
// are filled by a server poll (loadLiveSnapshot), which also supplies each market's trading windows; coins without a
// tick are filled from Coinbase's 24-hour summary, which carries no trade time and so is never counted as live.
//
// The page repaints at most once a second. When the tab has been hidden for 15 seconds every socket is closed and
// polling stops; both resume when it is shown again. A socket that keeps closing without delivering anything is retried with a growing
// wait and then left alone (see afterClose in live-hub.ts).

import { useEffect, useMemo, useRef, useState } from "react";
import { LIVE_FEED_URL, previousClose, readFrame } from "@/lib/live-feed";
import {
  COIN_PER_MESSAGE,
  LIVE_MS,
  YAHOO_MAX_SOCKETS,
  YAHOO_PER_SOCKET,
  afterClose,
  changeOf,
  chunk,
  coverage,
  groupSymbols,
  kindOfFeedSymbol,
  kindOfInstrumentType,
  marketOpen,
  mergePrice,
  pollTargets,
  priceStatus,
  readCoinbaseFrame,
  type LiveKind,
  type LiveStatus,
  type PriceState,
  type SocketHealth,
  type Window,
} from "@/lib/live-hub";
import { loadCoinSnapshot, loadLiveSnapshot } from "@/lib/live-monitor.functions";

export const COINBASE_FEED_URL = "wss://ws-feed.exchange.coinbase.com";
/** How often the fallback poll looks for symbols that need a price. */
export const POLL_EVERY_MS = 15_000;
/** Symbols in one poll call. The server splits them into Yahoo requests of 20. */
export const POLL_BATCH = 200;
/** How often coins with no recent tick are refilled from Coinbase's 24-hour summary. */
export const COIN_POLL_MS = 60_000;
/** A socket that stayed open this long before closing was not refused, even if its markets were quiet. */
const SERVED_AFTER_MS = 30_000;

export type LivePrice = {
  price: number;
  /** Time of the trade the price comes from, ms; null when the source gives none. */
  asOf: number | null;
  /** Fraction (0.012 is +1.2%). From the previous close for stocks, funds, futures and currencies; over 24 hours for coins. */
  change: number | null;
  changeBasis: "previous close" | "24 hours";
  status: LiveStatus;
  source: "stream" | "poll";
  kind: LiveKind;
  /** Yahoo's instrument type once a poll has answered, e.g. ETF. */
  instrumentType: string | null;
  name: string | null;
};

export type SocketState = "connecting" | "up" | "down" | "gave up";

export type LiveTotals = {
  /** Markets asked for. */
  asked: number;
  /** Markets with a streamed price under a minute old. */
  streaming: number;
  /** Markets with any price under a minute old (streamed, or polled with its trade time). */
  live: number;
  delayed: number;
  closed: number;
  /** No price yet. */
  waiting: number;
  socketsUp: number;
  socketsPlanned: number;
  socketsGaveUp: number;
  /** Symbols past the stock sockets' reach, priced by the poll only. */
  overflow: number;
  /** When this page last received a streamed tick, ms. */
  newestTickAt: number | null;
  /** A host refused the poll (403 or 429) and the server is waiting before asking it again. */
  pollRefused: boolean;
  /** How many prices in the last poll came from Alpaca's IEX feed because Yahoo gave no answer. */
  pollViaAlpaca: number;
};

export type LiveResult = { prices: ReadonlyMap<string, LivePrice>; totals: LiveTotals; overflow: readonly string[]; visible: boolean; sockets: { stocks: readonly SocketState[]; coins: SocketState | null } };

const EMPTY_TOTALS: LiveTotals = { asked: 0, streaming: 0, live: 0, delayed: 0, closed: 0, waiting: 0, socketsUp: 0, socketsPlanned: 0, socketsGaveUp: 0, overflow: 0, newestTickAt: null, pollRefused: false, pollViaAlpaca: 0 };

type Managed = {
  url: string;
  health: { get: () => SocketHealth; set: (h: SocketHealth) => void };
  onState: (state: SocketState) => void;
  onOpen: (ws: WebSocket) => void;
  /** Returns true when the message carried a usable price. */
  onMessage: (data: string) => boolean;
};

/** One socket with retries by afterClose. Returns a stop function; a stop is our own close and never counts against the host. */
function managedSocket(opts: Managed): () => void {
  let ws: WebSocket | null = null;
  let stopped = false;
  let timer = 0;
  let gotData = false;
  let openedAt = 0;
  const closed = () => {
    ws = null;
    if (stopped) return;
    const served = gotData || (openedAt > 0 && Date.now() - openedAt >= SERVED_AFTER_MS);
    const next = afterClose(opts.health.get(), { byUs: false, gotData: served });
    opts.health.set(next.health);
    if (next.retryInMs == null) {
      opts.onState("gave up");
      return;
    }
    opts.onState("down");
    timer = window.setTimeout(connect, next.retryInMs);
  };
  const connect = () => {
    if (stopped) return;
    if (opts.health.get().gaveUp) {
      opts.onState("gave up");
      return;
    }
    gotData = false;
    openedAt = 0;
    let socket: WebSocket;
    try {
      socket = new WebSocket(opts.url);
    } catch {
      closed();
      return;
    }
    ws = socket;
    opts.onState("connecting");
    socket.onopen = () => {
      openedAt = Date.now();
      opts.onState("up");
      opts.onOpen(socket);
    };
    socket.onmessage = (event) => {
      if (opts.onMessage(String(event.data))) gotData = true;
    };
    socket.onclose = closed;
  };
  connect();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      ws.close();
      ws = null;
    }
  };
}

/** How long the tab must stay hidden before sockets close, so a quick switch away and back does not reconnect everything. */
const HIDDEN_GRACE_MS = 15_000;

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    let timer = 0;
    const on = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "hidden") setVisible(true);
      else timer = window.setTimeout(() => setVisible(false), HIDDEN_GRACE_MS);
    };
    document.addEventListener("visibilitychange", on);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", on);
    };
  }, []);
  return visible;
}

/**
 * Live prices for Yahoo feed symbols (stocks, funds, futures, currencies, in priority order: the first ones get a
 * socket) and Coinbase product ids (coins). kinds overrides the kind guessed from each symbol, for session hours.
 */
export function useLivePrices(symbols: readonly string[], coinIds: readonly string[], options?: { kinds?: Readonly<Record<string, LiveKind>> }): LiveResult {
  const visible = usePageVisible();
  const symKey = symbols.join(",");
  const coinKey = coinIds.join(",");
  const plan = useMemo(() => groupSymbols(symKey ? symKey.split(",") : [], YAHOO_PER_SOCKET, YAHOO_MAX_SOCKETS), [symKey]);
  const coins = useMemo(() => [...new Set(coinKey ? coinKey.split(",") : [])], [coinKey]);

  const states = useRef(new Map<string, PriceState>());
  const windows = useRef(new Map<string, { list: Window[]; fetchedAt: number }>());
  const meta = useRef(new Map<string, { type: string | null; name: string | null }>());
  const lastPolled = useRef(new Map<string, number>());
  const health = useRef(new Map<string, SocketHealth>());
  const stockSockets = useRef<SocketState[]>([]);
  const coinSocket = useRef<SocketState | null>(null);
  const refused = useRef(false);
  const viaAlpaca = useRef(0);
  const dirty = useRef(true);
  const kindsRef = useRef(options?.kinds);
  kindsRef.current = options?.kinds;

  const kindOf = (id: string, coin: boolean): LiveKind => {
    if (coin) return "coin";
    return kindsRef.current?.[id] ?? kindOfInstrumentType(meta.current.get(id)?.type) ?? kindOfFeedSymbol(id);
  };

  const [result, setResult] = useState<LiveResult>({ prices: new Map(), totals: EMPTY_TOTALS, overflow: [], visible, sockets: { stocks: [], coins: null } });

  // Stock-side sockets.
  useEffect(() => {
    if (!visible || !plan.groups.length) {
      stockSockets.current = [];
      return;
    }
    stockSockets.current = plan.groups.map(() => "connecting");
    const stops = plan.groups.map((group, index) => {
      const wanted = new Set(group);
      const key = `y:${group[0]}:${group.length}`;
      return managedSocket({
        url: LIVE_FEED_URL,
        health: { get: () => health.current.get(key) ?? { failures: 0, gaveUp: false }, set: (h) => health.current.set(key, h) },
        onState: (state) => {
          stockSockets.current[index] = state;
          dirty.current = true;
        },
        onOpen: (ws) => ws.send(JSON.stringify({ subscribe: group })),
        onMessage: (data) => {
          const tick = readFrame(data);
          if (!tick) return false;
          if (wanted.has(tick.id)) {
            const next: PriceState = { price: tick.price, asOf: tick.time, base: previousClose(tick), session: tick.session, source: "stream", receivedAt: Date.now() };
            states.current.set(tick.id, mergePrice(states.current.get(tick.id), next));
            dirty.current = true;
          }
          return true;
        },
      });
    });
    return () => {
      for (const stop of stops) stop();
      stockSockets.current = [];
      dirty.current = true;
    };
  }, [plan, visible]);

  // Coin socket.
  useEffect(() => {
    if (!visible || !coins.length) {
      coinSocket.current = null;
      return;
    }
    const wanted = new Set(coins);
    const timers: number[] = [];
    coinSocket.current = "connecting";
    const stop = managedSocket({
      url: COINBASE_FEED_URL,
      health: { get: () => health.current.get("coinbase") ?? { failures: 0, gaveUp: false }, set: (h) => health.current.set("coinbase", h) },
      onState: (state) => {
        coinSocket.current = state;
        dirty.current = true;
      },
      onOpen: (ws) => {
        // Subscribe in parts, a quarter second apart, rather than in one very large message.
        chunk(coins, COIN_PER_MESSAGE).forEach((part, i) => {
          timers.push(window.setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "subscribe", product_ids: part, channels: ["ticker"] }));
          }, i * 250));
        });
      },
      onMessage: (data) => {
        const tick = readCoinbaseFrame(data);
        if (!tick) return false;
        if (wanted.has(tick.id)) {
          // A tick with no trade time is never stamped with the time it arrived: it only fills a gap and is never live.
          const next: PriceState = { price: tick.price, asOf: tick.time, base: tick.open24h, session: null, source: "stream", receivedAt: Date.now() };
          states.current.set(tick.id, mergePrice(states.current.get(tick.id), next));
          dirty.current = true;
        }
        return true;
      },
    });
    return () => {
      for (const t of timers) window.clearTimeout(t);
      stop();
      coinSocket.current = null;
      dirty.current = true;
    };
  }, [coins, visible]);

  // Fallback poll for stocks, funds, futures and currencies: everything at first paint, then whatever has no fresh price.
  useEffect(() => {
    if (!visible) return;
    const all = symKey ? [...new Set(symKey.split(","))] : [];
    if (!all.length) return;
    let cancelled = false;
    let running = false;
    const entries = () => all.map((id) => ({ id, kind: kindOf(id, false) }));
    const round = async (): Promise<number> => {
      const now = Date.now();
      const targets = pollTargets(entries(), states.current, lastPolled.current, (id, kind) => marketOpen(kind, now, windows.current.get(id)), now, POLL_BATCH);
      if (!targets.length) return 0;
      for (const id of targets) lastPolled.current.set(id, now);
      try {
        const snap = await loadLiveSnapshot({ data: { symbols: targets } });
        if (cancelled) return 0;
        refused.current = snap.refused;
        viaAlpaca.current = snap.viaAlpaca ?? 0;
        const at = Date.now();
        // A symbol the feed answered for but does not know is not asked for again for ten minutes. A symbol whose
        // request failed (timeout, server error, refusal) is not in missing and is simply asked again next round.
        for (const id of snap.missing) if (!snap.refused) lastPolled.current.set(id, at + 10 * 60_000);
        for (const q of snap.quotes) {
          meta.current.set(q.id, { type: q.type, name: q.name });
          if (q.windows.length) windows.current.set(q.id, { list: q.windows, fetchedAt: snap.fetchedAt });
          states.current.set(q.id, mergePrice(states.current.get(q.id), { price: q.price, asOf: q.asOf, base: q.prevClose, session: null, source: "poll", receivedAt: at }));
        }
        dirty.current = true;
      } catch {
        // The next round tries again; lastPolled keeps it from asking at once.
      }
      return targets.length;
    };
    const tick = async (firstPaint: boolean) => {
      if (running) return;
      running = true;
      try {
        // First paint: keep going, one batch at a time, until every symbol has been asked once.
        let rounds = firstPaint ? Math.ceil(all.length / POLL_BATCH) : 1;
        while (rounds-- > 0 && !cancelled) if (!(await round())) break;
      } finally {
        running = false;
      }
    };
    void tick(true);
    const id = window.setInterval(() => void tick(false), POLL_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symKey, visible]);

  // Coins with no recent tick: Coinbase's 24-hour summary, one request for all.
  useEffect(() => {
    if (!visible || !coins.length) return;
    let cancelled = false;
    const run = async () => {
      const now = Date.now();
      const need = coins.filter((id) => {
        const s = states.current.get(id);
        return !s || s.asOf == null || now - s.asOf > LIVE_MS;
      });
      if (!need.length) return;
      try {
        const snap = await loadCoinSnapshot();
        if (cancelled) return;
        const wanted = new Set(need);
        const at = Date.now();
        for (const q of snap.quotes) {
          if (!wanted.has(q.id)) continue;
          const held = states.current.get(q.id);
          const polled = { price: q.price, asOf: null, base: q.open24h, session: null, source: "poll" as const, receivedAt: at };
          // A streamed tick that has gone stale (the socket dropped) gives way to the polled price; a merge would keep the old tick for ever.
          const stale = held != null && held.asOf != null && at - held.asOf > LIVE_MS;
          states.current.set(q.id, stale ? { ...held, ...polled, base: q.open24h ?? held.base } : mergePrice(held, polled));
        }
        dirty.current = true;
      } catch {
        // Try again next time.
      }
    };
    // Give the socket a few seconds to send its first ticks before asking.
    const first = window.setTimeout(() => void run(), 5_000);
    const id = window.setInterval(() => void run(), COIN_POLL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [coins, visible]);

  // Repaint at most once a second, and only when a price, a socket or a status has changed.
  useEffect(() => {
    if (!visible) {
      setResult((cur) => (cur.visible ? { ...cur, visible: false } : cur));
      return;
    }
    const all = [...new Set(symKey ? symKey.split(",") : [])].map((id) => ({ id, coin: false })).concat(coins.map((id) => ({ id, coin: true })));
    let last = new Map<string, LiveStatus>();
    const paint = () => {
      const now = Date.now();
      const statuses = new Map<string, LiveStatus>();
      let changed = dirty.current || last.size !== all.length;
      const entries = all.map(({ id, coin }) => ({ id, kind: kindOf(id, coin) }));
      for (const { id, kind } of entries) {
        const status = priceStatus(states.current.get(id), kind, now, windows.current.get(id));
        statuses.set(id, status);
        if (!changed && last.get(id) !== status) changed = true;
      }
      if (!changed) return;
      dirty.current = false;
      last = statuses;
      const prices = new Map<string, LivePrice>();
      for (const { id, kind } of entries) {
        const s = states.current.get(id);
        if (!s) continue;
        const m = meta.current.get(id);
        prices.set(id, { price: s.price, asOf: s.asOf, change: changeOf(s), changeBasis: kind === "coin" ? "24 hours" : "previous close", status: statuses.get(id) ?? "waiting", source: s.source, kind, instrumentType: m?.type ?? null, name: m?.name ?? null });
      }
      const cov = coverage(entries, states.current, (id) => statuses.get(id) ?? "waiting");
      const socketList = [...stockSockets.current, ...(coinSocket.current ? [coinSocket.current] : [])];
      setResult({
        prices,
        overflow: plan.overflow,
        visible: true,
        sockets: { stocks: stockSockets.current.slice(), coins: coinSocket.current },
        totals: {
          asked: cov.asked,
          streaming: cov.streamedLive,
          live: cov.live,
          delayed: cov.delayed,
          closed: cov.closed,
          waiting: cov.waiting,
          socketsUp: socketList.filter((s) => s === "up").length,
          socketsPlanned: plan.groups.length + (coins.length ? 1 : 0),
          socketsGaveUp: socketList.filter((s) => s === "gave up").length,
          overflow: plan.overflow.length,
          newestTickAt: cov.newestTickAt,
          pollRefused: refused.current,
          pollViaAlpaca: viaAlpaca.current,
        },
      });
    };
    paint();
    const id = window.setInterval(paint, 1_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symKey, coins, plan, visible]);

  return result;
}
