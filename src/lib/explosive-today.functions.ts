import { createServerFn } from "@tanstack/react-start";
import type { TodayView } from "@/lib/explosive-today";

/**
 * "Today's 10" on the Explosive tab: one kv read per page view, precomputed by the collector step "explosive today"
 * from what other steps stored. No outside host is asked on a page view.
 */
export type TodayLoad = { view: TodayView | null; unavailable: string | null };

export const loadExplosiveToday = createServerFn({ method: "GET" }).handler(async (): Promise<TodayLoad> => {
  try {
    const [{ getSql }, { readExplosiveToday }] = await Promise.all([import("@/lib/db"), import("@/lib/explosive-today.server")]);
    return { view: await readExplosiveToday(await getSql()), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: error instanceof Error ? error.message.slice(0, 160) : "The database did not answer." };
  }
});
