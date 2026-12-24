import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { scrollRow, useScrollShadows } from "@/components/ui/scroll-shadows";
import { WANT_EVENT } from "@/lib/go-event";
import type { Tab } from "@/lib/nav";
import { ALL_VIEW, VIEWS_KEY, cardShownIn, VIEW_PARAM, digitView, foldsInAll, readRemembered, resolveView, viewForAnchor, viewForCard, viewWhenDefaultEmpty, viewsOf, openedByDefault, withRemembered, type ViewDef } from "@/lib/page-views";
import { sectionSlug } from "@/lib/palette";
import { firstView } from "@/lib/first-view";

/**
 * One page pattern for every tab (nav2, 2026-12-08; owner: "have to scroll too much"). A tab's sections become
 * sub-tabs under its header: one section on screen at a time instead of a long stack, with "Everything" keeping the
 * old long view. The pieces:
 *
 *   <PageViewsProvider tab={tab}>        once, around the page (desk.tsx)
 *     …the tab's header…
 *     <ViewBar />                        the sticky sub-tab bar (a direct child of the page's tall column)
 *     <View k="events">…</View>          a section; shown when its sub-tab (or Everything) is open
 *
 * A View mounts the first time its sub-tab (or Everything) opens and then stays mounted, hidden while another is open
 * (ux1: page weight; the search reads the generated site map, and a search or link naming something inside a part not
 * yet mounted mounts it). The open sub-tab lives in the address (?v=events), is remembered per tab in this browser, and
 * switches with the keys 1 to 9 (0 opens Everything). An old #anchor or a search hit inside a closed sub-tab opens it
 * first. The tabs and their sub-tabs are listed in src/lib/page-views.ts.
 */
export const PANEL_EVENT = "pulse-desk:open-panel";

/** Sent to open a sub-tab of a tab (the search, a link); kept until that tab's page is up if it is not open yet. */
const VIEW_EVENT = "pulse-desk:set-view";
let pendingView: { tab: string; key: string } | null = null;
export function requestView(tab: Tab, key: string) {
  pendingView = { tab, key };
  window.dispatchEvent(new CustomEvent(VIEW_EVENT));
}

/** Open the sub-tab that holds something the reader asked for (a "see the proof" button), without changing what is remembered. */
export function openPanel(key: string) {
  window.dispatchEvent(new CustomEvent(PANEL_EVENT, { detail: key }));
}

type Ctx = {
  tab: Tab | null;
  views: readonly ViewDef[];
  active: string;
  /** True on "Everything": parts that have a compact form draw their long one. */
  all: boolean;
  setActive: (key: string) => void;
  /** The page says whether its default sub-tab has anything today (tabs1: see DefaultIsEmpty). */
  defaultEmpty: (empty: boolean) => void;
  /** bets4: the deferred parts (View `defer`) the reader has opened on Everything this visit of the tab. */
  opened: ReadonlySet<string>;
  openDeferred: (key: string) => void;
};
const NO_KEYS: ReadonlySet<string> = new Set();
const none: Ctx = { tab: null, views: [], active: ALL_VIEW, all: true, setActive: () => {}, defaultEmpty: () => {}, opened: NO_KEYS, openDeferred: () => {} };
const ViewCtx = createContext<Ctx>(none);

/** The open sub-tab of the page (outside a provider: Everything, so every part draws in full). */
export const usePageView = () => useContext(ViewCtx);

const storeGet = () => {
  try {
    return window.localStorage.getItem(VIEWS_KEY);
  } catch {
    return null;
  }
};

