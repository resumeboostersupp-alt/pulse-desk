// A small OAuth 2.1 authorization server for the family's Claude connector (/api/mcp): metadata (RFC 8414, RFC 9728),
// dynamic client registration (RFC 7591) limited to Claude's own callback hosts and loopback, an authorization form
// that asks for the family access code, PKCE S256 only, one-time codes, and access/refresh tokens with refresh
// rotation and reuse detection. Only SHA-256 hashes of codes and tokens are stored.
import type { Sql } from "../db.ts";
import { type AccessConfig, codeBinding, personForCode, personStillValid, randomToken, safeEqual, sha256Hex } from "./access.server.ts";
import { clientIp, isBlocked, recordFailure, sameOriginPost, siteOrigin } from "./guard.server.ts";
import { NOT_SET_UP_TEXT, PAGE_HEADERS, authorizePage, messagePage } from "./pages.server.ts";
import { createHash } from "node:crypto";

export const ACCESS_SECONDS = 3600;
export const REFRESH_SECONDS = 30 * 24 * 3600;
export const CODE_SECONDS = 300;
export const MCP_PATH = "/api/mcp";
export const SCOPE = "read";
const MAX_CLIENTS_PER_HOUR = 30;

export type OAuthDeps = { sql: () => Promise<Sql>; config: AccessConfig; env?: Record<string, string | undefined>; now?: () => number };

const JSON_HEADERS: Record<string, string> = {
  "content-type": "application/json",
  "cache-control": "no-store",
  pragma: "no-cache",
  "x-robots-tag": "noindex, nofollow",
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function oauthError(error: string, description: string, status = 400): Response {
  return json({ error, error_description: description }, status);
}

function html(body: string, status = 200): Response {
  return new Response(body, { status, headers: PAGE_HEADERS });
}

export function resourceUrl(origin: string): string {
  return `${origin}${MCP_PATH}`;
}

export function protectedResourceMetadataUrl(origin: string): string {
  return `${origin}/.well-known/oauth-protected-resource${MCP_PATH}`;
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: resourceUrl(origin),
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [SCOPE],
    resource_name: "Pulse Desk (read-only)",
  };
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true,
  };
}

/**
 * Redirect URIs a client may register: Claude's web callback hosts over https, and loopback over http on any port
 * (Claude Code listens on a local port). No user-info, no fragment, nothing else.
 */
export function allowedRedirectUri(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length > 512) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash || raw.includes("#")) return false;
  if (url.protocol === "https:") return (url.hostname === "claude.ai" || url.hostname === "claude.com") && url.port === "";
  if (url.protocol === "http:") return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  return false;
}

/** Exact match, except that a loopback redirect may differ in port only (RFC 8252 §7.3). */
function redirectMatches(registered: string[], asked: string): boolean {
  if (registered.includes(asked)) return true;
  let a: URL;
  try {
    a = new URL(asked);
  } catch {
    return false;
  }
  if (a.protocol !== "http:" || !(a.hostname === "localhost" || a.hostname === "127.0.0.1")) return false;
  return registered.some((r) => {
    try {
      const u = new URL(r);
      return u.protocol === a.protocol && u.hostname === a.hostname && u.pathname === a.pathname && u.search === a.search;
    } catch {
      return false;
    }
  });
}

function hashOf(token: string): string {
  return sha256Hex(`pulse-oauth|${token}`);
}

function s256(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

async function readForm(request: Request): Promise<URLSearchParams> {
  const type = request.headers.get("content-type") ?? "";
  const text = (await request.text()).slice(0, 16_384);
  if (type.includes("application/json")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(obj ?? {})) if (typeof v === "string") p.set(k, v);
      return p;
    } catch {
      return new URLSearchParams();
    }
  }
  return new URLSearchParams(text);
}

type Client = { client_id: string; client_name: string; redirect_uris: string[] };

async function loadClient(sql: Sql, clientId: string): Promise<Client | null> {
  if (!clientId || clientId.length > 100) return null;
  const rows = await sql<{ client_id: string; client_name: string; redirect_uris: unknown }>`select client_id, client_name, redirect_uris from family_oauth_clients where client_id = ${clientId}`;
  const row = rows[0];
  if (!row) return null;
  const uris = typeof row.redirect_uris === "string" ? (JSON.parse(row.redirect_uris) as unknown) : row.redirect_uris;
  return { client_id: row.client_id, client_name: row.client_name, redirect_uris: Array.isArray(uris) ? uris.filter((u): u is string => typeof u === "string") : [] };
}

// ---------------------------------------------------------------- registration

