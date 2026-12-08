import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { scrollRow, useScrollShadows } from "@/components/ui/scroll-shadows";
import { usableHeading } from "@/components/ui/tab-finder-logic";

/**
 * "On this page" (UI/UX round 2, 2026-12-07; owner: "people are having a hard time finding things"). A long page (the
 * Crypto page ran to about 15,000 px) gets a row of its sections under the header: tap one to jump to it. The row
 * follows the reader, marks the section in view, and is built from the page's own section headings (h2), so it never
 * goes out of step with the page. Short pages, and pages with fewer than four sections, show no row.
 */

type Section = { id: string; text: string };

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);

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

export function JumpBar({ tab, onSeen }: { tab: string; onSeen?: (tab: string, headings: string[]) => void }) {
  const [sections, setSections] = useState<Section[]>([]);
  const [long, setLong] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const shadows = useScrollShadows(row, `${long}|${sections.length}`);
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
      const keep = found.map((s) => s.text).filter(usableHeading);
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
    watch.observe(main, { childList: true, subtree: true });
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
    if (active) document.querySelector(`[data-jump-bar] [data-for="${CSS.escape(active)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  if (!long || sections.length < 4) return null;
  // Round 3: an in-page tab bar. A row too long for the screen fades at the cut edge and gets ‹ › buttons, so the
  // sections past the edge read as "more", not as the end.
  return (
    <nav aria-label="On this page" data-jump-bar="" className="sticky top-[var(--desk-head,56px)] z-10 -mx-4 -mt-6 mb-5 border-b border-border bg-bg/95 px-4 backdrop-blur lg:-mx-8 lg:px-8">
      <div className="flex items-center gap-2">
        <span className="t-label hidden shrink-0 pr-1 sm:inline">On this page</span>
        {(shadows === "fade-l" || shadows === "fade-lr") && (
          <button type="button" onClick={() => scrollRow(row.current, -1)} aria-label="Earlier sections" className="hidden h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg sm:grid">
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
        )}
        <div ref={row} className={`no-scrollbar flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto ${shadows}`}>
          {sections.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              data-for={s.id}
              aria-current={active === s.id ? "location" : undefined}
              title={s.text}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(s.id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
                setActive(s.id);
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

/** Scroll to a heading (h2, h3 or a fold's summary) whose words match, opening its fold; tries for up to 10 s while the page loads. */
export function jumpToHeading(text: string): () => void {
  const want = text.replace(/\s+/g, " ").trim().toLowerCase();
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    const main = document.getElementById("main");
    const el = main && [...main.querySelectorAll<HTMLElement>("h2, h3, summary")].find((h) => (h.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase().startsWith(want));
    if (el || tries > 33) clearInterval(timer);
    if (!el) return;
    // Open every fold the heading sits in (a section can sit inside "Research behind this").
    for (let fold = el.closest("details"); fold; fold = fold.parentElement?.closest("details") ?? null) if (!fold.open) fold.open = true;
    el.scrollIntoView({ block: "start" });
    el.classList.add("jump-flash");
    setTimeout(() => el.classList.remove("jump-flash"), 1600);
  }, 300);
  return () => clearInterval(timer);
}
