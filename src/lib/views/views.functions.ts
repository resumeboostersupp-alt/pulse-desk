import { createServerFn } from "@tanstack/react-start";
import type { ViewsBoard } from "@/lib/views/board.server";
import { plainUnavailable } from "../plain-unavailable.ts";

export type { ViewsBoard, ViewsRow } from "@/lib/views/board.server";
/** The subjects with most new outside views: the kept row, no outside host. */
export const loadViews = createServerFn({ method: "GET" }).handler(async (): Promise<{ board: Pick<ViewsBoard, "at" | "rows"> | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadViewsBoard }] = await Promise.all([import("@/lib/db"), import("@/lib/views/board.server")]);
    const b = await loadViewsBoard(await getSql());
    return { board: b && { at: b.at, rows: b.rows }, unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "views/views.functions.ts") };
  }
});
