import { signedMinus } from "@/lib/signed-text";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { LiveQuote } from "@/components/ui/live-quote";
import { nyTime } from "@/lib/feed-freshness";
import { loadOptionChain, type ChainLoad } from "@/lib/options-chain.functions";
import { atmIv, atmRow, blankChainColumns, CHAIN_COLUMNS, expectedMoveAtSpot, ivMove, ladder, newestQuote, ratios, unusualActivity, UNUSUAL_MIN_VOLUME, type ChainColumn } from "@/lib/options-chain";
import { chainRead } from "@/lib/options-chain-read";
import type { LiveContract } from "@/lib/outside/alpaca-options";
import { useOnScreen } from "@/lib/use-stream-price";
import { ReadAt } from "@/components/ui/read-at";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const usd = (x: number | null | undefined) => (ok(x) ? `$${x.toFixed(2)}` : "–");
const px = (x: number | null | undefined) => (ok(x) ? x.toFixed(2) : "–");
const pct = (x: number | null | undefined, d = 1) => (ok(x) ? `${(x * 100).toFixed(d)}%` : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const g = (x: number | null | undefined, d = 3) => (ok(x) ? signedMinus(x, d, { plus: false }) : "–");
const ratio = (x: number | null | undefined) => (ok(x) ? x.toFixed(2) : "–");
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const clock = (ms: number | null | undefined) => (ok(ms) ? nyTime(ms) : "–");

/** Strikes shown each side of the at-the-money strike before "show all". */
const NEAR = 10;

/**
 * Full option chain for one stock: expiries, the strike ladder with bid/ask/last, volume, open interest, IV and the
 * greeks (each quote with its time), the at-the-money IV, put/call ratios, the straddle's expected move, the IV term
 * structure and unusual activity. Reads Alpaca's indicative feed through the server; refreshes every 15 seconds in
 * market hours while it is on screen and the tab is visible. Display only: nothing here is a pick or a test result.
 */
export function OptionsChain({ symbol: fixed, pickable = false }: { symbol?: string; pickable?: boolean }) {
  const fetchChain = useServerFn(loadOptionChain);
  const [symbol, setSymbol] = useState(fixed ?? "SPY");
  const [draft, setDraft] = useState(fixed ?? "SPY");
  const [expiry, setExpiry] = useState<string | null>(null);
  const [load, setLoad] = useState<ChainLoad | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(box);

  useEffect(() => {
    if (fixed) {
      setSymbol(fixed);
      setDraft(fixed);
      setExpiry(null);
    }
  }, [fixed]);

  useEffect(() => {
    setLoad(null);
  }, [symbol]);

  const refreshMs = load?.view?.refreshMs ?? 15_000;
  // The first read happens whether or not the section is on screen (it used to wait for a scroll, so a page read
  // without scrolling showed "Loading the chain…" for ever); refreshes only run while it is on screen. Every read has
  // a budget: past it the box says "Not read: …" instead of loading on.
  const first = load == null;
  useEffect(() => {
    if (!onScreen && !first) return;
    let alive = true;
    let timer = 0;
    const run = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        timer = window.setTimeout(run, refreshMs);
        return;
      }
      setBusy(true);
      try {
        const got = await chainRead(() => fetchChain({ data: { symbol, expiry } }));
        if (!alive) return;
        // A failed refresh keeps the chain already shown; a failed first read shows its reason.
        setLoad((cur) => (got.view || !cur?.view ? got : cur));
      } finally {
        if (alive) setBusy(false);
      }
      if (alive && onScreen) timer = window.setTimeout(run, refreshMs);
    };
    void run();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `first` only gates the first read; it is not a refresh trigger
  }, [symbol, expiry, onScreen, refreshMs, fetchChain]);

  const view = load?.view ?? null;
  const rows = useMemo(() => (view && view.expiry ? ladder(view.contracts, view.expiry) : []), [view]);
  const atm = useMemo(() => (view ? atmRow(rows, view.spot) : null), [rows, view]);
  const move = view ? expectedMoveAtSpot(rows, view.spot) : null;
  const iv = atmIv(atm);
  const dte = view?.expiries.find((e) => e.expiry === view.expiry)?.dte ?? null;
  const r = useMemo(() => (view ? ratios(view.contracts) : null), [view]);
  const unusual = useMemo(() => (view ? unusualActivity(view.contracts) : []), [view]);
  const quoteAt = view ? newestQuote(view.contracts) : null;
  const atmIndex = atm ? rows.indexOf(atm) : -1;
  const blank = useMemo(() => (view ? blankChainColumns(rows, { expiry: view.expiry, today: view.today ?? "", marketOpen: view.marketOpen ?? view.refreshMs < 60_000, oiNote: view.openInterest.note }) : null), [rows, view]);
  const cols = CHAIN_COLUMNS.filter((h) => !blank?.hidden.has(h));
  const shown = showAll || atmIndex < 0 ? rows : rows.slice(Math.max(0, atmIndex - NEAR), atmIndex + NEAR + 1);
  const term = (view?.term ?? []).filter((t) => t.atmIv != null).map((t) => ({ expiry: t.expiry, label: `${day(t.expiry)} (${t.dte}d)`, iv: Math.round((t.atmIv ?? 0) * 1000) / 10, move: t.moveFraction != null ? Math.round(t.moveFraction * 1000) / 10 : null }));

  return (
    <section ref={box} className="mt-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Option chain{view ? ` · ${view.symbol}` : ""}</h2>
        {pickable && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const s = draft.trim().toUpperCase();
              if (/^[A-Z]{1,5}(\.[A-Z])?$/.test(s)) {
                setSymbol(s);
                setExpiry(null);
                setShowAll(false);
              }
            }}
          >
            <label className="text-xs text-muted" htmlFor="chain-symbol">Stock</label>
            <input id="chain-symbol" value={draft} onChange={(e) => setDraft(e.target.value)} className="h-9 w-24 rounded-md border border-border bg-bg px-2 font-mono text-sm uppercase" maxLength={7} />
            <button type="submit" className="h-9 rounded-md border border-border px-3 text-sm hover:bg-surface-2">Show</button>
          </form>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">
        Alpaca indicative feed — derived from OPRA, not the consolidated OPRA quote; trades are 15 minutes late. Not real time. {busy ? "Reading…" : view ? <><ReadAt at={view.readAt} every={view.refreshMs} />, refreshed every {Math.round(view.refreshMs / 1000)} s while shown.</> : ""}
      </p>

      {!load && <p className="mt-3 text-sm text-muted">Loading the chain…</p>}
      {load && !view && <p className="mt-3 text-sm text-muted">{load.unavailable}</p>}

      {view && (
        <>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <span>
              <span className="text-muted">Stock </span>
              <LiveQuote id={view.symbol} kind="equity" fallback={{ price: view.spot, asOf: view.spotAt }} />
            </span>
            <span title="Mean of the at-the-money call's and put's implied volatility for this expiry">
              <span className="text-muted">ATM IV </span>
              <span className="font-mono">{pct(iv)}</span>
            </span>
            <span title={`Call mid + put mid priced at the share price: the move to expiry the straddle prices, either way. ${move?.method === "interpolated" ? "Interpolated between the strikes either side of the price" : move?.method === "less exercise value" ? `The ${move.strike} straddle less its in-the-money leg's exercise value` : "At the strike"}, so the part of an off-price straddle that is exercise value, not expected move, is left out.`}>
              <span className="text-muted">Expected move </span>
              <span className="font-mono">{move ? `±${usd(move.dollars)} (±${pct(move.fraction)})` : "–"}</span>
              {dte != null && <span className="text-muted"> by {view.expiry ? day(view.expiry) : ""} ({dte}d)</span>}
            </span>
            <span>
              <span className="text-muted">Put/call volume </span>
              <span className="font-mono">{ratio(r?.putCallVolume)}</span>
              <span className="text-muted"> ({whole(r?.putVolume)} / {whole(r?.callVolume)})</span>
            </span>
            <span title={view.openInterest.date ? `Open interest as of ${view.openInterest.date}` : "Open interest"}>
              <span className="text-muted">Put/call open interest </span>
              <span className="font-mono">{ratio(r?.putCallOi)}</span>
            </span>
            <span>
              <span className="text-muted">Newest quote </span>
              <span className="font-mono">{clock(quoteAt)}</span>
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            Stock price: Yahoo stream while it ticks, else {view.spotSource} at {clock(view.spotAt)}. Volume is today's on the indicative feed; open interest is the previous day's ({view.openInterest.date ?? "date not given"}) from Alpaca's contracts list{view.openInterest.note ? ` — ${view.openInterest.note}` : ""}. Ratios cover the strikes shown within 20% of the price.{view.truncated ? " Some contracts were not read (page limit), so totals are low." : ""}
          </p>

          <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Expiry">
            {view.expiries.map((e) => (
              <button
                key={e.expiry}
                type="button"
                role="tab"
                aria-selected={e.expiry === view.expiry}
                onClick={() => {
                  setExpiry(e.expiry);
                  setShowAll(false);
                }}
                className={`min-h-9 rounded-md border px-2 text-xs ${e.expiry === view.expiry ? "border-primary bg-primary text-primary-ink" : "border-border hover:bg-surface-2"}`}
              >
                {day(e.expiry)} <span className="opacity-70">{e.dte}d</span>
              </button>
            ))}
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[1100px] border-collapse font-mono text-xs tabular-nums">
              <thead>
                <tr className="text-muted">
                  <th colSpan={cols.length} className="border-b border-border py-1 text-left font-sans font-semibold">Calls</th>
                  <th className="border-b border-border py-1 font-sans font-semibold">Strike</th>
                  <th colSpan={cols.length} className="border-b border-border py-1 text-right font-sans font-semibold">Puts</th>
                </tr>
                <tr className="text-muted">
                  {cols.map((h) => <th key={`c${h}`} className="px-1 py-1 text-right font-normal">{h}</th>)}
                  <th className="px-2 py-1 font-normal" />
                  {cols.map((h) => <th key={`p${h}`} className="px-1 py-1 text-right font-normal">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const isAtm = atm?.strike === row.strike;
                  return (
                    <tr key={row.strike} className={`border-t border-border/50 ${isAtm ? "bg-surface-2" : ""}`}>
                      <Side c={row.call} itm={row.strike < view.spot} cols={cols} />
                      <td className={`px-2 py-1 text-center font-semibold ${isAtm ? "text-primary" : ""}`}>{Number.isInteger(row.strike) ? row.strike.toFixed(0) : row.strike.toFixed(2)}</td>
                      <Side c={row.put} itm={row.strike > view.spot} cols={cols} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > shown.length || showAll ? (
            <button type="button" onClick={() => setShowAll((s) => !s)} className="mt-2 min-h-9 text-xs text-primary hover:underline">
              {showAll ? `Show the ${NEAR * 2 + 1} strikes nearest the price` : `Show all ${rows.length} strikes`}
            </button>
          ) : null}
          {blank?.reasons.length ? <p className="mt-1 text-xs text-muted">Left out, blank on every row: {blank.reasons.join(" ")}</p> : null}
          <p className="mt-1 text-xs text-muted">Shaded strikes are in the money. "Quote" is the time of each contract's indicative quote (ET). Δ delta, Γ gamma, Θ theta (per day), V vega (per 1 point of IV), from Alpaca.</p>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">IV term structure</h3>
              <p className="text-xs text-muted">At-the-money IV by expiry (strikes within 6% of the price), read {clock(view.overviewAt)}.</p>
              {term.length >= 2 ? (
                <div className="mt-2 h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={term} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke="var(--color-border)" strokeDasharray="2 4" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 10 }} width={36} unit="%" domain={["auto", "auto"]} />
                      <Tooltip formatter={(v: number, name: string) => [`${v}%`, name === "iv" ? "ATM IV" : "Straddle move"]} />
                      <Line type="monotone" dataKey="iv" stroke="var(--color-primary)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted">– Fewer than two expiries had an at-the-money IV in this read, so there is no line to draw.</p>
              )}
              {view.expiry && dte != null && iv != null && (
                <p className="mt-1 text-xs text-muted">For comparison, ATM IV over {dte} days implies about ±{usd(ivMove(iv, dte, view.spot))} (one standard deviation); the straddle costs {usd(move?.dollars)}, which prices the average size of the move either way. With a bell-shaped move the average size is about 0.8 of one standard deviation, so a straddle near 80% of the first figure is normal, not cheap.</p>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold">Unusual activity · {view.expiry ? day(view.expiry) : ""}</h3>
              <p className="text-xs text-muted">Today's volume above the previous day's open interest, at least {UNUSUAL_MIN_VOLUME} contracts, largest premium first. Untested — shown as context, not used in any score.</p>
              {unusual.length ? (
                <table className="mt-2 w-full font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="text-muted">
                      <th className="text-left font-normal">Contract</th>
                      <th className="text-right font-normal">Volume (contracts)</th>
                      <th className="text-right font-normal">Open interest (contracts)</th>
                      <th className="text-right font-normal">Vol/OI</th>
                      <th className="text-right font-normal">Premium</th>
                      <th className="text-right font-normal">Last trade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unusual.map((u) => (
                      <tr key={u.contract.id} className="border-t border-border/50">
                        <td>{u.contract.strike} {u.contract.type === "C" ? "call" : "put"}</td>
                        <td className="text-right">{whole(u.volume)}</td>
                        <td className="text-right">{whole(u.openInterest)}</td>
                        <td className="text-right">{ratio(u.volumeOverOi)}</td>
                        <td className="text-right">{ok(u.premium) ? `$${Math.round(u.premium).toLocaleString("en-US")}` : "–"}</td>
                        <td className="text-right">{clock(u.contract.lastAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="mt-2 text-sm text-muted">{view.openInterest.readAt ? "None in this expiry." : "– (open interest not read, so the test cannot be made)"}</p>
              )}
            </div>
          </div>

          <Fold summary="How this chain is read" className="mt-3" inset>
            <div className="space-y-2 px-4 pb-3 text-xs text-muted">
              <p>Source: Alpaca market data, option chain snapshots (data.alpaca.markets/v1beta1/options/snapshots) on the free plan's indicative feed. Alpaca's docs call it "a free derivative of the original OPRA feed": its quotes are not actual OPRA quotes and its trades are 15 minutes late. So no figure here is real time, and a bid or ask may differ from what a broker shows.</p>
              <p>The server reads the chain with its own keys (never sent to this page), keeps each answer 15 seconds while the market is open (5 minutes when shut) so every viewer shares one read, and pauses every Alpaca read for an hour after a 429 or six hours after a 401/403. Open interest is the previous trading day's, from Alpaca's contracts list, read at most every six hours.</p>
              <p>Expected move: call mid plus put mid, the price of a bet on a move either way to expiry, priced at the share price (interpolated between the strikes either side of it, or the nearest strike's straddle less the in-the-money leg's exercise value |price − strike|, which is not a move). ATM IV: the mean of that strike's call and put IV. Put/call ratios count the strikes read (within 20% of the price). Unusual activity: today's volume above the previous day's open interest; it often means new positions, but a single trade can be opening or closing.</p>
              <p>Not on the free plan: the OPRA feed (consolidated real-time quotes and trades), which Alpaca sells as Algo Trader Plus. Nothing here is advice or an order.</p>
            </div>
          </Fold>
        </>
      )}
    </section>
  );
}

function Side({ c, itm, cols }: { c: LiveContract | null; itm: boolean; cols: readonly ChainColumn[] }) {
  if (!c) return <>{cols.map((h) => <td key={h} className="px-1 py-1 text-right text-muted">–</td>)}</>;
  const bg = itm ? "bg-primary/5" : "";
  const cell: Record<ChainColumn, () => ReactNode> = {
    Bid: () => <td key="Bid" className={`px-1 py-1 text-right ${bg}`} title={ok(c.bidSize) ? `${c.bidSize} contracts` : undefined}>{px(c.bid)}</td>,
    Ask: () => <td key="Ask" className={`px-1 py-1 text-right ${bg}`} title={ok(c.askSize) ? `${c.askSize} contracts` : undefined}>{px(c.ask)}</td>,
    Last: () => <td key="Last" className={`px-1 py-1 text-right ${bg}`} title={c.lastAt ? `last trade ${clock(c.lastAt)} (15 min late)${ok(c.lastSize) ? `, ${c.lastSize} contracts` : ""}` : undefined}>{px(c.last)}</td>,
    Vol: () => <td key="Vol" className={`px-1 py-1 text-right ${bg}`}>{whole(c.volume)}</td>,
    OI: () => <td key="OI" className={`px-1 py-1 text-right ${bg}`}>{whole(c.openInterest)}</td>,
    IV: () => <td key="IV" className={`px-1 py-1 text-right ${bg}`}>{pct(c.iv)}</td>,
    "Δ": () => <td key="Δ" className={`px-1 py-1 text-right ${bg}`}>{g(c.delta, 2)}</td>,
    "Γ": () => <td key="Γ" className={`px-1 py-1 text-right ${bg}`}>{g(c.gamma, 3)}</td>,
    "Θ": () => <td key="Θ" className={`px-1 py-1 text-right ${bg}`}>{g(c.theta, 3)}</td>,
    V: () => <td key="V" className={`px-1 py-1 text-right ${bg}`}>{g(c.vega, 3)}</td>,
    Quote: () => <td key="Quote" className={`px-1 py-1 text-right text-muted ${bg}`}>{ok(c.quoteAt) ? new Date(c.quoteAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "–"}</td>,
  };
  return <>{cols.map((h) => cell[h]())}</>;
}
