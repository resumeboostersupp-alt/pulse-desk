import { newYorkNow } from "@/lib/nyse-calendar";
import { LiveRangeNote } from "@/components/models5-lines";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadRanges, type RangesNow } from "@/lib/ranges.functions";
import { loadFundRanges, type FundRangesNow } from "@/lib/stock-ranges-live.functions";
import { loadEarningsAhead } from "@/lib/evidence.functions";
import { marketFor } from "@/lib/ranges";
import type { PortfolioNow } from "@/lib/portfolio.functions";
import { stockFundRange } from "@/lib/stock-fund-range-results";
import { verdictFor, type Outcome } from "@/lib/test-ledger";
import { cardLines, GROUPS, NINE, TESTED_FOOTER, testedAbout, verdictPill, type CardLine, type CardMarket, type Evidence, type Seg, type TestedRow } from "@/lib/market-card";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { AnswerRow } from "@/components/ui/answer-row";

// What the registered tests say about one market, as four one-line answers and one fold. Every sentence is built in
// src/lib/market-card.ts from the results files and the live readings; this file only lays them out.

export type { CardMarket } from "@/lib/market-card";
export type MarketCardProps = {
  market: CardMarket;
  /** "full": market page and holding card. "compact": a Today row expanded (no header). */
  variant: "full" | "compact";
  /** "framed" draws its own panel; "embedded" draws no border (inside a holding card or a row). */
  frame?: "framed" | "embedded";
  /** Heading level for the card title (h2 on the market page, h3 inside a holding). */
  as?: "h2" | "h3";
  /** The visitor holds it: line 4 uses the sell-side sentence. Never the price paid. */
  held?: boolean;
  /** The nine funds' readings, as the host loaded them: undefined while loading, null when they failed. */
  portfolio: PortfolioNow | null | undefined;
  /** The close the page's prices are from, when the host knows it (shown in the header). */
  asOf?: string | null;
  /** The holding card's own readings (list and trend), which move into the tested fold. */
  holdingNote?: { headline: string; why: string[] } | null;
  onGo?: (tab: "works" | "report") => void;
};

// One request for every card on the page; asked again after an hour. A failed read is not kept.
let sharedRanges: { at: number; p: Promise<RangesNow | null> } | null = null;
let sharedFund: { at: number; p: Promise<FundRangesNow | null> } | null = null;
function useShared<T>(want: boolean, slot: "ranges" | "fund", fetcher: () => Promise<T>): T | null | undefined {
  const [data, setData] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!want) return;
    let live = true;
    const get = () => (slot === "ranges" ? sharedRanges : sharedFund) as { at: number; p: Promise<T | null> } | null;
    const set = (v: { at: number; p: Promise<T | null> } | null) => {
      if (slot === "ranges") sharedRanges = v as typeof sharedRanges;
      else sharedFund = v as typeof sharedFund;
    };
    let cur = get();
    if (!cur || Date.now() - cur.at > 60 * 60 * 1000) {
      const mine = { at: Date.now(), p: fetcher().catch(() => null) };
      set(mine);
      void mine.p.then((d) => { if (d === null && get() === mine) set(null); });
      cur = mine;
    }
    void cur.p.then((d) => { if (live) setData(d); });
    return () => { live = false; };
    // The fetcher is a stable server-function handle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, slot]);
  return want ? data : undefined;
}

function Answer({ segs }: { segs: Seg[] }) {
  return (
    <>
      {segs.map((s, i) => (typeof s === "string" ? <Fragment key={i}>{s}</Fragment> : <span key={i} className="font-mono font-semibold tabular-nums">{s.mono}</span>))}
    </>
  );
}

