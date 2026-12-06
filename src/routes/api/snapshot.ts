import { createFileRoute } from "@tanstack/react-router";

// The Under $10 lists as one JSON file. A GitHub job saves it into public/snapshots/under-10.json a few times a day,
// so the page can show the last saved lists when the database does not answer (owner 2026-12-05: "this never leaves").
// 503 unless both the price lists and the growth lists loaded, so a failed read never overwrites a good copy.
export const Route = createFileRoute("/api/snapshot")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // ?part=explosive: the Explosive stocks & assets board and its tally (public/snapshots/explosive.json); 503
        // unless the board has rows.
        if (new URL(request.url).searchParams.get("part") === "explosive") {
          try {
            const { loadExplosiveBoard } = await import("@/lib/explosive-board.server");
            const load = await loadExplosiveBoard();
            if (!load.board?.rows?.length) return Response.json({ error: "empty" }, { status: 503 });
            return Response.json({ savedAt: new Date().toISOString(), ...load }, { headers: { "cache-control": "no-store" } });
          } catch {
            return Response.json({ error: "The database did not answer." }, { status: 503 });
          }
        }
        try {
          const { loadCheapRecord } = await import("@/lib/cheap-forward.server");
          const { loadCheapGrowth } = await import("@/lib/cheap-growth.server");
          const [board, growth] = await Promise.all([loadCheapRecord(), loadCheapGrowth()]);
          if (!board?.day || !growth?.lists?.length) return Response.json({ error: "empty" }, { status: 503 });
          return Response.json({ savedAt: new Date().toISOString(), board, growth }, { headers: { "cache-control": "no-store" } });
        } catch {
          return Response.json({ error: "The database did not answer." }, { status: 503 });
        }
      },
    },
  },
});
