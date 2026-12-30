// One pacer per exchange host, shared by every caller in this server process: the bets list walk, grading, the live
// quotes a page asks for, the trade tapes (a later builder), and everything else. Each request names its share; each
// share has its own ceiling, and the host as a whole has a stricter one, so no single caller can use up the host and
// the total stays far under what the exchange publishes. Pure apart from the clock, which every function takes.
//
// Published limits (read 2026-12-08):
//  - Kalshi, Basic tier: 20 reads a second (docs.kalshi.com, "Rate Limits and Tiers"; not re-read from this machine,
//    which Kalshi refuses: the figure is the one the site was built against). We pace at 2.5 a second, one eighth of
//    it: the spacing (400 ms) Kalshi has accepted without a refusal since 2026-12-02.
//  - Polymarket (https://docs.polymarket.com/quickstart/introduction/rate-limits): Gamma /markets 300 per 10 s,
//    /events 500 per 10 s; CLOB /books 500 per 10 s, /prices-history 1,000 per 10 s, /book 1,500 per 10 s; Data API
//    /v2 800 per 10 s, /v2/trades 300 per 10 s. The tightest that each host serves us (30 a second) is six times what
//    we allow (5 a second, 4 for the Data API). Over the limit Polymarket queues rather than refuses.
//
// Shares are ceilings, not reservations: they add up to more than the host's own rate, which is the real cap. A share
// left idle is free for the others; a busy one cannot take more than its ceiling.
//
// kpm3-a: that queue is one server process's. For Kalshi the request then takes its turn in the site's one line
// (exchange-queue.ts), the same spacing over every process together, so the figure above is now the whole site's.
import { forVisitor, lineWritten, siteTurn, VISITOR_WAIT_MS } from "./exchange-queue.ts";

export type Share = "lists" | "grading" | "live" | "trades" | "other";
export const SHARES: readonly Share[] = ["lists", "grading", "live", "trades", "other"];
export type Exchange = "kalshi" | "polymarket";

export type HostPlan = {
  exchange: Exchange;
  /** The exchange's own published limit that applies to the busiest endpoint we use on this host, per second. */
  publishedPerSec: number | null;
  /** Requests a second this server allows to the host, all shares together. */
  ratePerSec: number;
  /** Each share's ceiling, requests a second. */
  shares: Record<Share, number>;
  /** How many requests a share may send back to back (still spaced by the host's own rate) before its ceiling applies. Default: one second's worth, at least one. */
  burst?: Partial<Record<Share, number>>;
};

export const PLANS: Record<string, HostPlan> = {
  "api.elections.kalshi.com": { exchange: "kalshi", publishedPerSec: 20, ratePerSec: 2.5, shares: { lists: 2.5, grading: 1.5, live: 1, trades: 1.25, other: 2.5 }, burst: { live: 6, other: 6, grading: 3, trades: 3 } },
  "gamma-api.polymarket.com": { exchange: "polymarket", publishedPerSec: 30, ratePerSec: 5, shares: { lists: 5, grading: 3, live: 1, trades: 1, other: 3 } },
  "clob.polymarket.com": { exchange: "polymarket", publishedPerSec: 50, ratePerSec: 5, shares: { lists: 3, grading: 2, live: 1, trades: 2, other: 3 } },
  "data-api.polymarket.com": { exchange: "polymarket", publishedPerSec: 30, ratePerSec: 4, shares: { lists: 2, grading: 1, live: 1, trades: 2, other: 2 } },
  // No published limit: one a second.
  "xtracker.polymarket.com": { exchange: "polymarket", publishedPerSec: null, ratePerSec: 1, shares: { lists: 1, grading: 1, live: 0.5, trades: 0.5, other: 1 } },
};

export const planOf = (host: string): HostPlan | null => PLANS[host.toLowerCase()] ?? null;
export const exchangeOfHost = (host: string): Exchange | null =>
  /(^|\.)kalshi\.com$/i.test(host) ? "kalshi" : /(^|\.)polymarket\.com$/i.test(host) ? "polymarket" : null;

/**
 * Where a refusal applies. Kalshi counts every request from a caller together, so a refusal pauses the whole host.
 * Polymarket limits each endpoint on its own, so a refusal pauses only that endpoint ("gamma-api.polymarket.com/markets").
 */
