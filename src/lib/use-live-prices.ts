// useLivePrices: live prices for many markets at once, with no key.
//
// Stocks, funds, futures and currencies stream from Yahoo and coins from Coinbase, both through the tab's one shared
// stream (stream-client.ts, bridged by live-bridge.ts): every page and every row asking for a symbol shares one
// subscription, Yahoo opens a second socket only when the first carries 200 symbols (at most seven), and Coinbase
// carries every coin on one socket. Symbols with no streamed price (past the sockets' reach, or simply quiet) are
// filled by a server poll (loadLiveSnapshot), which also supplies each market's trading windows; coins without a tick
// are filled from Coinbase's 24-hour summary, which carries no trade time and so is never counted as live.
//
// The page repaints at most once a second. When the tab has been hidden for 15 seconds this list stops watching and
// polling (the shared client closes its sockets on its own); both resume when it is shown again. A socket that keeps
// closing without delivering anything is retried with a growing wait and then left alone (afterClose in live-hub.ts).

import { useEffect, useMemo, useRef, useState } from "react";
import { bridgeLivePrices, socketSummary, type SocketState } from "@/lib/live-bridge";
import {
  LIVE_MS,
  changeOf,
  coverage,
  kindOfFeedSymbol,
  kindOfInstrumentType,
  marketOpen,
  mergePrice,
  pollTargets,
  priceStatus,
  type LiveKind,
  type LiveStatus,
  type PriceState,
  type Window,
} from "@/lib/live-hub";
import { loadCoinSnapshot, loadLiveSnapshot, type Snapshot } from "@/lib/live-monitor.functions";
import { LaneOff, sharedLane } from "@/lib/fast-lane";
import { METAL_SYMBOL } from "@/lib/metal-base";
import { sharedStreamClient } from "@/lib/stream-client";
import { seedCoinsFromBoard } from "@/lib/tabs34/coin-seed";

export type { SocketState };

/** How often the fallback poll looks for symbols that need a price. */
export const POLL_EVERY_MS = 15_000;
/** A coin the socket has not priced this long after the page opens is asked for once from the exchange's summary. */
export const COIN_FIRST_MS = 1_500;
/** After first paint, symbols with no answer are asked again this soon. */
export const FIRST_RETRY_MS = 3_000;
/** Symbols in one poll call. The server splits them into Yahoo requests of 20. */
export const POLL_BATCH = 200;
/** How often coins with no recent tick are refilled from Coinbase's 24-hour summary. */
export const COIN_POLL_MS = 60_000;

export type LivePrice = {
  price: number;
  /** Time of the trade the price comes from, ms; null when the source gives none. */
  asOf: number | null;
  /** Fraction (0.012 is +1.2%). From the previous close for stocks, funds, futures and currencies; over 24 hours for coins. */
  change: number | null;
  changeBasis: "previous close" | "24 hours" | "the 5 PM ET close";
  status: LiveStatus;
  source: "stream" | "poll";
  kind: LiveKind;
  /** Yahoo's instrument type once a poll has answered, e.g. ETF. */
  instrumentType: string | null;
  name: string | null;
};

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
 * One poll round's prices. With the fast lane on (REALTIME_FAST_LANE, fast-lane.ts) they come from GET /api/quotes in
 * groups of 20 in the page's own order, and only a metal still missing its 5 PM ET close asks the POST, which is
 * the one path that reads the database; with it off (or once it answers fast_lane_off) the POST does everything.
 */
async function pollSnapshot(targets: string[], hasBase: (id: string) => boolean): Promise<Snapshot> {
  const lane = sharedLane();
  if (lane && !lane.off) {
    try {
      const snap = await lane.snapshot<Snapshot>(targets);
      const metals = targets.filter((id) => METAL_SYMBOL[id] && !hasBase(id));
      if (metals.length) {
        const withBases = await loadLiveSnapshot({ data: { symbols: metals } }).catch(() => null);
        if (withBases?.bases?.length) snap.bases = withBases.bases;
      }
      return snap;
    } catch (error) {
      if (!(error instanceof LaneOff)) throw error;
    }
  }
  return loadLiveSnapshot({ data: { symbols: targets } });
}

