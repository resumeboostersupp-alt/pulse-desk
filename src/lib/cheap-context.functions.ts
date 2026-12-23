import { createServerFn } from "@tanstack/react-start";
import type { CheapContextView } from "@/lib/cheap-context.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { CheapContextView } from "@/lib/cheap-context.server";

/**
 * The "Under $10" page's context: each listed stock's place and run on the lists, the flags still inside their
 * 20 sessions, and facts from outside sources (FINRA short-sale volume, Yahoo chart and splits, SEC filings, company
 * facts and Form 4s, the stored OCC option volume). Read from the site's own store only; the outside reads happen in
 * the collector. Display only: none of it is used by any list, rule, grade or verdict. No database on this host:
 * the reason is returned.
 */
export type ContextLoad = { view: CheapContextView; unavailable: null } | { view: null; unavailable: string };

export const loadCheapContextBoard = createServerFn({ method: "GET" }).handler(async (): Promise<ContextLoad> => {
  try {
    const { loadCheapContext } = await import("@/lib/cheap-context.server");
    return { view: await loadCheapContext(), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "cheap-context.functions.ts") };
  }
});
