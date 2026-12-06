// "Big and unusual calls today" (the Options tab's lead), the per-stock "Options flow" card, big crypto option trades,
// and the options data-quality line for the Sources tab. Display only: every flag is untested and in no score.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { useWatchSymbols } from "@/components/watch-star";
import { nyTime } from "@/lib/feed-freshness";
import { eventBeforeExpiry, FLAG_WORDS, FLOW_REGISTER_ID, FLOW_RULE, FLOW_TEST, UNTESTED, type CryptoTrade, type FlowEvent } from "@/lib/options-flow";
import { loadCryptoBigTrades, loadOptionsFlow, loadStockOptionsFlow, type FlowRow, type FlowView, type StockFlowView } from "@/lib/options-flow.functions";
import type { FeedView } from "@/lib/feed-cache.server";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const pct = (x: number | null | undefined, d = 1) => (ok(x) ? `${(x * 100).toFixed(d)}%` : "–");
const ratio = (x: number | null | undefined) => (ok(x) ? x.toFixed(1) : "–");
const money = (x: number | null | undefined) => (!ok(x) ? "–" : x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);
const strike = (x: number) => `$${Number.isInteger(x) ? x.toFixed(0) : x.toFixed(2)}`;
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};
const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? nyTime(t) : "–";
};
const contract = (r: Pick<FlowRow, "strike" | "type" | "expiry">) => `${strike(r.strike)} ${r.type === "C" ? "call" : "put"}, ${day(r.expiry)}`;

function ConfirmBadge({ r }: { r: FlowRow }) {
  if (r.confirmation === "opened (confirmed next day)") return <Pill tone="up" title={`Open interest ${whole(r.openInterest)} → ${whole(r.oiAfter)} overnight`}>Opened (confirmed next day)</Pill>;
  if (r.confirmation === "likely closed/rolled") return <Pill tone="muted" title={`Open interest ${whole(r.openInterest)} → ${whole(r.oiAfter)} overnight`}>Likely closed/rolled</Pill>;
  return <span className="text-xs text-muted">–</span>;
}

/** "Earnings before expiry", "Ex-dividend before expiry": the stock's next catalyst of any kind when it falls before this contract's expiry. */
function EventPill({ next, before, earningsBefore, earningsDate }: { next: FlowEvent | null | undefined; before: boolean | null | undefined; earningsBefore?: boolean | null; earningsDate?: string | null }) {
  if (next) {
    if (before !== true) return null;
    const src = next.from === "catalysts" ? `catalysts row (Nasdaq dates${next.confirmed ? "; confirmed by a second source" : next.kind === "earnings" ? "; vendor's estimate" : ""})` : "earnings card (the catalysts row had no date ahead)";
    return (
      <span className="ml-1">
        <Pill tone="accent" title={`Next catalyst: ${next.label} ${day(next.date)}${next.timing ? `, ${next.timing}` : ""}, before this expiry. From the ${src}. ${UNTESTED}`}>{next.label} before expiry</Pill>
      </span>
    );
  }
  // Rows stored before the catalysts row was read carry only the earnings date.
  if (earningsBefore !== true) return null;
  return (
    <span className="ml-1">
      <Pill tone="accent" title={`Next earnings report ${day(earningsDate)}, before this expiry`}>Earnings before expiry</Pill>
    </span>
  );
}

type Kind = "C" | "P" | "both";

