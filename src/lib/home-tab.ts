// ux2 B3 (brief: "a saved default tab"): the page the desk opens on when the address names none, kept in this browser.
// Pure: the stored value is checked against the real page ids (an old or renamed id is followed, a page that is gone
// is ignored), and a market page is never a start page (it needs a market).
import { resolveTab, type Tab } from "./nav.ts";

export const HOME_KEY = "pulse-desk-home";
export const HOME_EVENT = "pulse-desk-home";

export function homeTabOf(raw: string | null | undefined): Tab | null {
  const route = resolveTab(raw ?? null);
  if (route.kind !== "page" || route.tab === "today" || route.tab === "markets") return null;
  return route.tab;
}

/** Whether `tab` can be a start page (Today is the default; a market page needs a market). */
export const canBeHome = (tab: Tab): boolean => tab !== "markets";
