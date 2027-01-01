// The request tally (apiaudit 2026-12-08): how many requests this site makes to each outside host, how many were
// refused or failed, and how many reads a cache answered instead. Shown by /api/health?detail=1 beside a quota line
// for every keyed source.
//
// How it counts:
//  - installNetMeter() wraps the global fetch once per server instance (server/middleware/net-meter.ts calls it in
//    front of every request). The fetch memo (fetch-memo.ts) installs itself later, on top, so a memo answer never
//    reaches the meter: only requests that left the instance are counted as requests.
//  - Caches that answer without a request say so with noteCache(host, true); a read that had to go out says
//    noteCache(host, false). The hit rate is hits / (hits + misses).
//  - Counts are kept per UTC hour and host in memory, and written to the api_tally table (migration 0046) only by
//    flushNetMeter(), which the collector's own calls (/api/tick, /api/collect) and the health detail make: the tally
//    never wakes the database on its own. An instance that ends before a flush loses its counts, so stored figures
//    are a floor, never an overcount. The same call writes the exchanges' request counts (exchange-pacer.ts), forced.
//  - The Odds API reports its own credit use in its answer headers; the last values seen are kept for the quota line.
//
// Pure apart from the global fetch it wraps and the clock; net-meter.test.ts pins the counting rules down.

import { REFUSAL_STATUSES, hostOf, isChallenge, retryAfterMs } from "./polite-fetch.ts";
import { LINE_HOSTS, logRefusal, REFUSED } from "./exchange-queue.ts";
import { gatedHost } from "./ingest/refused-hosts.ts";
import { askStoredPause, BOT_WORDS, hostPausedError, mayBePaused, noteAnswer, noteAsk, noteRefusalWords, pausesHost } from "./ingest/stored-pauses.ts";
import { personalHost } from "./sources4/catalog.ts";

/** The header on an answer the gate made itself: no request left the server (feeds round 4). */
export const GATE_HEADER = "x-pulse-gate";
/**
 * The same answer as site-terms.ts SITE_NONCOMMERCIAL, read at request time and without importing that file: this
 * module is also loaded where there is no process object.
 */
export const siteMarkedCommercial = (env: Record<string, string | undefined> | undefined = typeof process !== "undefined" ? process.env : undefined): boolean => env?.SITE_NONCOMMERCIAL === "0";

export type Tally = { requests: number; refusals: number; failures: number; cacheHits: number; cacheMisses: number };
const zero = (): Tally => ({ requests: 0, refusals: 0, failures: 0, cacheHits: 0, cacheMisses: 0 });

/** One row of the stored tally: a host's counts for one UTC hour. */
export type TallyRow = Tally & { hour: string; host: string };

