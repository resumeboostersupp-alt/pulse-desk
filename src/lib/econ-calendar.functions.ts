import { createServerFn } from "@tanstack/react-start";
import type { EconCalendarData } from "@/lib/econ-calendar.server";

export type { EconCalendarData, FedPathView, AgencySchedules } from "@/lib/econ-calendar.server";

/** The Economy tab's agency schedules and the Fed path from futures, each from its kv-kept feed. Null when it could not be read. */
export const loadEconCalendar = createServerFn({ method: "GET" }).handler(async (): Promise<EconCalendarData | null> => {
  try {
    const { loadEconCalendarData } = await import("@/lib/econ-calendar.server");
    return await loadEconCalendarData();
  } catch {
    return null;
  }
});
