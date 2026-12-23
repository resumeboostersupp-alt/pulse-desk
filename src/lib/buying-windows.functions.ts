import { createServerFn } from "@tanstack/react-start";
import type { WindowFacts, WindowsStore } from "@/lib/buying-windows.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { WindowFacts, WindowsStore } from "@/lib/buying-windows.server";

/** `why`: the stored figures for the cards' "Why it's here" lines; null when they could not be read at all. */
export type WindowsLoad = { store: WindowsStore | null; unavailable: string | null; why?: WindowFacts | null };

/** The Buying windows tab and the Today block: the collector's "buying windows" row (kv "buying-windows"), one read. */
export const loadBuyingWindowsView = createServerFn({ method: "GET" }).handler(async (): Promise<WindowsLoad> => {
  try {
    const [{ getSql }, { loadBuyingWindows, loadWindowFacts }] = await Promise.all([import("@/lib/db"), import("@/lib/buying-windows.server")]);
    const sql = await getSql();
    const store = await loadBuyingWindows(sql);
    const why = store ? await loadWindowFacts(sql, store).catch(() => null) : null;
    return { store, unavailable: null, why };
  } catch (error) {
    return { store: null, unavailable: plainUnavailable(error, "The database did not answer.", "buying-windows.functions.ts") };
  }
});
