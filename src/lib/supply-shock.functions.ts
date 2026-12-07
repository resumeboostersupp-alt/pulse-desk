import { createServerFn } from "@tanstack/react-start";
import type { SupplyShockView } from "@/lib/supply-shock.server";

export type { SupplyShockView, PhysicalLine } from "@/lib/supply-shock.server";

/** Kept per server instance for two minutes; two visitors at once share one read. */
const KEEP_MS = 2 * 60_000;
let kept: { at: number; value: Promise<SupplyShockView> } | null = null;

/** The Commodities tab's supply-shock watch, from the store only. Null when the store could not be read. */
export const loadSupplyShockFn = createServerFn({ method: "GET" }).handler(async (): Promise<SupplyShockView | null> => {
  try {
    const now = Date.now();
    if (!kept || now - kept.at >= KEEP_MS) {
      const value = import("@/lib/supply-shock.server").then((m) => m.loadSupplyShockView(undefined, now));
      kept = { at: now, value };
      value.catch(() => {
        kept = null;
      });
    }
    return await kept.value;
  } catch {
    return null;
  }
});
