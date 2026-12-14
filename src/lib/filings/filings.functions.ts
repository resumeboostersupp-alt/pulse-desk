import { createServerFn } from "@tanstack/react-start";
import type { FilingsView } from "@/lib/filings/view.server";

export type { FilingsView } from "@/lib/filings/view.server";

/** "What the filings say" for one company (store reads only). Null when the store did not answer. */
export const loadFilingsPanel = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<FilingsView | null> => {
    if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(data.symbol)) return null;
    try {
      const [{ getSql }, { filingsView }] = await Promise.all([import("@/lib/db"), import("@/lib/filings/view.server")]);
      return await filingsView(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });

/** Registered filing flags (last 365 days) for list rows. Empty when the store did not answer. */
export const loadFilingFlags = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).trim().toUpperCase().slice(0, 12)).filter((s) => /^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(s)).slice(0, 500) }))
  .handler(async ({ data }): Promise<Record<string, Array<{ arm: string; label: string; filed: string }>>> => {
    try {
      const [{ getSql }, { filingFlags }] = await Promise.all([import("@/lib/db"), import("@/lib/filings/view.server")]);
      return await filingFlags(await getSql(), data.symbols);
    } catch {
      return {};
    }
  });
