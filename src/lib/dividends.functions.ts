import { createServerFn } from "@tanstack/react-start";
import type { DivView } from "@/lib/dividends";
import type { DividendDetail } from "@/lib/dividends.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { DivRow, DivView } from "@/lib/dividends";
export type { DividendDetail } from "@/lib/dividends.server";

/**
 * The Dividends tab's table: every listing with a stored close that paid a dividend in the last two years, one row
 * each, from the site's own store (no host is contacted). `unavailable` carries the reason when the store did not answer.
 */
export type DividendsLoad = { view: DivView | null; unavailable: string | null };

export const loadDividends = createServerFn({ method: "GET" }).handler(async (): Promise<DividendsLoad> => {
  try {
    const { loadDividendsView } = await import("@/lib/dividends.server");
    return { view: await loadDividendsView(), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "dividends.functions.ts") };
  }
});

/** One listing's stored payments, worked figures and (through its own gate) Marketstack's dividend rows. Store only. */
export const loadDividendDetail = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 20) }))
  .handler(async ({ data }): Promise<DividendDetail | null> => {
    try {
      return await (await import("@/lib/dividends.server")).loadDividendDetail(data.symbol);
    } catch {
      return null;
    }
  });
