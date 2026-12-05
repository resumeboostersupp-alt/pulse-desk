import { createServerFn } from "@tanstack/react-start";
import type { HoldingsExtra } from "@/lib/holdings-extra.server";

export type { HoldingsExtra, HoldingExtra } from "@/lib/holdings-extra.server";

/** The site's stored facts on a visitor's holdings, one batch. Reads the site's own store only. */
export const loadHoldingsExtra = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s ?? "")).slice(0, 60) }))
  .handler(async ({ data }): Promise<HoldingsExtra> => (await import("@/lib/holdings-extra.server")).loadHoldingsExtra(data.symbols));
