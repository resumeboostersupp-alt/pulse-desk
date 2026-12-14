import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadAccuracyView, type AccuracyView } from "@/lib/accuracy-check.functions";

// "Last accuracy check" on Sources › Data status (dataaudit3 stage C): the last run of the GitHub job that opens every
// page, keeps the answers its server functions give and recomputes the figures in them (scripts/accuracy.mjs).
const DOT = { green: "bg-up", amber: "bg-primary", red: "bg-down" } as const;

export function AccuracyCheckLine() {
  const fetchView = useServerFn(loadAccuracyView);
  const [view, setView] = useState<AccuracyView | null | undefined>(undefined);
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
    <div id="accuracy-check" className="scroll-mt-28 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <p className="font-medium">
        <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle ${view ? DOT[view.level] : "bg-muted"}`} aria-hidden="true" />
        {view === undefined ? "Last accuracy check: reading…" : view === null ? "Last accuracy check: could not be read just now." : view.text}
      </p>
      <p className="mt-0.5 text-xs text-muted">
        A GitHub job opens every page hourly while US markets are open and once a day, keeps the figures the site gives each page and works them out again from their own inputs: prices against their bid and ask, spreads and fees, places in a 52-week range, chances between 0 and 1, fair prices adding to 100, one market's price on two parts of a page. A figure that does not agree fails the run, which emails the owner. It cannot tell a wrong figure an outside source sent consistently.
        {s?.runUrl ? (
          <>
            {" "}
            <a href={s.runUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              The run and its per-page report
            </a>
            .
          </>
        ) : null}
      </p>
      {s && s.failures.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-down">
          {s.failures.slice(0, 8).map((f, i) => (
            <li key={`${f.tab}-${i}`}>
              {f.tab}: {f.text}
            </li>
          ))}
          {s.fail > 8 && <li className="list-none text-muted">and {s.fail - 8} more in the run's report.</li>}
        </ul>
      )}
    </div>
  );
}