// ------------------------------------------------------------------------------- who asked (infra-b, 2026-12-14)
// 167,678 requests to Yahoo in 24 hours and no way to say which part of the site made them. Each request is also
// counted under its caller: the route this instance was answering when the request left (a page's server function,
// the tick, a job), as server/middleware/net-meter.ts reports it. Stored per hour, host and caller in
// api_tally_callers (migration 0124), and shown on health as each host's biggest callers.
/** A host's counts for one UTC hour and one caller. */
export type CallerRow = { hour: string; host: string; caller: string; requests: number; refusals: number };
const CALLER = Symbol.for("pulse-desk.net-meter.caller");
type CallerSource = () => string | null;
/** Set by the server middleware (an AsyncLocalStorage there); null to clear. Without one every request is "unknown". */
export function setCallerSource(fn: CallerSource | null): void {
  (globalThis as Record<symbol, unknown>)[CALLER] = fn ?? undefined;
}
function callerNow(): string {
  const fn = (globalThis as Record<symbol, unknown>)[CALLER] as CallerSource | undefined;
  try {
    return (fn && fn()) || "unknown";
  } catch {
    return "unknown";
  }
}
// audit16 (2026-12-23): a lane step's own requests. The lanes run as five calls at once, and the host may answer
// several of them in one instance, so "this instance's counts before and after a step" (the lanes' first way) also
// counted the other lanes' and the pages' requests: on 2026-12-23 the health page listed 13 hosts "reached by a step
// the lane map does not list for it", among them Kalshi under "sec figures" (74) and "warm feeds" (44), hosts only the
// bets lane asks. A scope is the step's own tally, carried with its async work (run-lane.server.ts keeps it in an
// AsyncLocalStorage), and taken when a request starts, as the caller is.
/** A step's own requests and refusals per host. */
export type ScopeTally = Map<string, { requests: number; refusals: number }>;
const SCOPE = Symbol.for("pulse-desk.net-meter.scope");
type ScopeSource = () => ScopeTally | null;
/** Set by the lane runner; null to clear. Without one no request is counted in a scope. */
export function setScopeSource(fn: ScopeSource | null): void {
  (globalThis as Record<symbol, unknown>)[SCOPE] = fn ?? undefined;
}
function scopeNow(): ScopeTally | null {
  const fn = (globalThis as Record<symbol, unknown>)[SCOPE] as ScopeSource | undefined;
  try {
    return (fn && fn()) || null;
  } catch {
    return null;
  }
}
const tidy = (v: string, max: number) => v.toLowerCase().replace(/[^a-z0-9_.-]+/g, "").slice(0, max);
/** The caller's name for an incoming request address: short, fixed in form, nothing from the query but one job switch. */
export function callerOf(address: string): string {
  let u: URL;
  try {
    u = new URL(address, "http://site.invalid");
  } catch {
    return "page";
  }
  if (!/^https?:$/.test(u.protocol) || (u.host === "site.invalid" && !address.startsWith("/"))) return "page";
  const path = u.pathname;
  if (path.startsWith("/_serverFn/")) return `page fn ${tidy(path.slice("/_serverFn/".length), 12)}`;
  if (path === "/api/tick") return "tick";
  if (path === "/api/collect") return "collect";
  if (path === "/api/jobs") {
    for (const name of ["marketstack", "universe", "lane", "mode", "tiingo", "revgrowth", "catalysts5", "sentiment", "actions", "datafound", "infra", "warm", "plan", "accuracy", "livecheck", "filings"]) {
      const v = u.searchParams.get(name);
      if (v != null) return `jobs:${name}=${tidy(v, 24)}`;
    }
    return "jobs";
  }
  if (path.startsWith("/api/")) return `api:${tidy(path.slice(5).split("/")[0], 24)}`;
  return "page";
}

// ------------------------------------------------------------------- one reader per shared host (ownerdec1, 2026-12-23)
// While a collector lane runs, a request to a host several lanes reach first takes that host's turn across the lanes
// (jobs/host-lease.server.ts installs the gate; this module stays free of server-only imports). No gate, or a host it
// does not lease: the request goes out exactly as before.
/** A turn on a host: send with `signal` and call `release` once the answer's headers arrive; or no turn, and why. */
export type HostTurn = { ok: true; signal: AbortSignal; release: () => void } | { ok: false; reason: string };
export type HostGate = (host: string, signal: AbortSignal | null) => Promise<HostTurn> | null;
const HOST_GATE = Symbol.for("pulse-desk.net-meter.host-gate");
/** Installs (or with null removes) the gate every metered request to an http(s) host asks first. */
export function setHostGate(fn: HostGate | null): void {
  (globalThis as Record<symbol, unknown>)[HOST_GATE] = fn ?? undefined;
}
const hostGate = (): HostGate | undefined => (globalThis as Record<symbol, unknown>)[HOST_GATE] as HostGate | undefined;

/** Header pairs a provider uses to report its own quota use (remaining, used). */
const QUOTA_HEADERS: Readonly<Record<string, { remaining: string; used: string }>> = {
  "api.the-odds-api.com": { remaining: "x-requests-remaining", used: "x-requests-used" },
};

export type ProviderQuota = { remaining: number | null; used: number | null; at: number };

export class NetMeter {
  /** Not yet written: `${hour}|${host}` → counts. */
  readonly pending = new Map<string, TallyRow>();
  /** Not yet written: `${hour}|${host}|${caller}` → counts (infra-b). */
  readonly pendingCallers = new Map<string, CallerRow>();
  /** Everything this instance has counted since it started (never cleared by a flush), for the instance view. */
  readonly instance = new Map<string, Tally>();
  readonly quotas = new Map<string, ProviderQuota>();
  /** The last refusal seen per host (status, challenge page or not, when): the lanes' host_state reads it (jobs/host-state.server.ts). */
  readonly lastRefusal = new Map<string, { status: number | null; challenge: boolean; at: number }>();
  /** Requests the gate stopped (a refused host, ingest/refused-hosts.ts): host -> count since this instance started. Never sent, so never in the tally. */
  readonly gated = new Map<string, number>();
  readonly startedAt: number;
  private readonly clock: () => number;
  constructor(clock: () => number = Date.now) {
    this.clock = clock;
    this.startedAt = clock();
  }

