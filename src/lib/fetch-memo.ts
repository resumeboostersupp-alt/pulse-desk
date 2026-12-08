// A short-lived, shared memory of public GET responses, used while outside sources are read. Readers call the global
// fetch themselves; inside `withFetchMemo` the same URL asked for twice (by two readers, or by one reader for two
// questions) costs one network request, and every caller gets its own fresh copy of the response.
//
// How it stays safe on a serverless instance that serves several requests at once:
// - The global fetch is swapped for one wrapper while at least one memo run is going, and put back when the last
//   one ends, even when a run throws. If something else replaced the global fetch in the meantime, that is left
//   alone rather than overwritten.
// - Which memo applies is carried by AsyncLocalStorage, so it follows each run's own async calls and nothing else:
//   a request made by other code at the same moment (another visitor's page, the exchanges' own reads) finds no
//   memo and goes straight to the network as before.
// - The network request itself is made outside the memo's scope, so a wrapper can never wait on its own entry.
// - Each caller keeps its own abort signal: a reader that gives up rejects only for itself, never for the others
//   waiting on the same body. The shared request has its own time limit.
// - Only plain GET and HEAD requests without credentials are shared; everything else passes straight through.

import { AsyncLocalStorage } from "node:async_hooks";
import { noteCache } from "./net-meter.ts";

type Stored = { status: number; statusText: string; headers: Array<[string, string]>; body: Uint8Array | null; url: string; bytes: number };
type Entry = { at: number; ttl: number; p: Promise<Stored>; bytes: number };
type Net = (input: string, init?: RequestInit) => Promise<Response>;

export type FetchMemoOptions = {
  /** How long a body may be reused, by URL. Default one minute. */
  ttlMs?: (url: string) => number;
  /** How long a failed request is remembered (so a failing host is not asked again by every question). Default 30 s. */
  failTtlMs?: number;
  /** The shared request's own time limit. Default 25 s. */
  netTimeoutMs?: number;
  /** A body larger than this is handed to the callers waiting for it and then forgotten. Default 16 MB. */
  maxBodyBytes?: number;
  /** All kept bodies together; the oldest are forgotten first. Default 48 MB. */
  maxTotalBytes?: number;
  /** For tests. */
  now?: () => number;
};

const NULL_BODY = new Set([101, 103, 204, 205, 304]);
/** A host saying no: remembered for the entry's full time. */
const REFUSAL = new Set([403, 429]);
/** Headers that describe the bytes on the wire, not the decoded body that is kept. */
const WIRE_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);

export class FetchMemo {
  readonly entries = new Map<string, Entry>();
  /** network: requests that went out; shared: answers served from memory; passed: requests not eligible for sharing. */
  readonly stats = { network: 0, shared: 0, passed: 0 };
  private readonly opts: Required<Omit<FetchMemoOptions, "now">> & { now: () => number };

  constructor(options: FetchMemoOptions = {}) {
    this.opts = {
      ttlMs: options.ttlMs ?? (() => 60_000),
      failTtlMs: options.failTtlMs ?? 30_000,
      netTimeoutMs: options.netTimeoutMs ?? 25_000,
      maxBodyBytes: options.maxBodyBytes ?? 16 * 1024 * 1024,
      maxTotalBytes: options.maxTotalBytes ?? 48 * 1024 * 1024,
      now: options.now ?? (() => Date.now()),
    };
  }

  /** Bytes held in memory right now. */
  heldBytes(): number {
    let n = 0;
    for (const e of this.entries.values()) n += e.bytes;
    return n;
  }

  private sweep(now: number): void {
    for (const [k, e] of this.entries) if (now - e.at >= e.ttl) this.entries.delete(k);
    let total = this.heldBytes();
    // Map iteration is insertion order: the oldest go first.
    for (const [k, e] of this.entries) {
      if (total <= this.opts.maxTotalBytes) break;
      total -= e.bytes;
      this.entries.delete(k);
    }
  }

