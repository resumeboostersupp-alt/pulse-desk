// The growth card, as ONE component (under10all, 2026-12-12; owner 2026-12-09: "Can you make this info appear when you
// click on the ticket and make sure that you can add this to each stock we have that is under or goes under 10 bucks").
//
//   <GrowthCard row={...} />            draws a card from a row a list already holds (the Under $10 lists);
//   <GrowthCardFor symbol="ECVT" />     loads the same row for ANY US stock (growth-card.server.ts growthCardFor) and
//                                       draws the same card: the market page's Company tab, and any drawer;
//   <GrowthCardSummary symbol="ECVT" /> the card's top line and one line of figures, for a page's summary.
//
// One fetch per company per five minutes, shared by the three. Display only: store figures in, no figure decided here.
import { SecHoldNote } from "@/components/source-hold";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChanceHistoryNote } from "@/components/models5-lines";
import { useServerFn } from "@tanstack/react-start";
import { newYorkNow } from "@/lib/nyse-calendar";
import { loadGrowthCard, type GrowthCard as GrowthCardData, type GrowthCardLoad } from "@/lib/growth-card.functions";
import type { CardRow } from "@/lib/growth-card";
import { AMBER, BADGE_LOOK, GrowthRowCard, useExplosiveStages, type RowExtras } from "@/components/growth-row";
import { useCatalystIndex } from "@/components/catalysts";
import { useSqueezeMap } from "@/components/squeeze-watch";
import { Pill } from "@/components/ui/pill";
import { PANEL_EVENT } from "@/components/ui/page-tabs";
import type { SqueezeViewRow } from "@/lib/squeeze.functions";

type LivePrices = Record<string, { price: number; asOf: number | null }>;

/** The card itself: one company's row, drawn the same wherever it is opened. */
export function GrowthCard({ row, live, day, today, extras, sq, compact = false, children }: { row: CardRow; live?: LivePrices; /** The session the row's close is from. */ day: string | null; today: string; extras: RowExtras; sq: Map<string, SqueezeViewRow> | null; compact?: boolean; children?: ReactNode }) {
  return (
    <GrowthRowCard r={row} live={live} day={day} today={today} extras={extras} sq={sq} compact={compact}>
      {children}
    </GrowthRowCard>
  );
}

// ------------------------------------------------------------------ the loader's hook

const KEEP_MS = 5 * 60_000;
/** A company the server has not read yet is asked about again after this long (its figures arrive within the half hour). */
const UNREAD_RETRY_MS = 20_000;
const cache = new Map<string, { at: number; load: Promise<GrowthCardLoad> }>();

/** One company's card from the store. undefined while loading. */
export function useGrowthCard(symbol: string, name?: string | null): GrowthCardLoad | undefined {
  const fetchCard = useServerFn(loadGrowthCard);
  const sym = symbol.trim().toUpperCase();
  const [state, setState] = useState<{ sym: string; load: GrowthCardLoad } | undefined>(undefined);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const kept = cache.get(sym);
    const entry = kept && Date.now() - kept.at < KEEP_MS ? kept : { at: Date.now(), load: fetchCard({ data: { symbol: sym, name: name ?? null } }).catch((): GrowthCardLoad => ({ card: null, unavailable: "The growth card did not load." })) };
    cache.set(sym, entry);
    void entry.load.then((load) => {
      if (!alive) return;
      setState({ sym, load });
      // Not read yet, or the store did not answer: look once more shortly (the Company figures block on the same page
      // reads the company's SEC file on the server, so the figures are usually there by then).
      if ((load.card?.status === "unread" || (!load.card && load.unavailable)) && again < 2) {
        timer = setTimeout(() => {
          cache.delete(sym);
          if (alive) setAgain((n) => n + 1);
        }, UNREAD_RETRY_MS * (again + 1));
      }
    });
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sym, fetchCard, again]);
  return state && state.sym === sym ? state.load : undefined;
}

const liveOf = (symbol: string, price: number | null | undefined): LivePrices | undefined => (price != null && Number.isFinite(price) && price > 0 ? { [symbol]: { price, asOf: null } } : undefined);

function useEarnings(symbol: string): { date: string; confirmed: boolean } | null {
  const e = useCatalystIndex()?.index?.recs?.[symbol.toUpperCase()]?.e;
  return useMemo(() => (e ? { date: e[0], confirmed: e[2] === 1 } : null), [e]);
}

/** Why a company has no card, in one line. */
function NoCard({ card, className = "" }: { card: GrowthCardData; className?: string }) {
  return (
    <p className={`text-sm ${card.status === "unread" ? AMBER : "text-muted"} ${className}`} data-testid="growth-card-why">
      {card.why}
    </p>
  );
}

/** Where the card's figures came from, how old the read is, and what is still to come. */
function CardFoot({ card }: { card: GrowthCardData }) {
  return (
    <p className="mt-2 text-xs text-muted">
      {card.source ? `Figures: ${card.source}` : "Figures: the site's store"}
      {card.readAt ? `, read ${card.readAt.slice(0, 10)}` : ""}.
      {card.closeDay ? ` Close of ${card.closeDay} from ${card.closeSource}.` : " No stored close for this symbol yet."}
      {card.queued ? " The latest report's evidence has not been read for this company yet: it is in line for the server's next SEC pass; nothing is fetched from your browser." : ""}<SecHoldNote />
      {` The growth estimate is read against the test's results for ${card.small ? "small companies (priced under $10, or under $100 million of yearly revenue)" : "all companies"}.`}
      {" "}This is the same card the Under $10 tab shows. A description of filed figures with a labelled estimate; no advice.
    </p>
  );
}

