import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { StockFactsFor } from "@/components/stock-facts";
import { loadRevenueLagView, type LagRow, type RevenueLagView } from "@/lib/revenue-lag.functions";
import { fmtSignedPct } from "@/components/ui/format";

const pct = (x: number | null | undefined, d = 0) => fmtSignedPct(x, d, "–");
const money = (x: number | null | undefined) => (x == null ? "–" : Math.abs(x) >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : `$${(x / 1e6).toFixed(0)}M`);
const day = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–");
const tone = (x: number | null | undefined) => (x == null ? "" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const href = (r: LagRow) => `?tab=markets&s=${encodeURIComponent(r.symbol)}&k=equity&n=${encodeURIComponent(r.name)}`;

function Quarters({ r }: { r: LagRow }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal">Quarter ending</th>
            <th className="py-1 pr-2 text-right font-normal">Revenue</th>
            <th className="py-1 pr-2 text-right font-normal">On the quarter before</th>
            <th className="py-1 text-right font-normal">Filing</th>
          </tr>
        </thead>
        <tbody>
          {r.quarters.map((q, i) => {
            const before = i > 0 ? r.quarters[i - 1] : null;
            return (
              <tr key={q.end} className="border-t border-border">
                <td className="py-1 pr-2">{day(q.end)}</td>
                <td className="py-1 pr-2 text-right font-mono">{money(q.val)}</td>
                <td className={`py-1 pr-2 text-right font-mono ${before && before.val > 0 ? tone(q.val / before.val - 1) : ""}`}>{before && before.val > 0 ? pct(q.val / before.val - 1, 1) : "–"}</td>
                <td className="py-1 text-right">{q.form}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Every company read for "Revenue jumped, price did not", flagged or not, with every figure behind the flag. */
export function RevenueLag() {
  const fetchView = useServerFn(loadRevenueLagView);
  const [view, setView] = useState<RevenueLagView | null | undefined>(undefined);
  // tabs39: true while the full read (which may ask the SEC for filings due a re-read) is still out.
  const [checking, setChecking] = useState(true);
  const tries = useRef(0);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // tabs39: the stored copy first (one database read, no outside request), so the figures show in about a second
    // instead of after the 12 to 15 s the full read can take; the full read then replaces it. A stored read that
    // fails or comes back after the full one changes nothing.
    fetchView({ data: { stored: true } })
      .then((v) => alive && v && v.read > 0 && setView((old) => old ?? v))
      .catch(() => undefined);
    const read = () =>
      fetchView({ data: {} })
        .then((v) => {
          if (!alive) return;
          setChecking(false);
          // A failed re-read keeps what is on screen.
          setView((old) => v ?? old ?? null);
          // Companies not yet read are filled in over a few more reads, then left for the next visit.
          if (v && v.waiting > 0 && !v.note && tries.current < 6) {
            tries.current += 1;
            timer = setTimeout(read, 4000);
          }
        })
        .catch(() => {
          if (!alive) return;
          setChecking(false);
          setView((old) => old ?? null);
        });
    read();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [fetchView]);
  const hits = view?.rows.filter((r) => r.hit) ?? [];
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Revenue jumped, price did not</h2>
        <p className="text-xs text-muted">
          For {view?.total ?? 48} large companies: the newest quarter's revenue from the company's own SEC filing, beside the share price over the last 63 sessions. A company is flagged when revenue rose at least 10% on the quarter before and the price rose by less. A one-day move is not used.
        </p>
      </div>
      <div className="px-4 py-3">
        {view === undefined && <p className="min-h-[100dvh] text-sm text-muted">Reading the latest filed revenue…</p>}
        {view === null && <p className="text-sm text-muted">The filings could not be read just now.</p>}
        {view && (
          <>
            <p className="text-sm">
              {view.read} of {view.total} companies read{view.readAt ? `, newest ${new Date(view.readAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}; {view.rows.length} could be compared; <span className="font-semibold">{hits.length} flagged</span>.
              {view.waiting > 0 && <span className="text-muted"> {view.waiting} still to read; they fill in a few at a time.</span>}
              {checking && <span className="text-muted" data-revenue-checking=""> Shown from the site's stored copy; checking the SEC for newer filings…</span>}
            </p>
            {view.note && <p className="mt-1 text-xs text-muted">{view.note}</p>}
            {view.rows.length > 0 && hits.length === 0 && <p className="mt-2 text-sm text-muted">No company read showed quarterly revenue up at least 10% while the stock lagged that jump.</p>}
            <ul className="mt-2 divide-y divide-border">
              {hits.map((r) => (
                <li key={r.symbol} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <a href={href(r)} className="font-mono text-sm font-semibold underline underline-offset-2">{r.symbol}</a>
                    <span className="text-xs text-muted">{r.name}</span>
                    <span className="ml-auto text-right font-mono text-xs">
                      <span className="text-up">revenue {pct(r.qoq)}</span> · <span className={tone(r.priceChange)}>price {pct(r.priceChange)}</span> · trails by {(r.lag * 100).toFixed(0)} points
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {r.form} for the quarter ending {day(r.period)}
                    {r.filed ? `, filed ${day(r.filed)}` : ""}. Revenue {money(r.revenue)}, against {money(r.prev)} the quarter before
                    {r.yearAgo != null ? ` and ${money(r.yearAgo)} a year earlier (${pct(r.yoy)})` : ""}. Share price ${r.price.toFixed(2)}
                    {r.sinceFiled != null ? `, ${pct(r.sinceFiled, 1)} since the filing day` : ""}.
                  </p>
                  <StockFactsFor symbol={r.symbol} className="mt-1" />
                  <Fold lazy summary="Revenue quarter by quarter" hint={`${r.quarters.length} quarters on file`} className="mt-2" inset>
                    <div className="px-3 pb-2">
                      <Quarters r={r} />
                    </div>
                  </Fold>
                </li>
              ))}
            </ul>
            {view.rows.length > 0 && (
              <Fold summary="Every company read, flagged or not" hint={`${view.rows.length} companies, widest trail first`} className="mt-3" inset>
                <div className="overflow-x-auto px-3 pb-3">
                  <table className="w-full min-w-[980px] text-left text-sm">
                    <thead className="text-xs text-muted">
                      <tr>
                        <th className="py-1 pr-2 font-normal">Company</th>
                        <th className="py-1 pr-2 font-normal">Quarter ending</th>
                        <th className="py-1 pr-2 font-normal">Filed</th>
                        <th className="py-1 pr-2 text-right font-normal">Revenue</th>
                        <th className="py-1 pr-2 text-right font-normal">On the quarter before</th>
                        <th className="py-1 pr-2 text-right font-normal">On a year earlier</th>
                        <th className="py-1 pr-2 text-right font-normal">Price, 63 trading days</th>
                        <th className="py-1 pr-2 text-right font-normal">Price since filing</th>
                        <th className="py-1 pr-2 text-right font-normal">Price trails by</th>
                        <th className="py-1 text-right font-normal">Flagged</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.rows.map((r) => (
                        <tr key={r.symbol} className="border-t border-border">
                          <td className="py-1 pr-2">
                            <a href={href(r)} className="font-mono font-semibold underline underline-offset-2">{r.symbol}</a> <span className="text-xs text-muted">{r.name}</span>
                          </td>
                          <td className="py-1 pr-2">{day(r.period)}</td>
                          <td className="py-1 pr-2">{day(r.filed)}</td>
                          <td className="py-1 pr-2 text-right font-mono">{money(r.revenue)}</td>
                          <td className={`py-1 pr-2 text-right font-mono ${tone(r.qoq)}`}>{pct(r.qoq, 1)}</td>
                          <td className={`py-1 pr-2 text-right font-mono ${tone(r.yoy)}`}>{pct(r.yoy, 1)}</td>
                          <td className={`py-1 pr-2 text-right font-mono ${tone(r.priceChange)}`}>{pct(r.priceChange, 1)}</td>
                          <td className={`py-1 pr-2 text-right font-mono ${tone(r.sinceFiled)}`}>{pct(r.sinceFiled, 1)}</td>
                          <td className="py-1 pr-2 text-right font-mono">{(r.lag * 100).toFixed(0)} pts</td>
                          <td className="py-1 text-right">{r.hit ? "Yes" : "No"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {view.unreadable.length > 0 && <p className="mt-2 text-xs text-muted">Read but not comparable (no two clean quarters on file, a quarter older than 200 days, too little price history, or a revenue figure we set aside because it may be wrong or only part of its sales): {view.unreadable.join(", ")}.</p>}
                </div>
              </Fold>
            )}
          </>
        )}
        <div className="mt-3 space-y-1 text-xs text-muted">
          <p>This is an untested screen. No history test on this site has shown that a flagged stock goes on to beat other stocks, so the flag is a list of facts to look into, not a reason to buy, and not advice.</p>
          <p>Why it can mislead: revenue against the quarter before swings with the seasons (a retailer's holiday quarter, for one); the price may have risen before the quarter ended, or the market may already expect the next quarter to be weaker; and the list is a fixed set of large companies, not the whole market.</p>
          <p>Sources: SEC EDGAR company facts (revenue as filed) and Yahoo daily closes. Each company is read once a day.</p>
        </div>
      </div>
    </section>
  );
}
