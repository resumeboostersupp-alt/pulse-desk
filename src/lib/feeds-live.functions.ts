import { createServerFn } from "@tanstack/react-start";
import type { LiveBlock } from "@/lib/feed-live";
import type { MonitorFinding } from "@/lib/feed-monitors";

export type FeedsLiveView = {
  sentence: string;
  live: LiveBlock;
  late: Array<{ key: string; text: string }>;
  onViewProblems: Array<{ key: string; text: string }>;
  monitors: { text: string; findings: MonitorFinding[] };
  warmed: number;
  onView: number;
};

/**
 * The Sources page's "Feeds always live" panel (feeds round 3): every warmed feed's state now, the share of the last 24
 * hours each was within its cadence, and the per-feed data-quality monitors. Store only: no outside request.
 */
export const loadFeedsLive = createServerFn({ method: "GET" }).handler(async (): Promise<FeedsLiveView | null> => {
  try {
    const [{ getSql }, cad, liveMod, mon, monS] = await Promise.all([import("@/lib/db"), import("@/lib/feed-cadence"), import("@/lib/feed-live"), import("@/lib/feed-monitors"), import("@/lib/feed-monitors.server")]);
    const sql = await getSql();
    const now = Date.now();
    const v = cad.judgeFeeds(await sql.query<{ key: string; value: unknown }>(cad.FEED_ROWS_SQL), now);
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${liveMod.LIVE_KEY}`;
    const live = liveMod.judgeLive(row?.value ?? null, now);
    const report = await monS.loadFeedMonitors(sql).catch(() => null);
    return {
      sentence: cad.feedsSentence(v),
      live,
      late: v.problems.filter((p) => p.cls === "warmed").map((p) => ({ key: p.key, text: p.text })),
      onViewProblems: v.problems.filter((p) => p.cls === "on-view").map((p) => ({ key: p.key, text: p.text })),
      monitors: { text: mon.monitorsSentence(report), findings: (report?.findings ?? []).filter((f) => f.level === "amber") },
      warmed: v.total,
      onView: v.onView.total,
    };
  } catch {
    return null;
  }
});
