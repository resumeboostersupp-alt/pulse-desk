// Options round 2 (2026-12-07): the Options tab's "Unusual options" view (the round's centrepiece), the index and crypto
// options strip, the per-stock options card with its unusual trades (asset panel), and the compact chain readings the
// Sentiment card shows. Display only: every reading here is untested or collecting, and none feeds a pick or a score.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { ReadAt } from "@/components/ui/read-at";
import { nyTime } from "@/lib/feed-freshness";
import { useLivePrices } from "@/lib/use-live-prices";
import { GEX_ASSUMPTION, GEX_LABEL, IV_RANK_MIN_DAYS, UNUSUAL_STRIKE } from "@/lib/options-card";
import { applyFilters, CLUSTER_TEST, EXCLUSION_WORDS, PAID_TAPES, RANKING_NOTE, SIDE_NOTE, UNUSUAL_RULE, type Filters, type UnusualRow } from "@/lib/options-unusual";
import { CARD_TESTS, TEST_IDS } from "@/lib/options-tests";
import { loadCryptoOptionsMarket, loadOptionsCard, loadUnusualOptions, type StockCardView, type TestsTally, type UnusualView } from "@/lib/options-unusual.functions";

const UNTESTED = "Untested — shown as context, not used in any score.";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const pct = (x: number | null | undefined, d = 1) => (ok(x) ? `${(x * 100).toFixed(d)}%` : "–");
const signedPct = (x: number | null | undefined, d = 2) => (ok(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%` : "–");
const ratio = (x: number | null | undefined, d = 2) => (ok(x) ? x.toFixed(d) : "–");
const money = (x: number | null | undefined) => (!ok(x) ? "–" : Math.abs(x) >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : Math.abs(x) >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : Math.abs(x) >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);
const price = (x: number | null | undefined) => (ok(x) ? `$${x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(2) : x.toFixed(4)}` : "–");
const strike = (x: number) => `$${Number.isInteger(x) ? x.toFixed(0) : x.toFixed(2)}`;
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–";
};
const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? nyTime(t) : "–";
};
const contractText = (r: Pick<UnusualRow, "strike" | "type" | "expiry">) => `${strike(r.strike)} ${r.type === "C" ? "call" : "put"} ${day(r.expiry)}`;
const verdictTone = (v: string | undefined) => (v === "PASS" ? "up" : v === "NO EDGE" ? "down" : "muted");

function SideCell({ r }: { r: UnusualRow }) {
  const quote = `Last ${price(r.last)}, bid ${price(r.bid)}, ask ${price(r.ask)}. ${SIDE_NOTE}`;
  if (r.side === "bought") return <Pill tone="up" title={quote}>Bought (hint)</Pill>;
  if (r.side === "sold") return <Pill tone="down" title={quote}>Sold (hint)</Pill>;
  return <span className="text-xs text-muted" title={quote}>Unknown</span>;
}

function partsTitle(r: UnusualRow): string {
  const p = r.parts;
  return [
    `Unusual score ${r.score} of 100. ${RANKING_NOTE}`,
    `Volume / open interest ${ratio(r.volOi, 1)} → ${p.volOi.toFixed(2)}`,
    `Day volume vs its own ${UNUSUAL_RULE.ownAvgMinDays}+ day mean ${whole(r.ownMean)} → ${p.ownAvg.toFixed(2)}${r.ownMean == null ? " (not enough history yet)" : ""}; same strike, all expiries: ${whole(r.strikeMean)}`,
    `Premium ${money(r.premium)} → ${p.premium.toFixed(2)}`,
    `${r.dte} days to expiry → ${p.shortDated.toFixed(2)}`,
    `${ok(r.otm) ? (r.otm > 0 ? `${pct(r.otm)} out of the money` : `${pct(-r.otm)} in the money`) : "–"} → ${p.otm.toFixed(2)}`,
    `${pct(r.share)} of the stock's option volume today → ${p.share.toFixed(2)}`,
    `Side hint ${r.side} → ${p.side.toFixed(2)}`,
    UNTESTED,
  ].join("\n");
}

