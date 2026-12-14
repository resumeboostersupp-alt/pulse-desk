import { createServerFn } from "@tanstack/react-start";
import type { LiveCheckSummary, LiveLevel } from "@/lib/live-check";

export type LiveCheckView = { summary: LiveCheckSummary | null; level: LiveLevel; text: string; stale: boolean; unavailable: string | null };

/** The live check's last stored summary (kv "live-check") and its line, for Sources › Data status. Store only. */
export const loadLiveCheckView = createServerFn({ method: "GET" }).handler(async (): Promise<LiveCheckView> => {
  const { cleanLiveCheck, liveCheckLine, LIVE_CHECK_KEY } = await import("@/lib/live-check");
  try {
    const sql = await (await import("@/lib/db")).getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${LIVE_CHECK_KEY}`;
    const summary = cleanLiveCheck(typeof row?.value === "string" ? JSON.parse(row.value) : (row?.value ?? null));
    const line = liveCheckLine(summary);
    return { summary, level: line.level, text: line.text, stale: line.stale, unavailable: null };
  } catch (error) {
    return { summary: null, level: "amber", text: "Last live check: the store could not be read just now.", stale: true, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
