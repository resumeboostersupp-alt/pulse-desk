// rise5 (2026-12-30): "What it did in past market falls" on a stock's page. Reads only when opened. The past, described.
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { loadPastFalls, type PastFallsLoad } from "@/lib/past-falls.functions";
import { backWords, longWords, saidOf, spanOf, whyWords } from "@/lib/rise/in-falls-words";

const pct = (x: number): string => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(100 * x).toFixed(0)}%`;

export function PastFallsTable({ symbol }: { symbol: string }) {
  const read = useServerFn(loadPastFalls);
  const [got, setGot] = useState<PastFallsLoad | null>(null);
  useEffect(() => {
    let live = true;
    setGot(null);
    read({ data: { symbol } }).then((r) => live && setGot(r)).catch(() => live && setGot({ falls: null, unavailable: "This part could not be read just now." }));
    return () => { live = false; };
  }, [symbol, read]);
  if (!got) return <p className="text-muted">Loading…</p>;
  if (!got.falls) return <p className="text-muted">{got.unavailable ?? `No long price history of ${symbol} is stored.`}</p>;
  const { rows, from } = got.falls, said = saidOf(symbol, rows);
  if (!rows.length) return <p className="text-muted">SPY has not fallen 10% in the stored years.</p>;
  return (
    <div data-testid="past-falls">
      {said && <p>{said}</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-xs text-muted">
            <tr><th className="py-1 pr-3 font-normal">Market fall</th><th className="py-1 pr-3 font-normal">SPY</th><th className="py-1 pr-3 font-normal">{symbol}</th><th className="py-1 pr-3 font-normal">SPY back after</th><th className="py-1 font-normal">{symbol} back after</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.high} className="border-t border-border align-top">
                <td className="py-1.5 pr-3">{spanOf(r)}{r.open ? " (not over)" : ""}</td>
                <td className="py-1.5 pr-3">{pct(r.spy)}</td>
                {r.why ? <td className="py-1.5 pr-3 text-muted" colSpan={1}>{whyWords(r.why)}</td> : <td className="py-1.5 pr-3">{pct(r.stock as number)}</td>}
                <td className="py-1.5 pr-3">{r.spyDays == null ? "Not yet" : longWords(r.spyDays)}</td>
                <td className="py-1.5">{backWords(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        Every fall of SPY by 10% or more since {from.slice(0, 4)}: the change from its highest close to its lowest, and the stock&apos;s over the same days. &quot;Back after&quot; counts from the market&apos;s lowest close to the first close at the old price. Prices only, without dividends. This is the past, not a forecast: the stocks that led after one fall were mostly not the ones that led after the next.
      </p>
    </div>
  );
}
