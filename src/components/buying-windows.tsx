import { PhoneFold, PhoneList } from "@/components/ui/phone-list";
import { windowsEmptyText } from "@/lib/e2e3/windows-empty";
import { beforeRecord, beforeRecordLine } from "@/lib/sig7/windows";
import { nyToday } from "@/lib/game-day";
import { CongressChip } from "@/components/congress-trades";
import { Plain, TrustLine } from "@/components/plain/plain";
import { plainWindow, windowsTodayEyebrow } from "@/lib/plain/say";
import { useVerdicts } from "@/components/verdict-line";
import { bestPlaysState, SURVIVOR_FREE_TESTS } from "@/lib/best-plays";
import { m6RegisterFdr } from "@/lib/m6-register-fdr-results";
import { m6NextOpenResults } from "@/lib/m6-next-open-results";
import { m7VolMatchedResults } from "@/lib/m7-vol-matched-results";
import { trustFor, type TrustKind } from "@/lib/plain/trust";
import { allBlank } from "@/lib/table-columns";
// Buying windows: one card per instrument with an open window from a signal whose registered test passed (tier rule
// v2: never from a failed, untested or cost-failed input). Every card and table leads with the plain answer to "will
// the price go up or down?" and how far to trust it. Views: cards, a sortable list, a timeline with the big scheduled
// dates; a record per group and kind from the forward rows; closed windows with raw outcomes; the tests shown only as
// context. Everything comes from the collector's "buying windows" row (src/lib/buying-windows.server.ts);
// the live price comes from the tab's shared stream and is never stored. Not advice: no orders, no sizes.
import { AnswerLine } from "@/components/ui/answer-line";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { Skeleton } from "@/components/ui/states";
import { loadBuyingWindowsView, type WindowFacts, type WindowsLoad, type WindowsStore } from "@/lib/buying-windows.functions";
import {
  CLOSE_WORDS,
  COST,
  MISSING,
  NO_FILTERS,
  TIER_HOVER,
  TIER_NAME,
  TRUST_HOVER,
  TRUST_WORDS,
  answerOf,
  kindCounts,
  sortCards,
  timelineOf,
  trustOf,
  type Answer,
  type HistoryRow,
  type RecordCell,
  type SortBy,
  type TimelineItem,
  type Trust,
  barFraction,
  cardsOf,
  passesFilters,
  pctWords,
  positionIn,
  shareWords,
  shortDate,
  signalDef,
  timeLeftWords,
  weekOf,
  weekStrip,
  type Card,
  type Evidence,
  type Filters,
  type Leg,
  type Position,
  type WindowKind,
  type Zone,
  closeReasons,
  zoneWords,
} from "@/lib/buying-windows";
import { baseWords, statusLabel, whyLines, windowRecordWords, type WhyLine } from "@/lib/buying-windows-why";
import { sessionsBetween } from "@/lib/nyse-calendar";
import { useLivePrices } from "@/lib/use-live-prices";
import { Panel, PanelHeader, PanelLink } from "@/components/ui/panel";
import { BestPlays } from "@/components/best-plays";
import { Fold } from "@/components/ui/fold";
import { Pill, type PillTone } from "@/components/ui/pill";
import { WatchStar, type WatchKind } from "@/components/watch-star";
import { EarningsWindowChip, useCatalystIndex } from "@/components/catalysts";
import { macroCatalysts } from "@/lib/catalysts";
import { Boxed, View as Sub, ViewBar, usePageView } from "@/components/ui/page-views";
import { correctionOf } from "@/lib/sig1/correction";
/** sig1: the lean-up windows come from 2026-12-02-rule-sweep, whose pass does not survive the whole-register correction. */
const SWEEP_UNSURE = correctionOf("2026-12-02-rule-sweep").state !== "survives";

export type WindowZone = { low: number; top: number; past: number; anchor: number; label: string };
export type OpenWindow = (symbol: string, name: string | null, kind: WatchKind, zone: WindowZone | null) => void;

const WATCH_KIND: Record<WindowKind, WatchKind> = { stock: "equity", fund: "equity", future: "futures", coin: "crypto" };
const LIVE_KIND = { stock: "stock", fund: "fund", future: "future", coin: "coin" } as const;
const KIND_WORDS: Record<WindowKind, string> = { stock: "Stock", fund: "Fund (ETF)", future: "Future", coin: "Coin" };
const LEAN_TONE: Record<Answer["lean"], PillTone> = { up: "up", swings: "accent", none: "muted" };
const TRUST_TONE: Record<Trust, PillTone> = { passed: "up", "no edge": "down", untested: "muted" };
const POS_TONE: Record<Position, PillTone> = { inside: "up", "near the top": "accent", past: "muted", below: "muted" };
// The bar's bands, named the same everywhere: inside (green), getting stretched (the second colour), run past, below.
const POS_WORDS: Record<Position, string> = { inside: "Inside the window", "near the top": "Getting stretched", past: "Run past", below: "Below the zone" };
const PAGE = 24;
/** tabs16: cards drawn before "Show more" (24 cards made Buying windows 39,410 px tall on a phone); the button adds PAGE. */
export const FIRST_CARDS = 10;

