import { createFileRoute } from "@tanstack/react-router";

// The collector's lanes (backend plan phase 1, src/lib/jobs/). A scheduler calls this; it is not a page.
//   /api/jobs?lane=grade|stocks|feeds|bets|house   runs that lane once per half-hour window (the GitHub Watch calls all
//                                                  five at once). Outside the lanes' window it returns at once without
//                                                  touching the database; &force=1 runs it outside the window.
//   /api/jobs?plan=1                               the lane plan: each lane's steps in order and the hosts it owns.
//   /api/jobs?mode=lanes-off|lanes-on|grading-lanes|grading-collector   switches jobs-mode (run-lane.server.ts).
//   /api/jobs?mode=revgrowth-on|revgrowth-off     switches the revenue-growth history step (revgrowth-history.server.ts).
//   /api/jobs?mode=revgrowth-allow-missing|revgrowth-retry-missing   when the SEC answered 404 for files that should
//                                                  exist: go on without them, or ask for them again.
//   /api/jobs?revgrowth=run                       one pass of that step with a whole call's 270 s to itself: as many SEC
//                                                  data-set files as fit, then the groups of companies, then, once, the
//                                                  registered scoring. Call it again until it answers stage "scored".
//   /api/jobs?revgrowth=status                    where it stands (the cursor), touching nothing.
//   /api/jobs?revgrowth=results                   the text of src/lib/revgrowth-results.ts once scored (404 before).
//   /api/jobs?revgrowth=rows&part=N               one group's stored decision rows (gzip), for scoring on the Actions
//                                                  runner if the server cannot finish inside its limit.
//   /api/jobs?revgrowth=purge                     frees the stored history once the committed results file says scored.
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
          if (modeArg === "revgrowth-on" || modeArg === "revgrowth-off") {
            const [{ getSql }, { setRevgrowthMode }] = await Promise.all([import("@/lib/db"), import("@/lib/revgrowth-history.server")]);
            const state = await setRevgrowthMode(await getSql(), modeArg === "revgrowth-on");
            return Response.json({ ok: true, revgrowth: { on: state.on, stage: state.stage } });
          }
          if (modeArg === "revgrowth-allow-missing" || modeArg === "revgrowth-retry-missing") {
            const [{ getSql }, { setMissingRule }] = await Promise.all([import("@/lib/db"), import("@/lib/revgrowth-history.server")]);
            const state = await setMissingRule(await getSql(), modeArg === "revgrowth-allow-missing" ? "allow" : "retry");
            return Response.json({ ok: true, revgrowth: { stage: state.stage, missing: state.missing, allowMissing: state.allowMissing === true } });
          }
          const rg = params.get("revgrowth");
          if (rg) {
            const started = Date.now();
            const [{ getSql }, h, { progressText }, { TICK_MS }] = await Promise.all([import("@/lib/db"), import("@/lib/revgrowth-history.server"), import("@/lib/revgrowth-history"), import("@/lib/function-limits")]);
            const sql = await getSql();
            if (rg === "run") {
              const run = await h.runRevgrowthHistory(sql, { until: started + TICK_MS, source: "jobs route" });
              await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
              return Response.json({ ok: !/ failed|stopped/.test(run.note), stage: run.stage, note: run.note, text: progressText(run.state), ms: Date.now() - started });
            }
            if (rg === "status") {
              const state = await h.readHistoryState(sql);
              return Response.json({ ok: true, stage: state?.stage ?? "off", text: progressText(state), state });
            }
            if (rg === "results") {
              const kept = await h.readHistoryResults(sql);
              if (!kept) return Response.json({ ok: false, error: "not scored yet" }, { status: 404 });
              return new Response(kept.text, { headers: { "content-type": "text/plain; charset=utf-8" } });
            }
            if (rg === "rows") {
              const part = Number(params.get("part"));
              const body = Number.isInteger(part) && part >= 0 ? await h.storedRows(sql, part) : null;
              if (!body) return Response.json({ ok: false, error: "no stored rows for that group" }, { status: 404 });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip" } });
            }
            if (rg === "purge") return Response.json({ ok: true, note: await h.purgeRevgrowthStore(sql) });
            return Response.json({ ok: false, error: "revgrowth is one of run, status, results, rows, purge" }, { status: 400 });
          }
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
