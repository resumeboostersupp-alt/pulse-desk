// The Screener's Best buys view and the Record tab's Best buys report card (screener4 stage BEST, 2026-12-20; owner:
// "lets continue upgrading our screener board to pick the best buys"). Today's BUYs ordered by registered evidence
// only (rules and order in screener-best.ts, register 2026-12-21-screener4-best-buys-forward). Store only; not advice.
import { WordDay } from "@/components/word-day";
import { oneClassLine } from "@/lib/sig7/one-class";
import { trustBandLine } from "@/lib/sig13/trust-band";
import { PhoneList } from "@/components/ui/phone-list";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBestBuys, loadBestCard } from "@/lib/screener-every.functions";
import { unlabelledWords } from "@/lib/sig2/unlabelled";
import { ownCostLine } from "@/lib/sig4/own-cost-card";
import { BEST_FROM, BEST_ID, BEST_JUDGE_ON, BEST_TOP, RECORD_SHOW_MIN, TIER_TEXT, showT, LIFT_LINE, noPassedRuleNote, RECORDED_LIST, untradableMark, type Best, type BestCard, type BestHorizon, type Tier } from "@/lib/screener-best";
import type { BestPage } from "@/lib/screener-best.server";
import { PART_TEXT } from "@/lib/screener-opps";
import { LIQUIDITY_LABEL, ratingStatus, topReasons, type Liquidity } from "@/lib/screener-every";
import { fmtSignedPct } from "@/components/ui/format";
import { learn5Results } from "@/lib/learn/learn5-results";
import { bestBuysFormulaNote } from "@/lib/learn/learn5-words";
import { learn8Ties } from "@/lib/learn/learn8-arms";
import { verdictWord } from "@/lib/rating-words";
import { SinceCall } from "@/components/since-call";
import { lineageNote } from "@/lib/lineage";
import { earningsLine, type NextEarnings } from "@/lib/next-earnings";
import { LEVEL_TEXT } from "@/lib/freshness";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { useShowFirst } from "@/components/ui/show-first";
import { FIRST_ROWS } from "@/lib/show-first";
import { sureWords } from "@/lib/buys13/sure";

const NO_BEST: readonly Best[] = [];

