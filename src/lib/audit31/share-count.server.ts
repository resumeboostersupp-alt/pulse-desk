// audit31: the exchange lists the site carries, as share counts (share-count.ts). Files of the site only; no host.
import type { ListedCount } from "./share-count.ts";

let memo: Promise<ReadonlyMap<string, ListedCount>> | null = null;
/** Every listed stock's own count, by the site's spelling (BRK-B). */
export function listedCounts(): Promise<ReadonlyMap<string, ListedCount>> {
  memo ??= (async () => {
    const [{ cheapUniverse }, { listedDirectory }, { listingSymbol }] = await Promise.all([import("../cheap-universe-data.ts"), import("../listed-directory-data.ts"), import("../day-listing.ts")]);
    const day = cheapUniverse.builtAt.slice(0, 10), out = new Map<string, ListedCount>();
    for (const r of listedDirectory.rows) if (r[3] === "a") out.set(listingSymbol(r[0]), { shares: null, day, depositary: true });
    for (const m of cheapUniverse.markets) {
      const s = listingSymbol(m.s);
      if (m.cap > 0 && m.last > 0) out.set(s, { shares: (m.cap * 1e6) / m.last, day, depositary: out.get(s)?.depositary ?? false });
    }
    return out;
  })().catch((e) => { memo = null; throw e; });
  return memo;
}
