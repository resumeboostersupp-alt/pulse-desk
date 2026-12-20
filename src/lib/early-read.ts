// tabs18 (brief item 2): a read a sub-tab will ask for, started when the page's script loads instead of when the
// sub-tab mounts. The live check of c15ba125 (run 50669502065) showed Today › Since making its first data request
// 2.1 s (phone) and 2.7 s (wide) after the start, against 0.7-1.1 s on Today's first sub-tab: the sub-tab is chosen
// from the address only after the page has started (page-views.tsx) and its panel mounts a render later, so its
// slowest read (both exchanges' movers, 0.6-1.0 s) began at 2.3 s and 3.6 s. Started at script load, it is under way
// about a second earlier. A read is taken once; one older than its limit is not used (the panel asks afresh).

type Kept = { at: number; p: Promise<unknown> };
const kept = new Map<string, Kept>();

/** Whether the address opens `view` of `tab` (Today is the tab of an address with no ?tab=). Pure. */
export function addressOpens(search: string, tab: string, views: readonly string[]): boolean {
  const q = new URLSearchParams(search);
  if ((q.get("tab") ?? "today") !== tab) return false;
  const v = q.get("v");
  return v != null && views.includes(v);
}

/** Starts `run` now, kept under `key` (a second start of the same key while one is kept does nothing). */
export function startEarly(key: string, run: () => Promise<unknown>, now = Date.now()): void {
  if (kept.has(key)) return;
  const p = run();
  // A failed early read is not reported here: the panel that takes it reports it, or asks again when it is not taken.
  p.catch(() => undefined);
  kept.set(key, { at: now, p });
}

/** The read started early under `key`, once, if it started within `maxAgeMs`; else null (the caller reads itself). */
export function takeEarly<T>(key: string, maxAgeMs = 30_000, now = Date.now()): Promise<T> | null {
  const k = kept.get(key);
  if (!k) return null;
  kept.delete(key);
  return now - k.at <= maxAgeMs ? (k.p as Promise<T>) : null;
}
