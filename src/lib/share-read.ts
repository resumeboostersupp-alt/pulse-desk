// One read shared by every card that asks for the same stored view while it is in flight or just answered
// (u10explode2: the Explosive tab asked the breakout radar's 534 KB view twice per load, once from the coins card and
// once from the radar card). Browser memory only; a later page load reads afresh. Pure apart from the module map.

const KEEP_MS = 60_000;
const held = new Map<string, { at: number; p: Promise<unknown> }>();

/** The same promise for the same key within a minute; a failed read is forgotten so the next asker tries again. */
export function shareRead<T>(key: string, ask: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const h = held.get(key);
  if (h && now() - h.at < KEEP_MS) return h.p as Promise<T>;
  const p = ask();
  held.set(key, { at: now(), p });
  p.catch(() => {
    if (held.get(key)?.p === p) held.delete(key);
  });
  return p;
}

/** For tests. */
export function forgetShared(): void {
  held.clear();
}
