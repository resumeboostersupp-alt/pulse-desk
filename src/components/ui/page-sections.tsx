import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { scrollRow, useScrollShadows } from "@/components/ui/scroll-shadows";
import { usableHeading } from "@/components/ui/tab-finder-logic";
import { WANT_EVENT } from "@/lib/go-event";
import { sectionSlug } from "@/lib/palette";
import { usePageView } from "@/components/ui/page-views";

/**
 * "On this page" (UI/UX round 2, 2026-12-07; owner: "people are having a hard time finding things"). A long page (the
 * Crypto page ran to about 15,000 px) gets a row of its sections under the header: tap one to jump to it. The row
 * follows the reader, marks the section in view, and is built from the page's own section headings (h2), so it never
 * goes out of step with the page. Short pages, and pages with fewer than four sections, show no row.
 */

type Section = { id: string; text: string };

const slug = sectionSlug;

/** Headings inside a closed sub-tab (nav2): not on screen, but the search should still offer them. */
function hiddenHeadings(): string[] {
  const main = document.getElementById("main");
  if (!main) return [];
  const out: string[] = [];
  for (const el of main.querySelectorAll<HTMLElement>("[data-view][hidden] h2")) {
    // Not a heading in a closed fold, nor one in a part hidden for another reason (the Live page stays mounted, hidden, on other tabs).
    if (el.closest("details:not([open]), [role=dialog], [hidden]:not([data-view])")) continue;
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** The page's section headings, each given an id to jump to. Re-read as the page fills in. */
function readSections(): Section[] {
  const main = document.getElementById("main");
  if (!main) return [];
  const out: Section[] = [];
  const used = new Set<string>();
  for (const el of main.querySelectorAll<HTMLElement>("h2")) {
    if (el.closest("[role=dialog], [data-page-header], [data-jump-bar]") || el.getBoundingClientRect().height === 0) continue;
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text || out.some((s) => s.text === text)) continue;
    let id = el.id;
    if (!id) {
      const base = `sec-${slug(text) || "part"}`;
      id = base;
      for (let n = 2; used.has(id) || (document.getElementById(id) && document.getElementById(id) !== el); n++) id = `${base}-${n}`;
      el.id = id;
    }
    used.add(id);
    out.push({ id, text });
  }
  return out;
}

/** Headings seen on each page, kept in this browser so the finder can offer sections of pages not open now. */
export const SEEN_KEY = "pulse-desk-sections";
export function loadSeenSections(): Record<string, string[]> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Record<string, string[]> = {};
    for (const [tab, list] of Object.entries(raw as Record<string, unknown>)) if (Array.isArray(list)) out[tab] = list.filter((x): x is string => typeof x === "string").slice(0, 40);
    return out;
  } catch {
    return {};
  }
}

/**
 * `reserve` (tabs19): hold the row's place from the first paint on a page that always grows long (the market pages).
 * The row used to appear only once the page had grown past 2.5 screens with four headings, about 2.4 s in, and every
 * block under it moved down 41 px on a phone (the live check of 41c1f20b: AAPL 0.98, EURUSD=X 0.74, BTC 0.66). Until the
 * sections are read, the reserved row offers "Top of the page" only.
 */
const LONG_IN_FULL: ReadonlySet<string> = new Set(["board", "challenge", "dividends", "equity", "futures", "fx", "glossary", "markets", "plays", "record", "works"]);
/**
 * tabs25: the pages that grow long enough for the row every time (the glossary, a market's page, and Everything on the
 * others: a sub-tab never shows it). It came 1.5 to 2.3 s in and moved these pages 37 px (41 on a phone) in the live
 * check of 2026-12-21 (run 50757580229). tabs28: Dividends too. Its row came at 1.5 s, and the row's negative top margin
 * passes through the page's own box, so the whole page moved up 24 px (0.115 of its 0.118 on a computer).
 */
export const reservesJumpBar = (tab: string): boolean => LONG_IN_FULL.has(tab);