export function pauseKey(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "";
  }
  if (exchangeOfHost(u.host) !== "polymarket") return u.host;
  const parts = u.pathname.split("/").filter(Boolean);
  const head = parts[0] === "v2" || parts[0] === "api" ? parts.slice(0, 2) : parts.slice(0, 1);
  return head.length ? `${u.host}/${head.join("/")}` : u.host;
}

/**
 * Seconds the exchange asked us to wait (Retry-After: delta-seconds or an HTTP date), or null. Kept between 1 second
 * and an hour so a strange header can neither hammer the host nor stop it for days.
 */
export function retryAfterSec(header: string | null | undefined, now = Date.now()): number | null {
  if (!header) return null;
  const s = header.trim();
  let sec: number;
  if (/^\d+(\.\d+)?$/.test(s)) sec = Number(s);
  else {
    const t = Date.parse(s);
    if (!Number.isFinite(t)) return null;
    sec = (t - now) / 1000;
  }
  if (!Number.isFinite(sec)) return null;
  return Math.min(3600, Math.max(1, Math.ceil(sec)));
}

// ------------------------------------------------------------------ the queue (GCRA: a token bucket kept as one time)

/** Per host, the turns already handed out (times, ascending); per host and share, the share's GCRA time. */
export type PacerState = { host: Map<string, number[]>; share: Map<string, number> };
export const newPacerState = (): PacerState => ({ host: new Map(), share: new Map() });
const state = newPacerState();

/** The first time at or after `from` that is at least `gap` from every turn already handed out. */
function firstFree(slots: number[], from: number, gap: number): number {
  let t = from;
  for (const s of slots) {
    if (s <= t - gap) continue;
    if (s >= t + gap) break;
    t = s + gap;
  }
  return t;
}

function shareReady(host: string, share: Share, plan: HostPlan, now: number, s: PacerState): { at: number; gap: number; tat: number } {
  const shareRate = Math.max(0.01, plan.shares[share] ?? plan.shares.other);
  const gap = 1000 / shareRate;
  // A share may send its burst back to back (by default one second's worth, at least one), then no faster than its ceiling.
  const burst = Math.max(0, Math.floor(plan.burst?.[share] ?? shareRate) - 1) * gap;
  const tat = s.share.get(`${host}|${share}`) ?? 0;
  return { at: Math.max(now, tat - burst), gap, tat };
}

/**
 * When a request to `host` for `share` may go, reserving that turn. A host with no plan goes at once. Turns at a host
 * are at least 1 / ratePerSec apart, whichever share holds them (a share waiting for its own ceiling does not hold
 * up the others); within it, each share goes no faster than its ceiling. Pure: the clock and the state are passed in.
 */
export function reserve(host: string, share: Share, now: number, s: PacerState = state): { at: number; wait: number } {
  const plan = planOf(host);
  if (!plan) return { at: now, wait: 0 };
  const hostGap = 1000 / plan.ratePerSec;
  const ready = shareReady(host, share, plan, now, s);
  const slots = (s.host.get(host) ?? []).filter((t) => t > now - hostGap);
  const at = firstFree(slots, ready.at, hostGap);
  slots.push(at);
  slots.sort((x, y) => x - y);
  s.host.set(host, slots);
  s.share.set(`${host}|${share}`, Math.max(ready.tat, at) + ready.gap);
  return { at, wait: at - now };
}

/** When the next request for this share could go, without reserving it. */
export function peek(host: string, share: Share, now: number, s: PacerState = state): number {
  const plan = planOf(host);
  if (!plan) return now;
  const hostGap = 1000 / plan.ratePerSec;
  return firstFree((s.host.get(host) ?? []).filter((t) => t > now - hostGap), shareReady(host, share, plan, now, s).at, hostGap);
}

/**
 * Waits for this request's turn. Returns false without waiting (and without taking a turn) when the turn is more
 * than `maxWaitMs` away: the caller then uses what it has stored. Counted as "skipped"; a turn taken is counted as sent.
 */
