// tabs24: the stored 52-week place for the rows a page shows (Undervalued), one query per page (range52.server.ts).
import { createServerFn } from "@tanstack/react-start";
import type { Range52 } from "@/lib/range52";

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
      return { unavailable: error instanceof Error ? error.message.slice(0, 160) : "The database did not answer." };
    }
  });
