import { createServerFn } from "@tanstack/react-start";
import type { Snapshot } from "@/lib/screen-all";
import { plainUnavailable } from "./plain-unavailable.ts";

// The Screener's "every instrument" list: one cached snapshot of the stored fields (screen-all.server.ts). Store reads
// only; live prices are read on the page from the shared stream.

export type ScreenAllLoad = Snapshot | { unavailable: string };

export const loadScreenAll = createServerFn({ method: "GET" }).handler(async (): Promise<ScreenAllLoad> => {
  try {
    const [{ getSql }, { loadSnapshotFrom }] = await Promise.all([import("@/lib/db"), import("@/lib/screen-all.server")]);
    return await loadSnapshotFrom(await getSql());
  } catch (error) {
    return { unavailable: plainUnavailable(error, "The database did not answer.", "screen-all.functions.ts") };
  }
});

export type SavedOutcomeLoad = { day: string | null; closes: Record<string, number>; all: { avg: number | null; n: number } };

/** A saved screen's members now (newest stored close) and every scanned stock's move over the same span. */
export const loadSavedOutcome = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[]; day: string | null }) => ({
    symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s ?? "").trim().toUpperCase().replace(/[^A-Z0-9.-]/g, "").slice(0, 12)).filter(Boolean).slice(0, 200),
    day: typeof input?.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : null,
  }))
  .handler(async ({ data }): Promise<SavedOutcomeLoad> => {
    try {
      const [{ getSql }, { savedOutcomeFrom }] = await Promise.all([import("@/lib/db"), import("@/lib/screen-all.server")]);
      return await savedOutcomeFrom(await getSql(), data.symbols, data.day);
    } catch {
      return { day: null, closes: {}, all: { avg: null, n: 0 } };
    }
  });
