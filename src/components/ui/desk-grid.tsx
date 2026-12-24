import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Columns3, Pin, PinOff, RotateCcw } from "lucide-react";
import {
  DENSITY_KEY,
  LAYOUT_KEY,
  MY_DESK_KEY,
  freshnessChip,
  isPinned,
  movePin,
  nextSpan,
  readDensity,
  readLayout,
  readPinned,
  resetTab,
  setCardPref,
  spanLabel,
  spanOf,
  togglePin,
  type Density,
  type Layout,
  type PinnedCard,
  type Span,
} from "@/lib/desk-layout";
import { cycleMs } from "@/components/ui/read-at-text";
import { useAgeClock } from "@/components/ui/read-at";
import { useCardShown, usePageView } from "@/components/ui/page-views";
import { foldsInAll, nextBuilt, viewForCard } from "@/lib/page-views";
import type { Tab } from "@/lib/nav";
import { WANT_EVENT } from "@/lib/go-event";

/**
 * The dashboard grid (UI round 5, 2026-12-08). From 1280 px a tab's cards sit on 12 columns; each card can be widened,
 * narrowed, folded and pinned to My desk, and the choice is kept in this browser per tab. Below 1280 px cards stack.
 *
 *   <DeskLayoutProvider>            (once, around the app)
 *     <DeskGrid tab="crypto">
 *       <DeskCard tab="crypto" id="mood" title="Crypto mood" span={6} at={iso} every="5 min">…</DeskCard>
 *     </DeskGrid>
 *
 * Every card gets the same freshness chip (live / delayed N min / updated N min ago / stale since) when its time is
 * known. Very tall cards (`cap`) scroll inside the card past about a screen, with "Show all" to let them run full
 * length; no row is dropped.
 */

type Ctx = {
  layout: Layout;
  setPref: (tab: string, card: string, change: { span?: Span; collapsed?: boolean }) => void;
  reset: (tab: string) => void;
  pins: PinnedCard[];
  pin: (tab: string, card: string) => void;
  move: (tab: string, card: string, by: -1 | 1) => void;
  density: Density;
  setDensity: (d: Density) => void;
};

const DeskCtx = createContext<Ctx | null>(null);

const store = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* private mode: the choice lasts this visit */
    }
  },
};

