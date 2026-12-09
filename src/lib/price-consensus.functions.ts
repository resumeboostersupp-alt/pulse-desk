import { createServerFn } from "@tanstack/react-start";
import type { PriceCheckView } from "@/lib/price-consensus.server";

export type { PriceCheckView } from "@/lib/price-consensus.server";

/** Every source's own latest print for one stock or coin (price-consensus.server.ts). Null when the market is not checked or nothing answered. */
export const loadPriceCheck = createServerFn({ method: "POST" })
  .validator((input: { id: string; kind: string }) => ({ id: String(input?.id ?? "").trim().slice(0, 16), kind: String(input?.kind ?? "").slice(0, 12) }))
  .handler(async ({ data }): Promise<PriceCheckView | null> => {
    try {
      const { readPriceCheck } = await import("@/lib/price-consensus.server");
      return await readPriceCheck(data.id, data.kind);
    } catch {
      return null;
    }
  });
