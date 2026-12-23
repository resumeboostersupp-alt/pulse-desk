import { createServerFn } from "@tanstack/react-start";
import type { GrowthCard } from "@/lib/growth-card.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { GrowthCard } from "@/lib/growth-card.server";

/**
 * One company's growth card (the Under $10 card, for any US stock), from the site's own store: revenue quarters and
 * the "will revenue growth continue?" line, margins, cash, runway, share count, headlines and the latest report's
 * evidence. Never asks an outside source; a company not read yet is queued for the server's next SEC pass.
 * `unavailable` carries the reason when the store did not answer.
 */
export type GrowthCardLoad = { card: GrowthCard | null; unavailable: string | null };

export const loadGrowthCard = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; name?: string | null }) => ({
    symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12),
    name: typeof input?.name === "string" ? input.name.trim().slice(0, 80) : null,
  }))
  .handler(async ({ data }): Promise<GrowthCardLoad> => {
    try {
      const { growthCardFor } = await import("@/lib/growth-card.server");
      return { card: await growthCardFor(data.symbol, { name: data.name }), unavailable: null };
    } catch (error) {
      return { card: null, unavailable: plainUnavailable(error, "The database did not answer.", "growth-card.functions.ts") };
    }
  });
