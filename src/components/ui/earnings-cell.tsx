// tabs23: when a row's company next reports, for any list of stocks on screen (Undervalued, Under $10, Dividends):
// one read per list of rows (src/lib/next-earnings.functions.ts), from the earnings dates the site already stores.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadNextEarnings, type EarningsFor } from "@/lib/next-earnings.functions";
import { earningsLine, earningsShort, earningsSoon } from "@/lib/next-earnings";
import { LEVEL_TEXT } from "@/lib/freshness";

const shared = new Map<string, { at: number; p: Promise<EarningsFor | null> }>();
const TEN_MIN = 10 * 60_000;

/** The stored next report of each symbol; undefined while reading, null when the read failed. */
export function useNextEarnings(symbols: readonly string[]): EarningsFor | null | undefined {
  const ask = useServerFn(loadNextEarnings);
  const key = [...new Set(symbols)].sort().join(",");
  const [got, setGot] = useState<EarningsFor | null | undefined>(undefined);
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

/** One row's next report: a few words, amber when the stored date is old, bold inside a week; the full line on hover. */
export function EarningsCell({ got, symbol, line = false }: { got: EarningsFor | null | undefined; symbol: string; /** The full sentence instead of the cell's few words. */ line?: boolean }) {
  if (got === undefined) return <span className="text-muted">…</span>;
  if (!got || "unavailable" in got) return <span className="text-muted" title="The stored earnings dates could not be read just now.">not read</span>;
  const e = got.earnings[symbol] ?? null;
  const full = earningsLine(e, got.today, Date.now());
  const soon = earningsSoon(e, got.today);
  return (
    <span className={`${LEVEL_TEXT[full.old ? "amber" : "fresh"]} ${soon ? "font-semibold" : ""}`} title={`${full.text}. ${full.title}`} data-earnings-cell={soon ? "soon" : ""} suppressHydrationWarning>
      {line ? full.text : earningsShort(e, got.today)}
    </span>
  );
}
