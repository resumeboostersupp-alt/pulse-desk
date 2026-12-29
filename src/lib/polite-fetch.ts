// The one way the shared feed readers (feed-cache.server.ts loadFeed and feed-store.server.ts runSections) ask an
// outside host for something (platform health round 2026-12-08). Both helpers keep their own call signatures; only the
// request itself goes through here, so every feed behaves the same:
//
//  - a time limit on every request, inside the reader's own deadline;
//  - one request at a time per host (per fetch function; Yahoo's chart hosts two, as the commodities reader always
//    read them), and the wait for a turn counts against the deadline, so a slow host cannot hold a reader past it;
//  - ONE retry, only after a network error or a 500/502/503/504 answer, after a short random wait (250-750 ms), and
//    only when the deadline leaves room for it. A timed-out request is not retried: a slow host is not asked twice;
//  - a refusal (403, 418, 429, 451, or a challenge page marked cf-mitigated: challenge) is never retried and never
//    worked around by another host or client. It is returned as a refusal for the caller's own day pause, and the
//    host is held for the rest of the hour for every other reader using the same fetch function, so one refusal is
//    not followed by more requests from the readers beside it;
//  - conditional requests where the caller keeps validators: If-None-Match / If-Modified-Since go out, a 304 comes
//    back as "not modified" (the kept copy is still the newest), and a 200's ETag / Last-Modified are handed back.
//
// Pure apart from the fetch function it is given and the timers; polite-fetch.test.ts pins every rule down.

export const REFUSAL_STATUSES: ReadonlySet<number> = new Set([403, 418, 429, 451]);
export const RETRY_STATUSES: ReadonlySet<number> = new Set([500, 502, 503, 504]);
/** How long the other readers of a refusing host leave it alone in this server instance. */
export const HOST_HOLD_MS = 60 * 60_000;
/** Hosts that may take two requests at once (everything else: one). */
export const HOST_LANES: Readonly<Record<string, number>> = { "query1.finance.yahoo.com": 2, "query2.finance.yahoo.com": 2 };
/**
 * Least time between the starts of two requests to a host, from the host's own published limit (feeds round 3,
 * 2026-12-08). Coinbase Exchange's public REST endpoints allow 10 requests a second per IP; the collector's lanes run in
 * separate instances that can share an outgoing address, so each instance keeps to one request every 250 ms (4 a second)
 * and three lanes together stay under the limit. A 429 from it (the "coin drivers day: paused: api.exchange.coinbase.com"
 * note of 2026-12-08) is answered by pacing and by its Retry-After, never by switching host.
 */
export const HOST_MIN_GAP_MS: Readonly<Record<string, number>> = { "api.exchange.coinbase.com": 250 };
/** No retry starts with less than this left before the deadline (after its wait). */
export const RETRY_FLOOR_MS = 1500;

export type Validators = { etag?: string | null; lastModified?: string | null };

export type PoliteOutcome<T> =
  | { kind: "ok"; status: 200 | 206; value: T; validators: Validators; tries: number }
  | { kind: "not-modified"; status: 304; tries: number }
  | { kind: "refused"; status: number; host: string; challenge: boolean; tries: number; /** The host's Retry-After in ms, when it sent one. */ retryAfterMs?: number | null }
  | { kind: "failed"; status: number | null; reason: string; tries: number };

export type PoliteInit = {
  method?: string;
  body?: string;
  headers?: Record<string, string>;
  /** This request's own time limit in ms (it is cut further to the deadline). */
  timeoutMs: number;
  /** No request starts, and no turn is waited for, past this time (ms since epoch). */
  deadline: number;
  /** Validators kept from an earlier 200 for this same URL: sends a conditional request. */
  validators?: Validators | null;
  /** A byte-range request (a Range header is in `headers`): a 206 answer is a success too (sources round 3, NBM text). */
  partial?: boolean;
  /** false: no retry after a network error or a 5xx (the drop-in politeFetch keeps its callers' own behaviour). */
  retry?: boolean;
  /** The caller's own abort signal (its own time limit), honoured beside this request's. */
  signal?: AbortSignal | null;
};

export type PoliteDeps = {
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Hold a refusing host for the other readers (default true). The loaders share holds only over the real fetch. */
  shareHolds?: boolean;
};

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
type HostState = { busy: number; waiting: Array<() => void>; heldUntil: number; heldStatus: number; lastStart: number };

/** Per fetch function, per host: its turns and its hold. Keyed by the function so tests never share a host's state. */
const STATE = new WeakMap<object, Map<string, HostState>>();

function hostState(fetchFn: object, host: string): HostState {
  let byHost = STATE.get(fetchFn);
  if (!byHost) STATE.set(fetchFn, (byHost = new Map()));
  let s = byHost.get(host);
  if (!s) byHost.set(host, (s = { busy: 0, waiting: [], heldUntil: 0, heldStatus: 0, lastStart: 0 }));
  return s;
}

