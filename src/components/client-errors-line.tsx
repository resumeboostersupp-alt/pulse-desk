import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { WideTable } from "@/components/ui/wide-table";
import { loadClientErrors } from "@/lib/client-errors.functions";
import { KIND_WORDS, type ClientErrorKind, type ClientErrorsBlock } from "@/lib/client-errors";
import { SECTION_DEADLINE_MS, withDeadline } from "@/lib/deadline";

// "Browser errors" on Sources › Data status (clientwatch): what real browsers reported in the last hour and day,
// grouped by message and build, newest first (src/lib/client-errors.ts). Amber at 5 browsers with one error in an hour.
const n = (x: number) => x.toLocaleString("en-US");
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export function ClientErrorsLine() {
  const fetchView = useServerFn(loadClientErrors);
  const [view, setView] = useState<ClientErrorsBlock | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    withDeadline(fetchView(), SECTION_DEADLINE_MS, "Browser errors")
      .then((v) => on && setView(v))
      .catch(() => on && setView(null));
    return () => {
      on = false;
    };
  }, [fetchView]);
  const head =
    view === undefined
      ? "Browser errors: reading…"
      : !view || view.unavailable
        ? "Browser errors: could not be read just now."
        : `Browser errors: ${n(view.hour.reports)} in the last hour (${n(view.hour.browsers)} browser${view.hour.browsers === 1 ? "" : "s"}), ${n(view.day.reports)} in the last day (${n(view.day.browsers)}).`;
  return (
    <div className={`rounded-lg border bg-surface px-3 py-2 text-sm ${view?.level === "amber" ? "border-warn" : "border-border"}`} data-client-errors={view?.level ?? "unread"}>
      <p className="font-medium">{head}</p>
      {view && !view.unavailable && view.widespread.length ? <p className="mt-0.5 text-sm text-warn">{view.text}</p> : null}
      <p className="mt-0.5 text-xs text-muted">
        Sent by the page itself when something breaks in a real browser: page errors, files that did not load, server calls that failed or took over 20 s, the "site was updated" bar, a page that never started. The build, the page and tab, the message and the browser family only; no cookie, no name, no address beyond the tab. Kept 30 days.
      </p>
      {view && view.groups.length > 0 && (
        <Fold summary="Errors by message and build" hint="last day, newest first" className="mt-2 rounded-lg border border-border" lazy>
          <WideTable ariaLabel="Browser errors by message and build">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 pr-3 font-medium">Newest</th>
                  <th className="py-1 pr-3 font-medium">What</th>
                  <th className="py-1 pr-3 font-medium">Message</th>
                  <th className="py-1 pr-3 text-right font-medium">Reports</th>
                  <th className="py-1 pr-3 text-right font-medium">Browsers</th>
                  <th className="py-1 pr-3 font-medium">Build</th>
                  <th className="py-1 font-medium">Where</th>
                </tr>
              </thead>
              <tbody>
                {view.groups.map((g) => (
                  <tr key={`${g.kind}|${g.message}|${g.build}`} className="border-t border-border align-top">
                    <td className="py-1 pr-3 whitespace-nowrap">{ago(g.newest)}</td>
                    <td className="py-1 pr-3">{KIND_WORDS[g.kind as ClientErrorKind] ?? g.kind}</td>
                    <td className="py-1 pr-3 font-mono break-all">{g.message}</td>
                    <td className="py-1 pr-3 text-right font-mono">{n(g.reports)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{n(g.browsers)}</td>
                    <td className="py-1 pr-3 font-mono">{g.build.slice(0, 7)}</td>
                    <td className="py-1 text-muted">{g.paths.join(", ")} · {g.uas.join(", ")}{g.sw ? ` · ${n(g.sw)} under a service worker` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </WideTable>
        </Fold>
      )}
    </div>
  );
}
