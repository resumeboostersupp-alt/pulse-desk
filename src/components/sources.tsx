import { SOURCES_MISSING, SOURCES_USED, type SourceGap } from "@/lib/sources";

const STATUS: Record<SourceGap["status"], { label: string; style: string }> = {
  next: { label: "Can add", style: "border-up/50 text-up" },
  key: { label: "Needs a free key", style: "border-primary/50 text-primary" },
  hard: { label: "Free but unreliable", style: "border-border text-muted" },
};

export function SourcesPage() {
  const used = SOURCES_USED.reduce((sum, group) => sum + group.sources.length, 0);
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Sources</p>
        <h1 className="mt-1 text-2xl font-semibold">{used} sources in use, {SOURCES_MISSING.length} free ones not used yet</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Everything on this site comes from free, public data. This page lists each source, what it feeds, and where it falls short. Below that are the free sources the site does not read yet, with what each would let it test. More data does not by itself make a prediction better: a new source earns a place only when a rule built on it clears the same bar as everything else.
        </p>
      </section>

      {SOURCES_USED.map((group) => (
        <section key={group.area} className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">{group.area}</h2>
          </div>
          <ul className="divide-y divide-border">
            {group.sources.map((source) => (
              <li key={source.name} className="px-4 py-3 text-sm">
                <p className="font-medium">{source.name}</p>
                <p className="mt-0.5 text-muted">{source.gives}.</p>
                <p className="mt-0.5 text-xs text-muted">Feeds: {source.feeds}.</p>
                {source.limit && <p className="mt-0.5 text-xs text-down">Limit: {source.limit}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className="rounded-xl border border-primary/40 bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Free sources not used yet</h2>
          <p className="text-xs text-muted">In rough order of how much each is likely to add.</p>
        </div>
        <ul className="divide-y divide-border">
          {SOURCES_MISSING.map((source) => (
            <li key={source.name} className="flex gap-3 px-4 py-3 text-sm">
              <span className={`mt-0.5 h-fit shrink-0 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${STATUS[source.status].style}`}>{STATUS[source.status].label}</span>
              <span>
                <span className="font-medium">{source.name}.</span> <span className="text-muted">{source.gives}.</span>
                <span className="mt-0.5 block text-xs">Would add: {source.adds}</span>
                {source.note && <span className="mt-0.5 block text-xs text-muted">{source.note}</span>}
              </span>
            </li>
          ))}
        </ul>
        <p className="border-t border-border px-4 py-3 text-xs text-muted">
          Not free, so not on this list: complete single-stock price history that includes failed companies, real-time options and order-flow feeds, analyst estimate histories, and earnings-call transcripts. The first of those is the one that would matter most here.
        </p>
      </section>
    </div>
  );
}
