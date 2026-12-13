// The pure parts of the wide live monitor: how symbols are split across streaming sockets, how ticks and polled
// prices are merged, whether a price counts as live, delayed or closed, what the page counts, how often a socket is
// retried, and which symbols the fallback poll should ask for. Nothing here opens a socket or makes a request, so
// every rule can be tested with fixtures (src/lib/live-hub.test.ts).

export type LiveKind = "stock" | "fund" | "future" | "fx" | "coin";
export type LiveStatus = "live" | "delayed" | "closed" | "waiting";

/** Symbols one Yahoo streaming socket is asked to carry. A starting guess, not a published limit: see the report. */
export const YAHOO_PER_SOCKET = 200;
/** The most Yahoo streaming sockets one page opens. Symbols past PER_SOCKET x MAX_SOCKETS are polled instead. */
export const YAHOO_MAX_SOCKETS = 6;
/** Coinbase product ids sent in one subscribe message on the single Coinbase socket. */
export const COIN_PER_MESSAGE = 100;
/** A price is live only when its trade happened this recently. */
export const LIVE_MS = 60_000;

/** One trading window in milliseconds since 1970: [start, end). */
export type Window = { start: number; end: number };

/** What is known about one market's latest price. */
export type PriceState = {
  price: number;
  /** Time of the trade or quote the price comes from, in ms; null when the source gives no time. */
  asOf: number | null;
  /** The level the day's change is measured from: the previous close, or for coins the price 24 hours ago. */
  base: number | null;
  /** Yahoo's session field on the last streamed tick: 0 pre-market, 1 regular, 2 after hours, 3 extended. */
  session: number | null;
  source: "stream" | "poll";
  /** When this page received the price, in ms. */
  receivedAt: number;
};

/**
 * Splits a symbol list into socket-sized groups, keeping the list's order (so the most important symbols, placed
 * first, get a socket) and dropping repeats and blanks. Symbols past the last socket come back as overflow.
 */
export function groupSymbols(symbols: readonly string[], perSocket = YAHOO_PER_SOCKET, maxSockets = YAHOO_MAX_SOCKETS): { groups: string[][]; overflow: string[] } {
  const size = Math.max(1, Math.floor(perSocket));
  const most = Math.max(0, Math.floor(maxSockets));
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of symbols) {
    const symbol = raw.trim();
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    unique.push(symbol);
  }
  const groups: string[][] = [];
  for (let i = 0; i < unique.length && groups.length < most; i += size) groups.push(unique.slice(i, i + size));
  return { groups, overflow: unique.slice(size * most) };
}

/** Plain chunking, for subscribe messages and poll batches. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const step = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += step) out.push(items.slice(i, i + step));
  return out;
}

/**
 * Merges a new price into what is known. A price with an older trade time than the one held is ignored (a slow poll
 * must not overwrite a newer streamed tick); a price with no time only fills a gap. The base is kept when the newer
 * price does not carry one.
 */
export function mergePrice(cur: PriceState | undefined, next: PriceState): PriceState {
  if (!Number.isFinite(next.price) || next.price <= 0) return cur ?? next;
  if (!cur) return next;
  if (next.asOf == null) {
    if (cur.asOf != null) return cur.base == null && next.base != null ? { ...cur, base: next.base } : cur;
  } else if (cur.asOf != null && next.asOf < cur.asOf) {
    return cur.base == null && next.base != null ? { ...cur, base: next.base } : cur;
  }
  return { ...next, base: next.base ?? cur.base, session: next.source === "stream" ? next.session : cur.session };
}

/** Change from the base, as a fraction (0.012 is +1.2%). */
export function changeOf(state: PriceState | undefined): number | null {
  if (!state || state.base == null || !(state.base > 0)) return null;
  const change = state.price / state.base - 1;
  return Number.isFinite(change) ? change : null;
}

const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" });
const DAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Day of week (0 Sunday) and minute of the day in New York. */
export function newYorkClock(ms: number): { day: number; minute: number } {
  let day = 0;
  let hour = 0;
  let minute = 0;
  for (const part of ET.formatToParts(new Date(ms))) {
    if (part.type === "weekday") day = DAYS[part.value] ?? 0;
    if (part.type === "hour") hour = Number(part.value) % 24;
    if (part.type === "minute") minute = Number(part.value);
  }
  return { day, minute: hour * 60 + minute };
}

/**
 * Whether a market trades at this moment by the clock alone, for when the feed has sent no trading window. US stocks
 * and funds: weekdays 4:00 to 20:00 New York time (pre-market through after-hours). Currencies: Sunday 17:00 to Friday
 * 17:00. Futures: Sunday 18:00 to Friday 17:00 with the daily 17:00 to 18:00 pause. Coins: always. Exchange holidays are
 * not known to this rule; the feed's own window, when there is one, covers them.
 */
