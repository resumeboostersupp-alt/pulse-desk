// The "Model audit" fold (model audit 2026-12-12): each model's known weaknesses in plain words beside its verdict's
// test. Every word comes from src/lib/model-audit.ts; this component types none. No verdict is set or changed here.
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import { AUDIT_DATE, MODEL_AUDIT, UNREAD_FEATURES, auditCounts, knownWeaknessesLine, type Severity } from "@/lib/model-audit";

const TONE: Record<Severity, "down" | "muted"> = { high: "down", medium: "muted", low: "muted" };

export function ModelAuditFold() {
  const c = auditCounts();
  return (
    <section id="model-audit" className="rounded-xl border border-border bg-surface">
      <Fold summary="Model audit: each model's known weaknesses" hint={`${c.models} models · ${c.weaknesses} weaknesses, ${c.high} high · audited ${AUDIT_DATE}`}>
        <p className="text-sm">
          What is weak in each model the site shows, in plain words, with the test that holds its verdict. {c.checkedNow} of the {c.weaknesses} were examined on {AUDIT_DATE}; the rest are carried from earlier audits and say which. Nothing here changes a test's verdict, and none of it is advice.
        </p>
        <ul className="mt-3 space-y-3">
          {MODEL_AUDIT.map((r) => (
            <li key={r.id} className="rounded-md border border-border bg-bg px-3 py-2">
              <p className="text-sm">
                <span className="font-medium">{r.model}</span> <span className="text-xs text-muted">· {r.where} · verdict: <TestLink id={r.registerIds[0]} /></span>
              </p>
              <ul className="mt-1 space-y-1">
                {r.weaknesses.map((w) => (
                  <li key={w.text} className="text-sm">
                    <Pill tone={TONE[w.severity]} dot>{w.severity}</Pill> {w.text}
                    <span className="block text-xs text-muted">Evidence: {w.evidence} Fix: {w.fix} <span className="whitespace-nowrap">(examined: {w.checked})</span></span>
                  </li>
                ))}
              </ul>
              {r.upgrade && <p className="mt-1 text-xs">Fixed version being tested: <TestLink id={r.upgrade.registerId} /> ({r.upgrade.status}). It replaces the one on screen only if it passes.</p>}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm font-medium">Stored readings no model uses yet</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
          {UNREAD_FEATURES.map((f) => <li key={f.signal}>{f.features.join(", ")} ({f.signal}): {f.tryIn}{f.note ? `. ${f.note}` : ""}</li>)}
        </ul>
      </Fold>
    </section>
  );
}

/** A model card's one line, from the audit file. Renders nothing for a model the audit has no row for. */
export function KnownWeaknesses({ id, className = "" }: { id: string; className?: string }) {
  const line = knownWeaknessesLine(id);
  if (!line) return null;
  return <p className={`text-xs text-muted ${className}`} data-testid={`known-weaknesses-${id}`}>{line} <a href="?tab=works#model-audit" className="underline">Model audit</a></p>;
}