  private bump(host: string, f: (t: Tally) => void): void {
    if (!host) return;
    const hour = hourOf(this.clock());
    const key = `${hour}|${host}`;
    let row = this.pending.get(key);
    if (!row) this.pending.set(key, (row = { hour, host, ...zero() }));
    f(row);
    let t = this.instance.get(host);
    if (!t) this.instance.set(host, (t = zero()));
    f(t);
  }

  /** A request that left the instance, with its answer's status (null: no answer, a timeout or network error). */
  noteRequest(host: string, status: number | null, challenge = false, caller: string | null = null, scope: ScopeTally | null = null): void {
    if (host && (challenge || (status != null && REFUSAL_STATUSES.has(status)))) this.lastRefusal.set(host, { status, challenge, at: this.clock() });
    if (host && scope) {
      const u = scope.get(host) ?? { requests: 0, refusals: 0 };
      u.requests++;
      if (challenge || (status != null && REFUSAL_STATUSES.has(status))) u.refusals++;
      scope.set(host, u);
    }
    if (host && caller) {
      const hour = hourOf(this.clock());
      const key = `${hour}|${host}|${caller}`;
      let c = this.pendingCallers.get(key);
      if (!c) this.pendingCallers.set(key, (c = { hour, host, caller, requests: 0, refusals: 0 }));
      c.requests++;
      if (challenge || (status != null && REFUSAL_STATUSES.has(status))) c.refusals++;
    }
    this.bump(host, (t) => {
      t.requests++;
      if (challenge || (status != null && REFUSAL_STATUSES.has(status))) t.refusals++;
      else if (status == null || status >= 500) t.failures++;
    });
  }

  /** A cached read: answered without a request (hit) or not (miss). */
  noteCache(host: string, hit: boolean): void {
    this.bump(host, (t) => {
      if (hit) t.cacheHits++;
      else t.cacheMisses++;
    });
  }

