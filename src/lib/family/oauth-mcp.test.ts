// The Claude connector's sign-in and the MCP endpoint against an in-memory Postgres (PGlite) with the family OAuth
// migration: registration, the code form, PKCE, token exchange, refresh rotation and reuse, revocation, the 401
// challenge, and tools/list + tools/call with a valid token.
//
//   node --experimental-strip-types --test src/lib/family/oauth-mcp.test.ts
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import type { Sql } from "../db.ts";
import { readAccessConfig } from "./access.server.ts";
import { familyGate } from "./gate.server.ts";
import { handleMcp, INSTRUCTIONS, type Tool } from "./mcp.server.ts";
import { FAMILY_TOOLS } from "./mcp-tools.server.ts";

const SECRET = "k".repeat(48);
const DAD = "abcd-efgh-ijkl-mnop-qrst";
const MUM = "zyxw-vuts-rqpo-nmlk-jihg";
const ORIGIN = "https://desk.example";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";

const baseEnv = { NODE_ENV: "production", FAMILY_ACCESS: `dad:${DAD},mum:${MUM}`, AUTH_SECRET: SECRET };

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of ["0003_kv.sql", "0021_family_connections.sql"]) await pg.exec(readFileSync(new URL(f, root), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0]!;
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}
const db = await memoryDb();

async function call(path: string, init: RequestInit = {}, env: Record<string, string> = baseEnv): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("host", "desk.example");
  const request = new Request(`${ORIGIN}${path}`, { ...init, headers });
  const out = await familyGate(request, { config: readAccessConfig(env), sql: async () => db, env });
  assert.ok("response" in out, `${path} should be answered by the lock's OAuth handler`);
  return out.response;
}

const echoTool: Tool = {
  name: "echo",
  description: "Read-only test tool.",
  inputSchema: { type: "object", properties: { word: { type: "string" } } },
  run: async (args, ctx) => ({ data: { word: args.word, person: ctx.person, missing: null, bad: Number.NaN }, caveats: ["test"] }),
};

async function mcp(body: unknown, token: string | null, env: Record<string, string> = baseEnv, method = "POST"): Promise<Response> {
  const headers: Record<string, string> = { host: "desk.example", "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (token) headers.authorization = `Bearer ${token}`;
  const request = new Request(`${ORIGIN}/api/mcp`, { method, headers, body: method === "POST" ? JSON.stringify(body) : undefined });
  return handleMcp(request, { sql: async () => db, config: readAccessConfig(env), tools: [...FAMILY_TOOLS, echoTool], env });
}

let regIp = 0;
async function register(uris: string[]) {
  return call("/oauth/register", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": `1.1.1.${regIp++}` }, body: JSON.stringify({ client_name: "Claude", redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] }) });
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

function authParams(clientId: string, challenge: string, extra: Record<string, string> = {}) {
  return { response_type: "code", client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: challenge, code_challenge_method: "S256", state: "st-123", scope: "read", resource: `${ORIGIN}/api/mcp`, ...extra };
}

async function authorizePost(params: Record<string, string>, code: string, ip = "2.2.2.2") {
  return call("/oauth/authorize", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, "x-real-ip": ip }, body: new URLSearchParams({ ...params, access_code: code }).toString() });
}

async function token(form: Record<string, string>) {
  return call("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
}

/** Register, sign in as `code`, exchange: the whole connector flow. */
async function connect(code = DAD) {
  const reg = await (await register([CLAUDE_CB])).json();
  const { verifier, challenge } = pkce();
  const auth = await authorizePost(authParams(reg.client_id, challenge), code);
  assert.equal(auth.status, 302);
  const loc = new URL(auth.headers.get("location")!);
  const tok = await token({ grant_type: "authorization_code", code: loc.searchParams.get("code")!, client_id: reg.client_id, redirect_uri: CLAUDE_CB, code_verifier: verifier });
  assert.equal(tok.status, 200);
  return { clientId: reg.client_id as string, tokens: (await tok.json()) as { access_token: string; refresh_token: string; expires_in: number } };
}

test("metadata: protected resource (both paths) and authorization server", async () => {
  for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp"]) {
    const m = await (await call(p)).json();
    assert.equal(m.resource, `${ORIGIN}/api/mcp`);
    assert.deepEqual(m.authorization_servers, [ORIGIN]);
  }
  const as = await (await call("/.well-known/oauth-authorization-server")).json();
  assert.equal(as.issuer, ORIGIN);
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);
  assert.equal(as.registration_endpoint, `${ORIGIN}/oauth/register`);
});

