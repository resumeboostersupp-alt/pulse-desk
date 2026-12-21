import { Skeleton } from "@/components/ui/states";
import { loadingLine, shellFor } from "@/lib/tab-shell";
import type { Tab } from "@/lib/nav";

/**
 * The page as it paints before its parts arrive (stocks round 5, 2026-12-08): title, the page's question, the sections
 * that are coming (the "On this page" index, greyed until they land), what is being read, and grey rows the size of
 * the content. Drawn on the server and on every page switch, so the body is never blank. Its headings sit inside
 * data-page-header, so the section bar and the finder never list them as the page's own.
 */
export function TabShell({ tab, label }: { tab: Tab; label: string }) {
  const spec = shellFor(tab, label);
  return (
    <div data-page-header="" data-tab-shell={tab} aria-busy="true">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">{label}</h1>
        <p className="prose-width mt-1 text-sm text-muted">{spec.question}</p>
        <p role="status" className="mt-2 flex items-center gap-1.5 text-xs text-muted">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-muted motion-safe:animate-pulse" />
          {loadingLine(spec)}
        </p>
      </header>
      {spec.sections.length > 0 && (
        <nav aria-label="On this page (loading)" className="no-scrollbar mb-4 flex gap-1.5 overflow-x-auto">
          {spec.sections.map((s) => (
            <span key={s} className="shrink-0 whitespace-nowrap rounded-md border border-border px-2.5 py-1 text-xs text-muted">
              {s}
            </span>
          ))}
        </nav>
      )}
      <div className="space-y-4">
        {spec.sections.slice(0, 3).map((s, i) => (
          <section key={s} className="card overflow-hidden">
            <p className="card-head t-h3 text-muted">{s}</p>
            {i === 0 && spec.shape === "chart" ? (
              <div className="p-4"><Skeleton variant="chart" label={`Loading ${s}`} /></div>
            ) : i === 0 && spec.shape === "cards" ? (
              <div className="p-4"><Skeleton variant="cards" rows={3} label={`Loading ${s}`} /></div>
            ) : (
              <Skeleton rows={i === 0 ? 8 : 3} label={`Loading ${s}`} />
            )}
          </section>
        ))}
        {!spec.sections.length && <Skeleton rows={8} label={`Loading ${label}`} />}
      </div>
    </div>
  );
}

/** A lazy part of a page while its code arrives: its own name and grey rows, never an empty gap. */
export function PartLoading({ name, rows = 4, screen = false }: { name: string; rows?: number; /** tabs25: the part is longer than a screen, so its place holds one. */ screen?: boolean }) {
  return (
    <section className={`card mb-4 overflow-hidden ${screen ? "min-h-[100dvh]" : ""}`} aria-busy="true">
      <p className="card-head t-h3 text-muted">{name}</p>
      <Skeleton rows={rows} label={`Loading ${name}`} />
    </section>
  );
}
