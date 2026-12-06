import type { CheapBoard } from "@/lib/cheap-forward.server";
import type { GrowthBoard } from "@/lib/cheap-growth.server";

/** The last saved Under $10 lists (public/snapshots/under-10.json), shown when the database does not answer. */
export type SavedUnder10 = { savedAt: string; board: CheapBoard; growth: GrowthBoard };

let pending: Promise<SavedUnder10 | null> | null = null;

/** One read per page view, shared by the price lists and the growth lists. null when there is no saved copy. */
export function readSavedUnder10(): Promise<SavedUnder10 | null> {
  pending ??= fetch("/snapshots/under-10.json", { cache: "no-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<SavedUnder10>) : null))
    .then((s) => (s && s.board && s.growth ? s : null))
    .catch(() => null);
  return pending;
}

/** "Saved copy from 5 Dec, 13:40 UTC", for the line under a list shown from the saved copy. */
export function savedLabel(savedAt: string): string {
  const d = new Date(savedAt);
  if (!Number.isFinite(d.getTime())) return "Saved copy";
  return `Saved copy from ${d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" })} New York time`;
}
