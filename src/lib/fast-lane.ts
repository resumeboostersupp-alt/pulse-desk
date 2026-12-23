// The fast lane (realtime stage B, built as assets2-a, 2026-12-14): prices for rows the browser cannot stream, and the
// board itself, served by GET routes whose answers the edge shares for a few seconds, with no database on the request
// path. Pure rules here (tested in fast-lane.test.ts); the route is src/routes/api/quotes.ts.
//
// - Off unless REALTIME_FAST_LANE=on: the page then keeps its old server-function reads.
// - The browser asks in groups of FAST_LANE.group symbols, in its own order, so the same list opened again hits the
//   same cached address (the edge keeps it s-maxage seconds and serves a stale copy while it refreshes).
// - Each host the lane reads from has an hourly ceiling; past it the lane answers only what memory holds.
// - The board's cross-instance copy in kv is written only inside the collector's database window (tick.ts
//   tickWindowOpen) and never read on the request path: the edge cache shares the board between instances instead.
import { tickWindowOpen } from "./tick-window.ts";

export const FAST_LANE = {
  /** Symbols per quote request (the spark endpoint's batch). */
  group: 20,
  /** How long the edge shares a quote answer, and how long past that it may serve it while refreshing. */
  quoteMaxAgeS: 15,
  quoteSwrS: 30,
  /** The board: shared a little longer (its rows carry their own trade times; the stream overlays them). */
  boardMaxAgeS: 15,
  boardSwrS: 45,
  /** Outside requests this lane may make per host per hour, per server instance. */
  ceilings: { "query1.finance.yahoo.com": 3_000, "api.exchange.coinbase.com": 1_200 } as Record<string, number>,
  /** The board's kv copy is rewritten at most this often, and only inside the database window. */
  boardKvEveryMs: 10 * 60_000,
};

export const SYMBOL = /^[A-Z0-9.^=-]{1,24}$/;
export const BOARD_KINDS = ["equity", "crypto", "futures", "fx"] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

/** Whether the lane is switched on (REALTIME_FAST_LANE=on). */
export function fastLaneOn(env: Record<string, string | undefined> | undefined): boolean {
  return (env?.REALTIME_FAST_LANE ?? "").trim().toLowerCase() === "on";
}

/** The `s` parameter: symbols, upper-cased, deduped, sorted, at most one group. Null when any is malformed or too many. */
export function parseSymbols(raw: string | null): string[] | null {
  if (raw == null) return null;
  const list = [...new Set(raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))].sort();
  if (!list.length || list.length > FAST_LANE.group || !list.every((s) => SYMBOL.test(s))) return null;
  return list;
}

/**
 * The browser's groups: the wanted symbols in the order given (the page's own priority), cut every FAST_LANE.group and
 * sorted inside each group. A list opened twice makes the same addresses, so the edge still shares its first answers.
 * Until 2026-12-21 (tabs27) the page's whole list was sorted and cut instead: the 200 symbols of one round were spread
 * over nearly every group of the Live tab's list, so each of its seven rounds asked for the whole list again and most of
 * each answer was dropped (the live check's waterfall filled up at 165 quote requests a visit).
 */
export function groupsOf(symbols: readonly string[]): string[][] {
  const list = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter((s) => SYMBOL.test(s)))];
  const out: string[][] = [];
  for (let i = 0; i < list.length; i += FAST_LANE.group) out.push(list.slice(i, i + FAST_LANE.group).sort());
  return out;
}

/** Cache headers for a shared answer: the browser keeps it briefly, the edge longer (Vercel reads CDN-Cache-Control). */
export function sharedCache(maxAgeS: number, swrS: number): Record<string, string> {
  return {
    "cache-control": `public, max-age=${Math.min(5, maxAgeS)}, stale-while-revalidate=${swrS}`,
    "cdn-cache-control": `public, s-maxage=${maxAgeS}, stale-while-revalidate=${swrS}`,
  };
}

/** Outside requests per host in the current clock hour, against the ceilings. One per server instance. */
export class HourBudget {
  private hour = -1;
  private used = new Map<string, number>();
  private refused = new Map<string, number>();
  private ceilings: Record<string, number>;
  constructor(ceilings: Record<string, number> = FAST_LANE.ceilings) {
    this.ceilings = ceilings;
  }
  private roll(now: number) {
    const h = Math.floor(now / 3_600_000);
    if (h !== this.hour) {
      this.hour = h;
      this.used.clear();
      this.refused.clear();
    }
  }
  /** True when `n` more requests to `host` fit in this hour's ceiling (a host with no ceiling is not limited). */
  allows(host: string, n: number, now: number): boolean {
    this.roll(now);
    const cap = this.ceilings[host];
    return cap == null || (this.used.get(host) ?? 0) + n <= cap;
  }
  spend(host: string, n: number, now: number) {
    this.roll(now);
    if (n > 0) this.used.set(host, (this.used.get(host) ?? 0) + n);
  }
  /** A call that wanted to ask and was held back by the ceiling. */
  holdBack(host: string, now: number) {
    this.roll(now);
    this.refused.set(host, (this.refused.get(host) ?? 0) + 1);
  }
  snapshot(now: number): Array<{ host: string; used: number; ceiling: number | null; heldBack: number }> {
    this.roll(now);
    const hosts = new Set([...Object.keys(this.ceilings), ...this.used.keys()]);
    return [...hosts].sort().map((host) => ({ host, used: this.used.get(host) ?? 0, ceiling: this.ceilings[host] ?? null, heldBack: this.refused.get(host) ?? 0 }));
  }
}

