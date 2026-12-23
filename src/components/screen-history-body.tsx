import { useEffect, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { loadSymbolScan, loadWholeScan, type SymbolHistory, type WholeScan } from "@/lib/screen-history.functions";
import { fmtSigned, fmtSignedPct } from "@/components/ui/format";
import { ReadFailed } from "@/components/ui/states";

// Everything the daily scan stored, not only the stocks it flagged. Display only: the flags are the scan's own,
// read back as written. A flag says something measurable happened; the Screener's own tests found no edge in any of them.

const DASH = "–";
const signed = (x: number | null, digits = 1) => fmtSignedPct(x, digits, DASH);
const price = (x: number | null) => (x == null || !Number.isFinite(x) ? DASH : x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const times = (z: number | null) => (z == null || !Number.isFinite(z) ? DASH : fmtSigned(z, 1, "×"));
const tone = (x: number | null) => (x == null || !Number.isFinite(x) ? "text-muted" : x >= 0 ? "text-up" : "text-down");

function flagsOf(row: { surge: boolean; plunge: boolean; high63: boolean; low63: boolean }): string {
  const out = [row.surge ? "large up day" : "", row.plunge ? "large down day" : "", row.high63 ? "3-month high" : "", row.low63 ? "3-month low" : ""].filter(Boolean);
  return out.length ? out.join(", ") : DASH;
}

const HEAD = "px-2 py-2 text-right font-medium";
const CELL = "px-2 py-1.5 text-right";

export function ScreenHistory() {
  const fetchWhole = useServerFn(loadWholeScan);
  const fetchSymbol = useServerFn(loadSymbolScan);
  const [whole, setWhole] = useState<WholeScan | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<SymbolHistory | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchWhole()
      .then((w) => alive && setWhole(w))
      .catch(() => alive && setWhole(null));
    return () => {
      alive = false;
    };
  }, [fetchWhole]);

  const look = (symbol: string) => {
    const wanted = symbol.trim().toUpperCase();
    if (!wanted || busy) return;
    setBusy(true);
    setFailed(false);
    fetchSymbol({ data: { symbol: wanted } })
      .then((h) => setHistory(h))
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    look(query);
  };

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Everything the scan stored</h2>
        <p className="mt-1 text-xs text-muted">
          The lists above show only the stocks that were flagged. The scan measures every stock on its list each day and keeps all of it: the close, the move over one, five and twenty sessions, and how big the day's move was against that stock's own usual daily move (2.5 times or more is what raises a flag). These are stored measurements, not forecasts, and no flag here has shown an edge.
        </p>
      </div>

      <div className="px-4 py-3">
        {whole === undefined && <p className="text-sm text-muted">Loading the stored scan…</p>}
        {whole === null && <p className="text-sm text-down">The stored scan did not load.</p>}
        {whole && whole.unavailable && <ReadFailed what="The stored scan" detail={whole.unavailable} />}
        {whole && !whole.unavailable && !whole.day && <p className="text-sm text-muted">No scan is stored yet.</p>}
        {whole && whole.day && (
          <Fold
            summary={`Whole scan for ${whole.day}`}
            hint={whole.scanned > whole.rows.length ? `the ${whole.rows.length} biggest moves of ${whole.scanned.toLocaleString("en-US")} stocks measured` : `${whole.rows.length.toLocaleString("en-US")} stocks measured`}
            inset
          >
            <p className="mb-2 text-xs text-muted">
              Sorted by the size of the day's move against the stock's own usual move, biggest first, whichever direction. "× usual" is that ratio: +3.0× is a rise three times the stock's usual daily move. Tap a row to see that stock's stored days below.
            </p>
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-bg uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-2 font-medium">Stock</th>
                    <th className={HEAD}>Close</th>
                    <th className={HEAD}>1 day</th>
                    <th className={HEAD}>5 days</th>
                    <th className={HEAD}>20 days</th>
                    <th className={HEAD}>× usual</th>
                    <th className="py-2 pl-2 font-medium">Flags</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {whole.rows.map((row, ri) => (
                    <tr key={row.symbol} className="cursor-pointer border-t border-border hover:bg-surface-2" tabIndex={ri === 0 ? 0 : -1} data-row-click="" onClick={() => { setQuery(row.symbol); look(row.symbol); }}>
                      <td className="py-1.5 pr-2 font-sans">
                        <span className="font-mono text-sm">{row.symbol}</span>
                        {row.name ? <span className="ml-2 text-muted">{row.name}</span> : null}
                        {row.industry ? <span className="block text-muted">{row.industry}</span> : null}
                      </td>
                      <td className={CELL}>{price(row.close)}</td>
                      <td className={`${CELL} ${tone(row.ret1)}`}>{signed(row.ret1)}</td>
                      <td className={`${CELL} ${tone(row.ret5)}`}>{signed(row.ret5)}</td>
                      <td className={`${CELL} ${tone(row.ret20)}`}>{signed(row.ret20, 0)}</td>
                      <td className={CELL}>{times(row.z)}</td>
                      <td className="py-1.5 pl-2 font-sans text-muted">{flagsOf(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )}

        <form onSubmit={submit} className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="scan-symbol" className="text-sm">One stock's stored days</label>
          <input
            id="scan-symbol"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Symbol, e.g. AAPL"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            className="min-h-11 w-40 rounded-lg border border-border bg-bg px-3 font-mono text-sm uppercase"
          />
          <button type="submit" disabled={busy || !query.trim()} className="min-h-11 rounded-lg border border-border px-4 text-sm hover:bg-surface-2 disabled:opacity-50">
            {busy ? "Looking…" : "Show"}
          </button>
        </form>
        {failed && <p className="mt-2 text-sm text-down">That lookup did not load. Try again.</p>}
        {history && history.unavailable && <ReadFailed what="The stored days" detail={history.unavailable} className="mt-2" />}
        {history && !history.unavailable && !history.days.length && <p className="mt-2 text-sm text-muted">Nothing is stored for {history.symbol || "that symbol"}. Only stocks on the scan's list (US-listed, $1 billion or more) are measured.</p>}
        {history && history.days.length > 0 && (
          <div className="mt-3">
            <p className="text-sm">
              <span className="font-mono font-medium">{history.symbol}</span>
              {history.name ? <span className="ml-2 text-muted">{history.name}</span> : null}
              {history.industry ? <span className="ml-2 text-xs text-muted">· {history.industry}</span> : null}
            </p>
            <p className="text-xs text-muted">Its last {history.days.length} stored {history.days.length === 1 ? "day" : "days"}, newest first (60 at most).</p>
            <div className="mt-2 max-h-[26rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-surface uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-2 font-medium">Day</th>
                    <th className={HEAD}>Close</th>
                    <th className={HEAD}>1 day</th>
                    <th className={HEAD}>5 days</th>
                    <th className={HEAD}>20 days</th>
                    <th className={HEAD}>× usual</th>
                    <th className="py-2 pl-2 font-medium">Flags</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {history.days.map((day) => (
                    <tr key={day.day} className="border-t border-border">
                      <td className="py-1.5 pr-2">{day.day}</td>
                      <td className={CELL}>{price(day.close)}</td>
                      <td className={`${CELL} ${tone(day.ret1)}`}>{signed(day.ret1)}</td>
                      <td className={`${CELL} ${tone(day.ret5)}`}>{signed(day.ret5)}</td>
                      <td className={`${CELL} ${tone(day.ret20)}`}>{signed(day.ret20, 0)}</td>
                      <td className={CELL}>{times(day.z)}</td>
                      <td className="py-1.5 pl-2 font-sans text-muted">{flagsOf(day)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