  /** Fetch through the memo. `net` makes the real request. */
  fetch(input: RequestInfo | URL, init: RequestInit | undefined, net: Net): Promise<Response> {
    const plan = shareable(input, init);
    if (!plan) {
      this.stats.passed += 1;
      return net(input as string, init);
    }
    const signal = init?.signal ?? null;
    if (signal?.aborted) return Promise.reject(signal.reason);
    const now = this.opts.now();
    this.sweep(now);
    let entry = this.entries.get(plan.key);
    // The request tally's hit rate (net-meter.ts): a shared answer is a hit, a request that went out a miss.
    noteCache(hostOfUrl(plan.url), !!entry);
    if (entry) this.stats.shared += 1;
    else {
      this.stats.network += 1;
      const p = this.request(plan.url, plan.method, init, net);
      const made: Entry = { at: now, ttl: Math.max(0, this.opts.ttlMs(plan.url)), p, bytes: 0 };
      entry = made;
      this.entries.set(plan.key, made);
      p.then(
        (stored) => {
          if (this.entries.get(plan.key) !== made) return;
          if (stored.bytes > this.opts.maxBodyBytes) this.entries.delete(plan.key);
          else made.bytes = stored.bytes;
          // A refusal (429, 403) is kept its full time, so a host that said no is not asked again soon. Any other
          // error status (a 500, a 404 while a file is being replaced) is kept only as long as a failure: a passing
          // fault must not blank a slow source's reads for its whole ten minutes.
          if (!REFUSAL.has(stored.status) && (stored.status < 200 || stored.status >= 400)) made.ttl = Math.min(made.ttl, this.opts.failTtlMs);
        },
        () => {
          if (this.entries.get(plan.key) === made) made.ttl = Math.min(made.ttl, this.opts.failTtlMs);
        },
      );
    }
    return untilAborted(entry.p, signal).then(toResponse);
  }

  private async request(url: string, method: string, init: RequestInit | undefined, net: Net): Promise<Stored> {
    // The shared request does not carry any one caller's signal: it has its own limit instead.
    const { signal: _ignored, ...rest } = init ?? {};
    const res = await net(url, { ...rest, method, signal: AbortSignal.timeout(this.opts.netTimeoutMs) });
    const body = method === "HEAD" || NULL_BODY.has(res.status) ? null : new Uint8Array(await res.arrayBuffer());
    if (body === null) await res.body?.cancel().catch(() => undefined);
    const headers: Array<[string, string]> = [];
    res.headers.forEach((value, key) => {
      if (!WIRE_HEADERS.has(key.toLowerCase())) headers.push([key, value]);
    });
    return { status: res.status, statusText: res.statusText, headers, body, url: res.url || url, bytes: body?.byteLength ?? 0 };
  }
}

