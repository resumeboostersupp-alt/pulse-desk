import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBackdropStripView, type BackdropItem, type StripView } from "@/lib/backdrop.functions";
import { BACKDROP_NOTE } from "@/lib/backdrop";
import { Fold } from "@/components/ui/fold";

/** An as-of for a line: a month ("2026-10") or a day as a date; a full time with the hour. "–" when missing. */
export function asOfText(asOf: string | null | undefined): string {
  if (!asOf) return "–";
  if (/^\d{4}-\d{2}$/.test(asOf)) return new Date(`${asOf}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return new Date(`${asOf}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const t = Date.parse(asOf);
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "–";
}

/** Backdrop lines as a list: label, value, the plain detail, then the source link and the as-of. */
export function BackdropList({ items, className = "" }: { items: BackdropItem[]; className?: string }) {
  if (!items.length) return null;
  return (
    <ul className={`space-y-2 text-sm ${className}`}>
      {items.map((b) => (
        <li key={`${b.source}|${b.label}`}>
          <span className="font-medium">{b.label}:</span> <span className="font-mono">{b.value}</span>
          <span className="block text-xs text-muted">
            {b.detail}{" "}
            {b.url ? (
              <a className="underline" href={b.url} target="_blank" rel="noreferrer">
                {b.source}
              </a>
            ) : (
              b.source
            )}
            , as of {asOfText(b.asOf)}.
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The strip's cells, from a loaded view (undefined while loading, null when it failed). Exported for tests and the strip. */
export function BackdropStripView({ view, folded = false }: { view: StripView | null | undefined; /** Inside a fold: the fold's summary is the heading. */ folded?: boolean }) {
  return (
    <section className={folded ? "" : "rounded-xl border border-border bg-surface p-3"} aria-label="Backdrop today">
      {!folded && <h2 className="text-sm font-semibold">Backdrop today</h2>}
      {view === undefined && <p className="mt-1 text-xs text-muted">Reading the kept outside figures…</p>}
      {view === null && <p className="mt-1 text-xs text-muted">The backdrop did not load. Every figure here reads "–" until it does.</p>}
      {view && (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3 lg:grid-cols-5">
          {view.items.map((b) => (
            <div key={`${b.source}|${b.label}`} title={`${b.detail} Source: ${b.source}, as of ${asOfText(b.asOf)}.`}>
              <dt className="text-muted">{b.label}</dt>
              <dd className="font-mono text-sm">{b.value}</dd>
              <dd className="text-muted">
                {b.url ? (
                  <a className="underline" href={b.url} target="_blank" rel="noreferrer">
                    {b.source}
                  </a>
                ) : (
                  b.source
                )}
                , {asOfText(b.asOf)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-2 text-xs text-muted">{BACKDROP_NOTE} Prices on this page stay live; these figures change only when their sources publish.</p>
    </section>
  );
}

/** "Backdrop today": one strip at the top of every picker page (Picks, Explosive, Under $10, Screener, Setups, Holdings). */
export function BackdropStrip({ className = "mb-4" }: { className?: string }) {
  const fetchStrip = useServerFn(loadBackdropStripView);
  const [view, setView] = useState<StripView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchStrip()
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchStrip]);
  // Folded by default (UI/UX pass 2026-12-07): on a phone the twelve cells filled the first screen above each page's
  // own answer. The summary still says what it is and that it is untested context.
  const shown = view ? view.items.filter((b) => b.value && b.value !== "–").length : 0;
  return (
    <div className={className}>
      <Fold
        summary="Backdrop today"
        hint={view === undefined ? "reading the kept figures · rates, oil, market factors · context, untested" : view === null ? "did not load" : `${shown} of ${view.items.length} figures · rates, oil, market factors · context, untested`}
        className="rounded-xl border border-border bg-surface"
      >
        <BackdropStripView view={view} folded />
      </Fold>
    </div>
  );
}
