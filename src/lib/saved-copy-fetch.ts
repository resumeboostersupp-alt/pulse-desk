// snapdb (2026-12-14): a page's saved copy (shown when the database's live read does not answer). The copies are kept
// in the database now (saved-snapshots.server.ts) instead of being committed, so the page asks the site first
// (/api/snapshot?part=<p>&saved=1) and falls back to the file committed before (/snapshots/<p>.json), which stays as
// the last resort when the database itself does not answer.
export type SavedCopyPart = "under-10" | "explosive";

export const savedCopyUrls = (part: SavedCopyPart): [string, string] => [`/api/snapshot?part=${part}&saved=1`, `/snapshots/${part}.json`];

/** The first address whose answer passes `good`, in order; null when neither does. */
export async function fetchSavedCopy<T>(part: SavedCopyPart, good: (x: unknown) => x is T, fetcher: typeof fetch = fetch): Promise<T | null> {
  for (const url of savedCopyUrls(part)) {
    try {
      const r = await fetcher(url, { cache: "no-cache" });
      if (!r.ok) continue;
      const body: unknown = await r.json();
      if (good(body)) return body;
    } catch {
      /* the next address */
    }
  }
  return null;
}
