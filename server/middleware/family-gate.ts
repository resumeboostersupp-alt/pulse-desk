/**
 * The family lock (src/lib/family/gate.server.ts), run in front of everything the deployed server answers: pages,
 * server functions (/_serverFn/…), /api routes, the sign-in page and the OAuth endpoints for the Claude connector.
 * Auto-registered like grok-pwa.ts (vite.config.ts sets `serverDir: "./server"`); Nitro runs middleware in file-name
 * order, so this one ("family-…") runs before "grok-pwa.ts" and nothing reaches the app without passing it.
 *
 * Every response also gets `X-Robots-Tag: noindex, nofollow` and the security headers (src/lib/security-headers.ts,
 * each only where the route set none of its own), and a private page is never marked cacheable by a CDN.
 */
import { readAccessConfig } from "../../src/lib/family/access.server";
import { familyGate } from "../../src/lib/family/gate.server";
import { applySecurityHeaders } from "../../src/lib/security-headers";
import { applyQuietView } from "../../src/lib/quiet-view";

interface GateEvent {
  req: Request;
  res?: { headers?: Headers };
}

const ROBOTS = "noindex, nofollow";

function withHeaders(response: Response, gated: boolean, req?: Request, eventHeaders?: Headers): Response {
  const apply = (headers: Headers) => {
    headers.set("x-robots-tag", ROBOTS);
    applySecurityHeaders(headers);
    // weak1: the quiet view (?quiet=1 or its session cookie) enforces a site-only policy (src/lib/quiet-view.ts).
    // weak3: the event's headers (set below, before the handler) are merged into this answer by h3, so a quiet cookie
    // already set there is not set twice.
    if (req) applyQuietView(req.url, req.headers.get("cookie"), headers, [eventHeaders]);
    if (gated) {
      const cc = headers.get("cache-control") ?? "";
      if (!cc || /public|s-maxage/i.test(cc)) headers.set("cache-control", "private, no-store");
      // Vercel's edge caches on these too; a signed-in answer must never be served to anyone else.
      headers.delete("cdn-cache-control");
      headers.delete("vercel-cdn-cache-control");
      headers.append("vary", "Cookie");
    }
  };
  try {
    apply(response.headers);
    return response;
  } catch {
    // Immutable headers (a fetched or frozen response): copy into a new one.
    const headers = new Headers(response.headers);
    apply(headers);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
}

export default async function familyGateMiddleware(event: GateEvent, next: () => unknown | Promise<unknown>): Promise<unknown> {
  const config = readAccessConfig();
  const outcome = await familyGate(event.req, {
    config,
    sql: async () => (await import("../../src/lib/db")).getSql(),
  });
  if ("response" in outcome) return withHeaders(outcome.response, false, event.req);
  // For a handler that returns a plain value rather than a Response, h3 merges these into what it builds.
  event.res?.headers?.set("x-robots-tag", ROBOTS);
  if (event.res?.headers) {
    applySecurityHeaders(event.res.headers);
    applyQuietView(event.req.url, event.req.headers.get("cookie"), event.res.headers);
  }
  const result = await next();
  return result instanceof Response ? withHeaders(result, outcome.gated, event.req, event.res?.headers) : result;
}
