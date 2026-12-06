import type { BoardLoad } from "@/lib/explosive-board.server";

/** The last saved Explosive board (public/snapshots/explosive.json), shown when the database does not answer. */
export type SavedExplosive = { savedAt: string } & BoardLoad;

let pending: Promise<SavedExplosive | null> | null = null;

/** One read per page view. null when there is no saved copy or it holds no rows. */
export function readSavedExplosive(): Promise<SavedExplosive | null> {
  pending ??= fetch("/snapshots/explosive.json", { cache: "no-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<SavedExplosive>) : null))
    .then((s) => (s && s.board && Array.isArray(s.board.rows) && s.board.rows.length ? s : null))
    .catch(() => null);
  return pending;
}
