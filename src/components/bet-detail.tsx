import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isFailed, loadBetDetail, type Failed } from "@/lib/bets.functions";
import { Prediction } from "@/components/bet-prediction";
import { BetMedia } from "@/components/bet-media";
import { BetOutside } from "@/components/bet-outside";
import type { BetDetail, DetailOutcome } from "@/lib/bet-detail.server";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const cents = (x: number | null) => (x == null || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`);
const count = (x: number) => (!Number.isFinite(x) ? "—" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `${(x / 1e3).toFixed(0)}K` : Math.floor(x).toLocaleString());

/** When the quotes are from, in words: a clock time for a live answer, the stored list's own UTC time otherwise. */
export function quotedAt(at: string, live: boolean): string {
  const t = Date.parse(live ? at : `${at.replace(" ", "T")}Z`);
  if (!at || !Number.isFinite(t)) return live ? "just now" : "the last refresh";
  return live ? new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" }) : `${at} UTC`;
}

/** A day's move in points of chance, coloured only when it is a point or more. */
export function Move({ change }: { change: number | null }) {
  if (change == null) return <span className="text-muted">—</span>;
  const points = change * 100;
  if (Math.abs(points) < 0.05) return <span className="text-muted">0</span>;
  return <span className={Math.abs(points) < 1 ? "text-muted" : points > 0 ? "text-up" : "text-down"}>{points > 0 ? "+" : "−"}{Math.abs(points).toFixed(Math.abs(points) < 10 ? 1 : 0)}</span>;
}

/** The leader's price over the last month as a line, with the scale it is drawn on. */
function History({ points: all, label }: { points: Array<{ t: number; p: number }>; label: string }) {
  const points = (Array.isArray(all) ? all : []).filter((x) => x && Number.isFinite(x.t) && Number.isFinite(x.p)).sort((a, b) => a.t - b.t);
  if (points.length < 3) return <p className="text-xs text-muted">The exchange gave too little price history to draw.</p>;
  const w = 560;
  const h = 96;
  const lo = Math.max(0, Math.min(...points.map((x) => x.p)) - 0.03);
  const hi = Math.min(1, Math.max(...points.map((x) => x.p)) + 0.03);
  const t0 = points[0].t;
  const span = Math.max(1, points.at(-1)!.t - t0);
  const xy = (pt: { t: number; p: number }) => `${(((pt.t - t0) / span) * w).toFixed(1)},${(h - ((pt.p - lo) / Math.max(0.0001, hi - lo)) * h).toFixed(1)}`;
  const first = points[0].p;
  const last = points.at(-1)!.p;
  const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted">
        <span>
          "{label}" over the last {Math.round(span / 86400)} days: <span className="font-mono text-fg">{(first * 100).toFixed(0)}</span> to <span className="font-mono text-fg">{(last * 100).toFixed(0)}</span> in 100
        </span>
        <span className="font-mono">scale {(lo * 100).toFixed(0)} to {(hi * 100).toFixed(0)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} className="mt-1 h-24 w-full" preserveAspectRatio="none" role="img" aria-label={`Price of ${label} over the last month, from ${(first * 100).toFixed(0)} to ${(last * 100).toFixed(0)} in 100`}>
        <polyline points={points.map(xy).join(" ")} fill="none" stroke="var(--color-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-between font-mono text-[10px] text-muted">
        <span>{day(points[0].t)}</span>
        <span>{day(points.at(-1)!.t)}</span>
      </div>
    </figure>
  );
}

/** What a stake buys on one side of one outcome, at the price on offer now. */
function Cost({ detail }: { detail: BetDetail }) {
  const priced = detail.outcomes.filter((o) => o.ask != null || o.bid != null);
  const [pick, setPick] = useState(priced[0]?.id ?? "");
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [stake, setStake] = useState("100");
  const o = priced.find((x) => x.id === pick) ?? priced[0];
  if (detail.closed) return <p className="text-xs text-muted">This question has closed, so nothing can be bought on it now.</p>;
  if (!o) return <p className="text-xs text-muted">No outcome has a quote to buy at.</p>;
  // A quote the exchange did not give just now is the stored one: it may no longer be on offer.
  const stored = !o.fresh;
  const cost = side === "yes" ? o.ask : o.bid != null ? 1 - o.bid : null;
  const available = side === "yes" ? o.askSize : o.bidSize;
  const dollars = Math.max(0, Number(stake) || 0);
  const shares = cost != null && cost > 0 ? dollars / cost : 0;
  // Only Kalshi's fee is worked in: its formula is published. Polymarket's listed rate is stated beside the figures, not applied.
  const rate = detail.venue === "kalshi" ? 0.07 : 0;
  const fee = cost != null ? shares * rate * cost * (1 - cost) : 0;
  const win = shares - dollars - fee;
  const name = (x: DetailOutcome) => (x.other ? `${x.outcome} (against ${x.other})` : x.outcome);
  const input = "rounded-md border border-border bg-bg px-2 py-1.5 text-sm";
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
          <select aria-label="Outcome" value={o.id} onChange={(event) => setPick(event.target.value)} className={`${input} max-w-[16rem]`}>
            {priced.map((x) => (
              <option key={x.id} value={x.id}>{name(x)}</option>
            ))}
          </select>
        )}
      </div>
      {cost == null ? (
        <p className="mt-2 text-sm text-muted">Nobody is offering that side right now.</p>
      ) : (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-[11px] uppercase tracking-wider text-muted">Costs a share</dt><dd className="font-mono">{cents(cost)}</dd></div>
          <div><dt className="text-[11px] uppercase tracking-wider text-muted">Buys</dt><dd className="font-mono">{count(shares)} shares</dd></div>
          <div><dt className="text-[11px] uppercase tracking-wider text-muted">If right</dt><dd className="font-mono text-up">+${win.toFixed(2)}</dd></div>
          <div><dt className="text-[11px] uppercase tracking-wider text-muted">If wrong</dt><dd className="font-mono text-down">−${(dollars + fee).toFixed(2)}</dd></div>
        </dl>
      )}
      {cost != null && (
        <p className="mt-2 text-xs text-muted">
          Breaks even if right {Math.min(100, Math.ceil((cost + rate * cost * (1 - cost)) * 100))} times in 100.{" "}
          {rate > 0 ? `Includes a fee of about $${fee.toFixed(2)}. ` : ""}
          {stored ? `This is the stored quote from ${detail.storedAt ? `${detail.storedAt} UTC` : "the last refresh"}, not one asked of the exchange just now, so it may no longer be on offer. ` : ""}
          {available == null ? "The exchange did not give the size on offer at this price." : shares > available ? `Only ${count(available)} shares stand at this price, so an order this size would fill part of the way at worse prices.` : `${count(available)} shares stand at this price, enough for this order.`}
        </p>
      )}
    </div>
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

  if (detail === undefined) return <p className="px-4 py-4 text-sm text-muted">Asking {VENUE[venue] ?? "the exchange"} for this question now…</p>;
  if (detail === null) return <p className="px-4 py-4 text-sm text-muted">This question is no longer in the stored list. It has most likely closed or been settled.</p>;
  if (isFailed(detail))
    return (
      <p className="px-4 py-4 text-sm text-down">
        {detail.failed} Nothing is wrong with the question itself.{" "}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="text-primary hover:underline">Try again</button>
      </p>
    );
  const outcomes = Array.isArray(detail.outcomes) ? detail.outcomes : [];
  const shown = all ? outcomes : outcomes.slice(0, 8);
  const cross = outcomes.some((o) => o.elsewhere);
  const other = detail.venue === "kalshi" ? "polymarket" : "kalshi";
  const stale = detail.live ? outcomes.filter((o) => !o.fresh).length : 0;
  return (
    <div className="space-y-4 border-t border-border bg-bg px-4 py-4">
      <p className="text-xs text-muted" suppressHydrationWarning>
        {detail.closed ? <span className="text-down">This question has closed; the figures below are its last quotes and nothing is on offer. </span> : null}
        {detail.live ? `Asked of ${VENUE[detail.venue] ?? "the exchange"} at ${quotedAt(detail.at, true)}.` : detail.note || `These are the stored quotes from ${quotedAt(detail.storedAt || detail.at, false)}.`}
        {stale > 0 ? ` ${stale} of the ${outcomes.length} outcomes listed were not in its answer and show the stored quote from ${quotedAt(detail.storedAt, false)}, marked "stored".` : ""}
        {detail.total > outcomes.length ? ` The ${outcomes.length} likeliest of ${detail.total} outcomes are listed.` : ""}
        {!detail.live && !detail.closed ? (
          <>
            {" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="text-primary hover:underline">Ask again</button>
          </>
        ) : null}
      </p>

      <Prediction detail={detail} />

      <BetOutside detail={detail} venue={venue} questionKey={questionKey} />

      <BetMedia detail={detail} venue={venue} questionKey={questionKey} />

      <History points={detail.history} label={detail.historyOf} />

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Outcome</th>
              <th className="px-2 py-2 text-right font-medium">Chance</th>
              <th className="px-2 py-2 text-right font-medium">Day</th>
              <th className="px-2 py-2 text-right font-medium">Buy yes</th>
              <th className="px-2 py-2 text-right font-medium">Buy no</th>
              {cross && <th className="px-3 py-2 text-right font-medium">On {VENUE[other]}</th>}
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {shown.map((o) => (
              <tr key={o.id} className="border-t border-border">
                <td className="px-3 py-1.5 font-sans">
                  {o.outcome}{o.other ? <span className="text-muted"> against {o.other}</span> : null}
                  {o.closed ? <span className="ml-1 rounded bg-surface-2 px-1 text-[10px] text-muted">closed</span> : detail.live && !o.fresh ? <span className="ml-1 rounded bg-surface-2 px-1 text-[10px] text-muted">stored</span> : null}
                </td>
                <td className="px-2 py-1.5 text-right">{o.price == null ? "—" : `${(o.price * 100).toFixed(o.price < 0.1 || o.price > 0.99 ? 1 : 0)}%`}</td>
                <td className="px-2 py-1.5 text-right"><Move change={o.change} /></td>
                <td className="px-2 py-1.5 text-right">{cents(o.ask)}{o.askSize != null && <span className="block text-[10px] text-muted">{count(o.askSize)} on offer</span>}</td>
                <td className="px-2 py-1.5 text-right">{o.bid == null ? "—" : cents(1 - o.bid)}{o.bidSize != null && <span className="block text-[10px] text-muted">{count(o.bidSize)} on offer</span>}</td>
                {cross && (
                  <td className="px-3 py-1.5 text-right">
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
        {outcomes.length > 8 && (
          <button type="button" onClick={() => setAll((open) => !open)} className="w-full border-t border-border px-3 py-2 text-left text-xs text-primary hover:bg-surface-2">
            {all ? "Show the top eight" : `Show all ${outcomes.length}`}
          </button>
        )}
      </div>
      <p className="text-[11px] text-muted">
        "Day" is the move over the last day in points of chance, from the exchange's own figures. "Buy no" is one dollar less the best bid for yes. Sizes are what stands at that one price.{cross ? ` The last column is the same bet's stored bid and ask on ${VENUE[other]}; check its rules before treating the two as one bet.` : ""}
      </p>

      <div className="rounded-lg border border-border px-3 py-3">
        <p className="text-[11px] uppercase tracking-wider text-muted">{detail.live ? "What a stake buys, at the price on offer now" : "What a stake would have bought, at the stored quote"}</p>
        <div className="mt-2"><Cost detail={detail} /></div>
        <p className="mt-2 text-[11px] text-muted">{detail.fee} This is arithmetic on the exchange's quote, the same for anyone; it is not a suggestion to bet, and the site cannot place one.</p>
      </div>

      {detail.rules && (
        <details className="rounded-lg border border-border">
          <summary className="cursor-pointer px-3 py-2 text-sm">How it settles</summary>
          <p className="border-t border-border px-3 py-2 text-xs text-muted">{detail.rules}</p>
        </details>
      )}
    </div>
  );
}
