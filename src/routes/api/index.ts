import { createFileRoute } from "@tanstack/react-router";

// A short machine-readable index of the site's /api endpoints (feeds round 3): path, method, what it answers, its
// parameters, its caching and who may call it. Every answer carries a `meta` block (api version, endpoint, servedAt,
// asOf, source) and an ETag; errors are { ok: false, error: { code, message } }.
export const Route = createFileRoute("/api/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiJson, apiError, checkQuery, limitOutside, API_INDEX, API_VERSION, RATE_PER_MIN } = await import("@/lib/api-http");
        const limited = limitOutside(request, "/api");
        if (limited) return limited;
        const bad = checkQuery(new URL(request.url), {});
        if (bad) return apiError("/api", 400, "bad_query", bad);
        return apiJson(request, "/api", { ok: true, version: API_VERSION, rateLimit: `${RATE_PER_MIN} requests a minute per address per endpoint for callers outside the site`, endpoints: API_INDEX }, { cache: { maxAgeS: 300, swrS: 3600 }, asOf: null, source: "Pulse Desk" });
      },
    },
  },
});
