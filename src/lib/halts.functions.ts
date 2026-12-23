import { createServerFn } from "@tanstack/react-start";
import type { HaltsBoard } from "@/lib/halts.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { HaltsBoard, HaltRow } from "@/lib/halts.server";

/** Trading halts: the day's halts from Nasdaq Trader's public feed as stored by the collector. No database: the reason. */
export type HaltsLoad = { board: HaltsBoard; unavailable: null } | { board: null; unavailable: string };

export const loadHaltsBoard = createServerFn({ method: "GET" }).handler(async (): Promise<HaltsLoad> => {
  try {
    const { loadHalts } = await import("@/lib/halts.server");
    return { board: await loadHalts(), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "halts.functions.ts") };
  }
});

/** Plain-words halt notes for a few symbols (a pick card): symbol -> note, or null when none is stored. */
export const loadHaltNotes = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const list = typeof input === "object" && input && "symbols" in input && Array.isArray((input as { symbols: unknown }).symbols) ? (input as { symbols: unknown[] }).symbols : [];
    return { symbols: list.map((s) => String(s)).slice(0, 200) };
  })
  .handler(async ({ data }): Promise<Record<string, string | null>> => {
    try {
      const { notesFor } = await import("@/lib/halts.server");
      return await notesFor(data.symbols);
    } catch {
      return {};
    }
  });
