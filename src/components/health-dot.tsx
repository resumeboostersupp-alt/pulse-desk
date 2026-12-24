import { useEffect, useRef, useState } from "react";
import { ReadAt } from "@/components/ui/read-at";
import { useServerFn } from "@tanstack/react-start";
import { loadDailyHealthView, type DailyHealthView } from "@/lib/health-daily.functions";
import { GROUP_TITLE, type DailyItem, type ItemGroup, type Level } from "@/lib/health-daily";
import { Fold } from "@/components/ui/fold";
import { DAILY_VERDICT_LIMIT_HOURS, lateCheckWord } from "@/lib/health";
import { dailyGroups } from "@/lib/site-status";
import { ACK_FILE, SITE_STATUS_ANCHOR, todayUtc } from "@/components/site-status";
import { SiteLink } from "@/components/ui/site-link";
import { PhoneList } from "@/components/ui/phone-list";
import { dailyChipWord } from "@/lib/uiux8/wayfinding";

// The daily health check's stored result, for the page: a status dot for the Desk header (green, amber or red, linked
// to the Tests tab) and a panel listing every item for the Tests tab. Both read only the result the daily job stored
// (kv "daily-health"); opening a page never runs the check. Mounting is part 2 of the 2026-12 audit (desk.tsx).

const LOOK: Record<Level, { dot: string; text: string; word: string }> = {
  green: { dot: "bg-up", text: "text-up", word: "All clear" },
  amber: { dot: "bg-primary", text: "text-primary", word: "Something to look at" },
  red: { dot: "bg-down", text: "text-down", word: "Needs a person" },
};
const GROUPS: ItemGroup[] = ["collector", "stores", "forward", "sources", "feeds", "audit", "speed", "database", "results", "tabs"];
const isLevel = (x: unknown): x is Level => x === "green" || x === "amber" || x === "red";
const when = (iso: unknown) => (typeof iso === "string" && Number.isFinite(Date.parse(iso)) ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "–");

/** The stored result, read once when the component mounts; "failed" when the read itself failed. */
function useDailyHealth(): [DailyHealthView | undefined | "failed", () => void] {
  const fetchView = useServerFn(loadDailyHealthView);
  const [view, setView] = useState<DailyHealthView | undefined | "failed">(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setView(undefined);
    fetchView()
      .then((v) => live && setView(v))
      .catch(() => live && setView("failed"));
    return () => {
      live = false;
    };
  }, [fetchView, attempt]);
  return [view, () => setAttempt((n) => n + 1)];
}

/**
 * A small dot and word for the header. Round 4 (owner: "Info is still hard to find"): it opens a short list saying
 * what the check found, in its own words, red first, with a link to the whole check on the Tests tab; "Needs a person"
 * alone said nothing about what or where. A result more than 30 hours old shows amber whatever it said: the daily job
 * has missed a day.
 */
export function HealthDot({ onOpen, className = "" }: { onOpen?: () => void; className?: string }) {
  const [view] = useDailyHealth();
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
  const health = view && view !== "failed" ? view.health : null;
  const age = view && view !== "failed" ? view.ageHours : null;
  const stale = age == null || !(age <= 30);
  const level: Level | null = health && isLevel(health.level) ? (stale && health.level === "green" ? "amber" : health.level) : null;
  const items = (health && Array.isArray(health.items) ? health.items : []).filter((i) => i && isLevel(i.level) && typeof i.text === "string");
  // tabs32: a red item an owner decision covers ("daily:<id>" in scripts/health-alert-ack.json) is not one "to fix".
  const split = dailyGroups(items, ACK_FILE, todayUtc());
  const red = split.toFix;
  const amber = split.amber;
  const waiting = split.waiting;
  const label = view === undefined ? "Daily check: reading…" : !level ? "Daily check: no result stored" : `Daily check: ${LOOK[level].word.toLowerCase()}${stale ? " (last result over a day old)" : ""}`;
  // The word on the chip says how many things are wrong, not only that something is.
  const late = level ? lateCheckWord(age) : null;
  // uiux8: the word names its check ("Daily check: 2 to fix"), so it no longer reads as a second count of the Health pill's.
  const word = dailyChipWord({ level, late, red: red.length, amber: amber.length, stale, word: level ? LOOK[level].word : "" });
  // A result days old is a fault of its own: the dot is red whatever the old result said (dataaudit M1).
  const dot = level ? (age != null && age > DAILY_VERDICT_LIMIT_HOURS ? LOOK.red.dot : LOOK[level].dot) : "bg-muted";
  const shown = [...red, ...amber].slice(0, 6);
  return (
    <div ref={box} className={`relative ${className}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={label} aria-label={`${label}. Show what it found`} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs text-muted hover:bg-surface-2">
        <span className={`h-2.5 w-2.5 rounded-full ${dot}`} aria-hidden="true" />
        <span className="hidden sm:inline">{word}</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Daily health check" className="absolute right-0 top-[calc(100%+6px)] z-40 max-h-[60vh] w-80 overflow-y-auto rounded-lg border border-border-strong bg-surface p-3 text-left shadow-[var(--shadow-pop)]">
          <p className="t-label mb-1">The site's daily health check</p>
          <p className="mb-2 text-xs text-muted">
            {!health
              ? "No result is stored yet; it is written once a day at 13:40 UTC."
              : `${red.length} red, ${amber.length} amber, checked ${when(health.at)}${stale ? " (over a day ago: the daily job missed a run)" : ""}. A red item fails the Health alert, which emails the owner. Figures a red item names may be missing or stale where they show.`}
          </p>
          {shown.length > 0 ? (
            <ItemList items={shown} redSince={health?.redSince && typeof health.redSince === "object" ? health.redSince : {}} />
          ) : health ? (
            <p className="text-xs text-muted">No item is red or amber.</p>
          ) : null}
          {red.length + amber.length > shown.length && <p className="mt-1 text-xs text-muted">and {red.length + amber.length - shown.length} more.</p>}
          {waiting.length > 0 && <p className="mt-1 text-xs text-muted">{waiting.length} more {waiting.length === 1 ? "waits" : "wait"} on an owner decision: {waiting.map((w) => w.text).join(" ")}</p>}
          <SiteLink to={{ tab: "report", view: "health", anchor: SITE_STATUS_ANCHOR }} className="mt-2 flex min-h-9 items-center text-xs font-medium text-primary">
            Everything the header counts: how long, what fixes it ›
          </SiteLink>
          {onOpen && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpen();
              }}
              className="mt-2 inline-flex min-h-9 items-center text-xs font-medium text-primary hover:underline"
            >
              Every item of the check, on the Tests tab ›
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ItemList({ items, redSince, phone = false }: { items: DailyItem[]; redSince: Record<string, string>; /** tabs36: a phone starts with the reds and the first ambers. */ phone?: boolean }) {
  const rows = items.map((i) => (
        <li key={i.id} className="flex gap-2">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${LOOK[i.level]?.dot ?? "bg-muted"}`} aria-hidden="true" />
          <span>
            <span className="sr-only">{i.level}: </span>
            {i.text}
            {i.level === "red" && redSince[i.id] ? <span className="text-xs text-muted"> Red since {redSince[i.id]}.</span> : null}
          </span>
        </li>
      ));
  // tabs36: the red-and-amber list was 11,052 px of report/health's 14,550 px on a phone (live check 51329525211), so the
  // site-status panel and the data checks under it began a dozen screens down. A phone starts with the first 8 (reds
  // first: every red shows when there are up to 10), then "Show all"; a computer draws every item as before.
  if (!phone) return <ul className="space-y-1">{rows}</ul>;
  const reds = items.filter((i) => i.level === "red").length;
  return (
    <PhoneList first={reds > 8 ? 10 : 8} open={reds > 10} total={items.length} noun="red and amber items" className="space-y-1">
      {rows}
    </PhoneList>
  );
}