/** The memo key for a request that may be shared, or null when it must go straight through. */
export function shareable(input: RequestInfo | URL, init?: RequestInit): { key: string; url: string; method: string } | null {
  // A Request object carries its own body, signal and headers: not worth second-guessing.
  if (typeof input !== "string" && !(input instanceof URL)) return null;
  const url = typeof input === "string" ? input : input.href;
  if (!/^https?:\/\//i.test(url)) return null;
  const method = String(init?.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  if (init?.body != null) return null;
  if (init?.cache === "no-store" || init?.cache === "reload") return null;
  const headers = new Headers(init?.headers ?? undefined);
  if (headers.has("authorization") || headers.has("cookie")) return null;
  // Two readers asking for different formats of the same address are two requests.
  return { key: `${method} ${url} ${headers.get("accept") ?? ""}`, url, method };
}

function hostOfUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function toResponse(stored: Stored): Response {
  // new Response copies the bytes into its own stream, so no caller can change what another one reads.
  const res = new Response(stored.body === null ? null : stored.body.slice(), { status: stored.status, statusText: stored.statusText, headers: stored.headers });
  try {
    Object.defineProperty(res, "url", { value: stored.url });
  } catch {
    // A runtime that will not let the address be set: callers get "" as for any constructed response.
  }
  return res;
}

function untilAborted<T>(p: Promise<T>, signal: AbortSignal | null): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

// ----------------------------------------------------------------------------------------------- installing

const scope = new AsyncLocalStorage<FetchMemo>();
const MARK = Symbol.for("pulse-desk.fetch-memo.wrapper");
type Wrapper = typeof fetch & { [MARK]?: true };

let installed: { original: typeof fetch; wrapper: Wrapper } | null = null;
let running = 0;

function install(): void {
  if (installed) return;
  const original = globalThis.fetch;
  const wrapper: Wrapper = Object.assign(
    function memoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const memo = scope.getStore();
      if (!memo) return original(input, init);
      // The real request leaves the memo's scope, so a wrapper below this one (another copy of this module, a test's
      // own stub) never sees a memo and can never wait on this entry.
      return memo.fetch(input, init, (i, n) => scope.exit(() => original(i, n)));
    } as typeof fetch,
    { [MARK]: true as const },
  );
  installed = { original, wrapper };
  globalThis.fetch = wrapper;
}

function uninstall(): void {
  if (!installed) return;
  // Something replaced the global fetch after this was installed: leave theirs in place.
  if (globalThis.fetch === installed.wrapper) globalThis.fetch = installed.original;
  installed = null;
}

/**
 * Runs `work` with `memo` as the fetch memory for every fetch it makes, directly or through anything it calls.
 * Several runs may overlap, each with its own memo or sharing one; code outside every run is never affected.
 */
export async function withFetchMemo<T>(memo: FetchMemo, work: () => Promise<T>): Promise<T> {
  install();
  running += 1;
  try {
    return await scope.run(memo, work);
  } finally {
    running -= 1;
    if (running === 0) uninstall();
  }
}

/** For tests: whether a memo wrapper is installed right now. */
export function memoInstalled(): boolean {
  return installed !== null && globalThis.fetch === installed.wrapper;
}

// ------------------------------------------------------------------------------------- the outside readers' memo

/**
 * Sources whose figures change a few times a day at most, kept ten minutes: the 8 MB inflation nowcast, the tennis
 * and football ratings tables and fixtures, the weather service's grid lookups, the hurricane centre's lists, daily
 * index and rate files. Prices and anything a market sets are kept one minute, as the readers' own caches do.
 */
const SLOW_HOSTS = /(^|\.)(clevelandfed\.org|tennisabstract\.com|clubelo\.com|nhc\.noaa\.gov|cdn\.cboe\.com|home\.treasury\.gov|freddiemac\.com|tsa\.gov|atlantafed\.org|bls\.gov|bankofcanada\.ca|ecb\.europa\.eu|bankofengland\.co\.uk|rcc-acis\.org|earthquake\.usgs\.gov|ll\.thespacedevs\.com|moneypuck\.com|api-web\.nhle\.com)$/i;

export function outsideTtl(url: string): number {
  try {
    const host = new URL(url).hostname;
    if (SLOW_HOSTS.test(host)) return 10 * 60_000;
    // A Polymarket order book is compared with the live quote of the same moment (the forward record writes both
    // side by side), so it is shared only between readers asking at once, never carried a minute into another read.
    if (host === "clob.polymarket.com") return 10_000;
    // The weather service's station lookup never changes; its grid forecast updates hourly.
    if (host === "api.weather.gov" && /\/points\//.test(url)) return 10 * 60_000;
  } catch {
    // An address that does not parse is not shared for long.
  }
  return 60_000;
}

/** One memory for every outside read on this instance: the collector's runs and visitors' question pages share it. */
export const outsideMemo = new FetchMemo({ ttlMs: outsideTtl });
