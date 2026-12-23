import { createServerFn } from "@tanstack/react-start";
import type { V2View } from "@/lib/explosive-v2.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { V2Card, V2StripRow, V2View } from "@/lib/explosive-v2.server";

/**
 * explosive-v2's latest weekly list, its forward tally and the "last 30 days" strip (register
 * 2026-12-07-explosive-v2-forward): a few database reads per page view, nothing computed from outside hosts.
 */
export type ExplosiveV2Load = { view: V2View; unavailable: null } | { view: null; unavailable: string };

export const loadExplosiveV2View = createServerFn({ method: "GET" }).handler(async (): Promise<ExplosiveV2Load> => {
  try {
    const { loadExplosiveV2 } = await import("@/lib/explosive-v2.server");
    return { view: await loadExplosiveV2(), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "explosive-v2.functions.ts") };
  }
});
