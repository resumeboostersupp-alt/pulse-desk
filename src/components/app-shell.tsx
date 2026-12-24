import { useEffect, useRef, useState, type ReactNode } from "react";
import { readHealthChip } from "@/lib/health-chip-client";
import { BarChart3, Briefcase, Coins, Home, Landmark, ShieldCheck, Trophy, type LucideIcon } from "lucide-react";
import { agoShort, marketClock } from "@/components/ui/format";
import { CHIP_HELP, feedChip, feedLineWords, sourceRowFor, type ChipTone, type HealthBody } from "@/lib/feed-chip";
import { FEED_SOURCES } from "@/lib/feed-sources";
import { SiteLink } from "@/components/ui/site-link";
import { sourceAnchor } from "@/lib/palette";
import { useStreamDelay } from "@/lib/use-stream-delay";
import { chipLabel } from "@/lib/site-status";

/**
 * The app shell's pieces (UI/UX round 3, 2026-12-07: "look like an enterprise grade platform"): the header's status
 * cluster (US market open or closed with the next open, how fresh the data is, feed health with a count), the icon for
 * each group of pages, and the footer line. The sidebar and header themselves are drawn in desk.tsx, which owns the
 * page state.
 */

/** One icon per group of pages, for the sidebar and its folded icon rail. */
export const GROUP_ICON: Record<string, LucideIcon> = {
  Start: Home,
  Stocks: BarChart3,
  "Crypto & assets": Coins,
  "Bets & sports": Trophy,
  Economy: Landmark,
  "Your stuff": Briefcase,
  Proof: ShieldCheck,
};

/** Re-renders itself every 30 s so "updated 2 min ago" and the market's open/closed state stay true, without redrawing the page. */
function useTick(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * The header's status cluster. Market state comes from the exchange calendar; freshness is when the desk last read
 * its feeds (or "Live" while prices stream); the feed chip shows the site's own health check (/api/health?detail=1:
 * every kept feed against its own refresh time, and the collector, price, scan and bets checks), read on load and every
 * ten minutes, and opens the list of what is late or failing plus this page's own start-up reads.
 */
const HEALTH_EVERY_MS = 10 * 60_000;
const DOT: Record<ChipTone, string> = { up: "bg-up", warn: "bg-warn", down: "bg-down", muted: "bg-muted" };
const LINE: Record<ChipTone, string> = { up: "text-muted", warn: "text-warn", down: "text-down", muted: "text-muted" };

