import { createServerFn } from "@tanstack/react-start";
import type { Sweep3Economy } from "@/lib/sweep3.server";

export type { Sweep3Economy, FdicBanks } from "@/lib/sweep3.server";

/** Economy tab: FDIC bank failures and the banking industry's quarterly totals. Null when it could not be read at all. */
export const loadSweep3EconomyView = createServerFn({ method: "GET" }).handler(async (): Promise<Sweep3Economy | null> => {
  try {
    return await (await import("@/lib/sweep3.server")).loadSweep3Economy();
  } catch {
    return null;
  }
});