export function JumpBar({ tab, onSeen, reserve = false }: { tab: string; onSeen?: (tab: string, headings: string[]) => void; reserve?: boolean }) {
  const [sections, setSections] = useState<Section[]>([]);
  // nav2: on a page with sub-tabs the sub-tab bar replaces this row; it returns on "Everything", the long view.
  const view = usePageView();
  const subTabs = view.views.length > 0 && !view.all;
  const [long, setLong] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const shadows = useScrollShadows(row, `${long}|${sections.length}`);
  // A click on a chip is a jump: until it has landed, the section-in-view marker and the address stay with the chosen
  // section. Before this (2026-12-09, owner: "I still can't use the buttons up top") the page scrolled smoothly, the
  // marker followed each section it passed, the address was rewritten on every one, and that rewrite could stop the
  // scroll part-way, so the page moved a little or not at all.
  const jumping = useRef(0);
  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    jumping.current = Date.now() + 1500;
    // Straight there (no animation to interrupt), opening any fold it sits in and holding it while the page fills in.
    land(el);
    setActive(id);
    markAddress(id);
  };
  useEffect(() => {
    setSections([]);
    setActive(null);
    const main = document.getElementById("main");
    if (!main) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let saved = "";
    const read = () => {
      timer = null;
      // While the next page loads, the last one can stay on screen; its headings are never listed for the new page.
      if (main.dataset.tab !== tab) return;
      const found = readSections();
      setSections((was) => (JSON.stringify(was) === JSON.stringify(found) ? was : found));
      setLong(main.scrollHeight > window.innerHeight * 2.5);
      const keep = [...new Set([...found.map((s) => s.text), ...hiddenHeadings()])].filter(usableHeading);
      const key = keep.join("|");
      if (key && key !== saved) {
        saved = key;
        onSeen?.(tab, keep);
      }
    };
    // The page fills in over several seconds as its feeds land, so the list is re-read (at most twice a second).
    const watch = new MutationObserver(() => {
      if (!timer) timer = setTimeout(read, 500);
    });
    watch.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    read();
    return () => {
      watch.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [tab, onSeen]);
  useEffect(() => {
    if (!sections.length) return;
    let frame = 0;
    const mark = () => {
      frame = 0;
      if (Date.now() < jumping.current) return;
      const line = (Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--desk-head")) || 64) + 72;
      let current: string | null = null;
      for (const s of sections) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= line) current = s.id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(mark);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    mark();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [sections]);
  useEffect(() => {
    // Keep the active chip in view by scrolling the chip row sideways only. scrollIntoView here would also act on the
    // page and cancel the smooth scroll a click on a chip has just started (the page then never moved: 2026-12-08).
    if (!active) return;
    const strip = row.current;
    const chip = strip?.querySelector<HTMLElement>(`[data-for="${CSS.escape(active)}"]`);
    if (!strip || !chip) return;
    const left = chip.offsetLeft - strip.offsetLeft;
    const right = left + chip.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollTo({ left: Math.max(0, left - 16) });
    else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: right - strip.clientWidth + 16 });
  }, [active]);
  // Round 4: a section's address survives reload and sharing. An address that names a section scrolls to it once the
  // page has drawn it; after that, the address follows the section in view (replaceState: no history entry per scroll).
  const arrived = useRef<string | null>(null);
  useEffect(() => {
    const hash = typeof window !== "undefined" ? decodeURIComponent(window.location.hash.slice(1)) : "";
    arrived.current = hash.startsWith("sec-") ? hash : null;
    // Give up waiting for a section that never draws (renamed since the link was made) after 15 s.
    const t = window.setTimeout(() => (arrived.current = null), 15_000);
    return () => window.clearTimeout(t);
  }, [tab]);
  useEffect(() => {
    const want = arrived.current;
    if (!want || !sections.some((s) => s.id === want)) return;
    arrived.current = null;
    const el = document.getElementById(want);
    if (el) {
      el.scrollIntoView({ block: "start" });
      setActive(want);
    }
  }, [sections]);
  useEffect(() => {
    if (arrived.current || !sections.length || Date.now() < jumping.current) return;
    const url = new URL(window.location.href);
    // Only section addresses are managed here; another anchor (a test, a source row) stays until a section is in view.
    if (url.hash && !url.hash.startsWith("#sec-") && !active) return;
    const next = active ? `#${active}` : "";
    if (url.hash === next) return;
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${next}`);
  }, [active, sections.length]);
  const ready = long && sections.length >= 4;
  if (subTabs || (!ready && !reserve)) return null;
  const shown = ready ? sections : [];
  // Round 3: an in-page tab bar. A row too long for the screen fades at the cut edge and gets ‹ › buttons, so the
  // sections past the edge read as "more", not as the end.
  return (
    <nav aria-label="On this page" data-jump-bar={ready ? "" : "reserved"} className="sticky top-[var(--desk-head,56px)] z-[11] -mx-4 -mt-6 mb-5 border-b border-border bg-bg/95 px-4 backdrop-blur lg:-mx-8 lg:px-8">
      {/* Phone: one dropdown of the sections (round 4), so the whole list is one tap away. */}
      <label className="flex min-h-11 items-center gap-2 sm:hidden">
        <span className="t-label shrink-0">On this page</span>
        <select
          value={active ?? ""}
          onChange={(e) => {
            const id = e.target.value;
            if (id) jump(id);
            else {
              window.scrollTo({ top: 0 });
              setActive(null);
            }
          }}
          aria-label="Jump to a section of this page"
          className="min-h-9 min-w-0 flex-1 truncate rounded-md border border-border bg-surface px-2 text-sm"
        >
          <option value="">Top of the page</option>
          {shown.map((s) => (
            <option key={s.id} value={s.id}>
              {s.text}
            </option>
          ))}
        </select>
      </label>
      <div className="hidden min-h-10 items-center gap-2 sm:flex">
        <span className="t-label shrink-0 pr-1">On this page</span>
        {(shadows === "fade-l" || shadows === "fade-lr") && (
          <button type="button" onClick={() => scrollRow(row.current, -1)} aria-label="Earlier sections" className="hidden h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg sm:grid">
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
        )}
        <div ref={row} className={`no-scrollbar flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto ${shadows}`}>
          {shown.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              data-for={s.id}
              aria-current={active === s.id ? "location" : undefined}
              title={s.text}
              onClick={(e) => {
                e.preventDefault();
                jump(s.id);
              }}
              className={`relative inline-flex min-h-10 max-w-[15rem] shrink-0 items-center px-2.5 text-[13px] after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full ${active === s.id ? "font-medium text-fg after:bg-primary" : "text-muted after:bg-transparent hover:text-fg"}`}
            >
              <span className="truncate">{s.text}</span>
            </a>
          ))}
        </div>
        {(shadows === "fade-r" || shadows === "fade-lr") && (
          <button type="button" onClick={() => scrollRow(row.current, 1)} aria-label="More sections" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  );
}

const flat = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** The heading in `root` that a palette hit names: one starting with the words, else (for headings that carry a symbol) one containing them. */
export function findHeading(root: ParentNode, text: string): HTMLElement | null {
  const want = text.replace(/\s+/g, " ").replace(/^›\s*/, "").trim().toLowerCase();
  if (!want) return null;
  const all = [...root.querySelectorAll<HTMLElement>("h1, h2, h3, summary")];
  return all.find((h) => flat(h).startsWith(want)) ?? all.find((h) => want.length >= 6 && flat(h).includes(want)) ?? null;
}

/** Open every fold an element sits in (a section can sit inside "Research behind this"), and the element's own if it is one. */
function unfold(el: HTMLElement) {
  if (el instanceof HTMLDetailsElement && !el.open) el.open = true;
  // UI round 5: a heading inside a closed in-page tab (page-tabs.tsx) opens that tab first.
  // nav2: the same for a page's sub-tabs (page-views.tsx); a heading can sit in a closed tab inside a closed sub-tab.
  for (let panel = el.closest<HTMLElement>("[data-panel][hidden]"); panel; panel = panel.parentElement?.closest<HTMLElement>("[data-panel][hidden]") ?? null)
    window.dispatchEvent(new CustomEvent("pulse-desk:open-panel", { detail: panel.dataset.panel }));
  for (let fold = el.closest("details"); fold; fold = fold.parentElement?.closest("details") ?? null) if (!fold.open) fold.open = true;
}

/**
 * Scroll to an element and keep it in place for a few seconds while the page above it is still filling in (a market
 * page draws its chart and cards as their reads land, which pushed a reached section a screen or more down). Stops as
 * soon as the reader scrolls, clicks or types.
 */
let stopLanding: (() => void) | null = null;
function land(el: HTMLElement) {
  // One jump at a time: a new jump ends the last one's hold, whatever started it (mouse, keyboard, touch or code).
  stopLanding?.();
  unfold(el);
  el.scrollIntoView({ block: "start" });
  el.classList.add("jump-flash");
  setTimeout(() => el.classList.remove("jump-flash"), 1600);
  const first = el.getBoundingClientRect().top;
  let n = 0;
  const events = ["wheel", "touchstart", "keydown", "mousedown"] as const;
  const stop = () => {
    clearInterval(timer);
    for (const ev of events) window.removeEventListener(ev, stop);
    if (stopLanding === stop) stopLanding = null;
  };
  stopLanding = stop;
  for (const ev of events) window.addEventListener(ev, stop, { passive: true });
  const timer = setInterval(() => {
    if (++n > 16 || !el.isConnected) return stop();
    if (Math.abs(el.getBoundingClientRect().top - first) > 24) el.scrollIntoView({ block: "start" });
  }, 500);
}

/** Put a section's id in the address (replaceState), so the place can be shared; only ids the page gave it. */
function markAddress(id: string | null) {
  if (!id) return;
  const url = new URL(window.location.href);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}#${encodeURIComponent(id)}`);
}

/** Scroll to a heading (h2, h3 or a fold's summary) whose words match, opening its fold; tries for up to 10 s while the page loads. */
export function jumpToHeading(text: string): () => void {
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    const main = document.getElementById("main");
    const el = main && findHeading(main, text);
    if (el || tries > 33) clearInterval(timer);
    if (!el) return;
    land(el);
    if (el.id) markAddress(el.id);
  }, 300);
  return () => clearInterval(timer);
}

/** Scroll to an element by its id (a test, a source row, a changelog entry), opening its folds; tries for up to 12 s while the page loads. */
export function jumpToId(id: string): () => void {
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    const el = document.getElementById(id);
    if (el || tries > 40) clearInterval(timer);
    if (!el) {
      // A page that shows only part of a long list listens for this and shows enough to include the id.
      if (tries % 3 === 1) window.dispatchEvent(new CustomEvent(WANT_EVENT, { detail: id }));
      return;
    }
    land(el);
    markAddress(id);
  }, 300);
  return () => clearInterval(timer);
}
