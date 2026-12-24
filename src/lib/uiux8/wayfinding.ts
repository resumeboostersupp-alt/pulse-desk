/**
 * uiux8 (UI/UX round 1 of 30, 2026-12-24): "where am I", said the same way in the breadcrumb and the browser tab.
 *
 * Before, a part of a merged tab was named two ways on one screen: the part row said "Both exchanges" while the
 * breadcrumb and the browser tab said "Kalshi vs Polymarket" (the page's menu name), and a family named like its group
 * read twice ("Economy › Economy › Economic calendar"). Every browser tab began "Pulse Desk · ", so a row of open tabs
 * all read "Pulse Desk · …" and the sub-tab was never in the tab or the history.
 *
 * Pure functions (tested in node: src/lib/uiux8/uiux8.test.ts).
 */
import { familyOf, groupOf, menuIdOf, navItem, type Tab } from "../nav.ts";

export const SITE_NAME = "Pulse Desk";

export type Crumb = { group: string; family: string | null; page: string };

/**
 * The breadcrumb's parts: group › family › page. A part of a merged tab is named as its part row names it; the family
 * is left out when it has the group's name or the page's own name. `market` is the open market's title (market page).
 */
export function crumbOf(tab: Tab, market?: string | null): Crumb {
  const group = groupOf(menuIdOf(tab));
  if (tab === "markets" && market) return { group, family: null, page: market };
  const f = familyOf(tab);
  const part = f?.parts.find((p) => p.tab === tab);
  const page = part?.label ?? navItem(tab)?.label ?? "Today";
  const family = f && f.label !== group && f.label !== page ? f.label : null;
  return { group, family, page };
}

/**
 * The browser tab's title, the most specific name first so a row of tabs and the history tell pages apart:
 * "Opportunities · Both exchanges · Bets · Pulse Desk". The sub-tab leads when one is open ("Everything" is the whole
 * page, so it is left out); a market page leads with its symbol and name.
 */
export function docTitle(tab: Tab, opts: { view?: string | null; market?: string | null } = {}): string {
  if (tab === "today" && !opts.view) return `Today · ${SITE_NAME}`;
  const c = crumbOf(tab, opts.market);
  const view = opts.view && opts.view !== "Everything" && opts.view !== c.page && !(tab === "markets" && opts.market) ? opts.view : null;
  return [view, c.page, c.family, SITE_NAME].filter(Boolean).join(" · ");
}

/**
 * The daily check's word in the header. It sat beside the Health pill and the feeds chip as a bare "2 to fix", next
 * to "Health: 11 red": two counts of different checks with nothing saying which was which. Each chip now names its
 * check. `late` is the check's own age word when the result is old ("Check is 5 days old"), which already names it.
 */
export function dailyChipWord(d: { level: "green" | "amber" | "red" | null; late: string | null; red: number; amber: number; stale: boolean; word: string }): string {
  if (!d.level) return "Daily check";
  if (d.late) return d.late;
  if (d.red) return `Daily check: ${d.red} to fix`;
  if (d.amber) return `Daily check: ${d.amber} to look at`;
  if (d.stale) return "Daily check is late";
  return `Daily check: ${d.word.toLowerCase()}`;
}

/** The Health pill's word on a phone, where the wide chip's "Health: 11 red" has no room: "11 red"; none when green. */
export function healthPhoneWord(level: "green" | "amber" | "red" | null, red: number, amber: number, waiting: number): string | null {
  if (!level || level === "green") return null;
  if (red) return `${red} red`;
  if (amber) return `${amber} amber`;
  return waiting ? `${waiting} waiting` : null;
}
