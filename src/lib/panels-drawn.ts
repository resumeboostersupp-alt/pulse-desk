// uiux3: which of a page's in-page tab panels (ui/page-tabs.tsx) are drawn. The open one (every one on "Everything"),
// the ones already drawn (a panel once drawn stays, so its reads are not asked twice), and all of them once the browser
// is idle after the first paint. Pure, tested in node (uiux3.test.ts).

/** How long the closed panels wait for an idle moment at most, in ms. */
export const PANEL_IDLE_MS = 3_000;

export function panelsDrawn<K extends string>(keys: readonly K[], open: K | "all", before: ReadonlySet<K>, idle: boolean): Set<K> {
  if (idle || open === "all") return new Set(keys);
  return new Set<K>([...before, ...(keys.includes(open as K) ? [open as K] : [])]);
}