export async function takeTurn(url: string, share: Share = "other", maxWaitMs = 6000, now = Date.now(), caller?: string): Promise<boolean> {
  let host = "";
  try {
    host = new URL(url).host;
  } catch {
    return true;
  }
  if (!planOf(host)) return true;
  // kpm3-a2: nobody looking at a page waits longer than two seconds for a turn at Kalshi.
  const most = host === "api.elections.kalshi.com" && forVisitor() ? Math.min(maxWaitMs, VISITOR_WAIT_MS) : maxWaitMs;
  if (peek(host, share, now) - now > most) {
    count(host, share, "skipped", now);
    return false;
  }
  const { wait } = reserve(host, share, now);
  if (wait > 0) await sleep(wait);
  // kpm3-a: then the whole site's line, which also says when another process has just been turned away.
  const turn = await siteTurn(host, 1000 / planOf(host)!.ratePerSec, Math.max(0, most - wait), pathShape(url));
  if (turn.kind === "paused") {
    onPause?.(host, turn.at, turn.until);
    return false;
  }
  if (turn.kind === "full") {
    count(host, share, "skipped", now);
    return false;
  }
  if (turn.kind === "alone" && host === "api.elections.kalshi.com") count(host, share, "alone", now);
  // Counted when the turn is taken: every caller that takes a turn sends its request straight after.
  count(host, share, "sent", now, pathShape(url), caller);
  if (turn.kind === "turn" && turn.wait > 0) await sleep(turn.wait);
  return true;
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Told when the site's line says another process was turned away (bets-guard.ts keeps the pauses). */
let onPause: ((host: string, at: number, until: number) => void) | null = null;
export function whenPaused(fn: typeof onPause): void {
  onPause = fn;
}

/** For tests: forget the queue and the counts. */
export function forgetPacer(): void {
  state.host.clear();
  state.share.clear();
  buckets.clear();
  lastRetry.clear();
}

// ------------------------------------------------------------------ counts, for the health page

/** Ten-minute buckets. */
export const BUCKET_MS = 10 * 60_000;
/**
 * Shares, refusals and skips by name; audit13: also each request's endpoint shape, under "@<share> <shape>". audit22: a
 * refusal's shape under "!<share> <shape>", and a request from a caller that names itself under "#<caller> <shape>"
 * (kept beside its "@" count, never instead of it, so the share and shape totals are unchanged). audit25: a refusal of a
 * request from a caller that names itself under "%<caller> <shape>", beside its "!" count.
 */
type Tally = Partial<Record<Share | "refused" | "skipped" | "alone", number>> & { [path: `@${string}` | `!${string}` | `#${string}` | `%${string}`]: number | undefined };
/** bucket start (ms) -> exchange -> tally */
const buckets = new Map<number, Partial<Record<Exchange, Tally>>>();
const lastRetry = new Map<Exchange, { at: number; sec: number | null; key: string }>();

/** "alone" (kpm3-a): sent at the process's own pace because the site's line could not be asked; counted beside "sent". */
export type Outcome = "sent" | "refused" | "skipped" | "alone";

/**
 * audit22: the callers that name themselves in the shape counts. "/markets?event_ticker&status" is asked by the Weather
 * board, the props book line and the Economy and Climate cards (market.functions.ts), so its day count could not say
 * whose it was (audit21's hourByPath rose with no way to pin it); the first two name themselves and the rest of the
 * shape is the cards' and every other untagged caller's.
 */
export const CALLERS = ["weather board", "props book", "props gate", "grade crowd", "btc quote", "matched pairs"] as const;
export type Caller = (typeof CALLERS)[number];

/**
 * audit13: a request's endpoint with its ids taken out ("/markets/*", "/markets?tickers", "/series/*",
 * "/events?series_ticker"), so the day's requests can be told apart within a share. 6,380 of Kalshi's 7,498 requests on
 * 2026-12-22 were "other" and nothing said what they were. The ids are never kept.
 */
export function pathShape(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "?";
  }
  const parts = u.pathname.replace(/^\/trade-api\/v2/, "").split("/").filter(Boolean);
  const NAMED = new Set(["markets", "events", "series", "exchange", "orderbook", "candlesticks", "trades", "books", "book", "prices-history", "status", "schedule", "announcements", "historical", "v2", "api", "milestones", "multivariate_event_collections", "structured_targets"]);
  const path = parts.map((x) => (NAMED.has(x) ? x : "*")).join("/");
  const keys = ["tickers", "event_ticker", "series_ticker", "id", "cursor", "status"].filter((k) => u.searchParams.has(k));
  return `/${path}${keys.length ? `?${keys.slice(0, 2).join("&")}` : ""}`.slice(0, 60);
}

