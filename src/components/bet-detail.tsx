import { useMemo, useEffect, useState, type ReactNode } from "react";
import { CatalystChips, CatalystOverlay, CatalystTable, useCatalystFilter } from "@/components/chart-catalysts";
import { useServerFn } from "@tanstack/react-start";
import { isFailed, loadBetDetail, type Failed } from "@/lib/bets.functions";
import { Prediction } from "@/components/bet-prediction";
import { BetMedia } from "@/components/bet-media";
import { BetOutside } from "@/components/bet-outside";
import type { BetDetail, DetailOutcome } from "@/lib/bet-detail.server";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { Fold } from "@/components/ui/fold";
import { BetTerms, PairRules } from "@/components/bet-terms";
import { closeIsStart, etWords } from "@/lib/plain/bet-terms-words";
import { whenText } from "@/lib/plain/say-b";
import { breakEven, chancePct, money, orderFee, stakeFeeRate, stampET, storedWhen } from "@/components/ui/bet-format";
import { RealCostText } from "@/components/real-cost";
import { realCosts } from "@/lib/real-cost";
import { leaderOf } from "@/lib/bets";
import { nearSentence } from "@/lib/bets-board";
import { whatMoved } from "@/lib/bet-moves";
import { otherAge, ownStored, storedSpan } from "@/components/bet-detail-words";
import { ChartFigure, KitLine, RangeChips } from "@/components/ui/chart-kit";
import { asOfWords, chartSummary, fitRanges, lastSpan, tickDigits } from "@/lib/chart-kit";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const cents = (x: number | null) => (x == null || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`);
const count = (x: number) => (!Number.isFinite(x) ? "—" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `${(x / 1e3).toFixed(0)}K` : Math.floor(x).toLocaleString("en-US"));

/** When the quotes are from, in words: a clock time for a live answer, the stored list's own time otherwise, both New York. */
export function quotedAt(at: string, live: boolean): string {
  const t = Date.parse(live ? at : `${at.replace(" ", "T")}Z`);
  if (!at || !Number.isFinite(t)) return live ? "just now" : "the last refresh";
  return live ? new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "America/New_York" }) + " ET" : storedWhen(at);
}

/** A day's move in points of chance, coloured only when it is a point or more. */
export function Move({ change }: { change: number | null }) {
  if (change == null) return <span className="text-muted">—</span>;
  const points = change * 100;
  if (Math.abs(points) < 0.05) return <span className="text-muted">0</span>;
  return <span className={Math.abs(points) < 1 ? "text-muted" : points > 0 ? "text-up" : "text-down"}>{points > 0 ? "+" : "−"}{Math.abs(points).toFixed(Math.abs(points) < 10 ? 1 : 0)}</span>;
}

function History({ points: all, label, venue, questionKey, near, mood, closed, elsewhere }: { points: BetDetail["history"]; label: string; venue: string; questionKey: string; near?: BetDetail["near"]; mood?: ReactNode; closed?: boolean; /** The same outcome on the other exchange (when every word agrees): its price to buy Yes now, drawn as a line. */ elsewhere?: DetailOutcome["elsewhere"] }) {
  const points = useMemo(() => (Array.isArray(all) ? all : []).filter((x) => x && Number.isFinite(x.t) && Number.isFinite(x.p)).sort((a, b) => a.t - b.t), [all]);
  // Catalysts (owner 2026-12-09): the stored events for this question (matched news, the Fed, CPI and jobs days). The
  // moves are measured on each UTC day's last price here, in points of chance.
  const bars = useMemo(() => {
    const byDay = new Map<string, { t: number; c: number }>();
    for (const x of points) byDay.set(new Date(x.t * 1000).toISOString().slice(0, 10), { t: x.t * 1000, c: x.p });
    return [...byDay.values()];
  }, [points]);
  const filter = useCatalystFilter({ kind: "bet", symbol: points.length >= 3 ? `${venue}:${questionKey}` : "", bars });
  const drawn = useMemo(() => filter.shown.filter((r) => !r.future && bars.length > 0 && r.t >= bars[0].t - 43_200_000), [filter.shown, bars]);
  const moved = useMemo(() => whatMoved(points, filter.rows.filter((r) => !r.future)), [points, filter.rows]);
  const nearLine = near ? <p className="mt-2 text-xs text-muted">{nearSentence(near, near.of)}</p> : null;
  const series = useMemo(() => points.map((x) => ({ t: x.t * 1000, v: x.p })), [points]);
  // charts-a: range chips, only for spans the history fills (1D, 5D, 1M); the whole history by default.
  const ranges = useMemo(() => fitRanges(series).filter((r) => r.ms < 27 * 86_400_000), [series]);
  const [range, setRange] = useState<string>("All");
  const picked = ranges.find((r) => r.label === range) ?? null;
  const pts = useMemo(() => (picked ? lastSpan(series, picked.ms) : series), [series, picked]);
  if (points.length < 3) return <>
    <p className="text-xs text-muted">The exchange gave too little price history to draw.</p>
    {mood}
    {nearLine}
  </>;
  const other = !closed && elsewhere && elsewhere.ask != null && Number.isFinite(elsewhere.ask) && elsewhere.ask > 0 && elsewhere.ask < 1 ? elsewhere : null;
  const lo = Math.max(0, Math.min(...pts.map((x) => x.v), ...(other ? [other.ask as number] : [])) - 0.03);
  const hi = Math.min(1, Math.max(...pts.map((x) => x.v), ...(other ? [other.ask as number] : [])) + 0.03);
  const t0 = pts[0].t / 1000;
  const span = Math.max(1, (pts[pts.length - 1].t - pts[0].t) / 1000);
  const lastMs = points.at(-1)!.t * 1000;
  const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 && v > 0 ? 1 : 0)}%`;
  const dayTime = (t: number) => new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", ...(span < 3 * 86400 ? { hour: "numeric", minute: "2-digit" } : {}) });
  // Volume bars: Kalshi's daily candles carry the contracts traded; Polymarket's price history carries none.
  const w = 560;
  const volumes = points.filter((x) => typeof x.v === "number" && x.v >= 0 && x.t >= t0);
  const vTop = Math.max(0, ...volumes.map((x) => x.v as number));
  const vh = 28;
  const barW = Math.max(2, Math.min(14, (w / Math.max(1, points.length)) * 0.6));
  const traded = volumes.reduce((sum, x) => sum + (x.v as number), 0);
  return (
    <ChartFigure
      title={`"${label}" over the last ${span < 86400 ? `${Math.max(1, Math.round(span / 3600))} hours` : `${Math.round(span / 86400)} days`}`}
      actions={ranges.length ? <RangeChips ranges={[...ranges, { label: "All", ms: Number.POSITIVE_INFINITY, title: "All the history the exchange gave" }]} value={picked ? picked.label : "All"} onChange={setRange} label="Time range of the price chart" /> : null}
      summary={chartSummary(pts, { unit: "chance" })}
      asOf={closed ? null : asOfWords(lastMs, Date.now(), 26 * 3_600_000)}
      source={`${VENUE[venue] ?? venue}'s own price history; drawn from ${(lo * 100).toFixed(0)} to ${(hi * 100).toFixed(0)} in 100, not from 0`}
      height={140}
    >
      {moved || mood ? (
        <div className="mb-2 space-y-1 text-xs">
          {moved ? <p><span className="font-semibold text-fg">What moved it: </span><span className="text-muted">{moved.sentence}</span></p> : null}
          {mood}
        </div>
      ) : null}
      <KitLine
        points={pts}
        label={label}
        height={140}
        yDomain={[lo, hi]}
        tone="primary"
        formatValue={pct}
        formatTick={(v) => `${(v * 100).toFixed(Math.max(0, tickDigits(lo, hi, 4) - 2))}%`}
        formatTime={dayTime}
        refs={other ? [{ v: other.ask as number, label: `${VENUE[other.venue] ?? other.venue}: Yes cost ${pct(other.ask as number)} ${otherAge(other.seenAt)}`, tone: "primary" }] : []}
        overlay={(frac) => <CatalystOverlay rows={drawn} xFrac={(r) => frac(r.t)} unit="points" />}
      />
      {vTop > 0 ? (
        <svg viewBox={`0 0 ${w} ${vh}`} className="mt-0.5 h-7 w-full" preserveAspectRatio="none" role="img" aria-label={`Contracts traded each day: ${Math.round(traded).toLocaleString("en-US")} over the window, the most in one day ${Math.round(vTop).toLocaleString("en-US")}`}>
          {volumes.map((x) => {
            const bh = Math.max(1, ((x.v as number) / vTop) * vh);
            return <rect key={x.t} x={(((x.t - t0) / span) * w - barW / 2).toFixed(1)} y={(vh - bh).toFixed(1)} width={barW.toFixed(1)} height={bh.toFixed(1)} fill="var(--color-muted)" opacity="0.45" />;
          })}
        </svg>
      ) : null}
      <p className="mt-1 text-[11px] text-muted">
        {vTop > 0 ? `Bars: contracts traded each day (${Math.round(traded).toLocaleString("en-US")} in the window), from Kalshi's daily candles.` : venue === "polymarket" ? "Polymarket's price history gives no volume, so no volume bars are drawn." : "Kalshi gave no daily volume for this window."}
      </p>
      {nearLine}
      <CatalystChips filter={filter} inWindow={drawn.length} className="mt-2" />
      <CatalystTable rows={drawn} symbol={`${venue}-${questionKey}`} unit="points" className="mt-2" />
    </ChartFigure>
  );
}