/** Whether the board's kv copy may be written now: inside the database window, and not written for a while. */
export function boardKvWriteDue(now: number, lastWrite: number | null): boolean {
  return tickWindowOpen(new Date(now)) && (lastWrite == null || now - lastWrite >= FAST_LANE.boardKvEveryMs);
}

type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
type LaneSnapshot = { quotes: Array<{ id: string }>; fetchedAt: number; missing: string[]; failed: string[]; refused: boolean; viaAlpaca?: number };

/** Quote requests one page keeps in flight at once (tabs31: was 4). */
export const LANE_PARALLEL = 8;

/** Thrown when the server says the lane is off: the page then uses its server functions for the rest of the visit. */
export class LaneOff extends Error {}

/** The browser's side of the lane. One per page; `off` latches after the first fast_lane_off answer. */
export class LaneClient {
  off = false;
  private fetcher: FetchLike;
  private parallel: number;
  /**
   * tabs31: eight quote requests at a time (was four). The Live tab's first paint asks about 60 groups of 20; at four
   * the live check's waterfall ran 15 waves of about 150 ms. The number of requests, and so of outside reads, is the
   * same; each group is still one edge-shared address under the same hourly ceilings.
   */
  constructor(fetcher: FetchLike, parallel = LANE_PARALLEL) {
    this.fetcher = fetcher;
    this.parallel = parallel;
  }
  private async get(url: string): Promise<unknown> {
    if (this.off) throw new LaneOff("fast lane off");
    const res = await this.fetcher(url, { headers: { accept: "application/json" } });
    if (res.status === 404) {
      this.off = true;
      throw new LaneOff("fast lane off");
    }
    if (!res.ok) throw new Error(`fast lane ${res.status}`);
    return res.json();
  }
  /**
   * tabs34: the last whole board this page read, and who wants to hear of the next one. The Live tab's coin tiles take
   * their first price from it (useLivePrices) instead of showing "–" until Coinbase's socket or summary answers.
   */
  lastBoard: { rows: readonly unknown[]; at: number } | null = null;
  private boardListeners = new Set<(rows: readonly unknown[]) => void>();
  /** Calls fn with each whole board read from now on; returns the unsubscribe. */
  onBoard(fn: (rows: readonly unknown[]) => void): () => void {
    this.boardListeners.add(fn);
    return () => void this.boardListeners.delete(fn);
  }
  /** The board's rows for one kind or all. */
  async board<T>(kind: string | null): Promise<T[]> {
    const rows = await this.get(`/api/quotes?board=${kind ?? "all"}`);
    const list = Array.isArray(rows) ? (rows as T[]) : [];
    if (kind == null && list.length) {
      this.lastBoard = { rows: list, at: Date.now() };
      for (const fn of [...this.boardListeners]) fn(list);
    }
    return list;
  }
  /**
   * A snapshot for the wanted symbols, asked in groups of FAST_LANE.group in the order given, a few at a time, merged.
   * A group that fails puts its wanted symbols in failed (asked again next round); a LaneOff stops the whole call.
   */
  async snapshot<S extends LaneSnapshot>(wanted: readonly string[]): Promise<S> {
    const groups = groupsOf(wanted);
    const want = new Set(wanted.map((s) => s.toUpperCase()));
    const merged = { quotes: [] as S["quotes"], fetchedAt: 0, missing: [] as string[], failed: [] as string[], refused: false, viaAlpaca: 0 };
    let next = 0;
    let stop: unknown = null;
    const worker = async () => {
      while (next < groups.length && !stop) {
        const group = groups[next++];
        try {
          const snap = (await this.get(`/api/quotes?s=${group.map(encodeURIComponent).join(",")}`)) as S;
          merged.quotes.push(...snap.quotes.filter((q) => want.has(q.id)));
          merged.missing.push(...snap.missing.filter((s) => want.has(s)));
          merged.failed.push(...snap.failed.filter((s) => want.has(s)));
          merged.refused ||= snap.refused;
          merged.viaAlpaca += snap.viaAlpaca ?? 0;
          merged.fetchedAt = Math.max(merged.fetchedAt, snap.fetchedAt);
        } catch (error) {
          if (error instanceof LaneOff) stop = error;
          else merged.failed.push(...group.filter((s) => want.has(s)));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.parallel, groups.length) }, worker));
    if (stop) throw stop;
    return { ...merged, fetchedAt: merged.fetchedAt || Date.now() } as unknown as S;
  }
}

let sharedClient: LaneClient | null = null;
/** The page's one lane client (null on the server). */
export function sharedLane(): LaneClient | null {
  if (typeof window === "undefined" || typeof fetch !== "function") return null;
  sharedClient ??= new LaneClient((url, init) => fetch(url, init));
  return sharedClient;
}
