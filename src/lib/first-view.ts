// tabs21: the sub-tab a page draws on its first paint, on the server and in the browser alike.
import { ALL_VIEW, resolveView, viewsOf } from "./page-views.ts";
import type { Tab } from "./nav.ts";

/**
 * A valid ?v= from the address, else the tab's default. Memory and old #anchors are read after hydration, as before.
 * The first paint used to be the default always, and the effect swapped in the asked sub-tab at hydration: on Stocks ›
 * Catalysts the 79,722 px price table was painted and then hidden (0.68-0.76 of layout shift on the wide Stocks
 * sub-tabs, live check of 3b3698d7).
 */
export function firstView(tab: Tab, fromAddress: string | null | undefined): string {
  const def = viewsOf(tab);
  if (!def) return ALL_VIEW;
  return fromAddress ? resolveView(tab, fromAddress, null) : def.fallback;
}