function EvidenceList({ items, onGo }: { items: Evidence[]; onGo?: (tab: "works" | "report") => void }) {
  return (
    <>
      {items.map((e, i) => {
        if (e.kind === "text") return <p key={i} className="text-muted">{e.text}</p>;
        if (e.kind === "facts") {
          return (
            <dl key={i} className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
              {e.rows.map((r) => (
                <div key={r.label} className="rounded-lg border border-border bg-bg px-3 py-2">
                  <dt className="text-xs text-muted">{r.label}</dt>
                  <dd className="font-mono text-base tabular-nums" suppressHydrationWarning>{r.value}</dd>
                </div>
              ))}
            </dl>
          );
        }
        if (!onGo) return null;
        return (
          <button key={i} type="button" onClick={() => onGo(e.go)} className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
            {e.text} <span aria-hidden="true">→</span>
          </button>
        );
      })}
    </>
  );
}

function Row({ line, onGo }: { line: CardLine; onGo?: (tab: "works" | "report") => void }) {
  return (
    // bg-surface: in the two-column grid a shorter cell fills its row height instead of showing the grid's border colour.
    <li className="min-w-0 bg-surface">
      <AnswerRow
        id={line.id}
        q={line.q}
        answer={<Answer segs={line.answer} />}
        caption={line.caption}
        chip={line.chip}
        pill={line.pill}
        status={line.status}
        evidence={line.evidence.length ? <EvidenceList items={line.evidence} onGo={onGo} /> : null}
      />
    </li>
  );
}

