// "Best bets right now" on What to buy and bet on → Bets (owner 2026-12-12: "Can we upgrade this. We need the best
// bets and the reason why."). One ranked list of single outcomes, each named in full under its event's heading, with
// the best price after fees, the reason in a plain sentence, that reason's tested status, what the bet pays, what
// would make it wrong and how each venue settles it. Matched questions that are not the same bet sit in a closed
// fold. Every rule is in src/lib/best-bets.ts; this file only draws the stored picture. Display only: no stake, no
// number of shares, no order, and firm wording only once a reason's registered test has passed.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBestBetDrawer, type BestBetDrawer } from "@/lib/best-bets.functions";
import { BEST_BETS_RULE, BEST_SHOWN_FIRST, REASON_LABEL, REASON_WHAT, glanceCost, groupByEvent, priceLine, cheapOrderLine, rankingText, shownBestRows, type BestBet, type BestBetsPart, type Leg, type ReasonType, type RuleSide, type SetAside } from "@/lib/best-bets";
import { useMinute } from "@/lib/use-minute";
import { V2_ID } from "@/lib/kpm156/newest";
import { shownBest, rowWaitWords } from "@/lib/best-bets-shown";
import { MAX_COMPARE_AGE_MIN, quoteMinutes } from "@/lib/quote-age";
import { RealCostText } from "@/components/real-cost";
import { Section } from "@/components/ui/section";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { Status } from "@/components/ui/status";
import { DetailDrawer } from "@/components/ui/detail-drawer";
import { RuleMark } from "@/components/bet-terms";
import { TestLink } from "@/components/ui/site-link";
import { MediaSection } from "@/components/bet-media-sections";
import { OutsideViewSection } from "@/components/bet-outside-view";
import { stepRow } from "@/lib/row-step";
import { CheapYesLine } from "@/components/cheap-yes-line";
import { Plain } from "@/components/plain/plain";
import { Terms } from "@/components/plain/term";
import { plainBestBet } from "@/lib/plain/say-b";
import { trustBadgeOfState } from "@/lib/plain/trust";
import { faceOf, RECORD_LINE } from "@/lib/kpm164/words";
import { BEST_BETS_NAME } from "@/lib/card29/owner";
import { easyFace, easyShort } from "@/lib/card20/best-words";
import { CALL_OFF_LABEL } from "@/lib/kpm177/label";
import { V3_ID, VIEW3_LINE } from "@/lib/kpm196/words";
import { countLine, JUMP_LINE, LOSE_ALL, ORDER_LINE, SHARE_LINE, shortOf } from "@/lib/kpm170/short";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const cents = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(1)}¢`);
const agoMin = (m: number | null | undefined) => (m == null ? "time not stored" : m < 60 ? `${Math.round(m)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`);
const et = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? `${new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET` : "a time not stored";
};
const REASON_TONE: Record<ReasonType, PillTone> = { "lock-in": "up", "outside-view": "accent", "model-flag": "accent", "price-saving": "muted", divergence: "muted" };
const WHY_WORDS: Record<SetAside["why"], string> = { "rules differ": "the rules differ", "rules not comparable": "the rules cannot be compared", "dead book or too wide": "a dead book, or prices too far apart to be one bet", "no winner possible": "can end with no winner" };

function LegLine({ l, lead }: { l: Leg; lead?: string }) {
  return (
    <span>
      {lead}
      <strong>{VENUE[l.venue]}</strong>: {l.side === "yes" ? "Yes" : "No"} at <span className="num">{cents(l.price)}</span> + <span className="num">{cents(l.fee)}</span> fee: <span className="num font-semibold">{l.real ? <RealCostText cost={l.real} /> : cents(l.cost)}</span>
      <span className="text-muted"> · {l.size != null ? `about ${Math.round(l.size).toLocaleString("en-US")} shares at that price` : "size at that price not stored"} · quote {agoMin(l.ageMin)}</span>
    </span>
  );
}

/** What a stored close is, against now: a start is never called a close, and a passed one says so (kpm5). */
const closeWord = (iso: string, starts: boolean) => (Date.parse(iso) <= Date.now() ? (starts ? "Was due to start" : "Its stated close has passed:") : starts ? "Starts" : "Closes");

function Rules({ rules, starts }: { rules: RuleSide[]; starts?: string[] }) {
  if (!rules.length) return <span className="text-muted">The check that kept this set compared its legs; open each leg on the exchange for its rule.</span>;
  return (
    <>
      {rules.map((r) => (
        <span key={r.venue} className="block">
          {r.words}
          {r.closesAt ? <span className="text-muted"> {closeWord(r.closesAt, starts?.includes(r.venue) ?? false)} {et(r.closesAt)}.</span> : <span className="text-muted"> No close time stored.</span>}
          {r.rule ? <span className="block border-l-2 border-border pl-2 text-muted">{VENUE[r.venue]}&apos;s rule begins: “{r.rule}”</span> : null}
        </span>
      ))}
    </>
  );
}

function Drawer({ row }: { row: BestBet }) {
  const read = useServerFn(loadBestBetDrawer);
  const [d, setD] = useState<BestBetDrawer | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setD(undefined);
    if (!row.drawer.id) {
      setD(null);
      return;
    }
    read({ data: row.drawer })
      .then((x) => live && setD(x ?? null))
      .catch(() => live && setD(null));
    return () => {
      live = false;
    };
  }, [read, row.drawer.venue, row.drawer.id]);
  return (
    <div className="space-y-3 px-4 py-3 text-sm">
      <RowBody r={row} />
      <CheapLeg r={row} />
      {d === undefined ? (
        <Status kind="loading">Reading the stored outside sources and coverage of this outcome…</Status>
      ) : !d ? (
        <p className="text-[13px] text-muted">{row.drawer.id ? "This listing is no longer in the stored list, so its outside view and coverage cannot be shown." : "A set of several bets has no single outside view; open each leg on the exchange."}</p>
      ) : (
        <>
          {d.field ? <p className="text-[13px] text-warn">{d.field}</p> : null}
          {row.tested.testId === V2_ID || row.tested.testId === V3_ID ? <p className="text-xs text-muted">The outside view below is worked out from the day&apos;s first figures; the row above uses the newest ones.</p> : null}
          <OutsideViewSection view={d.view} voices={d.voices} />
          <MediaSection media={d.media} focusId={row.drawer.id} />
        </>
      )}
    </div>
  );
}

function RowBody({ r }: { r: BestBet }) {
  return (
    <>
      <p className="text-[13px]">
        {priceLine(r) ?? <LegLine l={r.leg} />}
        {r.second ? <span className="block"><LegLine l={r.second} lead="plus " /></span> : null}
        {r.other ? <span className="block text-muted">The same side on {VENUE[r.other.venue]} costs <span className="num">{cents(r.other.cost)}</span> with its fee, quote {agoMin(quoteMinutes(r.other.quoteAt, Date.now()))}.</span> : null}
        {r.staleLine ? <span className="block text-warn">{r.staleLine}</span> : null}
        {r.sourceLine ? <span className="block text-warn">{r.sourceLine}</span> : null}
        {r.newerLine ? <span className="block text-warn">{r.newerLine}</span> : null}
        {r.noFresh ? <span className="block text-warn" data-no-fresh="">{r.noFresh}</span> : null}
        {r.said?.map((s) => <span key={s} className="block text-muted">{s}</span>)}
        {r.twins?.map((t) => <span key={t.id} className="block text-muted">Also listed on {VENUE[t.venue]}, set against the same outside figure: the same side costs <span className="num">{cents(t.cost)}</span> with its fee, quote {agoMin(quoteMinutes(t.quoteAt, Date.now()))}. The two rules may differ.</span>)}
      </p>
      {r.one?.apart?.map((a) => <p key={a.full} className="text-xs text-muted">{a.full}</p>)}
      {r.one?.sets?.map((s) => <p key={s.key} className="text-xs text-muted">The regular check found the same two bets, bought the same way round. {priceLine(s)}.</p>)}
      <p className="text-[13px]"><span className="font-semibold">Why:</span> {r.reason.sentence}</p>
      {r.setLegs.length > 0 && <p className="text-xs text-muted">The legs: {r.setLegs.join(" · ")}</p>}
      {r.also.map((a) => (
        <p key={a.type} className="text-xs text-muted"><span className="font-medium">Also ({a.label.toLowerCase()}):</span> {a.sentence}</p>
      ))}
      <p className="text-xs"><span className="font-medium">If right:</span> {r.payoff.line}</p>
      <p className="text-xs"><span className="font-medium">What would make it wrong:</span> {r.wrongIf}</p>
      <p className="text-xs">
        <span className="font-medium">How it settles:</span> <Rules rules={r.rules} starts={r.starts} />
        {r.comparable ? <span className={`block ${r.comparable.verdict === "same" ? "text-muted" : "text-warn"}`}>{r.comparable.words}</span> : null}
      </p>
      <p className="text-xs text-muted">
        {r.tested.record} {r.tested.testId ? <TestLink id={r.tested.testId}>its test</TestLink> : null} <span title="How this row's place in the list was worked out">Ranked when the list was worked out, on: {r.scoreLine}.</span>
      </p>
    </>
  );
}

/** algo23: the cheap-Yes test's result, on a row whose side is a Yes at 2 to 20 in 100. A kept set of bets is not one Yes, so it has none. */
const CheapLeg = ({ r }: { r: BestBet }) => (r.setLegs.length ? null : <CheapYesLine venue={r.leg.venue} side={r.leg.side} price={r.leg.price} pair={r.second != null} className="mt-1" />);

/** Plain reading (stage B): the row's three-part line, from the figures the row already holds. */
const plainOf = (r: BestBet) =>
  plainBestBet({ name: r.name, side: r.leg.side, venue: VENUE[r.leg.venue], cost: r.cost, second: r.second ? { venue: VENUE[r.second.venue], side: r.second.side } : null, implied: r.implied ?? null, reasonLabel: r.reason.label, reasonSentence: r.reason.sentence, reasonWhat: REASON_WHAT[r.reason.type], badge: r.tested.badge, record: r.tested.record, testId: r.tested.testId, stale: r.stale, set: r.setLegs.length ? { outlay: r.cost, pays: r.cost + (r.payoff.perShare ?? 0) } : null });

/** kpm164: what to pick, where and at what price, the most to pay, why, and how sure we are, in easy words. */
function Face({ r, now, easy, callOff }: { r: BestBet; now: number; easy?: boolean; callOff?: string }) {
  const f = easy ? easyFace(r, now) : faceOf(r, now);
  if (!f) return null;
  return (
    <div data-one-row={r.one!.limit.is}>
      <dl className="mt-1 space-y-1 text-sm" suppressHydrationWarning>
        {[...f.lines, ...(callOff ? [{ label: CALL_OFF_LABEL, text: callOff }] : [])].map((l) => (
          <div key={l.label} className="sm:flex sm:gap-2">
            <dt className="shrink-0 font-semibold sm:w-28">{l.label}</dt>
            <dd className={l.label === "Pay at most" ? "font-medium" : ""} suppressHydrationWarning>{l.text}</dd>
          </div>
        ))}
      </dl>
      {f.apart.map((t) => <p key={t} className="mt-1 text-xs text-muted" data-apart="">{t}</p>)}
    </div>
  );
}

/** kpm170: a row told short: the bet, where, the most to pay and one word on how sure; a tap opens the rest under it. */
function ShortRow({ r, now, ranks, easy, callOff, onOpen }: { r: BestBet; now: number; easy?: boolean; callOff?: string; ranks: ReadonlyMap<string, number>; onOpen: () => void }) {
  const s = (easy ? easyShort : shortOf)(r, now, ranks)!, wait = rowWaitWords(r, now, easy);
  return (
    <li className="border-t border-border first:border-t-0">
      <details data-row="">
        <summary className="cursor-pointer list-none px-4 py-2 text-sm [&::-webkit-details-marker]:hidden" suppressHydrationWarning>
          <span className="flex items-baseline gap-x-2">
            <span className="num text-muted">#{r.rank}</span>
            <span className="min-w-0 flex-1 font-semibold">{s.pick} <RuleMark clash={r.clash} /></span>
            <span className={`shrink-0 text-xs ${s.sure === "Failed its test" ? "text-warn" : "text-muted"}`} data-sure="">{s.sure}</span>
          </span>
          <span className="detail-only flex flex-wrap items-baseline gap-x-2">
            <Pill tone={REASON_TONE[r.reason.type]} title={REASON_WHAT[r.reason.type]}>{r.reason.label}</Pill>
            <strong>{r.lead}</strong>
            {r.stale && <span className="rounded-full border border-warn/50 px-2 py-0.5 text-xs font-medium text-warn">stale quote</span>}
          </span>
          <span className="block" data-where="" suppressHydrationWarning>{s.where}</span>
          <span className="flex items-baseline gap-x-2">
            <span className={`min-w-0 flex-1 font-medium ${s.dear ? "text-warn" : ""}`} data-limit="" suppressHydrationWarning>{s.limit}</span>
            <span className="shrink-0 text-xs text-primary">Why <span aria-hidden="true" className="fold-chev">›</span></span>
          </span>
          {s.notes.map((n) => <span key={n} className="block text-xs text-warn" data-note="" suppressHydrationWarning>{n}</span>)}
          {wait ? <span className="block text-xs" data-wait="" suppressHydrationWarning>{wait}</span> : null}
        </summary>
        <div className="px-4 pb-3">
          <Face r={r} now={now} easy={easy} callOff={callOff} />
          <div className="detail-only mt-1 space-y-1">
            <RowBody r={r} />
          </div>
          {r.clash?.length ? <p className="mt-1 text-xs text-warn" data-rule-clash="">{r.clash.join(" ")}</p> : null}
          <CheapLeg r={r} />
          <MoreButton r={r} onOpen={onOpen} />
        </div>
      </details>
    </li>
  );
}

const MoreButton = ({ r, onOpen }: { r: BestBet; onOpen: () => void }) => (
  <button type="button" data-best={r.key} aria-haspopup="dialog" onClick={onOpen} className="mt-1 min-h-11 text-xs text-primary hover:underline sm:min-h-8">
    Media, experts against the public, and the outside view of this outcome →
  </button>
);

function Row({ r, now, onOpen }: { r: BestBet; now: number; onOpen: () => void }) {
  return (
    <li className="border-t border-border px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="num text-muted">#{r.rank}</span>
        <span><Pill tone={REASON_TONE[r.reason.type]} title={REASON_WHAT[r.reason.type]}>{r.reason.label}</Pill></span>
        <strong>{r.lead}</strong>
        <span className="font-medium">{r.outcome || (r.setLegs.length ? "the whole set" : "this question, yes or no")}</span>
        <span className="detail-only"><Pill tone={r.tested.badge === "Passed" ? "up" : r.tested.badge === "Did not pass" ? "down" : "muted"} dot title={r.tested.record}>{r.tested.badge}</Pill></span>
        <RuleMark clash={r.clash} />
        {r.stale && <span className="rounded-full border border-warn/50 px-2 py-0.5 text-xs font-medium text-warn">stale quote</span>}
      </div>
      {/* Simple: what it says, what it means, how much to trust it, and what would make it wrong. Detailed: every line, as before. */}
      <div className="simple-only mt-1 space-y-1">
        <Plain line={plainOf(r)} compact />
        <p className="text-xs"><span className="font-medium">What would make it wrong:</span> <Terms text={r.wrongIf} /></p>
      </div>
      <div className="detail-only mt-1 space-y-1">
        <RowBody r={r} />
      </div>
      {/* kpm5: in full on the row, since a tooltip cannot be read on a phone. */}
      {r.clash?.length ? <p className="mt-1 text-xs text-warn" data-rule-clash="">{r.clash.join(" ")}</p> : null}
      {rowWaitWords(r, now) ? <p className="mt-1 text-sm font-medium" data-wait="">{rowWaitWords(r, now)}</p> : null}
      <CheapLeg r={r} />
      <MoreButton r={r} onOpen={onOpen} />
    </li>
  );
}

function AsideList({ rows, total }: { rows: SetAside[]; total: number }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted">
        These are questions the two exchanges word alike. Each is left out of the list above because a price gap between two listings that settle differently, or that cannot be compared, or where one book is empty, is not a bet on anything. The figure on each line is what the old table showed as a gap.{rows.length < total ? ` The ${rows.length} widest of ${total} are listed.` : ""}
      </p>
      <ul className="divide-y divide-border">
        {rows.map((s) => (
          <li key={s.key} className="py-2 text-[13px]">
            <span className="block font-medium">{s.eventTitle}{s.outcome ? <>: <span className="text-fg">{s.outcome}</span></> : null}</span>
            <span className="block text-warn">Set aside: {WHY_WORDS[s.why]}.</span>
            <span className="block text-xs">{s.reason}</span>
            <span className="block text-xs text-muted">
              Yes after fees: Kalshi <span className="num">{cents(s.kalshi.yes)}</span>, Polymarket <span className="num">{cents(s.polymarket.yes)}</span>. No after fees: Kalshi <span className="num">{cents(s.kalshi.no)}</span>, Polymarket <span className="num">{cents(s.polymarket.no)}</span>.
              {s.pairAfterFees != null ? <> Yes on one plus No on the other: <span className="num">{s.pairAfterFees > 0 ? "+" : s.pairAfterFees < 0 ? "−" : ""}{cents(Math.abs(s.pairAfterFees))}</span> a pair, not a lock-in.</> : null} Quotes: Kalshi {agoMin(s.kalshi.ageMin)}, Polymarket {agoMin(s.polymarket.ageMin)}.
            </span>
            <span className="block text-xs text-muted">{s.rules.map((r) => r.words).join(" ")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** kpm170: with short rows, what is left out and how to read the list is one tap away; the older list shows it as before. */
const Notes = ({ short, children }: { short: boolean; children: ReactNode }) => (short ? (
  <details data-notes="">
    <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs text-primary sm:min-h-8 [&::-webkit-details-marker]:hidden">How to read this list, and what is left out <span aria-hidden="true" className="fold-chev ml-1">›</span></summary>
    <div className="pb-2">{children}</div>
  </details>
) : <>{children}</>);

/** The ranked list, its header, how it is ranked, and the fold of matched questions that are not the same bet. */
export function BestBets({ part: kept }: { part: BestBetsPart | undefined }) {
  const [open, setOpen] = useState<string | null>(null);
  // accuracy2: the first BEST_SHOWN_FIRST rows until asked (the phone page was 35,130 px, mostly this list).
  const [all, setAll] = useState(false);
  // kpm2: every age is the quote's own, worked out now; two prices too old to set side by side are said, not ranked.
  const now = useMinute();
  const shown = useMemo(() => (kept ? shownBest(kept, now) : null), [kept, now]);
  const part = shown?.part;
  if (!shown || !part) {
    return (
      <Section id="best-bets" tone="accent" flush title={BEST_BETS_NAME} what="One ranked list of outcomes, each with the best price after fees and the reason why.">
        <Status kind="empty">The list is being worked out for the first time; it appears after the next reading of the stored quotes.</Status>
      </Section>
    );
  }
  const h = part.header;
  // kpm164: with one row a bet, the counts in our own terms are for the detailed reading; the easy reading starts at the rows.
  const jargon = part.one ? " detail-only" : "";
  const old = shown.aged.filter((a) => !a.closed);
  const shut = shown.aged.filter((a) => a.closed);
  const groups = groupByEvent(shownBestRows(part.rows, all));
  const ranks = new Map(part.rows.map((r) => [r.key, r.rank]));
  const at = open == null ? -1 : part.rows.findIndex((r) => r.key === open);
  const row = at >= 0 ? part.rows[at] : null;
  const tiles: Array<[string, number, string]> = [
    ["True lock-ins", h.lockIns, "Both sides of one question for under $1 after fees, with the same settlement source and close, live books, and a gap larger than the quotes' age can move; or a set the regular check kept at live prices, a pair across the two exchanges only where the same check accepts it as one bet."],
    ["Outside-view gaps beyond cost", h.outsideGaps, "Outcomes where outside sources differ from this price by more than their own spread, the cost to act and the quote's age."],
    ["Model flags", h.modelFlags, `Outcomes where the site's own reference clears its whole range after the fee.${h.modelLeans ? ` ${h.modelLeans} weaker ${h.modelLeans === 1 ? "lean is" : "leans are"} listed under them: the reference leans that way but its own range reaches the price.` : ""}`],
    ["Price savings", h.savings, "The same contract cheaper on one exchange after both fees. A saving, not an edge."],
    ["Set aside", h.setAside, "Matched questions that are not the same bet. Never ranked; listed in the fold below."],
  ];
  return (
    <Section
      id="best-bets"
      tone="accent"
      flush
      title={BEST_BETS_NAME}
      at={part.at}
      what={<>{part.one ? "Bets on two sites, Kalshi and Polymarket: what each costs, and the most to pay." : null}<span className={part.one ? "detail-only" : undefined}>{part.one ? " " : null}One ranked list across Kalshi and Polymarket. Every row is a single outcome named in full, the side and exchange with the best price after fees, and the reason it is here, built only from stored figures. Lock-ins that pay within 90 days first, then outcomes where outside sources differ from the price by more than it costs to act, then the site&apos;s own model flags, then plain price savings, and last the lock-ins that keep your money for longer. Every reason is untested until its registered test passes, and says so.</span></>}
    >
      <div className="px-4 pt-3">
        {part.one ? (
          <div className="space-y-1 text-sm" data-one-list="">
            <p className="font-semibold">{LOSE_ALL}</p>
            <p data-count="" suppressHydrationWarning>{countLine(part.rows, now)}</p>
            <p>{SHARE_LINE} {ORDER_LINE}</p>
          </div>
        ) : null}
        <Notes short={!!part.one}>
        <p className={`text-sm font-medium${jargon}`}>{h.line}</p>
        {part.one ? <p className="mt-1 text-sm">Each row is one bet. If both exchanges have it, we show the one that costs less. {JUMP_LINE} {RECORD_LINE}</p> : null}
        {part.view === 2 ? <p className={`mt-1 text-xs text-muted${jargon}`} data-view-two="">Untested. Each outside figure here is the newest one held, set against a price read within the hour; a row without one says so and comes lower. The record below is of the older version, which reads the day&apos;s first figure and is still kept each day.</p> : null}
        {part.view === 3 ? <p className={`mt-1 text-xs text-muted${jargon}`} data-view-three="">{VIEW3_LINE}</p> : null}
        {part.notCounted?.length ? <p className="mt-1 text-xs text-muted" data-not-counted="">{part.notCounted.length} more {part.notCounted.length === 1 ? "outcome has" : "outcomes have"} only an outside figure we do not count, mostly last trades that can be days old.</p> : null}
        <dl className={`mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5${jargon}`}>
          {tiles.map(([k, n, title]) => (
            <div key={k} title={title} className="rounded-lg border border-border px-2 py-1.5">
              <dt className="text-xs text-muted">{k}</dt>
              <dd className={`num text-lg font-semibold ${k === "True lock-ins" && n > 0 ? "text-up" : ""}`}>{n}</dd>
            </div>
          ))}
        </dl>
        {part.rows.length > 0 && cheapOrderLine(part) ? <p className="mt-2 text-xs" data-cheap-order="">{cheapOrderLine(part)}</p> : null}
        {shown.long > 0 && <p className="mt-2 text-xs" data-long-waits="">{shown.long === 1 ? "1 lock-in keeps" : `${shown.long} lock-ins keep`} your money for more than 90 days for a small gain. {shown.long === 1 ? "It stands" : "They stand"} at the end of the list, with the gain a year.</p>}
        <p className={`mt-2 text-xs text-muted${jargon}`}>
          {h.pairs} matched {h.pairs === 1 ? "question" : "questions"} read; in {h.rawUnderDollar} of them Yes on one exchange plus No on the other adds to under $1 after both fees on paper{h.rawUnderDollar > 0 ? `, of which ${h.lockIns} ${h.lockIns === 1 ? "is a true lock-in" : "are true lock-ins"} once the rules, the books and the quotes' age are checked` : ""}.{h.belowNoise > 0 ? ` ${h.belowNoise} ${h.belowNoise === 1 ? "gap was" : "gaps were"} smaller than what the quotes' age can move, so ${h.belowNoise === 1 ? "it is" : "they are"} not listed.` : ""}{h.modelLeans > 0 ? ` ${h.modelLeans} model ${h.modelLeans === 1 ? "lean is" : "leans are"} listed under the flags: the reference leans that way but its own range reaches the price.` : ""}{h.divergences > 0 ? ` ${h.divergences} news-and-price ${h.divergences === 1 ? "divergence is" : "divergences are"} listed last, untested.` : ""} {h.quotesFrom ? `Quotes were read between ${et(h.quotesFrom)} and ${et(h.quotesTo)}; nothing is read from an exchange when you open this page, so check the exchange's own page before acting on any price.` : "No quote time is stored."}
        </p>
        {shut.length > 0 && <p className="mt-1 text-xs text-muted" data-not-trading="">{shut.length} more {shut.length === 1 ? "row is" : "rows are"} not listed, because the exchange says {shut.length === 1 ? "it is" : "they are"} not trading now: {shut.slice(0, 3).map((a) => a.name).join("; ")}{shut.length > 3 ? "; and others" : ""}.</p>}
        {old.length > 0 && (
          <p className="mt-1 text-xs text-muted" data-not-compared="" suppressHydrationWarning>
            {old.length} more {old.length === 1 ? "row was" : "rows were"} on the stored list but {old.length === 1 ? "is" : "are"} not ranked, because a price is over {MAX_COMPARE_AGE_MIN} minutes old: {old.slice(0, 3).map((a) => `${a.name} (${a.label.toLowerCase()}; ${a.why.replace(/^Not compared: /, "").replace(/\.$/, "")})`).join("; ")}{old.length > 3 ? "; and others" : ""}.
          </p>
        )}
        {part.notLockIns?.length ? (
          <details className="mt-1 text-xs text-muted" data-not-lockins="">
            <summary className="min-h-11 cursor-pointer py-1 sm:min-h-0"><span className="text-warn">Not lock-ins: {part.notLockIns.length} {part.notLockIns.length === 1 ? "pair" : "pairs"} under $1.</span> We cannot confirm that both sides are the same bet. Both could lose. See each reason.</summary>
            <ul className="space-y-1 pb-1">
              {part.notLockIns.map((x) => <li key={x.key}><span className="font-medium text-fg">{x.name}.</span> {x.why}</li>)}
            </ul>
          </details>
        ) : null}
        </Notes>
        {part.note && <p className="mt-1 text-xs text-warn">{part.note}</p>}
      </div>
      {part.rows.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted">Nothing clears any of the five reasons right now. That is the usual state of these markets: a price that is wrong by more than it costs to act on is rare, and the list does not pad itself.</p>
      ) : (
        <div className="mt-2">
          {groups.map((g) => (
            <section key={g.eventKey} aria-label={g.title} className="border-t border-border">
              <h3 className="bg-surface-2 px-4 py-1.5 text-sm font-semibold leading-snug">{g.title}</h3>
              <ol>
                {g.rows.map((r) => (r.one ? <ShortRow key={r.key} r={r} now={now} ranks={ranks} easy={part.easy} callOff={part.callOffs?.[r.key]} onOpen={() => setOpen(r.key)} /> : <Row key={r.key} r={r} now={now} onOpen={() => setOpen(r.key)} />))}
              </ol>
            </section>
          ))}
          {part.rows.length > BEST_SHOWN_FIRST && (
            <button type="button" className="min-h-11 w-full border-t border-border px-4 text-left text-xs text-primary hover:underline sm:min-h-8" onClick={() => setAll((a) => !a)}>
              {all ? `Show the top ${BEST_SHOWN_FIRST}` : `Show all ${part.rows.length} rows (${part.rows.length - BEST_SHOWN_FIRST} more, lower ranked)`}
            </button>
          )}
          {part.total > part.rows.length && <p className="border-t border-border px-4 py-2 text-xs text-muted">The top {part.rows.length} of {part.total} rows that cleared a reason.</p>}
        </div>
      )}
      <Fold summary="How this is ranked" hint="the fixed order and every weight" className="border-t border-border">
        <ol className="list-decimal space-y-1 px-4 pb-3 pl-9 text-xs text-muted">
          {rankingText().map((t) => (
            <li key={t}>{t}</li>
          ))}
          <li>As shown here, lock-ins that pay in more than 90 days stand after everything else. Those whose day we do not know stand just before them. The daily record keeps the older order.</li>
        </ol>
        <p className="px-4 pb-3 text-xs text-muted">
          The five reasons: {BEST_BETS_RULE.order.map((t) => `${REASON_LABEL[t]}: ${REASON_WHAT[t]}`).join(" ")} Costs are per share, price plus fee. The list is worked out for 100 shares; where fewer stand at the price, the row shows what those cost (Kalshi&apos;s fee rounds up to the cent on each order; Polymarket&apos;s listed rate, 5% where none is stored). The order and the weights were written down before any outcome was read and are not tuned to results.
        </p>
      </Fold>
      {part.records && part.records.length > 0 && (
        <Fold lazy summary="The record so far, by reason" hint="each day's list is written down and graded when the bets settle" className="border-t border-border">
          <ul className="space-y-2 px-4 pb-3 text-xs">
            {part.records.map((r) => (
              <li key={r.type}>
                <span className="font-medium">{REASON_LABEL[r.type]}</span> <Pill tone={r.state === "passed" ? "up" : r.state === "no edge" ? "down" : "muted"} dot>{trustBadgeOfState(r.state)}</Pill>{" "}
                <span className="text-muted">{r.line}</span> <TestLink id={r.testId}>its test</TestLink>
              </li>
            ))}
          </ul>
          <p className="px-4 pb-3 text-xs text-muted">The top 20 rows of the list as it stood are written down once a day and never edited. A row counts once, on the first day it is listed. The tests and their pass rules were registered before the first row was written, and no history test was possible: the facts the list is built from were not stored before it existed.</p>
        </Fold>
      )}
      <Fold lazy id="best-price" summary={`Matched questions that are not the same bet (${h.setAside})`} hint={h.setAsideWhy.length ? h.setAsideWhy.map((w) => `${w.n} ${WHY_WORDS[w.why]}`).join("; ") : "none right now"} className="border-t border-border">
        <div className="px-4 pb-3">{part.setAside.length ? <AsideList rows={part.setAside} total={h.setAside} /> : <p className="text-sm text-muted">No matched question is set aside right now.</p>}</div>
      </Fold>
      {row && (
        <DetailDrawer
          title={row.name}
          eyebrow={`#${row.rank} · ${row.reason.label} · ${row.tested.badge}`}
          position={`${at + 1} of ${part.rows.length}`}
          onClose={() => setOpen(null)}
          onStep={part.rows.length > 1 ? (by) => { const next = stepRow(at, part.rows.length, by); if (next != null) setOpen(part.rows[next].key); } : undefined}
        >
          <Drawer row={row} />
        </DetailDrawer>
      )}
    </Section>
  );
}

