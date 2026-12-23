import { createServerFn } from "@tanstack/react-start";
import type { ShortInterestLoad } from "@/lib/short-interest.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ShortInterestLoad } from "@/lib/short-interest.server";
export type { Reading, SiBoard } from "@/lib/short-interest";

/**
 * FINRA short interest for the site's stocks, from the database: the newest fully read settlement date, the stocks with
 * the most days of trading needed to buy back the shares sold short, and the biggest rises. No database on this host:
 * the reason is returned.
 */
export type ShortInterestResult = ({ load: ShortInterestLoad; unavailable: null } | { load: null; unavailable: string });

export const loadShortInterestBoard = createServerFn({ method: "GET" }).handler(async (): Promise<ShortInterestResult> => {
  try {
    const { loadShortInterest } = await import("@/lib/short-interest.server");
    return { load: await loadShortInterest(), unavailable: null };
  } catch (error) {
    return { load: null, unavailable: plainUnavailable(error, "The database did not answer.", "short-interest.functions.ts") };
  }
});

const MAX_SYMBOLS = 200;

/** symbol -> one plain-words paragraph, for cards that show a stock (a pick card). Unknown symbols are left out. */
export const loadShortInterestNotes = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({
    symbols: (Array.isArray(input?.symbols) ? input.symbols : [])
      .filter((s): s is string => typeof s === "string" && /^[A-Za-z][A-Za-z0-9.\-/]{0,9}$/.test(s))
      .slice(0, MAX_SYMBOLS),
  }))
  .handler(async ({ data }): Promise<Record<string, string>> => {
    try {
      const { notesFor } = await import("@/lib/short-interest.server");
      return await notesFor(data.symbols);
    } catch {
      return {};
    }
  });
