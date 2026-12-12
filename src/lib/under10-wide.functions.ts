import { createServerFn } from "@tanstack/react-start";
import type { WideView } from "@/lib/under10-wide";

export type { WideRow, WideView } from "@/lib/under10-wide";

/**
 * "All stocks under $10": every US common stock and ADR whose last close is under $10 (and those that rose above it in
 * the last 20 sessions), one row each, from the site's own store. A separate, wider list than the tab's tested lists:
 * nothing here feeds a registered list or its record. `unavailable` carries the reason when the store did not answer.
 */
export type WideLoad = { view: WideView | null; unavailable: string | null };

export const loadUnder10Wide = createServerFn({ method: "GET" }).handler(async (): Promise<WideLoad> => {
  try {
    const { loadWideView } = await import("@/lib/under10-wide.server");
    return { view: await loadWideView(), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: error instanceof Error ? error.message.slice(0, 160) : "The database did not answer." };
  }
});
