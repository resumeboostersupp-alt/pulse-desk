// "Every idea we searched for an edge": learn8's edge scan, ratings5's edge family and ratings6's attack and dividend family, one line per idea, worded by
// src/lib/ratings5/words.ts from the runs' own results files. Nothing is shown as an edge here: an idea that survived
// its history test still needs its forward test. No orders, sizing or advice.
import { learn8Edges } from "@/lib/learn/learn8-arms";
import { ratings5EdgeRun } from "@/lib/ratings5/edge-results";
import { ratings6Run } from "@/lib/ratings6/results";
import { EDGE_NOTE } from "@/lib/filings/clock-notes";
import { searchHeadline, searchRows, type SearchRow } from "@/lib/ratings5/words";
import { TestLink } from "@/components/ui/site-link";
import { Fold } from "@/components/ui/fold";

const ORDER: ReadonlyArray<{ group: SearchRow["group"]; title: string; note: string }> = [
  { group: "survived, forward test needed", title: "Survived on history, being tested forward", note: "Not an edge yet: shown as one only if its forward test passes." },
  { group: "forward record", title: "Followed forward only", note: "No stored history to test it on." },
  { group: "not yet run", title: "Written down, not run yet", note: "Each idea and its pass bar were recorded before any result." },
  { group: "too few", title: "Too few cases to tell", note: "Treat as unproven." },
  { group: "failed", title: "Tried and failed: ignore for trading", note: "Did not beat the obvious baseline after costs, or could not be told from chance once every idea tried is counted." },
];

export function EdgeSearch() {
  const rows = searchRows(learn8Edges, ratings5EdgeRun, ratings6Run);
  return (
    <section id="edge-search" className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Every idea we searched for an edge</h2>
        <p className="mt-1 text-sm">{searchHeadline(rows)}</p>
        <p className="mt-1 text-xs text-muted">Past prices are today's listings only, so companies that later failed are missing; that flatters buys and understates shorts.</p>
        <p className="mt-1 text-xs text-muted">{EDGE_NOTE}</p>
      </div>
      <div className="divide-y divide-border">
        {ORDER.map(({ group, title, note }) => {
          const g = rows.filter((r) => r.group === group);
          if (!g.length) return null;
          const body = (
            <ul className="mt-2 space-y-2">
              {g.map((r) => (
                <li key={r.id} className="text-sm">
                  <span className="font-medium">{r.name}</span>
                  <span className="block text-xs text-muted">
                    {r.line} (<TestLink id={r.registerId} />)
                  </span>
                </li>
              ))}
            </ul>
          );
          return (
            <div key={group} className="px-4 py-3">
              <p className="text-xs uppercase tracking-wider text-muted">
                {title} · {g.length}
              </p>
              <p className="text-xs text-muted">{note}</p>
              {group === "failed" ? <Fold summary={`${g.length} ideas to ignore for trading`} className="mt-1">{body}</Fold> : body}
            </div>
          );
        })}
      </div>
    </section>
  );
}
