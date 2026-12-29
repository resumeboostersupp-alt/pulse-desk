// "Best plays" (src/lib/best-plays.ts): one ranked list built only from signals that earned a place; until one has, the
// plain statement that nothing has, and the strongest candidates labelled "not tested yet". No sizing, no orders.
import { Panel, PanelHeader } from "@/components/ui/panel";
import { TestLink } from "@/components/ui/site-link";
import { useVerdicts } from "@/components/verdict-line";
import { bestPlaysState, SURVIVOR_FREE_TESTS } from "@/lib/best-plays";
import { m6RegisterFdr } from "@/lib/m6-register-fdr-results";
import { EARLIER_BOTH, under10NextOpen, under10VolMatched } from "@/lib/tests2/under10-traded";

export function BestPlays() {
  const v = useVerdicts([...SURVIVOR_FREE_TESTS]);
  const free = SURVIVOR_FREE_TESTS.map((id) => ({ registerId: id, verdict: v[id]?.verdict ?? "not yet run" }));
  const s = bestPlaysState(m6RegisterFdr, under10NextOpen, free, under10VolMatched);
  return (
    <Panel>
      <PanelHeader eyebrow="Best plays" title={s.head} as="h2">
        {s.reason} <TestLink id={m6RegisterFdr.registerId}>How the correction counts</TestLink>
      </PanelHeader>
      <div className="space-y-2 px-4 py-3 text-sm sm:px-5">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">Closest candidates (not best plays)</p>
        <ol className="list-decimal space-y-1 pl-5 text-muted">
          {s.candidates.map((c) => (
            <li key={c.id}>
              <span className="rounded border border-border px-1 text-xs text-fg">{c.tag}</span> {c.line} <TestLink id={c.registerId}>re-test</TestLink>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted">{EARLIER_BOTH}</p>
        <p className="text-xs text-muted">Nothing here is advice, a size or an order.</p>
      </div>
    </Panel>
  );
}