export function openByClock(kind: LiveKind, ms: number): boolean {
  if (kind === "coin") return true;
  const { day, minute } = newYorkClock(ms);
  if (kind === "stock" || kind === "fund") return day >= 1 && day <= 5 && minute >= 4 * 60 && minute < 20 * 60;
  if (kind === "fx") {
    if (day === 6) return false;
    if (day === 0) return minute >= 17 * 60;
    if (day === 5) return minute < 17 * 60;
    return true;
  }
  // Futures.
  if (day === 6) return false;
  if (day === 0) return minute >= 18 * 60;
  if (day === 5) return minute < 17 * 60;
  return minute < 17 * 60 || minute >= 18 * 60;
}

/** How long a trading window read from the feed is trusted before the clock rule takes over again. */
export const WINDOW_TRUST_MS = 30 * 60_000;

/** Whether the market is open now: by the feed's own trading windows while they are recent, else by the clock. */
export function marketOpen(kind: LiveKind, now: number, windows?: { list: Window[]; fetchedAt: number } | null): boolean {
  if (kind === "coin") return true;
  if (windows && windows.list.length && now - windows.fetchedAt <= WINDOW_TRUST_MS) {
    return windows.list.some((w) => w.end > w.start && now >= w.start && now < w.end);
  }
  return openByClock(kind, now);
}

/**
 * Live: a trade within the last minute while the market's session is open (the streamed tick's own session field
 * counts as proof of a session). Delayed: the market is open but the newest price is older than that, or has no time.
 * Closed: the market is not trading, so the price shown is the last one before it shut. Waiting: no price yet.
 */
export function priceStatus(state: PriceState | undefined, kind: LiveKind, now: number, windows?: { list: Window[]; fetchedAt: number } | null, liveMs = LIVE_MS): LiveStatus {
  if (!state) return "waiting";
  const open = marketOpen(kind, now, windows);
  const fresh = state.asOf != null && now - state.asOf <= liveMs && state.asOf - now <= 5_000;
  const sessionSaysOpen = state.source === "stream" && state.session != null && state.session >= 1 && state.session <= 3;
  if (fresh && (open || sessionSaysOpen)) return "live";
  return open ? "delayed" : "closed";
}

export type Coverage = { asked: number; live: number; delayed: number; closed: number; waiting: number; streamedLive: number; newestTickAt: number | null };

/** Counts for the page's top line. newestTickAt is when this page last received a streamed tick. */
export function coverage(entries: ReadonlyArray<{ id: string; kind: LiveKind }>, states: ReadonlyMap<string, PriceState>, statusOf: (id: string, kind: LiveKind) => LiveStatus): Coverage {
  const out: Coverage = { asked: 0, live: 0, delayed: 0, closed: 0, waiting: 0, streamedLive: 0, newestTickAt: null };
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.asked++;
    const status = statusOf(entry.id, entry.kind);
    out[status]++;
    const state = states.get(entry.id);
    if (status === "live" && state?.source === "stream") out.streamedLive++;
    if (state?.source === "stream" && (out.newestTickAt == null || state.receivedAt > out.newestTickAt)) out.newestTickAt = state.receivedAt;
  }
  return out;
}

/** A socket's run of failures. `slow` is set once the fast retries are spent: it is then retried on the slow schedule. */
export type SocketHealth = { failures: number; slow: boolean };
/**
 * Fast retries double from baseMs up to maxMs for the first fastTries refusals; after that the socket is never left
 * for good (2026-12-13: a tab whose four feeds had all been "given up" never came back without a reload), it is retried
 * on a slow schedule from slowMinMs doubling to slowMaxMs, each wait spread by +/- jitter so many tabs do not knock
 * on the host at the same moment.
 */
export const BACKOFF = { baseMs: 2_000, maxMs: 60_000, fastTries: 6, slowMinMs: 30_000, slowMaxMs: 5 * 60_000, jitter: 0.2 };

/**
 * What to do after a socket closes. A close this page asked for (tab hidden, page left) changes nothing and is not
 * retried here. A socket that delivered prices before closing starts over at the shortest wait. One that closed
 * without a single price counts as a refusal; the wait doubles each time, and after fastTries refusals in a row it
 * moves to the slow schedule (about 30 s growing to 5 min, with jitter). There is always a next try: retryInMs is null
 * only for a close this page asked for. `random` is injected for tests (0.5 means no jitter).
 */
export function afterClose(health: SocketHealth, close: { byUs: boolean; gotData: boolean }, opts = BACKOFF, random: () => number = Math.random): { health: SocketHealth; retryInMs: number | null } {
  if (close.byUs) return { health, retryInMs: null };
  const failures = close.gotData ? 0 : health.failures + 1;
  if (failures < opts.fastTries) return { health: { failures, slow: false }, retryInMs: Math.min(opts.maxMs, opts.baseMs * 2 ** failures) };
  const wait = Math.min(opts.slowMaxMs, opts.slowMinMs * 2 ** (failures - opts.fastTries));
  const spread = 1 + opts.jitter * (2 * Math.min(1, Math.max(0, random())) - 1);
  return { health: { failures, slow: true }, retryInMs: Math.round(wait * spread) };
}

