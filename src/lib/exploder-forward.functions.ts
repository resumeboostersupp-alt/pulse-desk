import { createServerFn } from "@tanstack/react-start";
import type { ExploderForwardBoard } from "@/lib/exploder-forward.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ExploderForwardBoard, ExploderForwardPick } from "@/lib/exploder-forward.server";

/**
 * The exploder score's forward test (register 2026-12-02-exploder-score-forward): the latest
 * week's pick list with close and score, weeks written, skipped and graded, the stored tally
 * and where the weekly read stands. Every figure comes from rows the collector and grader wrote
 * (src/lib/exploder-forward.server.ts). No database on this host: the reason is returned.
 */
export type ExploderForwardLoad = { board: ExploderForwardBoard; unavailable: null } | { board: null; unavailable: string };

export const loadExploderForwardBoard = createServerFn({ method: "GET" }).handler(async (): Promise<ExploderForwardLoad> => {
  try {
    const { loadExploderForward } = await import("@/lib/exploder-forward.server");
    return { board: await loadExploderForward(), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "exploder-forward.functions.ts") };
  }
});
