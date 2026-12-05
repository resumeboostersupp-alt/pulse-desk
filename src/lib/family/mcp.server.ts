// The family's read-only MCP server at /api/mcp: Streamable HTTP, stateless (each POST is answered on its own, as
// plain JSON; no session, no server-sent stream). A small JSON-RPC handler covering initialize, ping, tools/list and
// tools/call. Every call needs an OAuth access token issued by ./oauth.server.ts to someone still on the family list.
import type { Sql } from "../db.ts";
import type { AccessConfig } from "./access.server.ts";
import { personForAccessToken, protectedResourceMetadataUrl } from "./oauth.server.ts";
import { siteOrigin } from "./guard.server.ts";

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "pulse-desk", title: "Pulse Desk (read-only)", version: "1.0.0" };

export const INSTRUCTIONS = [
  "Pulse Desk is a private family dashboard of public market, prediction-market, economy and weather data.",
  "Every tool only reads stored or public data; none can trade, order, size a position or change anything.",
  "The data is for information only and nothing here is financial, investment or betting advice. Do not give personalised advice (what someone should buy, sell, bet or how much) based on it.",
  "When a result carries a test verdict (for example 'did not pass', 'too few to tell', 'not yet run') or says a signal is untested or 'being tested, not used in any score', pass that on in plain words alongside the figures; never present an untested or failed signal as a reason to act.",
  "'–' means no figure is available. Say when data is stale (each result carries its read or as-of time where the site has one).",
].join(" ");

export type ToolResult = { data: unknown; caveats?: string[] };
export type Tool = {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (args: Record<string, unknown>, ctx: { person: string }) => Promise<ToolResult>;
};

export type McpDeps = { sql: () => Promise<Sql>; config: AccessConfig; tools: Tool[]; env?: Record<string, string | undefined>; now?: () => number };

const MAX_TEXT = 60_000;

/**
 * JSON safe for a reader: NaN, Infinity and null become "–", long strings are cut, long lists are trimmed with a note,
 * and very deep nesting is summarised.
 */
export function compact(value: unknown, depth = 0, listLimit = 40): unknown {
  if (value === null || value === undefined) return "–";
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : "–";
  if (typeof value === "string") return value.length > 1500 ? `${value.slice(0, 1500)}…` : value;
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : "–";
  if (depth > 7) return "[nested data left out]";
  if (Array.isArray(value)) {
    const out = value.slice(0, listLimit).map((v) => compact(v, depth + 1, listLimit));
    if (value.length > listLimit) out.push(`[${value.length - listLimit} more not shown]`);
    return out;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "function" || v === undefined) continue;
      out[k] = compact(v, depth + 1, listLimit);
    }
    return out;
  }
  return String(value);
}

export function renderResult(result: ToolResult): string {
  const body = { readOnly: true, notAdvice: "Information only; nothing here is advice.", caveats: result.caveats ?? [], data: result.data };
  for (const limit of [40, 15, 5]) {
    const text = JSON.stringify(compact(body, 0, limit));
    if (text.length <= MAX_TEXT) return text;
  }
  return JSON.stringify(compact({ ...body, data: "The result was too large to send; ask a narrower question." }));
}

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

// No cookies are involved (bearer tokens only), so any origin may call; the token is the lock.
const rpcHeaders = { "content-type": "application/json", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "access-control-allow-origin": "*", "access-control-expose-headers": "www-authenticate" };

function rpcResult(id: RpcRequest["id"], result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
function rpcError(id: RpcRequest["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export function unauthorized(request: Request, env: Record<string, string | undefined> | undefined, tokenSent: boolean): Response {
  const meta = protectedResourceMetadataUrl(siteOrigin(request, env));
  const challenge = tokenSent ? `Bearer resource_metadata="${meta}", error="invalid_token", error_description="The token is unknown, expired or no longer allowed"` : `Bearer resource_metadata="${meta}"`;
  return new Response(JSON.stringify({ error: tokenSent ? "invalid_token" : "unauthorized", error_description: "Sign in through Pulse Desk's connector to use this server." }), {
    status: 401,
    headers: { ...rpcHeaders, "www-authenticate": challenge },
  });
}

async function dispatch(msg: RpcRequest, deps: McpDeps, person: string): Promise<object | null> {
  const isNotification = msg.id === undefined;
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string") return isNotification ? null : rpcError(msg?.id, -32600, "Invalid request");
  if (isNotification) return null; // notifications/initialized and friends need no answer
  switch (msg.method) {
    case "initialize": {
      const asked = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "";
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(msg.id, {});
    case "tools/list":
      return rpcResult(msg.id, {
        tools: deps.tools.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false, title: t.title },
        })),
      });
    case "tools/call": {
      const name = msg.params?.name;
      const tool = deps.tools.find((t) => t.name === name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${String(name).slice(0, 60)}`);
      const raw = msg.params?.arguments;
      const args = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
      try {
        const result = await tool.run(args, { person });
        return rpcResult(msg.id, { content: [{ type: "text", text: renderResult(result) }], isError: false });
      } catch (error) {
        // Tool errors go back to the model as a result, without stack traces or internal detail.
        const text = error instanceof ToolInputError ? error.message : "This data could not be read just now. Try again later.";
        return rpcResult(msg.id, { content: [{ type: "text", text }], isError: true });
      }
    }
    default:
      return rpcError(msg.id, -32601, "Method not found");
  }
}

/** A problem with what the caller asked for; its message is safe to show. */
export class ToolInputError extends Error {}

export async function handleMcp(request: Request, deps: McpDeps): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "POST, OPTIONS", "access-control-expose-headers": "www-authenticate" } });
  }
  const auth = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]+)\s*$/i.exec(auth);
  if (!deps.config.people) return unauthorized(request, deps.env, !!match);
  if (!match) return unauthorized(request, deps.env, false);
  let person: string | null = null;
  try {
    person = await personForAccessToken(await deps.sql(), deps.config, match[1]!, deps.now?.() ?? Date.now());
  } catch {
    return new Response(JSON.stringify(rpcError(null, -32603, "The server could not check the token just now.")), { status: 503, headers: rpcHeaders });
  }
  if (!person) return unauthorized(request, deps.env, true);
  // Stateless server: no stream to open (GET) and no session to end (DELETE).
  if (request.method !== "POST") return new Response(JSON.stringify(rpcError(null, -32000, "Method not allowed: this server answers POST only.")), { status: 405, headers: { ...rpcHeaders, allow: "POST, OPTIONS" } });
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 1_000_000) throw new Error("too large");
    body = JSON.parse(text);
  } catch {
    return new Response(JSON.stringify(rpcError(null, -32700, "Parse error")), { status: 400, headers: rpcHeaders });
  }
  const batch = Array.isArray(body);
  const messages = (batch ? (body as unknown[]) : [body]).slice(0, 20) as RpcRequest[];
  const answers: object[] = [];
  for (const msg of messages) {
    const answer = await dispatch(msg && typeof msg === "object" ? msg : ({} as RpcRequest), deps, person);
    if (answer) answers.push(answer);
  }
  if (!answers.length) return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
  return new Response(JSON.stringify(batch ? answers : answers[0]), { status: 200, headers: rpcHeaders });
}
