import { createServerFn } from "@tanstack/react-start";
import type { PastFalls } from "@/lib/rise/in-falls.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type PastFallsLoad = { falls: PastFalls | null; unavailable: string | null };

/** What one stock did in past market falls (rise5), from the site's own store. No outside source is asked. */
export const loadPastFalls = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<PastFallsLoad> => {
    try {
      const [{ getSql }, { pastFalls }] = await Promise.all([import("@/lib/db"), import("@/lib/rise/in-falls.server")]);
      return { falls: await pastFalls(await getSql(), data.symbol), unavailable: null };
    } catch (error) {
      return { falls: null, unavailable: plainUnavailable(error, "The database did not answer.", "past-falls.functions.ts") };
    }
  });
