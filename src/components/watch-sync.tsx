// Keeps a signed-in family member's watchlist on the server too (reach, nextlevel bet 2; owner YES 2026-12-14), so
// alerts can be worked out with the browser closed. The browser's list is the source: a change made here replaces the
// server copy; a browser with an empty list (a new phone, a cleared browser) takes the server copy once on load. With
// no one signed in, nothing is sent. Draws nothing.
import { useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { syncWatch } from "@/lib/reach.functions";
import { readWatch, WATCH_EVENT, WATCH_KEY, type WatchEntry, type WatchKind } from "@/components/watch-star";

/** The kind a bare symbol from the server most likely is (the board's own spellings). */
export function kindOfSymbol(symbol: string): WatchKind {
  if (/-USD$/.test(symbol)) return "crypto";
  if (/=F$/.test(symbol)) return "futures";
  if (/=X$/.test(symbol)) return "fx";
  return "equity";
}

export function WatchSync() {
  const sync = useServerFn(syncWatch);
  const restoring = useRef(false);
  useEffect(() => {
    let timer = 0;
    let alive = true;
    const symbols = () => readWatch().map((w) => w.symbol.toUpperCase());
    const first = async () => {
      const mine = symbols();
      const r = await sync({ data: { symbols: mine, replace: mine.length > 0 } }).catch(() => null);
      if (!alive || !r?.signedIn || mine.length || !r.serverWatch.length) return;
      const restored: WatchEntry[] = r.serverWatch.slice(0, 60).map((s) => ({ id: s, symbol: s, name: s, kind: kindOfSymbol(s) }));
      try {
        restoring.current = true;
        window.localStorage.setItem(WATCH_KEY, JSON.stringify(restored));
        window.dispatchEvent(new Event(WATCH_EVENT));
      } catch {
        /* a private window keeps no list */
      } finally {
        restoring.current = false;
      }
    };
    const changed = () => {
      if (restoring.current) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void sync({ data: { symbols: symbols(), replace: true } }).catch(() => null), 1500);
    };
    const t0 = window.setTimeout(() => void first(), 3000);
    window.addEventListener(WATCH_EVENT, changed);
    return () => {
      alive = false;
      window.clearTimeout(t0);
      window.clearTimeout(timer);
      window.removeEventListener(WATCH_EVENT, changed);
    };
  }, [sync]);
  return null;
}
