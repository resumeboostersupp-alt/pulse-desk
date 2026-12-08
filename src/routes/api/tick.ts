import { createFileRoute } from "@tanstack/react-router";

// A nudge, not a trigger. Anyone may call it; it runs the collector only when
// the last run is more than fourteen minutes old, so a stranger can do nothing
// but keep the schedule on time. The site calls it while a page is open, which
// covers for a scheduler that fires late.
// Timed pingers send a GET unless told otherwise, so both methods do the same thing.
// The whole nudge, collector and exchanges together, stays inside TICK_MS: the host's limit for one function less a
// margin, both set in src/lib/function-limits.ts (which also writes that limit into the build).

/**
 * Ticks touch the database only in the first ten minutes of each half hour (2026-12-05). Outside them a tick returns
 * at once, so a pinger firing every few minutes no longer keeps the database awake around the clock; that use ran
 * the free compute quota out and took every stored list off the site.
 */
export function tickWindowOpen(at: Date): boolean {
  return at.getUTCMinutes() % 30 < 10;
}

/** Writes this instance's pending request tally (apiaudit 2026-12-08). Never throws, never waits past 3 s. */
async function flushTally(): Promise<void> {
  try {
    const [{ flushNetMeter }, { getSql }] = await Promise.all([import("@/lib/net-meter"), import("@/lib/db")]);
    await Promise.race([flushNetMeter(await getSql()), new Promise((r) => setTimeout(r, 3000))]);
  } catch {
    /* counts stay pending for the next flush */
  }
}

async function nudge(request: Request) {
  const started = Date.now();
  if (!tickWindowOpen(new Date(started))) return Response.json({ ran: false, ok: null, waiting: "outside the tick window" });
  try {
    const { runIfDue, runBets, BETS_RUN_MS } = await import("@/lib/ledger.server");
    const { TICK_MS } = await import("@/lib/function-limits");
    // A browser sends its own name; a timed pinger sends its service's.
    const agent = request.headers.get("user-agent") ?? "";
    const source = /cron-job/i.test(agent) ? "pinger" : /Mozilla/i.test(agent) ? "open page" : "other caller";
    // The collector keeps to its share of this nudge, counted from when the nudge began (audit C1).
    const result = await runIfDue(source, 25, started);
    // The exchange lists ride on the same nudge. They refresh themselves only when half an hour old, and used to
    // wait for a separate job that its host ran a few times a day at best.
    // Whatever time the collector took comes off the exchanges' share, so the two together cannot overrun.
    const bets = await runBets(false, Math.min(Date.now() + BETS_RUN_MS, started + TICK_MS)).catch(() => null);
    // The request tally (net-meter.ts) is written here, inside the tick window, so it never wakes the database alone.
    await flushTally();
    return Response.json({ ran: result.ran, ok: result.report?.ok ?? null, bets: bets?.note ?? null });
  } catch {
    return Response.json({ ran: false, ok: null });
  }
}

export const Route = createFileRoute("/api/tick")({
  server: {
    handlers: {
      GET: ({ request }) => nudge(request),
      POST: ({ request }) => nudge(request),
    },
  },
});
