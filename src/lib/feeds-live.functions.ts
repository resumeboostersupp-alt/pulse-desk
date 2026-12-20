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
  /** Feeds round 4: every kept feed that is not live now, with the monitor's status, the reason and the next try (ISO or null). */
  notLive?: Array<{ key: string; status: "late" | "refused" | "paused-by-us"; reason: string; nextTry: string | null }>;
  /** Hosts the site does not ask by any route (the refused-host gate), with why. */
  gated?: Array<{ host: string; why: string }>;
  /** The price check's kept disagreements over the last day (price-consensus.ts); null before the table exists. */
  priceChecks?: { rows: number; markets: number; rejected: number; bySource: Record<string, number> } | null;
  /** Tick-to-screen delay the browsers reported over the last day, per live source (stream-delay.ts). */
  delays?: import("@/lib/stream-delay").DelaySummary[];
  /** Splits recorded against the stored closes (price-adjustments.ts), newest first. */
  adjustments?: Array<{ symbol: string; effective: string; ratio: string }>;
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
    const v = cad.judgeFeeds(await (await import("@/lib/feed-rows.server")).readFeedRows(sql, now), now);
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${liveMod.LIVE_KEY}`;
    const live = liveMod.judgeLive(row?.value ?? null, now);
    const report = await monS.loadFeedMonitors(sql).catch(() => null);
    return {
      sentence: cad.feedsSentence(v),
      live,
      // tabs17: the copies collector steps write are named here too when past their limit (the sentence only counted them).
      late: [...v.problems.filter((p) => p.cls === "warmed"), ...v.feeds.filter((f) => f.cls === "step" && f.state === "late")].map((p) => ({ key: p.key, text: p.text })),
      onViewProblems: v.problems.filter((p) => p.cls === "on-view").map((p) => ({ key: p.key, text: p.text })),
      monitors: { text: mon.monitorsSentence(report), findings: (report?.findings ?? []).filter((f) => f.level === "amber") },
      warmed: v.total,
      onView: v.onView.total,
      // Kept copies no reader rule names have no cadence to be late against; they are counted apart (the sentence above).
      notLive: v.feeds.filter((f) => (f.cls === "warmed" || f.cls === "on-view") && f.status && f.status !== "live").map((f) => ({ key: f.key, status: f.status as "late" | "refused" | "paused-by-us", reason: f.reason ?? f.text, nextTry: f.nextTry ?? null })).slice(0, 60),
      gated: (await import("@/lib/ingest/refused-hosts")).REFUSED_HOSTS.filter((r) => r.gate).map((r) => ({ host: r.host, why: r.why })),
      priceChecks: await (await import("@/lib/price-consensus.server")).priceCheckDay(sql).catch(() => null),
      delays: await (await import("@/lib/stream-delay.server")).readDelays(sql).catch(() => []),
      adjustments: (await (await import("@/lib/price-adjustments.server")).adjustmentsFor(sql).catch(() => [])).slice(0, 20).map((a) => ({ symbol: a.symbol, effective: a.effective, ratio: a.ratio })),
    };
  } catch {
    return null;
  }
});

/**
 * tabs17: Data status's every-feed list: each feed the collector keeps on a schedule with its last read, when it is due
 * and when it is late (feed-cadence.ts feedSchedule), late ones first. Store only: one kv read of the small fields.
 */
export type FeedScheduleView = { at: string; rows: import("@/lib/feed-cadence").ScheduleRow[]; onView: number };
export const loadFeedSchedule = createServerFn({ method: "GET" }).handler(async (): Promise<FeedScheduleView | null> => {
  try {
    const [{ getSql }, cad] = await Promise.all([import("@/lib/db"), import("@/lib/feed-cadence")]);
    const sql = await getSql();
    const now = Date.now();
    const v = cad.judgeFeeds(await (await import("@/lib/feed-rows.server")).readFeedRows(sql, now), now);
    return { at: new Date(now).toISOString(), rows: cad.feedSchedule(v.feeds, now), onView: v.onView.total };
  } catch {
    return null;
  }
});
