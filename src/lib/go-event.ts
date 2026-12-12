/**
 * One way for any part of the site to link to a page and a place in it (UI/UX round 4, 2026-12-08): a test name to
 * its entry on the Model tab, a source name to its Sources row, a ticker to its market page. The link carries a real
 * address (so it opens in a new tab and can be copied) and, on a plain click, asks the desk to open it in place.
 */
import type { Tab } from "./nav.ts";
import { sourceAnchor, testAnchor } from "./palette.ts";

export const GO_EVENT = "pulse-desk-go";
/** Sent while the site looks for an element id it was asked to open, so a page that shows only part of a list (the changelog) can show more. */
export const WANT_EVENT = "pulse-desk-want";
export type GoDetail = { tab: Tab; anchor?: string; section?: string; /** A sub-tab of the page (nav2). */ view?: string; market?: { id: string; symbol: string; name: string; kind: "equity" | "crypto" | "futures" | "fx" } };

/** The address a link shows: the page, the market and the place. */
export function hrefOf(d: GoDetail): string {
  const p = new URLSearchParams();
  if (d.tab !== "today") p.set("tab", d.tab);
  if (d.market) {
    p.set("s", d.market.id);
    p.set("k", d.market.kind);
    if (d.market.symbol !== d.market.id) p.set("sym", d.market.symbol);
    if (d.market.name && d.market.name !== d.market.id) p.set("n", d.market.name);
  }
  if (d.view) p.set("v", d.view);
  const q = p.toString();
  return `/${q ? `?${q}` : ""}${d.anchor ? `#${d.anchor}` : ""}`;
}

export function goTo(d: GoDetail) {
  window.dispatchEvent(new CustomEvent<GoDetail>(GO_EVENT, { detail: d }));
}

export const testLink = (registerId: string): GoDetail => ({ tab: "model", anchor: testAnchor(registerId) });
export const sourceLink = (name: string): GoDetail => ({ tab: "sources", anchor: sourceAnchor(name) });
export const marketLink = (symbol: string, name?: string | null, kind: "equity" | "crypto" | "futures" | "fx" = "equity"): GoDetail => ({
  tab: "markets",
  market: { id: kind === "crypto" && !symbol.includes("-") ? `${symbol}-USD` : symbol, symbol: symbol.replace(/-USD$/, ""), name: name || symbol, kind },
});
