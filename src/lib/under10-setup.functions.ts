import { createServerFn } from "@tanstack/react-start";
import type { SetupView } from "@/lib/under10-setup";
import { plainUnavailable } from "./plain-unavailable.ts";

/**
 * The wide Under $10 list's setup parts, risk facts and forward tally: one kv read per page view, precomputed by the
 * collector step "under10 setup" from what other steps stored. No outside host is asked on a page view.
 */
export type SetupLoad = { view: SetupView | null; unavailable: string | null };

export const loadUnder10Setup = createServerFn({ method: "GET" }).handler(async (): Promise<SetupLoad> => {
  try {
    const [{ getSql }, { readUnder10Setup }] = await Promise.all([import("@/lib/db"), import("@/lib/under10-setup.server")]);
    return { view: await readUnder10Setup(await getSql()), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "under10-setup.functions.ts") };
  }
});
