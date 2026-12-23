import { createServerFn } from "@tanstack/react-start";
import type { LiveNow } from "@/lib/live-now.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { LiveNow, LiveHalt, LiveFlow, IntradayData } from "@/lib/live-now.server";

/** The Live tab's second-round blocks (session lead, timeline, internals, intraday charts, live strip). No database: the reason. */
export const loadLiveNowFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ now: LiveNow | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadLiveNow }] = await Promise.all([import("@/lib/db"), import("@/lib/live-now.server")]);
    return { now: await loadLiveNow(await getSql()), unavailable: null };
  } catch (error) {
    return { now: null, unavailable: plainUnavailable(error, "The database did not answer.", "live-now.functions.ts") };
  }
});
