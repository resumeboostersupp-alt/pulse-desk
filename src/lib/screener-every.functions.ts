import { createServerFn } from "@tanstack/react-start";
import type { EveryPage } from "@/lib/screener-every.server";

// The Screener's "Every stock" view (screener2): one page of every US listing with a stored close, filtered and sorted
// on the server (screener_rows). Store only: no outside request.
export const loadEveryStock = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown> | undefined) => (input && typeof input === "object" ? input : {}))
  .handler(async ({ data }): Promise<EveryPage | { unavailable: string }> => {
    try {
      const [{ getSql }, e] = await Promise.all([import("@/lib/db"), import("@/lib/screener-every.server")]);
      return await e.everyStockPage(await getSql(), data);
    } catch (error) {
      return { unavailable: error instanceof Error ? error.message.slice(0, 160) : "The database did not answer." };
    }
  });
