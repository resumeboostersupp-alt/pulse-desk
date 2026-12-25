// Options round 3 (2026-12-07 late): the Options tab's chain explorer. Pick any optionable name, expiries as tabs,
// calls and puts side by side with our own IV, delta and gamma, unusual strikes marked, max pain and the expected move
// band, then the charts (IV term structure, skew smile, IV rank history, OCC put/call history for the market and the
// name, open interest by strike) and the earnings context. Display only: nothing here is a pick, advice or a test result.
import { signedMinus } from "@/lib/signed-text";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { LiveQuote } from "@/components/ui/live-quote";
import { nyTime } from "@/lib/feed-freshness";
import { loadOptionsExplorer, searchOptionNames, type ExplorerView } from "@/lib/options-explorer.functions";
import { styleOf } from "@/lib/american-option";
import { atmIndex, expiryStats, ladderOf, moveBand, NEAR_STRIKES, oiBars, printKeys, smileOf, unpack, UNTESTED_CONTEXT, type Leg } from "@/lib/options-explorer";
import { IV_RANK_MIN_DAYS, UNUSUAL_STRIKE } from "@/lib/options-card";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const px = (x: number | null | undefined) => (ok(x) ? x.toFixed(2) : "–");
const usd = (x: number | null | undefined) => (ok(x) ? `$${x.toFixed(2)}` : "–");
const pct = (x: number | null | undefined, d = 1) => (ok(x) ? `${(x * 100).toFixed(d)}%` : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const strikeText = (k: number) => (Number.isInteger(k) ? k.toFixed(0) : k.toFixed(2));
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–";
};
const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? `${day(new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" }))} ${nyTime(t)}` : "–";
};
const nyToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const STORE_KEY = "pd-options-explorer-symbol";

