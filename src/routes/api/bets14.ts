import { createFileRoute } from "@tanstack/react-router";

// bets14 (2026-12-23): the bet-stance trade after costs (register 2026-12-23-bets14-stance-first-seen-history and
// -forward). Its own job route and its own function (function-limits.ts JOB_ROUTES), called by
// .github/workflows/bets-grade.yml inside the database's write window after the maker recorder; never the collector's
// grade lane.
//   /api/bets14?mode=stance         scores the stored history once (kv bets14-stance-history-v2, never rewritten), writes
//                                   and grades the forward record's paper rows (bet_stance_paper, stored rows only:
//                                   nothing can place an order) and keeps the running tally. Store only: no outside
//                                   host is asked. 409 outside the window.
//   /api/bets14?mode=stance&dry=1   reads only and prints counts; no return is computed and nothing is written.
//   /api/bets14?mode=fast-entry[&part=history|forward][&dry=1]   weak1 (2026-12-23): the same trade entered at the first
//                                   tick within 60 minutes (register 2026-12-23-weak1-stance-fast-entry-history and
//                                   -forward), scored once into its own kv key (src/lib/weak1/fast-entry.server.ts). Not
//                                   scheduled; the forward part refuses before 2027-06-30.
//   /api/bets14?mode=maker-entry[&part=history|forward][&dry=1]   weak2 (2026-12-23): the same trade bought with a
//                                   resting order at the first tick within 60 minutes, filled from the stored tape
//                                   (register 2026-12-23-weak2-stance-maker-entry-history and -forward), scored once
//                                   into its own kv key (src/lib/weak2/maker-entry.server.ts). Not scheduled; the
//                                   forward part refuses before 2027-06-30.
//   /api/bets14?mode=stance-ticks&dry=1   weak3 (2026-12-23): counts only. How many places the strategy step's two quote
//                                   requests have free, and how many bet-story markets would fill them with the switch
//                                   on (src/lib/weak3/stance-ticks.ts). Nothing is asked of any exchange and nothing is
//                                   written; without dry=1 it refuses (the switch is a code change, not a call).
//   /api/bets14?mode=story-ticks&dry=1   weak5 (2026-12-24): counts only. Story-market quotes stored per hour in the last
//                                   26 h against the free places, and how many story markets got a two-sided quote within
//                                   an hour of their first story (src/lib/weak5/story-ticks.server.ts). Without dry=1 it
//                                   refuses.
//   /api/bets14?mode=challengers&dry=1   weak4 (2026-12-24): counts only of the price-free forward challengers' rows
//                                   (weak3's two, weak4's four: rows, due days, graded, past due); no outcome is read
//                                   (src/lib/weak4/forward-counts.server.ts). Without dry=1 it refuses.
//   /api/bets14?mode=rain-normals[&write=1]   weak7 (owner yes 2026-12-24): NOAA's 1991-2020 rain normals for KLAX and
//                                   KPVD, kept in kv rain-normals for the rain challenger's second version. Dry by default:
//                                   no host is asked; it prints the exact URLs and what is stored. write=1 asks
//                                   www.ncei.noaa.gov once per station not yet stored and stores them; run once by the
//                                   integrator (src/lib/weak7/rain-normals.server.ts).
//   /api/bets14?mode=src3-archive[&dry=1|&read=1]   src3 (2026-12-25, register 2026-12-25-src3-kalshi-archive-settle):
//                                   Kalshi's settled-market archive for the markets the grader can no longer reach, and
//                                   a day's sample of old stored results asked again on both exchanges, at most 5
//                                   requests through the pacer (src/lib/src3/archive.server.ts). dry=1: the probe, asks
//                                   and prints, writes nothing. read=1: the kept counts, asks nothing. Plain: called by
//                                   bets-grade.yml after grading; does nothing until mode=src3-on, then once a UTC day.
//   /api/bets14?mode=src3-on | src3-off   the archive check's switch (kv src3-archive-switch). Asks nothing.
//   /api/bets14?mode=e2e7-spells[&since=YYYY-MM-DD]   e2e7 (register 2026-12-25-e2e7-gap-spells-joined-reading): the gap
//                                   sightings record's cross spells by rule, each spell's end (open at the last check,
//                                   restarted after one missed or a skipped check, ended) and the reading with the pieces
//                                   of one key joined. Selects only.
// The same secret as /api/collect: with CRON_SECRET set, the caller must send it as a bearer token; without it the
// route runs only in development.
export const Route = createFileRoute("/api/bets14")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET;
        const sent = request.headers.get("authorization");
        if (secret ? sent !== `Bearer ${secret}` : process.env.NODE_ENV === "production") {
          return new Response("Not allowed", { status: 401 });
        }
        const headers = { "cache-control": "no-store" };
        const url = new URL(request.url);
        const mode = url.searchParams.get("mode");
        if (mode !== "stance" && mode !== "fast-entry" && mode !== "maker-entry" && mode !== "stance-ticks" && mode !== "challengers" && mode !== "story-ticks" && mode !== "rain-normals" && mode !== "src3-archive" && mode !== "src3-on" && mode !== "src3-off" && mode !== "e2e7-spells") return Response.json({ ok: false, error: "mode is stance, fast-entry, maker-entry, stance-ticks, story-ticks, challengers, rain-normals, src3-archive, src3-on, src3-off or e2e7-spells" }, { status: 400, headers });
        if (mode === "stance-ticks" && url.searchParams.get("dry") !== "1") return Response.json({ ok: false, error: "stance-ticks is a dry count only: add dry=1" }, { status: 400, headers });
        if (mode === "story-ticks" && url.searchParams.get("dry") !== "1") return Response.json({ ok: false, error: "story-ticks is a dry count only: add dry=1" }, { status: 400, headers });
        if (mode === "challengers" && url.searchParams.get("dry") !== "1") return Response.json({ ok: false, error: "challengers is a dry count only: add dry=1" }, { status: 400, headers });
        const { tickWindowOpen } = await import("@/lib/tick-window");
        if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, note: "outside the database window" }, { status: 409, headers });
        try {
          if (mode === "fast-entry") {
            const [{ getSql }, { runFastEntry }] = await Promise.all([import("@/lib/db"), import("@/lib/weak1/fast-entry.server")]);
            return Response.json(await runFastEntry(await getSql(), { dry: url.searchParams.get("dry") === "1", part: url.searchParams.get("part") === "forward" ? "forward" : "history" }), { headers });
          }
          if (mode === "challengers") {
            const [{ getSql }, { readChallengerCounts }] = await Promise.all([import("@/lib/db"), import("@/lib/weak4/forward-counts.server")]);
            return Response.json(await readChallengerCounts(await getSql()), { headers });
          }
          if (mode === "src3-archive" || mode === "src3-on" || mode === "src3-off") {
            const [{ getSql }, { runArchiveCheck, archiveSwitch, readArchiveKept }] = await Promise.all([import("@/lib/db"), import("@/lib/src3/archive.server")]);
            const sql = await getSql();
            if (mode !== "src3-archive") return Response.json(await archiveSwitch(sql, mode === "src3-on"), { headers });
            if (url.searchParams.get("read") === "1") return Response.json({ ok: true, ...(await readArchiveKept(sql)) }, { headers });
            return Response.json(await runArchiveCheck(sql, { dry: url.searchParams.get("dry") === "1" }), { headers });
          }
          if (mode === "e2e7-spells") {
            // e2e7 (register 2026-12-25-e2e7-gap-spells-joined-reading): selects only; asks nothing, writes nothing.
            const [{ getSql }, { readSpells }] = await Promise.all([import("@/lib/db"), import("@/lib/e2e7/spells.server")]);
            return Response.json(await readSpells(await getSql(), { since: url.searchParams.get("since") }), { headers });
          }
          if (mode === "rain-normals") {
            const [{ getSql }, { rainNormalsJob }] = await Promise.all([import("@/lib/db"), import("@/lib/weak7/rain-normals.server")]);
            return Response.json(await rainNormalsJob(await getSql(), { write: url.searchParams.get("write") === "1" }), { headers });
          }
          if (mode === "story-ticks") {
            const [{ getSql }, { quotedIds }, { storyTicksDry, freeOf }, { PAIRS_PER_RUN }] = await Promise.all([import("@/lib/db"), import("@/lib/weak3/stance-ticks.server"), import("@/lib/weak5/story-ticks.server"), import("@/lib/bets-strategy.server")]);
            const sql = await getSql();
            const { kIds, pIds } = await quotedIds(sql, PAIRS_PER_RUN);
            return Response.json(await storyTicksDry(sql, { kalshi: freeOf(kIds.length), polymarket: freeOf(pIds.length) }), { headers });
          }
          if (mode === "stance-ticks") {
            const [{ getSql }, { stanceTicksDry }, { PAIRS_PER_RUN }] = await Promise.all([import("@/lib/db"), import("@/lib/weak3/stance-ticks.server"), import("@/lib/bets-strategy.server")]);
            return Response.json(await stanceTicksDry(await getSql(), PAIRS_PER_RUN), { headers });
          }
          if (mode === "maker-entry") {
            const [{ getSql }, { runMakerEntry }] = await Promise.all([import("@/lib/db"), import("@/lib/weak2/maker-entry.server")]);
            return Response.json(await runMakerEntry(await getSql(), { dry: url.searchParams.get("dry") === "1", part: url.searchParams.get("part") === "forward" ? "forward" : "history" }), { headers });
          }
          const [{ getSql }, { runStanceJob }] = await Promise.all([import("@/lib/db"), import("@/lib/bets14/stance-edge.server")]);
          return Response.json(await runStanceJob(await getSql(), { dry: url.searchParams.get("dry") === "1" }), { headers });
        } catch (error) {
          // Only an authorized caller reaches this, so the reason is safe to return.
          return Response.json({ ok: false, note: `bets14 stance could not run: ${error instanceof Error ? error.message : "unknown"}` }, { status: 500, headers });
        }
      },
    },
  },
});
