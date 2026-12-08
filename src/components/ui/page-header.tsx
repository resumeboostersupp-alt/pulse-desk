import { useEffect, useState, type ReactNode } from "react";
import { readAtState } from "@/components/ui/read-at-text";

/**
 * The one page header (UI/UX round 2, 2026-12-07), the same on every tab: the title, one line on what the page
 * shows, when its figures were last read (a green dot while fresh or streaming, a red one past three read cycles),
 * then the page's answer line when it has a reading. Spacing follows the site scale (4/8/12/16/24/32).
 *   <PageHeader title="Weather" what="Temperature bets against forecasts" at={iso} every="15 min" answer={<AnswerLine … />} />
 */
export function PageHeader({
  title,
  what,
  eyebrow,
  at,
  every = "",
  live = false,
  answer,
  aside,
  children,
  className = "",
}: {
  title: ReactNode;
  /** One plain line: what this page shows. */
  what?: ReactNode;
  /** A small label over the title (the section the page sits in). */
  eyebrow?: ReactNode;
  /** When the page's figures were read (ISO text or ms). Nothing is shown when unknown. */
  at?: string | number | null;
  /** The figures' normal read cycle in plain words ("5 min", "1 hour"); past three cycles the time turns stale. */
  every?: string;
  /** The figures stream (prices that tick): the dot says Live instead of a read time. */
  live?: boolean;
  /** The page's AnswerLine, when it has a reading. */
  answer?: ReactNode;
  /** Controls that belong beside the title (a refresh, a filter). */
  aside?: ReactNode;
  /** Anything else under the line (a short note). */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`mb-6 ${className}`} data-page-header="">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          {eyebrow && <p className="text-xs font-medium text-muted">{eyebrow}</p>}
          <h1 className="text-2xl font-semibold leading-tight tracking-tight">{title}</h1>
          {what && <p className="prose-width mt-1 text-sm text-muted">{what}</p>}
          <Freshness at={at} every={every} live={live} className="mt-2" />
        </div>
        {aside && <div className="flex shrink-0 flex-wrap items-center gap-2">{aside}</div>}
      </div>
      {children && <div className="prose-width mt-3 text-sm text-muted">{children}</div>}
      {answer && <div className="mt-4">{answer}</div>}
    </header>
  );
}

/** "● Live" while streaming, "● read 3 min ago" when fresh, a red "● stale: last read 9 hours ago" past three cycles. */
export function Freshness({ at, every = "", live = false, className = "" }: { at?: string | number | null; every?: string; live?: boolean; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const s = readAtState(at, every, now);
  if (!live && !s) return null;
  const stale = !live && !!s?.stale;
  return (
    <p className={`flex items-center gap-1.5 text-xs ${stale ? "font-medium text-down" : "text-muted"} ${className}`} title={s?.title} suppressHydrationWarning>
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${stale ? "bg-down" : "bg-up"} ${live ? "motion-safe:animate-pulse" : ""}`} />
      {live ? <span>Live{s ? ` · ${s.text}` : ""}</span> : <span>{s!.text.replace(/^read /, "Updated ")}</span>}
    </p>
  );
}

/** A section heading inside a page: the same size and spacing on every tab. */
export function SectionHeading({ children, aside, id }: { children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 mt-8 flex flex-wrap items-baseline justify-between gap-2 first:mt-0">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {children}
      </h2>
      {aside}
    </div>
  );
}
