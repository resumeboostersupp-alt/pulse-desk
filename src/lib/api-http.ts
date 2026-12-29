// The site's own /api answers, one way (feeds round 3, 2026-12-08: "our own API: consistent JSON shape, as-of and source
// on every figure, caching headers, input validation, plain error bodies, rate limiting for outside callers, a short
// machine-readable index"). Pure apart from the in-process rate-limit buckets.
//
// Every answer:
//   - is JSON with a `meta` block: { api: 1, endpoint, servedAt, asOf, source } — asOf is the time the figures describe
//     (the newest read behind them), source names where they come from;
//   - carries an ETag (a hash of the body without servedAt) and Cache-Control `private, max-age=N,
//     stale-while-revalidate=M` (private: the family gate keeps private answers, owner D6 keeps the data gated), and a
//     matching If-None-Match gets a 304 with no body;
//   - errors are `{ ok: false, error: { code, message }, meta }` with a plain sentence, never a stack;
//   - query parameters are checked against the endpoint's own list: an unknown one or a bad value is a 400 that says
//     which and what is allowed.
// Rate limit: callers from outside the site (no `sec-fetch-site: same-origin`) get RATE_PER_MIN requests a minute per
// address per endpoint in each server instance, then a 429 with Retry-After. The site's own pages and the GitHub jobs
// (which send the CRON secret) are not limited.

export const API_VERSION = 1;
export const RATE_PER_MIN = 30;

export type Meta = { api: number; endpoint: string; servedAt: string; asOf: string | null; source: string };

/** FNV-1a over a string, as 8 hex digits: a weak ETag, enough to tell two bodies apart. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export type CacheRule = { maxAgeS: number; swrS: number } | "no-store";

/** The Cache-Control value for a rule. */
export const cacheControl = (rule: CacheRule): string => (rule === "no-store" ? "no-store" : `private, max-age=${rule.maxAgeS}, stale-while-revalidate=${rule.swrS}`);

/**
 * A JSON answer with meta, ETag and caching. `request` is used for If-None-Match. The ETag ignores meta.servedAt, so
 * two reads of the same figures match.
 */
export function apiJson(request: Request | null, endpoint: string, body: Record<string, unknown>, opts: { status?: number; cache: CacheRule; asOf: string | null; source: string; now?: number }): Response {
  const meta: Meta = { api: API_VERSION, endpoint, servedAt: new Date(opts.now ?? Date.now()).toISOString(), asOf: opts.asOf, source: opts.source };
  const etag = `W/"${fnv1a(JSON.stringify({ ...body, meta: { ...meta, servedAt: null } }))}"`;
  const headers: Record<string, string> = { "cache-control": cacheControl(opts.cache), etag, "content-type": "application/json" };
  const status = opts.status ?? 200;
  if (status === 200 && opts.cache !== "no-store" && request?.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(JSON.stringify({ ...body, meta }), { status, headers });
}

/** A plain error answer. */
export function apiError(endpoint: string, status: number, code: string, message: string, extra: Record<string, string> = {}): Response {
  const meta: Meta = { api: API_VERSION, endpoint, servedAt: new Date().toISOString(), asOf: null, source: "Pulse Desk" };
  return new Response(JSON.stringify({ ok: false, error: { code, message }, meta }), { status, headers: { "cache-control": "no-store", "content-type": "application/json", ...extra } });
}

export type ParamRule = { pattern: RegExp; says: string };

/** Checks a URL's query against the endpoint's allowed parameters. Null when fine, else the 400 message. */
export function checkQuery(url: URL, allowed: Readonly<Record<string, ParamRule>>): string | null {
  for (const [name, value] of url.searchParams) {
    const rule = allowed[name];
    if (!rule) return `Unknown parameter "${name}". Allowed: ${Object.keys(allowed).length ? Object.entries(allowed).map(([k, r]) => `${k} (${r.says})`).join(", ") : "none"}.`;
    if (!rule.pattern.test(value)) return `Parameter "${name}" must be ${rule.says}.`;
  }
  return null;
}

/** The caller's address as the platform passes it (first x-forwarded-for entry, else x-real-ip), or "unknown". */
export function callerOf(request: Request): string {
  const xf = request.headers.get("x-forwarded-for");
  return (xf ? xf.split(",")[0] : request.headers.get("x-real-ip") ?? "unknown").trim() || "unknown";
}

/** Whether the request comes from the site's own pages or its own jobs (never limited). */
export function isOwnCaller(request: Request): boolean {
  if ((request.headers.get("sec-fetch-site") ?? "") === "same-origin") return true;
  const secret = typeof process !== "undefined" ? process.env?.CRON_SECRET : undefined;
  return !!secret && request.headers.get("authorization") === `Bearer ${secret}`;
}

const buckets = new Map<string, { start: number; n: number }>();

/** A fixed one-minute window per caller and endpoint. Null when allowed; else the seconds until the window turns. */
export function rateLimited(key: string, now: number, perMin: number = RATE_PER_MIN): number | null {
  const b = buckets.get(key);
  if (!b || now - b.start >= 60_000) {
    buckets.set(key, { start: now, n: 1 });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start >= 60_000) buckets.delete(k);
    return null;
  }
  b.n++;
  return b.n > perMin ? Math.max(1, Math.ceil((b.start + 60_000 - now) / 1000)) : null;
}

