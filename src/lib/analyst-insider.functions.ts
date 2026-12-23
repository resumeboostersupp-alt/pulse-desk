import { createServerFn } from "@tanstack/react-start";
import type { AnalystInsiderBoard } from "@/lib/analyst-insider.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { AnalystInsiderBoard, AnalystInsiderRow } from "@/lib/analyst-insider.server";

/**
 * Analysts' forecast changes and insiders' trades for the stocks the site lists, from the daily snapshots the
 * collector stores (src/lib/analyst-insider.server.ts). Never reads Nasdaq itself. No database on this host: the
 * reason is returned.
 */
export type AnalystInsiderLoad = { board: AnalystInsiderBoard; unavailable: null } | { board: null; unavailable: string };

export const loadAnalystInsiderBoard = createServerFn({ method: "GET" }).handler(async (): Promise<AnalystInsiderLoad> => {
  try {
    const { loadAnalystInsider } = await import("@/lib/analyst-insider.server");
    return { board: await loadAnalystInsider(), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "analyst-insider.functions.ts") };
  }
});

/** A plain-words note per symbol (null when none is stored), for a pick card or any page showing a stock. */
export const loadAnalystInsiderNotes = createServerFn({ method: "GET" })
  .validator((input: { symbols: string[] }) => ({ symbols: Array.isArray(input?.symbols) ? input.symbols.map(String).slice(0, 200) : [] }))
  .handler(async ({ data }): Promise<Record<string, string | null>> => {
    try {
      const { notesFor } = await import("@/lib/analyst-insider.server");
      return await notesFor(data.symbols);
    } catch {
      return Object.fromEntries(data.symbols.map((s) => [s.toUpperCase(), null]));
    }
  });
