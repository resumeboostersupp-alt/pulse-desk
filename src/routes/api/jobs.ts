import { createFileRoute } from "@tanstack/react-router";

// The collector's lanes (backend plan phase 1, src/lib/jobs/). A scheduler calls this; it is not a page.
//   /api/jobs?lane=grade|stocks|feeds|bets|house   runs that lane once per half-hour window (the GitHub Watch calls all
//                                                  five at once). Outside the lanes' window it returns at once without
//                                                  touching the database; &force=1 runs it outside the window.
//   /api/jobs?plan=1                               the lane plan: each lane's steps in order and the hosts it owns.
//   /api/jobs?mode=lanes-off|lanes-on|grading-lanes|grading-collector   switches jobs-mode (run-lane.server.ts).
// Every call needs CRON_SECRET as a bearer token, as /api/collect does; without the secret it only runs in development.
const LANES = ["grade", "stocks", "feeds", "bets", "house"] as const;

export const Route = createFileRoute("/api/jobs")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET;
        const sent = request.headers.get("authorization");
        if (secret ? sent !== `Bearer ${secret}` : process.env.NODE_ENV === "production") return new Response("Not allowed", { status: 401 });
        const params = new URL(request.url).searchParams;
        try {
          if (params.get("plan")) {
            const { laneSteps, STEP_PLAN, SHARED_HOSTS, LANE_ROLE, laneReach, hostOwner } = await import("@/lib/jobs/lanes");
            const order = Object.keys(STEP_PLAN);
            const owned: Record<string, string[]> = Object.fromEntries(LANES.map((l) => [l, [] as string[]]));
            for (const host of [...laneReach().keys()].sort()) {
              const owner = hostOwner(host);
              if (owner) owned[owner].push(host);
            }
            return Response.json({ lanes: LANES.map((l) => ({ lane: l, role: LANE_ROLE[l], steps: laneSteps(l, order), owns: owned[l] })), shared: SHARED_HOSTS });
          }
          const modeArg = params.get("mode");
          if (modeArg) {
            const next = { "lanes-off": { lanes: false }, "lanes-on": { lanes: true }, "grading-lanes": { grading: "lanes" as const }, "grading-collector": { grading: "collector" as const } }[modeArg];
            if (!next) return Response.json({ ok: false, error: "mode is one of lanes-off, lanes-on, grading-lanes, grading-collector" }, { status: 400 });
            const [{ getSql }, { setJobsMode }] = await Promise.all([import("@/lib/db"), import("@/lib/jobs/run-lane.server")]);
            return Response.json({ ok: true, mode: await setJobsMode(await getSql(), next, "api/jobs") });
          }
          const lane = params.get("lane");
          if (!lane || !(LANES as readonly string[]).includes(lane)) return Response.json({ ok: false, error: `lane is one of ${LANES.join(", ")}` }, { status: 400 });
          const { runLane } = await import("@/lib/jobs/run-lane.server");
          const agent = request.headers.get("user-agent") ?? "";
          const report = await runLane(lane as (typeof LANES)[number], { source: /github-actions/i.test(agent) ? "watch" : "jobs route", force: params.get("force") === "1" });
          return Response.json(report, { status: report.ran && report.ok === false ? 207 : 200 });
        } catch (error) {
          // Only an authorized caller reaches this, so the reason is safe to return.
          return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
        }
      },
    },
  },
});
