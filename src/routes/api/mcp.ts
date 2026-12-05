import { createFileRoute } from "@tanstack/react-router";

// The family's read-only MCP server (src/lib/family/mcp.server.ts). It is a route of the app, not part of the site
// lock's middleware, so its tools run the tabs' own server functions inside the app's request context. The site lock
// lets this path through; the bearer token (OAuth, src/lib/family/oauth.server.ts) is checked here on every call.
async function serve(request: Request): Promise<Response> {
  const [{ handleMcp }, { FAMILY_TOOLS }, { readAccessConfig }, { getSql }] = await Promise.all([
    import("@/lib/family/mcp.server"),
    import("@/lib/family/mcp-tools.server"),
    import("@/lib/family/access.server"),
    import("@/lib/db"),
  ]);
  return handleMcp(request, { sql: getSql, config: readAccessConfig(), tools: FAMILY_TOOLS });
}

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      GET: ({ request }) => serve(request),
      POST: ({ request }) => serve(request),
      DELETE: ({ request }) => serve(request),
      OPTIONS: ({ request }) => serve(request),
    },
  },
});
