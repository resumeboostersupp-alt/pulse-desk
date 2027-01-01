// The market board that leads the Kalshi and Polymarket tabs (owner 2026-12-06: "lets also update our kalshi and
// polymarket tabs"). Data first: the biggest movers, newly listed markets, what closes in the next day, the most
// traded, and the site's tested picks only where a test passed. Then the subjects with counts and filters, each
// market opening in place with its quote, spread after fees, depth, open interest, rules, a week's chart with the
// outside view, how often markets at its price came true and the same bet on the other exchange. Method is folded.
// Display only: nothing here places an order, sizes a stake or advises anyone. Missing figures show "–".
import { basisShort, basisTitle, BUY_TITLE, buyWords, chanceOf, chanceText } from "@/lib/price-words";
import { shutWords } from "@/lib/shut-markets";
import { PhoneList } from "@/components/ui/phone-list";
import { AnswerLine } from "@/components/ui/answer-line";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CALL_OFF_LABEL, RULES_SHOWN } from "@/lib/kpm177/label";
import { loadBigTrades, loadEventView, loadKalshiExchange, loadMarketBoard, loadMarketBook, loadMarketExtras, loadResolvedRecent, type Failed } from "@/lib/bets-board.functions";
import { exchangeLine, tradeSummary, type ExchangeState } from "@/lib/kalshi-sources";
import type { BoardRowOut, EventView, MarketBoard as Board, MarketBook, MarketExtras, ResolvedView } from "@/lib/bets-board.server";
import { LEARN6_MAX_EDGE, FILTERS, FILTER_NAMES, MIN_DOLLARS, SORTS, SORT_NAMES, SUBJECTS, WITHIN_HOURS, nearDollars, nearSentence, settleLine, type BoardFilter, type Depth } from "@/lib/bets-board";
import { loadSeries } from "@/lib/market.functions";
import { loadIntraday } from "@/lib/intraday.functions";
import { ladderFor, liveLadderChance, sigmaFromCloses, sigmaFromHourly, type LadderArm, type LadderInput } from "@/lib/pm-edge";
import { pmPriceLadder } from "@/lib/pm-fair-value-results";
import { EdgeChip } from "@/components/pm-edge";
import { ProbChart } from "@/components/polymarket-history";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Status } from "@/components/ui/status";
import { whenText } from "@/lib/plain/say-b";
import { RealCostText } from "@/components/real-cost";
import { bothCostWords } from "@/lib/real-cost";
import { fmtSigned } from "@/components/ui/format";
import { BetTerms, PairRules, RuleMark } from "@/components/bet-terms";
import { closeIsStart, tidySource } from "@/lib/plain/bet-terms-words";
import { BetFacts, BetMoodChip, BetMove } from "@/components/ui/bet-card-line";
import { ReadAt } from "@/components/ui/read-at";
import { legAges, moveBesideLive, notCompared } from "@/lib/quote-age";
import { KpiRow } from "@/components/ui/kpi-row";
import { betKpis, liquidityWords } from "@/lib/bet-card";
import { BuysSoFar } from "@/components/buys-so-far";
import { CalledCheapLine, VerdictBadge, VerdictLines } from "@/components/bet-verdict";
import { EDGE_NAMES, picksTrust, recordSentence, VERDICT_ID, VERDICT_RULE } from "@/lib/bet-verdict";
import { bookFill, FILL_DOLLARS, fillSentence } from "@/lib/bets7";
import { pairFill, pairFillSentence } from "@/lib/bets8";
import { useCollectorTick } from "@/lib/use-visible-poll";

/** bets6: the "Edge after fees" choices under "Bets only", in cents a share. */
const MIN_EDGES = [0, 1, 2, 5, 10] as const;
/** The day's move beside the price it belongs to: dropped once a newer read has left the list's own price (kpm2). */
const dayMove = (r: { storedPrice?: number | null; price: number | null; changeDay: number | null }) => moveBesideLive(r.storedPrice ?? null, r.price, r.changeDay);

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket", both: "Both exchanges" };
const isFailed = (x: unknown): x is Failed => x != null && typeof x === "object" && typeof (x as Failed).failed === "string";

const et = (iso: string | null | undefined) => {
  if (!iso) return "–";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "–";
  return `${new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET`;
};
const cents = (p: number | null | undefined, d = 0) => (p == null || !Number.isFinite(p) ? "–" : `${(p * 100).toFixed(p > 0 && (p < 0.01 || p > 0.99) ? 1 : d)}¢`);
const pts = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(x * 100, Math.abs(x) < 0.1 ? 1 : 0, " pts"));
const usd = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(x >= 1e4 ? 0 : 1)}K` : `$${Math.round(x)}`);
const count = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)}K` : `${Math.round(x)}`);
const label = (r: { event: string; outcome: string }) => (r.outcome && r.outcome !== r.event && !r.event.endsWith(r.outcome) ? `${r.event}: ${r.outcome}` : r.event);
const chip = (on: boolean) => `min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm ${on ? "border-primary bg-primary/15 text-fg" : "border-border text-muted hover:text-fg"}`;
const volText = (r: BoardRowOut) => (r.venue === "kalshi" ? `${count(r.volumeDay)} contracts (${usd(r.dollarsDay)})` : usd(r.volumeDay));

/** One fact in a market's opened view: a name and a value, "–" when missing. */
function Fact({ name, value, note }: { name: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{name}</dt>
      <dd className="font-mono text-sm">{value}</dd>
      {note ? <dd className="text-[11px] leading-snug text-muted">{note}</dd> : null}
    </div>
  );
}

/** Cumulative depth of the book: Yes bids to the left of the price, Yes offers (Kalshi: No bids turned round) to the right. */
function DepthChart({ depth, unit = "contracts" }: { depth: Depth; unit?: string }) {
  const all = [...depth.bids, ...depth.asks];
  if (!all.length) return <p className="text-xs text-muted">– no resting orders listed</p>;
  const w = 300;
  const h = 70;
  const lo = Math.min(...all.map((l) => l.price));
  const hi = Math.max(...all.map((l) => l.price));
  const span = Math.max(0.01, hi - lo);
  const top = Math.max(...all.map((l) => l.total));
  const x = (p: number) => 4 + ((p - lo) / span) * (w - 8);
  const y = (q: number) => h - 2 - (q / top) * (h - 6);
  const steps = (levels: Depth["bids"]) => levels.map((l) => `${x(l.price).toFixed(1)},${y(l.total).toFixed(1)}`).join(" ");
  const text = `Order book depth: ${depth.bids.length} bid levels from ${cents(depth.bids[0]?.price)} down, ${count(depth.bids.at(-1)?.total)} ${unit} in all; ${depth.asks.length} offer levels from ${cents(depth.asks[0]?.price)} up, ${count(depth.asks.at(-1)?.total)} ${unit} in all`;
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={text} className="block max-w-sm">
      <title>{text}</title>
      {depth.bids.length > 0 && <polyline points={steps(depth.bids)} fill="none" stroke="var(--color-up)" strokeWidth={1.5} />}
      {depth.asks.length > 0 && <polyline points={steps(depth.asks)} fill="none" stroke="var(--color-down)" strokeWidth={1.5} />}
    </svg>
  );
}

/** Money within two cents of the best bid and ask, in one line under the depth chart (betsnext stage C). */
function NearLine({ depth }: { depth: Depth | null | undefined }) {
  const near = nearDollars(depth);
  return near ? <p className="mt-1 text-xs text-muted">{nearSentence(near)}</p> : null;
}

/**
 * bets7: under a single-side BUY (history or outside fair value), what $25 and $100 really pay walking the order book the
 * market opened with, and the edge after fees left at each (bets7.ts bookFill). Pairs are sized by their own check.
 */
function FillLine({ row, depth }: { row: BoardRowOut; depth: Depth | null | undefined }) {
  const v = row.verdict;
  const top = v && v.call !== "NO BET" ? v.edges.find((e) => e.kind === v.kind) : null;
  if (!top || top.other || !depth) return null;
  const line = fillSentence(FILL_DOLLARS.map((d) => bookFill(depth, top.side, row.venue, row.feeRate, d, top)), top.side);
  return line ? <p className="mt-1 text-xs font-medium">{line}</p> : null;
}

