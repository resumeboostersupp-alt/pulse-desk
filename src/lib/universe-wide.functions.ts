import { createServerFn } from "@tanstack/react-start";
import type { WidePage } from "@/lib/universe-wide.server";

// Every stock, for the Stocks tab (marketstack3 b): one page of the whole universe, filtered by text, venue, country
// and price, each row with its stored close, the source and the close's age. Store only: no outside request.
export const loadWideDirectory = createServerFn({ method: "POST" })
  .validator((input: { q?: string; venue?: string; country?: string; minPrice?: string | number | null; maxPrice?: string | number | null; page?: number; pageSize?: number } | undefined) => input ?? {})
  .handler(async ({ data }): Promise<WidePage | null> => {
    try {
      const [{ getSql }, u] = await Promise.all([import("@/lib/db"), import("@/lib/universe-wide.server")]);
      return await u.wideDirectory(await getSql(), data);
    } catch {
      return null;
    }
  });
