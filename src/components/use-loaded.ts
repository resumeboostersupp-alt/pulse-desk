// tabs35: a module of stored results (a generated file of tens of kB) read when the part that shows it draws, not in
// every page's first load. The first part to ask starts the import; every later part gets the same module.
import { useEffect, useState } from "react";

const loaded = new Map<() => Promise<unknown>, unknown>();
const pending = new Map<() => Promise<unknown>, Promise<unknown>>();

/** The module `load` imports, or null until it has arrived (then the part draws again with it). */
export function useLoaded<T>(load: () => Promise<T>): T | null {
  const [mod, setMod] = useState<T | null>(() => (loaded.get(load) as T | undefined) ?? null);
  useEffect(() => {
    if (mod) return;
    let live = true;
    let ask = pending.get(load) as Promise<T> | undefined;
    if (!ask) {
      ask = load().then((m) => {
        loaded.set(load, m);
        return m;
      });
      pending.set(load, ask);
      // A failed import (a new deploy removed the chunk) may be asked again by the next part that draws.
      ask.catch(() => pending.delete(load));
    }
    ask.then((m) => { if (live) setMod(m); }, () => {});
    return () => {
      live = false;
    };
  }, [load, mod]);
  return mod;
}
