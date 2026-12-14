// Paging for the Futures and Currencies "in context" panels (speed round 2026-12-07). The server reads at most 80
// markets a request, and the panels used to send only the first 80 of the price list, so 159 of the 239 currency pairs
// never reached the panel. Now the list is cut into pages of PAGE markets, each read with its own request; the first
// page loads with the tab and "Show more" asks for the next. Futures go in their group order, so a page ends a group
// before it starts the next. Pure; safe in the browser.
import { FUTURES_GROUP_ORDER, futuresGroup } from "./tab-extras.ts";

/** Markets per request (the server's own cap is 80). */
export const EXTRA_PAGE = 60;

export type PageItem = { id: string; symbol: string; name: string; feed: string };

/** Futures in their group order (the table's order), board order kept inside a group; currencies as listed. */
export function orderForPaging<T extends PageItem>(items: readonly T[], kind: "futures" | "fx"): T[] {
  if (kind === "fx") return [...items];
  const rank = (f: string) => {
    const i = FUTURES_GROUP_ORDER.indexOf(futuresGroup(f));
    return i < 0 ? FUTURES_GROUP_ORDER.length : i;
  };
  return items.map((it, i) => ({ it, i, g: rank(it.feed) })).sort((a, b) => a.g - b.g || a.i - b.i).map((x) => x.it);
}

/** The list cut into pages of `size`; every item is in exactly one page. */
export function pagesOf<T>(items: readonly T[], size: number = EXTRA_PAGE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

type SectionLike = { rows: unknown[]; pricesAt: string | null; cotAt: string | null; missing: string[] };

/**
 * The pages read so far as one section: rows in page order, the oldest read time of each kind (as one request reports
 * its oldest), every missing market. Fields other than these (rates, yields, the VIX) come from the first page read.
 */
export function mergePages<T extends SectionLike>(parts: ReadonlyArray<T | null | undefined>): T | null {
  const got = parts.filter((p): p is T => p != null);
  if (!got.length) return null;
  const oldest = (xs: Array<string | null>) => {
    const ok = xs.filter((x): x is string => !!x).sort();
    return ok.length ? ok[0] : null;
  };
  return {
    ...got[0],
    rows: got.flatMap((p) => p.rows),
    pricesAt: oldest(got.map((p) => p.pricesAt)),
    cotAt: oldest(got.map((p) => p.cotAt)),
    missing: got.flatMap((p) => p.missing),
  };
}

/** "Showing 60 of 239 pairs", and how many the next press adds. */
export function pageWords(shown: number, total: number, noun: string): { line: string; next: number } {
  const next = Math.min(EXTRA_PAGE, Math.max(0, total - shown));
  return { line: shown >= total ? `All ${total} ${noun} shown.` : `Showing ${shown} of ${total} ${noun}.`, next };
}

/** How soon a page is asked again when its answer named a part still being read (tabs7), instead of the usual minutes. */
export const LATE_RETRY_MS = 20_000;
/** At most this many quick re-asks for one page; after that the usual re-read every few minutes takes over. */
export const LATE_RETRIES = 3;
/** The wait before asking a page again because part of it came late, or null when nothing was late or the tries are spent. */
export function lateRetryMs(answer: { late?: readonly string[] } | null | undefined, tries: number): number | null {
  return answer?.late?.length && tries < LATE_RETRIES ? LATE_RETRY_MS : null;
}
