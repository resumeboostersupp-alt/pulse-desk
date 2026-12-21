import type { ReactNode } from "react";
import { lineageNote, type FigureId } from "@/lib/lineage";

/**
 * The one card style on the site. "accent" marks the single headline answer on a page; everything else is plain.
 * Panels never set their own width, and min-w-0 keeps a wide child (a table, a long name) from stretching a grid.
 */
export function Panel({ tone = "plain", className = "", id, label, children }: { tone?: "plain" | "accent"; className?: string; id?: string; label?: string; children: ReactNode }) {
  return (
    <section id={id} aria-label={label} className={`min-w-0 overflow-hidden rounded-xl border bg-surface ${tone === "accent" ? "border-primary/60" : "border-border"} ${className}`}>
      {children}
    </section>
  );
}

/** The one section header: a small coloured eyebrow, the heading, an optional line under it and anything on the right. */
export function PanelHeader({ eyebrow, title, aside, children, tone = "plain", as: Tag = "h2", lineage, readAt }: { eyebrow?: ReactNode; title: ReactNode; aside?: ReactNode; children?: ReactNode; tone?: "plain" | "accent"; as?: "h1" | "h2" | "h3";
  /** tabs21: the panel's main figure (lineage.ts): its note (source, how it is worked out, when read) is the heading's hover or tap note. */
  lineage?: FigureId; readAt?: string | null }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-border px-4 py-3 sm:px-5">
      {/* A 16rem basis lets a badge on the right drop under the title on a phone instead of squeezing the words. */}
      <div className="min-w-0 flex-1 basis-64">
        {eyebrow && <p className={`text-xs font-semibold uppercase tracking-wider ${tone === "accent" ? "text-primary" : "text-muted"}`}>{eyebrow}</p>}
        <Tag className={`mt-0.5 font-semibold tracking-tight ${Tag === "h1" ? "text-2xl" : "text-lg"} leading-snug`} data-lineage={lineage} title={lineage ? lineageNote(lineage, { readAt }) : undefined}>{title}</Tag>
        {children && <div className="mt-1 max-w-[70ch] text-sm text-muted">{children}</div>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </header>
  );
}

/** A row-sized button at the foot of a panel that leads somewhere else. */
export function PanelLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-border px-4 py-2 text-left text-sm font-medium text-primary hover:bg-surface-2 sm:px-5">
      <span>{children}</span>
      <span aria-hidden="true">→</span>
    </button>
  );
}
