import { createFileRoute } from "@tanstack/react-router";

// Browser error reports (clientwatch, src/lib/client-errors.ts). POST only, from the site's own pages: the head script
// sends one small JSON report per error (sendBeacon, text/plain). Answers 204 with no body; nothing is ever read back
// here (the summary is on /api/health and Sources › Data status). Behind the site lock like every other /api route.
export const Route = createFileRoute("/api/client-errors")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
        // Only the site's own pages: a browser marks its own same-origin requests (sendBeacon included).
        const site = request.headers.get("sec-fetch-site");
        if (site && site !== "same-origin") return new Response(null, { status: 403, headers });
        const [{ acceptReport }, { callerOf }] = await Promise.all([import("@/lib/client-errors.server"), import("@/lib/api-http")]);
        const text = (await request.text().catch(() => "")).slice(0, 16_384);
        const out = await acceptReport(text, { ua: request.headers.get("user-agent"), address: callerOf(request), now: Date.now(), sql: async () => (await import("@/lib/db")).getSql() });
        return new Response(null, { status: out.status, headers: out.status === 429 ? { ...headers, "retry-after": "60" } : headers });
      },
    },
  },
});
