import type { ReactNode } from "react";
import { Freshness } from "@/components/ui/page-header";
import { Terms } from "@/components/plain/term";

/**
 * A card with the one section header (UI/UX round 3): title, an optional line under it, an as-of time with its
 * freshness dot, and actions on the right. The body is padded by default; `flush` lets a table run edge to edge.
 *   <Section title="Movers" what="The day's biggest moves" at={iso} every="5 min" actions={<SegmentedControl …/>}>…</Section>
 */
export function Section({
  title,
  what,
  at,
  every,
  actions,
  flush = false,
  tone = "plain",
  id,
  className = "",
  children,
  footer,
}: {
  title: ReactNode;
  what?: ReactNode;
  at?: string | number | null;
  every?: string;
  actions?: ReactNode;
  /** No padding around the body: for a DataTable or a chart that fills the card. */
  flush?: boolean;
  /** "accent" marks the single headline card on a page. */
  tone?: "plain" | "accent";
  id?: string;
  className?: string;
  children: ReactNode;
  /** A line under the body (a source, a link to more). */
  footer?: ReactNode;
}) {
  return (
    <section id={id} className={`card min-w-0 overflow-hidden ${tone === "accent" ? "border-primary/60" : ""} ${className}`}>
      <header className="card-head">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="t-h3">{title}</h2>
          {/* Plain reading (stage B): a card's one-line description links its terms of art to the glossary. */}
          {what && <p className="mt-0.5 max-w-[70ch] text-xs text-muted">{typeof what === "string" ? <Terms text={what} /> : what}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {at != null && <Freshness at={at} every={every} />}
          {actions}
        </div>
      </header>
      <div className={flush ? "" : "px-4 py-3"}>{children}</div>
      {footer && <div className="border-t border-border px-4 py-2 text-xs text-muted">{footer}</div>}
    </section>
  );
}