const n = (x: number) => x.toLocaleString("en-US");
const pct = (x: number | null) => fmtSignedPct(x, 2);
const dollars = (x: number | null) => (x == null ? "–" : x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${(x / 1e3).toFixed(0)}k`);
const TIER_TONE: Record<Tier, string> = { a: "border-up/50 text-up", b: "border-border text-muted", c: "border-down/40 text-down" };

function Row({ b, i, view, onOpen }: { b: Best; i: number; view: BestPage; onOpen: (symbol: string, name: string) => void }) {
  const rec = b.tier === "a" ? view.passingNames[b.recordId]?.line ?? null : view.rules.find((r) => r.registerId === b.recordId)?.line ?? null;
  const agree = view.rules.find((r) => r.registerId === "2026-12-20-screener3-opportunities-forward");
  return (
    <li>
      <button type="button" onClick={() => onOpen(b.symbol, b.name)} className="grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2" data-best-row={b.symbol}>
        <span className="font-mono text-xs text-muted">{i + 1}</span>
        <span className="min-w-0">
          <span className="font-mono text-sm">{b.symbol}</span>
          <span className="ml-2 inline-block max-w-full truncate align-bottom text-xs text-muted">{b.name}</span>
          <span className={`ml-2 rounded border px-1 text-[11px] ${TIER_TONE[b.tier]}`} title={TIER_TEXT[b.tier].why}>{TIER_TEXT[b.tier].label}</span>
          <span className="block text-[11px]" data-best-why>{b.why}</span>
          {/* signals1: the BUY's top three reasons and where it is recorded (no stock BUY has passed a test yet). */}
          <span className="block text-[11px] text-muted" data-best-reasons data-best-status={ratingStatus(b).id}>
            {[...topReasons({ verdict: b.verdict, reason: b.reason, why: null, insider_buys: b.insiders }), ratingStatus(b).label].join(" · ")}
          </span>
          <span className="flex flex-wrap gap-1 text-[11px]">
            {b.parts.filter((p) => p !== "rule").map((p) => (
              <span key={p} title={PART_TEXT[p].status} className={`rounded border px-1 ${p === "laggard" ? "border-down/50 text-down" : "border-primary/40 text-primary"}`}>
                {p === "laggard" ? "− " : "+ "}
                {PART_TEXT[p].label}
              </span>
            ))}
          </span>
          <span className="block text-[11px] text-muted" data-best-record>
            {b.tier === "c" ? "Record: none (a reading on a longer or Marketstack history is in no registered record)." : rec ? `${b.tier === "a" ? "That rule's record" : "The older rule's record"}: ${rec}` : "Record: not graded yet (the grading job has not run since this view began)."}
            {b.evidence >= 2 && agree ? ` ${agree.line}` : ""}
          </span>
          {/* tabs21: the move since the close this BUY was read on, once the stream has a newer print. */}
          <SinceCall symbol={b.symbol} kind="equity" close={b.close} day={b.day} />
          {b.wordDay ? <WordDay day={b.wordDay} /> : null}
          {/* tabs22: when the company next reports, from the stored earnings dates (one read for the page). */}
          <EarningsNext e={view.earnings ? view.earnings[b.symbol] : undefined} known={view.earnings != null} today={view.today} />
        </span>
        <span className="text-right font-mono text-xs">
          <span className="block text-sm">{b.close.toFixed(b.close < 1 ? 4 : 2)}</span>
          <span className={`block text-[11px] ${b.tradable ? "text-muted" : "text-down"}`} title={b.liquidity ? LIQUIDITY_LABEL[b.liquidity as Liquidity] : "No stored volume to judge trading by."}>
            {dollars(b.dollarVol)}/day{b.tradable ? "" : ` · ${untradableMark(b.liquidity)}`}
          </span>
        </span>
      </button>
    </li>
  );
}

function EarningsNext({ e, known, today }: { e: NextEarnings | undefined; known: boolean; today: string | undefined }) {
  if (!known || !today) return null;
  const line = earningsLine(e ?? null, today, Date.now());
  return (
    <span className={`block text-[11px] ${LEVEL_TEXT[line.old ? "amber" : "fresh"]}`} title={line.title} data-best-earnings data-asof={line.old ? "amber" : "fresh"} suppressHydrationWarning>
      {line.text}
    </span>
  );
}

export function BestBuys({ onOpen }: { onOpen: (symbol: string, name: string) => void }) {
  const fetchPage = useServerFn(loadBestBuys);
  const [view, setView] = useState<BestPage | { unavailable: string } | null>(null);
  const [showHard, setShowHard] = useState(false);
  // tabs23: the first 25 BUYs (the recorded top 10 among them), then "Show all" (screener/opportunities 30,848 px on a phone).
  const first = useShowFirst(view && !("unavailable" in view) ? view.rows : NO_BEST, FIRST_ROWS, "BUYs");
  useEffect(() => {
    let stale = false;
    fetchPage()
      .then((v) => !stale && setView(v))
      .catch(() => !stale && setView({ unavailable: "The list could not be reached just now." }));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // tabs26: the list lands taller than a screen and pushed Opportunities and the Screener's other parts off it (0.31 and 0.30
  // wide, live check 50776002164), so its line holds a screen.
  if (!view) return <p className="min-h-[100dvh] px-4 py-4 text-sm text-muted" data-best-held="">Loading today&apos;s best buys…</p>;
  if ("unavailable" in view) return <p className="px-4 py-4 text-sm text-muted">The list could not be read: {view.unavailable}</p>;
  return (
    <section className="rounded-xl border border-border bg-surface" data-best-buys>
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium" data-lineage="stock-close" title={lineageNote("stock-close")}>
          Best buys at the {view.last} close: {n(view.total)} {verdictWord("stocks-best", true)} calls · {n(view.byTier.a)} also named by a rule that passed its own test · {n(view.byTier.b)} under a forward test · {n(view.byTier.c)} outside any record
        </h2>
        <p className="mt-1 text-xs text-muted">
          <span data-strict-note="">{view.strictNote}</span> <span data-best-lift="">{LIFT_LINE}</span> Never ordered by a raw signal value.
          {view.byTier.a === 0 ? noPassedRuleNote(view.byTier.c) : ""} Not advice; no orders or sizes.
          {view.oneClass?.length ? ` ${oneClassLine(view.oneClass)}` : ""}
          {view.trustBand?.length ? <span data-trust-band>{` ${trustBandLine(view.trustBand)}`}</span> : null}
        </p>
        {view.crowd ? <p className="mt-1 text-sm" data-buy-crowd>{view.crowd}</p> : null}
        <p className="mt-1 text-xs text-muted" data-best-formula>
          {bestBuysFormulaNote(learn5Results, learn8Ties)}
          {view.formula ? ` The formula's top ${view.formula.top.length} of ${n(view.formula.pool)} on ${view.formula.day} (tested forward, not yet proven): ${view.formula.top.join(", ")}.` : ""}
        </p>
        {/* tabs22: whether this is the newest close due (amber a session behind). */}
        <p className="mt-1 text-xs text-muted" data-best-card-line>
          <SessionAsOf day={view.last} className="mr-1" />
          <CardLine card={view.card} /> <span data-best-recorded="">{RECORDED_LIST}</span>
        </p>
        {view.rules.length > 0 && (
          <details className="mt-1 text-[11px] text-muted">
            <summary className="flex min-h-11 cursor-pointer items-center">Each record behind these rows{view.rulesAt ? ` (read ${view.rulesAt.slice(0, 16).replace("T", " ")} UTC)` : ""}</summary>
            <ul className="space-y-0.5">
              {view.rules.map((r) => <li key={r.registerId}>{r.line} <span className="font-mono">{r.registerId}</span></li>)}
              {Object.entries(view.passingNames).map(([id, r]) => <li key={id}>{r.name}: {r.line} <span className="font-mono">{id}</span></li>)}
            </ul>
          </details>
        )}
      </div>
      {view.rows.length ? (
        <>
          <PhoneList as="ol" first={8} total={first.shown.length} noun="BUYs here" className="divide-y divide-border" after={first.more && <div className="border-t border-border px-4" data-best-more>{first.more}</div>}>{first.shown.map((b, i) => <Row key={b.symbol} b={b} i={i} view={view} onOpen={onOpen} />)}</PhoneList>
        </>
      ) : (
        <p className="px-4 py-4 text-sm text-muted">{view.empty ?? "No tradable BUY at this close."}</p>
      )}
      {view.hard.length > 0 && (
        <div className="border-t border-border">
          <button type="button" onClick={() => setShowHard((x) => !x)} aria-expanded={showHard} className="min-h-11 w-full px-4 text-left text-xs text-muted">
            {showHard ? "Hide" : "Show"} {n(view.total - view.tradable)} BUYs that are hard to trade or not measured yet{view.total - view.tradable > view.hard.length ? `: the first ${view.hard.length}` : ""}
          </button>
          {showHard && <PhoneList as="ol" first={8} total={view.hard.length} noun="hard to trade" className="divide-y divide-border text-muted grayscale">{view.hard.map((b, i) => <Row key={b.symbol} b={b} i={i} view={view} onOpen={onOpen} />)}</PhoneList>}
        </div>
      )}
    </section>
  );
}

