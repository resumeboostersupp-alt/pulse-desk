import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { nyTime } from "@/lib/feed-freshness";
import { loadImpliedMoveView, type ExpiryRow, type ImpliedMoveView, type StrikeCount } from "@/lib/implied-move.functions";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${(x * 100).toFixed(1)}%` : "–");
const usd = (x: number | null | undefined) => (ok(x) ? `$${x.toFixed(2)}` : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const ratio = (x: number | null | undefined) => (ok(x) ? x.toFixed(2) : "–");
const strike = (x: number | null | undefined) => (ok(x) ? `$${Number.isInteger(x) ? x.toFixed(0) : x.toFixed(2)}` : "–");
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};
// New York time, labelled, so a reader elsewhere is not misled (feed audit 2026-12-05).
const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? nyTime(t) : "–";
};
const strikes = (rows: StrikeCount[]) => (rows.length ? rows.map((s) => `${strike(s.strike)} (${whole(s.total)})`).join(", ") : "–");
const earningsWord = (r: ExpiryRow) => (r.earningsBefore == null ? "–" : r.earningsBefore ? "Yes" : "No");

/** The move option prices leave room for at the nearest expiries, with the put and call balance. Display only. */
export function ImpliedMove({ symbol, price }: { symbol: string; price: number | null }) {
  const fetchView = useServerFn(loadImpliedMoveView);
  const [view, setView] = useState<ImpliedMoveView | null | undefined>(undefined);
  // The price moves all day; the card is read once per stock with the price known at that moment, not on every tick.
  const priceRef = useRef(price);
  priceRef.current = price;
  const hasPrice = ok(price) && price > 0;
  useEffect(() => {
    let alive = true;
    setView(undefined);
    const p = priceRef.current;
    fetchView({ data: { symbol, price: ok(p) && p > 0 ? p : null } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView, symbol, hasPrice]);
  const rows = view?.rows ?? [];
  const withEarnings = rows.filter((r) => r.earningsBefore === true);
  const hasOi = rows.some((r) => r.topOi.length > 0);
  const from = view?.source === "alpaca" ? "Alpaca, quotes 15 minutes late" : view?.source === "cboe" ? "Cboe, quotes 15 minutes late" : null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">What the options market expects</h2>
      <p className="mt-1 text-xs text-muted">The size of move that option prices leave room for by each expiry, up or down. A price for uncertainty, not a forecast of direction.</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the option prices…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The option prices did not load.</p>}
      {view && (
        <>
          {view.notes.map((note) => (
            <p key={note} className="mt-2 text-xs text-muted">{note}</p>
          ))}
          {view.retryAt && <p className="mt-1 text-xs text-muted">It will try again after {when(view.retryAt)}.</p>}
          {rows.length > 0 && (
            <>
              <p className="mt-2 text-sm">
                By {day(rows[0].expiry)} option prices leave room for a move of about <span className="font-mono text-xl font-semibold">{pct(rows[0].move)}</span>
                {ok(rows[0].dollars) ? ` (${usd(rows[0].dollars)} a share)` : ""}, up or down{ok(view.price) ? `, from a share price of ${usd(view.price)}` : ""}.
              </p>
              {withEarnings.length > 0 && view.earnings && (
                <p className="mt-1 text-sm">
                  The next earnings report is expected {day(view.earnings.date)}
                  {view.earnings.timing ? `, ${view.earnings.timing}` : ""}, before the {withEarnings.length === rows.length ? (rows.length === 1 ? "expiry shown" : "expiries shown") : `${day(withEarnings[0].expiry)} expiry${withEarnings.length > 1 ? " and later ones" : ""}`}, so the implied move for {withEarnings.length === 1 ? "that date" : "those dates"} includes the earnings report.
                </p>
              )}
              {withEarnings.length === 0 && view.earnings && <p className="mt-1 text-sm text-muted">The next earnings report is expected {day(view.earnings.date)}, after every expiry shown.</p>}
              {!view.earnings && <p className="mt-1 text-xs text-muted">No date for the next earnings report is stored here, so the card cannot say whether a report falls before these expiries.</p>}
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-1 pr-2 font-normal">Expiry</th>
                      <th className="py-1 pr-2 text-right font-normal">Days</th>
                      <th className="py-1 pr-2 text-right font-normal">Strike nearest the price</th>
                      <th className="py-1 pr-2 text-right font-normal">Straddle</th>
                      <th className="py-1 pr-2 text-right font-normal">Implied move</th>
                      <th className="py-1 pr-2 text-right font-normal">Puts per call, volume</th>
                      <th className="py-1 pr-2 text-right font-normal">Puts per call, open interest</th>
                      <th className="py-1 text-right font-normal">Earnings before it</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.expiry} className="border-t border-border">
                        <td className="py-1 pr-2">{day(r.expiry)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{whole(r.days)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{strike(r.strike)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{usd(r.straddle)}</td>
                        <td className="py-1 pr-2 text-right font-mono">
                          {pct(r.move)}
                          {ok(r.dollars) ? ` · ${usd(r.dollars)}` : ""}
                        </td>
                        <td className="py-1 pr-2 text-right font-mono">{ratio(r.putCallVolume)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{ratio(r.putCallOi)}</td>
                        <td className="py-1 text-right">{earningsWord(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {view.status === "live" && (
                <Fold summary={hasOi ? "Strikes with the most open interest" : "Strikes with the most contracts traded today"} hint="calls and puts together, per expiry" className="mt-3" inset>
                  <ul className="space-y-1">
                    {rows.map((r) => (
                      <li key={r.expiry}>
                        <span className="text-muted">{day(r.expiry)}:</span> <span className="font-mono">{strikes(hasOi ? r.topOi : r.topVolume)}</span>
                        <span className="text-xs text-muted">
                          {" "}
                          · calls {whole(hasOi ? r.callOi : r.callVolume)}, puts {whole(hasOi ? r.putOi : r.putVolume)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-muted">{hasOi ? "Open interest is the number of contracts still open at that strike." : "Open interest (contracts still open) is not in this source, so these are the strikes that traded most today."} Only strikes within about a quarter of the share price are read.</p>
                </Fold>
              )}
            </>
          )}
          {view.largest.length > 0 && (
            <Fold summary="Largest contracts when last read" hint={`${view.largest.length} by volume`} className="mt-3" inset>
              <ul className="space-y-1">
                {view.largest.map((c) => (
                  <li key={c.id} className="font-mono text-xs">
                    {day(c.expiry)} {strike(c.strike)} {c.type === "C" ? "call" : "put"} · {whole(c.volume)} traded · open interest {whole(c.openInterest)}
                  </li>
                ))}
              </ul>
            </Fold>
          )}
          {view.day && (
            <p className="mt-3 text-sm">
              All expiries together on {day(view.day.day)}: {whole(view.day.calls)} calls and {whole(view.day.puts)} puts traded, <span className="font-mono">{ratio(view.day.putCall)}</span> puts for each call.
            </p>
          )}
          {view.readAt && (
            <p className="mt-2 text-xs text-muted">
              Option prices as of {when(view.readAt)}
              {from ? ` (${from})` : ""}. Read at most once an hour per stock.
            </p>
          )}
        </>
      )}
      <div className="mt-3 space-y-1 text-xs text-muted">
        <p>How to read it: the straddle is the price of one call plus one put at the strike nearest the share price. Divided by the share price, it is the move option prices have room for by that date, up or down. Puts per call above 1 means more puts than calls.</p>
        <p>An implied move is a market price for uncertainty, not a forecast of direction; the stock can move much less or much more. Nothing on this card has been tested on this site. Not advice.</p>
        <p>Why it can mislead: the quotes are 15 minutes late and wide in thinly traded options, and outside market hours they are stale; put and call counts say nothing about who bought and who sold.</p>
      </div>
    </section>
  );
}