test("registration accepts Claude's callbacks and loopback, refuses anything else", async () => {
  for (const good of [[CLAUDE_CB], ["https://claude.com/api/mcp/auth_callback"], ["http://localhost:53682/callback"], ["http://127.0.0.1:9999/cb"]]) {
    const r = await register(good);
    assert.equal(r.status, 201, good[0]);
    const body = await r.json();
    assert.match(body.client_id, /^pd_/);
    assert.equal(body.token_endpoint_auth_method, "none");
  }
  for (const bad of [["https://evil.example/cb"], ["http://claude.ai/api/mcp/auth_callback"], ["https://claude.ai.evil.example/cb"], ["https://user@claude.ai/cb"], ["https://claude.ai:8443/cb"], ["http://localhost.evil.example/cb"], ["https://claude.ai/cb#frag"], []]) {
    const r = await register(bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});

test("authorize: unknown client or unregistered redirect shows an error page and never redirects", async () => {
  const { challenge } = pkce();
  const r1 = await call(`/oauth/authorize?${new URLSearchParams(authParams("pd_nope", challenge))}`);
  assert.equal(r1.status, 400);
  assert.equal(r1.headers.get("location"), null);
  const reg = await (await register([CLAUDE_CB])).json();
  const r2 = await call(`/oauth/authorize?${new URLSearchParams(authParams(reg.client_id, challenge, { redirect_uri: "https://claude.ai/other" }))}`);
  assert.equal(r2.status, 400);
  assert.equal(r2.headers.get("location"), null);
  const ok = await call(`/oauth/authorize?${new URLSearchParams(authParams(reg.client_id, challenge))}`);
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /access_code/);
});

test("authorize: PKCE is required and plain is refused", async () => {
  const reg = await (await register([CLAUDE_CB])).json();
  const { challenge } = pkce();
  const plain = await call(`/oauth/authorize?${new URLSearchParams(authParams(reg.client_id, challenge, { code_challenge_method: "plain" }))}`);
  assert.equal(plain.status, 302);
  assert.equal(new URL(plain.headers.get("location")!).searchParams.get("error"), "invalid_request");
  const none = await call(`/oauth/authorize?${new URLSearchParams(authParams(reg.client_id, ""))}`);
  assert.equal(new URL(none.headers.get("location")!).searchParams.get("error"), "invalid_request");
});

test("authorize: wrong code shows the form again; right code redirects with code, state and iss; cross-site post refused", async () => {
  const reg = await (await register([CLAUDE_CB])).json();
  const { challenge } = pkce();
  const wrong = await authorizePost(authParams(reg.client_id, challenge), "not-the-right-code-at-all", "3.3.3.3");
  assert.equal(wrong.status, 401);
  assert.match(await wrong.text(), /did not work/);
  const cross = await call("/oauth/authorize", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" }, body: new URLSearchParams({ ...authParams(reg.client_id, challenge), access_code: DAD }).toString() });
  assert.equal(cross.status, 403);
  const ok = await authorizePost(authParams(reg.client_id, challenge), DAD, "3.3.3.3");
  assert.equal(ok.status, 302);
  const loc = new URL(ok.headers.get("location")!);
  assert.equal(loc.origin + loc.pathname, CLAUDE_CB);
  assert.equal(loc.searchParams.get("state"), "st-123");
  assert.equal(loc.searchParams.get("iss"), ORIGIN);
  assert.ok((loc.searchParams.get("code") ?? "").length >= 40);
});

test("token: PKCE mismatch refused, the code is single-use, exchange returns bearer tokens", async () => {
  const reg = await (await register([CLAUDE_CB])).json();
  const { verifier, challenge } = pkce();
  const code = new URL((await authorizePost(authParams(reg.client_id, challenge), DAD)).headers.get("location")!).searchParams.get("code")!;
  const bad = await token({ grant_type: "authorization_code", code, client_id: reg.client_id, redirect_uri: CLAUDE_CB, code_verifier: pkce().verifier });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "invalid_grant");
  // The failed attempt used the code up.
  const again = await token({ grant_type: "authorization_code", code, client_id: reg.client_id, redirect_uri: CLAUDE_CB, code_verifier: verifier });
  assert.equal(again.status, 400);

  const { tokens } = await connect();
  assert.equal(tokens.expires_in, 3600);
  assert.ok(tokens.access_token && tokens.refresh_token);
  // Stored only as hashes.
  const rows = await db<{ token_hash: string }>`select token_hash from family_oauth_tokens`;
  assert.ok(rows.every((r) => r.token_hash !== tokens.access_token && r.token_hash !== tokens.refresh_token));
});

test("registration is rate-limited per address", async () => {
  const send = () => call("/oauth/register", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "9.9.9.9" }, body: JSON.stringify({ redirect_uris: [CLAUDE_CB] }) });
  for (let i = 0; i < 20; i++) assert.equal((await send()).status, 201);
  assert.equal((await send()).status, 429);
  // Age these so the site-wide cap (30 new clients an hour) does not hold up the later tests.
  await db`update family_oauth_clients set created_at = now() - interval '2 hours'`;
});