/**
 * The whole card for any US stock (the market page's Company tab). Says why when the company has no usable quarters,
 * and "figures being fetched" when it has never been read (it is queued on the server; the browser fetches nothing).
 */
export function GrowthCardFor({ symbol, name, price, heading = true }: { symbol: string; name?: string | null; /** The page's live price, when it has one. */ price?: number | null; heading?: boolean }) {
  const load = useGrowthCard(symbol, name);
  const sq = useSqueezeMap();
  const stages = useExplosiveStages();
  const earnings = useEarnings(symbol);
  const today = newYorkNow(Date.now()).day; // the New York day, as the lists use
  const card = load?.card ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4" data-testid="growth-card">
      {heading && <h2 className="text-lg font-semibold">Is the business growing?</h2>}
      {heading && <p className="mt-1 text-sm text-muted">Revenue quarter by quarter, whether the growth is expected to continue, margins, cash, runway, share count, headlines and the latest report's evidence, from {symbol.toUpperCase()}&apos;s own filings.</p>}
      {load === undefined && <p className="mt-3 text-sm text-muted">Loading…</p>}
      {load && !card && <p className="mt-3 text-sm text-muted">The growth card is not available right now{load.unavailable ? `: ${load.unavailable}` : " for this symbol."}</p>}
      {card && !card.row && <NoCard card={card} className="mt-3" />}
      {card?.row && (
        <>
          {card.quartersOnFile > 0 && card.quartersOnFile < 5 && <p className="mt-2 text-xs text-muted">Only {card.quartersOnFile} quarter{card.quartersOnFile === 1 ? "" : "s"} of revenue on file (a recent listing, or a company new to quarterly reports), so growth on a year ago cannot be judged yet.</p>}
          <ul className="mt-3 grid grid-cols-1 gap-2">
            <GrowthCard row={card.row} live={liveOf(card.row.symbol, price)} day={card.closeDay} today={today} extras={{ earnings, stages }} sq={sq} />
          </ul>
          <CardFoot card={card} />
        </>
      )}
    </section>
  );
}

/**
 * Two lines for a page's summary (the market page, above its tabs): the card's own top line with its badges, then the
 * latest quarter, runway and share count. Pressing "Full card" opens the page's Company tab.
 */
export function GrowthCardSummary({ symbol, name, panel = "company" }: { symbol: string; name?: string | null; /** The page tab that holds the full card. */ panel?: string }) {
  const load = useGrowthCard(symbol, name);
  const card = load?.card ?? null;
  if (load === undefined) return <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">Is the business growing? Loading…</p>;
  if (!card) return null;
  const o = card.row?.outlook ?? null;
  const b = o ? BADGE_LOOK[o.badge] : null;
  const split = !!o?.range && o.rangeBadge != null;
  const rb = o && split ? BADGE_LOOK[o.rangeBadge as keyof typeof BADGE_LOOK] : null;
  const look = o ? (o.notATrend ? AMBER : o.firm ? (o.tone === "supports" ? "text-up" : o.tone === "warns" ? "text-down" : "") : "") : "";
  const open = () => {
    window.dispatchEvent(new CustomEvent(PANEL_EVENT, { detail: panel }));
    // The card sits a little way down that tab.
    window.setTimeout(() => document.querySelector("[data-testid='growth-card']")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm" data-testid="growth-summary">
      {!card.row ? (
        <p>
          <span className="font-medium">Is the business growing? </span>
          <span className={card.status === "unread" ? AMBER : "text-muted"}>{card.why}</span>
        </p>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
            {o && b ? (
              <>
                <span>
                  <span className="text-muted">Revenue growth: </span>
                  <span className={`font-semibold ${look}`}>{o.verdict}</span>
                  {o.chance && <span> ({o.chance})</span>}
                  {!split && o.range && <span> ({o.range})</span>}
                </span>
                <Pill tone={b.tone} title={o.badgeTitle}>{split && o.chance ? `chance: ${b.label}` : b.label}</Pill>
                {split && rb && (
                  <>
                    <span>
                      {o.range?.startsWith("expected") ? `next quarter's revenue against the same quarter a year ago: ${o.range}` : o.range}
                      <span className="text-muted">{o.rangeBadge === "passed" ? " (8 in 10 past cases landed inside)" : ""}</span>
                    </span>
                    <Pill tone={rb.tone} title={o.rangeBadgeTitle ?? undefined}>range: {rb.label}</Pill>
                  </>
                )}
                {o.conflict && <span className={`basis-full text-xs ${AMBER}`} data-testid="growth-summary-conflict">{o.conflict}</span>}
                {o.chance && o.estimate?.pGrow != null && <span className="basis-full"><ChanceHistoryNote id="G" issued={o.estimate.pGrow} /></span>}
              </>
            ) : (
              <span className="text-muted">Revenue growth: no reading for this company.</span>
            )}
          </p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted">
            <span>{card.business}</span>
            <button type="button" onClick={open} className="min-h-8 underline decoration-border underline-offset-2 hover:text-fg hover:decoration-fg">
              Full card: revenue bars, cash, headlines, evidence
            </button>
          </p>
        </>
      )}
    </div>
  );
}
