// <Term>: a term of art with its plain definition (plain reading, 2026-12-12). The word gets a dotted underline;
// the definition and a worked example open on hover, on keyboard focus and on tap, and Escape closes them. The card
// is fixed to the viewport (like InfoPop) so a table's scroll box never clips it. A screen reader hears the
// definition after the word. Definitions live in src/lib/plain/glossary.ts.
import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import { glossaryEntry, lookupTerm, segmentTerms } from "@/lib/plain/glossary";

type Pos = { top?: number; bottom?: number; left: number; width: number };

export function Term({ id, children }: { /** A glossary id, or omit it to look the word itself up. */ id?: string; children: ReactNode }) {
  const entry = id ? glossaryEntry(id) : typeof children === "string" ? lookupTerm(children) : null;
  const [pos, setPos] = useState<Pos | null>(null);
  const tipId = useId();
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);
  if (!entry) return <>{children}</>;
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setPos(window.innerHeight - r.bottom > 170 || r.top < 170 ? { top: r.bottom + 4, left, width } : { bottom: window.innerHeight - r.top + 4, left, width });
  };
  return (
    <span
      className="term"
      data-term={entry.id}
      tabIndex={0}
      role="button"
      aria-describedby={pos ? tipId : undefined}
      aria-expanded={pos != null}
      onMouseEnter={(e) => show(e.currentTarget)}
      onMouseLeave={() => setPos(null)}
      onFocus={(e) => show(e.currentTarget)}
      onBlur={() => setPos(null)}
      onClick={(e) => {
        e.stopPropagation();
        if (pos) setPos(null);
        else show(e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setPos(null);
        else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          if (pos) setPos(null);
          else show(e.currentTarget);
        }
      }}
    >
      {children}
      <span className="sr-only"> ({entry.plain})</span>
      {pos ? (
        <span id={tipId} role="tooltip" className="term-tip" style={{ top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width }}>
          <span className="block font-semibold">{entry.term}</span>
          <span className="mt-0.5 block">{entry.plain}</span>
          <span className="mt-1 block text-muted">Example: {entry.example}</span>
        </span>
      ) : null}
    </span>
  );
}

/** A sentence with its glossary terms linked, each once. `only` limits it to the named entries. */
export function Terms({ text, only }: { text: string; only?: readonly string[] }) {
  return (
    <>
      {segmentTerms(text, only).map((s, i) => (s.id ? <Term key={i} id={s.id}>{s.text}</Term> : <Fragment key={i}>{s.text}</Fragment>))}
    </>
  );
}
