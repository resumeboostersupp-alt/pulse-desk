// The watchlist star for any stock, future or coin row. The list is the same one the stock page's star keeps
// (localStorage "pulse-desk-watch", items { id, symbol, name, kind }), so a star here shows on Today's watchlist and
// the other way round. Every change is announced with a "pulse-desk-watch" window event so every star on the page,
// and the desk's own list, read it again. For a signed-in family member, watch-sync.tsx keeps a private server copy
// (reach, owner YES 2026-12-14) so alerts work with the browser closed; otherwise nothing leaves the browser.
import { useEffect, useState } from "react";
import { Star } from "lucide-react";

export const WATCH_KEY = "pulse-desk-watch";
export const WATCH_EVENT = "pulse-desk-watch";

export type WatchKind = "equity" | "crypto" | "fx" | "futures";
export type WatchEntry = { id: string; symbol: string; name: string; kind: WatchKind };

export function readWatch(): WatchEntry[] {
  try {
    const raw = window.localStorage.getItem(WATCH_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as WatchEntry[]).filter((x) => x && typeof x.id === "string" && typeof x.symbol === "string").slice(0, 60) : [];
  } catch {
    return [];
  }
}

function writeWatch(next: WatchEntry[]): void {
  try {
    window.localStorage.setItem(WATCH_KEY, JSON.stringify(next));
  } catch {
    /* a private window keeps no list */
  }
  window.dispatchEvent(new Event(WATCH_EVENT));
}

/** The watched symbols, upper case, kept in step with every other star on the page and other tabs. */
export function useWatchSymbols(): Set<string> {
  const [list, setList] = useState<WatchEntry[]>([]);
  useEffect(() => {
    const read = () => setList(readWatch());
    read();
    const onStorage = (e: StorageEvent) => {
      if (e.key === WATCH_KEY) read();
    };
    window.addEventListener(WATCH_EVENT, read);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(WATCH_EVENT, read);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return new Set(list.map((x) => x.symbol.toUpperCase()));
}

export function toggleWatched(item: { id?: string; symbol: string; name?: string | null; kind?: WatchKind }): void {
  const cur = readWatch();
  const symbol = item.symbol.toUpperCase();
  const on = cur.some((x) => x.symbol.toUpperCase() === symbol);
  // The list holds 60, as the desk's own star allows.
  const next = on ? cur.filter((x) => x.symbol.toUpperCase() !== symbol) : [...cur, { id: item.id ?? symbol, symbol, name: item.name ?? symbol, kind: item.kind ?? "equity" }].slice(-60);
  writeWatch(next);
}

/**
 * A star that adds a stock, future or coin to the watchlist. Mount it on any row: `symbol` is the board's symbol
 * (BRK-B, BTC-USD, ES=F), `kind` the board's kind.
 */
export function WatchStar({ symbol, name, kind = "equity", id, className = "" }: { symbol: string; name?: string | null; kind?: WatchKind; id?: string; className?: string }) {
  const watched = useWatchSymbols();
  const on = watched.has(symbol.toUpperCase());
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        toggleWatched({ id, symbol, name, kind });
      }}
      aria-pressed={on}
      aria-label={on ? `Remove ${symbol} from watchlist` : `Add ${symbol} to watchlist`}
      title={on ? "Remove from watchlist" : "Add to watchlist"}
      className={`inline-grid h-11 w-11 shrink-0 place-items-center text-muted hover:text-primary sm:h-8 sm:w-8 ${className}`}
    >
      <Star size={16} className={on ? "fill-primary text-primary" : ""} />
    </button>
  );
}
