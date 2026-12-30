import { createServerFn } from "@tanstack/react-start";
import type { BesideRises } from "@/lib/rise/beside.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type BesideLoad = { rises: BesideRises | null; unavailable: string | null };

/** One stock's big one-day rises and what was found beside each (rise7), from the site's own store. No outside source is asked. */
export const loadBesideRises = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<BesideLoad> => {
    try {
      const [{ getSql }, { besideRises }] = await Promise.all([import("@/lib/db"), import("@/lib/rise/beside.server")]);
      return { rises: await besideRises(await getSql(), data.symbol), unavailable: null };
    } catch (error) {
      return { rises: null, unavailable: plainUnavailable(error, "The database did not answer.", "rise-beside.functions.ts") };
    }
  });
