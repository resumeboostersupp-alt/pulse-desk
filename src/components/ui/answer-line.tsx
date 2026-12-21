import type { ReactNode } from "react";
import { LEAN_MARKS, LEAN_WORDS, TRUST_BADGE, TRUST_TITLE, sessionDayOf, shownLean, sourceLine, type AnswerLean, type AnswerTrust } from "@/components/ui/answer-line-text";
import { SessionAsOf } from "@/components/ui/session-as-of";

export type { AnswerLean, AnswerTrust } from "@/components/ui/answer-line-text";

const LEAN_LOOK: Record<AnswerLean, string> = {
  up: "border-up/50 bg-up/10 text-up",
  down: "border-down/50 bg-down/10 text-down",
  none: "border-border bg-surface-2 text-fg",
};
const TRUST_LOOK: Record<AnswerTrust, string> = {
  passed: "border-primary/60 text-primary",
  "no edge": "border-border text-muted",
  untested: "border-dashed border-border text-muted",
};

/**
 * The one answer line at the top of a tab that shows a reading: the direction word (Up / Down / No clear lean, each
 * with a shape so colour is never the only signal), how far to trust it as a badge (Tested and passed / Tested, did not pass /
 * Not tested yet), one plain sentence in the tab's own words, and the source with its as-of ("–" when missing). A direction
 * is shown only when its test passed (shownLean), so the line never implies a call the tests do not support.
 */
export function AnswerLine({
  lean = "none",
  trust,
  sentence,
  source,
  asOf,
  day,
  label,
  extra,
  className = "",
}: {
  lean?: AnswerLean;
  trust: AnswerTrust;
  sentence: ReactNode;
  source: string | null | undefined;
  asOf: string | null | undefined;
  /**
   * fresh1: the session (YYYY-MM-DD) a close-built reading was made on. With it (or an as-of naming "the YYYY-MM-DD
   * close") the as-of is the session chip, amber a session behind and red three behind, never plain words.
   */
  day?: string | null;
  /** A small heading over the line, e.g. "Coins" when a tab has two answers side by side. */
  label?: string;
  /** Anything that belongs right under the sentence (a link to the evidence, a second short line). */
  extra?: ReactNode;
  className?: string;
}) {
  const shown = shownLean(lean, trust);
  return (
    <div className={`rounded-xl border border-border bg-bg px-4 py-3 ${className}`} data-answer-line="">
      {label && <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>}
      <p className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold ${LEAN_LOOK[shown]}`}>
          <span aria-hidden="true">{LEAN_MARKS[shown]}</span>
          {LEAN_WORDS[shown]}
        </span>
        <span title={TRUST_TITLE[trust]} className={`inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-medium ${TRUST_LOOK[trust]}`}>
          {TRUST_BADGE[trust]}
        </span>
      </p>
      <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-fg">{sentence}</p>
      {extra && <div className="mt-1 max-w-[70ch] text-xs text-muted">{extra}</div>}
      {(() => {
        const session = day ?? sessionDayOf(asOf);
        return session ? (
          <p className="mt-1 text-xs text-muted">
            {sourceLine(source, null).replace(/ · as of –$/, "")} · <SessionAsOf day={session} />
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted">{sourceLine(source, asOf)}</p>
        );
      })()}
    </div>
  );
}
