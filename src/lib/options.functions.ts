import { createServerFn } from "@tanstack/react-start";
import type { OptionsBoard } from "@/lib/options-activity.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { OptionsBoard, BoardRow, BoardCache } from "@/lib/options-activity.server";

/** The Options page: the latest OCC day's unusual and most active stocks, a few delayed chains and the forward tally. */
export type OptionsLoad = { board: OptionsBoard; unavailable: null } | { board: null; unavailable: string };

export const loadOptions = createServerFn({ method: "GET" }).handler(async (): Promise<OptionsLoad> => {
  try {
    const { loadOptionsBoard } = await import("@/lib/options-activity.server");
    return { board: await loadOptionsBoard(), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "options.functions.ts") };
  }
});

/**
 * Read-only probe for the owner: one read of one symbol's Cboe delayed chain, returning key names only, to check the
 * shape parseCboeChain expects. It honours (and records) a refusal like the collector.
 */
export const probeCboeOptions = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const s = typeof input === "object" && input && "symbol" in input ? String((input as { symbol: unknown }).symbol) : "AAPL";
    return { symbol: s.trim().toUpperCase().slice(0, 5) };
  })
  .handler(async ({ data }) => {
    const { probeCboeShape } = await import("@/lib/options-activity.server");
    return probeCboeShape(data.symbol);
  });
