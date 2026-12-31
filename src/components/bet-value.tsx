// The top of the Kalshi, Polymarket and Both-exchanges tabs as a decision page (owner 2026-12-08: "It's only like a
// database of bets. We need to get value. Also suggest who you should pick in each event box across kalshi and
// polymarket"). Today's opportunities first, then one card per event with, in order: money on the table (when there
// is any), the market's pick, our record at this price, the site's pick (only where a registered test passed), and the
// outcomes with both exchanges side by side and the day's price path. Every rule is in src/lib/bet-value.ts.
// Display only: nothing here places an order, sizes a stake or advises anyone; a pick is "the outcome we'd expect".
import { basisTitle, buyWords, chanceOf } from "@/lib/price-words";
import { TabLead } from "@/components/ui/tab-lead";
import { betsLead } from "@/lib/tab-leads";
import { Plain } from "@/components/plain/plain";
import { Terms } from "@/components/plain/term";
import { plainCrossGap } from "@/lib/plain/say";
import { agoWords } from "@/lib/plain/dates";
import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadValueBoard, type Failed } from "@/lib/bet-value.functions";
import type { ValueBoard } from "@/lib/bet-value.server";
import { MIN_RECORD, bandText, compareVenues, currentCard, gapCurrent, fmtCents, luckyBeats, pathTone, subjectGrid, utcStamp, worthMore, VALUE_BANDS, type EventCard, type Opportunity, type RecordCell } from "@/lib/bet-value";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { Status } from "@/components/ui/status";
import { RealCostText } from "@/components/real-cost";
import { MediaSection, ReadingChip, SentimentSection } from "@/components/bet-media-sections";
import { TestLink } from "@/components/ui/site-link";
import { FEW_SOURCES, coverageChipText, coverageWords, whenText } from "@/lib/plain/say-b";
import { betHeadline, perDollar } from "@/lib/plain/bet-line";
import { ViewChip } from "@/components/bet-outside-view";
import { SORT_WORD, VIEW_SORTS, type ViewRow, type ViewSort } from "@/lib/bet-outside/view-board";
import { OUTSIDE_VIEW_TESTS } from "@/lib/bet-outside/outside-view";
import { STANCE_MEASURED } from "@/lib/bet-media/stance";
import { ladderChip, ladderCountsLine, ladderTitle, rungLine, type Ladder } from "@/lib/outside1/ladder";
import { READING_STALE_HOURS } from "@/lib/bet-media/read";
import { RowList } from "@/components/ui/detail-drawer";
import { View, requestView, usePageView } from "@/components/ui/page-views";
import { BetFacts, BetMoodChip, BetMove } from "@/components/ui/bet-card-line";
import { ReadAt } from "@/components/ui/read-at";
import { MAX_COMPARE_AGE_MIN, legAges, notCompared, sameRead } from "@/lib/quote-age";
import { VerdictBadge, VerdictLines } from "@/components/bet-verdict";
import { RuleMark } from "@/components/bet-terms";
import { CALL_OFF_LABEL } from "@/lib/kpm177/label";
import type { CardVerdict } from "@/lib/bet-value.server";
import { useCollectorTick } from "@/lib/use-visible-poll";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket", both: "Both exchanges" };
const isFailed = (x: unknown): x is Failed => x != null && typeof x === "object" && typeof (x as Failed).failed === "string";
const pct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}%`);
const cents = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(x > 0 && (x < 0.1 || x > 0.9) ? 1 : 0)}¢`);
const cents1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(1)}¢`);
const usd = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(x >= 1e4 ? 0 : 1)}K` : `$${Math.round(x)}`);
const count = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)}K` : `${Math.round(x)}`);
const et = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(utcStamp(iso)) : NaN;
  return Number.isFinite(t) ? `${new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET` : "–";
};
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const KIND_HEAD: Record<Opportunity["kind"], { title: string; hint: string; empty: string }> = {
  "lock-in set": { title: "Sets that lock in money", hint: "the regular check's live prices, after fees", empty: "None at the last check." },
  "cross gap": { title: "Priced apart on the two exchanges", hint: "each row says whether the stored rules show one bet; after both fees, at the stored quotes; a pair is held back when a listing has no bid, has closed or did not trade in the last day, or when the gap is over 25¢ (two different bets, not one priced twice), and not compared when either price is over 45 minutes old", empty: "No pair with two recent prices pays after both fees at the stored quotes." },
  "beat the price": { title: "Price bands where our record beat the price", hint: "our own settled record, after fees; not a tested edge", empty: "No band and subject has beaten the price after fees by enough to tell, in our record so far." },
  "moved in the hour": { title: "Big moves in the last hour", hint: "5 points or more, $1K+ traded today", empty: "Nothing moved 5 points in the last hour on a busy question." },
  "closing near even": { title: "Closing within a day, split near 50/50", hint: "the market cannot call these", empty: "No busy question closing within a day is priced 40 to 60." },
};
const KINDS = Object.keys(KIND_HEAD) as Array<Opportunity["kind"]>;

const STATE_TONE: Record<string, PillTone> = { passed: "up", "did not pass": "down", "too few to tell": "muted", collecting: "accent" };
const STATE_WORD: Record<string, string> = { passed: "Passed", "did not pass": "Did not pass", "too few to tell": "Too few to tell", collecting: "Collecting" };

/** The day's price path of one outcome from the site's own stored points, with its first and last values in words. */
function Path({ points }: { points: Array<[number, number]> | undefined }) {
  if (!points || points.length < 2) return <span className="text-[11px] text-muted">{points?.length === 1 ? "one point so far" : "–"}</span>;
  const w = 72;
  const h = 20;
  const ys = points.map((p) => p[1]);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const span = Math.max(0.01, hi - lo);
  const t0 = points[0][0];
  const t1 = points[points.length - 1][0];
  const x = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * (w - 2) + 1 : w / 2);
  const y = (v: number) => h - 1 - ((v - lo) / span) * (h - 2);
  const first = ys[0];
  const last = ys[ys.length - 1];
  const text = `Price over the last day: ${cents(first)} to ${cents(last)}, ${points.length} stored points`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={text} className="block">
      <title>{text}</title>
      <polyline points={points.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ")} fill="none" stroke={{ up: "var(--color-up)", down: "var(--color-down)", flat: "var(--color-muted)" }[pathTone(first, last)]} strokeWidth={1.5} />
    </svg>
  );
}

function recordSentence(venue: string, r: { cell: RecordCell; pooled: boolean }, luck?: { read: number; beat: number; byLuck: number }): string {
  const c = r.cell;
  const where = `${VENUE[venue]}${c.subject === "All" ? "" : ` ${c.subject}`}`;
  if (c.verdict === "too few") return `Too few settled to read: ${c.n} sides priced ${bandText(c.band)} on ${where} so far.`;
  const head = `Sides priced ${bandText(c.band)} on ${where}${r.pooled ? " (every subject: too few in this one)" : ""} won ${pct(c.won)} (95%: ${pct(c.wonLo)} to ${pct(c.wonHi)}) of ${c.n.toLocaleString("en-US")} settled from ${c.questions.toLocaleString("en-US")} questions, against ${cents1(c.paid)} paid with the fee.`;
  const res = `${fmtCents(c.result)} a share after fees (95%: ${fmtCents(c.resultLo)} to ${fmtCents(c.resultHi)})`;
  return c.verdict === "beat" ? `${head} ${res}: beat the price after fees in our record. Not a tested edge${luck && luck.read ? `: ${luck.beat} of the ${luck.read} price bands read here beat the price, where about ${luck.byLuck.toFixed(1)} would by luck alone, with no correction for checking so many` : ""}.` : c.verdict === "short" ? `${head} ${res}: fell short of the price after fees.` : `${head} ${res}: too close to the price after fees to tell apart.`;
}

/**
 * uiux3 (owner 2026-12-22, a photo of one bet's panel: "We also need to improve this ui per bet"): money on the table is
 * shown at the top only from MONEY_SHOWN a pair. Both exchanges quote in whole cents, so a gap under 1¢ a pair is smaller
 * than one tick: one tick on either side erases it before both orders are in, and the stored quote can be minutes old.
 * A lock-in set from the regular check is always shown (its own check already needs $0.005 standing, and it carries the
 * Treasury-bill comparison). Smaller items stay on the card, in a fold. Display only: no figure changes.
 */
export const MONEY_SHOWN = 0.01;
export const moneyShown = (m: { kind: string; profit: number }) => m.kind === "lock-in set" || m.profit >= MONEY_SHOWN;

/** The record at this price in one line: the after-fee result, how many settled, and the reading. The full sentence is in the card's fold. */
function recordShort(r: { cell: RecordCell; pooled: boolean }): string {
  const c = r.cell;
  if (c.verdict === "too few") return `Too few settled to read (${c.n})`;
  const word = c.verdict === "beat" ? "beat the price" : c.verdict === "short" ? "fell short of the price" : "too close to the price to tell apart";
  return `${fmtCents(c.result)} a share after fees on ${c.n.toLocaleString("en-US")} settled: ${word}${r.pooled ? " (every subject)" : ""}`;
}

const TH = "px-2 py-1 text-right font-normal";
const DT = "text-[11px] font-semibold uppercase tracking-wider text-muted";

/** A card with its cross-exchange gaps on old quotes set aside (bet-value.ts currentCard). */
type ShownCard = ReturnType<typeof currentCard>;

export function Card({ callOff, card, paths, reading, onEdge, showVenue, luck, verdict, ladder, clash, starts }: { /** kpm182: what the rules hold on a call-off, where the BUY is two bets. */ callOff?: string; card: ShownCard; clash?: string[]; /** Its stated end is when the event starts. */ starts?: boolean; paths: ValueBoard["paths"]; reading: ValueBoard["readings"][string] | undefined; onEdge?: () => void; showVenue: boolean; luck?: { read: number; beat: number; byLuck: number }; verdict?: CardVerdict | null; ladder?: Ladder }) {
  const p = card.pick;
  const otherVenue = card.venue === "kalshi" ? "Polymarket" : "Kalshi";
  const anyOther = card.outcomes.some((o) => o.other);
  const money = card.money.filter(moneyShown);
  const small = card.money.filter((m) => !moneyShown(m));
  // The price with its fee is the break-even chance (bet-value.ts MarketPick.breakEven); $1 pays back 1 / that, as perDollar.
  const cost = p?.breakEven ?? null;
  // The pick's price on each exchange, with the fee and its own age; which is cheaper is said only while both are recent (kpm1).
  const there = p?.there ?? null;
  const versus = compareVenues(p, card.venue, Date.now());
  const why = versus.state === "old" ? notCompared(versus.legs, Date.now()) : versus.state === "apart" ? versus.words : null;
  // kpm5: "cheaper" is only of use when it is the same bet, so what is not confirmed about the two rules stands beside it.
  const unsure = versus.state === "cheaper" && there?.check && !there.check.same ? there.check.words : null;
  const cheaper = (venue: string) => (versus.state === "cheaper" && versus.venue === venue ? " · cheaper" : "");
  const pays = (c: number | null) => (c != null && c > 0 && c < 1 ? `$${(1 / c).toFixed(2)}` : "–");
  return (
    <article className="min-w-0 rounded-xl border border-border bg-bg">
      <header className="border-b border-border px-4 py-3">
        <p className="text-xs text-muted" suppressHydrationWarning>
          {card.subject}
          {showVenue ? ` · ${VENUE[card.venue]}` : ""}
          {card.onBoth ? ` · also on ${otherVenue}` : ""} · <span suppressHydrationWarning>{lower(whenText({ venue: card.venue, key: card.eventId, closesAt: card.closesAt, now: Date.now(), title: card.title, starts }))}</span> · {usd(card.dollarsDay)} traded today{card.openInterest != null ? ` · ${count(card.openInterest)} open interest` : ""}
        </p>
        <h3 className="mt-0.5 text-base font-semibold leading-snug">
          {card.url ? (
            <a href={card.url} target="_blank" rel="noreferrer" className="row-title hover:text-primary hover:underline">
              <span>{card.title} <span aria-hidden="true" className="text-xs text-muted">↗</span></span>
            </a>
          ) : (
            card.title
          )}
        </h3>
        {verdict ? (
          // bets5: the question's verdict, large and coloured, with its reason and tested record.
          // uiux8: on a phone the badge ("LEANS NO · not a proven edge", about 245 px) left its reason a 70 px column
          // beside it, one word a line down a whole screen (live key shot kalshi-bet-panel@phone); the reason goes under it there.
          <div className="mt-1.5 flex flex-col items-start gap-1 sm:flex-row sm:gap-2">
            <VerdictBadge verdict={verdict} className="text-base" />
            <VerdictLines verdict={verdict} venue={card.venue} outcome={verdict.outcome} className="min-w-0 sm:flex-1 sm:pt-0.5" />
          </div>
        ) : null}
        {callOff ? <p className="mt-1 text-sm"><span className="font-medium">{CALL_OFF_LABEL}:</span> {callOff}</p> : null}
        {/* uiux3: the summary. The question's answer in four cells, then one "no edge" line; sentences live in the fold below. */}
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
          <div className="min-w-0">
            <dt className={DT}>1 · Market's pick</dt>
            {p ? (
              <dd className="mt-0.5">
                <span className="font-semibold">{p.label}</span> <span className="font-mono">{pct(p.chance)}</span>
                {p.line && <span className="block truncate text-[12px] text-muted" title={p.line}>on "{p.line}"</span>}
              </dd>
            ) : (
              <dd className="mt-0.5 text-[13px] text-muted">{card.partial ? card.partial.line : "No price for any outcome right now."}</dd>
            )}
          </div>
          <div className="min-w-0">
            <dt className={DT}>{versus.state === "old" || versus.state === "apart" ? "Cost after fees" : "Cheapest after fees"}</dt>
            <dd className="mt-0.5" suppressHydrationWarning>
              {p && cost != null ? (
                <>
                  <span className="font-mono">{cents1(versus.state === "cheaper" ? versus.cost : cost)}</span> <span className="text-[12px] text-muted">{versus.state === "same" ? "on both" : `on ${VENUE[versus.state === "cheaper" ? versus.venue : card.venue]}`}</span>
                  {why ? <span className="block text-[12px] text-muted" data-not-compared="">{why}</span> : null}
                  {unsure ? <span className="block text-[12px] text-warn" data-pair-unsure="">{unsure}</span> : null}
                </>
              ) : (
                <span className="text-[13px] text-muted">{p ? "Nobody is selling it right now" : "–"}</span>
              )}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className={DT}>2 · Our record at this price</dt>
            <dd className={`mt-0.5 text-[13px] ${card.record?.cell.verdict === "beat" ? "text-up" : card.record?.cell.verdict === "short" ? "text-down" : ""}`}>
              {card.record ? recordShort(card.record) : p ? "No settled bets priced like this yet" : "–"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className={DT}>3 · Site's pick</dt>
            <dd className="mt-0.5 text-[13px]">
              {card.site.state === "pick" ? (
                <>
                  <span className="font-semibold text-up">{card.site.label}</span>: {fmtCents(card.site.edge)} a share after fees in its test (<TestLink id={card.site.testId}>passed</TestLink>)
                </>
              ) : card.site.state === "model" ? (
                <>
                  {card.site.note} (<TestLink id={card.site.testId}>its test</TestLink>)
                </>
              ) : (
                "None"
              )}
            </dd>
          </div>
        </dl>
        {card.site.state !== "pick" && (
          <p className="mt-2 rounded-md bg-surface-2 px-2 py-1 text-[13px]">
            <span className="font-medium">No edge:</span> no test here beat the market on this kind of question, so its price is the best estimate.{" "}
            {onEdge && (
              <button type="button" onClick={onEdge} className="inline min-h-0 text-primary hover:underline">
                Do we have an edge?
              </button>
            )}
          </p>
        )}
        {/* kpm5: what pays is the rule, not the name; said in full here. */}
        {clash?.length ? (
          <div className="mt-2 text-[13px] text-warn" data-rule-clash="">
            {clash.slice(0, 3).map((w) => <p key={w}>{w}</p>)}
            {clash.length > 3 ? <p>{clash.length - 3} more of its outcomes differ from their rule; open the market to read each.</p> : null}
          </div>
        ) : null}
        {ladder ? (
          <LadderRow ladder={ladder} />
        ) : reading?.view ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <ViewChip view={reading.view} />
          </p>
        ) : null}
      </header>
      {money.length > 0 && (
        <div className={`border-b border-border px-4 py-2 text-sm ${money.some(worthMore) ? "bg-up/10" : "bg-surface-2"}`}>
          {/* kpm1: green only when something here earns more than the same money in Treasury bills (or that is not known). */}
          <p className={`text-xs font-semibold uppercase tracking-wider ${money.some(worthMore) ? "text-up" : "text-muted"}`}>{money.some(worthMore) ? "Money on the table" : money.every((m) => m.unsure) ? "Under $1 together, not confirmed as one bet" : "Pays, but less than Treasury bills"}</p>
          <ul className="mt-1 space-y-1">
            {money.slice(0, 3).map((m, i) => (
              <li key={`${m.kind}-${i}`} suppressHydrationWarning>
                {m.text}.{" "}
                <span className="text-xs text-muted">
                  {m.kind === "lock-in set" ? `Checked ${et(m.checkedAt)}` : `Stored ${et(m.checkedAt)}`}; may be gone; sizes may be small.
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-3 px-4 py-3 text-sm">
        {p && cost != null && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-[24rem] text-left text-[13px] tabular-nums">
              <caption className="px-4 pb-1 text-left text-xs text-muted">{p.label}{p.line ? ` on "${p.line}"` : ""}, one share{versus.state === "apart" ? "; the two exchanges list different bets" : "; read both exchanges' rules before comparing"}.</caption>
              <thead className="text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-1 font-normal">Exchange</th>
                  <th scope="col" className={TH}>Price</th>
                  <th scope="col" className={TH}>Fee</th>
                  <th scope="col" className={TH}>With fee</th>
                  <th scope="col" className={TH}>Price read</th>
                  <th scope="col" className="px-4 py-1 text-right font-normal" title="What $1 on it pays back if it is right; nothing if it is wrong.">$1 pays back</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                <tr className="border-t border-border">
                  <th scope="row" className="px-4 py-1 text-left font-sans font-normal">{VENUE[card.venue]}{cheaper(card.venue)}</th>
                  <td className="px-2 py-1 text-right">{cents1(p.ask)}</td>
                  <td className="px-2 py-1 text-right">{cents1(p.fee)}</td>
                  <td className="px-2 py-1 text-right">{cents1(cost)}</td>
                  <td className="px-2 py-1 text-right font-sans"><ReadAt at={p.seenAt ?? null} every="30 min" /></td>
                  <td className="px-4 py-1 text-right">{pays(cost)}</td>
                </tr>
                {there && (
                  <tr className="border-t border-border">
                    <th scope="row" className="px-4 py-1 text-left font-sans font-normal">{otherVenue}{cheaper(there.venue)}</th>
                    <td className="px-2 py-1 text-right">{cents1(there.ask)}</td>
                    <td className="px-2 py-1 text-right">{cents1(there.fee)}</td>
                    <td className="px-2 py-1 text-right">{cents1(there.cost)}</td>
                    <td className="px-2 py-1 text-right font-sans"><ReadAt at={there.seenAt} every="30 min" /></td>
                    <td className="px-4 py-1 text-right">{pays(there.cost)}</td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="px-4 text-[12px] text-muted" suppressHydrationWarning>
              {p.real ? <><RealCostText cost={p.real} lead={`On ${VENUE[card.venue]} it really costs `} />{there?.real ? <>; <RealCostText cost={there.real} lead={`on ${otherVenue}, `} /></> : null}. </> : null}
              Bought on {VENUE[card.venue]} it pays only if its true chance is above {pct(p.breakEven)}{there ? `; on ${otherVenue}, above ${pct(there.cost)}` : ""}.{why ? ` ${why}` : ""}
            </p>
          </div>
        )}
        <MediaSection media={reading?.media} focusId={reading?.view?.outcomeId} />
        <SentimentSection reading={reading} venue={card.venue} />
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-[22rem] text-left text-[13px] tabular-nums">
            <caption className="sr-only">Outcomes of {card.title}</caption>
            <thead className="text-xs text-muted">
              <tr>
                <th className="px-4 py-1 font-normal">{card.exclusive ? "Outcome (one wins)" : "Line"}</th>
                <th className="px-2 py-1 text-right font-normal">{VENUE[card.venue]}</th>
                {anyOther && <th className="px-2 py-1 text-right font-normal">{otherVenue}</th>}
                <th className="px-2 py-1 font-normal">Last day</th>
                <th className="px-4 py-1 text-right font-normal">24h</th>
              </tr>
            </thead>
            <tbody>
              {card.outcomes.map((o) => (
                <tr key={o.id} className="border-t border-border align-middle">
                  <td className="max-w-[12rem] truncate px-4 py-1" title={o.label}>{o.label}</td>
                  <td className="px-2 py-1 text-right font-mono" title={`${basisTitle(o)} ${o.id ? `Now: ${buyWords(o.bid, o.ask)}.` : ""}`.trim()}>{chanceOf(o.price)}{sameRead(o.seenAt, card.seenAt) ? null : <ReadAt at={o.seenAt ?? null} every="30 min" className="block font-sans" />}</td>
                  {anyOther && <td className="px-2 py-1 text-right font-mono" title={o.other ? `${buyWords(o.other.bid, o.other.ask)}; both sides after fees ${o.other.afterFees == null ? "–" : fmtCents(o.other.afterFees)} a pair` : "Not on the other exchange"}>{o.other ? chanceOf(o.other.price) : "–"}{o.other && !sameRead(o.other.seenAt, card.seenAt) ? <ReadAt at={o.other.seenAt} every="30 min" className="block font-sans" /> : null}</td>}
                  <td className="px-2 py-1">{o.id ? <Path points={paths[`${card.venue}|${o.id}`]} /> : null}</td>
                  <td className="px-4 py-1 text-right"><BetMove venue={card.venue} change={o.changeDay} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {card.outcomeCount > card.outcomes.length && <p className="text-xs text-muted">The top {card.outcomes.length} of {card.outcomeCount} {card.exclusive ? "outcomes" : "lines"}; the full list is under "Every open question".</p>}
        <Fold summary="The card in full sentences" hint="the record, the price and the caveats" className="-mx-4">
          <div className="space-y-1.5 text-[13px]" suppressHydrationWarning>
            {p && betHeadline(p, { exclusive: card.exclusive, when: lower(whenText({ venue: card.venue, key: card.eventId, closesAt: card.closesAt, now: Date.now(), title: card.title, starts })) }) ? <p>{betHeadline(p, { exclusive: card.exclusive, when: lower(whenText({ venue: card.venue, key: card.eventId, closesAt: card.closesAt, now: Date.now(), title: card.title, starts })) })}</p> : null}
            {p && <p className="text-muted">The market's own favourite, not an edge: buying the favourite has not beaten the price after costs in any test here (edge ledger, 2026-12-08).</p>}
            {p && p.breakEven != null && (
              <p>
                Costs {cents1(p.ask)} plus a {cents1(p.fee)} fee on {VENUE[card.venue]}: it pays only if its true chance is above {pct(p.breakEven)}. {perDollar(p.ask, p.fee) ?? ""}
                {there ? (why ? ` ${why}` : versus.state === "cheaper" && versus.venue !== card.venue ? ` Cheaper on ${otherVenue}: ${cents1(there.cost)} with its fee; read both exchanges' rules first.` : ` ${otherVenue} asks ${cents1(there.cost)} with its fee, ${versus.state === "same" ? "the same as" : "more than"} here.`) : ""}
              </p>
            )}
            <p>Our record at this price: {card.record ? recordSentence(card.venue, card.record, luck) : p ? "No settled bets priced like this in our record yet." : "–"}</p>
            {card.site.state === "pick" && <p>Site's pick: {card.site.label} is the outcome we'd expect, {fmtCents(card.site.edge)} a share after fees in its registered test ({card.site.note}).</p>}
            {small.length > 0 && (
              <div>
                <p className="font-medium">Under 1¢ a pair after fees (smaller than one price tick, so not shown at the top)</p>
                <ul className="space-y-0.5 text-muted">
                  {small.slice(0, 3).map((m, i) => (
                    <li key={`${m.kind}-${i}`}>{m.text}. Stored {et(m.checkedAt)}; may be gone; sizes may be small.</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Fold>
        <p className="text-[11px] text-muted" suppressHydrationWarning>{p ? `${p.label}'s stored quote` : "Oldest stored quote listed here"}: {et(card.seenAt)}; a price read at another time says so under it. Prices are the chance in cents; 24h is the day's move in points.</p>
      </div>
    </article>
  );
}

/**
 * One event as a single line (nav2, 2026-12-08): the question, the market's pick and its chance, the pick's move over
 * the day, and chips for what the full card leads with (money on the table, a site pick, the reading). Every figure
 * is the card's own; pressing the line opens the whole card.
 */
/** The board's outside-view columns for one event, from its stored row: the figures the board sorts and filters by. */
// uiux7 (owner 2026-12-13: "make it enterprise grade"): the event list is one aligned table from lg up: every row puts
// its outside view, media count, the market's pick, its chance and its day move in the same column, under one header
// row (EventHead) whose buttons sort where the board can sort. Below lg a row is the title, its facts line and the
// pick on the right, as before. Figures and words are unchanged; only where they sit.
export const EVENT_GRID = "lg:grid lg:grid-cols-[minmax(0,1fr)_9rem_6.5rem_minmax(5rem,10rem)_3.5rem_3rem] lg:items-center lg:gap-3";

/** The outside-evidence summary sentence. uiux7 C: drawn under the five figures from 640 px; on a phone it sits inside
 * the "How the outside columns are made" fold, so the first event is not a screen down. Same words in both places. */
function ViewSummaryLine({ vs, lc, className = "" }: { vs: NonNullable<ValueBoard["viewSummary"]>; lc?: ValueBoard["ladderCounts"]; className?: string }) {
  return (
    <p className={`text-[12px] text-muted ${className}`} suppressHydrationWarning>
                  {lc ? `${ladderCountsLine(lc)} ` : ""}
                  {vs.line}
                  {!lc && vs.meanGap != null ? ` The average gap where there is an outside view is ${(vs.meanGap * 100).toFixed(1)} points.` : ""}
                  {vs.at ? ` Stored ${et(vs.at)}${Date.now() - Date.parse(vs.at) > READING_STALE_HOURS * 3600_000 ? ` (stale: ${Math.round((Date.now() - Date.parse(vs.at)) / 3600_000)} hours old; the bets run normally rewrites it every half hour)` : ""}.` : ""}
                  {lc ? null : <> Every gap is untested (test <span className="font-mono">{OUTSIDE_VIEW_TESTS.forward}</span>); none is a pick.</>}
                </p>
  );
}

/** outside1: the gap in points when the best view's record passes; else the word "context", muted. */
function LadderGap({ ladder }: { ladder: Ladder }) {
  if (ladder.gap == null) return <span className="text-muted"> · context</span>;
  const g = Math.round(ladder.gap * 100);
  return <span className="text-primary"> · {g > 0 ? "+" : g < 0 ? "−" : ""}{Math.abs(g)} pts</span>;
}

/** outside1: the board's outside-view column from the ladder: the best view's figure and short source, the rest on hover. */
function LadderCell({ ladder }: { ladder: Ladder }) {
  const b = ladder.best;
  if (!b) return <span className="text-[11px] text-muted" title={ladderTitle(ladder)}>{ladder.none ?? "no outside evidence"}</span>;
  return (
    <span className={`block truncate whitespace-nowrap text-[12px] tabular-nums ${ladder.gap != null ? "text-fg" : "text-muted"}`} title={ladderTitle(ladder)}>
      {ladderChip(ladder)}
      <LadderGap ladder={ladder} />
    </span>
  );
}

/** outside1: one row under the panel's four-cell summary: the best outside view, and every view in a fold. */
function LadderRow({ ladder }: { ladder: Ladder }) {
  return (
    <details className="mt-1.5 text-[13px]">
      <summary className="cursor-pointer list-none">
        <span className={DT}>Outside view</span> <span className={ladder.best && ladder.gap != null ? "" : "text-muted"}>{ladder.best ? ladderChip(ladder) : ladder.none ?? "no outside evidence"}</span>
        {ladder.best ? <LadderGap ladder={ladder} /> : null}
        {ladder.disagree ? <span className="text-[12px] text-muted"> · views disagree</span> : null}
        {ladder.rungs.length ? <span className="text-[12px] text-primary"> · {ladder.rungs.length === 1 ? "how it is made" : `all ${ladder.rungs.length} views`}</span> : null}
      </summary>
      {ladder.rungs.length ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-muted">
          {ladder.rungs.map((r) => (
            <li key={r.id}>{rungLine(r)}</li>
          ))}
          {ladder.disagree ? <li>{ladder.disagree}</li> : null}
        </ul>
      ) : null}
    </details>
  );
}

function OutsideCell({ row, ladder }: { row: ViewRow | undefined; ladder?: Ladder }) {
  if (ladder) return <LadderCell ladder={ladder} />;
  if (!row) return <span className="text-[11px] text-muted" title="No other venue or stored forecast prices this question, no related question was found elsewhere, and no matched story is stored.">no outside evidence</span>;
  const has = row.chance != null && row.sources > 0;
  const gap = row.gap == null ? null : Math.round(row.gap * 100);
  if (has)
    return (
      <span className={`whitespace-nowrap font-mono tabular-nums ${row.beyond ? "text-primary" : "text-fg"}`} title={`Outside view of "${row.label}": ${Math.round((row.chance ?? 0) * 100)}% from ${row.sources} ${row.sources === 1 ? "source" : "sources"} against the market's ${row.market == null ? "–" : `${Math.round(row.market * 100)}%`}; cost to act ${row.cost == null ? "–" : `${(row.cost * 100).toFixed(1)} points`}${row.spread != null ? `; sources ${(row.spread * 100).toFixed(1)} points apart` : ""}. ${row.beyond ? "The gap is larger than fees and spread." : "The gap is within fees or the sources' spread."} Untested (${OUTSIDE_VIEW_TESTS.forward}).`}>
        {Math.round((row.chance ?? 0) * 100)}%<span className="text-[11px] text-muted"> · {gap == null ? "–" : `${gap > 0 ? "+" : gap < 0 ? "−" : ""}${Math.abs(gap)}`} · {row.sources} src</span>
      </span>
    );
  if (row.proxies > 0) return <span className="text-[11px] text-muted" title="Only a related question elsewhere (a proxy): shown on the card, never counted as an outside view.">proxy only</span>;
  return <span className="text-muted">–</span>;
}

function MediaCell({ row }: { row: ViewRow | undefined }) {
  if (!row || !(row.coverage7 > 0)) return <span className="text-muted">–</span>;
  return (
    <span className="whitespace-nowrap font-mono text-[12px] tabular-nums text-muted" title={`${row.coverage7} matched ${row.coverage7 === 1 ? "story" : "stories"} in 7 days. Stance toward "${row.label}", one outlet counted at most twice: ${row.stanceYes} support yes, ${row.stanceNo} support no, ${row.stanceNeutral} neutral (${row.stanceWord}).`}>
      {row.stanceYes}y/{row.stanceNo}n · {row.coverage7}
    </span>
  );
}

/** The header row of the event table (lg and up). A column the board can order by is a pressed/unpressed button. */

/**
 * The crowd's record by subject and price band, as one table (betsnext stage D): how often sides priced in each band
 * came true in our own graded record, beside what they cost with the fee, with the 95% interval and the count. It is the
 * same record each card quotes; the registered forward test of these cells (favourite-longshot bands) is what could
 * ever call one a tested edge, and its state is printed under the table.
 */
function SubjectRecord({ cells, venue, test }: { cells: readonly RecordCell[]; venue: string; test?: { id: string; state: string; line: string } }) {
  const rows = subjectGrid(cells, venue);
  if (!rows.length) return null;
  const pct0 = (x: number) => `${Math.round(x * 100)}%`;
  const tone = (c: RecordCell) => (c.verdict === "beat" ? "text-up" : c.verdict === "short" ? "text-down" : c.verdict === "too few" ? "text-muted" : "text-fg");
  return (
    <Fold inset summary="Our record by subject and price" hint={`${rows.length} rows; descriptive, not a tested edge`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th scope="col" className="sticky left-0 bg-surface px-2 py-1 font-medium">Exchange and subject</th>
              {VALUE_BANDS.map((_, i) => <th key={i} scope="col" className="px-2 py-1 text-right font-medium">Priced {bandText(i)}</th>)}
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((r) => (
              <tr key={`${r.venue}|${r.subject}`} className="border-t border-border">
                <th scope="row" className="sticky left-0 bg-surface px-2 py-1 text-left font-sans font-normal">{VENUE[r.venue] ?? r.venue} {r.subject === "All" ? "(every subject)" : r.subject}</th>
                {r.cells.map((c, i) => (
                  <td key={i} className={`px-2 py-1 text-right ${c ? tone(c) : "text-muted"}`} title={c ? `${c.n} sides from ${c.questions} questions; won ${pct0(c.won)} (95%: ${pct0(c.wonLo)} to ${pct0(c.wonHi)}); paid ${(c.paid * 100).toFixed(1)}¢ with the fee` : "none settled"}>
                    {c ? (c.verdict === "too few" ? `${c.n} sides` : `${pct0(c.won)} vs ${Math.round(c.paid * 100)}¢ · ${c.n}`) : "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        Each cell: how often sides priced in the band came true, against what they cost with the fee, and how many settled sides that is (both sides of each bet: Yes at its ask, No at one dollar less the bid; one question counts as one draw in the interval). Green: the 95% interval of the result sits above zero after fees; red: below; under {MIN_RECORD} sides it is only counted. With this many cells some will look off by luck alone. {test ? `The registered test of these cells (${test.id}): ${test.state}. ${test.line}` : ""}
      </p>
    </Fold>
  );
}

export function EventHead({ sort, onSort }: { sort: ViewSort; onSort: (s: ViewSort) => void }) {
  const head = (label: string, by: ViewSort | null, align: "left" | "right" = "left") => {
    const on = by != null && sort === by;
    const cls = `block w-full truncate ${align === "right" ? "text-right" : "text-left"}`;
    return (
      <span className="min-w-0">
        {by == null ? (
          <span className={cls}>{label}</span>
        ) : (
          <button type="button" aria-pressed={on} onClick={() => onSort(on && by !== "default" ? "default" : by)} title={`Order: ${SORT_WORD[by]}`} className={`${cls} rounded-sm hover:text-fg ${on ? "text-fg" : ""}`}>
            {label}
            {on && by !== "default" ? <span aria-hidden="true"> ▼</span> : null}
          </button>
        )}
      </span>
    );
  };
  return (
    <div role="group" aria-label="Columns; a button orders the events by it" className={`hidden border-b border-border px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-muted ${EVENT_GRID} lg:pr-[calc(0.75rem+15px+0.75rem)]`}>
      {head("Event", "default")}
      {head("Outside view", "outside", "right")}
      {head("Media", "coverage", "right")}
      {head("Market's pick", null)}
      {head("Chance", null, "right")}
      {head("Day", null, "right")}
    </div>
  );
}

/** betsmedia4: the board's coverage column: good stories about the question in its window, in the summary's buckets. */
function CoverageChip({ media: m }: { media: ValueBoard["readings"][string]["media"] }) {
  const n = m.state === "coverage" ? (m.nWindow ?? m.n14) : 0;
  return (
    <span className={`shrink-0 rounded-full border px-1.5 text-[11px] ${n < FEW_SOURCES ? "border-border text-muted" : "border-primary/40 text-fg"}`} title={coverageWords({ n, days: m.windowDays ?? 14, newest: m.newest ?? null, nowMs: Date.now() })}>
      {coverageChipText(n)}
    </span>
  );
}

function EventLine({ card, reading, row, showVenue, verdict, ladder, clash, starts }: { card: ShownCard; clash?: string[]; /** Its stated end is when the event starts. */ starts?: boolean; reading: ValueBoard["readings"][string] | undefined; row?: ViewRow; showVenue: boolean; verdict?: CardVerdict | null; ladder?: Ladder }) {
  const p = card.pick;
  const move = p ? card.outcomes.find((o) => o.label === p.label)?.changeDay : null;
  return (
    <span className={`flex min-w-0 items-center gap-3 ${EVENT_GRID}`}>
      <span className="min-w-0 flex-1">
        {/* bets5: the question's verdict leads its line, inside the event column so the list's columns keep their places. */}
        <span className="flex min-w-0 items-center gap-2">
          <VerdictBadge verdict={verdict} className="shrink-0" />
          <span className="block min-w-0 truncate font-medium text-fg" title={card.title}>{card.title}</span>
        </span>
        {/* One card layout (betsnext2): when, traded in 24h, exchange and the price's age in the same words as the
           question list and the board; this list's chips follow. */}
        <BetFacts
          className="text-xs"
          venue={card.venue}
          eventKey={card.eventId}
          title={card.title}
          starts={starts}
          closesAt={card.closesAt}
          dollarsDay={card.dollarsDay}
          showVenue={showVenue}
          readAt={card.seenAt}
          lead={card.subject}
          extra={
            <>
              {card.money.length > 0 && !card.money.some(worthMore) && !card.money.every((m) => m.unsure) && <span className="shrink-0 rounded-full border border-border px-1.5 text-[11px] font-medium text-muted" data-under-bills="" title="A set of bets on this event pays more than it costs, but the same money would earn more in Treasury bills by the time it pays.">pays less than Treasury bills</span>}
              {card.money.some(worthMore) && <span className="shrink-0 rounded-full border border-up/50 px-1.5 text-[11px] font-medium text-up" title="A set of bets on this event paid more than it cost at the last check; open the card for the figures."><span aria-hidden="true">● </span>money on the table</span>}
              {/* kpm1: a gap left out for its quotes' age says so, with both ages, so it does not read as "no difference". */}
              {card.money.length === 0 && card.aged[0]?.legs ? <span data-not-compared="" title="A gap between the two exchanges showed at the stored prices, but one of them is too old to act on.">{notCompared(card.aged[0].legs, Date.now())}</span> : null}
              {card.site.state === "pick" && <span className="shrink-0 rounded-full border border-up/50 px-1.5 text-[11px] font-medium text-up" title="A registered test passed for this kind of question; open the card for the pick and its test.">site pick</span>}
              <RuleMark clash={clash} />
              {reading && <CoverageChip media={reading.media} />}
              {reading?.media.mood ? <BetMoodChip mood={{ word: reading.media.mood.word, n: reading.media.mood.n, label: reading.media.mood.label }} /> : null}
              {reading && <span className="hidden shrink-0 min-[1700px]:inline"><ReadingChip reading={reading} /></span>}
            </>
          }
        />
        <VerdictLines verdict={verdict} venue={card.venue} outcome={verdict?.outcome} />
      </span>
      <span className="hidden min-w-0 text-right text-[13px] lg:block"><OutsideCell row={row} ladder={ladder} /></span>
      <span className="hidden min-w-0 text-right lg:block"><MediaCell row={row} /></span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-baseline sm:gap-2 lg:contents">
        {p ? (
          <>
            <span className="max-w-[9rem] truncate text-fg sm:max-w-[11rem] lg:max-w-none" title="The market's pick: the outcome the price puts first. Not an edge.">{p.label}</span>
            <span className="text-right font-mono tabular-nums text-fg" title="The market's pick: the outcome the price puts first. Not an edge.">{pct(p.chance)}</span>
          </>
        ) : (
          <>
            <span className="whitespace-nowrap text-muted" title={card.partial?.line || undefined}>{card.partial ? "partial list" : "no price"}</span>
            <span className="hidden lg:block" />
          </>
        )}
        <BetMove className="w-9 text-right text-xs sm:text-[13px] lg:w-auto" venue={card.venue} change={move} />
      </span>
    </span>
  );
}

/** kpm1: gaps left out because a price is too old: how many, and each of the widest with both ages. */
function AgedGaps({ aged }: { aged: { n: number; top: Opportunity[] } }) {
  if (!aged.n) return null;
  const now = Date.now();
  return (
    <div className="border-t border-border px-3 py-2 text-xs text-muted sm:px-4" data-not-compared="" suppressHydrationWarning>
      <p>{aged.n} more {aged.n === 1 ? "pair" : "pairs"} showed a gap but {aged.n === 1 ? "is" : "are"} not compared, because a price is over {MAX_COMPARE_AGE_MIN} minutes old{aged.n > aged.top.length ? "; the widest" : ""}:</p>
      <ul className="mt-0.5 space-y-0.5">
        {aged.top.map((o) => (
          <li key={o.title}>{o.title}: {o.legs ? legAges(o.legs, now) : "the prices' ages are not known"}.</li>
        ))}
      </ul>
    </div>
  );
}

function OpportunityList({ kind, items, aged }: { kind: Opportunity["kind"]; items: Opportunity[]; aged?: { n: number; top: Opportunity[] } }) {
  const head = KIND_HEAD[kind];
  return (
    <div className="min-w-0 rounded-xl border border-border">
      <p className="border-b border-border px-3 py-2 sm:px-4">
        <span className="text-sm font-semibold">{head.title}</span> <span className="text-xs text-muted">· {head.hint}</span>
      </p>
      {/* Plain reading: the first price gap read out in the three parts (Simple). The rows below are unchanged. */}
      {kind === "cross gap" && items[0] && (
        <div className="simple-only border-b border-border px-3 py-2 sm:px-4" data-testid="cross-gap-plain">
          <p className="mb-1 text-xs text-muted">How to read a row, using the first one.</p>
          <Plain compact line={plainCrossGap({ cents: items[0].value * 100, sameRules: null, ageWords: items[0].at ? agoWords(Date.parse(items[0].at), Date.now()) : null })} />
        </div>
      )}
      {items.length ? (
        <ul className="divide-y divide-border">
          {items.map((o, i) => (
            <li key={`${kind}-${i}`} className="px-3 py-2 text-sm sm:px-4">
              <span className="block leading-snug">
                {o.url ? (
                  <a href={o.url} target="_blank" rel="noreferrer" className="row-title hover:text-primary hover:underline">
                    {o.title}
                  </a>
                ) : (
                  o.title
                )}
              </span>
              <span className="mt-0.5 block text-xs text-muted" suppressHydrationWarning>
                {o.venue !== "both" ? `${VENUE[o.venue] ?? o.venue} · ` : ""}
                <Terms text={o.detail} only={["lock-in", "points", "cents-price"]} />
                {o.legs?.length ? ` · ${legAges(o.legs, Date.now())}` : ""}
                {o.at && !o.legs && kind !== "beat the price" ? ` · ${kind === "closing near even" ? "closes" : kind === "lock-in set" ? "checked" : "stored"} ${et(o.at)}` : ""}
                {o.readAt ? ` · price read ${agoWords(Date.parse(o.readAt), Date.now())}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted">{head.empty}</p>
      )}
      {aged ? <AgedGaps aged={aged} /> : null}
    </div>
  );
}

/**
 * The decision page: today's opportunities and one card per event. Reads the database only; a page view never asks
 * either exchange anything.
 */
export function BetValuePage({ venue, onOpenTests, eventsExtra }: { venue: "kalshi" | "polymarket" | "both"; onOpenTests?: () => void; /** bets4: drawn at the foot of the Events sub-tab (the Bets tab's coverage mood board), so it mounts with it. */ eventsExtra?: ReactNode }) {
  const read = useServerFn(loadValueBoard);
  const [subject, setSubject] = useState("");
  const [offset, setOffset] = useState(0);
  // The outside-view columns (betsmedia3): board order and the three evidence filters, all off by default.
  const [sort, setSort] = useState<ViewSort>("default");
  const [hasView, setHasView] = useState(false);
  const [hasMedia, setHasMedia] = useState(false);
  // betsmedia4: the coverage filter ("" all, "few" fewer than three good stories, "enough" three or more).
  const [coverage, setCoverage] = useState<"" | "few" | "enough">("");
  const [beyond, setBeyond] = useState(false);
  const [betsOnly, setBetsOnly] = useState(false);
  const [board, setBoard] = useState<ValueBoard | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // fresh1: re-read after each collector run while shown, so the stored quotes and the edge after fees worked out from
  // them (bet-value.ts / bets-board.ts, on the server) are the latest stored ones, not the ones of the page load.
  const tick = useCollectorTick(`bet-value:${venue}`);
  useEffect(() => {
    let live = true;
    setBusy(true);
    const data = { venue, subject, offset, sort, hasView, hasMedia, beyond, coverage, bets: betsOnly };
    // tabs16: the plain board comes from the kept copy at once; when that copy is older than the stored list, it is
    // shown first and the full read fills in after, so the page never sits on its loading line.
    read({ data })
      .then(async (b) => {
        if (!live) return;
        if (isFailed(b)) {
          setFailed(b.failed);
          return;
        }
        setBoard(b);
        setFailed(null);
        if (!b.kept?.stale) return;
        const f = await read({ data: { ...data, fresh: true } }).catch(() => null);
        if (live && f && !isFailed(f)) setBoard(f);
      })
      .catch(() => live && setFailed("The event cards could not be read just now."))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [read, venue, subject, offset, sort, hasView, hasMedia, beyond, coverage, betsOnly, attempt, tick]);
  const name = VENUE[venue];
  const onEdge = onOpenTests
    ? () => {
        onOpenTests();
        // tabs11: the edge table is Proof › Tests' own sub-tab now; open it there, then bring it into view.
        requestView("report", "edge");
        window.setTimeout(() => document.getElementById("pm-edge")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
      }
    : undefined;
  const chip = (on: boolean) => `min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm ${on ? "border-primary bg-primary/15 text-fg" : "border-border text-muted hover:text-fg"}`;
  // kpm1: asked again as the page is drawn, since a kept board's quotes go on ageing: a gap on an old price is said, not listed.
  const nowMs = Date.now();
  const opps = (board?.opportunities ?? []).filter((o) => gapCurrent(o, nowMs));
  const lapsed = (board?.opportunities ?? []).filter((o) => !gapCurrent(o, nowMs));
  const agedGaps = { n: (board?.agedGaps?.n ?? 0) + lapsed.length, top: [...lapsed, ...(board?.agedGaps?.top ?? [])].sort((a, b) => b.value - a.value).slice(0, 3) };
  const byKind = (k: Opportunity["kind"]) => opps.filter((o) => o.kind === k);
  const cards = (board?.cards ?? []).map((c) => currentCard(c, nowMs));
  const allN = board?.subjects.reduce((s, c) => s + c.n, 0) ?? 0;
  const luck = board?.record.cells?.length ? luckyBeats(board.record.cells, venue) : undefined;
  // nav2: one line per event with its card in a drawer; "Everything" keeps every card open in the long view.
  const { all: longView } = usePageView();
  return (
    <div className="space-y-4">
      <View k="opportunities" lazy>
      <Panel tone="accent" label="Today's opportunities">
        <PanelHeader tone="accent" eyebrow={`${name} · newest price read ${board ? et(board.asOf) : "…"}`} title="Today's opportunities" lineage="bet-price" readAt={board ? et(board.asOf) : null}>
          From the stored list and the site's own record. Nothing here is a tested edge unless it says so, and nothing here places an order.
        </PanelHeader>
        {failed && <Status kind="error" onRetry={() => setAttempt((n) => n + 1)}>{failed}</Status>}
        {/* bets10 item 5: held at a screen's height while it reads (it arrives about 1,800 px tall on a wide screen and
           pushed the folds below it off the screen: Bets wide 0.19 of layout shift, live check 2026-12-21). */}
        {!board && !failed && <div className="min-h-[100dvh]" data-board-held><Status kind="loading">Reading the stored list and the record…</Status></div>}
        {board && (
          <div className={`space-y-3 px-3 py-3 sm:px-5 ${busy ? "opacity-70" : ""}`}>
            <TabLead text={betsLead(opps)} />
            <div className="grid gap-3 lg:grid-cols-2">
              {KINDS.map((k) => (
                <OpportunityList key={k} kind={k} items={byKind(k)} aged={k === "cross gap" ? agedGaps : undefined} />
              ))}
              <div className="min-w-0 rounded-xl border border-border">
                <p className="border-b border-border px-3 py-2 sm:px-4">
                  <span className="text-sm font-semibold">Tests this page waits on</span> <span className="text-xs text-muted">· a site pick switches on only when one passes</span>
                </p>
                <ul className="divide-y divide-border">
                  {board.tests.map((t) => (
                    <li key={t.id} className="px-3 py-2 text-sm sm:px-4">
                      <span className="flex flex-wrap items-center gap-2">
                        <Pill tone={STATE_TONE[t.state] ?? "muted"} dot>{STATE_WORD[t.state] ?? t.state}</Pill>
                        <span className="min-w-0 flex-1 leading-snug">{t.name}</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">{t.line} <span className="font-mono">{t.id}</span></span>
                    </li>
                  ))}
                </ul>
                {onEdge && (
                  <button type="button" onClick={onEdge} className="flex min-h-11 w-full items-center justify-between border-t border-border px-4 text-sm font-medium text-primary hover:bg-surface-2">
                    Do we have an edge? Every test, including the ones that failed <span aria-hidden="true">→</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Panel>
      </View>

      <View k="events" defer>
      <Panel label="Every event, one card each">
        <PanelHeader eyebrow={`${name} · ${board ? `${board.total.toLocaleString("en-US")} open events` : "…"}`} title="Every event, one card each">
          Each card gives the market's pick and what it costs after the fee, how sides priced like it have settled in our own record, and the site's pick only where a registered test passed after fees. {board && !board.anyPick ? "Today no test has, so no card names a site pick." : ""}
        </PanelHeader>
        {/* tabs26: the cards' place while they load; the coverage moods below were pushed off the screen (0.22 wide). */}
        {!board && !failed && <div className="min-h-[100dvh]" data-events-held=""><Status kind="loading">Reading the stored list…</Status></div>}
        {board && (
          <div className={`space-y-3 px-3 py-3 sm:px-5 ${busy ? "opacity-70" : ""}`}>
            <div role="group" aria-label="Subject" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1">
              <button type="button" aria-pressed={!subject} onClick={() => { setSubject(""); setOffset(0); }} className={chip(!subject)}>
                All <span className="ml-1 font-mono text-xs">{allN.toLocaleString("en-US")}</span>
              </button>
              {board.subjects.map((s) => (
                <button key={s.subject} type="button" aria-pressed={subject === s.subject} onClick={() => { setSubject(s.subject); setOffset(0); }} className={chip(subject === s.subject)}>
                  {s.subject} <span className="ml-1 font-mono text-xs">{s.n.toLocaleString("en-US")}</span>
                </button>
              ))}
            </div>
            {board.viewSummary && (
              <div className="rounded-xl border border-border px-3 py-2 sm:px-4" role="group" aria-label="Outside evidence">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">What outside sources say, across {subject || "every subject"}</p>
                <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px] sm:grid-cols-5">
                  {([
                    ["Open events", board.viewSummary.events, "Open events in the exchange and subject chosen."],
                    ["With an outside view", board.viewSummary.withView, "Another venue or a stored forecast prices the same outcome."],
                    ["With media coverage", board.viewSummary.withMedia, "At least one matched story in the last 7 days."],
                    ["Gap beyond fees and spread", board.viewSummary.beyond, "The outside view differs from the market by more than the cost to act and than the sources' own spread. Untested."],
                    ["No outside evidence", board.viewSummary.none, "No same-question source, no related question elsewhere and no matched coverage."],
                  ] as Array<[string, number, string]>).map(([k, v, t]) => (
                    <div key={k} title={t}>
                      <dt className="text-muted">{k}</dt>
                      <dd className="font-mono text-sm tabular-nums">{v.toLocaleString("en-US")}</dd>
                    </div>
                  ))}
                </dl>
                <ViewSummaryLine vs={board.viewSummary} lc={board.ladderCounts} className="mt-1 hidden sm:block" />
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <label className="flex min-h-11 items-center gap-1.5 text-sm text-muted">
                    Order
                    <select value={sort} onChange={(e) => { setSort(e.target.value as ViewSort); setOffset(0); }} className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm text-fg">
                      {VIEW_SORTS.map((s) => (
                        <option key={s} value={s}>{SORT_WORD[s]}</option>
                      ))}
                    </select>
                  </label>
                  {/* bets5: only questions with a BUY verdict on some outcome, largest edge after fees first. */}
                  <button type="button" aria-pressed={betsOnly} onClick={() => { setBetsOnly(!betsOnly); setOffset(0); }} className={`${chip(betsOnly)} font-semibold`} title="Questions whose verdict is BUY YES or BUY NO on some outcome, largest edge after fees first">
                    Bets only <span className="ml-1 font-mono text-xs">{(board.bets?.total ?? 0).toLocaleString("en-US")}</span>
                  </button>
                  <button type="button" aria-pressed={hasView} onClick={() => { setHasView(!hasView); setOffset(0); }} className={chip(hasView)}>
                    Has an outside view <span className="ml-1 font-mono text-xs">{board.viewSummary.withView.toLocaleString("en-US")}</span>
                  </button>
                  <button type="button" aria-pressed={hasMedia} onClick={() => { setHasMedia(!hasMedia); setOffset(0); }} className={chip(hasMedia)}>
                    Has media coverage <span className="ml-1 font-mono text-xs">{board.viewSummary.withMedia.toLocaleString("en-US")}</span>
                  </button>
                  <button type="button" aria-pressed={beyond} onClick={() => { setBeyond(!beyond); setOffset(0); }} className={chip(beyond)}>
                    Gap larger than fees and spread <span className="ml-1 font-mono text-xs">{board.viewSummary.beyond.toLocaleString("en-US")}</span>
                  </button>
                  <label className="flex min-h-11 items-center gap-1.5 text-sm text-muted">
                    Coverage
                    <select value={coverage} onChange={(e) => { setCoverage(e.target.value as "" | "few" | "enough"); setOffset(0); }} className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm text-fg">
                      <option value="">Any number of articles</option>
                      <option value="few">Fewer than {FEW_SOURCES} articles{board.coverageCounts ? ` (${board.coverageCounts.few.toLocaleString("en-US")})` : ""}</option>
                      <option value="enough">{FEW_SOURCES} or more articles{board.coverageCounts ? ` (${board.coverageCounts.enough.toLocaleString("en-US")})` : ""}</option>
                    </select>
                  </label>
                </div>
                <Fold inset summary="How the outside columns are made" hint="weights, stance check, what is untested">
                  <div className="space-y-2 text-xs text-muted">
                    <ViewSummaryLine vs={board.viewSummary} lc={board.ladderCounts} className="sm:hidden" />
                    <p>Outside view: a weighted average of the sources that price the SAME outcome (the other exchange 1.0; a stored forecast or model 0.6, or 1.0 once its own test has passed; a real-money crowd such as PredictIt 0.7; a play-money crowd such as Manifold 0.4; each cut for an old figure or few traders). A related but different question (a proxy) is shown on the card and never counted. The gap is the outside view minus the market's stored chance; "larger than fees and spread" means larger than the distance to the stored ask or bid plus the exchange's fee, and, with two or more sources, larger than how far apart the sources are.</p>
                    <p>Media stance: each matched headline is read by fixed rules as supporting yes, supporting no or neutral toward the card's outcome. On a held-out sample of {STANCE_MEASURED.holdout.pairs} hand-labelled pairs the rules were right {Math.round(STANCE_MEASURED.holdout.accuracy * 100)} times in 100; "supports yes" was right about {Math.round((STANCE_MEASURED.holdout.yes.precision ?? 0) * 10)} times in 10 on {STANCE_MEASURED.holdout.yes.called} calls, "supports no" about {Math.round((STANCE_MEASURED.holdout.no.precision ?? 0) * 10)} times in 10 on {STANCE_MEASURED.holdout.no.called}. One person labelled every pair and both samples come from the same weeks of news, so expect less on other weeks. One outlet counts at most twice; an official source or a party's own release is not counted as media.</p>
                    <p>The outside view column shows the best kind that has a figure: another venue or a stored forecast; else a base rate (settled sides on this exchange priced in the same ten-cent band, same Kalshi series or else family: the share that won; "few settled" under 30); else, for a one-winner field, the even split, a floor. Hover for each view's source, age, count, rule and record. A gap is drawn only where that kind's record on settled questions matches the market; otherwise "context", never a pick.</p>
                  </div>
                </Fold>
              </div>
            )}
            {board.cards.length && !longView ? (
              <>
                <p className="px-1 text-xs text-muted">One line per event: the market&apos;s pick, its chance and its move over the day. Press a line for the whole card; the arrow keys move between events, Esc closes.</p>
                <RowList
                  label="Events"
                  head={<EventHead sort={sort} onSort={(by) => { setSort(by); setOffset(0); }} />}
                  rows={cards}
                  rowKey={(c) => c.key}
                  title={(c) => c.title}
                  eyebrow={(c) => `${c.subject} · ${VENUE[c.venue]}`}
                  summary={(c) => <EventLine card={c} reading={board.readings?.[c.key]} row={board.viewRows?.[c.key]} showVenue={venue === "both"} verdict={board.verdicts?.[c.key]} ladder={board.ladders?.[c.key]} clash={board.clash?.[c.key]} starts={board.starts?.includes(c.key)} />}
                  detail={(c) => <Card card={c} callOff={board.callOffs?.[c.key]} paths={board.paths} reading={board.readings?.[c.key]} onEdge={onEdge} showVenue={venue === "both"} luck={luck} verdict={board.verdicts?.[c.key]} ladder={board.ladders?.[c.key]} clash={board.clash?.[c.key]} starts={board.starts?.includes(c.key)} />}
                />
              </>
            ) : board.cards.length ? (
              <div className="grid gap-3 xl:grid-cols-2">
                {cards.map((c) => (
                  <Card key={c.key} card={c} callOff={board.callOffs?.[c.key]} paths={board.paths} reading={board.readings?.[c.key]} onEdge={onEdge} showVenue={venue === "both"} luck={luck} verdict={board.verdicts?.[c.key]} ladder={board.ladders?.[c.key]} clash={board.clash?.[c.key]} starts={board.starts?.includes(c.key)} />
                ))}
              </div>
            ) : (
              <p className="px-1 py-3 text-sm text-muted">
                {betsOnly && !(hasView || hasMedia || beyond || coverage)
                  ? "– No open question here has an outcome whose verdict is a buy: every one reads NO BET (no edge clears its bar after fees)."
                  : hasView || hasMedia || beyond || coverage
                  ? `– No open event here passes the ${[hasView && "outside view", hasMedia && "media coverage", beyond && "gap larger than fees and spread", coverage && (coverage === "few" ? `fewer than ${FEW_SOURCES} articles` : `${FEW_SOURCES} or more articles`)].filter(Boolean).join(" and ")} filter. Of ${board.viewSummary.events.toLocaleString("en-US")} events in ${subject || "all subjects"}, ${board.viewSummary.withView.toLocaleString("en-US")} have an outside view, ${board.viewSummary.withMedia.toLocaleString("en-US")} have matched coverage and ${board.viewSummary.beyond.toLocaleString("en-US")} have a gap larger than fees and spread. Sources read: the other exchange, Manifold, PredictIt and the site's stored forecasts; turn a filter off to see every event.`
                  : "– No open event here."}
              </p>
            )}
            {board.total > board.pageSize && (
              <div className="flex items-center justify-between gap-2 border-t border-border pt-1 text-sm text-muted">
                <span>{(board.offset + 1).toLocaleString("en-US")}–{Math.min(board.offset + board.pageSize, board.total).toLocaleString("en-US")} of {board.total.toLocaleString("en-US")}{board.scope != null && board.scope !== board.total ? ` (filtered from ${board.scope.toLocaleString("en-US")})` : ""}, {board.sort && board.sort !== "default" ? `${SORT_WORD[board.sort].toLowerCase()} first; events without that figure follow in the usual order` : "money on the table first, then the most traded"}</span>
                <span className="flex gap-3">
                  <button type="button" disabled={board.offset === 0} onClick={() => setOffset(Math.max(0, board.offset - board.pageSize))} className="min-h-11 px-2 text-primary disabled:text-muted">← Earlier</button>
                  <button type="button" disabled={board.offset + board.pageSize >= board.total} onClick={() => setOffset(board.offset + board.pageSize)} className="min-h-11 px-2 text-primary disabled:text-muted">More →</button>
                </span>
              </div>
            )}
            {board.record.cells?.length ? <SubjectRecord cells={board.record.cells} venue={venue} test={board.tests[0]} /> : null}
            <Fold inset summary="How the cards work" hint="where each line comes from">
              <div className="space-y-2 text-xs text-muted">
                <p>Market's pick: for a question where only one outcome can win, the highest-priced outcome; for a single yes-or-no question, the likelier side (named when the exchange names both sides); for a question made of separate lines (a ladder of prices or dates), the likelier side of its most traded line. The chance is the stored price. "Pays only if its true chance is above" is the asking price plus the taker fee (Kalshi's on a 100-contract order, rounded up as Kalshi rounds it; Polymarket's at the market's listed rate, the highest listed rate, 5%, where none was read). Where the same question is listed word for word on the other exchange, its price after its own fee is set beside; the two exchanges' rules are not compared, so read both.</p>
                <p>Our record at this price: every bet the site wrote down on a UTC day before the day it closed (its last such mark, which can be only hours before the close) and has since graded, both sides of each (Yes at its ask, No at one dollar less the bid), grouped by the exchange, the subject and the band of the side's price ({["2 to 10¢", "10 to 25¢", "25 to 50¢", "50 to 75¢", "75 to 90¢", "90 to 98¢"].join(", ")}). Under {30} sides in the subject, every subject on the exchange is used and the card says so. The interval is 95%, with one question's outcomes counted as one draw (a Wilson interval, so a band where every side won or every side lost still shows how unsure 30 sides are); bets settling the same day can still move together, so read it as a guide. It is descriptive: from settled results only, never a forecast, and not a tested edge. {board.record.settled ? `It holds ${board.record.settled.toLocaleString("en-US")} settled bets marked ${board.record.from} to ${board.record.to}, worked out ${et(board.record.at)}.` : "Nothing has settled in it yet."}</p>
                <p>Site's pick: named only where a registered test for that kind of question passed after fees, with the outcome and the edge in cents from that test. The tests that can switch it on are listed under "Tests this page waits on" above; none has passed, so every card says "No pick". Buying the favourite has never beaten the price after costs here (edge audit 2026-12-08), which is why the market's pick is labelled "the market's own favourite, not an edge".</p>
                <p>Money on the table: a set of bets that pays more than it costs whatever happens, as the regular check last found it at live prices after fees; the same question cheaper across the two exchanges after both fees, at the stored quotes; and a Yes plus a No on one question costing under $1 after fees at the stored quote. A set that would earn less than Treasury bills by the time it pays is not marked green and does not move its event up. Each can be gone by the time you look, and the sizes on offer can be small.</p>
                <p>The last-day line is the site's own record of the stored price (one point each time the list is re-read, up to every half hour); the 24h figure is the exchange's own day move. Nothing on this page is read from the exchanges when you open it.</p>
              </div>
            </Fold>
          </div>
        )}
      </Panel>
      {eventsExtra}
      </View>
    </div>
  );
}