export async function handleRegister(request: Request, deps: OAuthDeps): Promise<Response> {
  if (request.method !== "POST") return oauthError("invalid_request", "Use POST.", 405);
  if (!deps.config.people) return oauthError("temporarily_unavailable", "Access is not set up yet.", 503);
  let body: Record<string, unknown>;
  try {
    const text = (await request.text()).slice(0, 16_384);
    body = JSON.parse(text) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not an object");
  } catch {
    return oauthError("invalid_client_metadata", "The body must be a JSON object.");
  }
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 5) return oauthError("invalid_redirect_uri", "Give one to five redirect_uris.");
  if (!uris.every(allowedRedirectUri)) return oauthError("invalid_redirect_uri", "Only Claude's own callback addresses (https://claude.ai, https://claude.com) and http://localhost or http://127.0.0.1 are accepted.");
  const grants = body.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || grants.some((g) => g !== "authorization_code" && g !== "refresh_token"))) {
    return oauthError("invalid_client_metadata", "Only the authorization_code and refresh_token grants are supported.");
  }
  const responses = body.response_types;
  if (responses !== undefined && (!Array.isArray(responses) || responses.some((r) => r !== "code"))) return oauthError("invalid_client_metadata", "Only response_type code is supported.");
  const name = typeof body.client_name === "string" ? [...body.client_name].filter((ch) => ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) !== 0x7f && ch !== "<" && ch !== ">").join("").trim().slice(0, 80) : "";
  const sql = await deps.sql();
  // A brake on anyone filling the table: registrations per address per hour.
  const ip = clientIp(request);
  if (await isBlocked(sql, "register", ip, 20)) return oauthError("invalid_request", "Too many registrations from this address; try again later.", 429);
  const [count] = await sql<{ n: number }>`select count(*)::int as n from family_oauth_clients where created_at > now() - interval '1 hour'`;
  if (Number(count?.n ?? 0) >= MAX_CLIENTS_PER_HOUR) return oauthError("invalid_request", "Too many registrations just now; try again later.", 429);
  await recordFailure(sql, "register", ip);
  const clientId = `pd_${randomToken(18)}`;
  const issued = Math.floor((deps.now?.() ?? Date.now()) / 1000);
  await sql`insert into family_oauth_clients (client_id, client_name, redirect_uris) values (${clientId}, ${name}, ${JSON.stringify(uris)}::jsonb)`;
  return json(
    {
      client_id: clientId,
      client_id_issued_at: issued,
      client_name: name || undefined,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: SCOPE,
    },
    201,
  );
}

// ---------------------------------------------------------------- authorization

const AUTH_FIELDS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"] as const;

type AuthCheck =
  | { ok: true; client: Client; params: Record<string, string> }
  | { ok: false; response: Response };

