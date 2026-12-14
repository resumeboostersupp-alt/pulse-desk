// The lock in front of the whole site. Every request passes through here first (server/middleware/family-gate.ts):
// pages, server functions (/_serverFn/…) and /api routes all need a family cookie, except the short list of
// exemptions below, each of which has its own authentication or serves nothing private.
import type { Sql } from "../db.ts";
import { type AccessConfig, personForCode, safeEqual } from "./access.server.ts";
import { clientIp, isBlocked, recordFailure, safeNext, sameOriginPost } from "./guard.server.ts";
import { handleOAuthRoute } from "./oauth.server.ts";
import { NOT_SET_UP_TEXT, PAGE_HEADERS, loginPage, messagePage } from "./pages.server.ts";
import { clearSessionCookie, sessionCookie, sessionFromRequest, signSession } from "./session.server.ts";

export type GateDeps = { config: AccessConfig; sql: () => Promise<Sql>; env?: Record<string, string | undefined>; now?: () => number };
export type GateOutcome = { response: Response } | { pass: true; gated: boolean };

export const ROBOTS_TXT = "User-agent: *\nDisallow: /\n";

/** Paths that skip the cookie because they authenticate themselves or serve nothing private. Listed in docs/family-access.md. */
export const MACHINE_ROUTES = new Set([
  "/api/collect", // CRON_SECRET bearer, checked in the route (Vercel cron, GitHub "Watch" job)
  "/api/jobs", // CRON_SECRET bearer, checked in the route (GitHub "Watch" job: the collector's five lanes)
  "/api/health/daily", // CRON_SECRET bearer, checked in the route (GitHub "Daily health" job)
  "/api/tick", // cron-job.org pinger: a nudge that runs the collector when due; answers only ran/ok
  "/api/mcp", // OAuth bearer tokens, checked in the route
  "/api/alerts-feed", // a person's private feed token (?k=), checked in the route; only its hash is kept (reach, bet 2)
]);
/** Status answers the GitHub jobs read without a secret. Their ?detail=1 view needs a cookie or the CRON_SECRET bearer. */
export const STATUS_ROUTES = new Set(["/api/health", "/api/sources"]);

function isStatic(path: string): boolean {
  // /sw.js: the service worker (nextlevel bet 7), plain code with nothing private in it; a worker's script may not
  // be answered with a redirect to the sign-in page. /_vercel/: Vercel Web Analytics' own script and beacon.
  return path.startsWith("/assets/") || path.startsWith("/__grok/") || path === "/favicon.svg" || path === "/favicon.ico" || path === "/sw.js" || path.startsWith("/_vercel/");
}

function cronBearer(request: Request, env: Record<string, string | undefined>): boolean {
  const secret = env.CRON_SECRET;
  const sent = request.headers.get("authorization") ?? "";
  return !!secret && safeEqual(sent, `Bearer ${secret}`);
}

function wantsPage(request: Request, path: string): boolean {
  return (request.method === "GET" || request.method === "HEAD") && !path.startsWith("/api/") && !path.startsWith("/_serverFn");
}

function htmlResponse(body: string, status: number, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...PAGE_HEADERS, ...extra } });
}

function locked(request: Request, path: string, config: AccessConfig): Response {
  if (!config.people) {
    return wantsPage(request, path)
      ? htmlResponse(messagePage("Not set up", NOT_SET_UP_TEXT), 503)
      : Response.json({ error: "not_set_up", message: NOT_SET_UP_TEXT }, { status: 503, headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
  }
  if (wantsPage(request, path)) {
    const url = new URL(request.url);
    const next = safeNext(url.pathname + url.search);
    const location = next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
    return new Response(null, { status: 302, headers: { location, "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
  }
  return Response.json({ error: "sign_in_needed", message: "Sign in to Pulse Desk first." }, { status: 401, headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}

async function handleLogin(request: Request, deps: GateDeps): Promise<Response> {
  const { config } = deps;
  if (!config.people) return htmlResponse(messagePage("Not set up", NOT_SET_UP_TEXT), 503);
  const url = new URL(request.url);
  if (request.method === "GET" || request.method === "HEAD") {
    // Already signed in: go straight on.
    if (sessionFromRequest(config, request, deps.now?.())) return new Response(null, { status: 302, headers: { location: safeNext(url.searchParams.get("next")), "cache-control": "no-store" } });
    return htmlResponse(loginPage({ next: safeNext(url.searchParams.get("next")) }), 200);
  }
  if (request.method !== "POST") return htmlResponse(messagePage("Sign in", "Unsupported request."), 405);
  if (!sameOriginPost(request)) return htmlResponse(messagePage("Sign in", "This form must be sent from this site's own page."), 403);
  const form = new URLSearchParams((await request.text()).slice(0, 4096));
  const next = safeNext(form.get("next"));
  const ip = clientIp(request);
  let sql: Sql | null = null;
  try {
    sql = await deps.sql();
  } catch {
    sql = null;
  }
  if (await isBlocked(sql, "code", ip)) return htmlResponse(loginPage({ next, error: "Too many wrong codes from here. Wait 15 minutes and try again." }), 429);
  const person = personForCode(config, form.get("code") ?? "");
  if (!person) {
    await recordFailure(sql, "code", ip);
    return htmlResponse(loginPage({ next, error: "That code did not work." }), 401);
  }
  return new Response(null, { status: 303, headers: { location: next, "set-cookie": sessionCookie(signSession(config, person, deps.now?.())), "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}

export async function familyGate(request: Request, deps: GateDeps): Promise<GateOutcome> {
  const env = deps.env ?? process.env;
  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const { config } = deps;

  if (path === "/robots.txt") return { response: new Response(ROBOTS_TXT, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600", "x-robots-tag": "noindex, nofollow" } }) };
  if (isStatic(path)) return { pass: true, gated: false };
  if (config.disabled) return { pass: true, gated: false };
  // Owner 2026-12-05: the site is public unless FAMILY_ACCESS and AUTH_SECRET are set. Setting them turns the lock on.
  // With the lock off, the corner badge still asks who is signed in: answer "nobody" instead of letting the app 406.
  if (!config.people && path === "/family/whoami") return { response: Response.json({ name: null }, { status: 200, headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } }) };
  if (!config.people) return { pass: true, gated: false };

  const oauth = await handleOAuthRoute(request, { config, sql: deps.sql, env, now: deps.now });
  if (oauth) return { response: oauth };

  if (path === "/login") return { response: await handleLogin(request, deps) };
  if (path === "/logout") {
    if (request.method !== "POST" || !sameOriginPost(request)) return { response: htmlResponse(messagePage("Sign out", "Use the sign-out button on the site."), 405) };
    return { response: new Response(null, { status: 303, headers: { location: "/login", "set-cookie": clearSessionCookie(), "cache-control": "no-store" } }) };
  }
  if (path === "/family/whoami") {
    const who = sessionFromRequest(config, request, deps.now?.());
    return { response: Response.json(who ? { name: who.name } : { name: null }, { status: who ? 200 : 401, headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } }) };
  }

  if (MACHINE_ROUTES.has(path)) return { pass: true, gated: false };
  if (STATUS_ROUTES.has(path) && !url.searchParams.has("detail")) return { pass: true, gated: false };
  if (STATUS_ROUTES.has(path) && cronBearer(request, env)) return { pass: true, gated: false };

  if (sessionFromRequest(config, request, deps.now?.())) return { pass: true, gated: true };
  return { response: locked(request, path, config) };
}