/**
 * Counts one request (sent), one refusal, or one request not sent because its share had no turn soon enough. audit22: a
 * refusal with its shape is also counted by shape ("!"), and a sent request from a named caller by caller ("#"): a
 * caller tag is a short fixed name from the caller's own code (CALLERS), never an id.
 */
export function count(host: string, share: Share, outcome: Outcome, now = Date.now(), path?: string, caller?: string): void {
  const ex = exchangeOfHost(host);
  if (!ex) return;
  const b = Math.floor(now / BUCKET_MS) * BUCKET_MS;
  const bucket = buckets.get(b) ?? {};
  const t = (bucket[ex] ??= {});
  const k = outcome === "sent" ? share : outcome;
  t[k] = (t[k] ?? 0) + 1;
  if (outcome === "sent" && path) {
    const pk = `@${share} ${path}` as const;
    t[pk] = (t[pk] ?? 0) + 1;
    if (caller && (CALLERS as readonly string[]).includes(caller)) {
      const ck = `#${caller} ${path}` as const;
      t[ck] = (t[ck] ?? 0) + 1;
    }
  }
  if (outcome === "refused" && path) {
    const rk = `!${share} ${path}` as const;
    t[rk] = (t[rk] ?? 0) + 1;
    if (caller && (CALLERS as readonly string[]).includes(caller)) {
      const fk = `%${caller} ${path}` as const;
      t[fk] = (t[fk] ?? 0) + 1;
    }
  }
  buckets.set(b, bucket);
  for (const old of buckets.keys()) if (old < b - 26 * 3600_000) buckets.delete(old);
}

/** Writes down a refusal and the wait the exchange asked for, if any. */
export function countRefusal(key: string, retrySec: number | null, now = Date.now()): void {
  const host = key.split("/")[0];
  const ex = exchangeOfHost(host);
  if (!ex) return;
  lastRetry.set(ex, { at: now, sec: retrySec, key });
}

export type KeptCounts = { buckets: Record<string, Partial<Record<Exchange, Tally>>>; retry: Partial<Record<Exchange, { at: number; sec: number | null; key: string }>> };

/** This process's counts, as written to kv (one row per server process). */
export function keptCounts(): KeptCounts {
  return { buckets: Object.fromEntries([...buckets.entries()].map(([b, v]) => [String(b), v])), retry: Object.fromEntries(lastRetry.entries()) };
}

export const isKeptCounts = (x: unknown): x is KeptCounts =>
  x != null && typeof x === "object" && !Array.isArray(x) && typeof (x as KeptCounts).buckets === "object" && (x as KeptCounts).buckets != null;

