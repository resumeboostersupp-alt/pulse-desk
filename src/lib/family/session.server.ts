// The site cookie: a signed note of who signed in and when, plus a keyed fingerprint of their code. Nothing is stored
// server-side; every request re-checks the signature, the 30-day age and that the person and their code are still on
// the family list.
import { type AccessConfig, type Person, codeBinding, hmac, personStillValid, safeEqual } from "./access.server.ts";

/** __Host- means: Secure, Path=/, no Domain — the browser refuses it otherwise, so no sub-domain can set or read it. */
export const COOKIE_NAME = "__Host-pulse_family";
export const SESSION_DAYS = 30;
const SESSION_SECONDS = SESSION_DAYS * 24 * 3600;

type Payload = { v: 1; n: string; iat: number; b: string };

export function signSession(config: AccessConfig, person: Person, nowMs = Date.now()): string {
  if (!config.secret) throw new Error("not set up");
  const payload: Payload = { v: 1, n: person.name, iat: Math.floor(nowMs / 1000), b: codeBinding(config.secret, person) };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${hmac(config.secret, `session|${body}`)}`;
}

/** The signed-in person's name, or null for a missing, forged, expired, removed or re-coded session. */
export function verifySession(config: AccessConfig, token: string | null | undefined, nowMs = Date.now()): { name: string; iat: number } | null {
  if (!token || !config.secret || token.length > 1024) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!safeEqual(hmac(config.secret, `session|${body}`), sig)) return null;
  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
  } catch {
    return null;
  }
  if (payload?.v !== 1 || typeof payload.n !== "string" || typeof payload.iat !== "number" || typeof payload.b !== "string") return null;
  const now = Math.floor(nowMs / 1000);
  if (payload.iat > now + 300 || now - payload.iat > SESSION_SECONDS) return null;
  if (!personStillValid(config, payload.n, payload.b)) return null;
  return { name: payload.n, iat: payload.iat };
}

export function readCookie(request: Request, name = COOKIE_NAME): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function sessionCookie(token: string): string {
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

export function sessionFromRequest(config: AccessConfig, request: Request, nowMs = Date.now()) {
  return verifySession(config, readCookie(request), nowMs);
}
