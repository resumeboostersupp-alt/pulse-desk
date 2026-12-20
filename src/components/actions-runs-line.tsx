import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { loadActionsRunsView, type ActionsRunsView } from "@/lib/actions-runs.functions";

// The GitHub jobs on Sources › Data status (assets2-b, 2026-12-14): the market-hours refresh's last run and today's
// tally, then each job's last run, as the Watch job last stored the list (twice an hour, inside the database window).
export function ActionsRunsLine() {
  const fetchView = useServerFn(loadActionsRunsView);
  const [view, setView] = useState<ActionsRunsView | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchView()
      .then((v) => on && setView(v))
      .catch(() => on && setView(null));
    return () => {
      on = false;
    };
  }, [fetchView]);
  const failed = view?.lines.filter((l) => l.failed).length ?? 0;
  return (
    <div id="actions-runs" className="scroll-mt-28 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <p className="font-medium">{view === undefined ? "Market-hours refresh: reading…" : view === null ? "Market-hours refresh: could not be read just now." : view.headline}</p>
      <p className="mt-0.5 text-xs text-muted">
        A GitHub job reads the whole price board into the site's server every 5 minutes while the New York market is open (weekdays). GitHub may start a scheduled run late or skip one when it is busy. The job writes nothing to the database, so its runs are recorded by the collector's own job twice an hour.
      </p>
      {view && view.failed24.length > 0 && (
        <Fold summary="Failed GitHub runs in the last 24 hours" hint={`${view.failed24.length} run${view.failed24.length === 1 ? "" : "s"}, any branch`} className="mt-1 border-t border-border" inset>
          <ul className="space-y-0.5 text-xs">
            {view.failed24.map((l) => (
              <li key={l.key} className="text-down">
                {l.url ? (
                  <a href={l.url} target="_blank" rel="noreferrer" className="hover:underline">
                    {l.text}
                  </a>
                ) : (
                  l.text
                )}
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {view && view.lines.length > 0 && (
        <Fold summary="Every GitHub job's last run" hint={failed ? `${failed} last run${failed === 1 ? "" : "s"} failed` : `${view.lines.length} jobs`} className="mt-1 border-t border-border" inset>
          <ul className="space-y-0.5 text-xs">
            {view.lines.map((l) => (
              <li key={l.workflow} className={l.failed ? "text-down" : "text-muted"}>
                {l.url ? (
                  <a href={l.url} target="_blank" rel="noreferrer" className="hover:underline">
                    {l.text}
                  </a>
                ) : (
                  l.text
                )}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}
