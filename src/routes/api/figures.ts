import { createFileRoute } from "@tanstack/react-router";

// The stored values behind figures a page draws (fresh1, figure-check.ts): ?f=<ref>,<ref>… (at most 12), each ref
// "<kv key>|<path>". Only the stored lists on the per-tab freshness map can be read (tab-freshness.ts kvKeys), so no
// other kv row is exposed; every value it answers is already drawn on a public page. One kv read; no outside request.
// The live check (scripts/smoke.mjs) compares what the page shows against this at the same moment.
const ENDPOINT = "/api/figures";
export const Route = createFileRoute("/api/figures")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiJson, apiError, checkQuery, limitOutside } = await import("@/lib/api-http");
        const limited = limitOutside(request, ENDPOINT);
        if (limited) return limited;
        const url = new URL(request.url);
        const bad = checkQuery(url, { f: { pattern: /^[\s\S]{1,2600}$/, says: "up to 12 comma-separated figure refs" } });
        if (bad) return apiError(ENDPOINT, 400, "bad_query", bad);
        const [{ parseFigureRef, resolveFigure }, { kvKeys }] = await Promise.all([import("@/lib/figure-check"), import("@/lib/tab-freshness")]);
        const allowed = new Set(kvKeys());
        const refs = (url.searchParams.get("f") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12);
        const parsed = refs.map((ref) => ({ ref, p: parseFigureRef(ref) }));
        const keys = [...new Set(parsed.map((x) => x.p?.key).filter((k): k is string => !!k && allowed.has(k)))];
        if (!refs.length) return apiError(ENDPOINT, 400, "bad_query", "Give f: one to 12 figure refs.");
        try {
          const { getSql } = await import("@/lib/db");
          const sql = await getSql();
          const rows = keys.length ? await sql<{ key: string; value: unknown; ms: number | null }>`select key, value, (extract(epoch from at) * 1000)::bigint as ms from kv where key = any(${keys}::text[])` : [];
          const byKey = new Map(rows.map((r) => [r.key, r]));
          const figures = parsed.map(({ ref, p }) => {
            if (!p) return { ref, ok: false, why: "malformed ref" };
            if (!allowed.has(p.key)) return { ref, ok: false, why: "not a stored list this endpoint may read" };
            const row = byKey.get(p.key);
            if (!row) return { ref, ok: false, why: "no stored row" };
            const value = resolveFigure(row.value, p.steps);
            return { ref, ok: true, value: typeof value === "number" || typeof value === "string" || value == null ? value ?? null : null, at: row.ms == null ? null : new Date(Number(row.ms)).toISOString() };
          });
          return apiJson(request, ENDPOINT, { ok: true, figures }, { cache: "no-store", asOf: new Date().toISOString(), source: "the site's own stored lists (kv)" });
        } catch {
          return apiError(ENDPOINT, 503, "no_database", "The database did not answer.");
        }
      },
    },
  },
});
