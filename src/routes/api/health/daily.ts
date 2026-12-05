import { createFileRoute } from "@tanstack/react-router";

// The standing daily health check (src/lib/health-daily.ts). A GitHub job calls it once a day at 13:40 UTC, after the
// 12:15 collector cron, the 12:40 macro job and the 13:20 sources job. It reads facts from the database and the files
// built into the site; it sends no outside request (each tab's loader is called with outside requests refused), and
// it collects, grades and deletes nothing. It writes only its own result: kv "daily-health" and the 90-day summary in
// kv "daily-health-log". It answers 503 when any item is red, so the job fails and GitHub emails the owner.
//
// The same secret as /api/collect: with CRON_SECRET set, the caller must send it as a bearer token; without it the
// route runs only in development. ?stored=1 returns the last stored result without running the check.
export const Route = createFileRoute("/api/health/daily")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET;
        const sent = request.headers.get("authorization");
        if (secret ? sent !== `Bearer ${secret}` : process.env.NODE_ENV === "production") {
          return new Response("Not allowed", { status: 401 });
        }
        const headers = { "cache-control": "no-store" };
        try {
          const { getSql } = await import("@/lib/db");
          const sql = await getSql();
          const server = await import("@/lib/health-daily.server");
          if (new URL(request.url).searchParams.get("stored") === "1") {
            const kept = await server.loadDailyHealth(sql);
            return Response.json(kept, { status: kept.health && kept.health.ok ? 200 : 503, headers });
          }
          const result = await server.runDailyHealth(sql, await server.siteDeps());
          return Response.json(result, { status: result.ok ? 200 : 503, headers });
        } catch (error) {
          // Only an authorized caller reaches this, so the reason is safe to return.
          const text = `The daily check itself could not run: ${error instanceof Error ? error.message : "unknown"}.`;
          return Response.json({ ok: false, level: "red", items: [{ id: "check", group: "collector", level: "red", text }] }, { status: 503, headers });
        }
      },
    },
  },
});
