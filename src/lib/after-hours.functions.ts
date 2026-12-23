import { createServerFn } from "@tanstack/react-start";
import type { AfterHoursView, ForwardTally } from "@/lib/after-hours.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { AfterHoursView, ForwardTally } from "@/lib/after-hours.server";

/**
 * The after-hours monitor (history 2026-12-07-after-hours-to-open-history, forward 2026-12-07-after-hours-forward): one
 * read of two kv rows per call, written by the collector step "after hours". No outside host is asked on a page view;
 * pages call this at most every five minutes.
 */
export type AfterHoursLoad = { view: AfterHoursView | null; tally: ForwardTally | null; unavailable: string | null };

export const loadAfterHoursFn = createServerFn({ method: "GET" }).handler(async (): Promise<AfterHoursLoad> => {
  try {
    const [{ getSql }, { loadAfterHours }] = await Promise.all([import("@/lib/db"), import("@/lib/after-hours.server")]);
    return { ...(await loadAfterHours(await getSql())), unavailable: null };
  } catch (error) {
    return { view: null, tally: null, unavailable: plainUnavailable(error, "The database did not answer.", "after-hours.functions.ts") };
  }
});
