import { Fragment, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { loadAnalystInsiderBoard, type AnalystInsiderLoad, type AnalystInsiderRow } from "@/lib/analyst-insider.functions";
import { ReadFailed } from "@/components/ui/states";

// This section is rendered in the Screener tab. Nasdaq's terms limit its pages to personal, non-commercial use, which
// is an owner decision that stands behind showing it there.

const usd = (x: number) => (x < 0 ? `-$${Math.abs(x).toFixed(2)}` : `$${x.toFixed(2)}`);
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shares = (n: number) => Math.abs(n).toLocaleString("en-US");

function ForecastCell({ row }: { row: AnalystInsiderRow }) {
  const e = row.estimates;
  if (!e) return <span className="text-muted">{row.coveredByAnalysts ? "No month-ago figure" : "No analyst forecasts"}</span>;
  const word = e.direction === "up" ? "Rose" : e.direction === "down" ? "Fell" : "Unchanged";
  return (
    <span>
      <span>{word}</span>{" "}
      <span className="font-mono">
        {usd(e.from)} to {usd(e.to)}
      </span>
      <span className="block text-xs text-muted">{e.basis === "year" ? "Fiscal year" : "Fiscal quarter"}{e.period ? ` ending ${e.period}` : ""}</span>
    </span>
  );
}

const num = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "–" : n.toLocaleString("en-US"));
const perShare = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : usd(x));