/** The host of a URL, or "" when it cannot be read. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/** Waits for a turn on the host. Resolves to a release function, or null when the deadline passed first. */
async function takeTurn(s: HostState, lanes: number, deadline: number, clock: () => number): Promise<(() => void) | null> {
  const release = () => {
    s.busy--;
    const next = s.waiting.shift();
    if (next) next();
  };
  if (s.busy < lanes) {
    s.busy++;
    return release;
  }
  const left = deadline - clock();
  if (left <= 0) return null;
  return new Promise((resolve) => {
    let done = false;
    const go = () => {
      if (done) {
        // Our timer already gave up: hand the turn on.
        const next = s.waiting.shift();
        if (next) next();
        return;
      }
      done = true;
      clearTimeout(timer);
      s.busy++;
      resolve(release);
    };
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      const i = s.waiting.indexOf(go);
      if (i >= 0) s.waiting.splice(i, 1);
      resolve(null);
    }, left);
    s.waiting.push(go);
  });
}

/** Lets go of a body that will not be read. Not awaited: a cancel can wait on a copy of the body held elsewhere. */
const drop = (res: Response) => {
  try {
    void res.body?.cancel().catch(() => undefined);
  } catch {
    /* already used */
  }
};

const isTimeout = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

/** A Retry-After header in ms (seconds, or an HTTP date), or null. Never negative; capped at 31 days (weak48: a day, and a longer wait was cut short). */
export function retryAfterMs(value: string | null | undefined, now: number): number | null {
  if (!value) return null;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Math.min(31 * 86_400_000, Number(v) * 1000);
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.min(31 * 86_400_000, Math.max(0, at - now)) : null;
}

/** A Cloudflare (or similar) challenge page: a refusal whatever its status. */
export const isChallenge = (res: Pick<Response, "headers">) => (res.headers.get("cf-mitigated") ?? "").toLowerCase() === "challenge";

/**
 * One polite request. `consume` reads the body of a 200 inside the host's turn (so the turn covers the whole
 * transfer); its throw is a failure ("unreadable"). Never throws.
 */
export async function politeRequest<T>(fetchFn: FetchFn, url: string, init: PoliteInit, consume: (res: Response) => Promise<T>, deps: PoliteDeps = {}): Promise<PoliteOutcome<T>> {
  const clock = deps.clock ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = deps.random ?? Math.random;
  const host = hostOf(url);
  const s = hostState(fetchFn, host);
  const holds = deps.shareHolds !== false;
  if (holds && s.heldUntil > clock()) return { kind: "refused", status: s.heldStatus, host, challenge: false, tries: 0 };
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.validators?.etag) headers["If-None-Match"] = init.validators.etag;
  if (init.validators?.lastModified) headers["If-Modified-Since"] = init.validators.lastModified;
  let tries = 0;
  let last: PoliteOutcome<T> = { kind: "failed", status: null, reason: "not asked", tries: 0 };
  const attempts = init.retry === false ? 1 : 2;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt === 1) {
      const wait = 250 + Math.floor(random() * 500);
      if (init.deadline - clock() < wait + RETRY_FLOOR_MS) break;
      await sleep(wait);
      if (holds && s.heldUntil > clock()) return { kind: "refused", status: s.heldStatus, host, challenge: false, tries };
    }
    const release = await takeTurn(s, HOST_LANES[host] ?? 1, init.deadline, clock);
    if (!release) return tries ? last : { kind: "failed", status: null, reason: "out of time waiting for its turn", tries };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // The host's published pace (HOST_MIN_GAP_MS): wait out the gap since the last start, inside the turn.
      const gap = HOST_MIN_GAP_MS[host] ?? 0;
      if (gap > 0) {
        const wait = s.lastStart + gap - clock();
        if (wait > 0) {
          if (init.deadline - clock() <= wait) return { kind: "failed", status: null, reason: "out of time waiting for its turn", tries };
          await sleep(wait);
        }
        s.lastStart = clock();
      }
      const left = init.deadline - clock();
      if (left <= 0) return { kind: "failed", status: null, reason: "out of time", tries };
      tries++;
      let res: Response;
      try {
        // A ref'd timer, cleared when this attempt ends (body read included): AbortSignal.timeout's own timer is
        // unref'd, so a request waiting on nothing else let Node's event loop run dry (debugall A2: CI's net-meter test).
        const ctl = new AbortController();
        const ms = Math.max(250, Math.min(init.timeoutMs, left));
        timer = setTimeout(() => ctl.abort(new DOMException(`${host} timed out after ${ms} ms`, "TimeoutError")), ms);
        const own = ctl.signal;
        res = await fetchFn(url, { method: init.method ?? "GET", body: init.body, headers, signal: init.signal ? AbortSignal.any([own, init.signal]) : own });
      } catch (e) {
        if (isTimeout(e)) return { kind: "failed", status: null, reason: "timed out", tries };
        last = { kind: "failed", status: null, reason: "network error", tries };
        continue;
      }
      const challenge = isChallenge(res);
      if (challenge || REFUSAL_STATUSES.has(res.status)) {
        drop(res);
        const after = retryAfterMs(res.headers.get("retry-after"), clock());
        if (holds) {
          s.heldUntil = clock() + Math.max(HOST_HOLD_MS, after ?? 0);
          s.heldStatus = res.status;
        }
        return { kind: "refused", status: res.status, host, challenge, tries, retryAfterMs: after };
      }
      if (res.status === 304) {
        drop(res);
        return { kind: "not-modified", status: 304, tries };
      }
      const partOk = init.partial === true && res.status === 206;
      if (res.status !== 200 && !partOk) {
        drop(res);
        last = { kind: "failed", status: res.status, reason: `answered ${res.status}`, tries };
        if (RETRY_STATUSES.has(res.status)) continue;
        return last;
      }
      const validators: Validators = { etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
      try {
        return { kind: "ok", status: partOk ? 206 : 200, value: await consume(res), validators, tries };
      } catch (e) {
        return { kind: "failed", status: 200, reason: isTimeout(e) ? "timed out" : "unreadable", tries };
      }
    } finally {
      clearTimeout(timer);
      release();
    }
  }
  return last;
}

