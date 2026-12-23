import { createServerFn } from "@tanstack/react-start";
import type { WhatChanged } from "@/lib/what-changed";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { WhatChanged } from "@/lib/what-changed";

/** "What changed" on Today: differences between stored snapshots only (10-minute memory cache on the server). */
export const loadWhatChanged = createServerFn({ method: "GET" }).handler(async (): Promise<{ changed: WhatChanged | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { whatChanged }] = await Promise.all([import("@/lib/db"), import("@/lib/what-changed.server")]);
    return { changed: await whatChanged(await getSql()), unavailable: null };
  } catch (error) {
    return { changed: null, unavailable: plainUnavailable(error, "The database did not answer.", "what-changed.functions.ts") };
  }
});

/**
 * tabs28: the same differences since the visitor's last look at Today. The browser keeps the time and the starred list;
 * both come with the request (in its body, not its address), pick the stored rows to compare and are not kept.
 */
export const loadChangedSince = createServerFn({ method: "POST" })
  .validator((input: { since: number; symbols?: string[] }) => ({
    since: typeof input?.since === "number" && Number.isFinite(input.since) ? input.since : 0,
    symbols: Array.isArray(input?.symbols) ? input.symbols.map(String).filter((s) => /^[A-Za-z0-9.^=-]{1,16}$/.test(s)).slice(0, 60) : [],
  }))
  .handler(async ({ data }): Promise<{ changed: WhatChanged | null; unavailable: string | null }> => {
    const now = Date.now();
    if (!(data.since > 0) || data.since > now) return { changed: null, unavailable: "no earlier look was given" };
    try {
      const [{ getSql }, { changedSince }] = await Promise.all([import("@/lib/db"), import("@/lib/what-changed.server")]);
      return { changed: await changedSince(await getSql(), data.since, data.symbols, now), unavailable: null };
    } catch (error) {
      return { changed: null, unavailable: plainUnavailable(error, "The database did not answer.", "what-changed.functions.ts") };
    }
  });