export type ExchangeRequests = {
  exchange: Exchange;
  hour: number;
  day: number;
  dayByShare: Record<Share, number>;
  /** audit13: the last day's requests by share and endpoint shape (pathShape), most first, at most 15. */
  dayByPath: Array<{ share: string; path: string; n: number }>;
  /**
   * audit16: the last day's requests that carry an endpoint shape at all (every shape, not only the 15 listed). Below
   * `day` while counts written before audit13's shapes are still inside the day: at 12:30Z on 2026-12-23 Kalshi's 15
   * shapes held 1,184 of 5,908 requests, so dayByPath was not yet a day's picture. Equal to `day` once it is.
   */
  dayPathed: number;
  /**
   * audit21: the same shapes over the last hour (ten-minute buckets that started in it), most first, at most 15. A day's
   * count cannot show a cut within the day it ships: at 19:30Z on 2026-12-24, a day after audit19 and hours after
   * audit20, "/markets?event_ticker&status" read 731 against 440 at 13:33Z with no way to say which hours made it.
   */
  hourByPath: Array<{ share: string; path: string; n: number }>;
  /**
   * audit22: the last day's refusals by share and shape, most first, at most 15. The day held 11 to 16 Kalshi refusals in
   * the reads of 2026-12-24 (the last at 05:37Z and 11:38Z) and 3 at 07:00Z on 2026-12-25 (the last at 05:08Z), and the
   * note "an exchange refused a request" did not say which request it was, so whether the book walk was refused could
   * not be read.
   */
  refusedByPath: Array<{ share: string; path: string; n: number }>;
  /** audit22: the requests of the callers that name themselves (CALLERS), by caller and shape, over the day and the last hour. */
  dayByCaller: Array<{ caller: string; path: string; n: number }>;
  hourByCaller: Array<{ caller: string; path: string; n: number }>;
  /**
   * audit25: the last day's refusals of the callers that name themselves, by caller and shape (each at most its shape's
   * refusedByPath count; the rest of the shape is untagged callers'). At 19:00Z on 2026-12-25 refusedByPath held
   * "/markets?event_ticker&status" 2 (18:38Z) while the props book (209) and the Weather board (20) both asked that shape
   * that day, so whose request was refused could not be read.
   */
  refusedByCaller: Array<{ caller: string; path: string; n: number }>;
  refusedHour: number;
  refusedDay: number;
  skippedDay: number;
  /** kpm3-a: of the day's requests, those sent without a turn in the site's one line (exchange-queue.ts). */
  aloneDay: number;
  /** The busiest ten minutes of the last day, as requests a second. */
  peakPerSec: number;
  /** The pace allowed (all hosts of the exchange together) and the exchange's published limit, per second. */
  allowedPerSec: number;
  publishedPerSec: number | null;
  lastRefusalAt: string | null;
  lastRetryAfterSec: number | null;
  lastRefusalWhere: string | null;
};