// ------------------------------------------------------------------------------------------- the drop-in

/**
 * The one fetch function every direct reader shares (apiaudit 2026-12-08), so they share each host's turns and
 * holds. It looks the global fetch up on every call, so the fetch memo and the request tally (net-meter.ts) still
 * see every request, and a test's stub of the global fetch is still used.
 */
export const SHARED_FETCH: FetchFn = (url, init) => fetch(url, init);

/** Under `node --test` a refusal stub must not hold its host for the next test in the same file. */
const underTest = () => typeof process !== "undefined" && !!process.env?.NODE_TEST_CONTEXT;

export type PoliteFetchInit = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal | null; timeoutMs?: number };

/**
 * A drop-in for `fetch(url, init)` in the outside readers: same arguments, a Response back, so each reader keeps its
 * own status checks, caches and refusal pauses. What changes is only the pacing:
 *  - one request at a time per host across every reader using it (two for Yahoo's chart hosts);
 *  - a time limit on every request (the caller's signal, and `timeoutMs`, default 10 s, of which the wait counts);
 *  - a host that refused (403, 418, 429, 451, a challenge page) is held for an hour for every other reader: they get
 *    the same refusal status back without a request, and their own refusal handling pauses them as before;
 *  - no retry (a reader that wanted one keeps its own), never a retry after a refusal.
 * A 200's body is read inside the host's turn. Another status comes back with an empty body; a challenge page comes
 * back as a 403 marked cf-mitigated: challenge. A timeout throws a TimeoutError, a network failure a TypeError,
 * as fetch does.
 */
export async function politeFetch(url: string, init: PoliteFetchInit = {}, deps: PoliteDeps & { fetchFn?: FetchFn } = {}): Promise<Response> {
  const clock = deps.clock ?? Date.now;
  const timeoutMs = init.timeoutMs ?? 10_000;
  const fetchFn = deps.fetchFn ?? SHARED_FETCH;
  if (init.signal?.aborted) throw init.signal.reason;
  const out = await politeRequest(
    fetchFn,
    url,
    { method: init.method, body: init.body, headers: init.headers, timeoutMs, deadline: clock() + timeoutMs, retry: false, signal: init.signal ?? null },
    async (res) => ({ body: new Uint8Array(await res.arrayBuffer()), headers: res.headers }),
    { ...deps, shareHolds: deps.shareHolds ?? (fetchFn === SHARED_FETCH && !underTest()) },
  );
  if (out.kind === "ok") return new Response(out.value.body, { status: 200, headers: out.value.headers });
  if (out.kind === "not-modified") return new Response(null, { status: 304 });
  if (out.kind === "refused") return new Response(null, { status: out.challenge ? 403 : out.status || 429, headers: out.challenge ? { "cf-mitigated": "challenge" } : out.retryAfterMs != null ? { "retry-after": String(Math.ceil(out.retryAfterMs / 1000)) } : {} });
  if (out.status != null && out.status !== 200) return new Response(null, { status: out.status });
  if (/timed out|out of time/.test(out.reason)) throw new DOMException(`${hostOf(url)} ${out.reason}`, "TimeoutError");
  throw new TypeError(`fetch failed: ${hostOf(url)} ${out.reason}`);
}

/** For tests: forget every host's turns and holds for a fetch function. */
export function resetHosts(fetchFn: object): void {
  STATE.delete(fetchFn);
}
