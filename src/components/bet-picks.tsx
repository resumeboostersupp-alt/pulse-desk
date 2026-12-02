import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadPicks } from "@/lib/bets.functions";
import { BetDetailPanel } from "@/components/bet-detail";
import { atlasEvidence, TIER_BADGE, TIER_MEANING, type OutsideEvidence, type Tier } from "@/lib/predict";
import { atlasCell } from "@/lib/atlas-lookup";
import { accuracy } from "@/lib/accuracy-results";
import { betsBacktest } from "@/lib/bets-backtest";
import type { PicksBoard } from "@/lib/outside-ledger.server";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Chance } from "@/components/ui/chance";
import { Fold } from "@/components/ui/fold";
import { Status } from "@/components/ui/status";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);
const closes = (iso: string | null) => {
  if (!iso) return "";
  const days = Math.round((Date.parse(iso) - Date.now()) / 86400000);
  return days <= 0 ? "closes today" : days === 1 ? "closes tomorrow" : `closes in ${days} days`;
};
/** The confidence tier, as the prediction box on each question shows it: both come from src/lib/predict.ts. */
const TIER: Record<Tier, { label: string; tone: PillTone }> = TIER_BADGE;

/**
 * The first thing on an exchange tab: who is likeliest to win, and where an outside source says the price is
 * wrong. Both lists are the same for everyone and neither is advice. The first is the exchange's price, which the
 * audit found accurate. The second is unproven: it is the forward record's open paper trades.
 */
