// The quiet view (weak1, W1, 2026-12-23): ?quiet=1 makes a page open NO connection to any host but the site itself,
// so a machine that an outside host refuses (Kraken's socket has refused the builders' machine since 2026-12-13) can
// look at the live site. Kept for the browser session: a session cookie (the server's half) and sessionStorage (the
// page's half). ?quiet=0 ends it.
//
// Two layers, so a missed code path cannot leak:
//   1. the page: sharedStreamClient() (src/lib/stream-client.ts) answers null, so no Yahoo, Coinbase, Kraken or Pyth
//      socket is opened; every caller already treats null as "no stream" and draws the site's own server reads (the
//      price board, the snapshot polls), exactly as on the server. Page-view analytics are not sent.
//   2. the browser: the server answers a quiet request with an ENFORCED Content-Security-Policy whose connect-src,
//      script-src, img-src, font-src and frame-src are the site itself only. Any request to another host is refused
//      inside the browser before it leaves the machine (the grok.com builder script included).
// A small "Quiet view" note at the foot of the page says so, with a link that ends it.

export const QUIET_PARAM = "quiet";
export const QUIET_COOKIE = "pd_quiet";
export const QUIET_STORAGE_KEY = "pulse-desk:quiet";

/** Enforced in the quiet view: nothing but the site itself (inline scripts and styles stay: TanStack's hydration data). */
export const QUIET_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self'",
  "frame-src 'none'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/** What a request asks for: "on" (?quiet=1), "off" (?quiet=0) or null (nothing said: the cookie decides). */
export function quietAsked(search: string | URLSearchParams): "on" | "off" | null {
  const p = typeof search === "string" ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search) : search;
  const v = p.get(QUIET_PARAM);
  if (v == null) return null;
  return v === "0" || v === "false" || v === "off" ? "off" : "on";
}

/** Whether a Cookie header carries the quiet cookie. */
export function quietCookieOn(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(";").some((c) => c.trim() === `${QUIET_COOKIE}=1`);
}

/** The server's decision for one request: quiet or not, and the cookie to set or clear (null: leave it). */
export function quietDecision(url: string, cookieHeader: string | null | undefined): { quiet: boolean; setCookie: string | null } {
  let u: URL;
  try {
    u = new URL(url, "http://local");
  } catch {
    return { quiet: quietCookieOn(cookieHeader), setCookie: null };
  }
  const asked = quietAsked(u.searchParams);
  const secure = u.protocol === "https:" ? "; Secure" : "";
  // A session cookie (no Max-Age, no Expires): it ends when the browser session does.
  if (asked === "on") return { quiet: true, setCookie: `${QUIET_COOKIE}=1; Path=/; SameSite=Lax${secure}` };
  if (asked === "off") return { quiet: false, setCookie: quietCookieOn(cookieHeader) ? `${QUIET_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}` : null };
  return { quiet: quietCookieOn(cookieHeader), setCookie: null };
}

/**
 * Server half: on a quiet request, adds the enforced quiet policy (appended, so a route's own policy still applies:
 * the browser enforces every policy it is sent), sets the cookie and keeps the answer out of every shared cache.
 */
export function applyQuietView(url: string, cookieHeader: string | null | undefined, headers: Headers, alsoSentWith: ReadonlyArray<Headers | null | undefined> = []): boolean {
  const d = quietDecision(url, cookieHeader);
  // weak2: the middleware can pass one answer through twice (the deployed ?quiet=1 answer of 2026-12-23 09:00Z carried
  // two identical pd_quiet cookies): the cookie is added once.
  // weak3: still two on the deployed eeb557b4 at 13:30Z. The middleware sets the cookie on the event's headers before
  // the handler and again on the handler's own Response, and h3 appends the event's set-cookie lines to that Response.
  // Two Headers objects, so the check above never saw the first. alsoSentWith names headers that will be merged into
  // this answer; a cookie already set there is not added again.
  const setCookiesOf = (h: Headers) => (typeof h.getSetCookie === "function" ? h.getSetCookie() : (h.get("set-cookie") ?? "").split(/,\s*(?=[^;=\s]+=)/));
  const already = [headers, ...alsoSentWith].flatMap((h) => (h ? setCookiesOf(h) : []));
  if (d.setCookie && !already.includes(d.setCookie)) headers.append("set-cookie", d.setCookie);
  if (!d.quiet) return false;
  if (!(headers.get("content-security-policy") ?? "").includes("connect-src 'self';")) headers.append("content-security-policy", QUIET_CSP);
  headers.set("cache-control", "private, no-store");
  headers.delete("cdn-cache-control");
  headers.delete("vercel-cdn-cache-control");
  return true;
}

type StoreLike = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

/** Page half, pure: reads the address, then the session store, then the cookie; remembers a ?quiet=1 in the store. */
export function quietFrom(search: string, store: StoreLike | null, cookie: string): boolean {
  const asked = quietAsked(search);
  try {
    if (asked === "on") store?.setItem(QUIET_STORAGE_KEY, "1");
    if (asked === "off") store?.removeItem(QUIET_STORAGE_KEY);
  } catch {
    // A store that refuses (private mode) only loses the memory; the address and the cookie still decide.
  }
  if (asked) return asked === "on";
  try {
    if (store?.getItem(QUIET_STORAGE_KEY) === "1") return true;
  } catch {
    // as above
  }
  return quietCookieOn(cookie);
}

let decided: boolean | null = null;

/** Whether this page is in the quiet view (false on the server, where no outside socket is ever opened by a page). */
export function isQuietView(): boolean {
  if (typeof window === "undefined") return false;
  if (decided != null) return decided;
  let store: StoreLike | null = null;
  try {
    store = window.sessionStorage;
  } catch {
    store = null;
  }
  decided = quietFrom(window.location.search, store, typeof document !== "undefined" ? document.cookie : "");
  return decided;
}

/** The address that ends the quiet view on this page. */
export function quietOffHref(pathname: string, search: string): string {
  const p = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  p.set(QUIET_PARAM, "0");
  return `${pathname}?${p.toString()}`;
}