function FlowTable({ rows, showConfirm, empty }: { rows: FlowRow[]; showConfirm: boolean; empty: string }) {
  if (!rows.length) return <p className="mt-2 text-sm text-muted">{empty}</p>;
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[980px] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal">Stock</th>
            <th className="py-1 pr-2 font-normal">Contract</th>
            <th className="py-1 pr-2 text-right font-normal">Volume</th>
            <th className="py-1 pr-2 text-right font-normal">Open int.</th>
            <th className="py-1 pr-2 text-right font-normal">Vol / OI</th>
            <th className="py-1 pr-2 text-right font-normal" title="Volume x mid (or last) x 100: an estimate, not traded value">Est. premium</th>
            <th className="py-1 pr-2 text-right font-normal">OTM</th>
            <th className="py-1 pr-2 text-right font-normal">Days left</th>
            <th className="py-1 pr-2 font-normal">Side guess</th>
            {showConfirm && <th className="py-1 pr-2 font-normal">Next-day check</th>}
            <th className="py-1 pr-2 font-normal">Why flagged</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.id}`} className="border-t border-border">
              <td className="py-1 pr-2">
                <span className="font-mono font-semibold">{r.symbol}</span>
                {r.name && <span className="ml-1 text-xs text-muted">{r.name.length > 24 ? `${r.name.slice(0, 24)}…` : r.name}</span>}
              </td>
              <td className="py-1 pr-2">
                {contract(r)}
                <EventPill next={r.next} before={r.nextBefore} earningsBefore={r.earningsBefore} earningsDate={r.earningsDate} />
              </td>
              <td className="py-1 pr-2 text-right font-mono">{whole(r.volume)}</td>
              <td className="py-1 pr-2 text-right font-mono">{whole(r.openInterest)}</td>
              <td className="py-1 pr-2 text-right font-mono">{ratio(r.volOi)}</td>
              <td className="py-1 pr-2 text-right font-mono" title={r.priceFrom ? `Estimated from the ${r.priceFrom}` : "Estimated"}>{money(r.premium)}</td>
              <td className="py-1 pr-2 text-right font-mono">{ok(r.otm) ? (r.otm >= 0 ? pct(r.otm) : `ITM ${pct(-r.otm)}`) : "–"}</td>
              <td className="py-1 pr-2 text-right font-mono">{r.daysLeft}</td>
              <td className="py-1 pr-2 text-xs">{r.side === "bought-side likely" ? <Pill tone="accent" title="The last trade printed at or above the ask. There is no trade tape, so this is a guess.">Bought-side likely</Pill> : <span className="text-muted">Unknown</span>}</td>
              {showConfirm && (
                <td className="py-1 pr-2">
                  <ConfirmBadge r={r} />
                </td>
              )}
              <td className="py-1 pr-2 text-xs text-muted">{r.flags.map((f) => FLAG_WORDS[f]).join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The Options tab's lead: today's big and unusual calls (and puts, by filter), with the previous session's next-morning check. */
export function BigCallsToday() {
  const fetchView = useServerFn(loadOptionsFlow);
  const [view, setView] = useState<FlowView | null | undefined>(undefined);
  const [kind, setKind] = useState<Kind>("C");
  const [minPremium, setMinPremium] = useState(0);
  const [maxDays, setMaxDays] = useState(9999);
  const [watchOnly, setWatchOnly] = useState(false);
  const watch = useWatchSymbols();
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const entries = useMemo(() => Object.values(view?.today?.symbols ?? {}), [view]);
  const latestDay = useMemo(() => entries.map((e) => e.day).sort().pop() ?? null, [entries]);
  const keep = (r: FlowRow) => (kind === "both" || r.type === kind) && (r.premium ?? 0) >= minPremium && r.daysLeft <= maxDays && (!watchOnly || watch.has(r.symbol));
  const rows = useMemo(
    () => entries.filter((e) => e.day === latestDay).flatMap((e) => e.rows).filter(keep).sort((a, b) => (b.premium ?? 0) - (a.premium ?? 0) || b.volume - a.volume).slice(0, 150),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, latestDay, kind, minPremium, maxDays, watchOnly, watch],
  );
  const confirmed = view?.today?.confirmed ?? null;
  const confirmedRows = (confirmed?.rows ?? []).filter(keep);
  const read = entries.filter((e) => e.day === latestDay);
  const stamp = read.map((e) => e.readAt).sort().pop() ?? null;
  const intraday = read.some((e) => e.kind === "intraday");
  const byPremium = [...read].sort((a, b) => b.callPremium - a.callPremium).slice(0, 8);
  const sel = "rounded-md border border-border bg-bg px-2 py-1 text-sm";
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Big and unusual calls today</h2>
      <p className="mt-1 text-xs text-muted">
        Single option contracts that traded far beyond their open interest, carried an estimated premium of $250k or more, or burst out of a quiet short-dated strike. Read from Nasdaq's delayed option chains for a focus list of up to about 60 stocks a day (the day's unusual and busiest stocks on OCC's file, and a fixed liquid list). {UNTESTED}
      </p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the stored chains…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The stored chains did not load.</p>}
      {view?.refused && <p className="mt-2 text-sm text-down">{view.refused}. Nothing is read from that host until someone has checked; the rows below are the last ones read.</p>}
      {view && (
        <>
          <p className="mt-2 text-xs text-muted">
            {latestDay ? `Volumes for ${day(latestDay)}${intraday ? " so far (the session is open; quotes are delayed)" : ", final"}; ${read.length} chains read, latest ${when(stamp)}.` : "No chain has been read yet: the collector reads them after the first pass."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <select className={sel} value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Calls or puts">
              <option value="C">Calls</option>
              <option value="P">Puts</option>
              <option value="both">Calls and puts</option>
            </select>
            <select className={sel} value={minPremium} onChange={(e) => setMinPremium(Number(e.target.value))} aria-label="Minimum estimated premium">
              <option value={0}>Any premium</option>
              <option value={100_000}>$100k+</option>
              <option value={250_000}>$250k+</option>
              <option value={1_000_000}>$1M+ (whale)</option>
            </select>
            <select className={sel} value={maxDays} onChange={(e) => setMaxDays(Number(e.target.value))} aria-label="Expiry window">
              <option value={9999}>Any expiry</option>
              <option value={7}>Within 7 days</option>
              <option value={14}>Within 14 days</option>
              <option value={30}>Within 30 days</option>
              <option value={90}>Within 90 days</option>
            </select>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={watchOnly} onChange={(e) => setWatchOnly(e.target.checked)} /> Watchlist only{watch.size ? ` (${watch.size})` : ""}
            </label>
          </div>
          <FlowTable rows={rows} showConfirm={false} empty={latestDay ? "No contract meets these filters today." : "Nothing read yet."} />
          <p className="mt-1 text-xs text-muted">Side guess: there is no trade tape here, so "bought-side likely" only means the last trade printed at or above the ask; everything else is "unknown". Premium is estimated from the mid (or the last price), not traded value. Whether the positions were opened is checked the next morning against the open interest.</p>
          {confirmed && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold">Flagged out-of-the-money calls of {day(confirmed.day)}, checked against the next morning's open interest</h3>
              <p className="text-xs text-muted">
                Opened (confirmed next day): open interest rose by at least half the flagged volume overnight. Otherwise likely closed or rolled.
                {confirmed.pending.length ? ` Waiting for the overnight update: ${confirmed.pending.join(", ")}.` : ""}
              </p>
              <FlowTable rows={confirmedRows} showConfirm empty="No flagged call has had its next-morning check yet." />
            </div>
          )}
          {byPremium.length > 0 && (
            <Fold summary="Call and put premium by stock" hint="estimated, today's chains" className="mt-3" inset>
              <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-normal">Stock</th>
                    <th className="py-1 pr-2 text-right font-normal">Call premium</th>
                    <th className="py-1 pr-2 text-right font-normal">Put premium</th>
                    <th className="py-1 pr-2 text-right font-normal">Put / call (premium)</th>
                    <th className="py-1 pr-2 text-right font-normal" title="OCC contracts vs the stock's own average of up to 20 sessions">OCC volume vs usual</th>
                    <th className="py-1 pr-2 font-normal">Calls 3x puts on an unusual day</th>
                  </tr>
                </thead>
                <tbody>
                  {byPremium.map((e) => (
                    <tr key={e.symbol} className="border-t border-border">
                      <td className="py-1 pr-2 font-mono">{e.symbol}</td>
                      <td className="py-1 pr-2 text-right font-mono">{money(e.callPremium)}</td>
                      <td className="py-1 pr-2 text-right font-mono">{money(e.putPremium)}</td>
                      <td className="py-1 pr-2 text-right font-mono">{e.callPremium > 0 ? (e.putPremium / e.callPremium).toFixed(2) : "–"}</td>
                      <td className="py-1 pr-2 text-right font-mono">{ok(e.occMultiple) ? `${e.occMultiple.toFixed(1)}x` : "–"}</td>
                      <td className="py-1 pr-2">{e.callHeavyUnusual == null ? "–" : e.callHeavyUnusual ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </Fold>
          )}
          <Fold summary="How the flags are set" hint="method and limits" className="mt-3" inset>
            <ul className="list-disc space-y-1 pl-5">
              <li>Volume at least {FLOW_RULE.volOi}x open interest, with at least {FLOW_RULE.volOiMinVolume} contracts.</li>
              <li>Estimated premium (volume x mid x 100; the last price when there is no two-sided quote) of {money(FLOW_RULE.premium)} or more; {money(FLOW_RULE.whale)} or more is marked "whale".</li>
              <li>Short-dated burst: an out-of-the-money contract with {FLOW_RULE.shortDays} days or fewer left, at least {FLOW_RULE.burstMinVolume} contracts and at least {FLOW_RULE.burstMultiple}x the average volume of the {FLOW_RULE.burstNeighbours} nearest strikes of the same expiry (the site has no per-contract history yet).</li>
              <li>Per stock: calls at least {FLOW_RULE.callPut}x puts by volume on a day OCC's file marked unusual for that stock (3x its own average of up to 20 sessions).</li>
              <li>Next-day check: open interest is updated overnight; a rise of at least {pct(FLOW_RULE.confirmShare, 0)} of the flagged volume is shown as "opened (confirmed next day)", anything less as "likely closed/rolled".</li>
              <li>Implied volatility, where shown on a stock's card, is the site's own estimate from the mid (Black-Scholes, {pct(FLOW_RULE.rate, 0)} rate, no dividends).</li>
              <li>Source: Nasdaq's option chains (composite, delayed), one request at a time at least 1.1 seconds apart; any refusal stops every Nasdaq reader here until a person checks. Missing figures show "–".</li>
            </ul>
          </Fold>
          <Fold summary="Forward test" hint={view.tally ? `${view.tally.primary.verdict === "collecting" ? "collecting" : view.tally.primary.verdict}, ${view.tally.events} confirmed events graded` : "running, nothing graded yet"} className="mt-2" inset>
            <p>
              Registered as {FLOW_REGISTER_ID} before any record was written: stocks with a flagged out-of-the-money call confirmed by the next morning's open interest, against the same-day average of {FLOW_TEST.baseSample} sampled optionable stocks, over the {FLOW_TEST.horizon} sessions after the confirmation day. Pass: Newey-West t of at least {FLOW_TEST.bar} on the session spread, both halves positive, at least {FLOW_TEST.minEvents} events; judged at {FLOW_TEST.decideAt} events or on {day(FLOW_TEST.endDate)}; {FLOW_TEST.placeboDraws} placebo shuffles, void if more than {pct(FLOW_TEST.placeboMaxPass, 0)} pass. Flagged-but-not-confirmed stock-days are kept as a control.
            </p>
            {view.tally ? (
              <p className="mt-1 font-mono text-xs">
                {view.tally.written} stock-days written; graded: {view.tally.events} confirmed, {view.tally.notConfirmed} not confirmed; 20-session spread {pct(view.tally.primary.mean, 2)} (t {ok(view.tally.primary.t) ? view.tally.primary.t.toFixed(2) : "–"}) over {view.tally.primary.sessions} sessions; confirmed minus not confirmed {pct(view.tally.control.mean20, 2)} over {view.tally.control.sessions} sessions.
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted">Nothing graded yet: the first outcomes are due about 21 sessions after 2026-12-07.</p>
            )}
            <p className="mt-1 text-xs text-muted">Related verdicts: OCC's call share in the top fifth passed on 20 sessions of history (2026-12-05-options-lean-history); the unusual one-sided day forward test (2026-12-02-options-unusual-forward) is running. No advice, sizing or orders.</p>
          </Fold>
          <CryptoBigTrades />
        </>
      )}
    </section>
  );
}

/** Big BTC and ETH option trades from Deribit's public tape. */
export function CryptoBigTrades() {
  const fetchTrades = useServerFn(loadCryptoBigTrades);
  const [feed, setFeed] = useState<FeedView<CryptoTrade[]> | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchTrades()
      .then((v) => alive && setFeed(v))
      .catch(() => alive && setFeed(null));
    return () => {
      alive = false;
    };
  }, [fetchTrades]);
  const trades = feed?.data ?? [];
  return (
    <Fold summary="Big crypto options trades" hint={feed?.readAt ? `Deribit, read ${when(feed.readAt)}` : "Deribit public tape"} className="mt-2" inset>
      <p className="text-xs text-muted">BTC and ETH option trades on Deribit of $100k or more in premium (amount x price x index), and every block trade, from the last 1,000 trades per coin (a few hours). Deribit publishes the taker's side, so "buy" or "sell" is the side that crossed the spread. {UNTESTED}</p>
      {feed === undefined && <p className="mt-2 text-sm text-muted">Reading Deribit…</p>}
      {feed === null && <p className="mt-2 text-sm text-muted">Deribit did not load.</p>}
      {feed?.note && <p className="mt-2 text-xs text-muted">{feed.note}</p>}
      {feed && trades.length === 0 && !feed.note && <p className="mt-2 text-sm text-muted">No trade that large in the latest trades.</p>}
      {trades.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Contract</th>
                <th className="py-1 pr-2 text-right font-normal">Contracts</th>
                <th className="py-1 pr-2 text-right font-normal">Premium</th>
                <th className="py-1 pr-2 font-normal">Taker</th>
                <th className="py-1 pr-2 text-right font-normal">IV</th>
                <th className="py-1 pr-2 font-normal">Block</th>
                <th className="py-1 pr-2 font-normal">When</th>
              </tr>
            </thead>
            <tbody>
              {trades.slice(0, 20).map((t) => (
                <tr key={`${t.instrument}${t.at}${t.contracts}`} className="border-t border-border">
                  <td className="py-1 pr-2 font-mono text-xs">{t.instrument}</td>
                  <td className="py-1 pr-2 text-right font-mono">{t.contracts.toLocaleString("en-US")}</td>
                  <td className="py-1 pr-2 text-right font-mono">{money(t.premiumUsd)}</td>
                  <td className="py-1 pr-2">{t.direction ?? "–"}</td>
                  <td className="py-1 pr-2 text-right font-mono">{pct(t.iv, 0)}</td>
                  <td className="py-1 pr-2">{t.block ? "Yes" : "–"}</td>
                  <td className="py-1 pr-2 text-xs text-muted">{when(t.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Fold>
  );
}

/** The stock page's options flow card: biggest contracts, premium split, open interest by strike, max pain, implied move. */
export function OptionsFlowCard({ symbol }: { symbol: string }) {
  const fetchFlow = useServerFn(loadStockOptionsFlow);
  const [view, setView] = useState<StockFlowView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setView(undefined);
    fetchFlow({ data: { symbol } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchFlow, symbol]);
  const s = view?.stored?.summary ?? null;
  const totalPremium = s ? s.callPremium + s.putPremium : 0;
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Options flow</h2>
      <p className="mt-1 text-xs text-muted">The day's biggest contracts by estimated premium, where open interest sits around the price, and what the nearest straddle leaves room for. {UNTESTED}</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the option chain…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The option chain did not load.</p>}
      {view?.note && <p className="mt-2 text-xs text-muted">{view.note}</p>}
      {view && s && (
        <>
          <p className="mt-2 text-xs text-muted">
            Nasdaq chain read {when(view.stored!.readAt)}; volumes for {day(view.stored!.day)}; share price {ok(s.spot) ? `$${s.spot.toFixed(2)}` : "–"}
            {s.lastTradeOn ? ` (last trade ${day(s.lastTradeOn)})` : ""}; {whole(s.contracts)} contracts listed.
          </p>
          <div className="mt-3">
            <div className="flex justify-between text-xs text-muted">
              <span>Calls {money(s.callPremium)} ({whole(s.callVolume)} contracts)</span>
              <span>Puts {money(s.putPremium)} ({whole(s.putVolume)} contracts)</span>
            </div>
            <div className="mt-1 flex h-3 overflow-hidden rounded-full bg-surface-2" aria-label="Estimated call and put premium">
              {totalPremium > 0 && (
                <>
                  <span className="bg-up" style={{ width: `${(s.callPremium / totalPremium) * 100}%` }} />
                  <span className="bg-down" style={{ width: `${(s.putPremium / totalPremium) * 100}%` }} />
                </>
              )}
            </div>
            <p className="mt-1 text-xs text-muted">Put / call by estimated premium: {ok(s.putCallPremium) ? s.putCallPremium.toFixed(2) : "–"}.</p>
          </div>
          <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <span className="text-muted">Implied move: </span>
              {s.impliedMove ? `about ${pct(s.impliedMove.move)} by ${day(s.impliedMove.expiry)} (${s.impliedMove.days} days, ${strike(s.impliedMove.strike)} straddle)` : "–"}
              {s.impliedMove && (view.next ? <EventPill next={view.next} before={eventBeforeExpiry(view.next, s.impliedMove.expiry)} /> : <EventPill next={null} before={null} earningsBefore={eventBeforeExpiry(view.earnings, s.impliedMove.expiry)} earningsDate={view.earnings?.date} />)}
            </div>
            <div>
              <span className="text-muted">Next catalyst: </span>
              {view.next ? `${view.next.label} ${day(view.next.date)}${view.next.timing ? ` (${view.next.timing})` : ""}` : view.earnings ? `Earnings ${day(view.earnings.date)}` : "– none stored in the next 120 days"}
              {view.next && <span className="text-xs text-muted"> · {view.next.from === "catalysts" ? "catalysts row" : "earnings card"}</span>}
            </div>
            <div>
              <span className="text-muted">Max pain, nearest expiry: </span>
              {s.maxPain ? `${strike(s.maxPain.strike)} (${day(s.maxPain.expiry)})` : "–"}
            </div>
          </div>
          {s.oiByStrike.length > 0 && (
            <div className="mt-3 h-48" aria-label="Open interest by strike">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.oiByStrike} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <XAxis dataKey="strike" tick={{ fontSize: 10, fill: "var(--color-muted)" }} />
                  <YAxis tick={{ fontSize: 10, fill: "var(--color-muted)" }} width={48} />
                  <Tooltip contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }} labelStyle={{ color: "var(--color-muted)" }} labelFormatter={(v) => `Strike $${v}`} />
                  <Bar dataKey="calls" name="Call open interest" stackId="oi" fill="var(--color-up)" />
                  <Bar dataKey="puts" name="Put open interest" stackId="oi" fill="var(--color-down)" />
                  <ReferenceLine x={s.oiByStrike.reduce((b, r) => (Math.abs(r.strike - s.spot) < Math.abs(b - s.spot) ? r.strike : b), s.oiByStrike[0].strike)} stroke="var(--color-fg)" strokeDasharray="3 3" />
                </BarChart>
              </ResponsiveContainer>
              <p className="text-xs text-muted">Open interest by strike within 25% of the price, expiries in the next 60 days; the dashed line is the strike nearest the price.</p>
            </div>
          )}
          {s.biggest.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-normal">Biggest contracts</th>
                    <th className="py-1 pr-2 text-right font-normal">Volume</th>
                    <th className="py-1 pr-2 text-right font-normal">Open int.</th>
                    <th className="py-1 pr-2 text-right font-normal">Est. premium</th>
                    <th className="py-1 pr-2 text-right font-normal">IV (est.)</th>
                    <th className="py-1 pr-2 font-normal">Side guess</th>
                  </tr>
                </thead>
                <tbody>
                  {s.biggest.map((b) => (
                    <tr key={b.id} className="border-t border-border">
                      <td className="py-1 pr-2">{contract(b)}</td>
                      <td className="py-1 pr-2 text-right font-mono">{whole(b.volume)}</td>
                      <td className="py-1 pr-2 text-right font-mono">{whole(b.openInterest)}</td>
                      <td className="py-1 pr-2 text-right font-mono">{money(b.premium)}</td>
                      <td className="py-1 pr-2 text-right font-mono">{pct(b.iv, 0)}</td>
                      <td className="py-1 pr-2 text-xs">{b.side === "bought-side likely" ? "Bought-side likely" : "Unknown"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {s.flagged.length > 0 && <p className="mt-2 text-xs">Flagged today: {s.flagged.slice(0, 5).map((f) => `${contract(f)} (${f.flags.map((x) => FLAG_WORDS[x]).join(", ")})`).join("; ")}.</p>}
        </>
      )}
    </section>
  );
}

/** One line per options source for the Sources tab: freshness, completeness and the next-morning checks. */
export function OptionsDataQuality() {
  const fetchView = useServerFn(loadOptionsFlow);
  const [view, setView] = useState<FlowView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const q = view?.quality ?? null;
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-base font-semibold">Options data quality</h2>
      {view === undefined && <p className="mt-1 text-sm text-muted">Reading…</p>}
      {(view === null || (view && !q)) && <p className="mt-1 text-sm text-muted">No quality check stored yet.</p>}
      {q && (
        <ul className="mt-1 space-y-1 text-sm">
          <li>
            OCC daily volume:{" "}
            {q.occ ? (
              <>
                {day(q.occ.day)} {q.occ.status === "complete" ? <Pill tone="up">complete</Pill> : <Pill tone="down">partial — retry</Pill>} {whole(q.occ.underlyings)} underlyings, {whole(q.occ.rows)} rows (usual {whole(q.occ.medianRows)}){q.occ.why ? `: ${q.occ.why}` : ""}; read {when(q.occ.fetchedAt)}.
              </>
            ) : (
              "–"
            )}
          </li>
          <li>
            Nasdaq option chains: {q.nasdaq.refused ? <span className="text-down">{q.nasdaq.refused}</span> : `${q.nasdaq.symbols} stocks read in the last three days, ${q.nasdaq.flagged} contracts flagged, latest ${when(q.nasdaq.lastReadAt)}.`}
          </li>
          {q.sessions.slice(0, 3).map((s) => (
            <li key={s.day} className="text-xs text-muted">
              {day(s.day)}: {s.read} chains read after the close, {s.flagged} flagged; next-morning check {s.confirmed} opened, {s.notConfirmed} closed or rolled, {s.uncounted} unreadable, {s.pending} waiting.
            </li>
          ))}
          <li className="text-xs text-muted">Checked {when(q.at)}.</li>
        </ul>
      )}
    </section>
  );
}
