import { createFileRoute } from "@tanstack/react-router";

// A yes-or-no on whether the site is collecting as it should. Anyone may ask;
// it reveals only ages and a ranking month. A watcher outside the site calls
// it on a schedule and raises an alarm on anything but 200.
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { getSql } = await import("@/lib/db");
          const { judgeHealth } = await import("@/lib/health");
          const { lastFullMonth } = await import("@/lib/buy-window");
          const sql = await getSql();
          const [run] = await sql<{ age: number | null; ok: boolean | null }>`select extract(epoch from (now() - at)) / 60 as age, ok from collector_runs where note <> 'started' order by id desc limit 1`;
          const [price] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 60 as age from price_points`;
          const [scan] = await sql<{ age: number | null }>`select (current_date - max(day)) as age from screen_days`;
          const [plays] = await sql<{ as_of: string | null }>`select value->>'asOf' as as_of from kv where key = 'plays'`;
          const [bets] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(seen_at))) / 60 as age from bets`;
          const now = new Date();
          const health = judgeHealth({
            runAgeMin: run?.age == null ? null : Number(run.age),
            runOk: run?.ok ?? null,
            priceAgeMin: price?.age == null ? null : Number(price.age),
            scanAgeDays: scan?.age == null ? null : Number(scan.age),
            playsAsOf: plays?.as_of ?? null,
            lastFullMonth: lastFullMonth(now),
            hoursIntoMonth: (now.getUTCDate() - 1) * 24 + now.getUTCHours(),
            betsAgeMin: bets?.age == null ? null : Number(bets.age),
          });
          return Response.json(health, { status: health.ok ? 200 : 503, headers: { "cache-control": "no-store" } });
        } catch {
          return Response.json({ ok: false, checks: [{ id: "database", ok: false, text: "The database did not answer." }] }, { status: 503, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