function CardLine({ card }: { card: BestCard | null }) {
  if (!card || !card.written) return <>Tested forward, not yet proven: the top {BEST_TOP} tradable names are written down from the {BEST_FROM} close and graded 5, 20 and 60 sessions later against SPY after costs ({BEST_ID}).</>;
  const c = card.cells[20];
  if (card.verdict) return <>Report card ({BEST_ID}): {card.verdict.verdict} on {card.verdict.judgedOn}, {card.verdict.cell.sessions} sessions, top {BEST_TOP} {pct(card.verdict.cell.mean)} a name over 20 sessions vs SPY after costs ({sureWords(card.verdict.cell.t)}).</>;
  return (
    <>
      Tested forward, not yet proven ({BEST_ID}, judged at 20 sessions by {BEST_JUDGE_ON} or 60 graded sessions): {n(card.written)} session{card.written === 1 ? "" : "s"} written;{" "}
      {c.sessions < RECORD_SHOW_MIN ? `${c.sessions} graded at 20 sessions, too few graded yet.` : `${c.sessions} graded, ${c.hitRate != null ? `${Math.round(c.hitRate * 100)}% of names beat SPY, ` : ""}${pct(c.mean)} a name vs SPY after costs (${sureWords(c.t)})${c.placebo != null ? ` (10 drawn at random from the same BUYs: ${pct(c.placebo)})` : ""}.`}
    </>
  );
}