const money = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return MISSING;
  const d = x >= 1000 ? 0 : x >= 10 ? 2 : x >= 1 ? 2 : 4;
  return `$${x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

export function useBuyingWindows(): WindowsLoad | null | undefined {
  return useBuyingWindowsRead().load;
}

export const WINDOWS_READ_FAILED = "The buying windows could not be read just now; reloading the page asks again.";

/** The windows with this browser's last copy shown first (stocks round 5): undefined while nothing is in hand. */
function useBuyingWindowsRead(): { load: WindowsLoad | null | undefined; copyAt: number | null } {
  const fetchIt = useServerFn(loadBuyingWindowsView);
  const r = useStoredRead<WindowsLoad>("buying-windows", () => fetchIt(), (l) => !!l?.store && !l.unavailable);
  // tabs33: a read that failed (with no kept copy) said "No windows are stored yet." on this tab and on Today's card.
  if (!r.value && !r.loading && r.failed) return { load: { store: null, unavailable: WINDOWS_READ_FAILED }, copyAt: null };
  return { load: r.value ?? (r.loading ? undefined : null), copyAt: r.copyAt };
}

/** Live prices for the cards on screen, from the shared stream (with the server poll behind it). */
function useCardPrices(cards: readonly Card[]): ReadonlyMap<string, number> {
  const symbols = useMemo(() => cards.filter((c) => c.kind !== "coin").map((c) => c.symbol), [cards]);
  const coins = useMemo(() => cards.filter((c) => c.kind === "coin").map((c) => c.symbol), [cards]);
  const kinds = useMemo(() => Object.fromEntries(cards.map((c) => [c.symbol, LIVE_KIND[c.kind]])), [cards]);
  const live = useLivePrices(symbols, coins, { kinds });
  return useMemo(() => new Map([...live.prices].map(([s, p]) => [s, p.price])), [live.prices]);
}

export function zoneOfLeg(l: Leg): WindowZone {
  return { low: l.zone.low, top: l.zone.top, past: l.zone.past, anchor: l.zone.anchor, label: `Buying window since ${shortDate(l.opened)}` };
}

/** The coloured bar: where the price sits from the zone's low to the point where it has run past. */
function ZoneBar({ price, zone, compact = false }: { price: number | null; zone: Zone; compact?: boolean }) {
  const f = barFraction(price, zone);
  const topAt = (zone.top - zone.low) / (zone.past - zone.low);
  const pos = positionIn(price, zone);
  return (
    <div>
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${pos ? POS_WORDS[pos] : "No price yet"}: zone ${money(zone.low)} to ${money(zone.past)}`}>
        <div className="absolute inset-y-0 left-0 bg-up/35" style={{ width: `${topAt * 100}%` }} />
        <div className="absolute inset-y-0 bg-primary/30" style={{ left: `${topAt * 100}%`, right: 0 }} />
        {f != null && <div className="absolute inset-y-[-2px] w-1 rounded bg-fg" style={{ left: `calc(${f * 100}% - 2px)` }} />}
      </div>
      {!compact && <div className="mt-1 flex justify-between font-mono text-[11px] text-muted">
        <span>{money(zone.low)}</span>
        <span>{money(zone.top)}</span>
        <span>{money(zone.past)}</span>
      </div>}
      {!compact && (
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="inline-block h-2 w-3 rounded-sm bg-up/35" />Inside the window: <span className="font-mono">{money(zone.low)}–{money(zone.top)}</span></span>
          <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="inline-block h-2 w-3 rounded-sm bg-primary/30" />Getting stretched: <span className="font-mono">{money(zone.top)}–{money(zone.past)}</span></span>
          <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="inline-block h-2 w-3 rounded-sm border border-border" />Run past: above <span className="font-mono">{money(zone.past)}</span></span>
        </p>
      )}
    </div>
  );
}

/** The mini chart: the last closes with the zone shaded and the anchor dashed. */
function MiniChart({ closes, zone, price, w = 160, h = 48 }: { closes: readonly number[]; zone: Zone; price: number | null; w?: number; h?: number }) {
  const pts = price != null ? [...closes, price] : [...closes];
  if (pts.length < 2) return <span className="text-xs text-muted">{MISSING}</span>;
  const lo = Math.min(...pts, zone.low);
  const hi = Math.max(...pts, zone.past);
  const y = (v: number) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
  const x = (i: number) => (i / (pts.length - 1)) * w;
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-12 w-full" role="img" aria-label="Daily closes with the window's zone shaded">
      <rect x={0} y={y(zone.past)} width={w} height={Math.max(1, y(zone.low) - y(zone.past))} className="fill-up/15" />
      <line x1={0} x2={w} y1={y(zone.anchor)} y2={y(zone.anchor)} className="stroke-muted" strokeDasharray="3 3" strokeWidth={1} />
      <path d={d} fill="none" strokeWidth={1.5} className="stroke-fg" />
    </svg>
  );
}


/** The plain answer and how far to trust it, as two pills with hovers. */
function AnswerPills({ a, e }: { a: Answer; e?: Evidence }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Pill tone={LEAN_TONE[a.lean]} dot title={a.detail}>{a.head}</Pill>
      <span className="text-xs" title={`${e ? statusLabel(e) : TRUST_WORDS[a.trust]}. ${TRUST_HOVER[a.trust]}${e ? ` Register ${e.registerId}, read through the site's test ledger.` : ""}`}><TrustLine trust={windowTrust(a.trust, a.lean)} compact /></span>
    </span>
  );
}

/**
 * Plain reading (2026-12-12): this tab's three trust words as the site's seven fixed phrases. "Passed" here means the
 * registered test passed on past data with the forward record still the final word (TRUST_HOVER), and the phrase
 * names what passed: a lean up, or only bigger swings.
 */
const WINDOW_KIND: Record<Trust, TrustKind> = { passed: "passed-past", "no edge": "failed", untested: "untested" };
export const WINDOW_WHAT: Record<Answer["lean"], string> = { up: "for a higher average return after the test's cost, not for any single pick", swings: "for bigger swings, either way, not for direction", none: "" };
const windowTrust = (t: Trust, lean: Answer["lean"] | null) => trustFor(WINDOW_KIND[t], { what: lean ? WINDOW_WHAT[lean] : "" });

function TrustPill({ t, lean = null }: { t: Trust; lean?: Answer["lean"] | null }) {
  return <span className="text-xs" title={`${TRUST_WORDS[t]}. ${TRUST_HOVER[t]}`}><TrustLine trust={windowTrust(t, lean)} compact /></span>;
}

function EvidenceLine({ e }: { e: Evidence | undefined }) {
  if (!e) return <p className="text-xs text-muted">{MISSING}</p>;
  const t = trustOf(e.verdict, e.afterCost, e.partPassed);
  return (
    <div className="text-sm">
      <p className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{e.name}</span>
        {/* One status only, from the ledger: a part pass says so, never "passed" beside "(passed in part)". */}
        <Pill tone={TRUST_TONE[t]} title={`${TRUST_HOVER[t]} Register entry ${e.registerId}, read through the site's test ledger.`}>{statusLabel(e)}</Pill>
      </p>
      <p className="mt-0.5 text-muted">What the past shows: {e.plain}</p>
      {e.base && <p className="mt-0.5 text-xs text-muted">Usual for this kind: {e.base}</p>}
      {e.costWords && <p className="mt-0.5 text-xs text-muted">Costs: {e.costWords}</p>}
      {e.caveat && <p className="mt-0.5 text-xs text-muted">{e.caveat}</p>}
    </div>
  );
}

/** Figures inside a line in the mono number style: prices, percentages, multiples and counts. */
function Figures({ text }: { text: string }) {
  const parts = text.split(/([+−-]?\$?\d[\d,]*(?:\.\d+)?(?:[%xBMK])?)/);
  return <>{parts.map((p, i) => (i % 2 ? <span key={i} className="font-mono">{p}</span> : p))}</>;
}

