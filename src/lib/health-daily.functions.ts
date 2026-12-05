import { createServerFn } from "@tanstack/react-start";
import type { DailyLogEntry } from "@/lib/health-daily";
import type { StoredDaily } from "@/lib/health-daily.server";

export type DailyHealthView = { health: StoredDaily | null; ageHours: number | null; log: DailyLogEntry[]; unavailable: string | null };

/**
 * The daily health check's last stored result (kv "daily-health") and its 90-day log. Read from the store only: the
 * check itself runs once a day from /api/health/daily, never because a page was opened.
 */
export const loadDailyHealthView = createServerFn({ method: "GET" }).handler(async (): Promise<DailyHealthView> => {
  try {
    const [{ getSql }, { loadDailyHealth }] = await Promise.all([import("@/lib/db"), import("@/lib/health-daily.server")]);
    return { ...(await loadDailyHealth(await getSql())), unavailable: null };
  } catch (error) {
    return { health: null, ageHours: null, log: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
