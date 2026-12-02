import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { loadAnalystInsiderBoard, type AnalystInsiderLoad, type AnalystInsiderRow } from "@/lib/analyst-insider.functions";

// OWNER DECISION NEEDED before this section is shown on a public page: Nasdaq's terms limit its pages to personal,
// non-commercial use. The section is built but is not placed on any page.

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
      {load && !board && <p className="mt-3 text-sm text-muted">Not available here: {load.unavailable}</p>}
      {board?.refusal && (
        <p className="mt-3 text-sm text-down">
          Nasdaq turned this site away on {dayName(board.refusal.at.slice(0, 10))}, so these figures are no longer being updated.
        </p>
      )}
      {board && !board.rows.length && <p className="mt-3 text-sm text-muted">No copies have been saved yet. The first ones appear after the collector's next few runs.</p>}

      {board && board.rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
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
                <tr key={row.symbol} className="border-t border-border align-top">
                  <td className="py-2 pr-3">
                    <button type="button" className="text-left underline-offset-2 hover:underline" aria-expanded={open === row.symbol} onClick={() => setOpen(open === row.symbol ? null : row.symbol)}>
                      <span className="font-mono font-semibold">{row.symbol}</span>
                      {row.name && <span className="block max-w-[12rem] truncate text-xs text-muted">{row.name}</span>}
                    </button>
                    {open === row.symbol && <p className="mt-2 max-w-md text-xs text-muted">{row.note}</p>}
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
              ))}
            </tbody>
          </table>
        </div>
      )}
      {board && (
        <p className="mt-3 text-xs text-muted">
          Source: Nasdaq's public quote pages (analyst figures from Zacks Investment Research; insider trades from the insiders' own filings). {board.watchedWithCopy} of {board.watched} listed stocks have a copy from the last seven days{board.newestDay ? `, the newest from ${dayName(board.newestDay)}` : ""}. Funds are left out. Many insider sales are planned months ahead or made to pay taxes on shares received as pay. Tap a stock for the full note.
        </p>
      )}
    </section>
  );
}

export default AnalystInsider;
