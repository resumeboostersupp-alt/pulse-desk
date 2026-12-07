import { createServerFn } from "@tanstack/react-start";
import type { StripView, TiltsView } from "@/lib/backdrop.server";

export type { StripView, TiltsView } from "@/lib/backdrop.server";
export type { BackdropItem } from "@/lib/backdrop";
export type { TiltRow } from "@/lib/factor-tilt";

/** The "Backdrop today" strip on the picker pages: kept copies only, no outside request. Null when the store could not be read. */
export const loadBackdropStripView = createServerFn({ method: "GET" }).handler(async (): Promise<StripView | null> => {
  try {
    return await (await import("@/lib/backdrop.server")).loadBackdropStrip();
  } catch {
    return null;
  }
});

/** The kept factor tilts for a list of stocks (the row chips). Context only; null when the store could not be read. */
export const loadFactorTiltsView = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({
    symbols: (Array.isArray(input?.symbols) ? input.symbols : []).slice(0, 400).map((s) => String(s ?? "").toUpperCase().slice(0, 12)),
  }))
  .handler(async ({ data }): Promise<TiltsView | null> => {
    try {
      return await (await import("@/lib/backdrop.server")).readTilts(data.symbols);
    } catch {
      return null;
    }
  });