/** The 429 for an outside caller past its allowance, or null. */
export function limitOutside(request: Request, endpoint: string, now: number = Date.now(), perMin: number = RATE_PER_MIN): Response | null {
  if (isOwnCaller(request)) return null;
  const wait = rateLimited(`${endpoint}|${callerOf(request)}`, now, perMin);
  return wait == null ? null : apiError(endpoint, 429, "rate_limited", `At most ${perMin} requests a minute from one address to ${endpoint}; try again in ${wait} s.`, { "retry-after": String(wait) });
}

/** For tests: forget every bucket. */
export const resetRateLimits = () => buckets.clear();

/** The machine-readable index of the site's /api endpoints (GET /api). */
export const API_INDEX = [
  { path: "/api", method: "GET", what: "This index.", params: {}, cache: "private, max-age=300", auth: "none" },
  { path: "/api/health", method: "GET", what: "Yes-or-no checks (collector, prices, scan, ranking, each exchange's list), the exchanges' block and the data-quality findings; 503 when a check fails.", params: { detail: "1 adds the feeds (each warmed feed against its cadence, the always-live share, the per-feed monitors), the network tally and the stored database check" }, cache: "no-store", auth: "none" },
  { path: "/api/quotes", method: "GET", what: "The fast lane (off unless REALTIME_FAST_LANE=on; 404 fast_lane_off otherwise): prices for up to 20 symbols, the widened board's rows, or this instance's request counts against its hourly ceilings. Never touches the database on the request path.", params: { s: "up to 20 comma-separated symbols", board: "all, equity, crypto, futures or fx", coinbases: "1 for the Kraken coins' prices of the last 26 hours (edge copy, 12 hours; 204 when none is held)", futurebases: "1 for each future's settlement before its session (edge copy, 2 hours; 204 when none is held)", status: "1 for the counts" }, cache: "public, s-maxage=15, stale-while-revalidate=30 (board 45)", auth: "none" },
  { path: "/api/figures", method: "GET", what: "The stored values behind figures a page draws, for the live check's page-against-store comparison: only the stored lists on the per-tab freshness map. Store only.", params: { f: "up to 12 comma-separated refs, each <stored list>|<path>, e.g. spikes|rows[symbol=AAPL].ret1" }, cache: "no-store", auth: "none" },
  { path: "/api/feeds", method: "GET", what: "Every kept feed's class (warmed / read on view), cadence, last read time and state; the always-live block; the per-feed data monitors. Store only.", params: { state: "one of ok, late, failing, empty, paused (filters the list)", cls: "warmed or on-view" }, cache: "private, max-age=60, stale-while-revalidate=300", auth: "none" },
  { path: "/api/sentiment3", method: "GET", what: "What people are saying: with part=coverage, how much of the news store the expert and media columns can stand on and the measured accuracy of the reading rules; with part=board, the newest daily record as the Sentiment boards read it, the market-wide summary and the forward tests' tallies; with part=gaps, how many listed stocks in each market-value tier have a story, an independent story, a sentiment level and a catalyst date, stories by source, and the 25 most traded stocks with no story; with symbol and kind, one asset's view as its market page shows it. Store only.", params: { part: "coverage, board or gaps", symbol: "a symbol such as AAPL, BTC-USD, CL=F or EURUSD=X", kind: "equity, crypto, futures or fx (default equity)" }, cache: "private, max-age=300, stale-while-revalidate=900", auth: "none" },
  { path: "/api/smalldeals", method: "GET", what: "Small-company deals ($0.01 to $5, exchange-listed only): with part=counts, deals stored by class and month, the reader's state and its switches; with part=sample, the labelling sample of SEC filings once stored. Store only.", params: { part: "counts or sample" }, cache: "private, max-age=300, stale-while-revalidate=900", auth: "none" },
  { path: "/api/sources", method: "GET", what: "The source watch: whether each outside source answers; 503 on an alarm (a source down or refusing a day or more).", params: { detail: "1 adds every source", quiet: "1 always answers 200" }, cache: "no-store", auth: "none" },
  { path: "/api/version", method: "GET", what: "The build the server runs, and how its release was checked.", params: {}, cache: "no-store", auth: "none" },
  { path: "/api/snapshot", method: "GET", what: "The Under $10 lists (or ?part=explosive the Explosive board) as one file, for the saved copies.", params: { part: "explosive" }, cache: "no-store", auth: "none" },
  { path: "/api/health/daily", method: "GET", what: "Runs the daily check (GitHub job only).", params: {}, cache: "no-store", auth: "CRON secret" },
  { path: "/api/tick", method: "GET", what: "Nudges the collector inside its database window: runs it only when its last run is over fourteen minutes old (pingers, open pages, the GitHub Watch).", params: {}, cache: "no-store", auth: "none (rate-limited for outside callers)" },
  { path: "/api/collect", method: "GET", what: "Runs the collector (Vercel cron only).", params: {}, cache: "no-store", auth: "CRON secret" },
  { path: "/api/mcp", method: "POST", what: "The read-only MCP connector for Claude.", params: {}, cache: "no-store", auth: "family lock when on" },
  { path: "/api/client-errors", method: "POST", what: "The site's own pages report a browser error (clientwatch): build, path and tab, a cleaned message, the browser family; 204, nothing read back. At most 20 a minute per browser and per address.", params: {}, cache: "no-store", auth: "the site's own pages (same-origin) and the family lock when on" },
] as const;