/** The Record tab's card: the daily top 10 at 5, 20 and 60 sessions. */
export function BestBuysRecord() {
  const fetchCard = useServerFn(loadBestCard);
  const [card, setCard] = useState<BestCard | null | { unavailable: string } | undefined>(undefined);
  useEffect(() => {
    let stale = false;
    fetchCard()
      .then((v) => !stale && setCard(v))
      .catch(() => !stale && setCard({ unavailable: "not reached" }));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (card === undefined) return null;
  const c = card && !("unavailable" in card) ? card : null;
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4" data-best-record-card>
      <p className="text-xs uppercase tracking-wider text-muted">Screener best buys: report card</p>
      <p className="mt-1 text-sm">
        Each session the Screener&apos;s top {BEST_TOP} tradable best buys are written down, then graded 5, 20 and 60 trading sessions later against SPY after costs (1% a round trip under $5, else 0.5%). Tested forward, not yet proven: the 20-session figure is judged once, by {BEST_JUDGE_ON} or 60 graded sessions; 5 and 60 are described only.
      </p>
      {!c || !c.written ? (
        <p className="mt-1 text-xs text-muted">{card && "unavailable" in card ? "The card could not be read just now." : `The first session is written after the ${BEST_FROM} close; the first grade is 5 sessions later.`}</p>
      ) : (
        <table className="mt-2 w-full text-left text-xs">
          <thead className="uppercase tracking-wider text-muted">
            <tr><th className="py-1 pr-3 font-medium">After</th><th className="py-1 pr-3 text-right font-medium">Sessions</th><th className="py-1 pr-3 text-right font-medium">Names</th><th className="py-1 pr-3 text-right font-medium">Beat SPY</th><th className="py-1 pr-3 text-right font-medium">Vs SPY after costs</th><th className="py-1 text-right font-medium">Random 10</th></tr>
          </thead>
          <tbody className="font-mono">
            {([5, 20, 60] as BestHorizon[]).map((h) => {
              const x = c.cells[h];
              const few = x.sessions < RECORD_SHOW_MIN;
              return (
                <tr key={h} className="border-t border-border">
                  <td className="py-1 pr-3">{h} sessions{h === 20 ? " (judged)" : ""}</td>
                  <td className="py-1 pr-3 text-right">{n(x.sessions)}</td>
                  <td className="py-1 pr-3 text-right">{n(x.names)}</td>
                  <td className="py-1 pr-3 text-right">{few || x.hitRate == null ? "–" : `${Math.round(x.hitRate * 100)}%`}</td>
                  <td className="py-1 pr-3 text-right">{few ? "too few graded yet" : `${pct(x.mean)}${x.t != null && showT(x.sessions, h) ? ` (t ${x.t.toFixed(1)})` : x.t != null ? " (t from " + 2 * h + " sessions: windows overlap)" : ""}`}</td>
                  <td className="py-1 text-right">{few ? "–" : pct(x.placebo)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {c && c.written > 0 && ownCostLine(c.ownCost, RECORD_SHOW_MIN) ? <p className="mt-1 text-xs text-muted" data-best-own-cost>{ownCostLine(c.ownCost, RECORD_SHOW_MIN)}</p> : null}
      {c && c.written > 0 && c.cells[20].sessions >= RECORD_SHOW_MIN && unlabelledWords(c.cells[20].unlabelled) ? <p className="mt-1 text-xs text-muted" data-best-unlabelled>20 sessions: {unlabelledWords(c.cells[20].unlabelled)}</p> : null}
      {c?.verdict && <p className="mt-1 text-xs">Judged {c.verdict.judgedOn}: {c.verdict.verdict}.</p>}
    </section>
  );
}