/**
 * bets8: under a pair BUY (cross-exchange gap or ladder contradiction), what $25 and $100 across BOTH legs really lock
 * in after fees, walking this market's book and the other leg's (read on opening, one request or two; bets8.ts pairFill).
 */
function PairFillLine({ row, depth }: { row: BoardRowOut; depth: Depth | null | undefined }) {
  const v = row.verdict;
  const top = v && v.call !== "NO BET" ? v.edges.find((e) => e.kind === v.kind) : null;
  const other = top?.other ?? null;
  const read = useServerFn(loadMarketBook);
  const [book, setBook] = useState<MarketBook | Failed | undefined>(undefined);
  useEffect(() => {
    if (!other || !depth) return;
    let live = true;
    read({ data: { venue: other.venue, id: other.id } }).then((x) => live && setBook(x)).catch(() => live && setBook({ failed: "The other leg's book could not be read just now." }));
    return () => {
      live = false;
    };
  }, [read, other, depth]);
  if (!top || !other || !depth) return null;
  if (book === undefined) return <p className="mt-1 text-xs text-muted">Reading the other leg's order book…</p>;
  const there = !isFailed(book) ? book.depth : null;
  if (!there) return <p className="mt-1 text-xs text-muted">The other leg's order book could not be read{!isFailed(book) && book.note ? ` (${book.note})` : ""}, so the pair's fill is not worked out.</p>;
  const otherFee = row.other && row.other.id === other.id ? row.other.feeRate : row.feeRate;
  const edge = { edge: top.edge, cost: top.cost, otherCost: other.cost };
  const line = pairFillSentence(FILL_DOLLARS.map((d) => pairFill({ book: depth, side: top.side, venue: row.venue, feeRate: row.feeRate }, { book: there, side: other.side, venue: other.venue, feeRate: otherFee ?? null }, d, edge)), top.kind === "ladder");
  return line ? <p className="mt-1 text-xs font-medium">{line}</p> : null;
}

