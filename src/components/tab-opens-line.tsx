import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { WideTable } from "@/components/ui/wide-table";
import { loadTabOpens, type TabOpensView } from "@/lib/tab-opens.functions";
import { pageTitle, isTab } from "@/lib/nav";
import { viewsOf } from "@/lib/page-views";

// "Which pages are used" on Sources › Data status (nextlevel bet 5 part 1): opens per page over the last 7 and 28
// days, from the tab-open counter (counts only). Nothing is merged or hidden from this: that is the owner's call.
const n = (x: number) => x.toLocaleString("en-US");
const viewLabel = (tab: string, key: string) => (key === "all" ? "Everything" : (viewsOf(tab)?.views.find((v) => v.key === key)?.label ?? key));

export function TabOpensLine() {
  const fetchView = useServerFn(loadTabOpens);
  const [view, setView] = useState<TabOpensView | null | undefined>(undefined);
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
  const head =
    view === undefined
      ? "Page opens: reading…"
      : !s
        ? "Page opens: could not be read just now."
        : s.total28 === 0
          ? "Page opens: none stored yet. Each browser sends its counts at most every ten minutes."
          : `Page opens since ${s.since}: ${n(s.total28)} in all, on ${s.pages.length} of ${s.pages.length + s.never.length} pages.`;
  const title = (id: string) => (isTab(id) ? pageTitle(id) : id);
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <p className="font-medium">{head}</p>
      <p className="mt-0.5 text-xs text-muted">
        Counts only: a page, its sub-tab, a day and a number, kept so later merges rest on use. No person, nothing typed. Pages loaded by the live check's robot browser are not counted, and counts a browser never sent are lost, so these are a floor.
      </p>
      {s && s.pages.length > 0 && (
        <Fold summary="Opens by page" hint="last 7 and 28 days, most used first" className="mt-2 rounded-lg border border-border" lazy>
          <WideTable ariaLabel="Opens by page">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 pr-3 font-medium">Page</th>
                  <th className="py-1 pr-3 text-right font-medium">Last 7 days</th>
                  <th className="py-1 pr-3 text-right font-medium">Last 28 days</th>
                  <th className="py-1 font-medium">Sub-tabs</th>
                </tr>
              </thead>
              <tbody>
                {s.pages.map((p) => (
                  <tr key={p.tab} className="border-t border-border">
                    <td className="py-1 pr-3">{title(p.tab)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{n(p.last7)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{n(p.last28)}</td>
                    <td className="py-1 text-muted">{p.views.length ? p.views.slice(0, 4).map((v) => `${viewLabel(p.tab, v.view)} ${n(v.n)}`).join(", ") : "no sub-tab"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </WideTable>
          {s.never.length > 0 && <p className="mt-2 text-xs text-muted">Not opened since {s.since}: {s.never.map(title).join(", ")}.</p>}
        </Fold>
      )}
    </div>
  );
}
