import { createServerFn } from "@tanstack/react-start";
import type { WindowsStore } from "@/lib/buying-windows.server";

export type { WindowsStore } from "@/lib/buying-windows.server";

export type WindowsLoad = { store: WindowsStore | null; unavailable: string | null };

/** The Buying windows tab and the Today block: the collector's "buying windows" row (kv "buying-windows"), one read. */
export const loadBuyingWindowsView = createServerFn({ method: "GET" }).handler(async (): Promise<WindowsLoad> => {
  try {
    const [{ getSql }, { loadBuyingWindows }] = await Promise.all([import("@/lib/db"), import("@/lib/buying-windows.server")]);
    return { store: await loadBuyingWindows(await getSql()), unavailable: null };
  } catch (error) {
    return { store: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
