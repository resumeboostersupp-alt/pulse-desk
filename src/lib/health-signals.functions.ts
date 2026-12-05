import { createServerFn } from "@tanstack/react-start";
import type { HealthSignals } from "@/lib/health-signals.server";

export type { HealthSignals } from "@/lib/health-signals.server";

/** openFDA approvals and recalls, and CDC wastewater. Null when it could not be read. */
export const loadHealthSignalsView = createServerFn({ method: "GET" }).handler(async (): Promise<HealthSignals | null> => {
  try {
    const { loadHealthSignals } = await import("@/lib/health-signals.server");
    return await loadHealthSignals();
  } catch {
    return null;
  }
});
