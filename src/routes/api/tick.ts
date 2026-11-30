import { createFileRoute } from "@tanstack/react-router";

// A nudge, not a trigger. Anyone may call it; it runs the collector only when
// the last run is more than fourteen minutes old, so a stranger can do nothing
// but keep the schedule on time. The site calls it while a page is open, which
// covers for a scheduler that fires late.
export const Route = createFileRoute("/api/tick")({
  server: {
    handlers: {
      POST: async () => {
        try {
          const { runIfDue } = await import("@/lib/ledger.server");
          const result = await runIfDue();
          return Response.json({ ran: result.ran, ok: result.report?.ok ?? null });
        } catch {
          return Response.json({ ran: false, ok: null });
        }
      },
    },
  },
});
