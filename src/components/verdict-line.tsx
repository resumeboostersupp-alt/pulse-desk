import { useEffect, useState } from "react";
import { verdictFor, type Outcome } from "@/lib/test-ledger";

/** Register verdicts as the ledger reads them (no register rows needed), for quoting on a tab. */
export function useVerdicts(ids: string[]): Record<string, Outcome & { name: string | null }> {
  const key = ids.join("|");
  const [out, setOut] = useState<Record<string, Outcome & { name: string | null }>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(ids.map((id) => verdictFor(id, []).catch(() => null))).then((list) => {
      if (!live) return;
      const next: Record<string, Outcome & { name: string | null }> = {};
      for (const o of list) if (o) next[o.registerId] = o;
      setOut(next);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return out;
}

/** One line per register entry: its name, the verdict word as the ledger gives it, and what it said. */
export function VerdictLines({ ids, intro }: { ids: string[]; intro?: string }) {
  const v = useVerdicts(ids);
  return (
    <div className="rounded-lg border border-border px-3 py-2 text-xs text-muted">
      {intro ? <p className="mb-1">{intro}</p> : null}
      <ul className="space-y-1">
        {ids.map((id) => {
          const o = v[id];
          return (
            <li key={id}>
              <span className="font-mono text-fg">{id}</span>
              {o?.name ? ` (${o.name})` : ""}: <span className="font-medium text-fg">{o ? o.verdict : "reading…"}</span>
              {o?.said ? <span> — {o.said}</span> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