/** Adds up kept counts from every server process into per-exchange figures for the last hour and day. Pure. */
export function sumCounts(rows: KeptCounts[], now: number): Record<Exchange, ExchangeRequests> {
  const out = {} as Record<Exchange, ExchangeRequests>;
  for (const ex of ["kalshi", "polymarket"] as Exchange[]) {
    const plans = Object.values(PLANS).filter((p) => p.exchange === ex);
    out[ex] = {
      exchange: ex, hour: 0, day: 0, dayByShare: { lists: 0, grading: 0, live: 0, trades: 0, other: 0 }, dayByPath: [], hourByPath: [], refusedByPath: [], dayByCaller: [], hourByCaller: [], refusedByCaller: [], dayPathed: 0, refusedHour: 0, refusedDay: 0, skippedDay: 0, aloneDay: 0, peakPerSec: 0,
      allowedPerSec: ex === "kalshi" ? PLANS["api.elections.kalshi.com"].ratePerSec : Math.min(...plans.map((p) => p.ratePerSec)),
      publishedPerSec: ex === "kalshi" ? PLANS["api.elections.kalshi.com"].publishedPerSec : Math.min(...plans.map((p) => p.publishedPerSec ?? Infinity)),
      lastRefusalAt: null, lastRetryAfterSec: null, lastRefusalWhere: null,
    };
  }
  const perBucket = new Map<string, number>();
  const byPath = new Map<string, number>();
  const byPathHour = new Map<string, number>();
  const refusedPath = new Map<string, number>();
  const byCaller = new Map<string, number>();
  const byCallerHour = new Map<string, number>();
  const refusedCaller = new Map<string, number>();
  for (const row of rows) {
    for (const [b, byEx] of Object.entries(row.buckets ?? {})) {
      const start = Number(b);
      if (!Number.isFinite(start) || start > now || now - start >= 24 * 3600_000 + BUCKET_MS) continue;
      const inHour = now - start < 3600_000;
      for (const ex of ["kalshi", "polymarket"] as Exchange[]) {
        const t = byEx?.[ex];
        if (!t) continue;
        const sent = SHARES.reduce((s, k) => s + (Number(t[k]) || 0), 0);
        const o = out[ex];
        o.day += sent;
        if (inHour) o.hour += sent;
        for (const k of SHARES) o.dayByShare[k] += Number(t[k]) || 0;
        o.refusedDay += Number(t.refused) || 0;
        if (inHour) o.refusedHour += Number(t.refused) || 0;
        o.skippedDay += Number(t.skipped) || 0;
        o.aloneDay += Number(t.alone) || 0;
        for (const [k, n] of Object.entries(t)) {
          if (k.startsWith("%")) refusedCaller.set(`${ex}|${k}`, (refusedCaller.get(`${ex}|${k}`) ?? 0) + (Number(n) || 0));
          if (k.startsWith("!")) refusedPath.set(`${ex}|${k}`, (refusedPath.get(`${ex}|${k}`) ?? 0) + (Number(n) || 0));
          if (k.startsWith("#")) {
            byCaller.set(`${ex}|${k}`, (byCaller.get(`${ex}|${k}`) ?? 0) + (Number(n) || 0));
            if (inHour) byCallerHour.set(`${ex}|${k}`, (byCallerHour.get(`${ex}|${k}`) ?? 0) + (Number(n) || 0));
          }
          if (!k.startsWith("@")) continue;
          byPath.set(`${ex}|${k}`, (byPath.get(`${ex}|${k}`) ?? 0) + (Number(n) || 0));
          if (inHour) byPathHour.set(`${ex}|${k}`, (byPathHour.get(`${ex}|${k}`) ?? 0) + (Number(n) || 0));
          o.dayPathed += Number(n) || 0;
        }
        perBucket.set(`${ex}|${start}`, (perBucket.get(`${ex}|${start}`) ?? 0) + sent);
      }
    }
    for (const [ex, r] of Object.entries(row.retry ?? {}) as Array<[Exchange, { at: number; sec: number | null; key: string }]>) {
      const o = out[ex];
      if (!o || !r || typeof r.at !== "number") continue;
      if (o.lastRefusalAt && Date.parse(o.lastRefusalAt) >= r.at) continue;
      o.lastRefusalAt = new Date(r.at).toISOString();
      o.lastRetryAfterSec = typeof r.sec === "number" ? r.sec : null;
      o.lastRefusalWhere = typeof r.key === "string" ? r.key : null;
    }
  }
  for (const [list, field] of [[byPath, "dayByPath"], [byPathHour, "hourByPath"], [refusedPath, "refusedByPath"]] as const) {
    for (const [k, n] of [...list.entries()].sort((a, b) => b[1] - a[1])) {
      const [ex, key] = [k.slice(0, k.indexOf("|")) as Exchange, k.slice(k.indexOf("|") + 2)];
      const space = key.indexOf(" ");
      if (out[ex] && out[ex][field].length < 15) out[ex][field].push({ share: key.slice(0, space), path: key.slice(space + 1), n });
    }
  }
  for (const [list, field] of [[byCaller, "dayByCaller"], [byCallerHour, "hourByCaller"], [refusedCaller, "refusedByCaller"]] as const) {
    for (const [k, n] of [...list.entries()].sort((a, b) => b[1] - a[1])) {
      const [ex, key] = [k.slice(0, k.indexOf("|")) as Exchange, k.slice(k.indexOf("|") + 2)];
      // A caller's name may hold a space ("weather board"); a shape always starts with "/" or is "?".
      const at = key.search(/ (?=\/|\?$)/);
      if (out[ex] && at > 0 && out[ex][field].length < 15) out[ex][field].push({ caller: key.slice(0, at), path: key.slice(at + 1), n });
    }
  }
  for (const [k, n] of perBucket) {
    const ex = k.split("|")[0] as Exchange;
    out[ex].peakPerSec = Math.max(out[ex].peakPerSec, Math.round((n / (BUCKET_MS / 1000)) * 1000) / 1000);
  }
  return out;
}

/** A name for this server process's row of counts in kv. */
export const INSTANCE = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export const COUNTS_KEY_PREFIX = "exchange-requests:";
let flushedAt = 0;

/**
 * Writes this process's counts to kv at most once a minute (one row per process, so two processes never overwrite
 * each other), and drops rows over two days old. Never throws.
 */
export async function flushCounts(sql: { query: (text: string, params?: unknown[]) => Promise<unknown> }, now = Date.now(), force = false): Promise<void> {
  if (force) await lineWritten();
  if (!force && now - flushedAt < 60_000) return;
  if (!buckets.size && !lastRetry.size) return;
  flushedAt = now;
  await sql
    .query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [COUNTS_KEY_PREFIX + INSTANCE, JSON.stringify(keptCounts())])
    .catch(() => undefined);
  if (Math.random() < 0.1) await sql.query(`delete from kv where key like 'exchange-requests:%' and at < now() - interval '2 days'`).catch(() => undefined);
}
