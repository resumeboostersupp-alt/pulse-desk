import { createServerFn } from "@tanstack/react-start";
import type { InsiderView } from "@/lib/insider-filings.server";

export type { InsiderView } from "@/lib/insider-filings.server";

/** One company's newest insider filings (SEC Form 4). Display only; null when it could not be read. */
export const loadInsiderFilingsView = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().slice(0, 12) }))
  .handler(async ({ data }): Promise<InsiderView | null> => {
    try {
      const { loadInsiderFilings } = await import("@/lib/insider-filings.server");
      return await loadInsiderFilings(data.symbol);
    } catch {
      return null;
    }
  });