test("refresh rotates the pair; a reused refresh token ends the whole grant", async () => {
  const { clientId, tokens } = await connect();
  const r1 = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
  assert.equal(r1.status, 200);
  const next = await r1.json();
  assert.notEqual(next.refresh_token, tokens.refresh_token);
  // Old access token no longer works, new one does.
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, tokens.access_token)).status, 401);
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, next.access_token)).status, 200);
  // Replaying the old refresh token is refused and kills the newest tokens too.
  const replay = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
  assert.equal(replay.status, 400);
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, next.access_token)).status, 401);
  const after = await token({ grant_type: "refresh_token", refresh_token: next.refresh_token, client_id: clientId });
  assert.equal(after.status, 400);
});

test("/api/mcp: 401 carries the resource_metadata challenge; a removed or re-coded person is refused", async () => {
  const none = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, null);
  assert.equal(none.status, 401);
  assert.equal(none.headers.get("www-authenticate"), `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`);
  const junk = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "not-a-real-token");
  assert.equal(junk.status, 401);
  assert.match(junk.headers.get("www-authenticate") ?? "", /error="invalid_token"/);

  const { tokens, clientId } = await connect(MUM);
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, tokens.access_token)).status, 200);
  const removed = { ...baseEnv, FAMILY_ACCESS: `dad:${DAD}` };
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, tokens.access_token, removed)).status, 401);
  const recoded = { ...baseEnv, FAMILY_ACCESS: `dad:${DAD},mum:another-code-for-mum` };
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, tokens.access_token, recoded)).status, 401);
  const refresh = await call("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }).toString() }, recoded);
  assert.equal(refresh.status, 400);
  // Not set up at all: still a 401 with the challenge, never data.
  const unset = await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, tokens.access_token, { NODE_ENV: "production" });
  assert.equal(unset.status, 401);
});

test("/api/mcp: initialize, tools/list (all read-only) and tools/call with a valid token", async () => {
  const { tokens } = await connect();
  const init = await (await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, tokens.access_token)).json();
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.instructions, INSTRUCTIONS);
  assert.match(init.result.instructions, /not .*advice/i);
  const note = await mcp({ jsonrpc: "2.0", method: "notifications/initialized" }, tokens.access_token);
  assert.equal(note.status, 202);

  const list = await (await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" }, tokens.access_token)).json();
  const names = list.result.tools.map((t: { name: string }) => t.name);
  for (const n of ["search_markets", "get_stock", "under_10_lists", "options_lean", "test_results", "feed_health", "echo"]) assert.ok(names.includes(n), n);
  for (const t of list.result.tools) {
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    if (t.name !== "echo") assert.match(t.description, /Read-only/, t.name);
    assert.doesNotMatch(t.name, /trade|order|buy|sell|size/i);
  }
  const options = list.result.tools.find((t: { name: string }) => t.name === "options_lean");
  assert.match(options.description, /being tested, not used in any score/i);

  const called = await (await mcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { word: "hi" } } }, tokens.access_token)).json();
  assert.equal(called.result.isError, false);
  const payload = JSON.parse(called.result.content[0].text);
  assert.equal(payload.readOnly, true);
  assert.deepEqual(payload.data, { word: "hi", person: "dad", missing: "–", bad: "–" });
  assert.deepEqual(payload.caveats, ["test"]);

  const badInput = await (await mcp({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_stock", arguments: { symbol: "<script>" } } }, tokens.access_token)).json();
  assert.equal(badInput.result.isError, true);
  const unknown = await (await mcp({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "place_order", arguments: {} } }, tokens.access_token)).json();
  assert.equal(unknown.error.code, -32602);
  const get = await mcp(null, tokens.access_token, baseEnv, "GET");
  assert.equal(get.status, 405);
});