function Chips({ r, chips }: { r: UnusualRow; chips: string[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {r.lateDay && <Pill tone="accent" title="The print window began after 2 pm and ended after 3 pm New York time (late-day activity; Nasdaq's figures are delayed).">Late day</Pill>}
      {r.earningsBefore === true && <Pill tone="accent" title={`Next earnings ${day(r.earningsDate)}, before this expiry.`}>Earnings before expiry</Pill>}
      {r.openInterest != null && r.dayVolume > r.openInterest && <Pill tone="muted" title="Today's volume is above yesterday's open interest: some of it must be new positions (opening).">Opening likely</Pill>}
      {chips.map((c) => (
        <Pill key={c} tone="muted" title={`${c}: from the site's own stored lists (store only). ${UNTESTED}`}>
          {c}
        </Pill>
      ))}
    </span>
  );
}

const PREMIUMS = [
  { v: 0, label: "Any premium" },
  { v: 100_000, label: "$100k+" },
  { v: 1_000_000, label: "$1M+" },
];
const EXPIRIES = [
  { v: null, label: "Any expiry" },
  { v: 7, label: "≤ 7 days" },
  { v: 30, label: "≤ 30 days" },
];

function UnusualTable({ rows, view, live, sortBy }: { rows: UnusualRow[]; view: UnusualView; live: ReadonlyMap<string, number>; sortBy: "time" | "score" }) {
  const sorted = useMemo(() => [...rows].sort((a, b) => (sortBy === "time" ? b.to.localeCompare(a.to) || b.score - a.score : b.score - a.score || b.premium - a.premium)), [rows, sortBy]);
  if (!sorted.length) return <p className="mt-2 text-sm text-muted">No print passes these filters.</p>;
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[1100px] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal" title="The window between two snapshots of the chain; a window from the open has no start">Window (ET)</th>
            <th className="py-1 pr-2 font-normal">Stock</th>
            <th className="py-1 pr-2 text-right font-normal" title="Live price from the shared stream; the price at read time beneath">Price</th>
            <th className="py-1 pr-2 font-normal">Contract</th>
            <th className="py-1 pr-2 text-right font-normal" title="Contracts added in the window">Print</th>
            <th className="py-1 pr-2 text-right font-normal" title="Print x mid (or last) x 100: an estimate, not traded value">Est. premium</th>
            <th className="py-1 pr-2 text-right font-normal">Vol / OI</th>
            <th className="py-1 pr-2 text-right font-normal" title="Today's volume over the contract's own mean daily volume">vs own avg</th>
            <th className="py-1 pr-2 text-right font-normal">Days</th>
            <th className="py-1 pr-2 text-right font-normal">OTM</th>
            <th className="py-1 pr-2 font-normal">Side</th>
            <th className="py-1 pr-2 text-right font-normal" title={RANKING_NOTE}>Rank score</th>
            <th className="py-1 pr-2 font-normal">Chips</th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, 150).map((r) => (
            <tr key={`${r.id}${r.to}`} className="border-t border-border align-top">
              <td className="py-1 pr-2 text-xs text-muted">{r.from ? `${when(r.from)}–` : "open–"}{when(r.to)}</td>
              <td className="py-1 pr-2">
                <span className="font-mono font-semibold">{r.symbol}</span>
                {view.names[r.symbol] && <span className="ml-1 text-xs text-muted">{view.names[r.symbol].length > 20 ? `${view.names[r.symbol].slice(0, 20)}…` : view.names[r.symbol]}</span>}
              </td>
              <td className="py-1 pr-2 text-right font-mono">
                {price(live.get(r.symbol) ?? null)}
                <div className="text-[11px] text-muted">{price(r.spot)} at read</div>
              </td>
              <td className="py-1 pr-2 whitespace-nowrap">{contractText(r)}</td>
              <td className="py-1 pr-2 text-right font-mono">{whole(r.print)}</td>
              <td className="py-1 pr-2 text-right font-mono">{money(r.premium)}</td>
              <td className="py-1 pr-2 text-right font-mono">{ratio(r.volOi, 1)}</td>
              <td className="py-1 pr-2 text-right font-mono">{ok(r.ownMean) && r.ownMean > 0 ? `${(r.dayVolume / r.ownMean).toFixed(1)}x` : "–"}</td>
              <td className="py-1 pr-2 text-right font-mono">{r.dte}</td>
              <td className="py-1 pr-2 text-right font-mono">{ok(r.otm) ? (r.otm >= 0 ? pct(r.otm, 0) : `ITM ${pct(-r.otm, 0)}`) : "–"}</td>
              <td className="py-1 pr-2">
                <SideCell r={r} />
              </td>
              <td className="py-1 pr-2 text-right font-mono" title={partsTitle(r)}>
                {r.score.toFixed(1)}
              </td>
              <td className="py-1 pr-2">
                {r.excluded ? (
                  <Pill tone="muted" title={r.why ?? ""}>
                    {EXCLUSION_WORDS[r.excluded]}
                  </Pill>
                ) : (
                  <Chips r={r} chips={view.chips[r.symbol] ?? []} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The Options tab's lead: unusual option prints from free data, ranked, with filters, clusters and exclusions. */
export function UnusualOptions() {
  const fetchView = useServerFn(loadUnusualOptions);
  const [view, setView] = useState<UnusualView | null | undefined>(undefined);
  const [f, setF] = useState<Filters>({ type: "both", minPremium: 0, maxDte: null });
  const [sortBy, setSortBy] = useState<"time" | "score">("time");
  const [showPrev, setShowPrev] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchView()
        .then((v) => alive && setView(v))
        .catch(() => alive && setView(null));
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [fetchView]);
  const agg = showPrev ? (view?.previous ?? null) : (view?.today ?? null);
  const rows = useMemo(() => (agg ? applyFilters(agg.rows, f, view?.sectors ?? {}) : []), [agg, f, view?.sectors]);
  const excluded = useMemo(() => (agg ? applyFilters(agg.excluded, { ...f, showExcluded: true }, view?.sectors ?? {}) : []), [agg, f, view?.sectors]);
  const symbols = useMemo(() => [...new Set(rows.slice(0, 60).map((r) => r.symbol))], [rows]);
  const live = useLivePrices(symbols, []);
  const livePrices = useMemo(() => new Map([...live.prices].map(([s, p]) => [s, p.price])), [live.prices]);
  const sectors = useMemo(() => [...new Set(Object.values(view?.sectors ?? {}))].filter(Boolean).sort(), [view?.sectors]);
  const cov = view?.coverage;
  const covToday = cov?.days[cov.days.length - 1];
  const toggle = (k: keyof Filters) => setF((x) => ({ ...x, [k]: !x[k] }));
  const Check = ({ k, label, title }: { k: keyof Filters; label: string; title: string }) => (
    <label className="inline-flex items-center gap-1 text-xs" title={title}>
      <input type="checkbox" checked={!!f[k]} onChange={() => toggle(k)} /> {label}
    </label>
  );
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Unusual options</h2>
        {agg && (
          <span className="text-xs text-muted">
            {day(agg.day)}: {whole(agg.rows.length)} prints ranked, {whole(agg.excluded.length)} set aside, {whole(agg.symbols)} stocks · <ReadAt at={agg.at} every="30 minutes" />
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">
        Prints are the contracts a chain ADDED between two snapshots (hot names every 75 minutes in market hours, every listed stock in turn); at least {UNUSUAL_RULE.minPrint} contracts and {money(UNUSUAL_RULE.minPremium)} estimated premium. {RANKING_NOTE} {SIDE_NOTE} {UNTESTED}
      </p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the prints…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The unusual options view did not load.</p>}
      {view && !view.today && !view.previous && <p className="mt-2 text-sm text-muted">Nothing stored yet: the options flow step stores prints as it reads chains (from the next collector pass).</p>}
      {view && (view.today || view.previous) && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <select className="rounded border border-border bg-bg px-1 py-0.5" value={f.type} onChange={(e) => setF((x) => ({ ...x, type: e.target.value as Filters["type"] }))} aria-label="Calls or puts">
              <option value="both">Calls and puts</option>
              <option value="C">Calls</option>
              <option value="P">Puts</option>
            </select>
            <select className="rounded border border-border bg-bg px-1 py-0.5" value={String(f.minPremium ?? 0)} onChange={(e) => setF((x) => ({ ...x, minPremium: Number(e.target.value) }))} aria-label="Minimum premium">
              {PREMIUMS.map((p) => (
                <option key={p.v} value={p.v}>
                  {p.label}
                </option>
              ))}
            </select>
            <select className="rounded border border-border bg-bg px-1 py-0.5" value={String(f.maxDte ?? "")} onChange={(e) => setF((x) => ({ ...x, maxDte: e.target.value ? Number(e.target.value) : null }))} aria-label="Days to expiry">
              {EXPIRIES.map((p) => (
                <option key={String(p.v)} value={p.v ?? ""}>
                  {p.label}
                </option>
              ))}
            </select>
            <select className="rounded border border-border bg-bg px-1 py-0.5" value={f.sector ?? ""} onChange={(e) => setF((x) => ({ ...x, sector: e.target.value || null }))} aria-label="Sector">
              <option value="">Every sector</option>
              {sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <Check k="otmOnly" label="Out of the money" title="Calls above the price, puts below it" />
            <Check k="opening" label="Opening (vol > OI)" title="Today's volume above yesterday's open interest" />
            <Check k="boughtOnly" label="Bought-side hint" title={SIDE_NOTE} />
            <Check k="under10" label="Under $10" title="Stock price under $10 at read" />
            <Check k="beforeEarnings" label="Earnings before expiry" title="The stock's next earnings date (catalysts row) falls before the contract's expiry" />
            <span className="ml-auto flex items-center gap-2">
              <select className="rounded border border-border bg-bg px-1 py-0.5" value={sortBy} onChange={(e) => setSortBy(e.target.value as "time" | "score")} aria-label="Sort">
                <option value="time">Newest first</option>
                <option value="score">Rank score</option>
              </select>
              {view.previous && (
                <button type="button" className="rounded border border-border px-2 py-0.5" onClick={() => setShowPrev((x) => !x)}>
                  {showPrev ? "Show today" : `Show ${day(view.previous.day)}`}
                </button>
              )}
            </span>
          </div>
          {!showPrev && view.clusters.length > 0 && (
            <div className="mt-3">
              <p className="text-xs text-muted">Clusters: one stock with several unusual prints the same day on one side (excluded prints left out). "Repeated buying" = {UNUSUAL_RULE.repeated}+ bought-side hints.</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {view.clusters.slice(0, 16).map((c) => (
                  <Pill key={`${c.symbol}${c.direction}`} tone={c.direction === "calls" ? "up" : "down"} title={`${c.rows} prints, ${c.bought} bought-side hints, ${whole(c.contracts)} contracts, ${money(c.premium)} est. premium; cluster rank ${c.score} (sum of its top three scores). ${UNTESTED}`}>
                    {c.symbol} {c.direction}
                    {c.repeated ? " · repeated buying" : ""}
                    {c.lateDay ? " · late day" : ""}
                  </Pill>
                ))}
              </div>
            </div>
          )}
          <UnusualTable rows={rows} view={view} live={livePrices} sortBy={sortBy} />
          <Fold summary={`Set aside (${excluded.length})`} hint="likely spreads, closes, rolls, dividend plays — shown, not hidden" className="mt-3" inset>
            <p className="text-xs text-muted">Each line says why it was set aside; hover the label. These are left out of the ranking and the clusters, not deleted.</p>
            <UnusualTable rows={excluded} view={view} live={livePrices} sortBy="score" />
          </Fold>
        </>
      )}
      {view && (
        <p className="mt-3 text-xs text-muted">
          Coverage: {covToday ? `${whole(covToday.read)} stocks' chains read on ${day(covToday.day)} (${whole(covToday.hot)} hot-name snapshots)` : "nothing read yet"} of {whole(cov?.universe)} on the site's list with listed options.{" "}
          {cov && cov.days.length > 1 ? `Earlier days: ${cov.days.slice(-6, -1).map((d) => `${day(d.day)} ${whole(d.read)}`).join(", ")}.` : ""}
        </p>
      )}
      {view && <IndexStrip view={view} />}
      {view && <TestsFold tally={view.tally} />}
    </section>
  );
}

/** SPY, QQQ and IWM from their own chains, and BTC and ETH options from Deribit. */
function IndexStrip({ view }: { view: UnusualView }) {
  const fetchCrypto = useServerFn(loadCryptoOptionsMarket);
  const [crypto, setCrypto] = useState<Awaited<ReturnType<typeof loadCryptoOptionsMarket>> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchCrypto()
      .then((v) => alive && setCrypto(v))
      .catch(() => alive && setCrypto(null));
    return () => {
      alive = false;
    };
  }, [fetchCrypto]);
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      {view.index.map((x) => (
        <div key={x.symbol} className="rounded-lg border border-border p-2 text-xs" title={`${GEX_LABEL} ${GEX_ASSUMPTION}`}>
          <p className="font-mono font-semibold">{x.symbol}</p>
          <p>Put/call volume {ratio(x.pcVolume)} · OI {ratio(x.pcOi)}</p>
          <p>30-day IV {pct(x.iv30)}</p>
          <p>
            Dealer gamma (est.) {ok(x.gex) ? (x.gex >= 0 ? "positive" : "negative") : "–"}
            {ok(x.zeroGamma) ? `, flips near ${price(x.zeroGamma)}` : ""}
          </p>
          <p className="text-muted">Read {when(x.readAt)} ({day(x.day)} volumes)</p>
        </div>
      ))}
      {(crypto?.summary?.data ?? []).map((c) => {
        const dv = crypto?.dvol?.find((d) => d.coin === c.coin);
        return (
          <div key={c.coin} className="rounded-lg border border-border p-2 text-xs">
            <p className="font-mono font-semibold">{c.coin} options (Deribit)</p>
            <p>Put/call OI {ratio(c.pcOi)} · 24h volume {ratio(c.pcVolume)}</p>
            <p>25-delta skew {ok(c.skew25) ? `${c.skew25 >= 0 ? "+" : ""}${(c.skew25 * 100).toFixed(1)} pts` : "–"} ({day(c.expiry)})</p>
            <p>DVOL {ok(dv?.dvol) ? dv!.dvol!.toFixed(1) : "–"}{ok(dv?.dvol30dAgo) ? ` (30 days ago ${dv!.dvol30dAgo!.toFixed(1)})` : ""}</p>
            <p className="text-muted">Read {when(crypto?.summary?.readAt)}</p>
          </div>
        );
      })}
      <p className="text-[11px] text-muted sm:col-span-2 lg:col-span-5">
        Market-wide OCC put/call and the VIX term structure are on the "Market sentiment gauges" panel of this tab (the same stored figures, not read twice). Each figure here: {UNTESTED} Dealer gamma: {GEX_LABEL}
      </p>
    </div>
  );
}

function TallyLine({ id, name, verdict, note }: { id: string; name: string; verdict: string | undefined; note: string | undefined }) {
  return (
    <li>
      <Pill tone={verdictTone(verdict)}>{verdict ?? "collecting"}</Pill> <span className="font-medium">{name}</span> <span className="text-muted">({id})</span>: {note ?? "Nothing graded yet."}
    </li>
  );
}

/** The round's five forward tests, written down before any outcome. */
export function TestsFold({ tally }: { tally: TestsTally | null }) {
  const c = tally?.clusters;
  return (
    <Fold summary="How this is tested" hint="five forward records, registered 2026-12-07 before any outcome" className="mt-3" inset>
      <div className="space-y-2 text-xs">
        <p>{PAID_TAPES}</p>
        <ul className="space-y-1">
          <TallyLine id={TEST_IDS.clusters} name={`Top ${CLUSTER_TEST.topN} bought-side call clusters a day vs SPY and the stock's own base rate (1, 5, 20 sessions; jumps both ways)`} verdict={c?.verdict} note={c ? `${c.note}${ok(c.mean) ? ` Mean 5-session excess over SPY ${signedPct(c.mean)} (t ${ratio(c.t)}), after a ${pct(CLUSTER_TEST.cost, 1)} cost ${signedPct(c.afterCost)}.` : ""}` : undefined} />
          <TallyLine id={TEST_IDS.ivRank} name={`IV rank extremes (≥ ${CARD_TESTS.ivHigh} vs ≤ ${CARD_TESTS.ivLow}) vs the next 20 sessions' return and realised vol`} verdict={tally?.ivRank.verdict} note={tally?.ivRank.note} />
          <TallyLine id={TEST_IDS.strikes} name={`Unusual OTM call strikes (volume > ${UNUSUAL_STRIKE.volOi}x OI and > ${UNUSUAL_STRIKE.minVolume}) vs the day's read stocks, 1/5/20 sessions and jumps`} verdict={tally?.strikes.verdict} note={tally?.strikes.note} />
          <TallyLine id={TEST_IDS.skew} name="25-delta skew falling most vs rising most, next 5 sessions" verdict={tally?.skew.verdict} note={tally?.skew.note} />
          <TallyLine id={TEST_IDS.gex} name="SPY/QQQ dealer gamma sign vs the next session's move against its implied move" verdict={tally?.gex.verdict} note={tally?.gex.note} />
        </ul>
        <p className="text-muted">Returns are measured from the close of the session after the reading; costs are shown where a trade would be implied. Not advice: no buy, sell or size is implied by any reading.</p>
      </div>
    </Fold>
  );
}

// ------------------------------------------------------------------ the per-stock card

function Reading({ name, value, detail, status }: { name: string; value: string; detail?: string; status: string }) {
  return (
    <div className="rounded-lg border border-border p-2">
      <p className="text-[11px] uppercase tracking-wider text-muted">{name}</p>
      <p className="mt-0.5 text-sm font-semibold">{value}</p>
      {detail && <p className="mt-0.5 text-xs">{detail}</p>}
      <p className="mt-0.5 text-[11px] text-muted">{status}</p>
    </div>
  );
}

function useStockCard(symbol: string): StockCardView | null | undefined {
  const fetchCard = useServerFn(loadOptionsCard);
  const [view, setView] = useState<StockCardView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setView(undefined);
    fetchCard({ data: { symbol } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchCard, symbol]);
  return view;
}

/** The asset panel's options card: the chain readings, the gamma estimate by strike, and this stock's unusual trades. */
export function OptionsCardPanel({ symbol }: { symbol: string }) {
  const view = useStockCard(symbol);
  const s = view?.store ?? null;
  const c = s?.card ?? null;
  const t = view?.tally ?? null;
  const [showPrev, setShowPrev] = useState(false);
  const trades = (showPrev ? s?.prevRows : s?.rows) ?? [];
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Options card</h2>
        {s && (
          <span className="text-xs text-muted">
            Nasdaq chain, {day(s.day)} volumes · <ReadAt at={s.readAt} every="1 to 3 days (hot names hourly in market hours)" />
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">Implied volatility and greeks are our own Black-Scholes estimates from the quoted mid (Nasdaq gives no IV); a stale or wide quote gives a poor estimate. {UNTESTED}</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the card…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The options card did not load.</p>}
      {view?.note && <p className="mt-2 text-sm text-muted">{view.note}</p>}
      {c && s && (
        <>
          {view && view.chips.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {view.chips.map((x) => (
                <Pill key={x} tone="muted">
                  {x}
                </Pill>
              ))}
            </div>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Reading name="30-day implied vol" value={pct(c.iv30)} detail={`${c.ivCount} of ${c.contracts} contracts carry an estimate`} status={UNTESTED} />
            <Reading
              name="IV rank / percentile"
              value={c.ivRank.rank == null ? "Collecting" : `${Math.round(c.ivRank.rank * 100)} / ${Math.round((c.ivRank.pct ?? 0) * 100)}`}
              detail={c.ivRank.rank == null ? `${c.ivRank.days} of ${IV_RANK_MIN_DAYS} stored days so far (one per session read after the close)` : `Against ${c.ivRank.days} stored days: low ${pct(c.ivRank.low)}, high ${pct(c.ivRank.high)}`}
              status={`${TEST_IDS.ivRank}: ${t?.ivRank.verdict ?? "collecting"}`}
            />
            <Reading name="25-delta skew" value={c.skew ? `${c.skew.skew >= 0 ? "+" : ""}${(c.skew.skew * 100).toFixed(1)} pts` : "–"} detail={c.skew ? `Put ${pct(c.skew.put)} vs call ${pct(c.skew.call)}, ${day(c.skew.expiry)}${ok(c.skewChange) ? `; ${c.skewChange >= 0 ? "+" : ""}${(c.skewChange * 100).toFixed(1)} pts since the last stored day` : ""}` : "Not enough quoted strikes"} status={`${TEST_IDS.skew}: ${t?.skew.verdict ?? "collecting"}`} />
            <Reading name="Term structure" value={c.term.shape === "–" ? "–" : c.term.shape} detail={c.term.front && c.term.next ? `${day(c.term.front.expiry)} ${pct(c.term.front.iv)} vs ${day(c.term.next.expiry)} ${pct(c.term.next.iv)} (ratio ${ratio(c.term.ratio)})` : undefined} status={UNTESTED} />
            <Reading name="Expected move, next expiry" value={c.moveNext ? `±${pct(c.moveNext.move)}` : "–"} detail={c.moveNext ? `To ${day(c.moveNext.expiry)} (${c.moveNext.dte} days), ATM straddle ≈ ±${price(c.moveNext.move * s.spot)}` : undefined} status={UNTESTED} />
            <Reading name="Expected move, through earnings" value={c.moveEarnings ? `±${pct(c.moveEarnings.move)}` : "–"} detail={c.moveEarnings ? `Earnings ${day(c.moveEarnings.earnings)}; straddle of the ${day(c.moveEarnings.expiry)} expiry` : "No earnings date stored inside the listed expiries"} status={UNTESTED} />
            <Reading name="Put/call" value={`Vol ${ratio(c.ratios.pcVolume)} · OI ${ratio(c.ratios.pcOi)}`} detail={`${whole(c.ratios.callVolume)} calls, ${whole(c.ratios.putVolume)} puts traded; OI ${whole(c.ratios.callOi)} / ${whole(c.ratios.putOi)}`} status={UNTESTED} />
            <Reading name="Max pain" value={c.maxPain ? strike(c.maxPain.strike) : "–"} detail={c.maxPain ? `${day(c.maxPain.expiry)} expiry` : undefined} status={UNTESTED} />
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="min-w-0">
              <p className="text-sm font-medium">Gamma exposure by strike (estimate)</p>
              <p className="text-xs text-muted">
                {GEX_LABEL} {GEX_ASSUMPTION} Total {c.gex ? `${money(c.gex.total)} per 1% move (${c.gex.total >= 0 ? "positive: would dampen" : "negative: would amplify"})` : "–"}
                {ok(c.gex?.zeroGamma) ? `; zero-gamma level near ${price(c.gex!.zeroGamma)}` : ""}. {TEST_IDS.gex}: {t?.gex.verdict ?? "collecting"} (SPY and QQQ only).
              </p>
              {c.gex && c.gex.byStrike.length > 0 && (
                <div className="mt-1 h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={c.gex.byStrike}>
                      <XAxis dataKey="strike" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => money(v)} width={56} />
                      <Tooltip formatter={(v: number) => money(v)} labelFormatter={(k: number) => `Strike ${strike(k)}`} />
                      <ReferenceLine x={c.gex.byStrike.reduce((a, b) => (Math.abs(b.strike - s.spot) < Math.abs(a.strike - s.spot) ? b : a)).strike} stroke="currentColor" strokeDasharray="3 3" />
                      <Bar dataKey="gex" fill="var(--color-primary, #3b82f6)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            <div className="min-w-0 text-xs">
              <p className="text-sm font-medium">Open interest</p>
              <p className="mt-1">Where it sits by expiry: {c.expiryShare.length ? c.expiryShare.map((e) => `${day(e.expiry)} ${pct(e.share, 0)}`).join(", ") : "–"}.</p>
              <p className="mt-1">
                Change by strike since {day(c.oiChangeSince)}:{" "}
                {c.oiChange?.length ? c.oiChange.map((o) => `${strike(o.strike)} calls ${o.calls >= 0 ? "+" : ""}${whole(o.calls)}, puts ${o.puts >= 0 ? "+" : ""}${whole(o.puts)}`).join("; ") : c.oiChange ? "no change" : "needs a second day read"}
              </p>
              <p className="mt-1">
                Unusual strikes (volume over {UNUSUAL_STRIKE.volOi}x OI and over {UNUSUAL_STRIKE.minVolume}):{" "}
                {c.unusualStrikes.length ? c.unusualStrikes.map((u) => `${strike(u.strike)} ${u.type === "C" ? "call" : "put"} ${day(u.expiry)} (${whole(u.volume)} vs OI ${whole(u.openInterest)})`).join("; ") : "none"}. {TEST_IDS.strikes}: {t?.strikes.verdict ?? "collecting"}.
              </p>
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-medium">Unusual trades {showPrev ? `on ${day(s.prevDay)}` : "today"}</p>
              {s.prevDay && (
                <button type="button" className="rounded border border-border px-2 py-0.5 text-xs" onClick={() => setShowPrev((x) => !x)}>
                  {showPrev ? "Today" : `Show ${day(s.prevDay)}`}
                </button>
              )}
            </div>
            {trades.length ? (
              <ul className="mt-1 space-y-1 text-xs">
                {trades.slice(0, 12).map((r) => (
                  <li key={`${r.id}${r.to}`} className="flex flex-wrap items-center gap-2" title={partsTitle(r)}>
                    <span className="text-muted">{r.from ? `${when(r.from)}–` : "open–"}{when(r.to)}</span>
                    <span className="font-medium">{contractText(r)}</span>
                    <span className="font-mono">{whole(r.print)} · {money(r.premium)} · vol/OI {ratio(r.volOi, 1)}</span>
                    <SideCell r={r} />
                    <span className="font-mono">rank {r.score.toFixed(1)}</span>
                    {r.excluded ? <Pill tone="muted" title={r.why ?? ""}>{EXCLUSION_WORDS[r.excluded]}</Pill> : <Chips r={r} chips={[]} />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-muted">No print of {UNUSUAL_RULE.minPrint}+ contracts and {money(UNUSUAL_RULE.minPremium)}+ in the reads so far.</p>
            )}
            <p className="mt-1 text-[11px] text-muted">{RANKING_NOTE} {SIDE_NOTE}</p>
          </div>
        </>
      )}
    </section>
  );
}

/** The Sentiment card's options factor gains these chain readings, each with its own test status. */
export function OptionsChainReadings({ symbol }: { symbol: string }) {
  const view = useStockCard(symbol);
  const c = view?.store?.card ?? null;
  const t = view?.tally ?? null;
  if (!c) return null;
  const items: Array<[string, string, string]> = [
    ["IV rank", c.ivRank.rank == null ? `collecting (${c.ivRank.days} days)` : `${Math.round(c.ivRank.rank * 100)}`, t?.ivRank.verdict ?? "collecting"],
    ["25-delta skew", c.skew ? `${c.skew.skew >= 0 ? "+" : ""}${(c.skew.skew * 100).toFixed(1)} pts` : "–", t?.skew.verdict ?? "collecting"],
    ["Put/call OI", ratio(c.ratios.pcOi), "untested"],
    ["Unusual call strikes", String(c.unusualStrikes.filter((u) => u.type === "C").length), t?.strikes.verdict ?? "collecting"],
    ["Dealer gamma (est.)", c.gex ? (c.gex.total >= 0 ? "positive" : "negative") : "–", t?.gex.verdict ?? "collecting"],
    ["Unusual prints today", String((view?.store?.rows ?? []).filter((r) => !r.excluded).length), t?.clusters.verdict ?? "collecting"],
  ];
  return (
    <div className="mt-2 rounded-lg border border-border p-2 text-xs">
      <p className="text-[11px] uppercase tracking-wider text-muted">Options chain readings ({day(view?.store?.day)})</p>
      <ul className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
        {items.map(([k, v, s]) => (
          <li key={k}>
            {k}: <span className="font-mono">{v}</span> <span className="text-muted">— {s}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-muted">Each reading stands alone with its own test status; none is added into a score.</p>
    </div>
  );
}