  noteHeaders(host: string, headers: Headers): void {
    const names = QUOTA_HEADERS[host];
    if (!names) return;
    const num = (v: string | null) => (v == null || v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    const remaining = num(headers.get(names.remaining));
    const used = num(headers.get(names.used));
    if (remaining != null || used != null) this.quotas.set(host, { remaining, used, at: this.clock() });
  }

  /** Takes the pending rows (they are put back by restore() if the write fails). */
  drain(): TallyRow[] {
    const rows = [...this.pending.values()];
    this.pending.clear();
    return rows;
  }

  /** Takes the pending caller rows (put back by restoreCallers() if the write fails). */
  drainCallers(): CallerRow[] {
    const rows = [...this.pendingCallers.values()];
    this.pendingCallers.clear();
    return rows;
  }

  restoreCallers(rows: CallerRow[]): void {
    for (const r of rows) {
      const key = `${r.hour}|${r.host}|${r.caller}`;
      const have = this.pendingCallers.get(key);
      if (!have) this.pendingCallers.set(key, { ...r });
      else {
        have.requests += r.requests;
        have.refusals += r.refusals;
      }
    }
  }

  restore(rows: TallyRow[]): void {
    for (const r of rows) {
      const key = `${r.hour}|${r.host}`;
      const have = this.pending.get(key);
      if (!have) this.pending.set(key, { ...r });
      else for (const k of ["requests", "refusals", "failures", "cacheHits", "cacheMisses"] as const) have[k] += r[k];
    }
  }
}

/** The UTC hour a time falls in, as an ISO string ("2026-12-08T14:00:00.000Z"). */
export function hourOf(ms: number): string {
  return new Date(Math.floor(ms / 3600_000) * 3600_000).toISOString();
}

/**
 * weak47: Open-Meteo is asked one request at a time by a process, its three hosts together, a short gap apart. The board
 * asked it for nine stations at the same instant, on two hosts; its day's total is under a tenth of what it allows, so
 * what it turns down is taken to be the burst. The wait counts against the caller's own time limit.
 */
const LINE_HOST = /(^|\.)open-meteo\.com$/;
export const LINE_GAP_MS = 250;
const LINE_MAX_MS = 10_000;
let line: Promise<unknown> = Promise.resolve();
function inLine(host: string, init: RequestInit | undefined, ask: () => Promise<Response>): Promise<Response> {
  if (!LINE_HOST.test(host)) return ask();
  const turn = line.then(() => {
    init?.signal?.throwIfAborted();
    return ask();
  });
  const done = turn.then(() => undefined, () => undefined);
  line = Promise.race([done, new Promise((r) => setTimeout(r, LINE_MAX_MS))]).then(() => new Promise((r) => setTimeout(r, LINE_GAP_MS)));
  return turn;
}

/** read1: takes a copy of one answer a source while the owner's switch asks for it (read/samples.server.ts); null otherwise. */
let sampler: ((url: string, res: Response) => unknown) | null = null;
export function setSampler(fn: typeof sampler): void {
  sampler = fn;
}

/** A fetch wrapped so every request it makes to an http(s) address is counted on `meter`. */
export function meteredFetch(inner: typeof fetch, meter: NetMeter, /** weak47: obey and feed this process's stored pauses; the installed fetch does. */ pauses: boolean = meter === netMeter()): typeof fetch {
  const answered = (host: string, res: Response | null, caller: string | null, scope: ScopeTally | null, input?: RequestInfo | URL) => {
    const status = res?.status ?? null;
    const challenge = res != null && isChallenge(res);
    meter.noteRequest(host, status, challenge, caller, scope);
    if (!pauses) return;
    if (sampler && res) sampler(typeof input === "string" ? input : input instanceof URL ? input.href : ((input as Request | undefined)?.url ?? ""), res);
    const wait = res ? retryAfterMs(res.headers.get("retry-after"), Date.now()) : null;
    noteAnswer(host, status, challenge, Date.now(), wait);
    // kpm3-a: what Kalshi said when it turned a request away, who asked, and what the site had sent just before.
    if (res && LINE_HOSTS.has(host) && (challenge || (status != null && REFUSED.has(status)))) {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : ((input as Request | undefined)?.url ?? "");
      const says = res.clone().text().then((t) => t.slice(0, 2000));
      void import("./exchange-pacer.ts").then((m) => logRefusal({ host, status, challenge, path: m.pathShape(url), retryAfterSec: wait == null ? null : Math.round(wait / 1000), says, server: res.headers.get("server") ?? "" })).catch(() => undefined);
    }
    // The host's own words say which limit was met (weak47: Open-Meteo's 429s); read from a copy, never waited for.
    if (res && pausesHost(host, status, challenge)) {
      noteRefusalWords(host, status, "", wait);
      void res
        .clone()
        .text()
        .then((t) => {
          // weak48: a rate limit that is really a bot check (Google's comes with a 429) holds the host as one.
          if (!challenge && (status === 429 || status === 418) && BOT_WORDS.test(t.slice(0, 20_000))) noteAnswer(host, status, true);
          noteRefusalWords(host, status, t.slice(0, 2000), wait);
        })
        .catch(() => undefined);
    }
  };
  return function meteredFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    const host = /^https?:\/\//i.test(url) ? hostOf(url) : "";
    // A refused host is never contacted, by any route: the caller gets a refusal it already knows how to honour.
    if (host && gatedHost(host)) {
      meter.gated.set(host, (meter.gated.get(host) ?? 0) + 1);
      return Promise.resolve(new Response("", { status: 403, headers: { [GATE_HEADER]: "refused-host", "content-type": "text/plain" } }));
    }
    // Unlock round (2026-12-09): the sources read under personal-use terms (Open-Meteo, Alpha Vantage, TMDB and the
    // rest: sources4/catalog.ts PERSONAL_HOSTS) are stopped here, all at once, while the site is marked commercial.
    if (host && siteMarkedCommercial() && personalHost(host)) {
      meter.gated.set(host, (meter.gated.get(host) ?? 0) + 1);
      return Promise.resolve(new Response("", { status: 403, headers: { [GATE_HEADER]: "personal-use-terms", "content-type": "text/plain" } }));
    }
    const caller = host ? callerNow() : null;
    const scope = host ? scopeNow() : null;
    // weak47: a host in a stored wait is asked by no reader until it ends, and then by one (the rules: ingest/stored-pauses.ts).
    if (host && pauses && mayBePaused(host)) {
      return askStoredPause(host).then((why) => {
        if (why == null) return inLine(host, init, () => send(input, init, host, caller, scope));
        meter.gated.set(host, (meter.gated.get(host) ?? 0) + 1);
        throw hostPausedError(host, why);
      });
    }
    return pauses ? inLine(host, init, () => send(input, init, host, caller, scope)) : send(input, init, host, caller, scope);
  } as typeof fetch;