export function DeskLayoutProvider({ children }: { children: ReactNode }) {
  const [layout, setLayout] = useState<Layout>({});
  const [pins, setPins] = useState<PinnedCard[]>([]);
  const [density, setDensityState] = useState<Density>("compact");
  // Read after the first paint, so the server's HTML and the first client render agree.
  useEffect(() => {
    setLayout(readLayout(store.get(LAYOUT_KEY)));
    setPins(readPinned(store.get(MY_DESK_KEY)));
    setDensityState(readDensity(store.get(DENSITY_KEY)));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);
  const setPref = useCallback<Ctx["setPref"]>((tab, card, change) => {
    setLayout((was) => {
      const next = setCardPref(was, tab, card, change);
      store.set(LAYOUT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const reset = useCallback((tab: string) => {
    setLayout((was) => {
      const next = resetTab(was, tab);
      store.set(LAYOUT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const pin = useCallback((tab: string, card: string) => {
    setPins((was) => {
      const next = togglePin(was, tab, card);
      store.set(MY_DESK_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const move = useCallback((tab: string, card: string, by: -1 | 1) => {
    setPins((was) => {
      const next = movePin(was, tab, card, by);
      store.set(MY_DESK_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const setDensity = useCallback((d: Density) => {
    setDensityState(d);
    store.set(DENSITY_KEY, d);
  }, []);
  const value = useMemo(() => ({ layout, setPref, reset, pins, pin, move, density, setDensity }), [layout, setPref, reset, pins, pin, move, density, setDensity]);
  return <DeskCtx.Provider value={value}>{children}</DeskCtx.Provider>;
}

/** The layout state; outside a provider the cards still draw, with nothing remembered. */
export function useDeskLayout(): Ctx {
  const ctx = useContext(DeskCtx);
  return (
    ctx ?? {
      layout: {},
      setPref: () => {},
      reset: () => {},
      pins: [],
      pin: () => {},
      move: () => {},
      density: "compact",
      setDensity: () => {},
    }
  );
}

/** The 12-column grid for one tab, with "Reset layout" when the reader has changed anything on it. */
export function DeskGrid({ tab, children, className = "", label }: { tab: string; children: ReactNode; className?: string; label?: string }) {
  const { layout, reset } = useDeskLayout();
  const changed = !!layout[tab] && Object.keys(layout[tab]).length > 0;
  return (
    <div className={className}>
      <div className="desk-grid" role="region" aria-label={label ?? "Cards on this page"}>
        {children}
      </div>
      {changed && (
        <div className="mt-2 flex justify-end">
          <button type="button" onClick={() => reset(tab)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted hover:bg-surface-2 hover:text-fg">
            <RotateCcw size={12} aria-hidden="true" /> Reset this page&apos;s layout
          </button>
        </div>
      )}
    </div>
  );
}

/** The freshness chip on its own (cards, KPI tiles). */
export function FreshChip({ at, every, live, delayMin, className = "" }: { at?: number | string | null; every?: string; live?: boolean; delayMin?: number | null; className?: string }) {
  const now = useAgeClock(at);
  const s = freshnessChip({ at, everyMs: every ? cycleMs(every) : null, live, delayMin, now });
  if (!s) return null;
  const dot = { live: "bg-up motion-safe:animate-pulse", ok: "bg-up", late: "bg-warn", delayed: "bg-warn", stale: "bg-down" }[s.tone];
  return (
    <span data-asof={s.tone === "stale" ? "red" : s.tone === "late" ? "amber" : "fresh"} className={`fresh-chip ${s.tone === "stale" ? "text-down" : s.tone === "delayed" || s.tone === "late" ? "text-warn" : "text-muted"} ${className}`} title={s.title} suppressHydrationWarning>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
      {s.text}
    </span>
  );
}

const CAP_PX = 880;
/** tabs42: the height a capped card is cut at on a screen this tall: the stylesheet's min(880px, 75vh). */
const capOf = (screenH: number) => Math.min(CAP_PX, Math.round(screenH * 0.75));

/**
 * One card on the grid. `id` is unique within its tab; `span` is its default width (the reader's choice wins).
 * `title` names the card when it is folded and on My desk. `pinnable` cards can be pinned to My desk (they must be in
 * the desk's card list to draw there). `origin` labels a card shown away from its own tab (My desk).
 */
export function DeskCard({
  tab,
  id,
  title,
  span = 12,
  at,
  every,
  live,
  delayMin,
  cap = false,
  pinnable = true,
  origin,
  onOrigin,
  quiet = false,
  children,
}: {
  tab: string;
  id: string;
  title: string;
  span?: Span;
  at?: number | string | null;
  every?: string;
  live?: boolean;
  delayMin?: number | null;
  cap?: boolean;
  pinnable?: boolean;
  origin?: string;
  onOrigin?: () => void;
  /** Nothing to say today (tabs1): kept mounted but not drawn; the page names it in its "Quiet today" line. */
  quiet?: boolean;
  children: ReactNode;
}) {
  const { layout, setPref, pins, pin, move } = useDeskLayout();
  const width = spanOf(layout, tab, id, span);
  // tabs7-b: in Everything on a tab that folds there (Explosive), a card of another sub-tab starts folded and is built
  // the first time it is opened, or when a search or an old link names something inside it.
  const pv = usePageView();
  const allFold = pv.tab === tab && foldsInAll(tab, viewForCard(tab as Tab, id), pv.active);
  const [allOpen, setAllOpen] = useState(false);
  const folded = !!layout[tab]?.[id]?.collapsed || (allFold && !allOpen);
  // My desk's cards are keyed "fromTab:card"; pinning there unpins the original.
  const [pinTab, pinCard] = tab === "desk" && id.includes(":") ? (id.split(":", 2) as [string, string]) : [tab, id];
  const pinned = isPinned(pins, pinTab, pinCard);
  // nav2: a card belongs to one of its page's sub-tabs (src/lib/page-views.ts); it stays mounted while another is open.
  const inView = useCardShown(tab, id);
  // nextlevel bet 6 (performance budget): a card in a sub-tab not yet opened is not built and does not ask for its
  // data; it is built the first time its sub-tab (or Everything) is shown, or when a search or an old link names
  // something inside it, and then stays built.
  const builtRef = useRef(inView.shown);
  const [wanted, setWanted] = useState(false);
  builtRef.current = nextBuilt(builtRef.current, inView.shown, wanted);
  const built = builtRef.current;
  useEffect(() => {
    if (built) return;
    const onWant = () => setWanted(true);
    window.addEventListener(WANT_EVENT, onWant, { once: true });
    return () => window.removeEventListener(WANT_EVENT, onWant);
  }, [built]);
  useEffect(() => {
    if (!allFold || allOpen) return;
    const onWant = () => setAllOpen(true);
    window.addEventListener(WANT_EVENT, onWant, { once: true });
    return () => window.removeEventListener(WANT_EVENT, onWant);
  }, [allFold, allOpen]);
  const body = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [all, setAll] = useState(false);
  // tabs42: the cap is the stylesheet's min(880 px, 75% of the screen) (.desk-capped). The hold and the "tall" test
  // used 880 px alone, so on a 900 px screen a long card was held at 920 px and then cut to 675 px (equity/directory
  // wide moved 0.42, live check 51589205865). Both now read the cap the card will really get; set before first paint.
  const [capPx, setCapPx] = useState(CAP_PX);
  useLayoutEffect(() => {
    if (!cap || folded) return;
    const el = body.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const capNow = capOf(window.innerHeight);
      setCapPx(capNow);
      setTall(el.scrollHeight > capNow + 40);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
  }, [cap, folded, built]);
  const capped = cap && tall && !all;
  // tabs12: a capped card's height is held from its first paint. The cap used to be set only after the card had drawn
  // in full and been measured, so it grew to its whole length and then shrank to the cap (the page under it moved 400
  // to 700 px up: Explosive, Under $10, Crypto in the live check of f9861f49). Until it is measured tall, the body is
  // held at the cap and the line (clipped, not a scroll box, so sticky headers still work); then it scrolls as before.
  const holding = cap && !tall && !all;
  return (
    <div className="desk-card" style={{ ["--span" as string]: width }} data-card={`${tab}:${id}`} data-view={inView.view?.split(" ")[0]} data-panel={inView.view?.split(" ")[0]} data-quiet={quiet ? "true" : undefined} hidden={!inView.shown || quiet}>
      <div className="desk-rail">
        <div className="flex min-w-0 items-center gap-2">
          {(folded || origin) && <span className="truncate text-xs font-medium text-fg">{title}</span>}
          {origin && (
            <button type="button" onClick={onOrigin} className="shrink-0 text-xs text-muted underline-offset-2 hover:text-primary hover:underline">
              from {origin}
            </button>
          )}
          {!folded && <FreshChip at={at} every={every} live={live} delayMin={delayMin} />}
        </div>
        <div className="desk-tools" role="group" aria-label={`${title}: card controls`}>
          {tab === "desk" && (
            <>
              <button type="button" className="desk-btn" onClick={() => move(pinTab, pinCard, -1)} aria-label={`Move ${title} up`} title="Move up">
                <ChevronUp size={14} aria-hidden="true" />
              </button>
              <button type="button" className="desk-btn" onClick={() => move(pinTab, pinCard, 1)} aria-label={`Move ${title} down`} title="Move down">
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            </>
          )}
          <button type="button" className="desk-btn desk-wide-only" onClick={() => setPref(tab, id, { span: nextSpan(width) })} aria-label={`${title}: width ${spanLabel(width)}, press for ${spanLabel(nextSpan(width))}`} title={`${spanLabel(width)} (press to change)`}>
            <Columns3 size={14} aria-hidden="true" />
            <span className="text-[11px]">{({ 4: "⅓", 6: "½", 8: "⅔", 12: "Full" } as const)[width]}</span>
          </button>
          {pinnable && (
            <button type="button" className={`desk-btn ${pinned ? "text-primary" : ""}`} onClick={() => pin(pinTab, pinCard)} aria-pressed={pinned} aria-label={pinned ? `Unpin ${title} from My desk` : `Pin ${title} to My desk`} title={pinned ? "Unpin from My desk" : "Pin to My desk"}>
              {pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
            </button>
          )}
          <button type="button" className="desk-btn" onClick={() => (allFold && !allOpen && !layout[tab]?.[id]?.collapsed ? setAllOpen(true) : setPref(tab, id, { collapsed: !folded }))} aria-expanded={!folded} aria-label={folded ? `Show ${title}` : `Fold ${title}`} title={folded ? "Show" : "Fold"}>
            {folded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
          </button>
        </div>
      </div>
      {!folded && (
        <>
          <div ref={body} data-cap-hold={holding ? "" : undefined} className={`desk-body ${capped ? "desk-capped" : ""}`} style={capped ? { maxHeight: capPx } : holding ? { maxHeight: capPx + 40, overflow: "clip", position: "relative" } : undefined} tabIndex={capped ? 0 : undefined} aria-label={capped ? `${title}, scrolls` : undefined}>
            {built ? children : null}
          </div>
          {cap && tall && (
            <button type="button" onClick={() => setAll((on) => !on)} aria-expanded={all} className="desk-more">
              {all ? "Scroll inside the card again" : "Show the whole card"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
