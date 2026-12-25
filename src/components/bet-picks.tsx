import { useEffect, useState } from "react";
import { PhoneList } from "@/components/ui/phone-list";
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
import { closesText } from "@/components/ui/bet-format";
import { BetWrong } from "@/components/bet-wrong";
import { SegmentedControl } from "@/components/ui/segmented";
import { FavouriteQuote, lineNow } from "@/components/favourite-quote";
import { hiddenRow, WIDE_SPREAD } from "@/lib/favourite-quote";
import { fmtSigned, fmtSignedPct } from "@/components/ui/format";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);
// The same wording as the opened question, so one question never shows two different closing times.
const closes = (iso: string | null) => {
  if (!iso) return "";
  const text = closesText(iso);
  return text.charAt(0).toLowerCase() + text.slice(1);
};
const signedPct = (x: number) => fmtSignedPct(x, Math.abs(x) < 0.1 ? 1 : 0, "–");
/** A stored time on the visitor's clock; the stored text itself when it is not a time; "–" when there is none. */
const stamp = (iso: string | null | undefined) => {
  if (typeof iso !== "string" || !iso.trim()) return "–";
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : iso.trim().slice(0, 40);
};
/**
 * When the question is decided and when it stops trading, apart where the exchange says they differ (a Kalshi game
 * market closes up to two weeks after the game; "closes in 14 days" on game day read as wrong).
 */
function whenText(w: PicksBoard["winners"][number], now: number): string {
  const close = w.quote?.close?.closeTime ?? w.closesAt;
  const event = w.quote?.close?.eventTime ?? null;
  if (!event) return closes(close);
  const t = Date.parse(event);
  const head = t <= now ? "the event's time has passed, waiting to settle" : closesText(event, now).replace(/^Closes in/, "event due in");
  return `${head} · trading ${closes(close)}`;
}
/** The headline return: at the ask after the fee on a 100-contract order (the money line), else the stored figure. */
function rowReturn(w: PicksBoard["winners"][number], stored: number | null, now: number): string {
  if (w.quote && w.quote.quote) {
    const line = lineNow(w.venue, w.quote, now);
    return line.returns != null ? `${fmtSigned(line.returns * 100, 1, "%")} if right, at the ask` : "no ask";
  }
  return stored != null ? `+${(stored * 100).toFixed(0)}% if right` : "no ask";
}
/** The confidence tier, as the prediction box on each question shows it: both come from src/lib/predict.ts. */
const TIER: Record<Tier, { label: string; tone: PillTone }> = TIER_BADGE;

/**
 * The first thing on an exchange tab: who is likeliest to win, and where the market is wrong (BetWrong: prices that
 * provably contradict each other, outside markets that disagree, and how often the price has lost). Both are the same
 * for everyone and neither is advice. The first is the exchange's price, which the audit found accurate.
 */
/** dataaudit8 A6: the section's heading, drawn in every state (loading, failed, loaded) so the page always has it. */
const FAVOURITES_TITLE = "The likeliest winners by the price, closing within a month";

