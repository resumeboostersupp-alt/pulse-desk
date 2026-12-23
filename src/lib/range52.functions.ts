// tabs24: the stored 52-week place for the rows a page shows (Undervalued), one query per page (range52.server.ts).
import { createServerFn } from "@tanstack/react-start";
import type { Range52 } from "@/lib/range52";
import { plainUnavailable } from "./plain-unavailable.ts";

export type Range52For = { places: Record<string, Range52> } | { unavailable: string };

/** The most symbols one read takes (a page's rows). */
export const RANGE52_READ_MAX = 140;

export const loadRange52 = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).toUpperCase().slice(0, 12)).slice(0, RANGE52_READ_MAX) }))
  .handler(async ({ data }): Promise<Range52For> => {
    try {
      const [{ getSql }, { readRange52 }] = await Promise.all([import("@/lib/db"), import("@/lib/range52.server")]);
      return { places: await readRange52(await getSql(), data.symbols) };
    } catch (error) {
      return { unavailable: plainUnavailable(error, "The database did not answer.", "range52.functions.ts") };
    }
  });
