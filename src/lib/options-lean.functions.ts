import { createServerFn } from "@tanstack/react-start";
import type { OptionsLeanBadges, OptionsLeanView } from "@/lib/options-lean.server";

export type { OptionsLeanBadges, OptionsLeanView } from "@/lib/options-lean.server";
export type { OptionsLean, LeanEvidence } from "@/lib/options-lean";

const cleanSymbol = (s: unknown) => String(s ?? "").trim().toUpperCase().slice(0, 12);

/** One stock's options lean on the latest stored OCC day, against its own 20 sessions, with the tests' status. Display only. */
export const loadOptionsLeanView = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ symbol: cleanSymbol((input as { symbol?: unknown } | null)?.symbol) }))
  .handler(async ({ data }): Promise<OptionsLeanView | null> => {
    try {
      const { loadOptionsLean } = await import("@/lib/options-lean.server");
      return await loadOptionsLean(data.symbol);
    } catch {
      return null;
    }
  });

/** Many stocks' leans at once, for list rows (at most 300 symbols). Display only. */
export const loadOptionsLeanBadgeSet = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input as { symbols?: unknown } | null)?.symbols;
    return { symbols: Array.isArray(raw) ? raw.slice(0, 300).map(cleanSymbol).filter(Boolean) : [] };
  })
  .handler(async ({ data }): Promise<OptionsLeanBadges | null> => {
    try {
      const { loadOptionsLeanBadges } = await import("@/lib/options-lean.server");
      return await loadOptionsLeanBadges(data.symbols);
    } catch {
      return null;
    }
  });
