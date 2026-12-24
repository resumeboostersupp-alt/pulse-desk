// The plain-reading pieces every card shares (2026-12-12; owner: "make all of our insights as easy to read as
// possible"): <Plain> (what it says, what it means, how much to trust it), <TrustLine>, <ScaleBar>, <HowToRead>,
// <Day> and the two wrappers that decide what Simple and Detailed show. All wording comes from src/lib/plain/.
import type { ReactNode } from "react";
import type { PlainLine } from "@/lib/plain/say";
import type { Scale } from "@/lib/plain/scale";
import type { Trust } from "@/lib/plain/trust";
import { HOW_TO_READ } from "@/lib/plain/how-to-read";
import { dayShort } from "@/lib/plain/dates";
import { NO_YARDSTICK, SIMPLE_DATES } from "@/lib/plain/config";
import { SiteLink, TestLink } from "@/components/ui/site-link";
import { ReadingSwitch } from "@/components/plain/reading";
import { Terms } from "@/components/plain/term";

const TONE: Record<Trust["tone"], string> = { up: "text-up", accent: "text-primary", down: "text-down", muted: "text-muted" };

/** Shown only in Detailed. Still in the page in Simple: CSS hides it, one click on the switch shows it. */
export function DetailOnly({ children, as: As = "div", className = "" }: { children: ReactNode; as?: "div" | "span" | "p"; className?: string }) {
  return <As className={`detail-only ${className}`}>{children}</As>;
}
/** Shown only in Simple. */
export function SimpleOnly({ children, as: As = "div", className = "" }: { children: ReactNode; as?: "div" | "span" | "p"; className?: string }) {
  return <As className={`simple-only ${className}`}>{children}</As>;
}

/**
 * Where a reading sits. A track, a marker and, where the card holds one, a tick at the usual level. The marker is
 * always named in text beside the bar (never colour alone); a screen reader gets one sentence.
 */
export function ScaleBar({ scale, label, className = "" }: { scale: Scale | null; label?: string | null; className?: string }) {
  if (!scale || scale.pos == null) return null;
  const pct = Math.round(scale.pos * 100);
  const words = [label, scale.word].filter(Boolean).join(": ");
  return (
    <span className={`scale-bar ${className}`} role="img" aria-label={`${words || "Reading"}. Scale ${scale.basis}.`} title={`Scale ${scale.basis}`} data-scale-bar="">
      <span className="scale-track" aria-hidden="true">
        {scale.usualPos != null && <span className="scale-usual" style={{ left: `${Math.round(scale.usualPos * 100)}%` }} />}
        <span className="scale-mark" style={{ left: `${pct}%` }} />
      </span>
      {words && <span className="scale-words" aria-hidden="true">{words}</span>}
    </span>
  );
}

/** "No usual level stored", where a card has a figure and nothing to compare it with. */
export function NoYardstick() {
  return <span className="text-xs text-muted" data-no-yardstick="">{NO_YARDSTICK}</span>;
}

/** The fixed trust phrase with its mark, its one line and a link to the test's record. */
export function TrustLine({ trust, compact = false }: { trust: Trust; compact?: boolean }) {
  return (
    <span data-trust={trust.kind}>
      <span className={`font-medium ${TONE[trust.tone]}`}>
        <span aria-hidden="true">{trust.mark} </span>
        {trust.phrase}.
      </span>
      {!compact && <> <Terms text={trust.line} /></>}
      {trust.testId ? <> <TestLink id={trust.testId}>The record</TestLink></> : null}
    </span>
  );
}

/**
 * The three-part line. `compact` is the row form: the same three parts, in one tight block, for lists where every
 * row carries its own reading.
 */
export function Plain({ line, compact = false, className = "", terms }: { line: PlainLine; compact?: boolean; className?: string; /** Glossary ids to link in the text; default links every unambiguous term once. */ terms?: readonly string[] }) {
  const label = compact ? "plain-k plain-k-compact" : "plain-k";
  return (
    <dl className={`plain ${compact ? "plain-compact" : ""} ${className}`} data-plain="">
      <div>
        <dt className={label}>What it says</dt>
        <dd><Terms text={line.says} only={terms} /></dd>
      </div>
      <div>
        <dt className={label}>What it means</dt>
        <dd>
          <Terms text={line.means} only={terms} />
          {line.scale && <ScaleBar scale={line.scale} label={line.scaleLabel} className="mt-1" />}
        </dd>
      </div>
      <div>
        <dt className={label}>How much to trust it</dt>
        <dd><TrustLine trust={line.trust} /></dd>
      </div>
    </dl>
  );
}

/**
 * The strip at the top of every tab: three sentences on how to read the page, the Simple / Detailed switch and the
 * way to the glossary. Closed by default; the switch is always in view, on a phone too.
 */
export function HowToRead({ tab }: { tab: string }) {
  const h = HOW_TO_READ[tab as keyof typeof HOW_TO_READ];
  if (!h) return null;
  return (
    <div className="how-to-read mb-3 flex flex-wrap items-start gap-x-3 gap-y-1" data-how-to-read={tab}>
      <details className="min-w-0 flex-1">
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="fold-chev">›</span>
          {/* uiux8: one line on a phone ("How to read"), where the full words wrapped to two beside the switch on every tab. */}
          <span className="whitespace-nowrap font-medium">How to read<span className="max-sm:hidden"> this page</span></span>
        </summary>
        <ul className="mb-1 mt-1 space-y-1 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
          <li><span className="plain-k">What it is for</span> {h.for}</li>
          <li><span className="plain-k">A good use of it</span> {h.use}</li>
          <li><span className="plain-k">What it cannot tell you</span> {h.cannot}</li>
        </ul>
      </details>
      <span className="flex shrink-0 items-center gap-2">
        {tab !== "glossary" && <SiteLink to={{ tab: "glossary" }} className="inline-flex min-h-11 items-center px-1 text-xs text-muted">Glossary</SiteLink>}
        <ReadingSwitch />
      </span>
    </div>
  );
}

/**
 * A calendar day. Simple reads "Fri Dec 11"; Detailed keeps the ISO date; the hover always has the exact value.
 * Both forms are in the page and CSS picks one, so the server and the browser draw the same thing.
 */
export function Day({ at, nowMs }: { at: string | null | undefined; nowMs?: number }) {
  if (!at) return <>–</>;
  const short = dayShort(at, nowMs);
  if (!short || SIMPLE_DATES === "iso") return <>{at}</>;
  return (
    <time dateTime={at} title={at}>
      <span className="simple-only">{short}</span>
      <span className="detail-only">{at}</span>
    </time>
  );
}
