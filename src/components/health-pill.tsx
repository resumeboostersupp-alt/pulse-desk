import { useEffect, useRef, useState } from "react";
import { SiteLink } from "@/components/ui/site-link";
import { healthItems, worstLevel, type HealthItem, type HealthLevel } from "@/lib/site-health";
import { readHealthChip } from "@/lib/health-chip-client";
import { statusGroups } from "@/lib/site-status";
import { ACK_FILE, SITE_STATUS_ANCHOR, todayUtc } from "@/components/site-status";
import { healthPhoneWord } from "@/lib/uiux8/wayfinding";

// The header's Health pill (watch stage B, owner 2026-12-13: "Yes, queue both"): green, amber or red from the site's
// own health check (/api/health: the collector, prices, scan, ranking, each exchange's list, the scheduled jobs' ages,
// the data-quality findings and the last live check of every page), read on load and every ten minutes. It opens a
// short list of what is not green, red first, with links to Data status and the daily check. The same items, judged
// the same way (site-health.ts), fail the two-hourly Health alert, which emails the owner.

const EVERY_MS = 10 * 60_000;
const LOOK: Record<HealthLevel, { dot: string; text: string }> = {
  green: { dot: "bg-up", text: "text-up" },
  amber: { dot: "bg-primary", text: "text-primary" },
  red: { dot: "bg-down", text: "text-down" },
};

/** The site's health items: null until the first answer; a 503 still carries its body. */
function useHealthItems(): HealthItem[] | null {
  const [items, setItems] = useState<HealthItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    // pipeline3: the shared minute-old chip answer (health-chip-client.ts), one request for both header chips.
    const read = () => readHealthChip().then(({ body, status }) => alive && setItems(healthItems(body, status)));
    void read();
    const t = window.setInterval(read, EVERY_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);
  return items;
}

export function HealthPill({ className = "" }: { className?: string }) {
  const items = useHealthItems();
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
  // tabs32: red items an owner decision covers (scripts/health-alert-ack.json, as the Health alert reads it) are counted
  // apart, so the chip's red count is what the alert fails on.
  const g = items ? statusGroups(items, ACK_FILE, todayUtc()) : null;
  const red = g?.toFix ?? [];
  const amber = g?.amber ?? [];
  const waiting = g?.waiting ?? [];
  const level: HealthLevel | null = items ? (red.length ? "red" : amber.length || waiting.length ? "amber" : worstLevel(items)) : null;
  const shown = [...red, ...amber].slice(0, 8);
  const chipWord = !level ? "Health" : level === "green" ? "Healthy" : red.length ? `Health: ${red.length} red` : amber.length ? `Health: ${amber.length} amber` : `Health: ${waiting.length} waiting on you`;
  const phoneWord = healthPhoneWord(level, red.length, amber.length, waiting.length);
  const label = !items ? "Site health: reading…" : level === "green" ? "Site health: every check is green" : `Site health: ${red.length} red, ${amber.length} amber, ${waiting.length} waiting on an owner decision`;
  return (
    <div ref={box} className={`relative ${className}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={label} aria-label={`${label}. Show what is not green`} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs text-muted hover:bg-surface-2">
        <span className={`h-2.5 w-2.5 rounded-full ${level ? LOOK[level].dot : "bg-muted"}`} aria-hidden="true" />
        <span className={`hidden sm:inline ${level && level !== "green" ? `font-medium ${LOOK[level].text}` : ""}`}>{chipWord}</span>
        {/* uiux8: a phone showed a bare red dot on every page; it now says what it counts ("11 red"), as the wide chip does. */}
        {phoneWord && level ? <span className={`font-medium sm:hidden ${LOOK[level].text}`}>{phoneWord}</span> : null}
      </button>
      {open && (
        <div role="dialog" aria-label="Site health" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)} className="absolute right-0 top-[calc(100%+6px)] z-40 max-h-[60vh] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-lg border border-border-strong bg-surface p-3 text-left shadow-[var(--shadow-pop)]">
          <p className="t-label mb-1">The site's health, now</p>
          <p className="mb-2 text-xs text-muted">
            {!items
              ? "Reading the site's health check…"
              : level === "green"
                ? `All ${items.length} checks are green: the collector, prices, each exchange's list, the scheduled jobs, the data-quality checks and the last live check of every page.`
                : `${red.length} red to fix, ${amber.length} amber and ${waiting.length} waiting on an owner decision, of ${items.length} checks. A red item fails the two-hourly Health alert, which emails the owner. Figures a red item names may be missing or stale where they show.`}
          </p>
          {shown.length > 0 && (
            <ul className="space-y-1">
              {shown.map((i) => (
                <li key={i.id} className="flex gap-2 text-xs">
                  <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${LOOK[i.level].dot}`} aria-hidden="true" />
                  <span>
                    <span className="sr-only">{i.level}: </span>
                    {i.text || i.id}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {red.length + amber.length > shown.length && <p className="mt-1 text-xs text-muted">and {red.length + amber.length - shown.length} more.</p>}
          {waiting.length > 0 && <p className="mt-1 text-xs text-muted">Waiting on an owner decision: {waiting.map((w) => w.text.split(/[(.]/)[0].trim() || w.id).join("; ")}.</p>}
          <p className="mt-2 flex flex-wrap gap-x-3 text-xs">
            <SiteLink to={{ tab: "report", view: "health", anchor: SITE_STATUS_ANCHOR }} className="inline-flex min-h-9 items-center font-medium text-primary">
              Every item: how long, what fixes it ›
            </SiteLink>
            <SiteLink to={{ tab: "sources", view: "status", anchor: "data-status" }} className="inline-flex min-h-9 items-center font-medium text-primary">
              Data status ›
            </SiteLink>
            <SiteLink to={{ tab: "report", anchor: "daily-check" }} className="inline-flex min-h-9 items-center font-medium text-primary">
              The daily check ›
            </SiteLink>
          </p>
        </div>
      )}
    </div>
  );
}
