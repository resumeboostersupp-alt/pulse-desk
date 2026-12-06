import { createServerFn } from "@tanstack/react-start";
import type { LiveTop } from "@/lib/live-top.server";

export type { LiveTop, BetMove } from "@/lib/live-top.server";

/** The Live tab's top blocks from the site's own store. No database: the reason. */
export const loadLiveTopFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ top: LiveTop | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadLiveTop }] = await Promise.all([import("@/lib/db"), import("@/lib/live-top.server")]);
    return { top: await loadLiveTop(await getSql()), unavailable: null };
  } catch (error) {
    return { top: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
