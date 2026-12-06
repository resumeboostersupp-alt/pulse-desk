import { createServerFn } from "@tanstack/react-start";
import type { MacroView } from "@/lib/macro-markets.server";

export type { MacroView, PolicyRateView } from "@/lib/macro-markets.server";

/** The Futures and Currencies tabs' 2026-12-07 sections: positioning, curves, the Treasury curve and policy rates. Null when nothing could be read. */
export const loadMacroView = createServerFn({ method: "GET" }).handler(async (): Promise<MacroView | null> => {
  try {
    return await (await import("@/lib/macro-markets.server")).loadMacroShared();
  } catch {
    return null;
  }
});
