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

/**
 * audit12 (owner's photo, CCL 2026-12-22: "Next earnings: –"): the ticker header's chip when no report falls in the next
 * 30 days. The header's chip list reads the catalyst index, which keeps 45 days, so a company that had just reported
 * (CCL reports in late December) showed a bare dash, as if the date were missing. It now says what is stored: the next
 * date with how far off it is, "none on the calendar ahead" with the day it was read, or "not read".
 */
export function NextEarningsChip({ symbol }: { symbol: string }) {
  const got = useNextEarnings(symbol ? [symbol] : []);
  if (got === undefined || !got || "unavailable" in got) return <span className="rounded-full border border-border px-2 py-0.5 text-muted">Next earnings: –</span>;
  const full = earningsLine(got.earnings[symbol] ?? null, got.today, Date.now());
  return (
    <span className={`rounded-full border border-border px-2 py-0.5 ${full.old ? LEVEL_TEXT.amber : "text-muted"}`} title={full.title} data-next-earnings="" suppressHydrationWarning>
      {full.text.replace(/^Earnings:? /, "Next earnings: ")}
    </span>
  );
}