/** "Why it's here": five labelled lines, each from stored data with its date or source; details in a fold. */
function WhyBlock({ lines, open, extra }: { lines: WhyLine[]; open: boolean; extra?: Partial<Record<WhyLine["key"], ReactNode>> }) {
  return (
    <Fold lazy summary="Why it's here" hint="the trigger, the record, the company, the risks" open={open} className="-mx-4 sm:-mx-5">
      <dl className="space-y-2">
        {lines.map((l) => (
          <div key={l.key}>
            <dt className="text-xs font-medium text-muted">{l.label}</dt>
            <dd className="text-sm"><Figures text={l.text} /></dd>
            {extra?.[l.key]}
            {l.details.length > 0 && (
              <details className="mt-0.5 text-xs text-muted">
                <summary className="cursor-pointer select-none">Details</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {l.details.map((d) => (
                    <li key={d}><Figures text={d} /></li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted">An explanation of why the window opened and what the stored evidence says, not a reason to buy. "Not read" means the site has no stored figure for it.</p>
    </Fold>
  );
}

function WindowCard({ card, today, price, store, why, first, onOpen }: { card: Card; today: string; price: number | null; store: WindowsStore; why: WindowFacts | null | undefined; first: boolean; onOpen?: OpenWindow }) {
  const evidence = store.evidence;
  const head = card.legs[0];
  const pos = positionIn(price ?? head.last, head.zone);
  const left = sessionsBetween(today, head.endsOn);
  const open = () => onOpen?.(card.symbol, card.name, WATCH_KIND[card.kind], zoneOfLeg(head));
  const a = answerOf(evidence[head.signalId]);
  const idx = useCatalystIndex();
  const rec = idx?.index ? idx.index.recs[card.symbol] : undefined;
  const earnings = !idx?.index ? undefined : rec?.e ? { date: rec.e[0], confirmed: rec.e[2] === 1 } : null;
  const lines = whyLines(
    { leg: head, evidence: evidence[head.signalId], windowRecord: store.record?.signals[head.signalId], facts: why === undefined || why === null ? undefined : (why.facts[card.symbol] ?? null), armForward: why?.armForward[head.signalId] ?? null, earnings, today },
    card.kind,
  );
  const base = baseWords(head, card.kind);
  return (
    <Panel>
      <div className="flex items-start gap-2 px-4 pt-3 sm:px-5">
        <WatchStar symbol={card.symbol} name={card.name} kind={WATCH_KIND[card.kind]} />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={open} className="text-left hover:text-primary">
            <span className="font-mono text-base font-semibold">{card.symbol}</span>
            {card.name && <span className="ml-2 text-sm text-muted">{card.name}</span>}
          </button>
          <p className="text-xs text-muted">
            {KIND_WORDS[card.kind]}
            {card.sector && card.kind === "stock" ? ` · ${card.sector}` : ""}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-base">{money(price ?? head.last)}</p>
          <p className="text-[11px] text-muted">{price != null ? "live" : `close ${shortDate(head.lastDay)}`}</p>
        </div>
      </div>
      <div className="space-y-3 px-4 py-3 sm:px-5">
        <div className="rounded-lg border border-border bg-bg px-3 py-2">
          <p className="text-xs font-medium text-muted">Up or down?</p>
          <div className="mt-1"><AnswerPills a={a} e={evidence[head.signalId]} /></div>
          <p className="mt-1 text-sm">{a.detail}</p>
        </div>
        <p className="text-sm">
          <span className="font-medium">Opened {shortDate(head.opened)}</span> · ends {shortDate(head.endsOn)} ({timeLeftWords(today, head.endsOn)})
          {head.conditionSince && head.conditionSince < head.opened ? ` · condition held since ${shortDate(head.conditionSince)}` : ""}
          <span className="block text-xs text-muted">What opened it: {evidence[head.signalId]?.name ?? MISSING} named it on Today's board. <Figures text={lines[0].text} /></span>
        </p>
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
            {pos && <Pill tone={POS_TONE[pos]} dot>{POS_WORDS[pos]}</Pill>}
            <span className="text-muted">{zoneWords(head.zone, signalDef(head.signalId)?.closesBelow ?? false)}</span>
          </div>
          <ZoneBar price={price ?? head.last} zone={head.zone} />
        </div>
        <button type="button" onClick={open} className="block w-full rounded-lg border border-border bg-bg px-2 py-1 text-left hover:border-primary" aria-label={`Open ${card.symbol}'s chart with the zone`}>
          <MiniChart closes={head.spark} zone={head.zone} price={price} />
          <span className="block text-[11px] text-muted">Last {head.spark.length} daily closes{price != null ? " and the live price" : ""}; shaded: the zone; dashed: the close it opened at ({money(head.zone.anchor)}).</span>
        </button>
        <PhoneFold holds={`the evidence: ${card.legs.length === 1 ? "this signal's test" : `the first ${Math.min(3, card.legs.length)} of ${card.legs.length} signals' tests`} and record`}>
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">The evidence, with each input's test status</p>
          {card.legs.slice(0, 3).map((l) => (
            <div key={l.key}>
              <EvidenceLine e={evidence[l.signalId]} />
              {l !== head && <p className="text-xs text-muted">This window: open since {shortDate(l.opened)} · {timeLeftWords(today, l.endsOn)}</p>}
            </div>
          ))}
          {card.legs.length > 1 && <p className="text-xs text-muted">No registered test covered these signals together, so they are listed side by side with no combined score.</p>}
          {base && <p className="text-xs text-muted"><Figures text={base} /></p>}
          <p className="text-xs text-muted">This signal's windows on this page so far: {windowRecordWords(store.record?.signals[head.signalId])}</p>
        </div>
        </PhoneFold>
        <WhyBlock
          lines={lines}
          open={first}
          extra={{
            // Untested context chips beside the company line; each renders only when it has something to say.
            company: card.kind === "stock" ? (
              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                {left > 0 && <EarningsWindowChip symbol={card.symbol} sessions={left} />}
                <CongressChip symbol={card.symbol} />
              </span>
            ) : undefined,
            close: <p className="mt-0.5 text-xs text-muted">The zone is a description, not a tested level: the close the window opened at, two typical daily moves below it and one and two above ({pctWords(head.zone.move, 1)} a day over the 20 sessions before). The test bought at the close after the signal; the later in the window, the less a buy resembles what was tested.</p>,
          }}
        />
      </div>
    </Panel>
  );
}

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, words]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`min-h-11 rounded-full border px-3 text-sm sm:min-h-9 ${value === v ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted hover:text-fg"}`}>
          {words}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={`min-h-11 rounded-full border px-3 text-sm sm:min-h-9 ${on ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted hover:text-fg"}`}>
      {children}
    </button>
  );
}

function WeekStrip({ cards, today }: { cards: readonly Card[]; today: string }) {
  const weeks = weekStrip(cards, today);
  if (!weeks.length) return null;
  const max = Math.max(...weeks.map((w) => w.open), 1);
  const thisWeek = weekOf(today);
  return (
    <div className="overflow-x-auto">
      <ol className="flex min-w-max gap-1.5" aria-label="Windows by week">
        {weeks.map((w) => (
          <li key={w.week} className={`w-20 shrink-0 rounded-lg border px-2 py-1.5 text-xs ${w.week === thisWeek ? "border-primary" : "border-border"}`}>
            <p className="font-medium">{w.week === thisWeek ? "This week" : `Wk of ${shortDate(w.week)}`}</p>
            <div className="mt-1 h-1.5 rounded-full bg-surface-2">
              <div className="h-1.5 rounded-full bg-up/60" style={{ width: `${(w.open / max) * 100}%` }} />
            </div>
            <p className="mt-1 text-muted">{w.open} open</p>
            <p className="text-muted">{w.opened ? `${w.opened} opened` : "–"}{w.ending ? ` · ${w.ending} end` : ""}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A column header with a plain name and a hover saying what the number means. */
function Th({ children, hover, onSort, active }: { children: string; hover: string; onSort?: () => void; active?: boolean }) {
  return (
    <th scope="col" className="py-1.5 pr-3 font-medium" title={hover}>
      {onSort ? (
        <button type="button" onClick={onSort} className={`min-h-9 text-left underline decoration-dotted underline-offset-2 ${active ? "text-fg" : ""}`} aria-pressed={active}>
          {children}{active ? " ↓" : ""}
        </button>
      ) : (
        <span className="underline decoration-dotted underline-offset-2">{children}</span>
      )}
    </th>
  );
}

function ListView({ cards, today, prices, store, sort, onSort, onOpen }: { cards: readonly Card[]; today: string; prices: ReadonlyMap<string, number>; store: WindowsStore; sort: SortBy; onSort: (s: SortBy) => void; onOpen?: OpenWindow }) {
  const rows = sortCards(cards, sort, today);
  const anySector = rows.some((c) => c.kind === "stock" && c.sector);
  const anyMany = rows.some((c) => c.legs.length > 1);
  return (
    <Panel>
      <Boxed label="Open buying windows" className="overflow-x-auto px-4 py-3 sm:px-5">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <Th hover="The ticker; tap it for the chart with the window's zone.">Name</Th>
              <Th hover="The plain answer the signal's registered test supports: leans up (higher average return after cost), or bigger swings (more sharp rises and more sharp falls, no direction)." onSort={() => onSort("tier")} active={sort === "tier"}>Up or down?</Th>
              <Th hover="Passed a registered test, tested with no edge, or untested.">How far to trust it</Th>
              <Th hover="The newest price: live when the stream has it, else the last daily close.">Price</Th>
              <Th hover="Where the price sits in the window's zone (the close it opened at, plus or minus two typical daily moves). A description, not a tested level.">In the zone?</Th>
              <Th hover="Trading sessions until the window's scheduled end." onSort={() => onSort("days")} active={sort === "days"}>Days left</Th>
              <Th hover="Stock, fund (ETF), future or coin." onSort={() => onSort("kind")} active={sort === "kind"}>Kind</Th>
              {anySector && <Th hover="The company's sector (stocks only).">Sector</Th>}
              {anyMany && <Th hover="How many tested signals have a window open on it at once (listed side by side, never added up).">Signals</Th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((c) => {
              const head = c.legs[0];
              const price = prices.get(c.symbol) ?? null;
              const pos = positionIn(price ?? head.last, head.zone);
              const a = answerOf(store.evidence[head.signalId]);
              return (
                <tr key={c.symbol} className="align-top">
                  <td className="py-2 pr-3">
                    <button type="button" onClick={() => onOpen?.(c.symbol, c.name, WATCH_KIND[c.kind], zoneOfLeg(head))} className="min-h-9 text-left hover:text-primary">
                      <span className="font-mono font-semibold">{c.symbol}</span>
                      {c.name && <span className="block max-w-[12rem] truncate text-xs text-muted">{c.name}</span>}
                    </button>
                  </td>
                  <td className="py-2 pr-3"><Pill tone={LEAN_TONE[a.lean]} dot title={a.detail}>{a.head}</Pill></td>
                  <td className="py-2 pr-3"><TrustPill t={a.trust} lean={a.lean} /></td>
                  <td className="py-2 pr-3 font-mono">{money(price ?? head.last)}<span className="block text-[11px] text-muted">{price != null ? "live" : `close ${shortDate(head.lastDay)}`}</span></td>
                  <td className="py-2 pr-3 text-muted">{pos ? POS_WORDS[pos] : MISSING}</td>
                  <td className="py-2 pr-3">{Math.max(0, sessionsBetween(today, head.endsOn))}<span className="block text-[11px] text-muted">ends {shortDate(head.endsOn)}</span></td>
                  <td className="py-2 pr-3 text-muted">{KIND_WORDS[c.kind]}</td>
                  {anySector && <td className="py-2 pr-3 text-muted">{c.kind === "stock" ? (c.sector ?? MISSING) : MISSING}</td>}
                  {anyMany && <td className="py-2 pr-3 text-muted">{c.legs.length}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Boxed>
    </Panel>
  );
}

const TL_WORDS: Record<TimelineItem["kind"], string> = { opens: "Opened", ends: "Window ends", earnings: "Earnings", fed: "Fed decision", cpi: "CPI", jobs: "Jobs report", ppi: "PPI" };
const TL_TONE: Record<TimelineItem["kind"], PillTone> = { opens: "up", ends: "muted", earnings: "down", fed: "accent", cpi: "accent", jobs: "accent", ppi: "accent" };

/** Scheduled events for the timeline: macro dates (computed, pure) and earnings of the stocks with an open window. */
function useTimelineEvents(cards: readonly Card[], today: string): { events: Array<{ date: string; kind: TimelineItem["kind"]; label: string; symbol: string | null }>; earningsRead: boolean } {
  const idx = useCatalystIndex()?.index ?? null;
  return useMemo(() => {
    const out: Array<{ date: string; kind: TimelineItem["kind"]; label: string; symbol: string | null }> = [];
    for (const c of macroCatalysts(today, 45, idx?.releases ?? [])) {
      const kind = c.kind === "fomc" ? "fed" : c.kind === "cpi" || c.kind === "jobs" || c.kind === "ppi" ? c.kind : null;
      if (kind) out.push({ date: c.date, kind, label: c.title, symbol: null });
    }
    if (idx) {
      for (const c of cards) {
        if (c.kind !== "stock") continue;
        const e = idx.recs[c.symbol]?.e;
        if (e) out.push({ date: e[0], kind: "earnings", label: `${c.symbol} reports earnings${e[1] === "b" ? " before the open" : e[1] === "a" ? " after the close" : ""} (${e[2] === 1 ? "confirmed" : "estimated"})`, symbol: c.symbol });
      }
    }
    return { events: out, earningsRead: idx != null };
  }, [cards, today, idx]);
}

function TimelineView({ cards, today }: { cards: readonly Card[]; today: string }) {
  const { events, earningsRead } = useTimelineEvents(cards, today);
  const items = timelineOf(cards, today, events);
  const byDay = new Map<string, TimelineItem[]>();
  for (const it of items) byDay.set(it.date, [...(byDay.get(it.date) ?? []), it]);
  return (
    <Panel>
      <PanelHeader title="Timeline: open windows and the big dates ahead">
        Window openings and ends, earnings of the stocks with an open window, and the Fed, CPI, jobs and PPI dates for the next 45 days. The dates are context: none of them was tested as a reason for a price to go up or down, and none closes a window.
      </PanelHeader>
      <div className="px-4 py-3 sm:px-5">
        <WeekStrip cards={cards} today={today} />
        {items.length ? (
          <ol className="mt-3 space-y-2">
            {[...byDay].map(([day, its]) => (
              <li key={day} className="flex gap-3 text-sm">
                <span className={`w-14 shrink-0 font-mono text-xs ${day === today ? "font-semibold text-primary" : "text-muted"}`}>{day === today ? "Today" : shortDate(day)}</span>
                <ul className="min-w-0 flex-1 space-y-1">
                  {its.map((it, i) => (
                    <li key={`${it.kind}-${it.symbol ?? ""}-${i}`} className="flex flex-wrap items-center gap-1.5">
                      <Pill tone={TL_TONE[it.kind]}>{TL_WORDS[it.kind]}</Pill>
                      <span>{it.label}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted">Nothing dated in the next 45 days.</p>
        )}
        <p className="mt-3 text-xs text-muted">
          {earningsRead ? "Earnings dates from the Catalysts calendar (Nasdaq's calendar; \"estimated\" is one vendor's date)." : "Earnings dates: – (the Catalysts calendar could not be read)."} Fed dates from the Federal Reserve's calendar; CPI, jobs and PPI from the Labor Department's published schedule. OPEC meetings: – (no source this site reads carries them).
        </p>
      </div>
    </Panel>
  );
}

function RecordTable({ cells, judged }: { cells: RecordCell[]; judged: boolean }) {
  // A result column that is a dash on every row (no window has ended yet) is hidden; the panel's header says why.
  const show = { hit: !allBlank(cells, (c) => c.hit), base: !allBlank(cells, (c) => c.base), beat: !allBlank(cells, (c) => c.beatSpy), excess: !allBlank(cells, (c) => c.excess) };
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <Th hover="Which group of windows (or kind of instrument).">Group</Th>
            <Th hover="Windows written to the forward record when they opened, before any outcome.">Opened</Th>
            <Th hover="Windows that reached their scheduled end and were graded.">Ended</Th>
            {show.hit && <Th hover={`Of the ended windows, the share whose price rose by more than the ${(COST * 100).toFixed(1)}% round-trip cost from the close it opened at to the close on its end date.`}>Rose after cost</Th>}
            {show.base && <Th hover={`The usual: for the same instruments, the share of every stretch of the same length in the year before that rose by more than ${(COST * 100).toFixed(1)}%. Compare it with "Rose after cost".`}>Usually rises</Th>}
            {show.beat && <Th hover={`The share of ended windows whose return, less the ${(COST * 100).toFixed(1)}% cost, beat SPY over the same dates.`}>Beat SPY after cost</Th>}
            {show.excess && <Th hover="The average of (return − cost − SPY's return), averaged within each opening day and then across days.">Average vs SPY</Th>}
            {judged && <Th hover="The registered test's verdict for the group: filling in, too few to tell, passed, or no edge. It is judged only at 200 ended windows over 40 opening days.">Verdict</Th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {cells.map((c) => (
            <tr key={c.label}>
              <td className="py-1.5 pr-3">{c.label}</td>
              <td className="py-1.5 pr-3 font-mono">{c.opened.toLocaleString("en-US")}</td>
              <td className="py-1.5 pr-3 font-mono">{c.graded.toLocaleString("en-US")}</td>
              {show.hit && <td className="py-1.5 pr-3 font-mono">{shareWords(c.hit)}</td>}
              {show.base && <td className="py-1.5 pr-3 font-mono">{shareWords(c.base)}</td>}
              {show.beat && <td className="py-1.5 pr-3 font-mono">{shareWords(c.beatSpy)}</td>}
              {show.excess && <td className="py-1.5 pr-3 font-mono">{pctWords(c.excess, 2)}{c.tExcess != null ? <span className="text-xs text-muted"> (t {c.tExcess.toFixed(1)})</span> : null}</td>}
              {judged && <td className="py-1.5 pr-3"><Pill tone={c.status === "passed" ? "up" : c.status === "no edge" ? "down" : "muted"}>{c.status}</Pill></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecordPanel({ store }: { store: WindowsStore }) {
  const rec = store.record;
  const t = store.tally;
  const anyEnded = (rec?.tiers ?? []).some((c) => c.graded > 0);
  return (
    <Panel>
      <PanelHeader title="Has this worked so far? The page's own record">
        {!rec || !anyEnded
          ? `Not yet: no window opened under the current rule has reached its end, so there is nothing to judge. Windows are written down when they open, before any outcome, and graded at their end date (register ${store.tiersId ?? MISSING}).`
          : `Raw results so far. Nothing is judged until a group has 200 ended windows over 40 opening days (register ${store.tiersId ?? MISSING}); until then, read them as counts, not as proof.`}
      </PanelHeader>
      <div className="space-y-3 px-4 py-3 sm:px-5">
        {rec ? <RecordTable cells={rec.tiers} judged /> : <p className="text-sm text-muted">{MISSING}: the record is written by the next collector run.</p>}
        {rec && rec.kinds.length > 0 && (
          <>
            <p className="text-xs font-medium text-muted">By kind (reported, never judged)</p>
            <RecordTable cells={rec.kinds} judged={false} />
          </>
        )}
        {rec?.earlier && (
          <>
            <p className="text-xs font-medium text-muted">Windows opened before the Dec 7 change (heavy call buying counted then), kept apart</p>
            <RecordTable cells={[rec.earlier]} judged={false} />
          </>
        )}
        <p className="text-xs text-muted">
          The first record ({store.forwardId}, every window against SPY): {t.written.toLocaleString("en-US")} written · {t.graded.toLocaleString("en-US")} ended · {t.graded === 0 ? "filling in" : t.status}. Figures are read from the stored forward rows; the as-of time is the collector run at {store.at ? new Date(store.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : MISSING}.
        </p>
      </div>
    </Panel>
  );
}

function HistoryFold({ rows, evidence }: { rows: readonly HistoryRow[]; evidence: Record<string, Evidence> }) {
  if (!rows.length) return <Fold summary="Closed windows and what happened after (0)"><p className="text-muted">No window has closed yet.</p></Fold>;
  const anyGraded = rows.some((r) => r.graded);
  return (
    <Fold summary={`Closed windows and what happened after (${rows.length})`} hint="raw outcomes">
      <p className="mb-2 text-xs text-muted">Raw outcomes, from the close the window opened at to the close on its scheduled end (a window that closed early is still measured to its end). They mean nothing on their own: only the registered test above says whether the windows worked.{beforeRecordLine(rows) ? ` ${beforeRecordLine(rows)}` : ""}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <Th hover="The instrument.">Name</Th>
              <Th hover="The tested signal that opened the window.">Opened by</Th>
              <Th hover="The day the window opened and the day it closed.">Dates</Th>
              <Th hover="What closed it: its end date, the price running past or falling below the zone, the signal turning off, or its test no longer passing.">Why it closed</Th>
              {anyGraded && <Th hover="Change from the opening close to the close on the scheduled end, before cost.">Change</Th>}
              {anyGraded && <Th hover="SPY's change over the same dates.">SPY same dates</Th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={`${r.symbol}|${r.signalId}|${r.opened}`}>
                <td className="py-1.5 pr-3 font-mono">{r.symbol}</td>
                <td className="py-1.5 pr-3 text-muted">{evidence[r.signalId]?.name ?? signalDef(r.signalId)?.name ?? r.signalId}</td>
                <td className="py-1.5 pr-3 text-muted">{shortDate(r.opened)} → {shortDate(r.closedOn ?? r.endsOn)}{beforeRecord(r.opened) ? " (before the record)" : ""}</td>
                <td className="py-1.5 pr-3 text-muted">{r.closedWhy ? CLOSE_WORDS[r.closedWhy] : MISSING}</td>
                {anyGraded && <td className={`py-1.5 pr-3 font-mono ${r.r == null ? "text-muted" : r.r >= 0 ? "text-up" : "text-down"}`}>{r.graded ? pctWords(r.r, 1) : `– (ends ${shortDate(r.endsOn)})`}</td>}
                {anyGraded && <td className="py-1.5 pr-3 font-mono text-muted">{pctWords(r.spyR, 1)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Fold>
  );
}

function WhyEmpty({ store }: { store: WindowsStore | null }) {
  const off = store?.signals.filter((s) => !s.on) ?? [];
  const on = store?.signals.filter((s) => s.on) ?? [];
  return (
    <Panel>
      <PanelHeader title="Why nothing is here" />
      <div className="space-y-2 px-4 py-3 text-sm sm:px-5">
        {!store ? (
          <p className="text-muted">The collector has not worked the windows out yet. They are re-worked after each close and whenever Today's board changes.</p>
        ) : (
          <>
            <p className="text-muted">A window opens only when a signal whose registered test passed names something. Right now none of them does{on.length ? " that matches these filters" : ""}.</p>
            {on.length > 0 && <p className="text-muted">Signals that may open a window: {on.map((s) => `${s.name} (${s.named} named on the board)`).join("; ")}.</p>}
            {off.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-muted">
                {off.map((s) => (
                  <li key={s.id}>
                    {s.name}: {s.why}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

/** The page's first sentence: the plain answer across every open window. */
function Headline({ all, store }: { all: readonly Card[]; store: WindowsStore }) {
  const up = all.filter((c) => answerOf(store.evidence[c.legs[0].signalId]).lean === "up").length;
  // models6 audit F1: how many of those rest on a pass measured on today's survivors only, not yet confirmed.
  const upUnconfirmed = all.filter((c) => answerOf(store.evidence[c.legs[0].signalId]).lean === "up" && !!store.evidence[c.legs[0].signalId]?.unconfirmed).length;
  const swings = all.filter((c) => answerOf(store.evidence[c.legs[0].signalId]).lean === "swings").length;
  const ended = (store.record?.tiers ?? []).reduce((a, c) => a + c.graded, 0);
  // The shared answer line: "Up" only when an open window's test found a higher average return after costs (answerOf
  // says "up" only for a passed tier-1 test); the sentences are this page's own.
  return (
    <AnswerLine
      lean={up > 0 ? "up" : "none"}
      trust={all.length ? "passed" : "untested"}
      sentence={
        <span className="font-medium">
          {up > 0
            ? `${up} open window${up === 1 ? "" : "s"} lean${up === 1 ? "s" : ""} up: in the past, what these signals picked beat the average stock after costs${upUnconfirmed === up ? ", but only on a history of companies that still trade today (not yet confirmed with the ones that failed)" : upUnconfirmed > 0 ? ` (${upUnconfirmed} of them only on a history of companies that still trade today)` : ""}, though any single pick often did not${SWEEP_UNSURE ? ", and the test behind it does not survive the whole-register correction" : ""}.`
            : "No open window leans up right now: none of the signals naming something today has a test that found a higher average return after costs."}
        </span>
      }
      extra={
        <>
          {swings > 0 && (
            <span className="mb-1 block text-sm text-fg">
              {swings} {swings === 1 ? "is" : "are"} <span className="font-medium">bigger swings, not a direction</span>: their tests found more sharp rises than usual, but more sharp falls too, and on average they did no better than any comparable {swings === 1 ? "instrument" : "instruments"}. These flags cannot tell you whether the price goes up or down.
            </span>
          )}
          <span className="block text-sm">
            How far to trust it: every window comes from a test that passed on past data{SWEEP_UNSURE ? ", but the lean-up rules' test (2026-12-02-rule-sweep) does not survive the whole-register correction for every idea the site has tested, so those passes could be chance" : ""}. The page's own forward record has {ended ? `${ended} ended window${ended === 1 ? "" : "s"}` : "no ended windows yet"} and decides nothing until 200, so past data is all there is. Not advice: no orders, no sizes. As of the close on {shortDate(store.day)}.
          </span>
        </>
      }
      source="registered tests, re-worked after each close"
      asOf={store.day ? `the ${shortDate(store.day)} close` : null}
      day={store.day ?? null}
    />
  );
}

type View = "cards" | "list" | "timeline";

export function BuyingWindowsTab({ onOpen }: { onOpen?: OpenWindow }) {
  const { load, copyAt } = useBuyingWindowsRead();
  const store = load?.store ?? null;
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [shown, setShown] = useState(FIRST_CARDS);
  // nav2: inside a sub-tab the windows open as the list (one line each, summary first); the cards are one press away.
  // "Everything", the long view, opens on the cards as before. The reader's own choice wins either way.
  const [pickedView, setView] = useState<View | null>(null);
  const pageView = usePageView(); // called on every render: a hook never sits behind ?? or && (debugall C2)
  const view: View = pickedView ?? (pageView.all ? "cards" : "list");
  const [sort, setSort] = useState<SortBy>("tier");
  const today = store?.day ?? nyToday(Date.now());
  const all = useMemo(() => (store ? cardsOf(store.legs, store.evidence) : []), [store]);
  const prices = useCardPrices(all.slice(0, 120));
  const cards = useMemo(() => all.filter((c) => passesFilters(c, f, today, prices.get(c.symbol) ?? null)), [all, f, today, prices]);
  const sectors = useMemo(() => [...new Set(all.map((c) => c.sector ?? "Other"))].sort(), [all]);
  const counts = useMemo(() => kindCounts(all, prices), [all, prices]);
  const filtered = f.kind !== "all" || f.under10 || f.horizon !== "all" || f.sector !== "all" || f.justOpened || f.closingSoon;
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setShown(FIRST_CARDS);
  };

  return (
    <div className="space-y-4">
      <Panel tone="accent">
        <PanelHeader eyebrow="Markets" title="Buying windows: will the price go up or down?" tone="accent" as="h1">
          A window opens when a signal that passed a registered test names a stock, fund, future or coin, and stays open for as long as that test held its cases. Each one says plainly what the test supports and how far to trust it.
        </PanelHeader>
        <div className="space-y-2 px-4 py-3 sm:px-5">
          <CopyNote at={copyAt} />
          {load === undefined ? (
            <Skeleton variant="cards" rows={3} label="Loading the open buying windows" className="min-h-[20.75rem]" />
          ) : !store ? (
            <p className="text-sm text-muted">{load?.unavailable ?? "No windows are stored yet."}</p>
          ) : (
            <Headline all={all} store={store} />
          )}
        </div>
        {store && (
          <Fold summary="What changed on Dec 7: heavy call buying no longer counts" hint="and why">
            <ul className="list-disc space-y-1 pl-5 text-muted">
              {(store.changes ?? []).map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            {!store.changes && <p className="text-muted">The stored row predates the change; the next collector run applies it.</p>}
            <p className="mt-2 text-xs text-muted">The changed rule was registered as {store.tiersId ?? "2026-12-07-buying-windows-tiers-forward"} before it was used.</p>
          </Fold>
        )}
      </Panel>
      <BestPlays />

      <ViewBar />
      <Sub k="open" className="space-y-4">
      {store && all.length > 0 && (
        <Panel>
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
            <Chips<View> label="View" value={view} onChange={setView} options={[["cards", "Cards"], ["list", "List"], ["timeline", "Timeline"]]} />
            <span className="text-sm text-muted">{filtered ? `${cards.length} of ${all.length} shown` : `${all.length} open`}</span>
          </div>
          <Fold summary={filtered ? "Filters (on)" : "Filters"} hint="kind, Under $10, horizon, sector">
            <div className="space-y-2">
              <Chips
                label="Kind"
                value={f.kind}
                onChange={(v) => set("kind", v)}
                options={[["all", `All (${all.length})`], ["stock", `Stocks (${counts.stock})`], ["fund", `ETFs (${counts.fund})`], ["coin", `Coins (${counts.coin})`], ["fx", "FX (0)"], ["future", `Futures (${counts.future})`]]}
              />
              {f.kind === "fx" && <p className="text-xs text-muted">No currency signal has passed a registered test, so no FX window can open.</p>}
              <div className="flex flex-wrap items-center gap-1.5">
                <Toggle on={f.under10} onChange={(v) => set("under10", v)}>{`Under $10 (${counts.under10})`}</Toggle>
                <Chips label="Horizon" value={f.horizon} onChange={(v) => set("horizon", v)} options={[["all", "Any horizon"], ["days", "Days"], ["weeks", "Weeks"], ["months", "Months"]]} />
                <Toggle on={f.justOpened} onChange={(v) => set("justOpened", v)}>Just opened</Toggle>
                <Toggle on={f.closingSoon} onChange={(v) => set("closingSoon", v)}>Closing soon</Toggle>
                <label className="flex min-h-11 items-center gap-1.5 text-sm text-muted sm:min-h-9">
                  Sector
                  <select value={f.sector} onChange={(e) => set("sector", e.target.value)} className="rounded-md border border-border bg-bg px-2 py-1 text-sm text-fg">
                    <option value="all">All</option>
                    {sectors.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </Fold>
        </Panel>
      )}

      {store && cards.length > 0 ? (
        view === "list" ? (
          <ListView cards={cards} today={today} prices={prices} store={store} sort={sort} onSort={setSort} onOpen={onOpen} />
        ) : view === "timeline" ? (
          <TimelineView cards={cards} today={today} />
        ) : (
            <PhoneList as="div" first={5} total={Math.min(shown, cards.length)} noun="windows here" className="grid grid-cols-1 gap-4 lg:grid-cols-2" after={cards.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className="min-h-11 w-full rounded-xl border border-border text-sm text-muted hover:text-fg">
                Show {Math.min(PAGE, cards.length - shown)} more of {cards.length - shown}
              </button>
            )}>
              {cards.slice(0, shown).map((c, i) => (
                <WindowCard key={c.symbol} card={c} today={today} price={prices.get(c.symbol) ?? null} store={store} why={load?.why} first={i === 0} onOpen={onOpen} />
              ))}
            </PhoneList>
        )
      ) : load !== undefined ? (
        <WhyEmpty store={store} />
      ) : null}
      </Sub>

      {store && <Sub k="record"><RecordPanel store={store} /></Sub>}

      {store && (
        <Sub k="method">
        <Panel>
          <HistoryFold rows={store.history ?? []} evidence={store.evidence} />
          <Fold lazy summary="Every input and its test" hint="what may open a window, and what is context only">
            <p className="mb-1 font-medium">May open a window</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <Th hover="The signal on Today's board.">Signal</Th>
                    <Th hover="The plain answer its test supports.">Up or down?</Th>
                    <Th hover="Passed a registered test, tested with no edge, or untested.">How far to trust it</Th>
                    <Th hover="How long its test held each case.">How long</Th>
                    <Th hover="Whether it opens windows now, and why not if it does not.">Opens windows</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {store.signals.map((s) => {
                    const e = store.evidence[s.id];
                    const a = answerOf(e);
                    return (
                      <tr key={s.id} className="align-top">
                        <td className="py-1.5 pr-2">{s.name}{e && <span className="block text-muted" title={`Register ${e.registerId}`}>{e.verdict}{e.strength != null ? ` (weaker half t ${e.strength.toFixed(1)}, ${e.cases?.toLocaleString("en-US") ?? MISSING} cases)` : ""}</span>}</td>
                        <td className="py-1.5 pr-2">{s.on ? <span title={e ? TIER_HOVER[e.tier] : undefined}>{e ? TIER_NAME[e.tier] : MISSING}</span> : <span className="text-muted">{a.head}</span>}</td>
                        <td className="py-1.5 pr-2">{e ? <span className="text-xs" title={`${statusLabel(e)}. ${TRUST_HOVER[a.trust]}`}><TrustLine trust={windowTrust(a.trust, a.lean)} compact /></span> : <TrustPill t={a.trust} lean={a.lean} />}</td>
                        <td className="py-1.5 pr-2 text-muted">{e?.horizonWords ?? MISSING}</td>
                        <td className="py-1.5 text-muted">{s.on ? "Yes" : `No: ${s.why}`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 font-medium">Context only: never opens, ranks or moves a window up a group</p>
            <ul className="mt-1 space-y-2">
              {store.context.map((c) => {
                const t = /did not pass/.test(c.verdict) ? "no edge" : trustOf(c.verdict);
                return (
                  <li key={c.registerId + c.name}>
                    <span className="flex flex-wrap items-center gap-1.5"><span className="font-medium">{c.name}</span> <TrustPill t={t} /> <span className="text-muted">({c.registerId}: {c.verdict})</span></span>
                    {c.answer && <span className="block">{c.answer}</span>}
                    <span className="block text-muted">{c.why} {c.line}</span>
                  </li>
                );
              })}
            </ul>
          </Fold>
          <Fold summary="How windows are made">
            <ul className="list-disc space-y-1 pl-5 text-muted">
              <li>A window opens on the session a passed-test signal on Today's board names an instrument (the board keeps the first 40 of each signal's list). Its test's verdict is read through the site's test ledger every time, never typed in; a signal whose test failed (before or after its own cost), is untested or is still running can never open or rank one.</li>
              <li>It stays open for the test's own horizon (20 sessions for the Under $10 signals, 60 for the breakout rules, to the end of the next month for the monthly rules) and closes early when a close runs past the zone, falls below it (breakouts only), the signal stops naming it, or its test stops passing.</li>
              <li>Order: first the leans-up group (a higher average return after cost), then the bigger-swings group (only more sharp rises), then by how clearly the test passed (the weaker half's t). The order is not a forecast of size.</li>
              <li>Earnings inside a window are flagged on the card (untested), because prices swing wider in report weeks; none of these signals' tests left report weeks out, so a report does not close a window.</li>
              <li>Every window is written down when it opens and graded at its scheduled end: against SPY ({store.forwardId}) and, per group, against the instrument's own usual chance of rising after a {(COST * 100).toFixed(1)}% cost ({store.tiersId ?? MISSING}); each is judged at 200 ended windows over 40 opening days.</li>
            </ul>
            {store.notes.length > 0 && <p className="mt-2 text-xs text-muted">Last run: {store.notes.join("; ")}.</p>}
          </Fold>
        </Panel>
        </Sub>
      )}
    </div>
  );
}

/** The Today block: the first few open windows, compact, with a link to the tab. */
export function BuyingWindowsToday({ onGo, onOpen }: { onGo: () => void; onOpen?: OpenWindow }) {
  const load = useBuyingWindows();
  const store = load?.store ?? null;
  const all = useMemo(() => (store ? cardsOf(store.legs, store.evidence) : []), [store]);
  const top = all.slice(0, 5);
  const prices = useCardPrices(top);
  // e2e2: whether any signal has earned a place in Best plays, read the way the tab's Best plays card reads it, so
  // Today's card does not read as a best play while the tab says nothing has earned a place.
  const v = useVerdicts([...SURVIVOR_FREE_TESTS]);
  const earned = bestPlaysState(m6RegisterFdr, m6NextOpenResults, SURVIVOR_FREE_TESTS.map((id) => ({ registerId: id, verdict: v[id]?.verdict ?? "not yet run" })), m7VolMatchedResults).earned.length > 0;
  if (load === undefined) return null;
  const today = store?.day ?? "";
  return (
    <Panel>
      <PanelHeader eyebrow={windowsTodayEyebrow(earned)} title="Open buying windows" aside={<span className="text-sm text-muted">{store ? `${all.length} open${store.day ? ` · as of ${shortDate(store.day)} close` : ""}` : MISSING}</span>}>
        Each says whether its test supports "leans up" or only "bigger swings", and how far to trust it. Past results do not promise future ones.
      </PanelHeader>
      {top.length ? (() => {
        // Plain reading: the first open window read out in the three parts, as the pattern for the rows under it.
        const h0 = top[0].legs[0];
        const a0 = answerOf(store?.evidence[h0.signalId]);
        return (
          <div className="simple-only border-b border-border px-4 py-2 sm:px-5" data-testid="windows-plain">
            <p className="mb-1 text-xs text-muted">How to read a row, using the first one.</p>
            <Plain line={{ ...plainWindow({ symbol: top[0].symbol, lean: a0.lean, head: a0.head, detail: a0.detail, since: h0.opened, leftWords: timeLeftWords(today, h0.endsOn), verdictLabel: "", earned }), trust: windowTrust(a0.trust, a0.lean) }} />
          </div>
        );
      })() : null}
      {top.length ? (
        <ul className="divide-y divide-border">
          {top.map((c) => {
            const head = c.legs[0];
            const price = prices.get(c.symbol) ?? null;
            const pos = positionIn(price ?? head.last, head.zone);
            return (
              <li key={c.symbol} className="px-4 py-2 sm:px-5">
                <button type="button" onClick={() => onOpen?.(c.symbol, c.name, WATCH_KIND[c.kind], zoneOfLeg(head))} className="flex min-h-11 w-full items-center gap-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="font-mono text-sm font-semibold">{c.symbol}</span>
                    <span className="ml-2 text-xs">{answerOf(store?.evidence[head.signalId]).head}</span>
                    <span className="ml-1 text-[11px]">· <TrustLine trust={windowTrust(answerOf(store?.evidence[head.signalId]).trust, answerOf(store?.evidence[head.signalId]).lean)} compact /></span>
                    <span className="block text-xs text-muted">Open since {shortDate(head.opened)} · {timeLeftWords(today, head.endsOn)}</span>
                  </span>
                  <span className="w-24 shrink-0">
                    <ZoneBar price={price ?? head.last} zone={head.zone} compact />
                  </span>
                  <span className="w-20 shrink-0 text-right">
                    <span className="block font-mono text-sm">{money(price ?? head.last)}</span>
                    {pos && <span className="text-[11px] text-muted">{POS_WORDS[pos].replace(" of the zone", "")}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">{store ? windowsEmptyText(store) : (load?.unavailable ?? "Not worked out yet.")}</p>
      )}
      <PanelLink onClick={onGo}>All buying windows</PanelLink>
    </Panel>
  );
}
