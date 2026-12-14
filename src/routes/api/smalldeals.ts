import { createFileRoute } from "@tanstack/react-router";

// Small-company deals as JSON (smalldeals stage B, 2026-12-13). Store only: never asks an outside host.
//   /api/smalldeals?part=counts    deals stored by class and month, the reader's state and both switches
//   /api/smalldeals?part=sample    the labelling sample (public SEC text, first 12 KB per document) once stored, for
//                                  hand labelling BEFORE the classifier's rules are scored (smalldeals-plan section 4)
export const Route = createFileRoute("/api/smalldeals")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiJson, apiError, checkQuery, limitOutside } = await import("@/lib/api-http");
        const limited = limitOutside(request, "/api/smalldeals");
        if (limited) return limited;
        const url = new URL(request.url);
        const bad = checkQuery(url, { part: { pattern: /^(counts|sample)$/, says: "counts or sample" } });
        if (bad) return apiError("/api/smalldeals", 400, "bad_query", bad);
        try {
          const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/smalldeals/view.server")]);
          const sql = await getSql();
          if (url.searchParams.get("part") === "sample") {
            const sample = await m.loadSample(sql);
            return apiJson(request, "/api/smalldeals", { ok: true, part: "sample", sample }, { cache: { maxAgeS: 300, swrS: 900 }, asOf: sample.at, source: "SEC filings (public domain) kept by the deals sample step (kv smalldeals-sample)" });
          }
          const counts = await m.loadCounts(sql);
          return apiJson(request, "/api/smalldeals", { ok: true, part: "counts", counts }, { cache: { maxAgeS: 300, swrS: 900 }, asOf: counts.at, source: "the site's own store (small_deals, kv)" });
        } catch {
          return apiError("/api/smalldeals", 503, "store_unavailable", "The database did not answer.");
        }
      },
    },
  },
});
