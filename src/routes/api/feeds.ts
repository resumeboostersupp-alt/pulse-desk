import { createFileRoute } from "@tanstack/react-router";

// Every kept feed's class, cadence, last read and state, the always-live block and the per-feed data monitors (feeds
// round 3). Store only: never asks an outside host. Each feed row carries its own as-of (lastRead) and source.
const STATES = "ok|late|failing|empty|paused|unknown";
export const Route = createFileRoute("/api/feeds")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiJson, apiError, checkQuery, limitOutside } = await import("@/lib/api-http");
        const limited = limitOutside(request, "/api/feeds");
        if (limited) return limited;
        const url = new URL(request.url);
        const bad = checkQuery(url, { state: { pattern: new RegExp(`^(${STATES})$`), says: STATES.split("|").join(", ") }, cls: { pattern: /^(warmed|on-view)$/, says: "warmed or on-view" } });
        if (bad) return apiError("/api/feeds", 400, "bad_query", bad);
        try {
          const [{ getSql }, cad, live, mon, monS, { FEED_SOURCES }] = await Promise.all([import("@/lib/db"), import("@/lib/feed-cadence"), import("@/lib/feed-live"), import("@/lib/feed-monitors"), import("@/lib/feed-monitors.server"), import("@/lib/feed-sources")]);
          const sql = await getSql();
          const now = Date.now();
          const v = cad.judgeFeeds(await (await import("@/lib/feed-rows.server")).readFeedRows(sql, now), now);
          const [row] = await sql<{ value: unknown }>`select value from kv where key = ${live.LIVE_KEY}`;
          const block = live.judgeLive(row?.value ?? null, now);
          const report = await monS.loadFeedMonitors(sql).catch(() => null);
          const state = url.searchParams.get("state");
          const cls = url.searchParams.get("cls");
          const sourceOf = (key: string) => FEED_SOURCES[key.replace(/^feed:/, "").split(":")[0]] ?? key.split(":")[0];
          const feeds = v.feeds
            .filter((f) => (!state || f.state === state) && (!cls || f.cls === cls))
            .map((f) => ({ key: f.key, cls: f.cls, state: f.state, cadenceHours: f.everyHours, lastRead: f.readAt ?? null, source: sourceOf(f.key), text: f.text, status: f.status ?? null, reason: f.reason ?? null, nextTry: f.nextTry ?? null }));
          const newest = feeds.reduce<string | null>((m, f) => (f.lastRead && (!m || f.lastRead > m) ? f.lastRead : m), null);
          return apiJson(request, "/api/feeds", { ok: true, text: cad.feedsSentence(v), counts: v.counts, onView: v.onView, live: block, monitors: { text: mon.monitorsSentence(report), at: report?.at ?? null, findings: report?.findings ?? [] }, feeds }, { cache: { maxAgeS: 60, swrS: 300 }, asOf: newest, source: "the site's kept feed copies (kv)" });
        } catch {
          return apiError("/api/feeds", 503, "store_unavailable", "The database did not answer.");
        }
      },
    },
  },
});
