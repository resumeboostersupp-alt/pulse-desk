import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ReadAt } from "@/components/ui/read-at";
import { loadSloView, type SloView } from "@/lib/slo.functions";
import { WINDOW_DAYS } from "@/lib/slo";

// Service levels on Sources › Data status (enterprise1, 2026-12-19): each promise, how well the last 30 days kept it
// and how much of its error budget is left. Red (a budget spent, or burning fast) also opens a GitHub issue through
// the health alert. Figures from the stored samples only (table slo_samples, src/lib/slo.ts).
const DOT = { green: "bg-up", amber: "bg-primary", red: "bg-down", unknown: "bg-muted" } as const;
const pct = (x: number | null) => (x == null ? "–" : `${(Math.round(x * 1000) / 10).toFixed(1)}%`);

export function SloPanel() {
  const fetchView = useServerFn(loadSloView);
  const [view, setView] = useState<SloView | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchView()
      .then((v) => on && setView(v))
      .catch(() => on && setView(null));
    return () => {
      on = false;
    };
  }, [fetchView]);
  return (
    <div id="service-levels" className="scroll-mt-28 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <p className="font-medium">
        <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle ${view ? DOT[view.level] : "bg-muted"}`} aria-hidden="true" />
        Service levels, last {WINDOW_DAYS} days{view === undefined ? ": reading…" : view === null ? ": could not be read just now." : ""}
        {view?.at ? <ReadAt prefix="newest sample " at={view.at} className="ml-2 font-normal" /> : null}
      </p>
      {view && (
        <table className="mt-1 w-full text-xs">
          <thead className="text-muted">
            <tr>
              <th className="text-left font-normal">Promise</th>
              <th className="text-right font-normal">Kept</th>
              <th className="text-right font-normal">Budget left</th>
            </tr>
          </thead>
          <tbody>
            {view.slos.map((s) => (
              <tr key={s.id} title={s.text}>
                <td className="py-0.5">
                  <span className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${DOT[s.level]}`} aria-hidden="true" />
                  {s.promise}
                </td>
                <td className="text-right tabular-nums">{pct(s.attained)}</td>
                <td className={`text-right tabular-nums ${s.level === "red" ? "text-down" : s.level === "amber" ? "text-primary" : ""}`}>{s.samples ? pct(s.budgetLeft != null ? Math.max(0, s.budgetLeft) : null) : "no samples yet"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
