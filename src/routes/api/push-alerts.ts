import { createFileRoute } from "@tanstack/react-router";

// What a push means (nextlevel bet 2). Pushes carry no payload: the service worker (public/sw.js) wakes on one and reads
// this route with the person's own family cookie, then shows the alerts released to them in the last day. Behind the
// site lock like every other /api route; never cached (the worker does not cache /api, and this answer says no-store).
export const Route = createFileRoute("/api/push-alerts")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const headers = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow" };
        const [{ readAccessConfig }, { sessionFromRequest }] = await Promise.all([import("@/lib/family/access.server"), import("@/lib/family/session.server")]);
        const config = readAccessConfig();
        const who = config.people ? sessionFromRequest(config, request) : null;
        if (!who) return Response.json({ signedIn: false, alerts: [] }, { status: 401, headers });
        try {
          const [{ getSql }, { recentAlerts }] = await Promise.all([import("@/lib/db"), import("@/lib/reach/store.server")]);
          const alerts = await recentAlerts(await getSql(), who.name, { days: 1, limit: 5, releasedOnly: true });
          return Response.json({ signedIn: true, alerts: alerts.map((a) => ({ id: a.id, kind: a.kind, title: a.title, body: a.body, at: a.released_at })) }, { headers });
        } catch {
          return Response.json({ signedIn: true, alerts: [], unavailable: true }, { status: 503, headers });
        }
      },
    },
  },
});
