import { createServerFn } from "@tanstack/react-start";
import type { E4Tally, E4View } from "@/lib/explosive4";
import { plainUnavailable } from "./plain-unavailable.ts";

/**
 * Explosive round 4's "Most likely to move big" lists: one kv read per page view, precomputed by the collector step
 * "explosive4" from what other readers stored. No outside host is asked on a page view.
 */
export type E4Load = { view: E4View | null; tally: E4Tally | null; unavailable: string | null };

export const loadExplosive4 = createServerFn({ method: "GET" }).handler(async (): Promise<E4Load> => {
  try {
    const [{ getSql }, { readE4 }] = await Promise.all([import("@/lib/db"), import("@/lib/explosive4.server")]);
    return { ...(await readE4(await getSql())), unavailable: null };
  } catch (error) {
    return { view: null, tally: null, unavailable: plainUnavailable(error, "The database did not answer.", "explosive4.functions.ts") };
  }
});