/** Every item of the last stored result, red and amber first, grouped as the check groups them, with the last 14 days. */
export function HealthPanel({ className = "" }: { className?: string }) {
  const [view, retry] = useDailyHealth();
  const box = `rounded-lg border border-border bg-surface px-3 py-2 text-sm ${className}`;
  // tabs22: the panel holds a screen while it is read: "Is the data current?" sat under this line and was pushed off when
  // the 3,400 px result landed (0.41 of report/health's shift on a wide screen, live check 50717983861).
  if (view === undefined) return <p className={`${box} min-h-[100dvh] text-muted`} data-health-loading="">Reading the daily health check…</p>;
  if (view === "failed")
    return (
      <p className={`${box} text-muted`}>
        The daily health check could not be read just now.{" "}
        <button type="button" onClick={retry} className="ml-1 inline-flex min-h-11 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">
          Try again
        </button>
      </p>
    );
  const h = view.health;
  if (!h) return <p className={`${box} text-muted`}>Daily health check: no result is stored yet. It is written once a day at 13:40 UTC{view.unavailable ? `; the store could not be read (${view.unavailable})` : ""}.</p>;
  const items = (Array.isArray(h.items) ? h.items : []).filter((i) => i && isLevel(i.level) && typeof i.text === "string");
  const level: Level = isLevel(h.level) ? h.level : "amber";
  const redSince = h.redSince && typeof h.redSince === "object" ? h.redSince : {};
  const urgent = items.filter((i) => i.level !== "green");
  const days = (Array.isArray(view.log) ? view.log : []).slice(0, 14);
  const count = (l: Level) => items.filter((i) => i.level === l).length;
  return (
    <div id="daily-check" className={`scroll-mt-28 ${box}`}>
      <p className="font-medium">
        <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle ${LOOK[level].dot}`} aria-hidden="true" />
        Daily health check: <span className={LOOK[level].text}>{LOOK[level].word.toLowerCase()}</span>
        <span className="font-normal text-muted"> · checked {when(h.at)}, <ReadAt at={h.at} every="1 day" /> · {count("red")} red, {count("amber")} amber, {count("green")} green</span>
      </p>
      <p className="mt-1 text-xs text-muted">Read from the database once a day; a red item fails the daily job, which emails the owner. Nothing here is a prediction.</p>
      {urgent.length > 0 ? (
        <div className="mt-2">
          <ItemList items={[...urgent].sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1))} redSince={redSince} phone />
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">No item is red or amber.</p>
      )}
      <Fold summary="Every item" hint={`${items.length}, grouped`} className="mt-2" inset>
        <div className="space-y-2">
          {GROUPS.map((g) => {
            const rows = items.filter((i) => i.group === g);
            if (!rows.length) return null;
            return (
              <div key={g}>
                <p className="text-xs font-medium uppercase tracking-wider text-muted">{GROUP_TITLE[g]}</p>
                <ItemList items={rows} redSince={redSince} />
              </div>
            );
          })}
        </div>
      </Fold>
      {days.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          Last {days.length} {days.length === 1 ? "day" : "days"}:{" "}
          {days.map((d) => (
            <span key={d.at} title={`${String(d.at).slice(0, 10)}: ${d.level}`} className={`mx-0.5 inline-block h-2 w-2 rounded-full align-middle ${isLevel(d.level) ? LOOK[d.level].dot : "bg-muted"}`} />
          ))}
        </p>
      )}
    </div>
  );
}
