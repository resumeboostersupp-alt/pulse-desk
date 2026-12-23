// tabs23: the stored next earnings date for the rows a page shows (Undervalued, Under $10, Dividends), one query per
// page, from the dates the site already keeps (kv catalysts:<SYMBOL>; next-earnings.server.ts). No new source.
import { createServerFn } from "@tanstack/react-start";
import type { NextEarnings } from "@/lib/next-earnings";
import { plainUnavailable } from "./plain-unavailable.ts";

export type EarningsFor = { today: string; earnings: Record<string, NextEarnings> } | { unavailable: string };

/** The most symbols one read takes (a page's rows). */
export const EARNINGS_READ_MAX = 140;

export const loadNextEarnings = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).toUpperCase().slice(0, 12)).slice(0, EARNINGS_READ_MAX) }))
  .handler(async ({ data }): Promise<EarningsFor> => {
    try {
      const [{ getSql }, { readNextEarnings }, { newYorkNow }] = await Promise.all([import("@/lib/db"), import("@/lib/next-earnings.server"), import("@/lib/nyse-calendar")]);
      const today = newYorkNow(Date.now()).day;
      return { today, earnings: await readNextEarnings(await getSql(), data.symbols, today) };
    } catch (error) {
      return { unavailable: plainUnavailable(error, "The database did not answer.", "next-earnings.functions.ts") };
    }
  });
