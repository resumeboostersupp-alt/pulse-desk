import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadLiveCheckView, type LiveCheckView } from "@/lib/live-check.functions";
import { budgetLine } from "@/lib/live-check";

// "Last live check" on Sources › Data status (watch, owner 2026-12-13): the last run of the GitHub job that loads every
// page and sub-tab at two widths after each deploy and once a day (scripts/smoke.mjs), as it stored its summary.
const DOT = { green: "bg-up", amber: "bg-primary", red: "bg-down" } as const;

export function LiveCheckLine() {
  const fetchView = useServerFn(loadLiveCheckView);
  const [view, setView] = useState<LiveCheckView | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchView()
      .then((v) => on && setView(v))
      .catch(() => on && setView(null));
    return () => {
      on = false;
    };
  }, [fetchView]);
  const s = view?.summary ?? null;
  return (
    <div id="live-check" className="scroll-mt-28 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <p className="font-medium">
        <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle ${view ? DOT[view.level] : "bg-muted"}`} aria-hidden="true" />
        {view === undefined ? "Last live check: reading…" : view === null ? "Last live check: could not be read just now." : view.text}
      </p>
      <p className="mt-0.5 text-xs text-muted">
        A GitHub job loads every page, every sub-tab and one market page of each kind at 1440 and 375 pixels after each deploy and once a day, and fails on errors, failed requests, pages still loading after 15 seconds or broken values such as a number that could not be worked out or a date that could not be read. A failed run emails the owner.
        {s && s.loads > 0 && s.firstContentMs.median != null ? ` First content took ${(s.firstContentMs.median / 1000).toFixed(1)} s at the median, ${((s.firstContentMs.p95 ?? 0) / 1000).toFixed(1)} s at the 95th percentile.` : ""}
        {s?.runUrl ? (
          <>
            {" "}
            <a href={s.runUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              The run and its report
            </a>
            .
          </>
        ) : null}
      </p>
      {s?.budget && (
        <p className={`mt-0.5 text-xs ${s.budget.firstContentOk && s.budget.dataOk && !s.budget.over.words && !s.budget.over.height ? "text-muted" : "text-primary"}`}>
          {budgetLine(s.budget)} The numbers are the integrator's default; the owner may change them. Pages over the budget are listed in the run's report.
        </p>
      )}
      {s && s.failures.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-down">
          {s.failures.slice(0, 8).map((f, i) => (
            <li key={`${f.where}-${i}`}>
              {f.where}: {f.text}
            </li>
          ))}
          {s.hard > 8 && <li className="list-none text-muted">and {s.hard - 8} more in the run's report.</li>}
        </ul>
      )}
    </div>
  );
}
