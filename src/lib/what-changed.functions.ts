import { createServerFn } from "@tanstack/react-start";
import type { WhatChanged } from "@/lib/what-changed";

export type { WhatChanged } from "@/lib/what-changed";

/** "What changed" on Today: differences between stored snapshots only (10-minute memory cache on the server). */
export const loadWhatChanged = createServerFn({ method: "GET" }).handler(async (): Promise<{ changed: WhatChanged | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { whatChanged }] = await Promise.all([import("@/lib/db"), import("@/lib/what-changed.server")]);
    return { changed: await whatChanged(await getSql()), unavailable: null };
  } catch (error) {
    return { changed: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
