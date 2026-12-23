import { createServerFn } from "@tanstack/react-start";
import type { CheapBreakoutView } from "@/lib/cheap-breakout.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { CheapBreakoutView, BreakoutRow, RuleWord } from "@/lib/cheap-breakout.server";

/**
 * The "Under $10" breakout checklist: each tracked stock's chart rules, days to cover, 5-day short-sale share and
 * daily bars for the running flags' EXPLODE outcomes. From the site's own store only. Display only: none of it is
 * used by any list, rule, grade or verdict. No database on this host: the reason is returned.
 */
export type BreakoutLoad = { view: CheapBreakoutView; unavailable: null } | { view: null; unavailable: string };

export const loadCheapBreakoutBoard = createServerFn({ method: "GET" }).handler(async (): Promise<BreakoutLoad> => {
  try {
    const { loadCheapBreakout } = await import("@/lib/cheap-breakout.server");
    return { view: await loadCheapBreakout(), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "cheap-breakout.functions.ts") };
  }
});