/** Everything the newest stored copy holds for one stock: both forecast horizons with the week-ago figure, both insider windows, and each listed trade. */
function StoredDetailBlock({ row }: { row: AnalystInsiderRow }) {
  const d = row.stored;
  if (!d) return null;
  const m = d.forecasts;
  const i = d.insider;
  return (
    <div className="mt-2 max-w-xl space-y-3 text-xs">
      {m && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <caption className="pb-1 text-left text-muted">Analysts' average forecast of profit per share, as Nasdaq showed it on {dayName(row.day)}</caption>
            <thead className="text-muted">
              <tr>
                <th className="py-0.5 pr-3 font-medium">Period</th>
                <th className="py-0.5 pr-3 text-right font-medium">Now</th>
                <th className="py-0.5 pr-3 text-right font-medium">A week ago</th>
                <th className="py-0.5 pr-3 text-right font-medium">A month ago</th>
                <th className="py-0.5 pr-3 text-right font-medium">Raised</th>
                <th className="py-0.5 text-right font-medium">Lowered</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {([["Fiscal quarter", m.quarter, m.raisedQuarter, m.loweredQuarter], ["Fiscal year", m.year, m.raisedYear, m.loweredYear]] as const).map(([label, c, up, down]) => (
                <tr key={label} className="border-t border-border">
                  <td className="py-0.5 pr-3 font-sans">{label}{c.period ? ` ending ${c.period}` : ""}</td>
                  <td className="py-0.5 pr-3 text-right">{perShare(c.now)}</td>
                  <td className="py-0.5 pr-3 text-right">{perShare(c.weekAgo)}</td>
                  <td className="py-0.5 pr-3 text-right">{perShare(c.monthAgo)}</td>
                  <td className="py-0.5 pr-3 text-right">{num(up)}</td>
                  <td className="py-0.5 text-right">{num(down)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {row.ownMonth && (
        <p className="text-muted">
          Against this site's own copy from {dayName(row.ownMonth.fromDay)}: {usd(row.ownMonth.from)} then, {usd(row.ownMonth.to)} now{row.ownMonth.period ? ` (period ending ${row.ownMonth.period})` : ""}.
        </p>
      )}
      {i && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <caption className="pb-1 text-left text-muted">Trades by the company's officers and directors, as Nasdaq counts them</caption>
            <thead className="text-muted">
              <tr>
                <th className="py-0.5 pr-3 font-medium">Window</th>
                <th className="py-0.5 pr-3 text-right font-medium">Purchases</th>
                <th className="py-0.5 pr-3 text-right font-medium">Sales</th>
                <th className="py-0.5 pr-3 text-right font-medium">All trades</th>
                <th className="py-0.5 pr-3 text-right font-medium">Shares bought</th>
                <th className="py-0.5 pr-3 text-right font-medium">Shares sold</th>
                <th className="py-0.5 text-right font-medium">Net shares</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {([["Last 3 months", i.m3], ["Last 12 months", i.m12]] as const).map(([label, w]) => (
                <tr key={label} className="border-t border-border">
                  <td className="py-0.5 pr-3 font-sans">{label}</td>
                  <td className="py-0.5 pr-3 text-right">{num(w.buys)}</td>
                  <td className="py-0.5 pr-3 text-right">{num(w.sells)}</td>
                  <td className="py-0.5 pr-3 text-right">{num(w.trades)}</td>
                  <td className="py-0.5 pr-3 text-right">{num(w.sharesBought)}</td>
                  <td className="py-0.5 pr-3 text-right">{num(w.sharesSold)}</td>
                  <td className="py-0.5 text-right">{num(w.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-muted">
            Nasdaq holds {num(i.totalRecords)} insider records for this company in all; its page listed {num(d.tradesListed)} on {dayName(row.day)}. Sales include ones planned months ahead.
          </p>
        </div>
      )}
      {d.trades.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[30rem] text-left">
            <caption className="pb-1 text-left text-muted">
              Each listed trade this site has stored, newest first{d.tradesStored > d.trades.length ? ` (the latest ${d.trades.length} of ${d.tradesStored})` : ""}
            </caption>
            <thead className="text-muted">
              <tr>
                <th className="py-0.5 pr-3 font-medium">Day</th>
                <th className="py-0.5 pr-3 font-medium">Who</th>
                <th className="py-0.5 pr-3 font-medium">Role</th>
                <th className="py-0.5 pr-3 font-medium">Kind</th>
                <th className="py-0.5 pr-3 text-right font-medium">Shares</th>
                <th className="py-0.5 pr-3 text-right font-medium">Price</th>
                <th className="py-0.5 font-medium">First seen here</th>
              </tr>
            </thead>
            <tbody>
              {d.trades.map((t, k) => (
                <tr key={`${t[0]}-${t[2]}-${t[3]}-${t[4]}-${k}`} className="border-t border-border">
                  <td className="whitespace-nowrap py-0.5 pr-3 font-mono">{t[2]}</td>
                  <td className="py-0.5 pr-3">{t[0]}</td>
                  <td className="py-0.5 pr-3 text-muted">{t[1] || "–"}</td>
                  <td className="py-0.5 pr-3">{t[3] || "–"}</td>
                  <td className="py-0.5 pr-3 text-right font-mono">{num(t[4])}</td>
                  <td className="py-0.5 pr-3 text-right font-mono">{t[5] == null ? "–" : usd(t[5])}</td>
                  <td className="whitespace-nowrap py-0.5 font-mono text-muted">{typeof t[6] === "string" ? t[6].slice(0, 10) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-muted">
            The kind is Nasdaq's own label. "Option Execute" is an insider turning options received as pay into shares; "Non Open Market" means shares moved without a market trade, such as a gift or shares withheld for tax. A blank price means none was given.
          </p>
        </div>
      ) : (
        <p className="text-muted">No individual trade is stored for this stock.</p>
      )}
      <p className="text-muted">Records of what people did; this copy was read on {dayName(row.firstSeen.slice(0, 10))}. Not tested as a sign of where the price goes.</p>
    </div>
  );
}

function ChangedCell({ row }: { row: AnalystInsiderRow }) {
  const e = row.estimates;
  if (!e || e.raised == null || e.lowered == null) return <span className="text-muted">Not given</span>;
  return (
    <span className="font-mono">
      {e.raised} raised, {e.lowered} lowered
    </span>
  );
}

function InsiderCell({ row }: { row: AnalystInsiderRow }) {
  const i = row.insider;
  if (!i) return <span className="text-muted">Not given</span>;
  if (i.direction === "none") return <span className="text-muted">No trades</span>;
  return (
    <span>
      <span className="font-mono">
        {i.buys} {i.buys === 1 ? "purchase" : "purchases"}, {i.sells} {i.sells === 1 ? "sale" : "sales"}
      </span>
      {i.netShares != null && i.netShares !== 0 && (
        <span className="block text-xs text-muted">
          Net {shares(i.netShares)} shares {i.netShares > 0 ? "bought" : "sold"}
        </span>
      )}
    </span>
  );
}

/** Analysts' forecast changes and insiders' trades for the stocks the site lists, from daily copies of Nasdaq's pages. */
export function AnalystInsider() {
  const fetchBoard = useServerFn(loadAnalystInsiderBoard);
  const [load, setLoad] = useState<AnalystInsiderLoad | null | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);

  const board = load?.board ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Analysts' forecasts and insiders' trades</h2>
        <Pill tone="muted">Records only, not tested</Pill>
      </div>
      <p className="mt-1 text-sm text-muted">
        For each stock the site lists: whether analysts' average forecast of profit per share went up or down over the past month and how many analysts changed theirs, and what the company's own officers and directors bought and sold in the last three months. This site saves a copy of Nasdaq's pages at most once a day for each stock, so the history starts on the day each stock was first read. These are records of what people did. This site has not tested whether they say anything about where a share price goes next.
      </p>

      {load === undefined && <p className="mt-3 text-sm text-muted">Loading.</p>}
      {load === null && <p className="mt-3 text-sm text-muted">This could not be loaded just now.</p>}
      {load && !board && <ReadFailed what="Analysts and insiders" detail={load.unavailable} className="mt-3" />}
      {board?.refusal && (
        <p className="mt-3 text-sm text-down">
          Nasdaq turned this site away on {dayName(board.refusal.at.slice(0, 10))}, so these figures are no longer being updated.
        </p>
      )}
      {board && !board.rows.length && <p className="mt-3 text-sm text-muted">No copies have been saved yet. The first ones appear after the collector's next few runs.</p>}

      {board && board.rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          {/* tabs37: the stock stays in view while the forecast and insider columns scroll sideways on a phone. */}
          <table className="first-frozen w-full min-w-[36rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Stock</th>
                <th className="py-1 pr-3 font-medium">Forecast over the past month</th>
                <th className="py-1 pr-3 font-medium">Analysts who changed it</th>
                <th className="py-1 font-medium">Insiders, last 3 months</th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((row) => (
                <Fragment key={row.symbol}>
                <tr className="border-t border-border align-top">
                  <td className="py-2 pr-3">
                    <button type="button" className="text-left underline-offset-2 hover:underline" aria-expanded={open === row.symbol} onClick={() => setOpen(open === row.symbol ? null : row.symbol)}>
                      <span className="font-mono font-semibold">{row.symbol}</span>
                      {row.name && <span className="block max-w-[12rem] truncate text-xs text-muted">{row.name}</span>}
                    </button>
                  </td>
                  <td className="py-2 pr-3">
                    <ForecastCell row={row} />
                  </td>
                  <td className="py-2 pr-3">
                    <ChangedCell row={row} />
                  </td>
                  <td className="py-2">
                    <InsiderCell row={row} />
                  </td>
                </tr>
                {open === row.symbol && (
                  <tr>
                    <td colSpan={4} className="pb-3">
                      <p className="max-w-xl text-xs text-muted">{row.note}</p>
                      <StoredDetailBlock row={row} />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {board && (
        <p className="mt-3 text-xs text-muted">
          Source: Nasdaq's public quote pages (analyst figures from Zacks Investment Research; insider trades from the insiders' own filings). {board.watchedWithCopy} of {board.watched} listed stocks have a copy from the last seven days{board.newestDay ? `, the newest from ${dayName(board.newestDay)}` : ""}. Funds are left out. Many insider sales are planned months ahead or made to pay taxes on shares received as pay. Tap a stock for the full note, both forecast periods, the 12-month insider count and each listed trade.
        </p>
      )}
    </section>
  );
}

export default AnalystInsider;