/** What a stake buys on one side of one outcome, at the price on offer now. */
function Cost({ detail }: { detail: BetDetail }) {
  const priced = detail.outcomes.filter((o) => o.ask != null || o.bid != null);
  // It opens on the pick: the leader of a field, or whichever side of a yes-or-no bet the price favours.
  const lead = leaderOf(priced, detail.exclusive);
  const [pick, setPick] = useState(lead?.id ?? priced[0]?.id ?? "");
  const [side, setSide] = useState<"yes" | "no">(lead && !lead.yesSide ? "no" : "yes");
  const [stake, setStake] = useState("100");
  const o = priced.find((x) => x.id === pick) ?? priced[0];
  if (detail.closed) return <p className="text-sm text-muted">This question has closed, so nothing can be bought on it now.</p>;
  if (!o) return <p className="text-sm text-muted">No outcome has a quote to buy at.</p>;
  // A quote the exchange did not give just now is the stored one: it may no longer be on offer.
  const stored = !o.fresh;
  const cost = side === "yes" ? o.ask : o.bid != null ? 1 - o.bid : null;
  const available = side === "yes" ? o.askSize : o.bidSize;
  const dollars = Math.max(0, Number(stake) || 0);
  const shares = cost != null && cost > 0 ? dollars / cost : 0;
  // The rate the board and the gaps list charge (e2e1, bet-format.ts stakeFeeRate): Kalshi's series rate, rounded up to
  // the cent on the order as Kalshi does; Polymarket's listed rate, an unknown one at its highest listed rate.
  const rate = stakeFeeRate(detail.venue, detail.feeRate);
  const fee = cost != null ? orderFee(detail.venue, rate, cost, shares) : 0;
  const unknownFee = detail.venue === "polymarket" && detail.feeRate == null;
  const win = shares - dollars - fee;
  const name = (x: DetailOutcome) => (x.other ? `${x.outcome} (against ${x.other})` : x.outcome);
  const input = "min-h-11 rounded-md border border-border bg-bg px-2 py-1.5 text-base sm:text-sm";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Put</span>
        <span className="flex items-center gap-1">$<input aria-label="Dollars" inputMode="decimal" value={stake} onChange={(event) => setStake(event.target.value.replace(/[^0-9.]/g, "").slice(0, 8))} className={`${input} w-24 font-mono`} /></span>
        <span className="text-muted">on</span>
        <select aria-label="Side" value={side} onChange={(event) => setSide(event.target.value as "yes" | "no")} className={input}>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
        {priced.length > 1 && (
          <select aria-label="Outcome" value={o.id} onChange={(event) => setPick(event.target.value)} className={`${input} w-full min-w-0 sm:w-auto sm:max-w-[16rem]`}>
            {priced.map((x) => (
              <option key={x.id} value={x.id}>{name(x)}</option>
            ))}
          </select>
        )}
      </div>
      {cost == null ? (
        <p className="mt-2 text-sm text-muted">Nobody is offering that side right now.</p>
      ) : (
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-border bg-bg px-3 py-2"><dt className="text-xs text-muted">Costs a share</dt><dd className="font-mono text-lg">{cents(cost)}</dd></div>
          <div className="rounded-lg border border-border bg-bg px-3 py-2"><dt className="text-xs text-muted">Buys</dt><dd className="font-mono text-lg">{count(shares)} shares</dd></div>
          <div className="rounded-lg border border-border bg-bg px-3 py-2"><dt className="text-xs text-muted">If right</dt><dd className="font-mono text-lg text-up">+{money(win)}</dd></div>
          <div className="rounded-lg border border-border bg-bg px-3 py-2"><dt className="text-xs text-muted">If wrong</dt><dd className="font-mono text-lg text-down">−{money(dollars + fee)}</dd></div>
        </dl>
      )}
      {cost != null && (
        <p className="mt-3 text-sm text-muted">
          <RealCostText cost={realCosts({ venue: detail.venue, ...o, feeRate: detail.feeRate })[side]} lead={`${side === "yes" ? "Yes" : "No"} really costs `} />. For your amount it breaks even if right {breakEven(cost, shares > 0 ? fee / shares : rate * cost * (1 - cost))} times in 100.{" "}
          {rate > 0 ? `Includes ${detail.venue === "kalshi" ? (rate === 0.07 ? "Kalshi's standard fee" : "this Kalshi series' fee") : unknownFee ? "Polymarket's highest listed taker fee (5%), because its listing gave no fee this page can work out," : `Polymarket's listed ${(rate * 100).toFixed(1)}% taker fee`} of about ${money(fee)}${detail.venue === "kalshi" ? "" : ", worked as the rate times the price times one less the price, a share; check the exchange's own figure before trading"}. ` : detail.venue === "kalshi" ? "This Kalshi series charges no taker fee. " : ""}
          {stored ? `This is the stored quote from ${storedWhen(ownStored(o, detail))}, not one asked of the exchange just now, so it may no longer be on offer. ` : ""}
          {available == null ? "The exchange did not give the size on offer at this price." : shares > available ? `Only ${count(available)} shares stand at this price, so an order this size would fill part of the way at worse prices.` : `${count(available)} shares stand at this price, enough for this order.`}
        </p>
      )}
    </div>
  );
}

