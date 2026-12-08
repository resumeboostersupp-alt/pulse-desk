import { useEffect, useRef, useState, type ReactNode } from "react";
import { BarChart3, Briefcase, Coins, Home, Landmark, ShieldCheck, Trophy, type LucideIcon } from "lucide-react";
import { agoShort, marketClock } from "@/components/ui/format";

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
 * its feeds (or "Live" while prices stream); the feed chip counts the start-up feeds loaded and failed and opens the
 * list of each feed's line.
 */
export function HeaderStatus({ checkedAt, streaming, connecting, health, feedTotal }: { checkedAt: number | null; streaming: number; connecting: boolean; health: string[]; feedTotal: number }) {
  const now = useTick();
  const clock = marketClock(now);
  const failed = health.filter((line) => line.endsWith("failed"));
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
  return (
    <div className="hidden items-center gap-2 lg:flex" suppressHydrationWarning>
      <span className="status-chip" title={`${clock.label}. ${clock.detail}. New York time, exchange holidays and half days included.`} suppressHydrationWarning>
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${clock.open ? "bg-up" : "bg-muted"}`} />
        <span className="font-medium text-fg">{clock.open ? "Open" : "Closed"}</span>
        <span className="hidden xl:inline">· {clock.detail}</span>
      </span>
      <span className="status-chip" title={checkedAt ? `Feeds last read ${new Date(checkedAt).toLocaleTimeString()}` : "Feeds not read yet"} suppressHydrationWarning>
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
        <button type="button" className="status-chip" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Each start-up feed and whether it loaded">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${failed.length ? "bg-down" : loaded ? "bg-up" : "bg-warn"}`} />
          {failed.length ? (
            <span className="font-medium text-down">
              {failed.length} feed{failed.length === 1 ? "" : "s"} failed
            </span>
          ) : (
            <span>
              Feeds <span className="num text-fg">{Math.min(health.length, feedTotal)}/{feedTotal}</span>
            </span>
          )}
        </button>
        {open && (
          <div role="dialog" aria-label="Feed health" className="absolute right-0 top-[calc(100%+6px)] z-40 max-h-[60vh] w-80 overflow-y-auto rounded-lg border border-border-strong bg-surface p-3 shadow-[var(--shadow-pop)]">
            <p className="t-label mb-2">{failed.length ? `${failed.length} of ${health.length} feeds failed` : loaded ? `${health.length} feeds loaded` : `Loading feeds… ${health.length} of ${feedTotal}`}</p>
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
          <button type="button" onClick={onSources} className="underline decoration-border-strong underline-offset-2 hover:text-fg">
            Sources
          </button>
        </p>
        <p>Information only, not investment, betting or financial advice.</p>
        {children}
      </div>
    </footer>
  );
}
