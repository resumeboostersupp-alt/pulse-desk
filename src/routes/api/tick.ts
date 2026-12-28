import { createFileRoute } from "@tanstack/react-router";

// A nudge, not a trigger. Anyone may call it; it runs the collector only when
// the last run is more than fourteen minutes old, so a stranger can do nothing
// but keep the schedule on time. The site calls it while a page is open, which
// covers for a scheduler that fires late.
// Timed pingers send a GET unless told otherwise, so both methods do the same thing.
// The whole nudge, collector and exchanges together, stays inside TICK_MS: the host's limit for one function less a
// margin, both set in src/lib/function-limits.ts (which also writes that limit into the build).

// The window itself lives in src/lib/tick-window.ts (the fast lane keeps to it too).
import { tickWindowOpen } from "@/lib/tick-window";
export { tickWindowOpen };

/** Writes this instance's pending request tally (apiaudit 2026-12-08). Never throws, never waits past 3 s. */
async function flushTally(): Promise<void> {
  try {
    const [{ flushNetMeter }, { getSql }] = await Promise.all([import("@/lib/net-meter"), import("@/lib/db")]);
    await Promise.race([flushNetMeter(await getSql()), new Promise((r) => setTimeout(r, 3000))]);
  } catch {
    /* counts stay pending for the next flush */
  }
}

/**
 * With the collector's lanes on (backend plan phase 1, src/lib/jobs/run-lane.server.ts), a nudge runs the grade lane's
 * share only; the GitHub Watch calls the five lanes itself (/api/jobs?lane=…) right after its own nudge, which it sends
 * as /api/tick?then=lanes.
 *  - Shadow week (jobs-mode grading = "collector", the default): the nudge runs the single collector's grading steps
 *    alone, every grading step, in the collector's own order, and replays them through the lane plan (shadow:grading).
 *  - grading = "lanes": a nudge runs the grade lane (once a window); the Watch's own nudge does nothing, the lanes run.
 *  - Lanes off, or no lane has run in the last 65 minutes (the Watch has stopped): the single collector and the
 *    exchanges' run take the whole nudge, exactly as before phase 1. That is the fallback.
 */
async function laneNudge(request: Request, started: number, source: string): Promise<Response | null> {
  const thenLanes = new URL(request.url).searchParams.get("then") === "lanes";
  const [{ getSql }, jobs] = await Promise.all([import("@/lib/db"), import("@/lib/jobs/run-lane.server")]);
  const sql = await getSql();
  const mode = await jobs.readJobsMode(sql);
  if (!mode.lanes) return null;
  if (!thenLanes && !(await jobs.lanesAlive(sql).catch(() => false))) return null;
  if (mode.grading === "collector") {
    const [{ runIfDue }, { isGradingStep }] = await Promise.all([import("@/lib/ledger.server"), import("@/lib/collector-budget")]);
    // The grading steps alone keep the whole nudge (no exchanges' reserve: the bets lane runs the exchanges). With the
    // lanes on they can run beside a lane, so their shared-host requests take the host lock too (ownerdec1).
    const { withHostLeases, leaseNote } = await import("@/lib/jobs/host-lease.server");
    const { TICK_MS } = await import("@/lib/function-limits");
    const { value: result, stats } = await withHostLeases(sql, `collector grading@${started}-${Math.floor(Math.random() * 1e6)}`, started + TICK_MS, () => runIfDue(`${source}, grading only (lanes run the rest)`, 25, started, { only: isGradingStep, reserveMs: 0 }));
    // audit18: the grading run's host lock counts (which grader held Yahoo longest) were dropped here; they now ride on
    // the shadow week's row, the one stored row this run writes besides its collector_runs row.
    const lock = result.ran ? leaseNote(stats) : null;
    const shadow = result.report?.steps ? await jobs.recordShadowGrading(sql, result.report.steps, started, lock) : null;
    await flushTally();
    return Response.json({ ran: result.ran, ok: result.report?.ok ?? null, lanes: true, grading: "collector", shadow, lock });
  }
  if (thenLanes) return Response.json({ ran: false, ok: null, lanes: true, note: "the Watch runs the lanes next" });
  const lane = await jobs.runLane("grade", { source, started });
  return Response.json({ ran: lane.ran, ok: lane.ok, lanes: true, note: lane.note ?? null });
}

async function nudge(request: Request) {
  const started = Date.now();
  // enterprise1: an outside caller past 30 a minute from one address gets a 429 before any database read (the site's
  // own pages and a caller sending the cron secret are never limited; a pinger calls every few minutes).
  const { limitOutside } = await import("@/lib/api-http");
  const limited = limitOutside(request, "/api/tick", started);
  if (limited) return limited;
  if (!tickWindowOpen(new Date(started))) return Response.json({ ran: false, ok: null, waiting: "outside the tick window" });
  // e2e13: the edge's copy of the coins' prices a day ago is filled inside the window, beside the run and never waited
  // for, so servers started later in the half hour (or after a deploy) find it. A copy already kept costs nothing.
  // weak46: first, a sample of this half hour if no server has taken one (one request to Kraken for every coin).
  void Promise.all([import("@/lib/e2e3/coin-day-base.server"), import("@/lib/stored-answer.server")]).then(([m, s]) => s.hostDefer(m.keepCoinSamples(started, async () => (await import("@/lib/market.functions")).krakenBoardPrices()).then(() => m.readEdgeSamples(new URL(request.url).origin, started)))).catch(() => undefined);
  // e2e14: the same for the futures' kept settlements, after what this server saw itself is merged into the stored row.
  void Promise.all([import("@/lib/futures-session-prev.server"), import("@/lib/stored-answer.server")]).then(([m, s]) => s.hostDefer(m.syncSessionPrevs(started, { db: true }).then(() => m.readEdgeSessionPrevs(new URL(request.url).origin, started)))).catch(() => undefined);
  try {
    // A browser sends its own name; a timed pinger sends its service's.
    const agent = request.headers.get("user-agent") ?? "";
    const source = /cron-job/i.test(agent) ? "pinger" : /Mozilla/i.test(agent) ? "open page" : /github-actions/i.test(agent) ? "watch" : "other caller";
    const laned = await laneNudge(request, started, source).catch(() => null);
    if (laned) return laned;
    const { runIfDue, runBets, BETS_RUN_MS } = await import("@/lib/ledger.server");
    const { TICK_MS } = await import("@/lib/function-limits");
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