/** The daily prices this site itself wrote down for the question, folded away: the stored record, as written. */
function StoredMarks({ detail }: { detail: BetDetail }) {
  const marks = Array.isArray(detail.marks) ? detail.marks : null;
  const nameOf = new Map((Array.isArray(detail.outcomes) ? detail.outcomes : []).map((o) => [o.id, o.other ? `${o.outcome} against ${o.other}` : o.outcome]));
  const many = nameOf.size > 1;
  return (
    <Fold summary="This site's own daily record of these prices" hint={marks == null ? "could not be read" : marks.length ? `${marks.length} stored ${marks.length === 1 ? "row" : "rows"}, newest first` : "nothing written down"} className="border-t border-border">
      {marks == null ? (
        <p className="text-muted">The stored daily prices could not be read just now.</p>
      ) : marks.length === 0 ? (
        <p className="text-muted">Nothing has been written down for this question. Once a day the site writes down the price of each actively traded bet that closes within about six weeks; this one has not met that so far.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[22rem] text-left text-[13px] tabular-nums">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Day (UTC)</th>
                  {many && <th className="py-1 pr-2 font-normal">Outcome</th>}
                  <th className="py-1 pr-2 text-right font-normal">Price</th>
                  <th className="py-1 pr-2 text-right font-normal">Bid</th>
                  <th className="py-1 pr-2 text-right font-normal">Ask</th>
                  <th className="py-1 text-right font-normal">Written at</th>
                </tr>
              </thead>
              <tbody>
                {marks.map((m) => {
                  const t = m.markedAt ? Date.parse(m.markedAt) : NaN;
                  return (
                    <tr key={`${m.id}-${m.day}`} className="border-t border-border">
                      <td className="py-1 pr-2">{m.day || "–"}</td>
                      {many && <td className="py-1 pr-2">{nameOf.get(m.id) ?? m.id}</td>}
                      <td className="py-1 pr-2 text-right">{m.price == null ? "–" : cents(m.price)}</td>
                      <td className="py-1 pr-2 text-right">{m.bid == null ? "–" : cents(m.bid)}</td>
                      <td className="py-1 pr-2 text-right">{m.ask == null ? "–" : cents(m.ask)}</td>
                      <td className="py-1 text-right" suppressHydrationWarning>{Number.isFinite(t) ? stampET(m.markedAt) : "–"}{m.afterStart ? <span className="block text-muted">after the start</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-muted">
            One row per outcome per day, written once by the first refresh of that day and never edited: the price for "yes", with the most anyone offered (bid) and the least anyone asked (ask) at that moment. The newest sixty rows are shown. It is the record this site grades its own predictions against, not a forecast and not a tested signal. "Written at" is on your clock; rows from before the time was kept show "–".{marks.some((m) => m.afterStart) ? " \"After the start\" marks a price from during or after the game: it knew part of the result." : ""}
          </p>
        </>
      )}
    </Fold>
  );
}

/** One question opened up: every outcome with what it costs now and how much is on offer, the rules, a month of price, and a cost calculator. */
export function BetDetailPanel({ venue, questionKey }: { venue: string; questionKey: string }) {
  const fetchDetail = useServerFn(loadBetDetail);
  const [detail, setDetail] = useState<BetDetail | Failed | null | undefined>(undefined);
  const [all, setAll] = useState(false);
  // Asking again is a deliberate click; nothing here asks on its own after a failure.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setDetail(undefined);
    setAll(false);
    fetchDetail({ data: { venue, key: questionKey } })
      .then((d) => live && setDetail(d ?? null))
      .catch(() => live && setDetail({ failed: "This question could not be read just now." }));
    return () => {
      live = false;
    };
  }, [fetchDetail, venue, questionKey, attempt]);

  if (detail === undefined) return <div className="border-t border-border bg-bg"><Status kind="loading">Asking {VENUE[venue] ?? "the exchange"} for this question now…</Status></div>;
  if (detail === null) return <div className="border-t border-border bg-bg"><Status kind="empty">This question is no longer in the stored list. It has most likely closed or been settled.</Status></div>;
  if (isFailed(detail))
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-border bg-bg pb-3 pr-4 sm:pb-0">
        <Status kind="error">{detail.failed} Nothing is wrong with the question itself.</Status>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary hover:bg-surface-2">Try again</button>
      </div>
    );
  const outcomes = Array.isArray(detail.outcomes) ? detail.outcomes : [];
  const shown = all ? outcomes : outcomes.slice(0, 8);
  const cross = outcomes.some((o) => o.elsewhere);
  const other = detail.venue === "kalshi" ? "polymarket" : "kalshi";
  const stale = detail.live ? outcomes.filter((o) => !o.fresh).length : 0;
  return (
    <div className="min-w-0 space-y-4 border-t border-border bg-bg px-3 py-4 sm:px-4">
      <p className="text-sm text-muted" suppressHydrationWarning>
        {detail.closesAt && !detail.closed ? <span className="text-fg/80">{whenText({ venue: detail.venue, key: detail.outcomes?.[0]?.id ?? "", closesAt: detail.closesAt, now: Date.now(), title: detail.title, starts: closeIsStart(detail.venue, detail.terms, detail.closesAt) })} ({etWords(detail.closesAt)}, the exchange's stated {closeIsStart(detail.venue, detail.terms, detail.closesAt) ? "end, which is when the event starts" : "time"}). </span> : null}
        {detail.closed ? <span className="text-down">This question has closed; the figures below are its last quotes and nothing is on offer. </span> : null}
        {detail.live ? `Asked of ${VENUE[detail.venue] ?? "the exchange"} at ${quotedAt(detail.at, true)}.` : detail.note || `These are the stored quotes from ${storedSpan(detail)}.`}
        {stale > 0 ? ` ${stale} of the ${outcomes.length} outcomes listed were not in its answer and show a stored quote, marked "stored" with its own time.` : ""}
        {detail.total > outcomes.length ? ` The ${outcomes.length} likeliest of ${detail.total} outcomes are listed.` : ""}
        {!detail.live && !detail.closed ? (
          <>
            {" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="inline-flex min-h-11 items-center px-1 text-primary underline-offset-2 hover:underline">Ask again</button>
          </>
        ) : null}
      </p>

      <BetTerms venue={detail.venue} terms={detail.terms} closesAt={outcomes.find((o) => o.outcome === detail.termsOf)?.closesAt ?? detail.closesAt} clash={detail.clash} of={outcomes.length > 1 ? detail.termsOf : undefined} url={detail.url} />
      {detail.pairDiff ? <p className="text-sm">{outcomes.length > 1 ? `${detail.termsOf} is` : "This is"} also listed on {VENUE[other]}. <PairRules diff={detail.pairDiff} kind={detail.pairKind} /></p> : null}

      <Prediction detail={detail} questionKey={questionKey} />

      <BetOutside detail={detail} venue={venue} questionKey={questionKey} />

      <BetMedia detail={detail} venue={venue} questionKey={questionKey} />

      <Panel label="Every outcome">
        <PanelHeader as="h3" eyebrow="The exchange" title="Every outcome, and what it costs">
          {detail.live ? "Live from the exchange" : "Stored quotes"}; scroll the table sideways on a narrow screen.
        </PanelHeader>
        <div className="border-b border-border px-4 py-3 sm:px-5">
          {/* sentiment4: pass <MoodLine mood={reading.mood} /> as `mood` once CardReading.mood ships (betsnext leaves the slot). */}
          <History points={detail.history} label={detail.historyOf} venue={venue} questionKey={questionKey} near={detail.near} closed={detail.closed} elsewhere={detail.outcomes.find((o) => o.outcome === detail.historyOf)?.elsewhere ?? null} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="sticky left-0 bg-surface px-3 py-2 font-medium">Outcome</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Chance</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Day</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Buy yes</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Buy no</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Traded today</th>
                {cross && <th scope="col" className="px-3 py-2 text-right font-medium">On {VENUE[other]}</th>}
              </tr>
            </thead>
            <tbody className="font-mono text-sm">
              {shown.map((o) => (
                <tr key={o.id} className="border-t border-border align-top">
                  <th scope="row" className="sticky left-0 max-w-[10rem] bg-surface px-3 py-2 text-left font-sans font-normal sm:max-w-none">
                    {o.outcome}{o.other ? <span className="text-muted"> against {o.other}</span> : null}
                    {o.closed ? <span className="ml-1 rounded bg-surface-2 px-1 text-xs text-muted">closed</span> : !o.fresh ? <span className="ml-1 rounded bg-surface-2 px-1 text-xs text-muted" data-own-read={o.id} suppressHydrationWarning>stored {storedWhen(ownStored(o, detail))}</span> : null}
                  </th>
                  <td className="px-2 py-2 text-right">{chancePct(o.price, true)}</td>
                  <td className="px-2 py-2 text-right"><Move change={o.change} /></td>
                  <td className="px-2 py-2 text-right">{cents(o.ask)}{o.askSize != null && <span className="block text-xs text-muted">{count(o.askSize)} on offer</span>}</td>
                  <td className="px-2 py-2 text-right">{o.bid == null ? "—" : cents(1 - o.bid)}{o.bidSize != null && <span className="block text-xs text-muted">{count(o.bidSize)} on offer</span>}</td>
                  <td className="px-2 py-2 text-right">{typeof o.volumeDay === "number" && Number.isFinite(o.volumeDay) ? `${detail.venue === "polymarket" ? "$" : ""}${count(o.volumeDay)}` : "–"}</td>
                  {cross && (
                    <td className="px-3 py-2 text-right">
                      {o.elsewhere ? (
                        <a href={o.elsewhere.url || undefined} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                          {o.elsewhere.bid != null && o.elsewhere.ask != null ? `${cents(o.elsewhere.bid)} / ${cents(o.elsewhere.ask)}` : "listed"}
                          <span className="block text-xs text-muted" suppressHydrationWarning>stored {otherAge(o.elsewhere.seenAt)}</span>
                        </a>
                      ) : "—"}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {outcomes.length > 8 && (
          <button type="button" onClick={() => setAll((open) => !open)} aria-expanded={all} className="flex min-h-11 w-full items-center gap-2 border-t border-border px-4 text-left text-sm font-medium text-primary hover:bg-surface-2 sm:px-5">
            <span aria-hidden="true">{all ? "−" : "+"}</span>
            {all ? "Show the top eight" : `Show all ${outcomes.length}`}
          </button>
        )}
        <p className="border-t border-border px-4 py-3 text-xs text-muted sm:px-5">
          "Day" is the move over the last day in points of chance, from the exchange's own figures. "Buy no" is one dollar less the best bid for yes. Sizes are what stands at that one price. "Traded today" is the exchange's own figure for the last day ({detail.venue === "polymarket" ? "dollars" : "contracts"}), as stored when the outcome was last read: how busy the outcome is, not a tested signal.{cross ? ` The last column is the same bet's stored bid and ask on ${VENUE[other]}; check its rules before treating the two as one bet.` : ""}
        </p>
        <StoredMarks detail={detail} />
      </Panel>

      <Panel label="What a stake buys">
        <PanelHeader as="h3" eyebrow="Arithmetic, not advice" title={detail.live ? "What a stake buys, at the price on offer now" : "What a stake would have bought, at the stored quote"} />
        <div className="px-4 py-3 sm:px-5"><Cost detail={detail} /></div>
        <p className="border-t border-border px-4 py-3 text-xs text-muted sm:px-5">{detail.fee} This is arithmetic on the exchange's quote, the same for anyone; it is not a suggestion to bet, and the site cannot place one.</p>
      </Panel>

      {detail.rules && (
        <Panel label="How it settles">
          <Fold summary="How it settles" hint="the exchange's own rules">
            <p className="whitespace-pre-line text-muted">{detail.rules}</p>
          </Fold>
        </Panel>
      )}
    </div>
  );
}
