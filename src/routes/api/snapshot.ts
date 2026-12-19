import { createFileRoute } from "@tanstack/react-router";

// The Under $10 lists as one JSON file. Until snapdb (2026-12-14) a GitHub job committed it into
// public/snapshots/under-10.json a few times a day, so the page could show the last saved lists when the database does
// not answer (owner 2026-12-05: "this never leaves"); the job now stores it in the database instead (see ?saved=1).
// 503 unless both the price lists and the growth lists loaded, so a failed read never overwrites a good copy.
// datafound stage A: when the live read fails or comes back empty, the collector's kept copy (kv "saved-copy:<part>",
// refreshed every 6 hours by its "saved copies" step) is answered instead, with its own savedAt and "from": "kept copy",
// so the GitHub job still has a good copy to publish. 503 only when neither is there.
async function answer(part: "under-10" | "explosive"): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  const run = await import("@/lib/data-status/run.server");
  try {
    const live = await run.readLivePart(part);
    if (live) return Response.json(live, { headers });
  } catch {
    /* the kept copy below */
  }
  try {
    const { getSql } = await import("@/lib/db");
    const kept = await run.readSavedCopy(await getSql(), part);
    if (kept && typeof kept.savedAt === "string") return Response.json({ ...kept, from: "kept copy" }, { headers });
  } catch {
    /* nothing kept */
  }
  return Response.json({ error: "empty" }, { status: 503, headers });
}

// snapdb (2026-12-14): ?saved=1 answers the page's saved copy instead of the live read: the newest of the copies the
// GitHub jobs now store in the database (saved_snapshots, through /api/jobs?mode=save-snapshot) and the collector's
// kept copy, with "from". 404 when neither is there; the page then reads the file committed before
// (public/snapshots/<part>.json). Nothing is committed any more, so a save never redeploys the site.
async function saved(part: "under-10" | "explosive"): Promise<Response> {
  const headers = { "cache-control": "public, max-age=60" };
  try {
    const [{ getSql }, { newestSavedCopy }] = await Promise.all([import("@/lib/db"), import("@/lib/saved-snapshots.server")]);
    const copy = await newestSavedCopy(await getSql(), part);
    if (copy) return Response.json(copy, { headers });
  } catch {
    /* the page reads the committed file */
  }
  return Response.json({ error: "no saved copy" }, { status: 404, headers: { "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/snapshot")({
  server: {
    handlers: {
      // ?part=explosive: the Explosive stocks & assets board and its tally (public/snapshots/explosive.json); 503 unless
      // the board has rows (live or kept).
      GET: async ({ request }) => {
        // enterprise1: a live read is heavy; an outside caller past 30 a minute from one address gets a 429.
        const { limitOutside } = await import("@/lib/api-http");
        const limited = limitOutside(request, "/api/snapshot");
        if (limited) return limited;
        const params = new URL(request.url).searchParams;
        const part = params.get("part") === "explosive" ? "explosive" : "under-10";
        return params.get("saved") === "1" ? saved(part) : answer(part);
      },
    },
  },
});
