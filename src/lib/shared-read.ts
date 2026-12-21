// tabs22: one read for one question asked twice on a page. A stock page asked the server for the same 12-month price
// target twice at once (the chart's range band and the Price target card, live check 50713420589). The first ask's
// promise is kept for `ttlMs` and handed to the second; a failed read is forgotten at once so the next ask tries again.
// Pure apart from the clock, which is passed in for tests.

type Entry = { at: number; read: Promise<unknown> };

export function sharedReads(ttlMs: number, now: () => number = Date.now) {
  const kept = new Map<string, Entry>();
  return function shared<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const t = now();
    const hit = kept.get(key);
    if (hit && t - hit.at < ttlMs) return hit.read as Promise<T>;
    const read = ask();
    kept.set(key, { at: t, read });
    read.catch(() => {
      if (kept.get(key)?.read === read) kept.delete(key);
    });
    if (kept.size > 200) for (const [k, e] of kept) if (t - e.at >= ttlMs) kept.delete(k);
    return read;
  };
}

/** The page-wide store for the price target's view (price-target.tsx and price-chart.tsx). */
export const sharedPageRead = sharedReads(60_000);
