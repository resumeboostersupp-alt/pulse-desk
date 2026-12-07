import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadDailyHealthView, type DailyHealthView } from "@/lib/health-daily.functions";
import { GROUP_TITLE, ageText, type DailyItem, type ItemGroup, type Level } from "@/lib/health-daily";
import { Fold } from "@/components/ui/fold";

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
 * A small dot and word for the header. `onOpen` takes the reader to the Tests tab, where HealthPanel lists the items.
 * A result more than 30 hours old shows amber whatever it said: the daily job has missed a day.
 */
export function HealthDot({ onOpen, className = "" }: { onOpen?: () => void; className?: string }) {
  const [view] = useDailyHealth();
  const health = view && view !== "failed" ? view.health : null;
  const age = view && view !== "failed" ? view.ageHours : null;
  const stale = age == null || !(age <= 30);
  const level: Level | null = health && isLevel(health.level) ? (stale && health.level === "green" ? "amber" : health.level) : null;
  const label = view === undefined ? "Daily check: reading…" : !level ? "Daily check: no result stored" : `Daily check: ${LOOK[level].word.toLowerCase()}${stale ? " (last result over a day old)" : ""}`;
  const dot = level ? LOOK[level].dot : "bg-muted";
  return (
    <button type="button" onClick={onOpen} title={label} aria-label={label} className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-2 text-xs text-muted hover:bg-surface-2 ${className}`}>
      <span className={`h-2.5 w-2.5 rounded-full ${dot}`} aria-hidden="true" />
      <span className="hidden sm:inline">{level ? LOOK[level].word : "Daily check"}</span>
    </button>
  );
}

function ItemList({ items, redSince }: { items: DailyItem[]; redSince: Record<string, string> }) {
  return (
    <ul className="space-y-1">
      {items.map((i) => (
        <li key={i.id} className="flex gap-2">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${LOOK[i.level]?.dot ?? "bg-muted"}`} aria-hidden="true" />
          <span>
            <span className="sr-only">{i.level}: </span>
            {i.text}
            {i.level === "red" && redSince[i.id] ? <span className="text-xs text-muted"> Red since {redSince[i.id]}.</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Every item of the last stored result, red and amber first, grouped as the check groups them, with the last 14 days. */
export function HealthPanel({ className = "" }: { className?: string }) {
  const [view, retry] = useDailyHealth();
  const box = `rounded-lg border border-border bg-surface px-3 py-2 text-sm ${className}`;
  if (view === undefined) return <p className={`${box} text-muted`}>Reading the daily health check…</p>;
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
    <div className={box}>
      <p className="font-medium">
        <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle ${LOOK[level].dot}`} aria-hidden="true" />
        Daily health check: <span className={LOOK[level].text}>{LOOK[level].word.toLowerCase()}</span>
        <span className="font-normal text-muted"> · checked {when(h.at)}, {ageText(view.ageHours)} ago · {count("red")} red, {count("amber")} amber, {count("green")} green</span>
      </p>
      <p className="mt-1 text-xs text-muted">Read from the database once a day; a red item fails the daily job, which emails the owner. Nothing here is a prediction.</p>
      {urgent.length > 0 ? (
        <div className="mt-2">
          <ItemList items={[...urgent].sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1))} redSince={redSince} />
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
