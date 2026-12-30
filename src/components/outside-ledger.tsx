import { CheapYesLine } from "@/components/cheap-yes-line";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isFailed, loadOutsideRecord, type Failed } from "@/lib/bets.functions";
import type { OutsideRecord } from "@/lib/outside-ledger.server";
import { fmtSignedPct } from "@/components/ui/format";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);
const signed = (x: number) => fmtSignedPct(x, 1);
const cents = (x: number | null | undefined) => (x == null || !Number.isFinite(Number(x)) ? "–" : `${pts(Number(x))}¢`);
/** A stored time on the visitor's clock; the stored text itself when it is not a time; "–" when there is none. */
const when = (iso: string | null | undefined) => {
  if (typeof iso !== "string" || !iso.trim()) return "–";
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : iso.trim().slice(0, 40);
};
/** A log-loss score to three places, or "–". */
const loss = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? x.toFixed(3) : "–");

/**
 * Where an outside source and the exchange disagree by enough to cover the cost of buying, and the running
 * record of what taking the outside source's side would have returned. A forward paper record at stored asking
 * prices, registered before the first mark was written. It decides nothing until enough bets have settled.
 */
export function OutsideLedger({ only }: { only?: string }) {
  const fetchRecord = useServerFn(loadOutsideRecord);
  const [record, setRecord] = useState<OutsideRecord | Failed | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setRecord(undefined);
    fetchRecord()
      .then((r) => live && setRecord(r ?? { failed: "The forward record could not be read just now." }))
      .catch(() => live && setRecord({ failed: "The forward record could not be read just now." }));
    return () => {
      live = false;
    };
  }, [fetchRecord, attempt]);
  if (record === undefined) return <p className="mt-3 rounded-xl border border-border bg-bg px-4 py-3 text-sm text-muted">Reading the forward record of outside sources…</p>;
  if (isFailed(record))
    return (
      <p className="mt-3 rounded-xl border border-border bg-bg px-4 py-3 text-sm text-muted">
        Where an outside source disagrees with the price: {record.failed}{" "}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-1 inline-flex min-h-11 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">Try again</button>
      </p>
    );
  const gaps = (Array.isArray(record.gaps) ? record.gaps : []).filter((g) => !only || g.venue === only);
  const sources = Array.isArray(record.sources) ? record.sources : [];
  const usable = sources.filter((s) => s.verdict === "usable");
  const failed = sources.filter((s) => s.verdict === "nothing found");
  return (
    <details className="mt-3 min-w-0 overflow-hidden rounded-xl border border-border bg-bg" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-start gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="fold-chev text-muted">›</span>
        <span className="min-w-0 flex-1">
        <span className="font-medium">Where an outside source disagrees with the price</span>{" "}
        <span className="text-muted">
          {record.marks === 0
            ? "The record starts with the collector's next run."
            : `${gaps.length} open now by 5 points or more after fees. ${usable.length ? `${usable.map((s) => s.name).join(", ")} ${usable.length === 1 ? "has" : "have"} beaten the price so far.` : `Record since ${record.since ?? "the first mark"}: ${record.all.entries} settled paper trades${failed.length ? `; ${failed.length} source${failed.length === 1 ? "" : "s"} tested forward did not beat the price, the rest are still filling in.` : ", nothing decided yet."}`}`}
        </span>
        </span>
      </summary>
      <div className="space-y-4 border-t border-border px-4 py-3 text-sm">
        <p className="text-muted">
          Every rule fitted to past prices has failed here. What is left is a different estimate at the moment of decision: the options market, futures, bookmakers, weather models, other forecasting sites. The first time one of them implies a chance at least {pts(record.threshold)} points better than the exchange's asking price after the fee, that is written down as a paper trade at the price that could be bought (one per bet and source), and scored when the bet settles. A source counts as usable only after {record.needed} separate questions and a result three standard errors above zero.
        </p>

        {gaps.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <caption className="px-3 py-2 text-left text-xs text-muted">Open now, widest first, each at its source's latest reading. The source's chance and the exchange's quote are both from that moment; the quote may have moved since. "Bid / ask" is the most anyone offered to pay for "yes" and the least anyone asked for it at that reading. "Figure from" is the time the source gave for its own figure.</caption>
              <thead className="text-xs text-muted">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Bet</th>
                  <th className="px-2 py-1.5 font-medium">Source</th>
                  <th className="px-2 py-1.5 text-right font-medium">Source says</th>
                  <th className="px-2 py-1.5 text-right font-medium">Bid / ask (yes)</th>
                  <th className="px-2 py-1.5 text-right font-medium">Costs</th>
                  <th className="px-3 py-1.5 text-right font-medium">Gap after fee</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {gaps.map((g, i) => (
                  <tr key={`${g.venue}-${g.event}-${g.outcome}-${g.source}-${i}`} className="border-t border-border align-top">
                    <td className="px-3 py-1.5">
                      <a href={g.url} target="_blank" rel="noreferrer" className="row-title hover:underline">
                        {g.event}
                      </a>
                      <span className="block text-muted">
                        {g.side === "yes" ? "Yes" : "No"} on "{g.outcome}" · {VENUE[g.venue] ?? g.venue}
                      </span>
                      <CheapYesLine venue={g.venue} side={g.side} price={g.price} className="max-w-sm" />
                      <span className="block text-muted" suppressHydrationWarning>
                        Read {when(g.at)} · closes {when(g.closesAt)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-muted">
                      {g.source}
                      <span className="block" suppressHydrationWarning>Figure from {when(g.sourceAsOf)}</span>
                      {g.method ? (
                        <details>
                          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-primary [&::-webkit-details-marker]:hidden">
                            <span aria-hidden="true" className="fold-chev">›</span> How it was worked out
                          </summary>
                          <p className="max-w-xs whitespace-normal break-words">{g.method}</p>
                        </details>
                      ) : (
                        <span className="block">How it was worked out: nothing written down</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">{pts(g.side === "yes" ? g.chance : 1 - g.chance)}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono">{cents(g.bid)} / {cents(g.ask)}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{pts(g.price)}¢</td>
                    <td className="px-3 py-1.5 text-right font-mono">+{pts(g.edge)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-muted">{record.marks === 0 ? "Nothing has been written down yet." : "No source is 5 points or more away from an asking price right now."}</p>
        )}

        {sources.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <caption className="px-3 py-2 text-left text-xs text-muted">The record by source. "Result" is the average return per dollar staked on settled paper trades, after fees. The two "miss" columns score how far off the source's chance and the exchange's middle price were on the readings that have settled (log loss: the penalty grows the more confident and wrong a figure was), averaged over the count in "Scored": lower is better, and a source lower than the price was the closer of the two. It is shown for the record and decides nothing; the verdict rests on the paper trades alone.</caption>
              <thead className="text-xs text-muted">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Source</th>
                  <th className="px-2 py-1.5 text-right font-medium">Read</th>
                  <th className="px-2 py-1.5 text-right font-medium">Open</th>
                  <th className="px-2 py-1.5 text-right font-medium">Settled</th>
                  <th className="px-2 py-1.5 text-right font-medium">Result</th>
                  <th className="px-2 py-1.5 text-right font-medium">Source's miss</th>
                  <th className="px-2 py-1.5 text-right font-medium">Price's miss</th>
                  <th className="px-2 py-1.5 text-right font-medium">Scored</th>
                  <th className="px-3 py-1.5 font-medium">Verdict</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {sources.map((s) => (
                  <tr key={s.source} className="border-t border-border">
                    <td className="px-3 py-1 font-sans">{s.name}</td>
                    <td className="px-2 py-1 text-right">{s.marks}</td>
                    <td className="px-2 py-1 text-right">{s.open}</td>
                    <td className="px-2 py-1 text-right">{s.settled.entries} in {s.settled.blocks}</td>
                    <td className="px-2 py-1 text-right">{s.settled.entries ? `${signed(s.settled.mean)}${s.settled.se > 0 ? ` (${s.settled.t.toFixed(1)} se)` : ""}` : "—"}</td>
                    <td className="px-2 py-1 text-right">{loss(s.sourceLoss)}</td>
                    <td className="px-2 py-1 text-right">{loss(s.priceLoss)}</td>
                    <td className="px-2 py-1 text-right">{typeof s.scored === "number" && Number.isFinite(s.scored) ? s.scored.toLocaleString("en-US") : "–"}</td>
                    <td className={`px-3 py-1 font-sans ${s.verdict === "usable" ? "text-up" : "text-muted"}`}>{s.verdict === "usable" ? "Has beaten the price" : s.verdict === "nothing found" ? "Tested forward: did not beat the price" : `Filling in: ${s.settled.blocks} of ${record.needed} questions`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted">
          A paper record, not advice, and the site places no trades. Quotes are the exchange's best bid and ask, asked of it at the moment the source was read, with no size, so a real order may fill worse. A source matched by words may be answering a slightly different question; that shows up here as losses. Fees: Kalshi's standard fee rounded up on a 20-share order; Polymarket at the highest rate it lists.
        </p>
      </div>
    </details>
  );
}