export function BetPicks({ only }: { only?: "kalshi" | "polymarket" }) {
  const fetchPicks = useServerFn(loadPicks);
  const [board, setBoard] = useState<PicksBoard | null | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setBoard(undefined);
    fetchPicks({ data: { venue: only } })
      .then((b) => live && setBoard(b))
      .catch(() => live && setBoard(null));
    return () => {
      live = false;
    };
  }, [fetchPicks, only]);
  if (board === undefined)
    return (
      <Panel label="Who to pick">
        <Status kind="loading">Working out the likeliest winners…</Status>
      </Panel>
    );
  if (!board) return null;
  // A row without a prediction (an answer from a server older than this page) is left out rather than breaking the list.
  const winners = (Array.isArray(board.winners) ? board.winners : []).filter((w) => w && w.prediction && Array.isArray(w.prediction.evidence));
  return (
    <section className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      <Panel tone="accent" label="Who to pick">
        <PanelHeader tone="accent" eyebrow="Who to pick" title="The likeliest winners, closing within a month">
          The most traded questions with a clear favourite (60 to 95 in 100), surest first.
        </PanelHeader>
        {winners.length === 0 ? (
          <Status kind="empty">No heavily traded question closing within a month has a clear favourite right now.</Status>
        ) : (
          <ul className="divide-y divide-border">
            {winners.map((w) => {
              const id = `${w.venue}|${w.key}`;
              const p = w.prediction;
              const audit = p.evidence.find((e) => e.kind === "audit");
              const sources = p.evidence.filter((e): e is OutsideEvidence => e.kind === "outside" && e.about === "pick" && e.comparable && e.chance != null);
              const tier = TIER[p.tier];
              // Kalshi's record for bets like the pick: the cell for the pick's ticker at its "yes" price, stated for the pick's side.
              const yesPrice = p.pick.yesSide ? p.price : 1 - p.price;
              const cell = w.venue === "kalshi" && p.pick.outcomeId ? atlasCell({ venue: w.venue, id: p.pick.outcomeId, title: w.title, closesAt: w.closesAt, yesPrice, now: Date.now() }) : null;
              const record = p.evidence.find((e) => e.kind === "atlas") ?? (cell ? atlasEvidence(cell, p.pick.yesSide) : null);
              return (
                <li key={id} className={open === id ? "bg-surface-2/40" : ""}>
                  <button type="button" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id} className="group block w-full px-4 py-3 text-left hover:bg-surface-2 sm:px-5">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block text-sm text-muted">{w.title}</span>
                        <span className="mt-0.5 block text-lg font-semibold leading-snug group-hover:text-primary">Pick: {p.pick.label}</span>
                        <span className="mt-0.5 block text-[13px] text-muted" suppressHydrationWarning>
                          {only ? "" : `${VENUE[w.venue]} · `}{closes(w.closesAt)}
                        </span>
                      </span>
                      <Chance value={`${pts(p.chance)}%`} note={p.returns != null ? `+${(p.returns * 100).toFixed(0)}% if right` : "no ask"} />
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
                      <Pill tone={tier.tone} dot title={`${TIER_MEANING[p.tier]} Here: ${p.why.join("; ")}.`}>
                        {tier.label}
                      </Pill>
                      {p.spread != null && p.evidence.some((e) => e.kind === "quote" && e.firmness === "firm") && <Pill>Firm quote</Pill>}
                      {sources.map((x) => (
                        <span key={x.id} className="font-mono">
                          {x.source}: {pts(x.chance as number)}
                        </span>
                      ))}
                      {p.modelDisagrees && <span>a model disagrees</span>}
                    </span>
                    {audit && audit.kind === "audit" && <span className="mt-1 block text-[13px] text-muted">Picks priced like this came true {(audit.came * 100).toFixed(0)} times in 100 ({audit.band.n.toLocaleString()} settled {VENUE[w.venue]} bets).</span>}
                    {record && record.kind === "atlas" && <span className="mt-1 block text-[13px] text-muted" suppressHydrationWarning>Kalshi's record: {record.sentence}.</span>}
                  </button>
                  {open === id && (
                    <div className="mx-3 mb-3 overflow-hidden rounded-xl border border-border sm:mx-4">
                      <BetDetailPanel venue={w.venue} questionKey={w.key} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="border-t border-border px-4 py-3 text-sm text-muted sm:px-5">
          The return is what a dollar earns, after the fee (Polymarket's at its highest listed rate), if the pick is right; it is not what to expect.
          {betsBacktest.paid.length === 0 ? ` Buying the likelier side a day before the close did not pay in a test here (${(betsBacktest.kalshi.markets + betsBacktest.polymarket.markets).toLocaleString()} bets, ${betsBacktest.polymarket.from ?? betsBacktest.kalshi.from} to ${betsBacktest.kalshi.to ?? betsBacktest.polymarket.to}): a likely winner is not a bet that pays.` : ""}
        </p>
        <Fold summary="How these are picked" hint="the chance and what is left out" className="border-t border-border">
          <p className="text-muted">
            The chance is the exchange's price{accuracy.polymarket.bets >= 600 ? `, which matched what happened on ${accuracy.polymarket.bets.toLocaleString()} settled Polymarket bets` : ""}{accuracy.kalshi.bets < 600 ? `; Kalshi's prices could not be audited here (${accuracy.kalshi.refused ? "the exchange refused the read" : "too few bets read"})` : ""}. Picks surer than 95 are left out: they are all but settled and pay almost nothing.
          </p>
          <p className="mt-2 text-muted">
            The badge says how far to trust each pick, by fixed rules, the same ones the prediction on each question uses. The quotes here are the stored ones from the last refresh, and the outside figures are those the forward record wrote down in the last two days.
          </p>
          <ul className="mt-1 space-y-1 text-muted">
            {(Object.keys(TIER) as Tier[]).map((t) => (
              <li key={t}>
                <span className="text-fg">{TIER[t].label}:</span> {TIER_MEANING[t]}
              </li>
            ))}
          </ul>
        </Fold>
      </Panel>

      <Panel label="Where the market may be wrong">
        <PanelHeader eyebrow="Where the market may be wrong" title="Bets an outside source says are mispriced, biggest upside first">
          {board.marks === 0 ? "Unproven: the record starts with the next collector run." : board.usable.length ? `The record began ${board.since}; so far ${board.usable.join(", ")} ${board.usable.length === 1 ? "has" : "have"} beaten the price, and no other source has.` : `Unproven: the record began ${board.since}, and no source has yet shown it beats the price.`} A source matched by words may be answering a slightly different question.
        </PanelHeader>
        {board.wrong.length === 0 ? (
          <Status kind="empty">No outside source is 5 points or more away from an asking price right now. Prices that contradict each other outright are in "Prices that are provably wrong" below.</Status>
        ) : (
          <ul className="divide-y divide-border">
            {board.wrong.map((g, i) => (
              <li key={`${g.venue}-${g.event}-${g.outcome}-${g.source}-${i}`} className="px-4 py-3 sm:px-5">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <a href={g.url} target="_blank" rel="noreferrer" className="block text-sm text-muted hover:underline">
                      {g.event}
                    </a>
                    <span className="mt-0.5 block text-lg font-semibold leading-snug">
                      {g.side === "yes" ? "Yes" : "No"} on "{g.outcome}"
                    </span>
                  </span>
                  <Chance value={`+${(g.returns * 100).toFixed(0)}%`} note="if right" tone="up" />
                </span>
                <span className="mt-1 block text-sm">
                  {g.source} said <span className="font-mono">{pts(g.side === "yes" ? g.chance : 1 - g.chance)} in 100</span> when it cost <span className="font-mono">{pts(g.price)}¢</span> ({g.at.slice(0, 10)}; the price may have moved since).{" "}
                  <span className="text-muted">
                    If the source is right about the odds, a dollar returns {g.expected >= 0 ? "+" : "−"}{Math.abs(g.expected * 100).toFixed(0)}% on average. If the exchange is right, it loses money. {only ? "" : `${VENUE[g.venue]}. `}
                    <span suppressHydrationWarning>{closes(g.closesAt)}.</span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <Fold summary="What counts as an outside source" className="border-t border-border">
          <p className="text-muted">
            An outside source (options, futures, bookmakers, weather models, other forecasting sites), at its latest reading, puts the chance at least 5 points better than the asking price after fees.
          </p>
        </Fold>
      </Panel>
    </section>
  );
}
