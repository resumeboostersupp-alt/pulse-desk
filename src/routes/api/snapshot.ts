import { createFileRoute } from "@tanstack/react-router";

// The Under $10 lists as one JSON file. A GitHub job saves it into public/snapshots/under-10.json a few times a day,
// so the page can show the last saved lists when the database does not answer (owner 2026-12-05: "this never leaves").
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

export const Route = createFileRoute("/api/snapshot")({
  server: {
    handlers: {
      // ?part=explosive: the Explosive stocks & assets board and its tally (public/snapshots/explosive.json); 503 unless
      // the board has rows (live or kept).
      GET: async ({ request }) => answer(new URL(request.url).searchParams.get("part") === "explosive" ? "explosive" : "under-10"),
    },
  },
});
