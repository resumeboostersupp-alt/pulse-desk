// Politicians' trades, Senate (owneryes, 2026-12-14; the owner accepted the eFD agreement). Stored rows only: the page
// never asks eFD; the deployed server's daily job does (senate-trades.server.ts). Untested context, like the House rows.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import { loadSenateTrades, type SenatePage } from "@/lib/congress-trades.functions";
import { LAW_LINE, UNTESTED_LINE } from "@/lib/congress-trades";

const TX: Record<string, string> = { buy: "Buy", sell: "Sale", "partial sale": "Partial sale", exchange: "Exchange" };

export function SenateTrades() {
  const ask = useServerFn(loadSenateTrades);
  const [page, setPage] = useState<SenatePage | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    ask().then((p) => on && setPage(p)).catch(() => on && setPage(null));
    return () => { on = false; };
  }, [ask]);
  const n = page?.trades.length ?? 0;
  return (
    <Fold summary="Senate trades (eFD)" hint={page ? `${n} recent transactions · untested` : page === null ? "not available here" : "loading"} className="mt-3" inset>
      <div className="space-y-2 text-sm" data-senate-trades>
        <p className="text-xs text-muted"><Pill tone="muted" dot>Untested</Pill> {UNTESTED_LINE} Senate rows are kept apart from the House record and are not in any House test or forward record.</p>
        {page === undefined ? <p className="text-xs text-muted">Loading…</p> : page === null ? <p className="text-xs text-muted">The Senate store is not available here.</p> : (
          <>
            <p className="text-xs text-muted">{page.line}</p>
            {page.held ? <p className="text-xs text-warn">{page.held}</p> : null}
            <p className="text-xs text-muted">
              {page.filings.listed.toLocaleString("en-US")} reports listed ({page.filings.read.toLocaleString("en-US")} e-filed read, {page.filings.pending.toLocaleString("en-US")} waiting, {page.filings.paper.toLocaleString("en-US")} paper){page.listedAt ? <>; list last read <ReadAt at={page.listedAt} every="1 day" /></> : "; not read yet"}.
            </p>
            {n === 0 ? <p className="text-xs text-muted">No Senate transaction is stored yet: the first is read on the job's first run after deploy.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr><th scope="col" className="py-1 pr-2">Filed</th><th scope="col" className="py-1 pr-2">Senator</th><th scope="col" className="py-1 pr-2">Traded</th><th scope="col" className="py-1 pr-2">Owner</th><th scope="col" className="py-1 pr-2">Ticker</th><th scope="col" className="py-1 pr-2">Asset</th><th scope="col" className="py-1 pr-2">Type</th><th scope="col" className="py-1 pr-2 text-right">Amount</th></tr>
                  </thead>
                  <tbody>
                    {page.trades.map((t) => (
                      <tr key={`${t.id}-${t.filed}-${t.asset}-${t.txDate}`} className="border-t border-border">
                        <td className="py-1 pr-2 tabular-nums"><a className="underline decoration-dotted" href={t.link} target="_blank" rel="noreferrer">{t.filed}</a></td>
                        <td className="py-1 pr-2">{t.filer}</td>
                        <td className="py-1 pr-2 tabular-nums">{t.txDate ?? "not stated"}</td>
                        <td className="py-1 pr-2">{t.owner}</td>
                        <td className="py-1 pr-2 font-mono">{t.ticker ?? "none given"}</td>
                        <td className="py-1 pr-2">{t.asset} <span className="text-xs text-muted">({t.assetType})</span></td>
                        <td className="py-1 pr-2">{t.tx ? TX[t.tx] ?? t.tx : "not stated"}</td>
                        <td className="py-1 pr-2 text-right tabular-nums">{t.amount ?? "not stated"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {page.papers.length ? <p className="text-xs text-muted">Paper filings (scans, not read): {page.papers.map((p, i) => <span key={p.link}>{i ? ", " : ""}<a className="underline decoration-dotted" href={p.link} target="_blank" rel="noreferrer">{p.filer} {p.filed}</a></span>)}.</p> : null}
            <p className="text-xs text-muted">{LAW_LINE}</p>
          </>
        )}
      </div>
    </Fold>
  );
}
