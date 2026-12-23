import { createServerFn } from "@tanstack/react-start";
import type { ChainLoad } from "@/lib/options-chain.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ChainLoad, ChainView } from "@/lib/options-chain.server";

/** One stock's option chain for one expiry, from Alpaca's indicative feed through the server (the keys stay there). */
export const loadOptionChain = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const o = input && typeof input === "object" ? (input as { symbol?: unknown; expiry?: unknown }) : {};
    const expiry = typeof o.expiry === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.expiry) ? o.expiry : null;
    return { symbol: String(o.symbol ?? "SPY").slice(0, 8), expiry };
  })
  .handler(async ({ data }): Promise<ChainLoad> => {
    try {
      const { loadChainView } = await import("@/lib/options-chain.server");
      return await loadChainView(data.symbol, data.expiry);
    } catch (error) {
      return { view: null, unavailable: plainUnavailable(error, "The chain could not be read.", "options-chain.functions.ts") };
    }
  });
