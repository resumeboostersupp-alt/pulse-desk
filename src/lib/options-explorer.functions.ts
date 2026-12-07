import { createServerFn } from "@tanstack/react-start";
import type { ExplorerView, PastView } from "@/lib/options-explorer.server";

export type { ExplorerView, PastView, PastPrint } from "@/lib/options-explorer.server";

const symbolOf = (input: unknown) => {
  const o = (input && typeof input === "object" ? input : {}) as { symbol?: unknown };
  return { symbol: String(o.symbol ?? "SPY").trim().toUpperCase().slice(0, 8) };
};

/** One stock's chain explorer: the stored compact chain, or one on-demand read by the options flow reader. Null on failure. */
export const loadOptionsExplorer = createServerFn({ method: "POST" })
  .validator(symbolOf)
  .handler(async ({ data }): Promise<ExplorerView | null> => {
    try {
      const [{ getSql }, { loadExplorer }] = await Promise.all([import("@/lib/db"), import("@/lib/options-explorer.server")]);
      return await loadExplorer(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });

/** Optionable names matching a search (symbol or company name). */
export const searchOptionNames = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ q: String((input as { q?: unknown } | null)?.q ?? "").slice(0, 40) }))
  .handler(async ({ data }): Promise<Array<{ s: string; n: string }>> => {
    try {
      const [{ getSql }, { searchOptionable }] = await Promise.all([import("@/lib/db"), import("@/lib/options-explorer.server")]);
      return await searchOptionable(await getSql(), data.q);
    } catch {
      return [];
    }
  });

/** Archived unusual prints with each stock's raw move 1, 5 and 20 sessions later. */
export const loadUnusualAfter = createServerFn({ method: "GET" }).handler(async (): Promise<PastView | null> => {
  try {
    const [{ getSql }, { loadUnusualPast }] = await Promise.all([import("@/lib/db"), import("@/lib/options-explorer.server")]);
    return await loadUnusualPast(await getSql());
  } catch {
    return null;
  }
});
