import { createServerFn } from "@tanstack/react-start";
import type { BesideRises } from "@/lib/rise/beside.server";
import type { MovedWith } from "@/lib/rise/moved-words";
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

export type MovedLoad = { moved: MovedWith | null; unavailable: string | null };
/** The stocks that moved with one stock on a day (rise8), from the site's own store. No outside source is asked. */
export const loadMovedWith = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; day?: string | null }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12), day: /^\d{4}-\d{2}-\d{2}$/.test(String(input?.day ?? "")) ? String(input.day) : null }))
  .handler(async ({ data }): Promise<MovedLoad> => {
    try {
      const [{ getSql }, { movedWith }] = await Promise.all([import("@/lib/db"), import("@/lib/rise/movers.server")]);
      return { moved: await movedWith(await getSql(), data.symbol, data.day), unavailable: null };
    } catch (error) {
      return { moved: null, unavailable: plainUnavailable(error, "The database did not answer.", "rise-beside.functions.ts") };
    }
  });
