// The Screener's Opportunities view (screener3 stage D, 2026-12-20; owner: "Keep upgrading the screeners tab now that
// we have more stocks to identifying buying opportunities better"). Today's BUYs across every US stock the site holds,
// ordered by how many independent readings agree (register 2026-12-20-screener3-opportunities-forward), names that
// cannot really be traded after every one that can. Store only; rules in screener-opps.ts.
import { WordDay } from "@/components/word-day";
import { oneClassLine } from "@/lib/sig7/one-class";
import { trustBandLine } from "@/lib/sig13/trust-band";
import { PhoneList } from "@/components/ui/phone-list";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadOpportunities } from "@/lib/screener-every.functions";
import { PART_TEXT, OPPS_JUDGE_ON, type Opp, type Part } from "@/lib/screener-opps";
import { RECORD_SHOW_MIN, untradableMark } from "@/lib/screener-best";
import { unlabelledWords } from "@/lib/sig2/unlabelled";
import type { OppsPage } from "@/lib/screener-opps.server";
import { LIQUIDITY_LABEL, type Liquidity } from "@/lib/screener-every";
import { fmtSignedPct } from "@/components/ui/format";
import { verdictWord } from "@/lib/rating-words";
import { ReadFailed } from "@/components/ui/states";

const n = (x: number) => x.toLocaleString("en-US");
const pct = (x: number | null) => fmtSignedPct(x, 2);
const dollars = (x: number | null) => (x == null ? "–" : x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${(x / 1e3).toFixed(0)}k`);

function Parts({ o }: { o: Opp }) {
  return (
    <span className="flex flex-wrap gap-1 text-[11px]">
      {o.parts.map((p: Part) => (
        <span key={p} title={PART_TEXT[p].status} className={`rounded border px-1 ${p === "laggard" ? "border-down/50 text-down" : p === "rule" ? "border-border text-muted" : "border-primary/40 text-primary"}`}>
          {p === "laggard" ? "− " : "+ "}
          {PART_TEXT[p].label}
        </span>
      ))}
    </span>
  );
}

function List({ rows, onOpen, muted }: { rows: Opp[]; onOpen: (symbol: string, name: string) => void; muted?: boolean }) {
  return (
    <PhoneList as="ol" first={8} total={rows.length} noun="BUYs" className={`divide-y divide-border ${muted ? "text-muted grayscale" : ""}`}>
      {rows.map((o, i) => (
        <li key={o.symbol}>
          <button type="button" onClick={() => onOpen(o.symbol, o.name)} className="grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2" data-opp-row={o.symbol}>
            <span className="font-mono text-xs text-muted">{i + 1}</span>
            <span className="min-w-0">
              <span className="font-mono text-sm">{o.symbol}</span>
              <span className="ml-2 inline-block max-w-full truncate align-bottom text-xs text-muted">{o.name}</span>
              {o.sector && <span className="block text-[11px] text-muted">{o.sector}</span>}
              <Parts o={o} />
              {o.wordDay ? <WordDay day={o.wordDay} /> : null}
            </span>
            <span className="text-right font-mono text-xs">
              <span className="block text-sm">{o.evidence} of 3</span>
              <span className={`block text-[11px] ${o.tradable ? "text-muted" : "text-down"}`} title={o.liquidity ? LIQUIDITY_LABEL[o.liquidity as Liquidity] : "No stored volume to judge trading by."}>
                {dollars(o.dollarVol)}/day{o.tradable ? "" : ` · ${untradableMark(o.liquidity)}`}
              </span>
            </span>
          </button>
        </li>
      ))}
    </PhoneList>
  );
}

export function Opportunities({ onOpen }: { onOpen: (symbol: string, name: string) => void }) {
  const fetchPage = useServerFn(loadOpportunities);
  const [view, setView] = useState<OppsPage | { unavailable: string } | null>(null);
  const [showHard, setShowHard] = useState(false);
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
  if (!view) return <p className="px-4 py-4 text-sm text-muted">Loading today&apos;s BUYs…</p>;
  if ("unavailable" in view) return <ReadFailed what="The list" detail={view.unavailable} className="px-4 py-4" />;
  const r = view.record;
  return (
    <section className="rounded-xl border border-border bg-surface" data-opportunities>
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">
          {n(view.total)} {verdictWord("stocks-opps", true)} calls at the {view.last} close · {n(view.tradable)} tradable ($1M a day or more) · {n((view.byEvidence["2"] ?? 0) + (view.byEvidence["3"] ?? 0))} with two or more readings agreeing
        </h2>
        <p className="mt-1 text-xs text-muted">
          <span data-strict-note="">{view.strictNote}</span> Ranked by evidence, not yet tested: how many independent readings agree with the BUY (the Undervalued value check, two or more insiders buying on the open market in 90 days; a place on the likely-laggard list counts against), tradable names first. No raw signal value orders this list. Not advice.
          {view.oneClass?.length ? ` ${oneClassLine(view.oneClass)}` : ""}
          {view.trustBand?.length ? <span data-trust-band>{` ${trustBandLine(view.trustBand)}`}</span> : null}
        </p>
        <p className="mt-1 text-xs text-muted" data-opps-record>
          The list being recorded is another one: every BUY of the older rule. This page lists the stricter rule&apos;s names, so the record does not say how this list does.{" "}
          {r?.verdict
            ? `Record (register 2026-12-20-screener3-opportunities-forward): ${r.verdict}, ${r.sessions} sessions; agreeing BUYs ${pct(r.diff)} a name over 20 sessions against BUYs alone, after costs${r.t != null ? ` (t ${r.t.toFixed(1)})` : ""}.`
            : r && r.graded && r.graded < RECORD_SHOW_MIN
              ? `Record so far: ${r.graded} session${r.graded === 1 ? "" : "s"} graded, too few to show figures yet (from ${RECORD_SHOW_MIN} sessions, 20 sessions on, against SPY after costs).`
            : r && r.graded
              ? `Record so far (not judged until ${OPPS_JUDGE_ON} or 60 sessions): ${r.graded} sessions graded; agreeing BUYs ${pct(r.agree)} vs SPY after costs over 20 sessions, BUYs alone ${pct(r.alone)}, difference ${pct(r.diff)}${r.t != null ? ` (t ${r.t.toFixed(1)})` : ""}.${unlabelledWords(r.unlabelled) ? ` ${unlabelledWords(r.unlabelled)}` : ""}`
              : view.recordWritten
                ? `Record: ${view.recordWritten} session${view.recordWritten === 1 ? "" : "s"} written, none graded yet; the first grade is after the ${view.firstGradeDay} close (20 sessions on, against SPY after costs).`
                : "Record: the first session is written after the 2026-12-21 close and graded 20 sessions later against SPY after costs."}
        </p>
        {view.ownCostLine ? <p className="mt-1 text-xs text-muted" data-opps-own-cost>{view.ownCostLine}</p> : null}
        <p className="mt-1 text-[11px] text-muted">
          Each reading&apos;s own test status: {(Object.keys(PART_TEXT) as Part[]).map((p) => `${PART_TEXT[p].label}: ${PART_TEXT[p].status}`).join(" · ")}. Undervalued list {view.valueAsOf ? `of ${view.valueAsOf}, the newest built before this session's close` : "none built before this session's close"}; likely-laggard list {view.laggardAsOf ? `of ${view.laggardAsOf}` : "not out yet (the first is for the 2027-01-04 session)"}. Analysts are not used: their only source refused the site. Tradable means a usual $1M a day or more; no bid-ask spread is stored for these listings. No history test was possible: the Undervalued list kept only its newest copy until 2026-12-24, so past sessions cannot be rebuilt without hindsight.
        </p>
      </div>
      {view.rows.length ? <List rows={view.rows} onOpen={onOpen} /> : <p className="px-4 py-4 text-sm text-muted">{view.empty ?? "No tradable BUY at this close."}</p>}
      {view.hard.length > 0 && (
        <div className="border-t border-border">
          <button type="button" onClick={() => setShowHard((x) => !x)} aria-expanded={showHard} className="min-h-11 w-full px-4 text-left text-xs text-muted">
            {showHard ? "Hide" : "Show"} {n(view.total - view.tradable)} BUYs that are hard to trade or not measured yet (under $1M a day, or fewer than 5 stored sessions of volume){view.total - view.tradable > view.hard.length ? `: the first ${view.hard.length}` : ""}
          </button>
          {showHard && <List rows={view.hard} onOpen={onOpen} muted />}
        </div>
      )}
    </section>
  );
}