  function send(input: RequestInfo | URL, init: RequestInit | undefined, host: string, caller: string | null, scope: ScopeTally | null): Promise<Response> {
    if (host && pauses) noteAsk(host, caller ?? "unknown");
    const turn = host ? (hostGate()?.(host, init?.signal ?? (typeof input === "object" && "signal" in input ? (input as Request).signal : null)) ?? null) : null;
    if (turn) {
      return turn.then((t) => {
        // No turn: nothing was sent, so nothing is counted as a request; the caller sees a timeout (never retried).
        if (!t.ok) throw new DOMException(t.reason, "TimeoutError");
        let sent: Promise<Response>;
        try {
          sent = inner(input, { ...init, signal: t.signal });
        } catch (e) {
          t.release();
          throw e;
        }
        return sent.then(
          (res) => {
            t.release();
            answered(host, res, caller, scope, input);
            meter.noteHeaders(host, res.headers);
            return res;
          },
          (e) => {
            t.release();
            answered(host, null, caller, scope);
            throw e;
          },
        );
      });
    }
    const p = inner(input, init);
    if (!host) return p;
    return p.then(
      (res) => {
        answered(host, res, caller, scope, input);
        meter.noteHeaders(host, res.headers);
        return res;
      },
      (e) => {
        answered(host, null, caller, scope);
        throw e;
      },
    );
  }
}

// --------------------------------------------------------------------------------------- the instance's meter

const MARK = Symbol.for("pulse-desk.net-meter");
type G = typeof globalThis & { [MARK]?: { meter: NetMeter } };
const g = globalThis as G;

/** This instance's meter (one per process, shared by every copy of this module). */
export function netMeter(): NetMeter {
  g[MARK] ??= { meter: new NetMeter() };
  return g[MARK].meter;
}

/** Wraps the global fetch once. Safe to call on every request. */
export function installNetMeter(): void {
  const meter = netMeter();
  const current = globalThis.fetch as typeof fetch & { [MARK]?: true };
  if (current[MARK]) return;
  // The fetch memo is on top during a run (over the meter, or with no meter yet): never install over it, or a memo
  // answer would count as a request. The next request after the run installs it.
  if ((current as unknown as Record<symbol, unknown>)[Symbol.for("pulse-desk.fetch-memo.wrapper")]) return;
  globalThis.fetch = Object.assign(meteredFetch(current, meter), { [MARK]: true as const });
}

/** Shorthand for the caches: one cached read on this instance's meter. */
export function noteCache(host: string, hit: boolean): void {
  netMeter().noteCache(host, hit);
}

// ------------------------------------------------------------------------------------------------ storing

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** Adds the pending counts to api_tally. Never throws; on a failed write the counts are kept for the next flush. */
export async function flushNetMeter(sql: Sql, meter: NetMeter = netMeter()): Promise<number> {
  // e2e4: the exchanges' request counts (exchange-pacer.ts) are written here too, forced, so a step that reads Kalshi or
  // Polymarket and does not end with saveRefusals still has its requests and refusals counted when its route or lane
  // ends (the pacer's own flush runs at most once a minute and is lost with the process). One kv row, and only when the
  // process holds counts.
  await import("./exchange-pacer.ts").then((p) => p.flushCounts(sql, Date.now(), true)).catch(() => undefined);
  await import("./read/samples.server.ts").then((m) => m.turn(sql)).catch(() => undefined);
  const callers = meter.drainCallers();
  if (callers.length) {
    try {
      await sql.query(
        `insert into api_tally_callers (hour, host, caller, requests, refusals)
         select * from unnest($1::timestamptz[], $2::text[], $3::text[], $4::int[], $5::int[])
         on conflict (hour, host, caller) do update set requests = api_tally_callers.requests + excluded.requests, refusals = api_tally_callers.refusals + excluded.refusals`,
        [callers.map((r) => r.hour), callers.map((r) => r.host), callers.map((r) => r.caller), callers.map((r) => r.requests), callers.map((r) => r.refusals)],
      );
    } catch {
      meter.restoreCallers(callers);
    }
  }
  const rows = meter.drain();
  if (!rows.length) return 0;
  try {
    await sql.query(
      `insert into api_tally (hour, host, requests, refusals, failures, cache_hits, cache_misses)
       select * from unnest($1::timestamptz[], $2::text[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[])
       on conflict (hour, host) do update set requests = api_tally.requests + excluded.requests, refusals = api_tally.refusals + excluded.refusals,
         failures = api_tally.failures + excluded.failures, cache_hits = api_tally.cache_hits + excluded.cache_hits, cache_misses = api_tally.cache_misses + excluded.cache_misses`,
      [rows.map((r) => r.hour), rows.map((r) => r.host), rows.map((r) => r.requests), rows.map((r) => r.refusals), rows.map((r) => r.failures), rows.map((r) => r.cacheHits), rows.map((r) => r.cacheMisses)],
    );
    return rows.length;
  } catch {
    meter.restore(rows);
    return 0;
  }
}