/**
 * Live prices for Yahoo feed symbols (stocks, funds, futures, currencies, in priority order: the first ones get a
 * socket) and Coinbase product ids (coins). kinds overrides the kind guessed from each symbol, for session hours.
 */
export function useLivePrices(symbols: readonly string[], coinIds: readonly string[], options?: { kinds?: Readonly<Record<string, LiveKind>> }): LiveResult {
  const visible = usePageVisible();
  const symKey = symbols.join(",");
  const coinKey = coinIds.join(",");
  const symbolList = useMemo(() => [...new Set(symKey ? symKey.split(",") : [])], [symKey]);
  const coins = useMemo(() => [...new Set(coinKey ? coinKey.split(",") : [])], [coinKey]);

  const states = useRef(new Map<string, PriceState>());
  const windows = useRef(new Map<string, { list: Window[]; fetchedAt: number }>());
  const meta = useRef(new Map<string, { type: string | null; name: string | null }>());
  const lastPolled = useRef(new Map<string, number>());
  /** Day-change bases for symbols whose source sends none (spot gold and silver: the 5 PM ET close), from the poll. */
  const fixedBases = useRef(new Map<string, number>());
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

  // Streamed prices: every symbol of the list rides the tab's shared stream while the tab is shown.
  useEffect(() => {
    const client = sharedStreamClient();
    if (!visible || !client || (!symbolList.length && !coins.length)) return;
    const list = { symbols: symbolList, coins };
    const stop = bridgeLivePrices(client, list, states.current, mergePrice, () => {
      dirty.current = true;
    });
    const off = client.onStats(() => {
      dirty.current = true;
    });
    return () => {
      off();
      stop();
      dirty.current = true;
    };
  }, [symbolList, coins, visible]);

  // Fallback poll for stocks, funds, futures and currencies: everything at first paint, then whatever has no fresh price.
  useEffect(() => {
    if (!visible) return;
    const all = symKey ? [...new Set(symKey.split(","))] : [];
    if (!all.length) return;
    let cancelled = false;
    let running = false;
    const entries = () => all.map((id) => ({ id, kind: kindOf(id, false) }));
    const round = async (limit = POLL_BATCH): Promise<number> => {
      const now = Date.now();
      const targets = pollTargets(entries(), states.current, lastPolled.current, (id, kind) => marketOpen(kind, now, windows.current.get(id)), now, limit);
      if (!targets.length) return 0;
      for (const id of targets) lastPolled.current.set(id, now);
      try {
        const snap = await pollSnapshot(targets, (id) => fixedBases.current.has(id));
        // The answer is kept even when the list changed meanwhile (the price map outlives this effect). Before
        // 2026-12-07 it was dropped, while its symbols stayed marked as asked: on the Live tab, whose list grows a few
        // seconds after load, the futures, VIX, yield, oil and gold tiles then waited 30 s for the next round.
        refused.current = snap.refused;
        viaAlpaca.current = snap.viaAlpaca ?? 0;
        const at = Date.now();
        // A symbol the feed answered for but does not know is not asked for again for ten minutes. A symbol whose
        // request failed (timeout, server error, refusal) is not in missing and is simply asked again next round.
        for (const id of snap.missing) if (!snap.refused) lastPolled.current.set(id, at + 10 * 60_000);
        // A batch that got no answer (a cold server, a slow upstream) is asked again on the next round, a few seconds
        // later, not after the 30-second wait: on 12-07 the Live tab's futures, VIX, yield, oil and gold tiles sat on
        // "no price yet" for 30 s after every load.
        if (!snap.refused) for (const id of snap.failed ?? []) lastPolled.current.delete(id);
        for (const b of snap.bases ?? []) fixedBases.current.set(b.id, b.base);
        for (const q of snap.quotes) {
          meta.current.set(q.id, { type: q.type, name: q.name });
          if (q.windows.length) windows.current.set(q.id, { list: q.windows, fetchedAt: snap.fetchedAt });
          states.current.set(q.id, mergePrice(states.current.get(q.id), { price: q.price, asOf: q.asOf, base: q.prevClose, session: null, source: "poll", receivedAt: at }));
        }
        dirty.current = true;
        if (cancelled) return 0;
      } catch {
        // The next round tries again; lastPolled keeps it from asking at once.
      }
      return targets.length;
    };
    const tick = async (firstPaint: boolean) => {
      if (running) return;
      running = true;
      try {
        // First paint: the first batch (the page's own priority: tiles and the top rows), then everything else in one
        // round. tabs31: until 2026-12-22 the rest went 200 at a time, one round after another, so the Live tab's
        // 1,001 stocks took five rounds (about 3.2 s of quote requests after the first) and its lead's counts changed
        // with each one; now the tail's groups share the lane's workers in one round and the counts change twice.
        if (firstPaint) {
          if ((await round()) && !cancelled) await round(all.length);
        } else await round();
      } finally {
        running = false;
      }
    };
    void tick(true);
    // One quick follow-up after first paint picks up anything whose batch failed.
    const retry = window.setTimeout(() => void tick(false), FIRST_RETRY_MS);
    const id = window.setInterval(() => void tick(false), POLL_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(retry);
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symKey, visible]);

  // tabs34: a coin's first price comes from the page's price board (the same stored read every tab starts with), so the
  // Live tab's Bitcoin and Ether tiles are not "–" for the 3 s the socket or the summary take (live check 04:42: 3.3 s).
  // Price and trade time only: the board's change is from Yahoo's previous close, not the tiles' 24 hours, so the
  // change waits for Coinbase. A streamed tick or the summary replaces it as soon as it is newer.
  useEffect(() => {
    if (!visible || !coins.length) return;
    const lane = sharedLane();
    if (!lane) return;
    const seed = (rows: readonly unknown[]) => {
      const at = Date.now();
      if (seedCoinsFromBoard(rows, coins, states.current, at)) dirty.current = true;
    };
    if (lane.lastBoard) seed(lane.lastBoard.rows);
    return lane.onBoard(seed);
  }, [coins, visible]);

  // Coins with no recent tick: Coinbase's 24-hour summary, one request for all.
  useEffect(() => {
    if (!visible || !coins.length) return;
    let cancelled = false;
    const run = async () => {
      const now = Date.now();
      const need = coins.filter((id) => {
        const s = states.current.get(id);
        // tabs34: a price seeded from the board has no 24-hour base yet; the summary supplies it.
        return !s || s.asOf == null || now - s.asOf > LIVE_MS || s.base == null;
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
    // Give the socket a moment to send its first ticks before asking (tabs27: five seconds until 2026-12-21, so with a
    // silent socket the Live strip's Bitcoin and Ether tiles read "no price yet" for over six).
    const first = window.setTimeout(() => void run(), COIN_FIRST_MS);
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
        const held = states.current.get(id);
        if (!held) continue;
        // A source with no previous close of its own (Pyth's spot metals) is measured from the kept 5 PM ET close.
        const fixed = held.base == null ? fixedBases.current.get(id) : undefined;
        const s = fixed != null ? { ...held, base: fixed } : held;
        const m = meta.current.get(id);
        prices.set(id, { price: s.price, asOf: s.asOf, change: changeOf(s), changeBasis: kind === "coin" ? "24 hours" : fixed != null ? "the 5 PM ET close" : "previous close", status: statuses.get(id) ?? "waiting", source: s.source, kind, instrumentType: m?.type ?? null, name: m?.name ?? null });
      }
      const cov = coverage(entries, states.current, (id) => statuses.get(id) ?? "waiting");
      const client = sharedStreamClient();
      const sockets = client ? socketSummary(client, { symbols: symbolList, coins }) : { stocks: [], coins: null, overflow: [], planned: 0 };
      const socketList = [...sockets.stocks, ...(sockets.coins ? [sockets.coins] : [])];
      setResult({
        prices,
        overflow: sockets.overflow,
        visible: true,
        sockets: { stocks: sockets.stocks, coins: sockets.coins },
        totals: {
          asked: cov.asked,
          streaming: cov.streamedLive,
          live: cov.live,
          delayed: cov.delayed,
          closed: cov.closed,
          waiting: cov.waiting,
          socketsUp: socketList.filter((s) => s === "up").length,
          socketsPlanned: sockets.planned,
          socketsGaveUp: socketList.filter((s) => s === "gave up").length,
          overflow: sockets.overflow.length,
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
  }, [symKey, coins, symbolList, visible]);

  return result;
}