function TestedFold({ rows, heading }: { rows: TestedRow[]; heading: "h3" | "h4" }) {
  const H = heading;
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const ids = [...new Set(rows.map((r) => r.ledgerId).filter((x): x is string => !!x))];
  const key = ids.join("|");
  useEffect(() => {
    let live = true;
    // The ledger reads each results file's own verdict fields; no register rows are needed for these ids.
    void Promise.all(ids.map((id) => verdictFor(id, []).catch(() => null))).then((list) => {
      if (!live) return;
      const next: Record<string, Outcome> = {};
      for (const o of list) if (o) next[o.registerId] = o;
      setOutcomes(next);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const pillOf = (r: TestedRow) => r.pill ?? (r.ledgerId && outcomes[r.ledgerId] ? verdictPill(outcomes[r.ledgerId].verdict) : r.pass ? verdictPill("passed") : null);
  const counted = rows.filter((r) => r.ledgerId);
  const passed = counted.filter((r) => {
    // A row scored for this market's class carries its own pill and pass; the ledger's overall verdict is for every class.
    if (r.pill) return r.pass;
    const v = r.ledgerId ? outcomes[r.ledgerId]?.verdict : undefined;
    return v ? v === "passed" || v === "passed in part" : r.pass;
  }).length;
  return (
    <Fold lazy summary="What has been tested about this" hint={`${counted.length} tests · ${passed} passed`} className="border-t border-border">
      <div className="space-y-4">
        {GROUPS.map((g) => {
          const list = rows.filter((r) => r.group === g && r.id !== "earlier-levels-check");
          if (!list.length) return null;
          return (
            <section key={g}>
              <H className="text-xs font-semibold uppercase tracking-wider text-muted">{g}</H>
              <ul className="mt-1 divide-y divide-border">{list.map((r) => <TestedItem key={r.id} row={r} pill={pillOf(r)} said={r.ledgerId ? outcomes[r.ledgerId]?.said ?? null : null} />)}</ul>
            </section>
          );
        })}
        {rows
          .filter((r) => r.id === "earlier-levels-check")
          .map((r) => (
            <ul key={r.id} className="divide-y divide-border">
              <TestedItem row={r} pill={r.pill} said={null} />
            </ul>
          ))}
        <p className="text-xs text-muted">{TESTED_FOOTER}</p>
      </div>
    </Fold>
  );
}

function TestedItem({ row, pill, said }: { row: TestedRow; pill: { tone: "up" | "down" | "accent" | "muted"; text: string } | null; said: string | null }) {
  const found = row.found.length ? row.found : said ? [said] : [];
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 text-sm">{row.asked}</p>
        {pill ? <Pill tone={pill.tone} dot>{pill.text}</Pill> : <Pill tone="muted">Reading…</Pill>}
      </div>
      {row.ledgerId && <p className="mt-0.5 font-mono text-xs text-muted">{row.id}</p>}
      {(found.length > 0 || row.here) && (
        <Fold inset summary="What it found" className="mt-2">
          <div className="space-y-1.5 text-muted">
            {row.here && <p className="text-fg">{row.here}</p>}
            {found.map((t) => <p key={t}>{t}</p>)}
          </div>
        </Fold>
      )}
    </li>
  );
}

/** The one card: four questions answered in one line each, the evidence one tap away, then what has been tested. */
export function MarketCard({ market, variant, frame = "framed", as = "h2", held = false, portfolio, asOf = null, holdingNote = null, onGo }: MarketCardProps) {
  const fetchRanges = useServerFn(loadRanges);
  const fetchFund = useServerFn(loadFundRanges);
  const key = (NINE as readonly string[]).includes(market.symbol) ? market.symbol : market.id;
  const needsRanges = !!(marketFor(key) ?? marketFor(market.symbol));
  const needsFund = stockFundRange.site.classes.some((c) => c.showRange && c.funds.includes(key));
  const ranges = useShared<RangesNow>(needsRanges, "ranges", () => fetchRanges());
  const fundRanges = useShared<FundRangesNow>(needsFund, "fund", () => fetchFund());
  const today = newYorkNow(Date.now()).day; // the New York day: a UTC day turns over at 7-8 p.m. ET
  // The stock's next stored earnings date (market page only: one stored read), for the earnings-week note on the move line.
  const fetchEarnings = useServerFn(loadEarningsAhead);
  const wantEarnings = variant === "full" && market.kind === "equity" && !needsRanges && !needsFund;
  const [earnings, setEarnings] = useState<{ symbol: string; date: string; confirmed: boolean } | null>(null);
  useEffect(() => {
    if (!wantEarnings) return;
    let live = true;
    fetchEarnings({ data: { symbol: market.symbol } })
      .then((r) => { if (live) setEarnings(r.earnings ? { symbol: market.symbol, ...r.earnings } : null); })
      .catch(() => { if (live) setEarnings(null); });
    return () => { live = false; };
  }, [wantEarnings, market.symbol, fetchEarnings]);
  const lines = cardLines({ market, today, held, portfolio, ranges: needsRanges ? ranges : null, fundRanges: needsFund ? fundRanges : null, earnings: wantEarnings && earnings?.symbol === market.symbol ? earnings : null });
  const rows = useMemo(() => testedAbout(market, { held, holdingNote }), [market, held, holdingNote]);
  const shownAsOf = [asOf, (NINE as readonly string[]).includes(key) ? portfolio?.asOf ?? null : null].filter((x): x is string => !!x).sort().pop() ?? null;

  const inner: ReactNode = (
    <>
      {variant === "full" && frame === "framed" && (
        <PanelHeader eyebrow="What the tests say · same for everyone, not advice" title={market.symbol} as={as}>
          {shownAsOf && <span className="font-mono text-xs tabular-nums">as of the {shownAsOf} close</span>}
        </PanelHeader>
      )}
      {variant === "full" && frame === "embedded" && (
        <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wider text-muted sm:px-5">What the tests say · same for everyone, not advice</p>
      )}
      <ul className="grid divide-y divide-border lg:grid-cols-2 lg:gap-px lg:divide-y-0 lg:bg-border">
        {lines.map((l) => <Row key={l.id} line={l} onGo={onGo} />)}
      </ul>
      {needsFund && fundRanges && <LiveRangeNote model="stock-fund" className="px-4 pt-1 sm:px-5" />}
      <TestedFold rows={rows} heading={as === "h2" ? "h3" : "h4"} />
    </>
  );
  const label = `What the tests say about ${market.symbol}`;
  if (frame === "embedded") return <section aria-label={label} className="min-w-0">{inner}</section>;
  return <Panel label={label}>{inner}</Panel>;
}
