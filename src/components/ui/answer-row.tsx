import { useId, type ReactNode } from "react";
import { Pill, type PillTone } from "@/components/ui/pill";

/**
 * The one way a question and its answer are shown: the question in small capitals, the answer in one or two lines,
 * an optional chip and caption, and a pill (with a dot, so its meaning never rests on colour alone). The whole row is
 * a native details/summary, at least 44 pixels tall, and one tap opens the evidence under it. A row with no evidence
 * (loading, failed) is a plain block, so nothing opens onto an empty box.
 */
export function AnswerRow({
  id,
  q,
  answer,
  caption = [],
  chip = null,
  pill,
  status = null,
  evidence,
  defaultOpen = false,
}: {
  id: string;
  q: string;
  answer: ReactNode;
  caption?: ReactNode[];
  chip?: ReactNode | null;
  pill: { tone: PillTone; text: string } | null;
  status?: "loading" | "error" | null;
  evidence: ReactNode | null;
  defaultOpen?: boolean;
}) {
  // Several cards can sit on one page (holdings, the Today rows), so the element id is made unique per row.
  const uid = `card-${id}-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const body = (
    <span className="block min-w-0 flex-1">
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">{q}</span>
        {pill && (
          <Pill tone={pill.tone} dot>
            {pill.text}
          </Pill>
        )}
      </span>
      <span role={status === "loading" ? "status" : status === "error" ? "alert" : undefined} className={`mt-1 block text-base font-medium leading-snug ${status ? "text-muted" : "text-fg"}`}>
        {status === "loading" && <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-muted align-middle motion-reduce:animate-none" aria-hidden="true" />}
        {answer}
      </span>
      {chip && <span className="mt-1.5 inline-flex rounded-md border border-border bg-bg px-2 py-0.5 text-xs text-muted">{chip}</span>}
      {caption.map((c, i) => (
        <span key={i} className="mt-1 block text-xs leading-relaxed text-muted">
          {c}
        </span>
      ))}
    </span>
  );
  if (!evidence) {
    return (
      <div id={uid} className="flex min-h-14 min-w-0 items-start gap-3 bg-surface px-4 py-3 sm:px-5">
        {body}
      </div>
    );
  }
  return (
    <details id={uid} open={defaultOpen || undefined} className="min-w-0 bg-surface">
      <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 px-4 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary sm:px-5 [&::-webkit-details-marker]:hidden">
        {body}
        <span aria-hidden="true" className="fold-chev mt-0.5 shrink-0 text-muted motion-reduce:transition-none">›</span>
      </summary>
      <div className="space-y-2 border-t border-border px-4 py-3 text-sm sm:px-5">{evidence}</div>
    </details>
  );
}
