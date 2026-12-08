// Small shared pieces for the free context feeds (weather-live-sources, hazards, rates-extra, activity-index).
import { useEffect, useState, type ReactNode } from "react";
import { fmtBillions, fmtSigned } from "@/components/ui/format";

export const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export const fixed = (x: number | null | undefined, d = 1) => (ok(x) ? x.toFixed(d) : "–");
// A figure that rounds to zero has no sign (it read "−0.0"); format.ts holds the rule and its test.
export const signed = (x: number | null | undefined, d = 1, unit = "") => fmtSigned(x, d, unit);
export const deg = (x: number | null | undefined) => (ok(x) ? `${Math.round(x)}°` : "–");
export const pctOf = (x: number | null | undefined, d = 0) => (ok(x) ? `${(x * 100).toFixed(d)}%` : "–");
// The minus goes before the dollar sign: a fall read "$-93.9 billion" (format.ts, tested).
export const bn = (x: number | null | undefined) => fmtBillions(x);
export const tone = (x: number | null | undefined) => (!ok(x) || x === 0 ? "" : x > 0 ? "text-up" : "text-down");

/** A calendar date (YYYY-MM-DD) as "Dec 4, 2026"; anything else as "–". */
export function day(iso: string | null | undefined, withYear = true) {
  const t = iso && /^\d{4}-\d\d-\d\d/.test(iso) ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }) : "–";
}

/** An instant as "Dec 5, 1:40 PM" in the reader's time zone; anything else as "–". */
export function when(iso: string | null | undefined) {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–";
}

/**
 * Reads a server function now and every `everyMs`; a failed re-read keeps what is on screen. Undefined while the
 * first read is out, null when the first read failed.
 */
export function useFeed<T>(read: () => Promise<T | null>, everyMs = 10 * 60_000): T | null | undefined {
  const [view, setView] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const go = () =>
      read()
        .then((v) => alive && setView((old) => v ?? old ?? null))
        .catch(() => alive && setView((old) => old ?? null));
    go();
    const timer = setInterval(go, everyMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [read, everyMs]);
  return view;
}

export const UNTESTED = "Untested — shown as context, not used in any score.";

/** The source line under a block: who publishes it, when it was read here, and any note about a failed read. */
export function SourceLine({ source, href, readAt, note, extra }: { source: string; href?: string; readAt: string | null; note?: string | null; extra?: ReactNode }) {
  return (
    <p className="mt-2 text-xs text-muted">
      Source: {href ? <a href={href} className="underline underline-offset-2" target="_blank" rel="noreferrer">{source}</a> : source}. Read {when(readAt)}.
      {extra ? <> {extra}</> : null}
      {note ? <span className="block">{note}</span> : null}
    </p>
  );
}

/** A section card with a title, a one-line plain description and the untested label. */
export function FeedCard({ title, blurb, children }: { title: string; blurb: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="text-xs text-muted">{blurb}</p>
        <p className="mt-1 text-xs font-medium text-muted">{UNTESTED}</p>
      </div>
      <div className="space-y-4 px-4 py-3">{children}</div>
    </section>
  );
}

/** One block inside a card: a small heading, the body, and its source line. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export function Empty({ view, what }: { view: unknown; what: string }) {
  if (view === undefined) return <p className="text-sm text-muted">Reading {what}…</p>;
  return <p className="text-sm text-muted">{what[0].toUpperCase() + what.slice(1)} could not be read just now.</p>;
}