function errorRedirect(redirectUri: string, state: string, issuer: string, error: string, description: string): Response {
  const url = new URL(redirectUri);
  url.searchParams.set("error", error);
  url.searchParams.set("error_description", description);
  if (state) url.searchParams.set("state", state);
  url.searchParams.set("iss", issuer);
  return new Response(null, { status: 302, headers: { location: url.toString(), "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}

async function checkAuthorizeParams(get: (k: string) => string | null, sql: Sql, origin: string): Promise<AuthCheck> {
  const params: Record<string, string> = {};
  for (const k of AUTH_FIELDS) {
    const v = get(k);
    if (v != null) params[k] = v.slice(0, 1024);
  }
  const client = await loadClient(sql, params.client_id ?? "");
  // Until the client and its redirect are known good, never redirect anywhere: show the problem here instead.
  if (!client) return { ok: false, response: html(messagePage("Cannot connect", "This connection request is not recognised. Start connecting again from Claude."), 400) };
  const redirectUri = params.redirect_uri ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0]! : "");
  if (!redirectUri || !allowedRedirectUri(redirectUri) || !redirectMatches(client.redirect_uris, redirectUri)) {
    return { ok: false, response: html(messagePage("Cannot connect", "This connection request has an address that was not registered. Start connecting again from Claude."), 400) };
  }
  params.redirect_uri = redirectUri;
  const state = params.state ?? "";
  if (params.response_type !== "code") return { ok: false, response: errorRedirect(redirectUri, state, origin, "unsupported_response_type", "Only response_type=code is supported.") };
  const challenge = params.code_challenge ?? "";
  if (!challenge) return { ok: false, response: errorRedirect(redirectUri, state, origin, "invalid_request", "PKCE is required: send code_challenge with code_challenge_method=S256.") };
  if (params.code_challenge_method !== "S256") return { ok: false, response: errorRedirect(redirectUri, state, origin, "invalid_request", "Only code_challenge_method=S256 is accepted.") };
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return { ok: false, response: errorRedirect(redirectUri, state, origin, "invalid_request", "code_challenge is not an S256 challenge.") };
  if (params.resource && !validResource(params.resource, origin)) return { ok: false, response: errorRedirect(redirectUri, state, origin, "invalid_target", "This server only issues tokens for its own /api/mcp.") };
  if (params.scope && !params.scope.split(" ").every((s) => s === SCOPE || s === "")) return { ok: false, response: errorRedirect(redirectUri, state, origin, "invalid_scope", "The only scope is read.") };
  return { ok: true, client, params };
}

function validResource(resource: string, origin: string): boolean {
  const r = resource.replace(/\/+$/, "");
  return r === resourceUrl(origin) || r === origin;
}

export async function handleAuthorize(request: Request, deps: OAuthDeps): Promise<Response> {
  const origin = siteOrigin(request, deps.env);
  if (!deps.config.people) return html(messagePage("Not set up", NOT_SET_UP_TEXT), 503);
  const sql = await deps.sql();
  if (request.method === "GET") {
    const q = new URL(request.url).searchParams;
    const check = await checkAuthorizeParams((k) => q.get(k), sql, origin);
    if (!check.ok) return check.response;
    return html(authorizePage({ clientName: check.client.client_name || "An app", params: check.params }));
  }
  if (request.method !== "POST") return html(messagePage("Cannot connect", "Unsupported request."), 405);
  if (!sameOriginPost(request)) return html(messagePage("Cannot connect", "This form must be sent from this site's own page."), 403);
  const form = await readForm(request);
  const check = await checkAuthorizeParams((k) => form.get(k), sql, origin);
  if (!check.ok) return check.response;
  const ip = clientIp(request);
  const page = (error: string, status: number) => html(authorizePage({ clientName: check.client.client_name || "An app", params: check.params, error }), status);
  if (await isBlocked(sql, "code", ip)) return page("Too many wrong codes from here. Wait 15 minutes and try again.", 429);
  const person = personForCode(deps.config, form.get("access_code") ?? "");
  if (!person) {
    await recordFailure(sql, "code", ip);
    return page("That code did not work.", 401);
  }
  const code = randomToken(32);
  const now = deps.now?.() ?? Date.now();
  await sql`delete from family_oauth_codes where expires_at < now()`;
  await sql`insert into family_oauth_codes (code_hash, client_id, redirect_uri, code_challenge, person, binding, expires_at)
    values (${hashOf(code)}, ${check.client.client_id}, ${check.params.redirect_uri}, ${check.params.code_challenge}, ${person.name}, ${codeBinding(deps.config.secret!, person)}, ${new Date(now + CODE_SECONDS * 1000).toISOString()})`;
  const url = new URL(check.params.redirect_uri!);
  url.searchParams.set("code", code);
  if (check.params.state) url.searchParams.set("state", check.params.state);
  url.searchParams.set("iss", origin);
  return new Response(null, { status: 302, headers: { location: url.toString(), "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow" } });
}

// ---------------------------------------------------------------- tokens

async function issueTokens(sql: Sql, clientId: string, person: string, binding: string, grantId: string, nowMs: number) {
  const access = randomToken(32);
  const refresh = randomToken(32);
  await sql`delete from family_oauth_tokens where expires_at < now() - interval '1 day'`;
  await sql`insert into family_oauth_tokens (token_hash, kind, client_id, person, binding, grant_id, expires_at) values
    (${hashOf(access)}, 'access', ${clientId}, ${person}, ${binding}, ${grantId}, ${new Date(nowMs + ACCESS_SECONDS * 1000).toISOString()}),
    (${hashOf(refresh)}, 'refresh', ${clientId}, ${person}, ${binding}, ${grantId}, ${new Date(nowMs + REFRESH_SECONDS * 1000).toISOString()})`;
  return json({ access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE });
}

export async function handleToken(request: Request, deps: OAuthDeps): Promise<Response> {
  if (request.method !== "POST") return oauthError("invalid_request", "Use POST.", 405);
  if (!deps.config.people) return oauthError("temporarily_unavailable", "Access is not set up yet.", 503);
  const form = await readForm(request);
  const sql = await deps.sql();
  const now = deps.now?.() ?? Date.now();
  const clientId = form.get("client_id") ?? "";
  const grant = form.get("grant_type");
  const client = await loadClient(sql, clientId);
  if (!client) return oauthError("invalid_client", "Unknown client.", 401);

  if (grant === "authorization_code") {
    const code = form.get("code") ?? "";
    const verifier = form.get("code_verifier") ?? "";
    if (!code || !verifier) return oauthError("invalid_request", "code and code_verifier are required.");
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return oauthError("invalid_grant", "code_verifier is malformed.");
    const resource = form.get("resource");
    if (resource && !validResource(resource, siteOrigin(request, deps.env))) return oauthError("invalid_target", "This server only issues tokens for its own /api/mcp.");
    // One use only: the row is deleted as it is read, so a replayed code finds nothing.
    const rows = await sql<{ client_id: string; redirect_uri: string; code_challenge: string; person: string; binding: string; expired: boolean }>`
      delete from family_oauth_codes where code_hash = ${hashOf(code)}
      returning client_id, redirect_uri, code_challenge, person, binding, (expires_at < ${new Date(now).toISOString()}::timestamptz) as expired`;
    const row = rows[0];
    if (!row || row.expired) return oauthError("invalid_grant", "The code is unknown, used or expired.");
    if (!safeEqual(row.client_id, client.client_id)) return oauthError("invalid_grant", "The code was issued to another client.");
    const redirect = form.get("redirect_uri");
    if (redirect !== null && !safeEqual(redirect, row.redirect_uri)) return oauthError("invalid_grant", "redirect_uri does not match.");
    if (!safeEqual(s256(verifier), row.code_challenge)) return oauthError("invalid_grant", "PKCE check failed.");
    if (!personStillValid(deps.config, row.person, row.binding)) return oauthError("invalid_grant", "This access is no longer allowed.");
    return issueTokens(sql, client.client_id, row.person, row.binding, randomToken(16), now);
  }

  if (grant === "refresh_token") {
    const refresh = form.get("refresh_token") ?? "";
    if (!refresh) return oauthError("invalid_request", "refresh_token is required.");
    const hash = hashOf(refresh);
    // Mark it used atomically: of two racing requests only one gets the row back.
    const rows = await sql<{ client_id: string; person: string; binding: string; grant_id: string; expired: boolean }>`
      update family_oauth_tokens set used_at = now()
      where token_hash = ${hash} and kind = 'refresh' and used_at is null
      returning client_id, person, binding, grant_id, (expires_at < ${new Date(now).toISOString()}::timestamptz) as expired`;
    const row = rows[0];
    if (!row) {
      // A refresh token used a second time means it was copied: end the whole grant it belongs to.
      const reused = await sql<{ grant_id: string }>`select grant_id from family_oauth_tokens where token_hash = ${hash} and kind = 'refresh'`;
      if (reused[0]) await sql`delete from family_oauth_tokens where grant_id = ${reused[0].grant_id}`;
      return oauthError("invalid_grant", "The refresh token is unknown or already used.");
    }
    if (row.expired) return oauthError("invalid_grant", "The refresh token has expired.");
    if (!safeEqual(row.client_id, client.client_id)) return oauthError("invalid_grant", "The refresh token was issued to another client.");
    if (!personStillValid(deps.config, row.person, row.binding)) {
      await sql`delete from family_oauth_tokens where grant_id = ${row.grant_id}`;
      return oauthError("invalid_grant", "This access is no longer allowed.");
    }
    // The old access token goes too, so only the newest pair works.
    await sql`delete from family_oauth_tokens where grant_id = ${row.grant_id} and kind = 'access'`;
    return issueTokens(sql, client.client_id, row.person, row.binding, row.grant_id, now);
  }

  return oauthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported.");
}

/** The person an MCP bearer token belongs to, or null (unknown, expired, removed from the list, or re-coded). */
export async function personForAccessToken(sql: Sql, config: AccessConfig, token: string, nowMs = Date.now()): Promise<string | null> {
  if (!token || token.length > 256 || !config.people) return null;
  const rows = await sql<{ person: string; binding: string; expired: boolean }>`
    select person, binding, (expires_at < ${new Date(nowMs).toISOString()}::timestamptz) as expired
    from family_oauth_tokens where token_hash = ${hashOf(token)} and kind = 'access'`;
  const row = rows[0];
  if (!row || row.expired) return null;
  return personStillValid(config, row.person, row.binding)?.name ?? null;
}

/** The OAuth and metadata endpoints; null when the path is not one of them. */
export async function handleOAuthRoute(request: Request, deps: OAuthDeps): Promise<Response | null> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  const isMeta = path.startsWith("/.well-known/oauth-");
  const isOauth = path === "/oauth/register" || path === "/oauth/authorize" || path === "/oauth/token";
  if (!isMeta && !isOauth) return null;
  if (request.method === "OPTIONS" && path !== "/oauth/authorize") return new Response(null, { status: 204, headers: JSON_HEADERS });
  const origin = siteOrigin(request, deps.env);
  if (path === "/.well-known/oauth-protected-resource" || path === `/.well-known/oauth-protected-resource${MCP_PATH}`) return json(protectedResourceMetadata(origin));
  if (path === "/.well-known/oauth-authorization-server" || path === `/.well-known/oauth-authorization-server${MCP_PATH}`) return json(authorizationServerMetadata(origin));
  if (isMeta) return json({ error: "not_found" }, 404);
  if (path === "/oauth/register") return handleRegister(request, deps);
  if (path === "/oauth/authorize") return handleAuthorize(request, deps);
  return handleToken(request, deps);
}
