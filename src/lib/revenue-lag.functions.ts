import { createServerFn } from "@tanstack/react-start";
import type { RevenueLagView } from "@/lib/revenue-lag.server";

export type { RevenueLagView, LagRow } from "@/lib/revenue-lag.server";

/**
 * "Revenue jumped, price did not": every company read, flagged or not. Null when it could not be read. `stored`
 * (tabs39): the copy the site already keeps, with no SEC or price request, so the page draws at once.
 */
export const loadRevenueLagView = createServerFn({ method: "GET" })
  .validator((input?: { stored?: boolean }) => ({ stored: input?.stored === true }))
  .handler(async ({ data }): Promise<RevenueLagView | null> => {
    try {
      const { loadRevenueLag } = await import("@/lib/revenue-lag.server");
      return await loadRevenueLag(Date.now(), { storedOnly: data.stored });
    } catch {
      return null;
    }
  });