/** kpm170: the three rows on Today in the same easy words, each with the most to pay. */
function TodayShort({ rows, top, now, easy }: { rows: BestBet[]; top: BestBet[]; now: number; easy?: boolean }) {
  const ranks = new Map(rows.map((r) => [r.key, r.rank]));
  return (
    <div data-today-short="">
      <p className="text-xs"><span className="font-semibold">{LOSE_ALL}</span> <span suppressHydrationWarning>{countLine(rows, now)}</span></p>
      <ul>
        {top.map((r) => {
          const s = (easy ? easyShort : shortOf)(r, now, ranks)!;
          return (
            <li key={r.key} className="py-1" suppressHydrationWarning>
              <span className="num text-muted">#{r.rank}</span> {r.eventTitle}{/[?.!]$/.test(r.eventTitle) ? "" : ":"} <strong>{s.pick}</strong>
              <span className="block text-xs" suppressHydrationWarning>{s.where}. <span className={`font-medium ${s.dear ? "text-warn" : ""}`}>{s.limit}</span></span>
              {s.notes.map((n) => <span key={n} className="block text-xs text-warn">{n}</span>)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Today's card: the answer at a glance and the top rows, each with its reason type. */
export function BestBetsToday({ part: kept }: { part: BestBetsPart | undefined }) {
  const now = useMinute();
  const part = kept ? shownBest(kept, now).part : undefined;
  if (!part) return <p className="text-muted">The best-bets list has not been worked out yet.</p>;
  const top = part.rows.slice(0, 3);
  if (part.one && top.length) return <TodayShort rows={part.rows} top={top} now={now} easy={part.easy} />;
  return (
    <>
      <p className="text-xs text-muted">{part.header.lockIns === 0 ? "No true lock-in right now" : `${part.header.lockIns} true ${part.header.lockIns === 1 ? "lock-in" : "lock-ins"}`} · {part.header.outsideGaps} outside-view {part.header.outsideGaps === 1 ? "gap" : "gaps"} beyond cost · {part.header.modelFlags} model {part.header.modelFlags === 1 ? "flag" : "flags"} · {part.header.setAside} set aside</p>
      {top.length ? (
        <ul>
          {top.map((r) => (
            <li key={r.key} className="py-0.5" title={r.reason.sentence}>
              <span className="num text-muted">#{r.rank}</span> <strong>{r.reason.label}</strong> · {r.name} · <span className="num">{glanceCost(r, (v) => VENUE[v] ?? v)}</span> <span className="text-muted">({r.tested.badge.toLowerCase()})</span>
              <CheapLeg r={r} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">Nothing clears any reason right now.</p>
      )}
    </>
  );
}
