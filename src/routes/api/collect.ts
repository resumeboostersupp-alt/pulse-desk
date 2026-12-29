import { createFileRoute } from "@tanstack/react-router";

// The collector's trigger. A scheduler calls this; it is not a page.
// With CRON_SECRET set, the caller must send it as a bearer token. Vercel's
// own cron does that automatically. Without the secret the endpoint only runs
// in development, so a deployed site can never be driven by a stranger.
export const Route = createFileRoute("/api/collect")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET;
        const sent = request.headers.get("authorization");
        if (secret ? sent !== `Bearer ${secret}` : process.env.NODE_ENV === "production") {
          return new Response("Not allowed", { status: 401 });
        }
        try {
          const { runBets } = await import("@/lib/ledger.server");
          const params = new URL(request.url).searchParams;
          // The prediction-market list alone: slow, so it has its own call.
          if (params.get("only") === "bets") {
            // Read-only: a sample of the stored list set beside the exchanges' own figures.
            if (params.get("audit")) {
              const { getSql } = await import("@/lib/db");
              const { auditBets } = await import("@/lib/bets.server");
              return Response.json(await auditBets(await getSql(), Number(params.get("limit") ?? 80)));
            }
            const result = await runBets(params.get("bets") === "now");
            return Response.json(result, { status: result.ok ? 200 : 207 });
          }
          // A read-only look at what was written down, for checking a record. Runs nothing.
          if (params.get("only") === "props-book-export") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/props-book-line.server")).exportPropsBookLine(await getSql())); }
          if (params.get("only") === "props-gate-export") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/props-gate.server")).exportPropsGate(await getSql())); }
          // Read-only database audit for the owner: catalog and statistics reads, changes nothing.
          // The daily check's Database section, read live (catalog reads only; it stores nothing), and the plans of the
          // hot queries (EXPLAIN without ANALYZE: nothing is executed; the questions list alone is measured with ANALYZE, a read-only select).
          if (params.get("only") === "db-health") {
            const { getSql } = await import("@/lib/db");
            const facts = await (await import("@/lib/db-health.server")).readDbFacts(await getSql());
            return Response.json({ items: (await import("@/lib/db-health")).judgeDb(facts), facts });
          }
          // bets12: the Kalshi-Polymarket pairs the stored lists make, their flags and a fixed 50 for the hand check;
          // read only, database window only (bets12-pairs.server.ts).
          if (params.get("only") === "bets12-pairs") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            return Response.json(await (await import("@/lib/bets12-pairs.server")).readPairs(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          // datacheck1: the standing data check (datacheck1/standing.server.ts): a rotating sample of the tables recomputed
          // from their stored rows by the audits' own code, and the page answers' ages. Read only and in the database
          // window only; &apply=1 writes its one kv row (datacheck1:standing), which /api/health reads. &checks=a,b runs
          // named checks instead of the half hour's rotation.
          if (params.get("only") === "datacheck") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const { STANDING_CHECKS } = await import("@/lib/datacheck1/standing");
            const named = (params.get("checks") ?? "").split(",").map((x) => x.trim()).filter((x): x is (typeof STANDING_CHECKS)[number] | "answers" => x === "answers" || (STANDING_CHECKS as readonly string[]).includes(x));
            const r = await (await import("@/lib/datacheck1/standing.server")).runStanding(await getSql(), { apply: params.get("apply") === "1", only: named });
            return Response.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("only") === "db-explain") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/db-health.server")).explainHot(await getSql())); }
          // pipeline3 stage B: the one-time reclaim of marketstack_tickers' space (owner yes 2026-12-20, reclaim.ts). Runs
          // only in minutes 5 to 9 of a half hour and only until it has succeeded once; the answer carries the sizes.
          if (params.get("only") === "reclaim-tickers") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/reclaim.server")).reclaimTickers(await getSql())); }
          // pipeline4: the nightly reconciliation (reconcile/reconcile.server.ts): every copy of a figure across the stores
          // compared, stored rows only (no outside request), the result kept in kv "reconcile:v1". ?read=1 answers the kept one.
          if (params.get("only") === "reconcile") {
            const { getSql } = await import("@/lib/db");
            const m = await import("@/lib/reconcile/reconcile.server");
            const sql = await getSql();
            if (params.get("read") === "1") return Response.json(await m.loadReconcile(sql));
            // The repo-built files' freshness is judged on the same nightly call (freshness/repo-files.server.ts).
            const repoFiles = await (await import("@/lib/freshness/repo-files.server")).runRepoFiles(sql).catch(() => null);
            // pipeline7: the scan store's repairs run first, so the comparison reads the repaired rows.
            const repair = await (await import("@/lib/pipeline7/run.server")).nightlyRepair(sql);
            return Response.json({ ...(await m.runReconcile(sql)), repoFiles, repair });
          }
          // pipeline7: the scan store's repairs (splits, missing sessions, rows measured by session) and the page check, by hand.
          if (params.get("only") === "pipeline7") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/pipeline7/run.server")).runPipeline7(await getSql(), params)); }
          // pipeline6: read-only audit of the closes_daily rows Marketstack's fill wrote before the price screen (fill-audit.server.ts).
          if (params.get("only") === "fill-audit") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/fill-audit.server")).auditFill(await getSql(), { limit: Number(params.get("limit") ?? 40) || 40 })); }
          if (params.get("only") === "day-quotes-audit") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/fill-audit.server")).auditDayQuotesStore(await getSql())); }
          // audit1: read-only row checks over every stored dataset, one family a call (audit1/checks.ts).
          if (params.get("only") === "audit1") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/audit1/audit1.server")).runAudit1(await getSql(), params)); }
          // audit16: the stored lane windows replayed through today's verdict rule; the integrator's re-enable check (read-only).
          if (params.get("only") === "lanes-check") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/jobs/lanes-check.server")).lanesCheck(await getSql(), { windows: Number(params.get("windows") ?? 4) || 4, since: params.get("since"), takeovers: params.get("takeovers") == null ? null : Number(params.get("takeovers")) })); }
          // weak47: the hosts in a stored pause and those that refused every ask for a week. &release=<host>&write=1 takes a
          // host off that list; without write=1 nothing is written.
          if (params.get("only") === "host-pauses") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const r = await (await import("@/lib/weak47/refused-week.server")).hostPausesView(await getSql(), { release: params.get("release"), write: params.get("write") === "1" });
            return Response.json(r, { headers: { "cache-control": "no-store" } });
          }
          // audit17 (owner yes 2026-12-24): the weather forward record's hold cleared by hand. Database window only; dry unless
          // &dry=0 (dry prints what it would clear); &host= names one host. The stop-on-refusal rule is unchanged.
          if (params.get("only") === "weather-forward-clear") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const r = await (await import("@/lib/audit17/weather-forward-clear.server")).weatherForwardClear(await getSql(), { dry: params.get("dry") !== "0", host: params.get("host") });
            return Response.json(r, { status: r.ok ? 200 : 400, headers: { "cache-control": "no-store" } });
          }
          // audit20 (owner yes 2026-12-24, once): www.nasdaqtrader.com's self-pause (kv halts-state) cleared by hand. Database
          // window only; dry unless &dry=0, and a write names the pause it clears (&since=, to the minute). A second clear is
          // refused. The stop-on-refusal rule is unchanged: a new refusal pauses both readers again.
          if (params.get("only") === "halts-clear") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const r = await (await import("@/lib/audit20/halts-clear.server")).haltsClear(await getSql(), { dry: params.get("dry") !== "0", since: params.get("since") });
            return Response.json(r, { status: r.ok ? 200 : 400, headers: { "cache-control": "no-store" } });
          }
          // e2e3: read-only checks, database window only. step=board-cut: the bets board's 20,000-row cut by raw volume
          // against dollars a day, per exchange (e2e3/board-cut.server.ts). step=best-grade: the inputs a Best buys
          // session's 5-session grade would read, and the grade they would give, written nowhere (&day=YYYY-MM-DD).
          if (params.get("only") === "e2e3") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const step = params.get("step") ?? "";
            if (step === "board-cut") return Response.json(await (await import("@/lib/e2e3/board-cut.server")).boardCut(await getSql()), { headers: { "cache-control": "no-store" } });
            if (step === "best-grade") return Response.json(await (await import("@/lib/e2e3/best-grade-dry.server")).bestGradeDry(await getSql(), { day: params.get("day") ?? "2026-12-22" }), { headers: { "cache-control": "no-store" } });
            return Response.json({ ok: false, why: "step is board-cut or best-grade" }, { status: 400 });
          }
          // audit23: read-only checks, database window only. step=settle: our stored outcomes against the exchanges' own
          // settled results (audit23/settle-read.server.ts; the tally the grader keeps, and every graded bet record graded
          // again from today's results). step=rules: the gap sightings record's reading per rule (audit23/gap-eras.server.ts).
          if (params.get("only") === "audit23") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const step = params.get("step") ?? "";
            if (step === "settle") return Response.json(await (await import("@/lib/audit23/settle-read.server")).readSettleCheck(await getSql()), { headers: { "cache-control": "no-store" } });
            if (step === "rules") return Response.json(await (await import("@/lib/audit23/gap-eras.server")).readGapRules(await getSql()), { headers: { "cache-control": "no-store" } });
            return Response.json({ ok: false, why: "step is settle or rules" }, { status: 400 });
          }
          // audit24: read-only check, database window only. step=bars: the stored Under $10 charts' missing NYSE sessions
          // (the bars the stock bar parser drops when Yahoo leaves a volume empty), judged by closes_daily, and the
          // registered records that parser feeds (audit24/bar-gaps.server.ts; register 2026-12-25-audit24-bar-volume-gaps).
          if (params.get("only") === "audit24") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const step = params.get("step") ?? "";
            if (step === "bars") return Response.json(await (await import("@/lib/audit24/bar-gaps.server")).readBarGaps(await getSql()), { headers: { "cache-control": "no-store" } });
            return Response.json({ ok: false, why: "step is bars" }, { status: 400 });
          }
          if (params.get("only") === "db-audit") { const { getSql } = await import("@/lib/db"); return Response.json(await (await import("@/lib/db-audit.server")).auditDatabase(await getSql())); }
          // audit26: read-only check, database window only. step=records: the squeeze-v1 records' rows left out as a chart
          // a session behind, the Under $10 charts still due at each write, scored prices against the session's stored
          // close, and the Explosive forward days' rows with no daily bar (audit26/records.server.ts; register
          // 2026-12-26-audit26-squeeze-under10-chart-for-session). &n= records (default 12, at most 30).
          if (params.get("only") === "audit26") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const step = params.get("step") ?? "";
            if (step === "records") return Response.json(await (await import("@/lib/audit26/records.server")).readRecords(await getSql(), { n: Number(params.get("n") ?? 12) || 12 }), { headers: { "cache-control": "no-store" } });
            return Response.json({ ok: false, why: "step is records" }, { status: 400 });
          }
          // audit27: read-only check, database window only. step=weather: the Weather rows of the ledger re-derived from one
          // ensemble and one centre and spread per city-day write, their grades against the settled readings, the Record
          // page's Weather pair, and the stored board against its kept inputs (audit27/weather-trace.server.ts; register
          // 2026-12-26-audit27-weather-trace). &days= rows made in the last days (default 30, at most 60).
          if (params.get("only") === "audit27") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const step = params.get("step") ?? "";
            if (step === "weather") return Response.json(await (await import("@/lib/audit27/weather-trace.server")).readWeatherTrace(await getSql(), { days: Number(params.get("days") ?? 30) || 30 }), { headers: { "cache-control": "no-store" } });
            return Response.json({ ok: false, why: "step is weather" }, { status: 400 });
          }
          // The owner's single retry of OCC after a refusal (see retryOccOnce): one read, a new refusal is recorded again.
          if (params.get("only") === "occ-retry") {
            const { getSql } = await import("@/lib/db");
            const { retryOccOnce } = await import("@/lib/options-activity.server");
            return Response.json(await retryOccOnce(await getSql()));
          }
          const show = params.get("show");
          if (show) {
            const { showEstimates } = await import("@/lib/ledger.server");
            return Response.json({ kind: show, rows: await showEstimates(show.replace(/[^a-z0-9-]/gi, ""), Number(params.get("limit") ?? 200)) });
          }
          // The same one-run-at-a-time lease as the nudge (audit H5): a run already under way is not doubled.
          const { runClaimed } = await import("@/lib/ledger.server");
          const report = await runClaimed({ source: "collect route", forceEntries: params.get("entries") === "now", forceScan: params.get("scan") === "now", forcePlays: params.get("plays") === "now" });
          // The run's request tally (net-meter.ts, apiaudit 2026-12-08) is written while the database is awake anyway.
          await (async () => {
            const [{ flushNetMeter }, { getSql }] = await Promise.all([import("@/lib/net-meter"), import("@/lib/db")]);
            await flushNetMeter(await getSql());
          })().catch(() => undefined);
          if (!report) return Response.json({ ok: true, ran: false, note: "Another collector run is under way, so this one did not start." });
          return Response.json(report, { status: report.ok ? 200 : 207 });
        } catch (error) {
          // Only an authorized caller reaches this, so the reason is safe to return.
          return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
        }
      },
    },
  },
});