/** The chain explorer card. `initial` is the first symbol (default: the last one viewed, else SPY). */
export function OptionsExplorer({ initial }: { initial?: string }) {
  const fetchView = useServerFn(loadOptionsExplorer);
  const search = useServerFn(searchOptionNames);
  const [symbol, setSymbol] = useState(initial ?? "SPY");
  const [draft, setDraft] = useState(initial ?? "SPY");
  const [hits, setHits] = useState<Array<{ s: string; n: string }>>([]);
  const [view, setView] = useState<ExplorerView | null | undefined>(undefined);
  const [expiry, setExpiry] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  // The last symbol viewed is kept in this browser (and in the address as ?ox=).
  useEffect(() => {
    if (started.current || initial) return;
    started.current = true;
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("ox");
      const kept = fromUrl ?? window.localStorage.getItem(STORE_KEY);
      if (kept && /^[A-Z]{1,5}(\.[A-Z])?$/.test(kept)) {
        setSymbol(kept);
        setDraft(kept);
      }
    } catch {
      /* storage off */
    }
  }, [initial]);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    setView(undefined);
    setExpiry(null);
    setShowAll(false);
    fetchView({ data: { symbol } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null))
      .finally(() => alive && setBusy(false));
    try {
      window.localStorage.setItem(STORE_KEY, symbol);
      const u = new URL(window.location.href);
      if (u.searchParams.get("tab") === "options") {
        u.searchParams.set("ox", symbol);
        window.history.replaceState(window.history.state, "", u.toString());
      }
    } catch {
      /* storage off */
    }
    return () => {
      alive = false;
    };
  }, [symbol, fetchView]);

  // The unusual feed's "open its chain" button.
  useEffect(() => {
    const on = (e: Event) => {
      const s = String((e as CustomEvent<string>).detail ?? "").toUpperCase();
      if (/^[A-Z]{1,5}(\.[A-Z])?$/.test(s)) {
        setSymbol(s);
        setDraft(s);
      }
    };
    window.addEventListener("pd-options-explorer", on);
    return () => window.removeEventListener("pd-options-explorer", on);
  }, []);

  // Search as you type (symbol or company name), a short pause between keys.
  useEffect(() => {
    const q = draft.trim();
    if (q.length < 1 || q.toUpperCase() === symbol) {
      setHits([]);
      return;
    }
    const t = window.setTimeout(() => {
      search({ data: { q } })
        .then(setHits)
        .catch(() => setHits([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [draft, symbol, search]);

  const chain = view?.chain ?? null;
  const today = nyToday();
  const rate = view?.rate.value ?? 0.04;
  const contracts = useMemo(() => (chain ? unpack(chain) : []), [chain]);
  // US stock options are American (early exercise priced in by a binomial tree); cash-settled index options are European.
  const style = styleOf(chain?.symbol);
  const stats = useMemo(() => (chain ? expiryStats(contracts, chain.spot, today, rate, style) : []), [chain, contracts, today, rate, style]);
  const chosen = expiry && stats.some((s) => s.expiry === expiry) ? expiry : (stats.find((s) => s.dte >= 1)?.expiry ?? stats[0]?.expiry ?? null);
  const stat = stats.find((s) => s.expiry === chosen) ?? null;
  const prints = useMemo(() => printKeys(view?.prints ?? []), [view?.prints]);
  const rungs = useMemo(() => (chain && chosen ? ladderOf({ contracts, expiry: chosen, spot: chain.spot, today, rate, printIds: prints, style }) : []), [chain, contracts, chosen, today, rate, prints, style]);
  const atm = chain ? atmIndex(rungs, chain.spot) : -1;
  const shown = showAll || atm < 0 ? rungs : rungs.slice(Math.max(0, atm - NEAR_STRIKES), atm + NEAR_STRIKES + 1);
  const band = stat && chain ? moveBand(stat, chain.spot) : null;
  const smile = useMemo(() => (chain ? smileOf(rungs, chain.spot).map((p) => ({ strike: p.strike, put: p.side === "put" ? Math.round(p.iv * 1000) / 10 : null, call: p.side === "call" ? Math.round(p.iv * 1000) / 10 : null })) : []), [rungs, chain]);
  const bars = useMemo(() => (chain ? oiBars(rungs, chain.spot) : []), [rungs, chain]);
  const term = stats.filter((s) => s.atmIv != null && s.dte >= 1).map((s) => ({ label: `${day(s.expiry)} (${s.dte}d)`, iv: Math.round(s.atmIv! * 1000) / 10 }));
  const unusualCount = rungs.reduce((a, r) => a + (r.call?.unusual ? 1 : 0) + (r.put?.unusual ? 1 : 0), 0);

  const pick = (s: string) => {
    const t = s.trim().toUpperCase();
    if (/^[A-Z]{1,5}(\.[A-Z])?$/.test(t)) {
      setSymbol(t);
      setDraft(t);
      setHits([]);
    }
  };

  return (
    <section id="options-explorer" className="mb-4 scroll-mt-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Chain explorer{view?.symbol ? ` · ${view.symbol}` : ""}
          {view?.name && <span className="ml-2 text-sm font-normal text-muted">{view.name}</span>}
        </h2>
        <form
          className="relative flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            pick(hits[0] && hits[0].s !== draft.trim().toUpperCase() && !/^[A-Z]{1,5}$/.test(draft.trim().toUpperCase()) ? hits[0].s : draft);
          }}
        >
          <label className="text-xs text-muted" htmlFor="ox-search">Stock or fund</label>
          <input id="ox-search" value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" placeholder="Symbol or name" className="h-9 w-40 rounded-md border border-border bg-bg px-2 text-sm" maxLength={40} />
          <button type="submit" className="h-9 rounded-md border border-border px-3 text-sm hover:bg-surface-2">Show</button>
          {hits.length > 0 && (
            <ul className="absolute right-0 top-10 z-20 max-h-72 w-72 overflow-auto rounded-md border border-border bg-surface text-sm shadow-lg" role="listbox">
              {hits.map((h) => (
                <li key={h.s}>
                  <button type="button" className="flex w-full min-h-9 items-baseline gap-2 px-2 py-1 text-left hover:bg-surface-2" onClick={() => pick(h.s)}>
                    <span className="font-mono font-semibold">{h.s}</span>
                    <span className="truncate text-xs text-muted">{h.n}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>
      </div>
      <Fold summary="How this is worked out" hint="the source, how volatility and the Greeks are estimated, the rate used" className="mt-2" inset>
      <p className="text-xs text-muted">
        Nasdaq's delayed option chain, read by the site's one Nasdaq option reader (at most once an hour per stock, never faster than its pacing). Implied volatility is our own estimate from each quote's mid with early exercise priced in ({style === "european" ? "European-style index options: Black-Scholes" : "American-style: a 200-step binomial tree"}; no dividend yield, which the site does not hold), and delta and gamma are Black-Scholes at that volatility; Nasdaq gives none. Rate {pct(view?.rate.value, 2)}: {view?.rate.source ?? "–"}{view?.rate.asOf ? `, ${day(view.rate.asOf)}` : ""}.
      </p>
      </Fold>
      <p className="mt-1 text-xs text-muted">Not advice and not a trade signal.</p>

      {view === undefined && <p className="mt-3 min-h-[100dvh] text-sm text-muted">{busy ? `Reading ${symbol}… a chain not stored in the last hour is read now, which can take a few seconds.` : "Loading…"}</p>}
      {view === null && <p className="mt-3 text-sm text-muted">The explorer did not load (the database or the server did not answer). Try again shortly.</p>}
      {view && !chain && <p className="mt-3 text-sm text-muted">{view.note}</p>}

      {view && chain && (
        <>
          {view.note && <p className="mt-2 rounded-md border border-border bg-bg p-2 text-xs text-muted">{view.note}</p>}
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <span>
              <span className="text-muted">Price </span>
              <LiveQuote id={chain.symbol} kind="equity" fallback={{ price: chain.spot, asOf: Date.parse(chain.readAt) }} />
            </span>
            <span title="Nasdaq's last trade as the chain was read; the figures below are priced against it">
              <span className="text-muted">Chain priced at </span>
              <span className="font-mono">{usd(chain.spot)}</span>
              <span className="text-muted"> (last trade {day(chain.lastTradeOn)}, read {when(chain.readAt)})</span>
            </span>
            <span title="Mean of the at-the-money call's and put's implied volatility, our estimate">
              <span className="text-muted">ATM IV </span>
              <span className="font-mono">{pct(stat?.atmIv)}</span>
            </span>
            <span title={`Call mid + put mid priced at the share price: the move to expiry the straddle prices, either way. ${stat?.straddleMethod === "interpolated" ? "Interpolated between the strikes either side of the price" : stat?.straddleMethod === "less exercise value" ? "The nearest strike's straddle less its in-the-money leg's exercise value" : "At the strike"}${stat?.straddleAtStrike != null && stat.atmStrike != null ? `; the ${stat.atmStrike} straddle itself costs ${usd(stat.straddleAtStrike)}` : ""}.`}>
              <span className="text-muted">Expected move </span>
              <span className="font-mono">{band ? `±${usd(stat?.straddle)} (±${pct(band.fraction)}) → ${usd(band.low)}–${usd(band.high)}` : "–"}</span>
            </span>
            <span title="The strike where this expiry's options would pay their holders least at expiry (open interest weighted)">
              <span className="text-muted">Max pain </span>
              <span className="font-mono">{ok(stat?.maxPain) ? usd(stat!.maxPain) : "–"}</span>
            </span>
            <span>
              <span className="text-muted">Put/call volume </span>
              <span className="font-mono">{stat && stat.callVolume > 0 ? (stat.putVolume / stat.callVolume).toFixed(2) : "–"}</span>
              <span className="text-muted"> · OI </span>
              {stat && stat.callOi != null && stat.putOi != null ? (
                <span className="font-mono" title={stat.oiCoverage < 1 ? `${Math.round((1 - stat.oiCoverage) * 100)}% of this expiry's contracts show "--" for open interest on Nasdaq, counted as none open, as the options card counts them.` : undefined}>{stat.callOi > 0 ? (stat.putOi / stat.callOi).toFixed(2) : "–"}</span>
              ) : (
                <span className="text-muted">no contracts</span>
              )}
            </span>
          </div>

          <div className="mt-3 flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Expiry">
            {stats.map((s) => (
              <button
                key={s.expiry}
                type="button"
                role="tab"
                aria-selected={s.expiry === chosen}
                onClick={() => {
                  setExpiry(s.expiry);
                  setShowAll(false);
                }}
                className={`min-h-9 shrink-0 rounded-md border px-2 text-xs ${s.expiry === chosen ? "border-primary bg-primary text-primary-ink" : "border-border hover:bg-surface-2"}`}
              >
                {day(s.expiry)} <span>{s.dte}d</span>
              </button>
            ))}
          </div>

          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse font-mono text-xs tabular-nums sm:min-w-[900px]">
              <thead>
                <tr className="text-muted">
                  <th colSpan={8} className="border-b border-border py-1 text-left font-sans font-semibold">Calls</th>
                  <th className="border-b border-border py-1 font-sans font-semibold">Strike</th>
                  <th colSpan={8} className="border-b border-border py-1 text-right font-sans font-semibold">Puts</th>
                </tr>
                <tr className="text-muted">
                  {HEAD.map((h) => (
                    <th key={`c${h.k}`} className={`px-1 py-1 text-right font-normal ${h.wide ? "hidden sm:table-cell" : ""}`} title={h.title}>
                      {h.k}
                    </th>
                  ))}
                  <th className="px-2 py-1 font-normal" />
                  {HEAD.map((h) => (
                    <th key={`p${h.k}`} className={`px-1 py-1 text-right font-normal ${h.wide ? "hidden sm:table-cell" : ""}`} title={h.title}>
                      {h.k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => {
                  const isAtm = rungs[atm]?.strike === r.strike;
                  const inBand = band && r.strike >= band.low && r.strike <= band.high;
                  const pain = stat?.maxPain === r.strike;
                  return (
                    <tr key={r.strike} className={`border-t border-border/50 ${isAtm ? "bg-surface-2" : ""}`} data-row={i}>
                      <Side leg={r.call} itm={r.strike < chain.spot} />
                      <td className={`px-2 py-1 text-center font-semibold ${isAtm ? "text-primary" : ""} ${inBand ? "border-x-2 border-primary/40" : ""}`} title={[isAtm ? "Nearest the price" : "", inBand ? "Inside the expected move band" : "", pain ? "Max pain" : ""].filter(Boolean).join(" · ") || undefined}>
                        {strikeText(r.strike)}
                        {pain && <span className="ml-1 text-[10px] text-primary">MP</span>}
                      </td>
                      <Side leg={r.put} itm={r.strike > chain.spot} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(rungs.length > shown.length || showAll) && (
            <button type="button" onClick={() => setShowAll((s) => !s)} className="mt-2 min-h-9 text-xs text-primary hover:underline">
              {showAll ? `Show the ${NEAR_STRIKES * 2 + 1} strikes nearest the price` : `Show all ${rungs.length} strikes`}
            </button>
          )}
          <p className="mt-1 text-xs text-muted">
            Shaded: in the money. Strikes framed in colour sit inside the expected move band; MP marks max pain. <span className="rounded bg-primary/25 px-1">Highlighted</span> volume: a ranked unusual print today ({view.prints.length} for {chain.symbol}{view.printsDay ? ` on ${day(view.printsDay)}` : ""}) or volume more than {UNUSUAL_STRIKE.minVolume} and more than {UNUSUAL_STRIKE.volOi}x open interest ({unusualCount} in this expiry). On a phone the last-trade, delta and gamma columns are hidden. {chain.totalRecord != null && chain.rowsRead < chain.totalRecord ? `This chain was cut at the reader's page limit (${whole(chain.rowsRead)} of ${whole(chain.totalRecord)} strike rows), so the farthest expiries may be missing.` : ""} {UNTESTED_CONTEXT}
          </p>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Chart title="Open interest by strike" note={`${day(chosen)} expiry, strikes within 25% of the price. Lines: price (solid), max pain (dashed); shaded: the expected move band. Open interest is Nasdaq's (the previous day's count).`} empty={bars.length ? null : "No open interest listed for this expiry."}>
              <BarChart data={bars} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="2 4" vertical={false} />
                <XAxis dataKey="strike" tick={{ fontSize: 10 }} type="number" domain={["dataMin", "dataMax"]} />
                <YAxis tick={{ fontSize: 10 }} width={44} />
                <Tooltip formatter={(v: number, n: string) => [whole(v), n]} labelFormatter={(k) => `Strike ${k}`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {band && <ReferenceArea x1={band.low} x2={band.high} fill="var(--color-primary)" fillOpacity={0.08} />}
                <ReferenceLine x={chain.spot} stroke="var(--color-fg)" />
                {ok(stat?.maxPain) && <ReferenceLine x={stat!.maxPain!} stroke="var(--color-muted)" strokeDasharray="4 3" />}
                <Bar dataKey="calls" name="Calls" fill="var(--color-up)" isAnimationActive={false} />
                <Bar dataKey="puts" name="Puts" fill="var(--color-down)" isAnimationActive={false} />
              </BarChart>
            </Chart>
            <Chart title="Skew smile" note={`Our IV by strike, ${day(chosen)}: out-of-the-money puts below the price, calls above.`} empty={smile.length >= 3 ? null : "Too few two-sided quotes in this expiry to draw the smile."}>
              <LineChart data={smile} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="2 4" vertical={false} />
                <XAxis dataKey="strike" tick={{ fontSize: 10 }} type="number" domain={["dataMin", "dataMax"]} />
                <YAxis tick={{ fontSize: 10 }} width={36} unit="%" domain={["auto", "auto"]} />
                <Tooltip formatter={(v: number, n: string) => [`${v}%`, n]} labelFormatter={(k) => `Strike ${k}`} />
                <ReferenceLine x={chain.spot} stroke="var(--color-fg)" />
                <Line dataKey="put" name="Puts" stroke="var(--color-down)" dot={{ r: 1.5 }} connectNulls isAnimationActive={false} />
                <Line dataKey="call" name="Calls" stroke="var(--color-up)" dot={{ r: 1.5 }} connectNulls isAnimationActive={false} />
              </LineChart>
            </Chart>
            <Chart title="IV term structure" note="At-the-money IV by expiry, our estimate (expiries with a day or more left)." empty={term.length >= 2 ? null : "Fewer than two expiries carry an at-the-money IV."}>
              <LineChart data={term} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="2 4" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10 }} width={36} unit="%" domain={["auto", "auto"]} />
                <Tooltip formatter={(v: number) => [`${v}%`, "ATM IV"]} />
                <Line dataKey="iv" stroke="var(--color-primary)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
              </LineChart>
            </Chart>
            <Chart
              title="IV rank history"
              note={`The options card's 30-day IV, one stored reading per session after the close (since Dec 7, 2026), and its rank in the stock's own history; the rank needs ${IV_RANK_MIN_DAYS} stored days.`}
              empty={view.ivHistory.length >= 2 ? null : `Collecting: ${view.ivHistory.length} stored day${view.ivHistory.length === 1 ? "" : "s"} for ${chain.symbol} so far (one is added after each close once its chain is read).`}
            >
              <LineChart data={view.ivHistory.map((h) => ({ day: day(h.day), iv: Math.round(h.iv * 1000) / 10, rank: h.ivr != null ? Math.round(h.ivr * 100) : null }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="2 4" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis yAxisId="iv" tick={{ fontSize: 10 }} width={36} unit="%" domain={["auto", "auto"]} />
                <YAxis yAxisId="rank" orientation="right" tick={{ fontSize: 10 }} width={30} domain={[0, 100]} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="iv" dataKey="iv" name="30-day IV %" stroke="var(--color-primary)" dot={false} isAnimationActive={false} />
                <Line yAxisId="rank" dataKey="rank" name="IV rank (0-100)" stroke="var(--color-muted)" dot={false} connectNulls isAnimationActive={false} />
              </LineChart>
            </Chart>
            <Chart
              title="Put/call history (OCC)"
              note={`Puts traded per call each session from OCC's daily volume file: the whole market (every underlying) and ${chain.symbol}. Newest: ${day(view.pcMarket.at(-1)?.day)}.`}
              empty={view.pcMarket.length >= 2 ? null : "Fewer than two OCC days are stored."}
            >
              <LineChart data={pcJoin(view)} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="2 4" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10 }} width={36} domain={["auto", "auto"]} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine y={1} stroke="var(--color-border)" />
                <Line dataKey="market" name="Market" stroke="var(--color-fg)" dot={false} connectNulls isAnimationActive={false} />
                <Line dataKey="name" name={chain.symbol} stroke="var(--color-primary)" dot={{ r: 1.5 }} connectNulls isAnimationActive={false} />
              </LineChart>
            </Chart>
            <EarningsBox view={view} />
          </div>

          <Fold summary="How the explorer is read" className="mt-3" inset>
            <div className="space-y-2 px-4 pb-3 text-xs text-muted">
              <p>Chain: Nasdaq's public option chain (api.nasdaq.com), the same reader the options flow step uses: one request at a time, at least 1.1 seconds apart, a refusal (403, 418, 429, 451 or a web page) stops every Nasdaq reader until a person checks. A name not stored in the last hour is read when you open it, at most once an hour per stock and at most 40 such reads an hour across the site; otherwise the stored read is shown with its time. SPY, QQQ, IWM and the liquid list are kept from the collector's own reads.</p>
              <p>Quotes are delayed. Open interest is the previous day's (OCC updates it overnight). IV is solved from the mid of bid and ask; a wide or stale quote gives a poor estimate, and a contract without both a bid and an ask has none. Delta and gamma use that IV and the rate shown.</p>
              <p>Expected move: the straddle (call mid + put mid) to the chosen expiry, priced at the share price: interpolated between the strikes either side of it, or the nearest strike's straddle less the in-the-money leg's exercise value |price − strike|, which is not a move. Put/call open interest is shown only when at least 80% of the expiry's contracts carry it. Max pain: the strike where the expiry's options would pay holders least, from open interest. Neither is a forecast that has been tested here.</p>
            </div>
          </Fold>
        </>
      )}
    </section>
  );
}

const HEAD: Array<{ k: string; title: string; wide?: boolean }> = [
  { k: "Bid", title: "Bid" },
  { k: "Ask", title: "Ask" },
  { k: "Last", title: "Last trade", wide: true },
  { k: "Vol", title: "Today's volume" },
  { k: "OI", title: "Open interest (previous day)" },
  { k: "IV", title: "Our implied volatility from the mid" },
  { k: "Δ", title: "Delta (ours)", wide: true },
  { k: "Γ", title: "Gamma per share (ours)", wide: true },
];

function Side({ leg, itm }: { leg: Leg | null; itm: boolean }) {
  if (!leg) return <>{HEAD.map((h) => <td key={h.k} className={`px-1 py-1 text-right text-muted ${h.wide ? "hidden sm:table-cell" : ""}`}>–</td>)}</>;
  const bg = itm ? "bg-primary/5" : "";
  const hi = leg.unusual ? "bg-primary/25 font-semibold" : "";
  const hiTitle = leg.unusual === "print" ? "A ranked unusual print today (see Unusual options)" : leg.unusual === "rule" ? `Volume more than ${UNUSUAL_STRIKE.minVolume} and more than ${UNUSUAL_STRIKE.volOi}x open interest` : undefined;
  return (
    <>
      <td className={`px-1 py-1 text-right ${bg}`}>{px(leg.bid)}</td>
      <td className={`px-1 py-1 text-right ${bg}`}>{px(leg.ask)}</td>
      <td className={`hidden px-1 py-1 text-right sm:table-cell ${bg}`}>{px(leg.last)}</td>
      <td className={`px-1 py-1 text-right ${bg} ${hi}`} title={hiTitle}>{whole(leg.volume)}</td>
      <td className={`px-1 py-1 text-right ${bg}`}>{whole(leg.oi)}</td>
      <td className={`px-1 py-1 text-right ${bg}`}>{pct(leg.iv)}</td>
      <td className={`hidden px-1 py-1 text-right sm:table-cell ${bg}`}>{ok(leg.delta) ? signedMinus(leg.delta, 2, { plus: false }) : "–"}</td>
      <td className={`hidden px-1 py-1 text-right sm:table-cell ${bg}`}>{ok(leg.gamma) ? leg.gamma.toFixed(3) : "–"}</td>
    </>
  );
}

function pcJoin(view: ExplorerView) {
  const name = new Map(view.pcName.map((p) => [p.day, p.ratio]));
  return view.pcMarket.map((p) => ({ day: day(p.day), market: p.ratio != null ? Math.round(p.ratio * 100) / 100 : null, name: name.has(p.day) && name.get(p.day) != null ? Math.round(name.get(p.day)! * 100) / 100 : null }));
}

function Chart({ title, note, empty, children }: { title: string; note: string; empty: string | null; children: React.ReactElement }) {
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="text-xs text-muted">{note}</p>
      {empty ? (
        <p className="mt-2 text-sm text-muted">{empty}</p>
      ) : (
        <div className="mt-2 h-52">
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function EarningsBox({ view }: { view: ExplorerView }) {
  const e = view.earnings;
  const pastPct = (x: number) => `${((Math.exp(x) - 1) * 100).toFixed(1)}%`;
  return (
    <div>
      <h3 className="text-sm font-semibold">Earnings: priced move against this stock's own past reports</h3>
      <p className="text-xs text-muted">{UNTESTED_CONTEXT} Whether option prices overstate earnings moves has not been tested on this site; this is a side-by-side, not a lean.</p>
      {!e || (!e.report && !e.past.length) ? (
        <p className="mt-2 text-sm text-muted">No earnings date and no past report moves are stored for {view.symbol} (funds have none).</p>
      ) : (
        <div className="mt-2 space-y-1 text-sm">
          <p>
            <span className="text-muted">Next report </span>
            {e.report ? `${day(e.report.date)}${e.report.timing ? `, ${e.report.timing}` : ""}` : "– (no date stored)"}
          </p>
          <p>
            <span className="text-muted">Straddle prices </span>
            <span className="font-mono">{e.implied ? `±${pct(e.implied.move)}` : "–"}</span>
            {e.implied && <span className="text-muted"> to the {day(e.implied.expiry)} expiry ({e.implied.days} days, so ordinary days are in it too)</span>}
          </p>
          <p>
            <span className="text-muted">Past report moves </span>
            {e.past.length ? (
              <>
                <span className="font-mono">median {pastPct(e.median!)}</span>
                <span className="text-muted"> over {e.past.length}: </span>
                <span className="font-mono text-xs">{e.past.map(pastPct).join(", ")}</span>
              </>
            ) : (
              "– (none stored)"
            )}
          </p>
          {e.above != null && (
            <p className="text-xs text-muted">
              {e.above} of the last {e.past.length} report moves were larger than the move priced now.
            </p>
          )}
          <p className="text-xs text-muted">{view.earningsSource}</p>
        </div>
      )}
    </div>
  );
}
