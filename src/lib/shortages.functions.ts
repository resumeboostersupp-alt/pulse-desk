import { createServerFn } from "@tanstack/react-start";
import type { ShortagesView } from "@/lib/shortages.server";

export type { ShortagesView, MineralDepth } from "@/lib/shortages.server";

/** Kept per server instance for two minutes; two visitors at once share one read. */
const KEEP_MS = 2 * 60_000;
let kept: { at: number; value: Promise<ShortagesView> } | null = null;

/** The Commodities tab's Potential shortages section, from kept copies only. Null when the store could not be read. */
export const loadShortagesFn = createServerFn({ method: "GET" }).handler(async (): Promise<ShortagesView | null> => {
  try {
    const now = Date.now();
    if (!kept || now - kept.at >= KEEP_MS) {
      const value = import("@/lib/shortages.server").then((m) => m.loadShortagesView(undefined, now));
      kept = { at: now, value };
      value.catch(() => {
        kept = null;
      });
    }
    return await kept.value;
  } catch {
    return null;
  }
});

export type { CompaniesView, ExposureView, GroupView, CompanyRow } from "@/lib/commodity-companies.server";
import type { CompaniesView, ExposureView } from "@/lib/commodity-companies.server";

let keptCompanies: { at: number; value: Promise<CompaniesView> } | null = null;

/** Who has moved with each commodity (stage B), from kept copies only. Null when the store could not be read. */
export const loadCommodityCompaniesFn = createServerFn({ method: "GET" }).handler(async (): Promise<CompaniesView | null> => {
  try {
    const now = Date.now();
    if (!keptCompanies || now - keptCompanies.at >= KEEP_MS) {
      const value = import("@/lib/commodity-companies.server").then((m) => m.loadCompaniesView(undefined, now));
      keptCompanies = { at: now, value };
      value.catch(() => {
        keptCompanies = null;
      });
    }
    return await keptCompanies.value;
  } catch {
    return null;
  }
});

/** A company page's "Exposed to" lines: the commodities a ticker is listed under, with how its shares have moved. */
export const loadExposureFn = createServerFn({ method: "GET" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 20) }))
  .handler(async ({ data }): Promise<ExposureView | null> => {
    try {
      return await (await import("@/lib/commodity-companies.server")).loadExposureView(data.symbol);
    } catch {
      return null;
    }
  });
