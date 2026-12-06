import { createServerFn } from "@tanstack/react-start";
import type { CoinDriversView } from "@/lib/crypto-drivers.server";
import type { StripItem } from "@/lib/coin-drivers";

export type { CoinDriversView, ForwardTally } from "@/lib/crypto-drivers.server";

/** One coin's "What's pushing this coin" panel: kv-kept feeds, so a page view reads each host at most at its cadence. */
export const loadCoinDriversView = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => ({ id: typeof input?.id === "string" && /^[A-Za-z0-9]{2,10}(-USD)?$/i.test(input.id) ? input.id.toUpperCase() : "" }))
  .handler(async ({ data }): Promise<CoinDriversView | null> => {
    if (!data.id) return null;
    try {
      const { loadCoinDrivers } = await import("@/lib/crypto-drivers.server");
      return await loadCoinDrivers(data.id);
    } catch {
      return null;
    }
  });

/** The compact driver strip for every coin from the last daily snapshot (one kv read). */
export const loadCoinDriverStripView = createServerFn({ method: "GET" }).handler(async (): Promise<{ day: string | null; at: string | null; coins: Record<string, StripItem[]> } | null> => {
  try {
    const { loadDriverStrip } = await import("@/lib/crypto-drivers.server");
    return await loadDriverStrip();
  } catch {
    return null;
  }
});
