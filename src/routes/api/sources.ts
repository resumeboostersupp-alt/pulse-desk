import { createFileRoute } from "@tanstack/react-router";

// Whether the site's outside data sources are running. Anyone may ask; it reveals only source names, states and
// times, never a key. A daily job outside the site calls it and raises an alarm on anything but 200: that happens
// when a source has been not answering or refusing for a day or more. ?quiet=1 always answers 200 (it only keeps the
// history current). The probing behind it is rationed to once in 30 minutes however often this is called.
export const Route = createFileRoute("/api/sources")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const quiet = new URL(request.url).searchParams.get("quiet") === "1";
        try {
          const { getSql } = await import("@/lib/db");
          const { runSourceWatch } = await import("@/lib/source-watch.server");
          const { sources, ...verdict } = await runSourceWatch(await getSql());
          const detail = new URL(request.url).searchParams.get("detail") === "1";
          return Response.json(detail ? { ...verdict, sources } : verdict, { status: verdict.ok || quiet ? 200 : 503, headers: { "cache-control": "no-store" } });
        } catch {
          return Response.json({ ok: false, alarms: [{ id: "watch", name: "The source watch", text: "The source watch itself could not run." }] }, { status: quiet ? 200 : 503, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
