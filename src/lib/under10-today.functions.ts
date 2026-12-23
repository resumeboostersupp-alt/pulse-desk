import { createServerFn } from "@tanstack/react-start";
import type { U10Today } from "@/lib/under10-today";
import { plainUnavailable } from "./plain-unavailable.ts";

/**
 * Under $10 "Today's 10" (u10explode2): the session's arm B flags with each name's risk facts from the stored wide list
 * and setup view. Three small database reads per page view; no outside host is asked.
 */
export type U10TodayLoad = { view: U10Today | null; unavailable: string | null };

export const loadUnder10Today = createServerFn({ method: "GET" }).handler(async (): Promise<U10TodayLoad> => {
  try {
    const [{ getSql }, { readUnder10Today }] = await Promise.all([import("@/lib/db"), import("@/lib/under10-today.server")]);
    return { view: await readUnder10Today(await getSql()), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "under10-today.functions.ts") };
  }
});