/** The parsed /api/health?detail=1 answer: null until it answers, undefined when the read failed (a 503 still carries its body). */
function useSiteHealth(): HealthBody | null | undefined {
  const [body, setBody] = useState<HealthBody | null | undefined>(null);
  useEffect(() => {
    let alive = true;
    // pipeline3: the shared chip answer (the plain checks plus the feeds block), not the full ?detail=1 answer.
    const read = () => readHealthChip().then(({ body: b }) => alive && setBody(b && typeof b === "object" ? (b as HealthBody) : undefined));
    void read();
    const t = window.setInterval(read, HEALTH_EVERY_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);
  return body;
}

export function HeaderStatus({ checkedAt, streaming, connecting, health, feedTotal }: { checkedAt: number | null; streaming: number; connecting: boolean; health: string[]; feedTotal: number }) {
  const now = useTick();
  const clock = marketClock(now);
  const failed = health.filter((line) => line.endsWith("failed"));
  const siteHealth = useSiteHealth();
  const chip = feedChip(siteHealth);
  // tabs32: a failing check no longer hides the late feeds behind it ("1 check failing · 3 late").
  const lateFeeds = siteHealth && typeof siteHealth === "object" ? Math.max(0, Math.round(Number(siteHealth.feeds?.counts?.late) || 0)) : 0;
  const chipWords = chipLabel(chip.label, lateFeeds);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const shut = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", shut);
    window.addEventListener("keydown", shut);
    return () => {
      window.removeEventListener("mousedown", shut);
      window.removeEventListener("keydown", shut);
    };
  }, [open]);
  const loaded = health.length >= feedTotal;
  // Tick-to-screen delay of the live streams on this page (feeds round 4, stream-delay.ts), for the chip's hover text.
  const delay = useStreamDelay();
  // The Sources page's row names, read the first time the list opens, so each late feed links to its source's row.
  const [rows, setRows] = useState<string[]>([]);
  useEffect(() => {
    if (!open || rows.length) return;
    void import("@/lib/sources").then((m) => setRows(m.SOURCES_USED.flatMap((g) => g.sources.map((x) => x.name)))).catch(() => {});
  }, [open, rows.length]);
  return (
    <div className="hidden items-center gap-2 lg:flex" suppressHydrationWarning>
      <span className="status-chip" title={`${clock.label}. ${clock.detail}. New York time, exchange holidays and half days included.`} suppressHydrationWarning>
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${clock.open ? "bg-up" : "bg-muted"}`} />
        <span className="font-medium text-fg">{clock.open ? "Open" : "Closed"}</span>
        {/* uiux8: the detail from 1680 px (was 1280): at 1440 it pushed the breadcrumb to "Tests & sources › Pr". Always in the hover. */}
        <span className="hidden min-[1680px]:inline">· {clock.detail}</span>
      </span>
      <span className="status-chip" title={`${checkedAt ? `Feeds last read ${new Date(checkedAt).toLocaleTimeString("en-US")}` : "Feeds not read yet"}${delay ? `. ${delay}` : ""}`} suppressHydrationWarning>
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${streaming ? "bg-up motion-safe:animate-pulse" : checkedAt ? "bg-info" : "bg-muted"}`} />
        {streaming ? (
          <span>
            <span className="font-medium text-fg">Live</span> · <span className="num">{streaming}</span> streaming
          </span>
        ) : connecting ? (
          <span>Connecting…</span>
        ) : (
          <span>Updated {agoShort(checkedAt, now)}</span>
        )}
      </span>
      <div ref={box} className="relative">
        <button type="button" className="status-chip" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={chip.title || "The site's health check"} data-feed-chip={chipWords}>
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[chip.tone]}`} />
          <span className={chip.tone === "down" ? "font-medium text-down" : chip.tone === "warn" ? "font-medium text-warn" : undefined}>{chipWords}</span>
        </button>
        {open && (
          <div role="dialog" aria-label="Feed health" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)} className="absolute right-0 top-[calc(100%+6px)] z-40 max-h-[60vh] w-80 overflow-y-auto rounded-lg border border-border-strong bg-surface p-3 shadow-[var(--shadow-pop)]">
            <p className="t-label mb-1">The site's feeds</p>
            <p className="mb-2 text-xs text-muted">{chip.title || "Reading the site's health check…"}</p>
            {chip.tone !== "up" && <p className="mb-2 text-xs">{CHIP_HELP[chip.tone]}</p>}
            {chip.tone !== "up" && (
              <p className="mb-2 text-xs">
                <SiteLink to={{ tab: "report", view: "health", anchor: "site-status" }} className="font-medium text-primary">
                  Each one: how long, what fixes it ›
                </SiteLink>
              </p>
            )}
            {chip.lines.length > 0 && (
              <ul className="mb-3 space-y-1.5">
                {chip.lines.map((line) => {
                  const w = feedLineWords(line, FEED_SOURCES);
                  const row = sourceRowFor(w.source, rows);
                  return (
                    <li key={line.text} className={`text-xs ${LINE[line.tone]}`}>
                      {line.key ? (
                        <>
                          <span className="font-medium">{w.source ?? "Feed"}</span> · {w.what}: {w.text}{" "}
                          <SiteLink to={row ? { tab: "sources", anchor: sourceAnchor(row) } : { tab: "sources", anchor: "source-watch" }} className="whitespace-nowrap text-muted">
                            {row ? "its Sources row" : "Sources"}
                          </SiteLink>
                        </>
                      ) : (
                        line.text
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="t-label mb-1">This page's start-up reads</p>
            <p className="mb-1 text-xs text-muted">{failed.length ? `${failed.length} of ${health.length} failed in this browser` : loaded ? `All ${health.length} loaded` : `Loading… ${health.length} of ${feedTotal}`}</p>
            <ul className="space-y-1">
              {health.map((line) => (
                <li key={line} className={`font-mono text-xs ${line.endsWith("failed") ? "text-down" : "text-muted"}`}>
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/** The footer line on every page: where the figures come from and that nothing here is advice. */
export function AppFooter({ onSources, children }: { onSources: () => void; children?: ReactNode }) {
  return (
    <footer className="mt-10 border-t border-border px-4 py-5 text-xs text-muted lg:px-8">
      <div className="mx-auto flex max-w-[var(--page-max)] flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p>
          <span className="font-medium text-fg">Pulse Desk</span> · Figures from public data feeds, each shown with its source and time ·{" "}
          <button type="button" onClick={onSources} className="inline-flex min-h-11 items-center underline decoration-border-strong underline-offset-2 hover:text-fg sm:min-h-0">
            Sources
          </button>
        </p>
        <p>Information only, not investment, betting or financial advice.</p>
        {children}
      </div>
    </footer>
  );
}
