import { createFileRoute } from "@tanstack/react-router";

// sentiment7 (2026-12-22): the live record of the news tone each market page shows (register
// 2026-12-22-sentiment7-live-record). Its own job route and its own function (function-limits.ts JOB_ROUTES), called by
// .github/workflows/sentiment7-live.yml inside the database's write window; never the collector's grade lane.
//   /api/sentiment7?mode=live   writes the last closed session's record once (from its close plus 30 minutes until
//                               13:30 UTC on the next session) and grades records five sessions on. Store only: no
//                               outside host is asked. 409 outside the window. The answer is counts and one line.
// The same secret as /api/collect: with CRON_SECRET set, the caller must send it as a bearer token; without it the
// route runs only in development. The read-only view of the record is /api/sentiment3?part=live.
export const Route = createFileRoute("/api/sentiment7")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET;
        const sent = request.headers.get("authorization");
        if (secret ? sent !== `Bearer ${secret}` : process.env.NODE_ENV === "production") {
          return new Response("Not allowed", { status: 401 });
        }
        const headers = { "cache-control": "no-store" };
        const mode = new URL(request.url).searchParams.get("mode");
        if (mode !== "live") return Response.json({ ok: false, error: "mode is live" }, { status: 400, headers });
        const { tickWindowOpen } = await import("@/lib/tick-window");
        if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, note: "outside the database window" }, { status: 409, headers });
        try {
          const [{ getSql }, { runSentiment7Live }] = await Promise.all([import("@/lib/db"), import("@/lib/sentiment7/live.server")]);
          return Response.json(await runSentiment7Live(await getSql(), { budgetMs: 120_000 }), { headers });
        } catch (error) {
          // Only an authorized caller reaches this, so the reason is safe to return.
          return Response.json({ ok: false, note: `sentiment7 live could not run: ${error instanceof Error ? error.message : "unknown"}` }, { status: 500, headers });
        }
      },
    },
  },
});
