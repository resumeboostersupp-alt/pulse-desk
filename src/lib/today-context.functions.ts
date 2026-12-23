import { createServerFn } from "@tanstack/react-start";
import type { ContextView } from "@/lib/today-context";
import { plainUnavailable } from "./plain-unavailable.ts";

/** The deals and tightest-Bollinger context for up to 60 symbols (u10explode2). Store only; no outside host. */
export type ContextLoad = { view: ContextView | null; unavailable: string | null };

export const loadTodayContext = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: Array.isArray(input?.symbols) ? input.symbols.slice(0, 60).map((s) => String(s)) : [] }))
  .handler(async ({ data }): Promise<ContextLoad> => {
    try {
      const [{ getSql }, { readTodayContext }] = await Promise.all([import("@/lib/db"), import("@/lib/today-context.server")]);
      return { view: await readTodayContext(await getSql(), data.symbols), unavailable: null };
    } catch (error) {
      return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "today-context.functions.ts") };
    }
  });