export function BetPicks({ only }: { only?: "kalshi" | "polymarket" }) {
  const fetchPicks = useServerFn(loadPicks);
  const [board, setBoard] = useState<PicksBoard | null | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  // Stale quotes are left out of the top list unless asked for; wide spreads only when asked to hide them (owner 2026-12-07).
  const [showThin, setShowThin] = useState<"hide" | "show">("hide");
  const [spreadCut, setSpreadCut] = useState<"any" | "tight">("any");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setBoard(undefined);
    fetchPicks({ data: { venue: only } })
      .then((b) => live && setBoard(b))
      .catch(() => live && setBoard(null));
    return () => {
      live = false;
    };
  }, [fetchPicks, only, tries]);
  if (board === undefined)
    return (
      <section className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Panel label="The crowd's favourites">
          <PanelHeader tone="accent" eyebrow="The crowd's favourites" title={FAVOURITES_TITLE} />
          <Status kind="loading">Working out the crowd's favourites…</Status>
        </Panel>
        <BetWrong key="wrong" only={only} />
      </section>
    );
  if (!board)
    return (
      <section className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Panel label="The crowd's favourites">
          <PanelHeader tone="accent" eyebrow="The crowd's favourites" title={FAVOURITES_TITLE} />
          <Status kind="error" onRetry={() => setTries((n) => n + 1)}>The favourites list did not load this time; nothing on it is guessed.</Status>
        </Panel>
        <BetWrong key="wrong" only={only} />
      </section>
    );
  // A row without a prediction (an answer from a server older than this page) is left out rather than breaking the list.
  const listed = (Array.isArray(board.winners) ? board.winners : []).filter((w) => w && w.prediction && Array.isArray(w.prediction.evidence));
  const now = Date.now();
  const hiddenOf = (w: (typeof listed)[number]) => (w.quote && w.quote.line && w.quote.quote ? hiddenRow(lineNow(w.venue, w.quote, now), { showThin: showThin === "show", hideWide: spreadCut === "tight" }) : false);
  const winners = listed.filter((w) => !hiddenOf(w));
  const hiddenCount = listed.length - winners.length;
  const wrong = (Array.isArray(board.wrong) ? board.wrong : []).filter((g) => g && typeof g.chance === "number" && typeof g.price === "number");
  const usable = Array.isArray(board.usable) ? board.usable : [];
  const marks = typeof board.marks === "number" && Number.isFinite(board.marks) ? board.marks : null;
  return (
    <section className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      <Panel tone="accent" label="The crowd's favourites">
        <PanelHeader tone="accent" eyebrow="The crowd's favourites" title={FAVOURITES_TITLE}>
          The most traded questions with a clear favourite (60 to 95 in 100), surest first. Each is the market's own favourite, not an edge: buying the favourite has never beaten the price after costs in a test here (edge audit 2026-12-08), and no test of picking favourites has passed.
        </PanelHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 sm:px-5">
          <SegmentedControl size="sm" label="Spread" value={spreadCut} onChange={setSpreadCut} options={[{ value: "any", label: "Any spread" }, { value: "tight", label: `Spread ${Math.round(WIDE_SPREAD * 100)}¢ or less` }]} />
          <SegmentedControl size="sm" label="Thin quotes" value={showThin} onChange={setShowThin} options={[{ value: "hide", label: "Hide stale quotes" }, { value: "show", label: "Show thin quotes" }]} />
          {hiddenCount > 0 && (
            <span className="text-[13px] text-muted" suppressHydrationWarning>
              {hiddenCount} hidden by these switches{showThin === "hide" ? " (stale quotes, or nobody selling the favourite, are hidden by default)" : ""}
            </span>
          )}
          {board.quotesRefused && <span className="text-[13px] text-muted">An exchange refused the live read: stored quotes are shown with their age.</span>}
        </div>
        {winners.length === 0 ? (
          <Status kind="empty">{listed.length ? "Every favourite is hidden by the switches above." : "No heavily traded question closing within a month has a clear favourite right now."}</Status>
        ) : (
          // uiux3: a phone starts with the four surest favourites and "Show all": drawn whole, the list was 8,171 px of
          // Polymarket › Movers and markets (16,235 px, live check after tabs31). A computer draws every card as before.
          <PhoneList first={4} total={winners.length} noun="favourites" className="divide-y divide-border">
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
                        <span className="mt-0.5 block text-lg font-semibold leading-snug group-hover:text-primary">Market's pick: {p.pick.label}</span>
                        <span className="mt-0.5 block text-[13px] text-muted">the market's own favourite, not an edge</span>
                        <span className="mt-0.5 block text-[13px] text-muted" suppressHydrationWarning>
                          {only ? "" : `${VENUE[w.venue]} · `}{whenText(w, now)}
                        </span>
                      </span>
                      <Chance value={`${pts(p.chance)}%`} note={rowReturn(w, p.returns, now)} />
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
                      <Pill tone={tier.tone} dot title={`${TIER_MEANING[p.tier]} Here: ${p.why.join("; ")}.`}>
                        {tier.label}
                      </Pill>
                      {/* "Firm quote" beside "Thin or stale quote" read as a contradiction (tabs upgrade 2026-12-07): the narrow spread is
                         only shown when the tier does not already say the quote is stored or loose. */}
                      {p.tier !== "thin or stale" && p.spread != null && p.evidence.some((e) => e.kind === "quote" && e.firmness === "firm") && <Pill>Firm quote</Pill>}
                      {sources.map((x) => (
                        <span key={x.id} className="font-mono" suppressHydrationWarning>
                          {x.source}: {pts(x.chance as number)}{x.asOf ? ` (figure from ${stamp(x.asOf)})` : ""}
                        </span>
                      ))}
                      {p.modelDisagrees && <span>a model disagrees</span>}
                    </span>
                    {w.quote && w.quote.quote && <FavouriteQuote venue={w.venue} rq={w.quote} now={now} />}
                    {/* bets12: the pick's one line, its tested status and its price band's result after the fee (bet-evidence.ts). A board
                       kept before it still shows how often picks priced like this came true. */}
                    {w.tested ? (
                      <span className="mt-1 block text-[13px] text-muted" data-pick-tested="">{w.tested}</span>
                    ) : audit && audit.kind === "audit" ? (
                      <span className="mt-1 block text-[13px] text-muted">Picks priced like this came true {(audit.came * 100).toFixed(0)} times in 100 ({audit.band.n.toLocaleString("en-US")} settled {VENUE[w.venue]} bets), before the fee; untested as an edge.</span>
                    ) : null}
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
          </PhoneList>
        )}
        <p className="border-t border-border px-4 py-3 text-sm text-muted sm:px-5">
          The return is what a dollar earns buying the favourite at the asking price, after {only === "kalshi" ? "Kalshi's taker fee (on a 100-contract order: the fee rounds up per order)" : only === "polymarket" ? "the market's own listed fee (the highest listed rate where it could not be read)" : "each exchange's taker fee"}, if the favourite wins; it is not what to expect. The break-even is the ask plus the fee: the favourite makes money on average only if its true chance is higher, and the only estimate of that chance here is the price itself.
          {betsBacktest.paid.length === 0 ? ` Buying the likelier side a day before the close did not pay in a test here (${(betsBacktest.kalshi.markets + betsBacktest.polymarket.markets).toLocaleString("en-US")} bets, ${betsBacktest.polymarket.from ?? betsBacktest.kalshi.from} to ${betsBacktest.kalshi.to ?? betsBacktest.polymarket.to}): a likely winner is not a bet that pays.` : ""}
        </p>
        <Fold summary="The outside figures behind this board" hint={marks == null ? "the forward record" : `${marks.toLocaleString("en-US")} readings since ${board.since ?? "the first"}`} className="border-t border-border">
          <p className="text-muted">
            The outside figures beside the picks come from this site's forward record: each time a source outside the exchange implies a chance for a bet, it is written down beside the exchange's quote of that moment and scored when the bet settles. The record holds {marks == null ? "–" : marks.toLocaleString("en-US")} readings{board.since ? `, the first written ${board.since}` : ""}. {usable.length ? `Sources it has found usable so far (they beat the price on settled paper trades): ${usable.join(", ")}.` : "It has found no source usable so far: none has yet beaten the price on enough settled questions."}
          </p>
          {wrong.length > 0 ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[30rem] text-left text-[13px] tabular-nums">
                <caption className="pb-1 text-left text-muted">Where a source's latest reading sat 5 points or more past the asking price after the fee, most to gain first if the source is right. Unproven: a difference of opinion, not a tested signal, and not advice.</caption>
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-normal">Bet</th>
                    <th className="py-1 pr-2 font-normal">Source</th>
                    <th className="py-1 pr-2 text-right font-normal">Source says</th>
                    <th className="py-1 pr-2 text-right font-normal">Asked</th>
                    <th className="py-1 pr-2 text-right font-normal">If it wins</th>
                    <th className="py-1 text-right font-normal">If the source is right</th>
                  </tr>
                </thead>
                <tbody>
                  {wrong.map((g, i) => (
                    <tr key={`${g.venue}-${g.event}-${g.outcome}-${g.source}-${i}`} className="border-t border-border align-top">
                      <td className="py-1 pr-2">
                        <a href={g.url} target="_blank" rel="noreferrer" className="row-title hover:underline">
                          {g.event}
                        </a>
                        <span className="block text-muted" suppressHydrationWarning>
                          {g.side === "yes" ? "Yes" : "No"} on "{g.outcome}"{only ? "" : ` · ${VENUE[g.venue] ?? g.venue}`} · read {stamp(g.at)} · closes {stamp(g.closesAt)}
                        </span>
                      </td>
                      <td className="py-1 pr-2 text-muted">{g.source}</td>
                      <td className="py-1 pr-2 text-right">{pts(g.side === "yes" ? g.chance : 1 - g.chance)}</td>
                      <td className="py-1 pr-2 text-right">{pts(g.price)}¢</td>
                      <td className="py-1 pr-2 text-right">{signedPct(g.returns)}</td>
                      <td className="py-1 text-right">{signedPct(g.expected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-muted">"If it wins" is what a dollar returns after the fee if that side comes true. "If the source is right" is the average return per dollar if the source's chance were the true one; nothing here shows that it is.</p>
            </div>
          ) : (
            <p className="mt-2 text-muted">{marks === 0 ? "Nothing has been written down yet." : "No source's latest reading is 5 points or more past an asking price after the fee right now."}</p>
          )}
        </Fold>
        <Fold summary="How these are picked" hint="the chance and what is left out" className="border-t border-border">
          <p className="text-muted">
            The chance is the exchange's price{accuracy.polymarket.bets >= 600 ? `, which matched what happened on ${accuracy.polymarket.bets.toLocaleString("en-US")} settled Polymarket bets` : ""}{accuracy.kalshi.bets < 600 ? `; Kalshi's prices could not be audited here (${accuracy.kalshi.refused ? "the exchange refused the read" : "too few bets read"})` : ""}. Picks surer than 95 are left out: they are all but settled and pay almost nothing.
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

      <BetWrong key="wrong" only={only} />
    </section>
  );
}
