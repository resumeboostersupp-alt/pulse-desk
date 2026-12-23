import { createServerFn } from "@tanstack/react-start";
import type { BoardLoad } from "@/lib/explosive-board.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { BoardLoad, ExplosiveBoard } from "@/lib/explosive-board.server";

/**
 * The "Explosive stocks & assets" board (register 2026-12-08-explosive-board-forward-v2; its first version 2026-12-06-explosive-board-forward is paused): one kv read per page view, the
 * board and its forward tally, both precomputed by the collector. No outside host is asked on a page view. No
 * database: the reason is returned, and the page falls back to the saved copy (public/snapshots/explosive.json).
 */
export type ExplosiveBoardLoad = { load: BoardLoad; unavailable: null } | { load: null; unavailable: string };

export const loadExplosiveBoardView = createServerFn({ method: "GET" }).handler(async (): Promise<ExplosiveBoardLoad> => {
  try {
    const { loadExplosiveBoard } = await import("@/lib/explosive-board.server");
    return { load: await loadExplosiveBoard(), unavailable: null };
  } catch (error) {
    return { load: null, unavailable: plainUnavailable(error, "The database did not answer.", "explosive-board.functions.ts") };
  }
});