/** Every stored market of one event: a stacked bar of the chances and, for a one-winner field, the sum check. */
function EventPanel({ venue, eventId }: { venue: string; eventId: string }) {
  const read = useServerFn(loadEventView);
  const [view, setView] = useState<EventView | Failed | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    read({ data: { venue, eventId } }).then((v) => live && setView(v)).catch(() => live && setView({ failed: "This event could not be read just now." }));
    return () => {
      live = false;
    };
  }, [read, venue, eventId]);
  if (view === undefined) return <p className="text-sm text-muted">Loading every market of this event…</p>;
  if (view === null) return <p className="text-sm text-muted">This event is no longer in the stored list.</p>;
  if (isFailed(view)) return <p className="text-sm text-down">{view.failed}</p>;
  const colours = ["var(--color-primary)", "var(--color-up)", "var(--color-down)", "var(--color-series-purple)", "var(--color-series-amber)", "var(--color-series-teal)", "var(--color-muted)"];
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{view.title} <span className="font-normal text-muted">· {view.outcomes.length} stored markets · {VENUE[view.venue]}, oldest price stored {et(view.seenAt)}</span></p>
      {view.stack.length > 0 && (
        <>
          <div className="flex h-5 w-full overflow-hidden rounded" role="img" aria-label={`Chances: ${view.stack.map((s) => `${s.label} ${chanceOf(s.price)}`).join(", ")}`}>
            {view.stack.map((s, i) => (
              <span key={s.label} style={{ width: `${(s.share * 100).toFixed(2)}%`, background: colours[i % colours.length] }} title={`${s.label} ${chanceOf(s.price)}`} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {view.stack.map((s, i) => (
              <li key={s.label} className="flex items-center gap-1">
                <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colours[i % colours.length] }} />
                {s.label} <span className="font-mono">{chanceOf(s.price)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {view.sum && (
        <p className={`rounded-lg bg-surface-2 px-3 py-2 text-sm`}>
          Sum check (at most one of these wins; one Yes of each pays $1 if one does, and nothing if none does):{" "}
          {view.sum.asks == null
            ? `– only ${view.sum.quoted} of ${view.sum.of} outcomes have an asking price, so the field cannot be summed.`
            : <>Yes asks add up to <span className="font-mono">{cents(view.sum.asks, 1)}</span>, <span className="font-mono">{cents(view.sum.asksAfterFees, 1)}</span> with the fees on 100 of each.{view.sum.under ? ` Under $1 after fees, seen at ${et(view.seenAt)}: the quotes disagree with each other, or the market expects a winner who is not listed. Not a sure gain.` : " Not under $1 after fees."}</>}
          <span className="block text-xs text-muted">The chances add up to {(view.sum.prices * 100).toFixed(1)}%.</span>
        </p>
      )}
      <ul className="divide-y divide-border rounded-lg border border-border text-sm">
        {view.outcomes.slice(0, 40).map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-3 px-3 py-1.5">
            <span className="min-w-0 flex-1">{o.outcome}</span>
            <span className="text-xs text-muted">{o.shut ? shutWords(view.venue, o.shut) : buyWords(o.bid, o.ask)}</span>
            <span className="w-12 text-right font-mono" title={basisTitle(o)}>{o.shut ? "–" : chanceOf(o.price)}</span>
          </li>
        ))}
      </ul>
      {view.outcomes.length > 40 && <p className="text-xs text-muted">The first 40 of {view.outcomes.length}, most likely first.</p>}
    </div>
  );
}

/** One market, opened: every figure the brief lists, the stored ones at once and the exchange's own on arrival. */
function MarketDetail({ row }: { row: BoardRowOut }) {
  const read = useServerFn(loadMarketExtras);
  const [extras, setExtras] = useState<MarketExtras | Failed | undefined>(undefined);
  const [eventOpen, setEventOpen] = useState(false);
  useEffect(() => {
    let live = true;
    read({ data: { venue: row.venue, id: row.id } }).then((x) => live && setExtras(x)).catch(() => live && setExtras({ failed: "The exchange's figures could not be read just now." }));
    return () => {
      live = false;
    };
  }, [read, row.venue, row.id]);
  const x = extras && !isFailed(extras) ? extras : null;
  const cal = x?.cal ?? row.cal;
  const oi = x?.openInterest ?? row.openInterest;
  const oiText = oi == null ? "–" : (x?.openInterestUnit ?? (row.openInterest != null ? "contracts" : null)) === "dollars" ? usd(oi) : `${count(oi)} contracts`;
  const venue = VENUE[row.venue];
  return (
    <div className="space-y-3 rounded-xl border border-border bg-bg p-3 sm:p-4">
      <p className="text-xs text-muted">Quote from {venue}'s list, stored {et(row.seenAt)}.{x ? ` Exchange figures below read ${et(x.at)}.` : ""}</p>
      {row.verdict ? (
        // bets5: the verdict with every edge it found, each after fees, and the flags.
        <div className="rounded-lg border border-border px-3 py-2">
          <p className="flex flex-wrap items-center gap-2"><VerdictBadge verdict={row.verdict} /> <span className="text-sm">{row.verdict.reason}</span></p>
          <CalledCheapLine verdict={row.verdict} venue={row.venue} className="mt-1" />
          {row.callOff ? <p className="mt-1 text-sm"><span className="font-medium">{CALL_OFF_LABEL}:</span> {row.callOff}</p> : null}
          {row.verdict.edges.length > 1 ? (
            <ul className="mt-1 list-disc pl-5 text-xs text-muted">
              {row.verdict.edges.map((e) => <li key={e.kind}>{e.reason}</li>)}
            </ul>
          ) : null}
          {row.verdict.flags.length ? <p className="mt-1 text-xs text-muted">Flags: {row.verdict.flags.join(" · ")}</p> : null}
          {row.verdict.record ? <p className="mt-1 text-xs text-muted">Record: {row.verdict.record}. Register {VERDICT_ID}.</p> : null}
        </div>
      ) : null}
      <BetTerms venue={row.venue} terms={x?.terms} closesAt={row.closesAt} clash={row.clash} url={row.url} reading={extras === undefined} rule={row.rule} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Fact name="Chance" value={chanceOf(row.price)} note={basisShort(row)} />
        <Fact name="Yes bid / ask" value={`${cents(row.bid)} / ${cents(row.ask)}`} />
        <Fact name="Spread" value={cents(row.spread, 1)} />
        <Fact name="Spread after fees" value={cents(row.spreadAfterFees, 1)} note="buy at the ask, sell at the bid, one-contract taker fee each way" />
        <Fact name="Really costs" value={<RealCostText quote={row} />} note="the price with the fee, for 100 shares or as many as are on offer" />
        <Fact name="Depth at best" value={row.bidSize == null && row.askSize == null ? "–" : `${count(row.bidSize)} / ${count(row.askSize)}`} note={row.venue === "polymarket" ? "Polymarket's list gives no sizes" : "contracts at the bid / ask"} />
        <Fact name="Traded, 24h" value={volText(row)} />
        <Fact name="Open interest" value={oiText} />
        <Fact name="Closes" value={<span suppressHydrationWarning>{whenText({ venue: row.venue, key: row.eventId || row.id, closesAt: row.closesAt, now: Date.now(), title: row.event, starts: row.starts || closeIsStart(row.venue, x?.terms, row.closesAt) })}</span>} note={x?.eventTime ? <>{et(row.closesAt)}; the event itself is due {et(x.eventTime)} (the market stays listed until it settles)</> : closeIsStart(row.venue, x?.terms, row.closesAt) ? <>{et(row.closesAt)}, when the event starts; it trades past that</> : et(row.closesAt)} />
        <Fact name="Settles by" value={x?.terms?.by || tidySource(row.settles) || "not named"} note={<>{x?.sources.map((s) => (s.url ? <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="mr-2 text-primary underline">{s.name || "source"} ↗</a> : <span key={s.name} className="mr-2">{s.name}</span>))}{row.url ? <a href={row.url} target="_blank" rel="noreferrer" className="text-primary underline">rules on {venue} ↗</a> : null}</>} />
      </dl>
      <div>
        <p className="text-xs text-muted">A week of the Yes price{x?.historyNote ? ` (${x.historyNote})` : ""}; the dashed line and band are the outside view.</p>
        {extras === undefined ? <p className="text-sm text-muted">Asking {venue} for the week's prices…</p> : <ProbChart xs={x?.history ?? []} view={cal} resolved={null} closed={false} />}
        <p className="mt-1 text-xs">
          {cal ? <>Markets at this price came true <span className="font-mono">{Math.round(cal.came * 100)} in 100</span> (95% range {Math.round(cal.lo * 100)}–{Math.round(cal.hi * 100)}, {cal.n.toLocaleString("en-US")} markets priced {Math.round(cal.from * 100)}–{Math.round(cal.to * 100)}¢).</> : "Markets at this price came true: – (no price, or too few settled markets at it)."}
          {cal ? <span className="block text-[11px] text-muted">Source: {cal.source}. Descriptive; not a forecast for this market.</span> : null}
        </p>
      </div>
      <div className="rounded-lg bg-surface-2/60 px-3 py-2 text-sm">
        {row.other ? (
          <>
            {row.pairKind === "pays" ? "A similar bet, not the same one, on" : row.pairKind === "rules" || row.pairKind === "open" || !row.pairDiff ? "Matched question on" : "Same bet on"} {VENUE[row.other.venue]}: <span className="font-mono">{chanceOf(row.other.price)}</span> ({buyWords(row.other.bid, row.other.ask)}, stored {et(row.other.seenAt)}). <RealCostText quote={row.other} lead="Really costs " />. {row.pairKind === "pays" ? "The two prices are not set against each other." : notCompared(pairLegs(row, row.other), Date.now()) ?? <>Gap <span className="font-mono">{pts(row.other.gap)}</span>; holding both sides at the asks ({row.other.way ?? "–"}) {row.other.afterFees == null ? "–" : row.other.afterFees > 0 ? <>pays <span className="font-mono text-up">{cents(row.other.afterFees, 1)}</span> a pair after fees</> : <>costs <span className="font-mono">{cents(-row.other.afterFees, 1)}</span> a pair more than it pays, after fees</>}.</>} <PairRules diff={row.pairDiff} kind={row.pairKind} />
            {row.other.url ? <a href={row.other.url} target="_blank" rel="noreferrer" className="ml-1 text-primary underline">Open ↗</a> : null}
          </>
        ) : (
          <span className="text-muted">Same bet on {row.venue === "kalshi" ? "Polymarket" : "Kalshi"}: – (no market there whose question and outcome match word for word).</span>
        )}
      </div>
      {row.venue === "kalshi" && (
        <div className="space-y-2">
          <p className="text-sm">
            Fee per order at the ask ({cents(row.ask)}):{" "}
            {x?.feeCents ? x.feeCents.map((f) => `${f.contracts} contract${f.contracts === 1 ? "" : "s"} ${f.cents}¢`).join(" · ") : "–"}
            <span className="block text-xs text-muted">Kalshi's taker fee, {((row.feeRate ?? 0.07) * 100).toFixed(1).replace(/\.0$/, "")}¢ × price × (1 − price) a contract, rounded up to the cent for each order.</span>
          </p>
          <div>
            <p className="text-xs text-muted">Order book depth (green: Yes bids; red: Yes offers, from No bids turned round)</p>
            {extras === undefined ? <p className="text-sm text-muted">Loading…</p> : x?.depth ? <><DepthChart depth={x.depth} /><NearLine depth={x.depth} /><FillLine row={row} depth={x.depth} /><PairFillLine row={row} depth={x.depth} /></> : <p className="text-sm text-muted">–</p>}
          </div>
          {x?.recent && (
            <p className="text-sm">
              Recent trades: {x.recent.length ? (() => {
                const t = tradeSummary(x.recent!);
                return <>{t.n} trades, {count(t.contracts)} contracts, Yes {cents(t.low)}–{cents(t.high)}{t.yesShare != null ? `, ${Math.round(t.yesShare * 100)}% of contracts bought by Yes takers` : ""}; the newest {et(x.recent[0].at)} at {cents(x.recent[0].yes)}.</>;
              })() : "none listed."}
              <span className="block text-xs text-muted">Kalshi's public trade list, the last 20. Facts only: who took which side has not been tested here as a signal.</span>
            </p>
          )}
          {x?.seriesMeta && (
            <p className="text-xs text-muted">
              Series {x.seriesMeta.ticker}{x.seriesMeta.frequency ? `, listed ${x.seriesMeta.frequency}` : ""}{x.seriesMeta.feeType ? `, fee type ${x.seriesMeta.feeType}${x.seriesMeta.feeMultiplier != null && x.seriesMeta.feeMultiplier !== 1 ? ` × ${x.seriesMeta.feeMultiplier}` : ""}` : ""}.
              {x.seriesMeta.contractUrl ? <a href={x.seriesMeta.contractUrl} target="_blank" rel="noreferrer" className="ml-1 text-primary underline">Contract terms ↗</a> : null}
            </p>
          )}
          {x && x.series.length > 0 && (
            <Fold inset summary="This series' settled markets" hint={`${x.series.length} most recent`}>
              <ul className="space-y-1 text-xs">
                {x.series.map((s) => (
                  <li key={s.ticker} className="flex flex-wrap justify-between gap-x-2">
                    <span className="min-w-0 flex-1">{s.title || s.ticker}</span>
                    <span className="font-mono text-muted">{et(s.closedAt)} · last {cents(s.last)} · {s.result ? (s.result === "yes" ? "Yes" : "No") : "–"}</span>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </div>
      )}
      {row.venue === "polymarket" && x?.depth && (
        <div>
          <p className="text-xs text-muted">Order book depth for Yes (green: bids; red: offers), from Polymarket's order book</p>
          <DepthChart depth={x.depth} unit="shares" />
          <NearLine depth={x.depth} />
          <FillLine row={row} depth={x.depth} /><PairFillLine row={row} depth={x.depth} />
        </div>
      )}
      {row.venue === "polymarket" && x && (
        <div className="space-y-1 text-sm">
          <p>Top 10 holders of Yes hold: <span className="font-mono">{x.holders ? `${Math.round(x.holders.top10Share * 100)}%` : "–"}</span>{x.holders ? <span className="text-muted"> of {x.holders.holders.toLocaleString("en-US")} holders listed{x.holders.basis === "partial" ? " (an upper bound: not every holder was listed)" : ""}</span> : null}</p>
          <p>Largest trades in 24h: {x.trades.length ? x.trades.map((t) => `${t.side === "BUY" ? "bought" : "sold"} ${usd(t.usd)} of ${t.outcome} at ${cents(t.price)}`).join("; ") : "–"}</p>
          <p className="text-xs text-muted">From Polymarket's public data API. Facts only: nothing tested here says large traders know better.</p>
        </div>
      )}
      {x?.rules ? (
        <Fold inset summary="Rules as listed" hint="settlement wording">
          <p className="text-xs">{x.rules}</p>
          {x.rules.length >= RULES_SHOWN ? <p className="mt-1 text-xs text-muted">This text stops at {RULES_SHOWN.toLocaleString("en-US")} letters. The rule may go on: read all of it on the bet's own page on {venue}.</p> : null}
        </Fold>
      ) : null}
      {x?.note ? <p className="text-xs text-muted">{x.note}</p> : null}
      {isFailed(extras) ? <p className="text-xs text-down">{extras.failed}</p> : null}
      <button type="button" onClick={() => setEventOpen((o) => !o)} aria-expanded={eventOpen} className="min-h-11 rounded-full border border-border px-4 text-sm text-primary hover:bg-surface-2">
        {eventOpen ? "Hide the whole event" : "See every market of this event"}
      </button>
      {eventOpen && <EventPanel venue={row.venue} eventId={row.eventId} />}
    </div>
  );
}

// ------------------------------------------------------------------ the tested fair value beside a price-ladder price

/** The underlying each price-ladder arm is read from, through the site's own daily history (loadSeries). */
const LADDER_SERIES: Record<LadderArm, { id: string; kind: "crypto" | "equity"; symbol: string; name: string }> = {
  btc: { id: "BTC-USD", kind: "crypto", symbol: "BTC", name: "Bitcoin" },
  eth: { id: "ETH-USD", kind: "crypto", symbol: "ETH", name: "Ether" },
  spx: { id: "^GSPC", kind: "equity", symbol: "^GSPC", name: "S&P 500" },
};
const LADDER_ARM_ID: Record<LadderArm, string> = { btc: "btc", eth: "eth", spx: "spx" };
type LadderInputs = Partial<Record<LadderArm, LadderInput | null>>;
const LadderContext = createContext<LadderInputs>({});

/** The history test's verdict for an arm, as a chip word: read from the results file, never typed in. */
function armWord(arm: LadderArm): "passed" | "failed" | "too few to tell" | "void" {
  const a = pmPriceLadder.arms.find((x) => x.id === LADDER_ARM_ID[arm]);
  return a?.verdict === "EDGE FOUND" ? "passed" : a?.verdict === "NO EDGE" ? "failed" : a?.verdict === "NOT ENOUGH DATA" ? "too few to tell" : "void";
}

/** "Site's bell curve 43¢" with the history test's chip, on price-ladder questions only; nothing elsewhere. */
function FairLine({ row }: { row: BoardRowOut }) {
  const inputs = useContext(LadderContext);
  const m = ladderFor(row);
  if (!m) return null;
  const p = liveLadderChance(m, inputs[m.arm], row.closesAt, Date.now());
  if (p == null) return null;
  const arm = pmPriceLadder.arms.find((x) => x.id === LADDER_ARM_ID[m.arm]);
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted" title={`A bell curve from the ${LADDER_SERIES[m.arm].name} price and its swing, with no drift: ${m.arm === "spx" ? "the last 60 daily closes, over the trading sessions left to the close (holidays and early closes counted as the exchange keeps them)" : "the last 720 hourly prices from Coinbase, the same method as the test"}. Tested ${pmPriceLadder.registered} on ${arm?.rows ?? "–"} past Kalshi questions: ${arm?.said ?? ""}`}>
      Site's bell curve <span className="font-mono text-fg">{chanceOf(p)}</span> vs the market's <span className="font-mono">{chanceOf(row.price)}</span>
      <EdgeChip word={armWord(m.arm)} />
      <span>context only</span>
    </span>
  );
}

const DEPTH_TONE = { deep: "border-up/50 text-up", fair: "border-border text-fg/80", thin: "border-down/50 text-down" } as const;

/**
 * bets4: how easy the shown price is to trade at (the spread, after fees where known, the money resting at the best
 * bid and ask, and a depth word by a stated rule). Context only.
 */
function LiquidityChip({ row }: { row: BoardRowOut }) {
  // bets10: the fee is in the cost to buy beside it (CostNow), so the spread is said bare here.
  const l = liquidityWords({ bid: row.bid, ask: row.ask, bidSize: row.bidSize, askSize: row.askSize, spreadAfterFees: null });
  if (!l) return <span>no quote</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5" title={l.title}>
      <span>{l.spread}</span>
      {l.resting ? <span className="hidden sm:inline">· {l.resting}</span> : null}
      <span className={`rounded-full border px-1.5 text-[11px] ${DEPTH_TONE[l.depth]}`}>{l.depth}</span>
    </span>
  );
}

/**
 * What each side really costs, beside the quote on every board line (kpm3-c, lib/real-cost.ts); before, it was the cost
 * over the middle and two break-even chances for ONE contract, which no other surface used. The title keeps the study's
 * reading (learn6: within LEARN6_MAX_EDGE in every price band). Context only; it names no side.
 */
function CostNow({ row }: { row: BoardRowOut }) {
  if (!bothCostWords(row)) return null;
  return (
    <span title={`Held to settlement, a side only pays if it comes true more often than this cost. In the site's study of 2026-12-21 (learn6), sides at every price won within ${cents(LEARN6_MAX_EDGE, 1)} of their marked price.`}>
      <RealCostText quote={row} />{" · "}
    </span>
  );
}

const pairLegs = (row: BoardRowOut, other: NonNullable<BoardRowOut["other"]>) => [{ venue: row.venue, at: row.seenAt }, { venue: other.venue, at: other.seenAt }];
/** kpm1: the gap to the other exchange with how old each price is, or why the two are not compared. */
function PairGap({ row, other }: { row: BoardRowOut; other: NonNullable<BoardRowOut["other"]> }) {
  const legs = pairLegs(row, other);
  const why = notCompared(legs, Date.now());
  if (why) return <span data-not-compared="" suppressHydrationWarning>· {why.charAt(0).toLowerCase() + why.slice(1, -1)}</span>;
  return (
    <span title={`${legAges(legs, Date.now())}.`} suppressHydrationWarning>
      · gap after fees <span className="font-mono">{other.afterFees == null ? "–" : fmtSigned(other.afterFees * 100, 1, "¢")}</span> ({VENUE[other.venue]} <ReadAt at={other.seenAt} every="30 min" />)
    </span>
  );
}

/** One market on one line; pressing it opens the detail in place. */
export function MarketLine({ row, open, onToggle, extra }: { row: BoardRowOut; open: boolean; onToggle: () => void; extra?: ReactNode }) {
  return (
    <li className={open ? "bg-surface-2/40" : ""}>
      {/* tabs31: on a phone the price and verdict sit under the question, not beside it. The verdict badge does not wrap
          ("LEANS YES · not a proven edge" is wider than half a phone), so beside it the question was squeezed to a word a
          line: three picks made an 8,432 px list on Kalshi › Markets, and the both-exchanges lists 6,700-6,900 px each. */}
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-14 w-full flex-col items-start gap-1 px-3 py-2 text-left sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
        <span className="min-w-0 max-sm:w-full">
          <span className="block text-sm leading-snug">{label(row)}</span>
          {/* One card layout (betsnext2): when, traded in 24h, the price's age in the same words as the question list and
             the event list; the board's own figures (quote, spread, open interest, the gap) lead and follow. */}
          <BetFacts
            className="mt-0.5"
            venue={row.venue}
            eventKey={row.eventId || row.id}
            title={row.event}
            starts={row.starts}
            closesAt={row.closesAt}
            volumeDay={row.volumeDay}
            price={row.price}
            showVenue={false}
            readAt={row.seenAt}
            lead={<>{extra ? <>{extra} · </> : null}<span title={BUY_TITLE}>{buyWords(row.bid, row.ask)}</span> · <CostNow row={row} /><LiquidityChip row={row} /></>}
            extra={
              <>
                <BetMoodChip mood={row.mood} />
                {row.openInterest != null && row.venue === "kalshi" ? <span>· {count(row.openInterest)} open</span> : null}
                {row.other && row.pairKind !== "pays" ? <PairGap row={row} other={row.other} /> : null}
                {row.pairDiff?.length && row.pairKind !== "close" && row.pairKind !== "open" ? <span className="text-warn" title={row.pairDiff.join(" ")}>· {row.pairKind === "pays" ? `not the same bet on ${VENUE[row.other?.venue ?? ""] ?? "the other exchange"}` : "their rules differ"}</span> : null}
                <RuleMark clash={row.clash} />
              </>
            }
          />
          <FairLine row={row} />
          {/* bets5: the verdict's reason, and for a buy its tested record (the badge is on the right). */}
          <VerdictLines verdict={row.verdict} venue={row.venue} className="mt-0.5" />
        </span>
        <span className="shrink-0 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-3 sm:text-right">
          <VerdictBadge verdict={row.verdict} className="mb-0.5" />
          <span className="block font-mono text-sm" title={basisTitle(row)}>{chanceText(row)}</span>
          {Math.abs(dayMove(row) ?? 0) >= 0.005 ? <BetMove className="block text-xs" venue={row.venue} change={dayMove(row)} suffix="today" /> : null}
        </span>
      </button>
      {open && <div className="px-3 pb-3 sm:px-4"><MarketDetail row={row} /></div>}
    </li>
  );
}

/** kpm2-b: the markets no list above holds because their exchange said they are not trading, with its reason. */
export function NotTradingFold({ venue, off }: { venue: string; off: NonNullable<Board["notTrading"]> }) {
  return (
    <Fold inset summary={`Not trading now: ${off.n.toLocaleString("en-US")} ${off.n === 1 ? "market" : "markets"}`} hint={off.counts}>
      <p className="text-xs text-muted">{VENUE[venue]} answered that these are not trading, so none has a verdict or a place in the lists. One comes back when {VENUE[venue]} next says it trades.</p>
      <ul className="mt-1 divide-y divide-border text-sm">
        {off.rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 py-1.5" data-not-trading-row="">
            <span className="min-w-0 flex-1">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{label(r)}</a> : label(r)}</span>
            <span className="text-xs text-muted" suppressHydrationWarning>{shutWords(r.venue, r.why)} · said {et(r.saidAt)}</span>
          </li>
        ))}
      </ul>
      {off.n > off.rows.length && <p className="mt-1 text-xs text-muted">The {off.rows.length} most traded of {off.n.toLocaleString("en-US")}.</p>}
    </Fold>
  );
}

function LeadList({ title, hint, rows, extra, openId, setOpen, empty }: { title: string; hint: string; rows: BoardRowOut[]; extra: (r: BoardRowOut) => ReactNode; openId: string | null; setOpen: (id: string | null) => void; empty: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border">
      <p className="border-b border-border px-3 py-2 sm:px-4"><span className="text-sm font-semibold">{title}</span> <span className="text-xs text-muted">· {hint}</span></p>
      {rows.length ? (
        <PhoneList first={2} total={rows.length} noun="markets" className="divide-y divide-border">
          {rows.map((r) => (
            <MarketLine key={`${title}-${r.id}`} row={r} extra={extra(r)} open={openId === `${title}|${r.id}`} onToggle={() => setOpen(openId === `${title}|${r.id}` ? null : `${title}|${r.id}`)} />
          ))}
        </PhoneList>
      ) : (
        <p className="px-4 py-3 text-sm text-muted">{empty}</p>
      )}
    </div>
  );
}

function ResolvedFold({ venue }: { venue: "kalshi" | "polymarket" }) {
  const read = useServerFn(loadResolvedRecent);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ResolvedView | Failed | undefined>(undefined);
  useEffect(() => {
    if (!open || view !== undefined) return;
    read({ data: { venue } }).then(setView).catch(() => setView({ failed: "The resolved markets could not be read just now." }));
  }, [open, view, read, venue]);
  const v = view && !isFailed(view) ? view : null;
  const list = (rows: ResolvedView["site"]) => (
    <ul className="divide-y divide-border text-sm">
      {rows.slice(0, 25).map((r) => (
        <li key={`${r.source}-${r.id}`} className="flex flex-wrap items-center justify-between gap-x-3 py-1.5">
          <span className="min-w-0 flex-1">{r.title}</span>
          <span className="font-mono text-xs text-muted">{et(r.closedAt)} · day before {cents(r.before)} · <span className={r.yes ? "text-up" : "text-down"}>{r.yes ? "Yes" : "No"}</span></span>
        </li>
      ))}
    </ul>
  );
  const brierText = (b: ResolvedView["siteBrier"]) => (b.score == null ? "–" : `${b.score.toFixed(3)} over ${b.n} markets`);
  return (
    <Fold inset className="mt-3" summary="Resolved in the last 7 days" hint="what is waiting to settle, and the price a day before close against what happened" open={open} onToggle={setOpen}>
      {!view ? <p className="text-muted">Loading…</p> : isFailed(view) ? <p className="text-down">{view.failed}</p> : (
        <div className="space-y-3">
          {v!.settle ? (
            <p className="text-sm" data-settle-line title="From the grading pass's own records: the markets it has asked about that are past their close with no result yet, and, for each result stored in the last 7 days, the hours from the close to when this site stored it. The pass asks a pending market again after an hour, so this is when the site learned the result, not the exchange's own settlement time.">
              <span className="font-medium">Settling:</span> {settleLine(v!.settle)}
            </p>
          ) : null}
          <div>
            <p className="font-medium">This site's own record <span className="font-normal text-muted">· Brier {brierText(v!.siteBrier)}</span></p>
            {v!.site.length ? list(v!.site) : <p className="text-muted">– No market this site wrote a price for a day ahead has settled in the last 7 days.</p>}
          </div>
          {venue === "polymarket" && (
            <div>
              <p className="font-medium">Polymarket's own list of closed markets <span className="font-normal text-muted">· Brier {brierText(v!.exchangeBrier)} · read {et(v!.exchangeReadAt)}</span></p>
              {v!.exchangeNote ? <p className="text-xs text-muted">{v!.exchangeNote}</p> : null}
              {v!.exchange.length ? list(v!.exchange) : <p className="text-muted">– Polymarket's closed list held no market for the last 7 days in this read.</p>}
            </div>
          )}
          <p className="text-xs text-muted">Brier is the average of (price − result)², where the result is 1 for Yes and 0 for No: 0 is perfect, 0.25 is what a flat 50¢ on everything scores. Descriptive only, from the markets listed; it grades no pick and is not a test.</p>
        </div>
      )}
    </Fold>
  );
}

function BigTradesFold() {
  const read = useServerFn(loadBigTrades);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Awaited<ReturnType<typeof loadBigTrades>> | undefined>(undefined);
  useEffect(() => {
    if (!open || view !== undefined) return;
    read().then(setView).catch(() => setView({ failed: "Polymarket's largest trades could not be read just now." }));
  }, [open, view, read]);
  const v = view && !isFailed(view) ? view : null;
  return (
    <Fold inset className="mt-3" summary="Polymarket's largest trades in the last 24 hours" hint="every market, $10,000 or more" open={open} onToggle={setOpen}>
      {!view ? <p className="text-muted">Loading…</p> : isFailed(view) ? <p className="text-down">{view.failed}</p> : (
        <div className="space-y-2">
          {v!.note ? <p className="text-xs text-muted">{v!.note}</p> : null}
          {v!.data?.trades.length ? (
            <ul className="divide-y divide-border text-sm">
              {v!.data.trades.map((t, i) => (
                <li key={`${t.tx}-${i}`} className="py-1.5">
                  <span className="block">{t.slug ? <a href={`https://polymarket.com/event/${encodeURIComponent(t.slug)}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">{t.title || t.slug}</a> : t.title || "–"}</span>
                  <span className="font-mono text-xs text-muted">{t.side === "BUY" ? "bought" : "sold"} {usd(t.usd)} of {t.outcome} at {cents(t.price)} · {et(t.at)}{t.tx ? <> · <a href={`https://polygonscan.com/tx/${t.tx}`} target="_blank" rel="noreferrer" className="text-primary underline">on-chain record ↗</a></> : null}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">{v!.data ? "– No trade of $10,000 or more in the stretch the list covered." : "–"}</p>}
          <p className="text-xs text-muted">From Polymarket's public trades list, read {et(v!.readAt)}{v!.data && v!.data.covers < 24 ? `; the list reached back only ${v!.data.covers.toFixed(1)} hours, so these are the largest of that stretch` : ""}. Wallets are left out. Facts only: following large trades is under a forward test that has not decided.</p>
        </div>
      )}
    </Fold>
  );
}

/** The board at the top of one exchange's tab. Reads the stored list (shared five minutes on the server); never polls. */
/** Kalshi's own word on the exchange: shown only when it is closed, paused or under maintenance, or has announced something. */
function ExchangeNotice() {
  const read = useServerFn(loadKalshiExchange);
  const [state, setState] = useState<(ExchangeState & { readAt: string }) | null>(null);
  useEffect(() => {
    let live = true;
    read().then((s) => live && setState(s)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [read]);
  if (!state) return null;
  const line = exchangeLine(state, Date.now());
  if (!line && !state.announcements.length) return null;
  return (
    <div className="border-b border-border px-4 py-2 text-sm sm:px-5" suppressHydrationWarning>
      {line ? <p>{line.charAt(0).toUpperCase() + line.slice(1)}. <span className="text-muted">Kalshi's status as read {et(state.readAt)}; read again within half an hour.</span></p> : null}
      {state.announcements.length > 0 && (
        <Fold inset summary="Kalshi's announcements" hint={`${state.announcements.length} active`}>
          <ul className="space-y-1 text-xs">
            {state.announcements.map((a, i) => (
              <li key={i}>
                <span className="text-muted">{a.at ? et(a.at) : ""} {a.kind}:</span> {a.message}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

export function MarketBoard({ venue }: { venue: "kalshi" | "polymarket" | "both" }) {
  const read = useServerFn(loadMarketBoard);
  const readSeries = useServerFn(loadSeries);
  const readHourly = useServerFn(loadIntraday);
  const [subject, setSubject] = useState("");
  const [filter, setFilter] = useState<BoardFilter | "">("");
  const [betsOnly, setBetsOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState("");
  const [qSent, setQSent] = useState("");
  const [within, setWithin] = useState(0);
  const [minDollars, setMinDollars] = useState(0);
  // bets6: with "Bets only", the smallest edge after fees and whether to leave out kinds whose test was judged and did not pass.
  const [minEdge, setMinEdge] = useState(0);
  const [trusted, setTrusted] = useState(false);
  const [sort, setSort] = useState<string>(venue === "both" ? "gap" : "volume");
  const [inputs, setInputs] = useState<LadderInputs>({});
  const [asked] = useState(() => new Set<LadderArm>());
  // The search is sent a moment after typing stops, and starts again from the first page.
  useEffect(() => {
    const t = setTimeout(() => {
      setQSent(q.trim());
      setOffset(0);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // fresh1: re-read after each collector run while shown, so the stored quotes and the edge after fees worked out from
  // them (bet-value.ts / bets-board.ts, on the server) are the latest stored ones, not the ones of the page load.
  const tick = useCollectorTick(`bet-board:${venue}`);
  useEffect(() => {
    let live = true;
    setBusy(true);
    read({ data: { venue, subject, filter, offset, q: qSent, within, minDollars, sort, bets: betsOnly, minEdge: betsOnly ? minEdge : 0, trusted: betsOnly && trusted } })
      .then((b) => {
        if (!live) return;
        if (isFailed(b)) setFailed(b.failed);
        else {
          setBoard(b);
          setFailed(null);
        }
      })
      .catch(() => live && setFailed("The market board could not be read just now."))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [read, venue, subject, filter, offset, qSent, within, minDollars, sort, betsOnly, minEdge, trusted, attempt, tick]);
  // The underlyings of any price-ladder question on screen, read once each through the site's own daily history.
  useEffect(() => {
    if (!board) return;
    const rows = [...board.rows, ...board.lead.movers, ...board.lead.fresh, ...board.lead.closing, ...board.lead.volume, ...board.picks.rows];
    for (const r of rows) {
      const m = ladderFor(r);
      if (!m || asked.has(m.arm)) continue;
      const arm = m.arm;
      asked.add(arm);
      if (arm === "spx") {
        readSeries({ data: LADDER_SERIES[arm] })
          .then((series) => {
            const sigmaDay = sigmaFromCloses(series.bars.map((b) => b.c));
            setInputs((prev) => ({ ...prev, [arm]: sigmaDay && series.price > 0 ? { spot: series.price, sigmaDay, asOf: series.asOf ?? null } : null }));
          })
          .catch(() => setInputs((prev) => ({ ...prev, [arm]: null })));
        continue;
      }
      // Coins: the tested swing, from the last 30 days of Coinbase hourly candles (the site's own 1-month chart read,
      // shared with every chart viewer, so no extra host or reader).
      readHourly({ data: { id: LADDER_SERIES[arm].id, kind: "crypto", span: "1M" } })
        .then((series) => {
          if ("error" in series) throw new Error(series.error);
          const closes = series.bars.map((b) => b.c);
          const sigmaHour = sigmaFromHourly(closes);
          const last = series.bars[series.bars.length - 1];
          setInputs((prev) => ({ ...prev, [arm]: sigmaHour && last && last.c > 0 ? { spot: last.c, sigmaHour, asOf: last.t } : null }));
        })
        .catch(() => setInputs((prev) => ({ ...prev, [arm]: null })));
    }
  }, [board, asked, readSeries, readHourly]);
  const name = VENUE[venue];
  const shown = subject ? board?.subjects.find((s) => s.subject === subject) : null;
  const allN = board?.subjects.reduce((s, c) => s + c.n, 0) ?? 0;
  const filterN = (f: BoardFilter) => (shown ? shown.filters[f] : board?.subjects.reduce((s, c) => s + c.filters[f], 0) ?? 0);
  return (
    <LadderContext.Provider value={inputs}>
    <Panel label={`${name} markets now`}>
      <PanelHeader lineage="bet-price" readAt={board ? et(board.asOf) : null} eyebrow={`${name} · newest price read ${board ? et(board.asOf) : "…"}`} title={venue === "both" ? "The same question on both exchanges" : `${name} markets now`}>
        {venue === "both"
          ? "Every question stored on Kalshi and Polymarket whose question and outcome match word for word, widest gap after fees first. The two exchanges' rules are not compared here: open a market and read both before treating them as one bet."
          : <>What moved, what is new, what closes today and what trades most, read from {name}'s own list. Press a market for its quote, costs, chart and the same bet elsewhere.</>}
      </PanelHeader>
      {venue === "kalshi" && <ExchangeNotice />}
      {failed && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pr-4">
          <Status kind="error">{failed}</Status>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary">Try again</button>
        </div>
      )}
      {/* bets10 item 5: the board arrives about 6,000 px tall, and drawn from a one-line placeholder it pushed the
         crowd's favourites below it off the screen (Kalshi › Markets wide: 0.26 of layout shift, live check
         2026-12-21). The placeholder holds a screen's height, so what follows starts below the fold. */}
      {!board && !failed && <div className="min-h-[100dvh]" data-board-held><Status kind="loading">Loading the stored {name} list…</Status></div>}
      {board && (
        <div className={`space-y-3 px-3 py-3 sm:px-5 ${busy ? "opacity-70" : ""}`}>
          {venue !== "both" && (
            // The tab's figure row (uiux5/uiux6 KPI rows; betsnext2): from this board, no request of its own.
            <KpiRow label={`${name} at a glance`} at={board.asOf} every="30 min" items={betKpis({ ...board, read: board.read, capped: board.capped }).map((k) => ({ key: k.key, label: k.label, value: k.value, sub: k.sub, title: k.title }))} />
          )}
          {venue !== "both" && (
            // The shared answer line: a bet has no up or down, and the badge follows the picking tests listed below.
            <AnswerLine
              trust={picksTrust(board.picks.tests)}
              sentence={board.picks.rows.length ? `Picks from ${name} tests that passed are listed under "The site's tested picks" below, each with its own test.` : `${board.own?.length ? `Our own forecasts read BUY where their after-fee test has passed. ${board.own.join(" ")}` : `No test of picking ${name} markets has passed yet.`} ${(board.bets?.total ?? 0).toLocaleString("en-US")} read BUY now, where an edge clears its bar after fees.${board.soFar ? "" : ` ${recordSentence(board.record, name)}`}`}
              source={`${name}'s own list; newest price`}
              asOf={et(board.asOf)}
            />
          )}
          {board.soFar && <BuysSoFar part={board.soFar} />}
          <div className="grid gap-3 lg:grid-cols-2">
            <LeadList title="Biggest movers" hint="24h move, with volume" rows={board.lead.movers} openId={openId} setOpen={setOpenId} empty="– No market moved two points or more on $500 or more of trading." extra={(r) => <span>24h <span className={`font-mono ${(r.changeDay ?? 0) > 0 ? "text-up" : "text-down"}`}>{pts(r.changeDay)}</span> · 1h <span className="font-mono">{pts(moveBesideLive(r.storedPrice ?? null, r.price, r.changeHour))}</span></span>} />
            <LeadList title="Newly listed" hint="opened in the last 3 days" rows={board.lead.fresh} openId={openId} setOpen={setOpenId} empty="– No market opened in the last 3 days, or the list has not yet stored opening times (filled from the next refresh)." extra={(r) => <span>listed {et(r.listedAt)}</span>} />
            <LeadList title="Closing in the next 24h" hint="most traded first" rows={board.lead.closing} openId={openId} setOpen={setOpenId} empty="– Nothing stored closes in the next 24 hours." extra={(r) => <span>closes {et(r.closesAt)}</span>} />
            <LeadList title="Highest volume" hint="24h, in dollars" rows={board.lead.volume} openId={openId} setOpen={setOpenId} empty="–" extra={() => null} />
          </div>
          {(() => {
            // How old the rows above are: the list is re-read in stretches, so one row can be hours older than the list's
            // newest read (tabs upgrade 2026-12-07). Said once here rather than left to the small print on each row.
            const lead = [...board.lead.movers, ...board.lead.fresh, ...board.lead.closing, ...board.lead.volume];
            const seen = lead.map((r) => Date.parse(r.seenAt ?? "")).filter(Number.isFinite);
            const aside = Number(board.lead.setAside) || 0;
            if (!seen.length && !aside) return null;
            const oldest = seen.length ? new Date(Math.min(...seen)).toISOString() : null;
            const newest = seen.length ? new Date(Math.max(...seen)).toISOString() : null;
            return (
              <p className="px-1 text-xs text-muted" suppressHydrationWarning>
                {oldest && newest ? `The quotes in these four lists were stored between ${et(oldest)} and ${et(newest)}; press a market for its live quote. ` : ""}
                {aside > 0 ? `${aside.toLocaleString("en-US")} open ${aside === 1 ? "market is" : "markets are"} left out of "Closing" and "Highest volume" because the price is 1.5¢ or less or 98.5¢ or more: usually a game already over and waiting to settle. They are still in the full list below.` : ""}
              </p>
            );
          })()}
          {venue !== "both" && <div className="rounded-xl border border-border px-3 py-2 sm:px-4">
            <p className="text-sm font-semibold">The site's tested picks</p>
            {board.picks.rows.length ? (
              // tabs30: every pick drawn on a phone made Kalshi › Markets 13,834 px tall (was 8,991); a phone starts with three.
              <PhoneList first={3} total={board.picks.rows.length} noun="picks" className="divide-y divide-border" open={!!openId?.startsWith("pick|")}>
                {board.picks.rows.map((r) => (
                  <MarketLine key={`pick-${r.id}`} row={r} open={openId === `pick|${r.id}`} onToggle={() => setOpenId(openId === `pick|${r.id}` ? null : `pick|${r.id}`)} />
                ))}
              </PhoneList>
            ) : (
              board.own?.length ? null : <p className="text-sm"><span className="font-medium">Untested.</span> <span className="text-muted">No test of picking {name} markets has passed, so the site picks nothing here. The price is the best estimate available.</span></p>
            )}
            <ul className="mt-1 space-y-0.5 text-xs text-muted">
              {board.picks.tests.map((t) => (
                <li key={t.id}><span className={t.verdict === "passed" ? "text-up" : "text-fg/80"}>{t.verdict === "passed" ? "Passed" : t.verdict === "running" ? "Running" : "Did not pass"}</span>: {t.name}. {t.said}</li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted">Every prediction-market test, including the ones that failed, is on the Record tab under "Do we have an edge?".</p>
          </div>}
          <div>
            <div role="group" aria-label="Subject" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1">
              <button type="button" aria-pressed={!subject} onClick={() => { setSubject(""); setOffset(0); }} className={chip(!subject)}>All <span className="ml-1 font-mono text-xs">{allN.toLocaleString("en-US")}</span></button>
              {SUBJECTS.map((s) => {
                const n = board.subjects.find((c) => c.subject === s)?.n ?? 0;
                return (
                  <button key={s} type="button" aria-pressed={subject === s} onClick={() => { setSubject(s); setOffset(0); }} className={chip(subject === s)}>
                    {s} <span className="ml-1 font-mono text-xs">{n.toLocaleString("en-US")}</span>
                  </button>
                );
              })}
            </div>
            <div role="group" aria-label="Filter" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1">
              {/* bets5: only the markets whose verdict is BUY YES or BUY NO, largest edge after fees first. */}
              <button type="button" aria-pressed={betsOnly} onClick={() => { const on = !betsOnly; setBetsOnly(on); setSort(on ? "edge" : venue === "both" ? "gap" : "volume"); setOffset(0); }} className={`${chip(betsOnly)} font-semibold`} title={`Markets whose verdict is BUY YES or BUY NO (rule ${VERDICT_ID}), largest edge after fees first`}>
                Bets only <span className="ml-1 font-mono text-xs">{(subject ? board.bets?.bySubject[subject] ?? 0 : board.bets?.total ?? 0).toLocaleString("en-US")}</span>
              </button>
              <button type="button" aria-pressed={!filter} onClick={() => { setFilter(""); setOffset(0); }} className={chip(!filter)}>No filter</button>
              {FILTERS.map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setOffset(0); }} className={chip(filter === f)}>
                  {FILTER_NAMES[f]} <span className="ml-1 font-mono text-xs">{filterN(f).toLocaleString("en-US")}</span>
                </button>
              ))}
            </div>
            {board.bets?.why && <p className="px-1 text-sm" data-no-buy="">{board.bets.now ?? board.bets.why}</p>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col text-xs text-muted sm:max-w-xs">
              Search
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words in the question or outcome" className="mt-0.5 min-h-11 rounded-md border border-border bg-bg px-3 text-sm text-fg" />
            </label>
            <label className="flex flex-col text-xs text-muted">
              Closes within
              <select value={within} onChange={(e) => { setWithin(Number(e.target.value)); setOffset(0); }} className="mt-0.5 min-h-11 rounded-md border border-border bg-bg px-2 text-sm text-fg">
                {WITHIN_HOURS.map((h) => <option key={h} value={h}>{h === 0 ? "any time" : h < 48 ? `${h} hours` : `${h / 24} days`}</option>)}
              </select>
            </label>
            <label className="flex flex-col text-xs text-muted">
              Traded in 24h
              <select value={minDollars} onChange={(e) => { setMinDollars(Number(e.target.value)); setOffset(0); }} className="mt-0.5 min-h-11 rounded-md border border-border bg-bg px-2 text-sm text-fg">
                {MIN_DOLLARS.map((d) => <option key={d} value={d}>{d === 0 ? "any amount" : `${usd(d)} or more`}</option>)}
              </select>
            </label>
            {betsOnly && (
              <label className="flex flex-col text-xs text-muted">
                Edge after fees
                <select value={minEdge} onChange={(e) => { setMinEdge(Number(e.target.value)); setOffset(0); }} className="mt-0.5 min-h-11 rounded-md border border-border bg-bg px-2 text-sm text-fg">
                  {MIN_EDGES.map((c) => <option key={c} value={c / 100}>{c === 0 ? "any edge" : `${c}¢ a share or more`}</option>)}
                </select>
              </label>
            )}
            {betsOnly && (
              <label className="flex min-h-11 items-center gap-2 self-end text-xs text-muted" title="Leaves out BUYs whose kind of edge has been judged and did not pass (the record line above).">
                <input type="checkbox" checked={trusted} onChange={(e) => { setTrusted(e.target.checked); setOffset(0); }} className="h-5 w-5" />
                Hide kinds whose test did not pass{board?.buyFilters?.worse.length ? ` (${board.buyFilters.worse.map((k) => EDGE_NAMES[k].toLowerCase()).join(", ")})` : " (none judged yet)"}
              </label>
            )}
            <label className="flex flex-col text-xs text-muted">
              Order
              <select value={sort} onChange={(e) => { setSort(e.target.value); setOffset(0); }} className="mt-0.5 min-h-11 rounded-md border border-border bg-bg px-2 text-sm text-fg">
                {SORTS.map((o) => <option key={o} value={o}>{SORT_NAMES[o]}</option>)}
              </select>
            </label>
          </div>
          <div className="rounded-xl border border-border">
            <p className="border-b border-border px-3 py-2 text-sm text-muted sm:px-4" aria-live="polite">
              {subject || "Every subject"}{board.bets?.on ? " · Bets only" : ""}{filter ? ` · ${FILTER_NAMES[filter]}` : ""}{board.query.q ? ` · "${board.query.q}"` : ""} · showing {board.total ? `${(board.offset + 1).toLocaleString("en-US")}–${(board.offset + board.rows.length).toLocaleString("en-US")}` : "0"} of {board.total.toLocaleString("en-US")} open markets, {SORT_NAMES[(SORTS as readonly string[]).includes(board.query.sort) ? (board.query.sort as (typeof SORTS)[number]) : "volume"].toLowerCase()} first
            </p>
            {board.rows.length ? (
              <PhoneList key={`${board.offset}`} first={5} total={board.rows.length} noun="on this page" className="divide-y divide-border">
                {board.rows.map((r) => (
                  <MarketLine key={`row-${r.id}`} row={r} extra={<span>{r.subject}{r.other ? " · on both exchanges" : ""}</span>} open={openId === `row|${r.id}`} onToggle={() => setOpenId(openId === `row|${r.id}` ? null : `row|${r.id}`)} />
                ))}
              </PhoneList>
            ) : (
              <p className="px-4 py-3 text-sm text-muted">{board.bets?.on ? "– No open market here has an edge after fees that the verdict rule accepts: every one reads NO BET." : "– No open market here passes this filter."}</p>
            )}
            {board.total > board.pageSize && (
              <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-1 text-sm text-muted">
                <span>{(board.offset + 1).toLocaleString("en-US")}–{Math.min(board.offset + board.pageSize, board.total).toLocaleString("en-US")} of {board.total.toLocaleString("en-US")}</span>
                <span className="flex gap-3">
                  <button type="button" disabled={board.offset === 0} onClick={() => setOffset(Math.max(0, board.offset - board.pageSize))} className="min-h-11 px-2 text-primary disabled:text-muted">← Earlier</button>
                  <button type="button" disabled={board.offset + board.pageSize >= board.total} onClick={() => setOffset(board.offset + board.pageSize)} className="min-h-11 px-2 text-primary disabled:text-muted">More →</button>
                </span>
              </div>
            )}
          </div>
          {venue !== "both" && board.notTrading ? <NotTradingFold venue={venue} off={board.notTrading} /> : null}
          {venue !== "both" && <ResolvedFold venue={venue} />}
          {venue === "polymarket" && <BigTradesFold />}
          <Fold inset className="mt-3" summary="How this board works" hint="where each figure comes from">
            <div className="space-y-2 text-xs text-muted">
              <p>Every quote is {name}'s own, from the list this site stores every half hour (the time is on each line); the opened market adds what {name} answers at that moment. Volume is the last 24 hours: Kalshi counts contracts, shown beside their value at the price; Polymarket counts dollars. "–" means the figure is missing.</p>
              <p>Biggest movers: the day's move by {name}'s own figure, at least {board.rule.moverMin * 100} points, on at least ${board.rule.moverMinDollars} of trading, leaving out questions all but decided (3¢ or less, 97¢ or more) and quotes more than 10¢ wide; the hour's move is Polymarket's own figure (Kalshi gives none). Newly listed: opened for trading in the last {board.rule.newHours} hours. Closing and Highest volume leave out markets priced 1.5¢ or less or 98.5¢ or more. Filters: closing within {board.rule.closingHours} hours; a spread of {board.rule.maxSpread * 100}¢ or less; ${board.rule.minDollarsDay.toLocaleString("en-US")} or more traded in a day; a market on the other exchange whose question and outcome match word for word; a site model (an outside source wrote a chance for it in the last 2 days, tested or not).</p>
              <p>Spread after fees is buying one Yes at the ask and selling it back at the bid with a one-contract taker fee each way. The gap to the other exchange holds both sides at the asking prices with a fee on each leg; the two exchanges' rules may differ, so a gap may not be the same bet.</p>
              <p>"Markets at this price came true N in 100" is descriptive: {venue === "kalshi" ? "the archive calibration atlas (register 2026-12-02-archive-calibration-atlas), Kalshi markets priced a day before close, every subject pooled" : "the site's accuracy audit (register 2026-12-01-accuracy-audit), Polymarket questions priced a day before close"}. It is shown as context and used in no score.</p>
              <p>Search keeps markets whose question, outcome, category or id hold every word typed. "Closes within" and "Traded in 24h" narrow the list; paging reaches every market they keep. The gap after fees is holding Yes on one exchange and No on the other at the asking prices with a one-contract taker fee on each leg; the match is word for word on question and outcome, and the two exchanges' settlement rules are not compared.</p>
              <p>"Site's bell curve" appears only on Bitcoin, Ether and S&P 500 price-ladder questions: the chance that the price ends inside the question's band, from the last price and its last 60 days' daily swing (coins spread over 24 hours, the S&P 500 over its trading sessions), with no drift. The same curve, from the site's own data a day before the close, was tested against Kalshi's price on {pmPriceLadder.arms.reduce((n, a) => n + a.rows, 0).toLocaleString("en-US")} past questions (register {pmPriceLadder.registerId}); its chip is that test's verdict. {pmPriceLadder.headline} It is shown as context only and never as a pick.</p>
              <p>The verdict (BUY YES, BUY NO or NO BET) is one rule, written down before any verdict was shown or graded (register {VERDICT_ID}). It reads three edges, each after the fee the exchange charges on the order at the market's own rate: the same question on the other exchange (Yes here and No there, or the reverse, under $1 after both fees, at the size resting on both books; the match is word for word and the two rules are not compared); the site's own graded history at this price (kept for the record and not shown as a BUY, since its BUYs lost money after fees and its backtest, 2026-12-20-bets7-history-v2-backtest, passed at no hours to close); and an outside fair value the site already stores (options, fed funds futures, the inflation nowcast, weather models or sportsbook lines) clearing the registered flag rule. NO BET when the quote is over {VERDICT_RULE.maxQuoteAgeMin} minutes old, the market closes within {VERDICT_RULE.minMinutesToClose} minutes, the book is one-sided, under ${VERDICT_RULE.minRestingDollars} rests at the price, edges point at opposite sides, or none clears its bar. "BUY" names the side an edge after fees favours; it is not a stake, a size or an order, and every verdict says "not tested yet" until the rule is judged on 2027-06-30. Related tests are quoted beside each edge with their verdicts.</p>
              {board.own?.length ? <p>A fourth edge is our own forecast, made without the price (register 2026-12-28-buys14-own-chance-buy-shown). It is read only for the kinds of bet whose after-fee test passed, while the forecast is under a day old, its quote under 30 minutes old and the price within 5¢ of the tested one. It stops for good if those bets lose money later. {board.own.join(" ")}</p> : null}
              <p>The board reads {board.read.toLocaleString("en-US")} stored markets{board.capped ? ", the most traded (the cap); quieter ones are in the full list below" : ""}. Nothing here places an order, sizes a stake or advises anyone.</p>
            </div>
          </Fold>
        </div>
      )}
    </Panel>
    </LadderContext.Provider>
  );
}
