import { useState } from "react";
import { CHANGELOG, type ChangeKind } from "@/lib/changelog";

const KIND: Record<ChangeKind, { label: string; style: string }> = {
  model: { label: "Model", style: "border-primary/50 text-primary" },
  feature: { label: "New", style: "border-up/50 text-up" },
  fix: { label: "Fix", style: "border-down/50 text-down" },
  data: { label: "Data", style: "border-border text-muted" },
};

export function ChangelogPage() {
  const [only, setOnly] = useState<ChangeKind | "all">("all");
  const kinds = Object.keys(KIND) as ChangeKind[];
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Changelog</p>
        <h1 className="mt-1 text-2xl font-semibold">What changed, newest first</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">Every update a visitor could notice is written here: a changed model, a new page, a fixed bug, a new source of data. A model change says what was measured before and after.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setOnly("all")} aria-pressed={only === "all"} className={`rounded-full border px-3 py-1 text-xs ${only === "all" ? "border-primary text-primary" : "border-border text-muted hover:bg-surface-2"}`}>All</button>
          {kinds.map((kind) => (
            <button key={kind} type="button" onClick={() => setOnly(kind)} aria-pressed={only === kind} className={`rounded-full border px-3 py-1 text-xs ${only === kind ? "border-primary text-primary" : "border-border text-muted hover:bg-surface-2"}`}>
              {KIND[kind].label}
            </button>
          ))}
        </div>
      </section>
      {CHANGELOG.map((release) => {
        const changes = release.changes.filter((change) => only === "all" || change.kind === only);
        if (!changes.length) return null;
        return (
          <section key={`${release.date}-${release.title}`} className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <p className="font-mono text-xs text-muted">{release.date}</p>
              <h2 className="text-sm font-medium">{release.title}</h2>
            </div>
            <ul className="divide-y divide-border">
              {changes.map((change) => (
                <li key={change.text} className="flex gap-3 px-4 py-3 text-sm">
                  <span className={`mt-0.5 h-fit shrink-0 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${KIND[change.kind].style}`}>{KIND[change.kind].label}</span>
                  <span>{change.text}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
