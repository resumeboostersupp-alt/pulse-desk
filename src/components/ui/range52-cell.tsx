// tabs24: where a row's close sits in its 52-week range, for a list of stocks on screen (Undervalued): one read per list
// of rows (src/lib/range52.functions.ts), from the Screener's stored rows.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadRange52, type Range52For } from "@/lib/range52.functions";
import { rangeWords } from "@/lib/range52";

const shared = new Map<string, { at: number; p: Promise<Range52For | null> }>();
const TEN_MIN = 10 * 60_000;

/** The stored 52-week place of each symbol; undefined while reading, null when the read failed. */
export function useRange52(symbols: readonly string[]): Range52For | null | undefined {
  const ask = useServerFn(loadRange52);
  const key = [...new Set(symbols)].sort().join(",");
  const [got, setGot] = useState<Range52For | null | undefined>(undefined);
  useEffect(() => {
    if (!key) return;
    let on = true;
    let hit = shared.get(key);
    if (!hit || Date.now() - hit.at > TEN_MIN) {
      hit = { at: Date.now(), p: ask({ data: { symbols: key.split(",") } }).catch(() => null) };
      shared.set(key, hit);
    }
    void hit.p.then((v) => { if (on) setGot(v); });
    return () => { on = false; };
  }, [ask, key]);
  return got;
}

const TONE = { low: "text-down", high: "text-up", mid: "", none: "text-muted" } as const;

/** One row's 52-week place: a few words, red near the low and green near the high; the method on hover. */
export function Range52Cell({ got, symbol, day }: { got: Range52For | null | undefined; symbol: string; day: string | null }) {
  if (got === undefined) return <span className="text-muted">…</span>;
  if (!got || "unavailable" in got) return <span className="text-muted" title="The stored 52-week ranges could not be read just now.">not read</span>;
  const w = rangeWords(got.places[symbol] ?? null, day);
  return <span className={TONE[w.tone]} title={w.title} data-range52-cell={w.tone}>{w.text}</span>;
}