/** How often the fallback poll re-asks for a symbol with no streamed price: while its market is open, and while shut. */
export const POLL_OPEN_MS = 30_000;
export const POLL_CLOSED_MS = 5 * 60_000;

/**
 * Which symbols the fallback poll should ask for now, most needed first: those with no price at all, then open
 * markets whose newest price is over a minute old, then shut markets not checked in a while. Symbols with a live
 * streamed price are never polled.
 */
export function pollTargets(
  entries: ReadonlyArray<{ id: string; kind: LiveKind }>,
  states: ReadonlyMap<string, PriceState>,
  lastPolled: ReadonlyMap<string, number>,
  isOpen: (id: string, kind: LiveKind) => boolean,
  now: number,
  limit: number,
): string[] {
  const none: string[] = [];
  const stale: string[] = [];
  const shut: string[] = [];
  const seen = new Set<string>();
  for (const { id, kind } of entries) {
    if (seen.has(id)) continue;
    seen.add(id);
    const state = states.get(id);
    const polled = lastPolled.get(id);
    if (!state) {
      if (polled == null || now - polled >= POLL_OPEN_MS) none.push(id);
      continue;
    }
    // A fresh price with no previous close (a Pyth tick, which carries none) is still polled, for the day's change.
    const fresh = state.asOf != null && now - state.asOf <= LIVE_MS && state.base != null;
    if (fresh) continue;
    const open = isOpen(id, kind);
    const wait = open ? POLL_OPEN_MS : POLL_CLOSED_MS;
    if (polled != null && now - polled < wait) continue;
    (open ? stale : shut).push(id);
  }
  return [...none, ...stale, ...shut].slice(0, Math.max(0, limit));
}

/** Yahoo's feed symbol to a kind, when nothing better is known: "=X" currencies, "=F" futures, "-USD" coins. */
export function kindOfFeedSymbol(symbol: string): LiveKind {
  if (symbol.endsWith("=X")) return "fx";
  if (symbol.endsWith("=F")) return "future";
  if (/-USD$/.test(symbol)) return "coin";
  return "stock";
}

/** Yahoo's instrumentType to a kind, or null when it says nothing useful. */
export function kindOfInstrumentType(type: string | null | undefined): LiveKind | null {
  switch ((type ?? "").toUpperCase()) {
    case "EQUITY":
      return "stock";
    case "ETF":
    case "MUTUALFUND":
      return "fund";
    case "FUTURE":
      return "future";
    case "CURRENCY":
      return "fx";
    case "CRYPTOCURRENCY":
      return "coin";
    default:
      return null;
  }
}

export type CoinTick = { id: string; price: number; time: number | null; open24h: number | null };

/** Reads one Coinbase ticker message; null for anything that is not a usable price. */
export function readCoinbaseFrame(data: string): CoinTick | null {
  let msg: { type?: string; product_id?: string; price?: string; time?: string; open_24h?: string };
  try {
    msg = JSON.parse(data) as typeof msg;
  } catch {
    return null;
  }
  if (!msg || msg.type !== "ticker" || typeof msg.product_id !== "string" || typeof msg.price !== "string") return null;
  const price = Number(msg.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const time = typeof msg.time === "string" ? Date.parse(msg.time) : NaN;
  const open = msg.open_24h != null ? Number(msg.open_24h) : NaN;
  return { id: msg.product_id, price, time: Number.isFinite(time) ? time : null, open24h: Number.isFinite(open) && open > 0 ? open : null };
}

export type GridRow = { id: string; symbol: string; name: string; kind: LiveKind; rank: number; price: number | null; change: number | null; age: number | null; status: LiveStatus };
export type SortKey = "rank" | "symbol" | "name" | "price" | "change" | "age";

/** Search over symbol and name, case-blind; every word of the query must match. */
export function filterRows<T extends { symbol: string; name: string; id: string }>(rows: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows.slice();
  return rows.filter((row) => {
    const hay = `${row.symbol} ${row.id} ${row.name}`.toLowerCase();
    return words.every((word) => hay.includes(word));
  });
}

/** Sorts grid rows; rows with no value for the key always go last, whichever the direction. */
export function sortRows(rows: readonly GridRow[], key: SortKey, dir: "asc" | "desc"): GridRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const value = (row: GridRow): number | string | null => (key === "symbol" ? row.symbol : key === "name" ? row.name : row[key]);
  return rows.slice().sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x == null && y == null) return a.rank - b.rank;
    if (x == null) return 1;
    if (y == null) return -1;
    const cmp = typeof x === "string" && typeof y === "string" ? x.localeCompare(y) : (x as number) - (y as number);
    return cmp !== 0 ? sign * cmp : a.rank - b.rank;
  });
}

/** "4 s", "3 min", "2 h", "5 d": the age of a price in plain words. */
export function ageText(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return "no time";
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}
