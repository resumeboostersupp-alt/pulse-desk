import { createServerFn } from "@tanstack/react-start";
import type { ExplosiveForwardView } from "@/lib/explosive-forward.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ExplosiveForwardView } from "@/lib/explosive-forward.server";
export type { Tally } from "@/lib/explosive-forward";

/**
 * The forward tallies of the owner's "Explosive Moves" program (register entries 2026-12-06-explosive-*-forward),
 * read from the site's kv store only; no outside host is asked on a page view. No database: the reason is returned.
 */
export type ExplosiveForwardLoad = { view: ExplosiveForwardView; unavailable: null } | { view: null; unavailable: string };

export const loadExplosiveForwardBoard = createServerFn({ method: "GET" }).handler(async (): Promise<ExplosiveForwardLoad> => {
  try {
    const { loadExplosiveForward } = await import("@/lib/explosive-forward.server");
    return { view: await loadExplosiveForward(), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "explosive.functions.ts") };
  }
});
