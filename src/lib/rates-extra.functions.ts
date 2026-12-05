import { createServerFn } from "@tanstack/react-start";
import type { RatesExtraView } from "@/lib/rates-extra.server";

export type * from "@/lib/rates-extra.server";

/** Context figures only (untested, used in no score). Null when the gathering itself broke. */
export const loadRatesExtraView = createServerFn({ method: "GET" }).handler(async (): Promise<RatesExtraView | null> => {
  try {
    const { loadRatesExtra } = await import("@/lib/rates-extra.server");
    return await loadRatesExtra(Date.now());
  } catch {
    return null;
  }
});
