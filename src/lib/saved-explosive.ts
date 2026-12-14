import type { BoardLoad } from "@/lib/explosive-board.server";
import { fetchSavedCopy } from "@/lib/saved-copy-fetch";

/** The last saved Explosive board (the database copy, else public/snapshots/explosive.json), shown when the live read does not answer. */
export type SavedExplosive = { savedAt: string } & BoardLoad;

let pending: Promise<SavedExplosive | null> | null = null;

/** One read per page view. null when there is no saved copy or it holds no rows. */
export function readSavedExplosive(): Promise<SavedExplosive | null> {
  pending ??= fetchSavedCopy("explosive", (s): s is SavedExplosive => {
    const c = s as SavedExplosive | null;
    return !!c && typeof c.savedAt === "string" && !!c.board && Array.isArray(c.board.rows) && c.board.rows.length > 0;
  }).catch(() => null);
  return pending;
}