export function PageViewsProvider({ tab, children, onChange, initialView = null }: { tab: Tab; children: ReactNode; onChange?: (tab: Tab, view: ViewDef | null) => void; /** tabs21: the address's ?v= as the server read it, so the server and the first paint draw the asked sub-tab (it was the default until the effect below ran at hydration, and a long default swapped out moved everything under it). */ initialView?: string | null }) {
  const def = viewsOf(tab);
  const views = def?.views ?? [];
  const [state, setState] = useState<{ tab: Tab; key: string }>(() => ({ tab, key: firstView(tab, initialView) }));
  // Whether the open sub-tab is there only because it is the default (nothing asked for it): only then may an empty
  // default give way to the tab's `whenEmpty` sub-tab.
  const byDefault = useRef(true);
  // What the page last said about its default (a page's effects run before this provider's, so it is kept here and
  // read again once the opening sub-tab is known).
  const lastEmpty = useRef<{ tab: Tab; empty: boolean } | null>(null);
  // A tab change draws the new tab's default at once (never the last tab's sub-tab), then the effect reads the address.
  const active = state.tab === tab ? state.key : def?.fallback ?? ALL_VIEW;
  const write = useCallback(
    (key: string, remember: boolean) => {
      byDefault.current = false;
      setState({ tab, key });
      if (!def) return;
      try {
        if (remember) window.localStorage.setItem(VIEWS_KEY, JSON.stringify(withRemembered(readRemembered(storeGet()), tab, key)));
      } catch {
        /* private mode: the choice lasts this visit */
      }
      // After the desk has written the tab into the address (its effect runs after this one).
      window.setTimeout(() => {
        try {
          const url = new URL(window.location.href);
          const urlTab = url.searchParams.get("tab") ?? "today";
          if (urlTab !== tab) return;
          if (key === def.fallback) url.searchParams.delete(VIEW_PARAM);
          else url.searchParams.set(VIEW_PARAM, key);
          const next = `${url.pathname}${url.search}${url.hash}`;
          if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", next);
        } catch {
          /* the address stays as it was */
        }
      }, 0);
    },
    [tab, def],
  );
  // tabs38: the sub-tab the route read from the address before the first paint (initialView), taken once. A moved
  // sub-tab's old address (?tab=record&v=edge) still names the old page when the effect below first runs, because
  // the desk's own address effect (which rewrites it to ?tab=report&v=edge) runs after this child's. In a production
  // build nothing re-runs it, so the page fell back to its default and the address lost v=edge (live check
  // "moved:record/edge" on build d17e5552). A development build's double effects hid this from the local probe.
  const fromRoute = useRef<string | null>(initialView);
  // On opening a tab: the address's ?v= when the address is for this tab, else an old #anchor's sub-tab, else the one
  // remembered for the tab, else its default.
  useEffect(() => {
    if (!def) {
      setState({ tab, key: ALL_VIEW });
      return;
    }
    const url = new URL(window.location.href);
    const forThis = (url.searchParams.get("tab") ?? "today") === tab || (tab === "markets" && url.searchParams.has("s"));
    const hash = decodeURIComponent(url.hash.slice(1));
    const fromHash = forThis && hash ? viewForAnchor(tab, hash) : null;
    const asked = pendingView?.tab === tab ? pendingView.key : null;
    if (asked) pendingView = null;
    const routed = fromRoute.current;
    fromRoute.current = null;
    const chosen = asked ?? (forThis ? url.searchParams.get(VIEW_PARAM) : null) ?? routed;
    const remembered = fromHash ?? readRemembered(storeGet())[tab] ?? null;
    const key = resolveView(tab, chosen, remembered);
    write(key, false);
    byDefault.current = openedByDefault(tab, chosen, remembered);
    if (lastEmpty.current?.tab === tab) {
      const to = viewWhenDefaultEmpty(tab, { active: key, byDefault: byDefault.current, empty: lastEmpty.current.empty });
      if (to) {
        byDefault.current = false;
        setState({ tab, key: to });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  const activeRef = useRef(active);
  activeRef.current = active;
  const openDeferredRef = useRef<(key: string) => void>(() => {});
  // Back and forward re-read the address.
  useEffect(() => {
    if (!def) return;
    const onPop = () => {
      const url = new URL(window.location.href);
      if ((url.searchParams.get("tab") ?? "today") !== tab) return;
      setState({ tab, key: resolveView(tab, url.searchParams.get(VIEW_PARAM), null) });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [tab, def]);
  // A jump to a heading or an id inside a closed sub-tab opens it (page-sections.tsx sends the panel's name); an id
  // the page has not drawn at all (a row that only the long view draws) opens its registered sub-tab, else Everything.
  useEffect(() => {
    if (!def) return;
    const keys = [...def.views.map((v) => v.key), ALL_VIEW];
    const onPanel = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (typeof key === "string" && keys.includes(key) && activeRef.current !== ALL_VIEW && key !== activeRef.current) write(key, false);
      // bets4: on Everything, a part held back behind its "Show …" button opens in place.
      else if (typeof key === "string" && keys.includes(key) && activeRef.current === ALL_VIEW) openDeferredRef.current(key);
    };
    let asked = 0;
    let askedFor = "";
    const onWant = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id !== "string" || !id) return;
      const known = viewForAnchor(tab, id);
      if (known && known !== activeRef.current && activeRef.current !== ALL_VIEW) return write(known, false);
      if (known) return;
      if (askedFor !== id) {
        askedFor = id;
        asked = 0;
      }
      // Asked for three times (about 3 s) and still not on the page: the long view draws everything.
      if (++asked >= 3 && activeRef.current !== ALL_VIEW && !document.getElementById(id)) write(ALL_VIEW, false);
    };
    const onAsk = () => {
      if (pendingView?.tab !== tab) return;
      const key = resolveView(tab, pendingView.key, activeRef.current);
      pendingView = null;
      write(key, false);
    };
    window.addEventListener(VIEW_EVENT, onAsk);
    window.addEventListener(PANEL_EVENT, onPanel);
    window.addEventListener(WANT_EVENT, onWant);
    return () => {
      window.removeEventListener(VIEW_EVENT, onAsk);
      window.removeEventListener(PANEL_EVENT, onPanel);
      window.removeEventListener(WANT_EVENT, onWant);
    };
  }, [tab, def, write]);
  // An old section address (#sec-short-squeeze-watch): its heading may sit in a closed sub-tab, where it has no id yet.
  useEffect(() => {
    if (!def) return;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash.startsWith("sec-")) return;
    const want = hash.slice(4).replace(/-\d+$/, "");
    let tries = 0;
    const timer = window.setInterval(() => {
      const main = document.getElementById("main");
      if (++tries > 40 || !main || main.dataset.tab !== tab) return window.clearInterval(timer);
      if (document.getElementById(hash)) return window.clearInterval(timer);
      // ux1: sub-tabs mount on first open, so a heading in one not opened yet is not drawn: ask them to mount.
      if (tries === 3) window.dispatchEvent(new CustomEvent(WANT_EVENT, { detail: hash }));
      for (const h of main.querySelectorAll<HTMLElement>("h2")) {
        const slug = sectionSlug((h.textContent ?? "").replace(/\s+/g, " ").trim());
        if (slug !== want && slug !== hash.slice(4)) continue;
        const panel = h.closest<HTMLElement>("[data-view][hidden]");
        if (panel?.dataset.view && activeRef.current !== ALL_VIEW) write(panel.dataset.view, false);
        window.clearInterval(timer);
        window.setTimeout(() => h.scrollIntoView({ block: "start" }), 120);
        return;
      }
    }, 300);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  // Keys 1 to 9 open the first nine sub-tabs, 0 opens Everything; never while typing or with a modifier held.
  useEffect(() => {
    if (!def) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const t = event.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest("[role=dialog], [role=listbox], [role=menu]"))) return;
      const key = digitView(tab, event.key);
      if (!key) return;
      event.preventDefault();
      write(key, true);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, def, write]);
  useEffect(() => {
    onChange?.(tab, views.find((v) => v.key === active) ?? (def && active === ALL_VIEW ? { key: ALL_VIEW, label: "Everything" } : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, active]);
  const setActive = useCallback((key: string) => write(key, true), [write]);
  const defaultEmpty = useCallback(
    (empty: boolean) => {
      lastEmpty.current = { tab, empty };
      const to = viewWhenDefaultEmpty(tab, { active: activeRef.current, byDefault: byDefault.current, empty });
      // Not remembered and not written into the address: tomorrow, with pairs again, the default opens as before.
      if (to) {
        byDefault.current = false;
        setState({ tab, key: to });
      }
    },
    [tab],
  );
  // bets4: parts opened on Everything, per tab (a tab change starts with none open).
  const [openedState, setOpened] = useState<{ tab: Tab; keys: ReadonlySet<string> }>({ tab, keys: NO_KEYS });
  const opened = openedState.tab === tab ? openedState.keys : NO_KEYS;
  const openDeferred = useCallback(
    (key: string) => setOpened((o) => (o.tab === tab && o.keys.has(key) ? o : { tab, keys: new Set([...(o.tab === tab ? o.keys : []), key]) })),
    [tab],
  );
  openDeferredRef.current = openDeferred;
  const value = useMemo<Ctx>(() => ({ tab, views, active, all: active === ALL_VIEW, setActive, defaultEmpty, opened, openDeferred }), [tab, views, active, setActive, defaultEmpty, opened, openDeferred]);
  return <ViewCtx.Provider value={value}>{children}</ViewCtx.Provider>;
}

/**
 * The sub-tab bar. It follows the reader down the page (it must be a direct child of the page's tall column to do
 * so). On a phone the row scrolls sideways with a fade at the cut edge. Draws nothing on a tab with no sub-tabs.
 */
export function ViewBar({ className = "", counts }: { className?: string; /** A small count beside a sub-tab (rows waiting in it). */ counts?: Readonly<Record<string, number | null | undefined>> }) {
  const { tab, views, active, setActive } = usePageView();
  const row = useRef<HTMLDivElement>(null);
  const shadows = useScrollShadows(row, `${tab}|${views.length}`);
  useEffect(() => {
    const strip = row.current;
    const chip = strip?.querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"]`);
    if (!strip || !chip) return;
    const left = chip.offsetLeft - strip.offsetLeft;
    const right = left + chip.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollTo({ left: Math.max(0, left - 24) });
    else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: right - strip.clientWidth + 24 });
  }, [active]);
  if (!tab || !views.length) return null;
  // A sub-tab off the row (tabs1) shows only while it is the open one, so its reader is never left without a tab lit.
  const all: ViewDef[] = [...views.filter((v) => !v.offBar || v.key === active), { key: ALL_VIEW, label: "Everything", hint: "The whole page in one long view, as it was" }];
  const pick = (key: string) => {
    setActive(key);
    // A sub-tab opens at its top: if the bar has stuck, bring the page back so the bar sits just under the header.
    const bar = row.current?.closest<HTMLElement>("[data-views]");
    const head = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--desk-head")) || 56;
    if (bar && bar.getBoundingClientRect().top <= head + 1) {
      const anchor = bar.previousElementSibling ?? bar;
      window.requestAnimationFrame(() => window.scrollTo({ top: Math.max(0, window.scrollY + anchor.getBoundingClientRect().bottom - head - 1) }));
    }
  };
  const move = (by: number) => {
    const i = all.findIndex((v) => v.key === active);
    const next = all[(i + by + all.length) % all.length].key;
    pick(next);
    row.current?.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(next)}"]`)?.focus();
  };
  return (
    <div data-views="" data-all={active === ALL_VIEW ? "true" : undefined} className={`view-bar ${className}`}>
      {(shadows === "fade-l" || shadows === "fade-lr") && (
        <button type="button" onClick={() => scrollRow(row.current, -1)} aria-label="Earlier sub-tabs" tabIndex={-1} className="hidden h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg sm:grid">
          <ChevronLeft size={15} aria-hidden="true" />
        </button>
      )}
      <div
        ref={row}
        role="tablist"
        aria-label="Sections of this page"
        className={`no-scrollbar flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto ${shadows}`}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") move(1);
          else if (e.key === "ArrowLeft") move(-1);
          else if (e.key === "Home") pick(all[0].key);
          else if (e.key === "End") pick(ALL_VIEW);
          else return;
          e.preventDefault();
        }}
      >
        {all.map((v, i) => (
          <button
            key={v.key}
            type="button"
            role="tab"
            data-key={v.key}
            id={`view-tab-${v.key}`}
            aria-selected={active === v.key}
            tabIndex={active === v.key ? 0 : -1}
            title={`${v.hint ?? v.label}${v.key === ALL_VIEW ? " (key 0)" : i < 9 ? ` (key ${i + 1})` : ""}`}
            onClick={() => pick(v.key)}
            className="view-tab"
          >
            {v.label}
            {counts?.[v.key] != null && (counts[v.key] as number) > 0 ? <span className="ml-1.5 rounded bg-surface-3 px-1.5 text-[11px] text-muted">{(counts[v.key] as number).toLocaleString("en-US")}</span> : null}
          </button>
        ))}
      </div>
      {(shadows === "fade-r" || shadows === "fade-lr") && (
        <button type="button" onClick={() => scrollRow(row.current, 1)} aria-label="More sub-tabs" tabIndex={-1} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/**
 * One section of a page: displayed when its sub-tab or Everything is open, mounted on first show (ux1). `k` may name several
 * sub-tabs ("events opportunities") for a part that belongs on more than one. Outside a page with sub-tabs it is a
 * plain block.
 */
/**
 * Placed by a page beside its default sub-tab: tells the bar whether that sub-tab has anything today. When it is empty
 * and nothing asked for it, the tab's `whenEmpty` sub-tab opens instead (src/lib/page-views.ts). Draws nothing.
 */
export function DefaultIsEmpty({ tab: of, empty }: { /** The page saying it: a page kept mounted while another is open (Live) must not speak for that one. */ tab: Tab; empty: boolean | null }) {
  const { tab, defaultEmpty } = usePageView();
  useEffect(() => {
    if (empty != null && tab === of) defaultEmpty(empty);
  }, [empty, tab, of, defaultEmpty]);
  return null;
}

export function View({ k, children, className = "", defer = false, eager = false }: {
  k: string;
  children: ReactNode;
  className?: string;
  /**
   * Mount only once first shown. ux1 (2026-12-14, live check: Model's every sub-tab carried 86,889 words, Exploder's
   * 18,000-36,000 on a 2,000 px page): every View now mounts the first time its sub-tab (or Everything) opens and stays
   * mounted after, so switching back is instant. The prop stays for the pages that set it; `eager` opts out.
   */
  lazy?: boolean;
  /** Mount at once even while another sub-tab is open (a part whose effects the page needs before it is opened). */
  eager?: boolean;
  /**
   * bets4: lazy, and on Everything drawn as a one-line "Show …" button until the reader opens it (or a search or link
   * asks for something inside it), so the long view's first render stays light. Its own sub-tab draws it at once.
   */
  defer?: boolean;
}) {
  const { tab, views, active, opened, openDeferred } = usePageView();
  const keys = k.split(" ");
  const onAll = active === ALL_VIEW && views.length > 0;
  const shown = !views.length || active === ALL_VIEW || keys.includes(active);
  // tabs7-b: on a tab that folds Everything (Explosive, Report, Sources) every sub-tab but the default is held there.
  const deferred = defer || (views.length > 0 && foldsInAll(tab, k, active));
  const held = deferred && onAll && !opened.has(keys[0]);
  const seen = useRef(shown && !held);
  if (shown && !held) seen.current = true;
  const isLazy = !eager || deferred;
  // A search or an old link that names something inside a part not yet mounted mounts it.
  const [, force] = useState(0);
  useEffect(() => {
    if (!isLazy || seen.current) return;
    const onWant = () => {
      seen.current = true;
      force((n) => n + 1);
    };
    window.addEventListener(WANT_EVENT, onWant, { once: true });
    return () => window.removeEventListener(WANT_EVENT, onWant);
  }, [isLazy]);
  if (isLazy && !seen.current && held && shown) {
    const def = views.find((v) => v.key === keys[0]);
    return (
      <div data-view={keys[0]} data-panel={keys[0]} data-deferred="" className={className}>
        <button type="button" onClick={() => openDeferred(keys[0])} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-dashed border-border px-4 py-2 text-left text-sm hover:bg-surface-2">
          <span className="min-w-0">
            <span className="font-medium text-fg">Show {def?.label ?? keys[0]}</span>
            {def?.hint ? <span className="block text-xs text-muted">{def.hint}</span> : null}
          </span>
          <span aria-hidden="true" className="text-primary">↓</span>
        </button>
      </div>
    );
  }
  return (
    <div data-view={keys[0]} data-panel={keys[0]} hidden={!shown} className={className}>
      {isLazy && !seen.current ? null : children}
    </div>
  );
}

/**
 * bets4: whether a sub-tab's part is (or has been) on screen: its own sub-tab is open, the page has no sub-tabs, or on
 * Everything the part is not held back (`deferred` false) or the reader opened it. Sticky: once true it stays true, so a
 * page can start a slow read (the live exchange prices) only for a part someone looks at.
 */
export function useViewLive(k: string, deferred = false): boolean {
  const { views, active, opened } = usePageView();
  const now = !views.length || active === k || (active === ALL_VIEW && (!deferred || opened.has(k)));
  const was = useRef(now);
  if (now) was.current = true;
  return was.current;
}

/**
 * A long list that scrolls inside itself while a sub-tab is open (nav2b: "lists scroll inside themselves"), so the
 * page stays a few screens tall; every row is kept. On "Everything", and on a page with no sub-tabs, it is a plain
 * block and the list runs the page's length as before. `max` is the box's height in viewport-height units.
 */
export function Boxed({ label, children, className = "", max = 68, always = false }: { label: string; children: ReactNode; className?: string; max?: number; /** Box it on a page with no sub-tabs too. */ always?: boolean }) {
  const { views, all } = usePageView();
  const on = always ? !(views.length > 0 && all) : !all;
  if (!on) return <div className={className}>{children}</div>;
  return (
    <div role="region" aria-label={`${label}, scrolls`} tabIndex={0} className={`scroll-box ${className}`} style={{ maxHeight: `${max}vh` }}>
      {children}
    </div>
  );
}

/** Whether a card of the dashboard grid belongs to the open sub-tab (cards are assigned in src/lib/page-views.ts). */
export function useCardShown(tab: string, card: string): { shown: boolean; view: string | null } {
  const { tab: here, views, active } = usePageView();
  if (!views.length || here !== tab) return { shown: true, view: null };
  const view = viewForCard(here as Tab, card);
  return { shown: cardShownIn(tab, card, here, views.map((v) => v.key), active), view };
}

/** The open sub-tab's name after the page's in the header's breadcrumb ("Kalshi › Record"). */
export function ViewCrumb({ children }: { children: (label: string) => ReactNode }) {
  const { views, active } = usePageView();
  if (!views.length) return null;
  const label = active === ALL_VIEW ? "Everything" : views.find((v) => v.key === active)?.label;
  return label ? <>{children(label)}</> : null;
}

/** "Back to top": appears once the reader is more than a screen and a half down. */
export function BackToTop() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setOn(window.scrollY > window.innerHeight * 1.5);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    check();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  if (!on) return null;
  return (
    <button
      type="button"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        document.getElementById("main")?.focus({ preventScroll: true });
      }}
      aria-label="Back to the top of the page"
      title="Back to top"
      className="back-top"
    >
      <ArrowUp size={16} aria-hidden="true" />
      <span className="hidden sm:inline">Top</span>
    </button>
  );
}
