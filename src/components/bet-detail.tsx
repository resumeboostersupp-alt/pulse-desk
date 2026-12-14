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
import { breakEven, chancePct, closesText, money, orderFee, storedWhen } from "@/components/ui/bet-format";
import { leaderOf } from "@/lib/bets";
import { nearSentence } from "@/lib/bets-board";
import { whatMoved } from "@/lib/bet-moves";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const cents = (x: number | null) => (x == null || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`);
const count = (x: number) => (!Number.isFinite(x) ? "—" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `${(x / 1e3).toFixed(0)}K` : Math.floor(x).toLocaleString("en-US"));

/** When the quotes are from, in words: a clock time for a live answer, the stored list's own UTC time otherwise. */
export function quotedAt(at: string, live: boolean): string {
  const t = Date.parse(live ? at : `${at.replace(" ", "T")}Z`);
  if (!at || !Number.isFinite(t)) return live ? "just now" : "the last refresh";
  return live ? new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" }) : storedWhen(at);
}

/** A day's move in points of chance, coloured only when it is a point or more. */
export function Move({ change }: { change: number | null }) {
  if (change == null) return <span className="text-muted">—</span>;
  const points = change * 100;
  if (Math.abs(points) < 0.05) return <span className="text-muted">0</span>;
  return <span className={Math.abs(points) < 1 ? "text-muted" : points > 0 ? "text-up" : "text-down"}>{points > 0 ? "+" : "−"}{Math.abs(points).toFixed(Math.abs(points) < 10 ? 1 : 0)}</span>;
}

/**
 * The leader's price over the last month as a line, with the scale it is drawn on; the day's contracts traded as bars
 * under it where the exchange gives them (Kalshi's daily candles); "what moved it" in one line above it (betsnext
 * stage C: the biggest day and the stored stories and events of that day, as timing only); and the money near the
 * best price under it. `mood` is the slot for sentiment4's MoodLine (the mood of what is written about the question),
 * placed beside "what moved it".
 */
function History({ points: all, label, venue, questionKey, near, mood }: { points: BetDetail["history"]; label: string; venue: string; questionKey: string; near?: BetDetail["near"]; mood?: ReactNode }) {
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
  if (points.length < 3) return <>
    <p className="text-xs text-muted">The exchange gave too little price history to draw.</p>
    {mood}
    {nearLine}
  </>;
  const w = 560;
  const h = 96;
  const lo = Math.max(0, Math.min(...points.map((x) => x.p)) - 0.03);
  const hi = Math.min(1, Math.max(...points.map((x) => x.p)) + 0.03);
  const t0 = points[0].t;
  const span = Math.max(1, points.at(-1)!.t - t0);
  const xy = (pt: { t: number; p: number }) => `${(((pt.t - t0) / span) * w).toFixed(1)},${(h - ((pt.p - lo) / Math.max(0.0001, hi - lo)) * h).toFixed(1)}`;
  const first = points[0].p;
  const last = points.at(-1)!.p;
  const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  // Volume bars: Kalshi's daily candles carry the contracts traded; Polymarket's price history carries none.
  const volumes = points.filter((x) => typeof x.v === "number" && x.v >= 0);
  const vTop = Math.max(0, ...volumes.map((x) => x.v as number));
  const vh = 28;
  const barW = Math.max(2, Math.min(14, (w / Math.max(1, points.length)) * 0.6));
  const traded = volumes.reduce((sum, x) => sum + (x.v as number), 0);
  return (
    <figure>
      {moved || mood ? (
        <div className="mb-2 space-y-1 text-xs">
          {moved ? <p><span className="font-semibold text-fg">What moved it: </span><span className="text-muted">{moved.sentence}</span></p> : null}
          {mood}
        </div>
      ) : null}
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted">
        <span>
          "{label}" over the last {Math.round(span / 86400)} days: <span className="font-mono text-fg">{(first * 100).toFixed(0)}</span> to <span className="font-mono text-fg">{(last * 100).toFixed(0)}</span> in 100
        </span>
        <span className="font-mono">scale {(lo * 100).toFixed(0)} to {(hi * 100).toFixed(0)}</span>
      </figcaption>
      <div className="relative mt-1">
        <svg viewBox={`0 0 ${w} ${h}`} className="h-24 w-full" preserveAspectRatio="none" role="img" aria-label={`Price of ${label} over the last month, from ${(first * 100).toFixed(0)} to ${(last * 100).toFixed(0)} in 100`}>
          <polyline points={points.map(xy).join(" ")} fill="none" stroke="var(--color-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <CatalystOverlay rows={drawn} xFrac={(r) => (r.t / 1000 - t0) / span} unit="points" />
      </div>
      {vTop > 0 ? (
        <svg viewBox={`0 0 ${w} ${vh}`} className="mt-0.5 h-7 w-full" preserveAspectRatio="none" role="img" aria-label={`Contracts traded each day: ${Math.round(traded).toLocaleString("en-US")} over the window, the most in one day ${Math.round(vTop).toLocaleString("en-US")}`}>
          {volumes.map((x) => {
            const bh = Math.max(1, ((x.v as number) / vTop) * vh);
            return <rect key={x.t} x={(((x.t - t0) / span) * w - barW / 2).toFixed(1)} y={(vh - bh).toFixed(1)} width={barW.toFixed(1)} height={bh.toFixed(1)} fill="var(--color-muted)" opacity="0.45" />;
          })}
        </svg>
      ) : null}
      <div className="flex justify-between font-mono text-xs text-muted">
        <span>{day(points[0].t)}</span>
        <span>{day(points.at(-1)!.t)}</span>
      </div>
      <p className="mt-1 text-[11px] text-muted">
        {vTop > 0 ? `Bars: contracts traded each day (${Math.round(traded).toLocaleString("en-US")} in the window), from Kalshi's daily candles.` : venue === "polymarket" ? "Polymarket's price history gives no volume, so no volume bars are drawn." : "Kalshi gave no daily volume for this window."}
      </p>
      {nearLine}
      <CatalystChips filter={filter} inWindow={drawn.length} className="mt-2" />
      <CatalystTable rows={drawn} symbol={`${venue}-${questionKey}`} unit="points" className="mt-2" />
    </figure>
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
  // Kalshi's standard rate, rounded up to the cent on the order as Kalshi does; Polymarket's rate as it lists it for
  // this question (none where it lists none), worked the same way this site works it everywhere else.
  const rate = detail.venue === "kalshi" ? 0.07 : detail.feeRate ?? 0;
  const fee = cost != null ? orderFee(detail.venue, rate, cost, shares) : 0;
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
          Breaks even if right {breakEven(cost, rate * cost * (1 - cost))} times in 100.{" "}
          {rate > 0 ? `Includes ${detail.venue === "kalshi" ? "Kalshi's standard fee" : `Polymarket's listed ${(rate * 100).toFixed(1)}% taker fee`} of about ${money(fee)}${detail.venue === "kalshi" ? " (some Kalshi series charge a different multiple)" : ", worked as the rate times the price times one less the price, a share; check the exchange's own figure before trading"}. ` : detail.venue === "polymarket" && detail.feeRate == null ? "No fee is included: Polymarket's listing did not give a fee this page can work out (its fee schedule is not the rate × price × (1 − price) kind). " : ""}
          {stored ? `This is the stored quote from ${storedWhen(detail.storedAt)}, not one asked of the exchange just now, so it may no longer be on offer. ` : ""}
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
                      <td className="py-1 text-right" suppressHydrationWarning>{Number.isFinite(t) ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-muted">
            One row per outcome per day, written once by the first refresh of that day and never edited: the price for "yes", with the most anyone offered (bid) and the least anyone asked (ask) at that moment. The newest sixty rows are shown. It is the record this site grades its own predictions against, not a forecast and not a tested signal. "Written at" is on your clock; rows from before the time was kept show "–".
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
        {detail.closesAt && !detail.closed ? <span className="text-fg/80">{closesText(detail.closesAt)} ({detail.closesAt.slice(0, 16).replace("T", " ")} UTC, the exchange's stated time). </span> : null}
        {detail.closed ? <span className="text-down">This question has closed; the figures below are its last quotes and nothing is on offer. </span> : null}
        {detail.live ? `Asked of ${VENUE[detail.venue] ?? "the exchange"} at ${quotedAt(detail.at, true)}.` : detail.note || `These are the stored quotes from ${quotedAt(detail.storedAt || detail.at, false)}.`}
        {stale > 0 ? ` ${stale} of the ${outcomes.length} outcomes listed were not in its answer and show the stored quote from ${quotedAt(detail.storedAt, false)}, marked "stored".` : ""}
        {detail.total > outcomes.length ? ` The ${outcomes.length} likeliest of ${detail.total} outcomes are listed.` : ""}
        {!detail.live && !detail.closed ? (
          <>
            {" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="inline-flex min-h-11 items-center px-1 text-primary underline-offset-2 hover:underline">Ask again</button>
          </>
        ) : null}
      </p>

      <Prediction detail={detail} questionKey={questionKey} />

      <BetOutside detail={detail} venue={venue} questionKey={questionKey} />

      <BetMedia detail={detail} venue={venue} questionKey={questionKey} />

      <Panel label="Every outcome">
        <PanelHeader as="h3" eyebrow="The exchange" title="Every outcome, and what it costs">
          {detail.live ? "Live from the exchange" : "Stored quotes"}; scroll the table sideways on a narrow screen.
        </PanelHeader>
        <div className="border-b border-border px-4 py-3 sm:px-5">
          {/* sentiment4: pass <MoodLine mood={reading.mood} /> as `mood` once CardReading.mood ships (betsnext leaves the slot). */}
          <History points={detail.history} label={detail.historyOf} venue={venue} questionKey={questionKey} near={detail.near} />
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
                    {o.closed ? <span className="ml-1 rounded bg-surface-2 px-1 text-xs text-muted">closed</span> : detail.live && !o.fresh ? <span className="ml-1 rounded bg-surface-2 px-1 text-xs text-muted">stored</span> : null}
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
          "Day" is the move over the last day in points of chance, from the exchange's own figures. "Buy no" is one dollar less the best bid for yes. Sizes are what stands at that one price. "Traded today" is the exchange's own figure for the last day ({detail.venue === "polymarket" ? "dollars" : "contracts"}), as stored at the last refresh{detail.storedAt ? ` (${storedWhen(detail.storedAt)})` : ""}: how busy the outcome is, not a tested signal.{cross ? ` The last column is the same bet's stored bid and ask on ${VENUE[other]}; check its rules before treating the two as one bet.` : ""}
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
