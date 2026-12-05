// Request checks shared by the sign-in page and the OAuth form: the caller's address, a same-site check on form posts,
// a rate limit on wrong codes kept in the kv table, and a safe "where to go after signing in" path.
import type { Sql } from "../db.ts";
import { sha256Hex } from "./access.server.ts";

export const FAIL_LIMIT = 10;
export const FAIL_WINDOW_MIN = 15;

/** The caller's address as Vercel reports it. Vercel sets these headers itself, so a caller cannot choose them there. */
export function clientIp(request: Request): string {
  const h = request.headers;
  const first = (v: string | null) => (v ? v.split(",")[0]!.trim() : "");
  return first(h.get("x-vercel-forwarded-for")) || first(h.get("x-real-ip")) || first(h.get("x-forwarded-for")) || "unknown";
}

/** The host the request was addressed to (Vercel puts the public one in x-forwarded-host). */
export function requestHost(request: Request): string {
  return (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host).split(",")[0]!.trim().toLowerCase();
}

/** The public origin of this site: PUBLIC_ORIGIN when set, otherwise the request's own. */
export function siteOrigin(request: Request, env: Record<string, string | undefined> = process.env): string {
  const fixed = (env.PUBLIC_ORIGIN ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^/]+$/i.test(fixed)) return fixed.toLowerCase();
  const url = new URL(request.url);
  const proto = (request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")).split(",")[0]!.trim();
  return `${proto === "http" ? "http" : "https"}://${requestHost(request)}`;
}

/**
 * A form post must come from a page of this site: the browser's Origin header names this host, or (when a browser
 * sends no Origin) Sec-Fetch-Site says same-origin. Together with SameSite=Lax this stops another site posting forms.
 */
export function sameOriginPost(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin && origin !== "null") {
    try {
      return new URL(origin).host.toLowerCase() === requestHost(request);
    } catch {
      return false;
    }
  }
  return request.headers.get("sec-fetch-site") === "same-origin";
}

function hasControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || c === 0x5c) return true;
  }
  return false;
}

/** A path inside this site to return to after signing in; anything else becomes "/". */
export function safeNext(raw: string | null | undefined): string {
  const value = String(raw ?? "");
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\") || hasControlOrBackslash(value)) return "/";
  if (value.length > 512) return "/";
  if (value.startsWith("/login") || value.startsWith("/logout")) return "/";
  return value;
}

function failKey(scope: string, ip: string): string {
  return `family-fail:${scope}:${sha256Hex(ip).slice(0, 32)}`;
}

/**
 * Whether this address has used up its wrong guesses for now. A database error lets the attempt through: the limit is a
 * brake, not the lock (codes are 20 random characters), and a database hiccup must not lock the family out.
 */
export async function isBlocked(sql: Sql | null, scope: string, ip: string, limit = FAIL_LIMIT): Promise<boolean> {
  if (!sql) return false;
  try {
    const rows = await sql<{ n: number }>`select coalesce((value->>'n')::int, 0) as n from kv where key = ${failKey(scope, ip)} and at > now() - make_interval(mins => ${FAIL_WINDOW_MIN})`;
    return Number(rows[0]?.n ?? 0) >= limit;
  } catch {
    return false;
  }
}

/** Counts one wrong guess; the window starts at the first wrong guess and resets after FAIL_WINDOW_MIN minutes. */
export async function recordFailure(sql: Sql | null, scope: string, ip: string): Promise<void> {
  if (!sql) return;
  try {
    await sql`insert into kv (key, value, at) values (${failKey(scope, ip)}, '{"n":1}'::jsonb, now())
      on conflict (key) do update set
        value = case when kv.at <= now() - make_interval(mins => ${FAIL_WINDOW_MIN}) then '{"n":1}'::jsonb
                     else jsonb_build_object('n', coalesce((kv.value->>'n')::int, 0) + 1) end,
        at = case when kv.at <= now() - make_interval(mins => ${FAIL_WINDOW_MIN}) then now() else kv.at end`;
  } catch {
    // The limit is a brake, not the lock: the codes themselves are long enough that guessing is hopeless.
  }
}
