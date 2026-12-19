// Security headers on every answer the deployed server gives (enterprise1, 2026-12-19), set by
// server/middleware/family-gate.ts. A header a route set itself is kept (the sign-in page sends its own stricter
// policy), so this only fills what is missing.
//
// Enforced now (none of them can change what a page draws):
//   - Strict-Transport-Security: browsers use https only, for a year (no includeSubDomains, no preload list: the
//     site lives on a shared vercel.app name, and the preload list is an owner decision that is slow to undo);
//   - X-Content-Type-Options nosniff; Referrer-Policy strict-origin-when-cross-origin (a ?k= feed address or a
//     page's query never reaches another site);
//   - Content-Security-Policy with only frame-ancestors, object-src and base-uri: no other site can frame the desk
//     (the app builder's own preview hosts excepted), no plugin content, no <base> rewrite;
//   - Permissions-Policy: no camera, microphone, location, payment or USB (the desk uses none; notifications and
//     push are not covered by it and keep working).
// Report-only first: the full policy below is sent as Content-Security-Policy-Report-Only. A browser blocks nothing
// under it; it logs each break of it to the console, and the live check (scripts/smoke.mjs) lists those as
// "csp-report" findings to look at. When a few weeks of live checks list none, it can be enforced (an owner step).

/** Hosts the pages may open sockets to (src/lib/stream-client.ts, src/lib/pyth-feeds.ts). */
export const SOCKET_HOSTS = ["wss://streamer.finance.yahoo.com", "wss://ws-feed.exchange.coinbase.com", "wss://ws.kraken.com", "wss://*.dourolabs.app"];
/** The app builder's preview hosts (src/lib/preview-embedder-origin.ts), the only outside sites allowed to frame it. */
export const FRAME_HOSTS = ["https://grok.com", "https://*.grok.com", "https://*.grok-sandbox.com"];

export const ENFORCED_CSP = `frame-ancestors 'self' ${FRAME_HOSTS.join(" ")}; object-src 'none'; base-uri 'self'`;

export const REPORT_ONLY_CSP = [
  "default-src 'self'",
  // TanStack Start writes its hydration data as inline scripts; the builder's extension script comes from grok.com.
  "script-src 'self' 'unsafe-inline' https://grok.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${SOCKET_HOSTS.join(" ")}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  `frame-ancestors 'self' ${FRAME_HOSTS.join(" ")}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://claude.ai https://claude.com",
].join("; ");

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": ENFORCED_CSP,
  "content-security-policy-report-only": REPORT_ONLY_CSP,
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

/** Sets each security header the answer does not already carry. */
export function applySecurityHeaders(headers: Headers): void {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!headers.has(k)) headers.set(k, v);
}
